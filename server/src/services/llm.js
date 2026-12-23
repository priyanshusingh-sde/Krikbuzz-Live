import { env } from '../config/env.js';

export class LlmError extends Error {
  constructor(message, { status = null, retryable = false, code = 'LLM_ERROR', retryAfterMs = 0 } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
    this.retryable = retryable;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }

  get isRateLimited() {
    return this.status === 429 || this.code.startsWith('RATE_LIMIT');
  }

  get isTimeout() {
    return this.code === 'TIMEOUT';
  }
}

const PROVIDER_DEFAULTS = Object.freeze({
  gemini: {
    model: 'gemini-2.0-flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  groq: {
    model: 'llama-3.1-8b-instant',
    baseUrl: 'https://api.groq.com/openai/v1',
  },
  openrouter: {
    model: 'meta-llama/llama-3.1-8b-instruct:free',
    baseUrl: 'https://openrouter.ai/api/v1',
  },
  openai: {
    model: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
  },
});

export function resolveLlmConfig(overrides = {}) {
  const providerPref = overrides.provider ?? env.LLM_PROVIDER ?? 'auto';
  if (providerPref === 'none') {
    return null;
  }

  const keys = {
    gemini: (overrides.geminiApiKey ?? env.GEMINI_API_KEY ?? '').trim(),
    groq: (overrides.groqApiKey ?? env.GROQ_API_KEY ?? '').trim(),
    openrouter: (overrides.openrouterApiKey ?? env.OPENROUTER_API_KEY ?? '').trim(),
    openai: (overrides.openaiApiKey ?? env.OPENAI_API_KEY ?? '').trim(),
  };
  const genericKey = (overrides.apiKey ?? env.LLM_API_KEY ?? '').trim();

  let provider = providerPref;
  let apiKey = genericKey;

  if (provider === 'auto') {
    const matched = ['gemini', 'groq', 'openrouter', 'openai'].find((name) => Boolean(keys[name]));
    if (matched) {
      provider = matched;
      apiKey = keys[matched];
    } else if (genericKey) {
      provider = genericKey.startsWith('AIza')
        ? 'gemini'
        : genericKey.startsWith('gsk_')
          ? 'groq'
          : genericKey.startsWith('sk-or-')
            ? 'openrouter'
            : 'openai';
    } else {
      return null;
    }
  } else if (!apiKey) {
    apiKey = keys[provider] ?? '';
  }

  if (!apiKey) {
    return null;
  }

  const preset = PROVIDER_DEFAULTS[provider] ?? PROVIDER_DEFAULTS.openai;
  return {
    provider,
    apiKey,
    model: (overrides.model ?? env.LLM_MODEL ?? '').trim() || preset.model,
    baseUrl: ((overrides.baseUrl ?? env.LLM_BASE_URL ?? '').trim() || preset.baseUrl).replace(
      /\/$/,
      ''
    ),
  };
}

/**
 * Abstract Strategy base class for LLM HTTP wire formats.
 */
export class BaseLlmProvider {
  constructor(config) {
    this.config = config;
  }

  buildRequest() {
    throw new Error(`${this.constructor.name} must implement buildRequest()`);
  }

  extractText() {
    throw new Error(`${this.constructor.name} must implement extractText()`);
  }
}

export class GeminiProvider extends BaseLlmProvider {
  buildRequest({ systemPrompt, userPrompt, temperature, maxTokens, jsonMode }) {
    const url = `${this.config.baseUrl}/models/${encodeURIComponent(this.config.model)}:generateContent?key=${encodeURIComponent(this.config.apiKey)}`;
    return {
      url,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      },
    };
  }

  extractText(data) {
    return data?.candidates?.[0]?.content?.parts?.[0]?.text;
  }
}

export class OpenAiCompatibleProvider extends BaseLlmProvider {
  buildRequest({ systemPrompt, userPrompt, temperature, maxTokens, jsonMode }) {
    return {
      url: `${this.config.baseUrl}/chat/completions`,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: this.config.model,
          temperature,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      },
    };
  }

  extractText(data) {
    return data?.choices?.[0]?.message?.content;
  }
}

export function createLlmProvider(config) {
  return config.provider === 'gemini'
    ? new GeminiProvider(config)
    : new OpenAiCompatibleProvider(config);
}

function defaultSleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

function parseRetryAfterMs(headerValue) {
  if (!headerValue) return 0;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(10_000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    return Math.min(10_000, Math.max(0, dateMs - Date.now()));
  }
  return 0;
}

/**
 * Centralized server-only LLM client with:
 * - Hard AbortController timeout per attempt
 * - Exponential backoff + jitter retry on transient 429/5xx/network errors
 * - Rolling RPM budget + provider 429 cooldown protection
 * - Pluggable provider strategy (Gemini, Groq, OpenRouter, OpenAI)
 */
export class LlmClient {
  #maxRpm;
  #defaultTimeoutMs;
  #defaultMaxRetries;
  #baseBackoffMs;
  #fetchImpl;
  #sleep;
  #now;
  #random;
  #defaultConfig;
  #callTimestamps = [];
  #cooldownUntil = 0;

  constructor(options = {}) {
    this.#maxRpm = options.maxRpm ?? env.LLM_MAX_RPM ?? 30;
    this.#defaultTimeoutMs = options.timeoutMs ?? env.AI_TIMEOUT_MS ?? 4000;
    this.#defaultMaxRetries = options.maxRetries ?? env.AI_MAX_RETRIES ?? 2;
    this.#baseBackoffMs = options.baseBackoffMs ?? 250;
    this.#fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.#sleep = options.sleep ?? defaultSleep;
    this.#now = options.now ?? (() => Date.now());
    this.#random = options.random ?? Math.random;
    this.#defaultConfig = options.config;
  }

  #checkBudget() {
    const current = this.#now();
    if (current < this.#cooldownUntil) {
      throw new LlmError('LLM provider rate-limit cooldown active', {
        status: 429,
        retryable: false,
        code: 'RATE_LIMIT_COOLDOWN',
        retryAfterMs: this.#cooldownUntil - current,
      });
    }

    const cutoff = current - 60_000;
    this.#callTimestamps = this.#callTimestamps.filter((ts) => ts > cutoff);
    if (this.#callTimestamps.length >= this.#maxRpm) {
      throw new LlmError('Local LLM RPM budget exhausted', {
        status: 429,
        retryable: false,
        code: 'RATE_LIMIT_LOCAL',
        retryAfterMs: Math.max(0, this.#callTimestamps[0] + 60_000 - current),
      });
    }

    this.#callTimestamps.push(current);
  }

  async #singleAttempt({ systemPrompt, userPrompt, timeoutMs, temperature, maxTokens, jsonMode, config }) {
    this.#checkBudget();

    const provider = createLlmProvider(config);
    const { url, init } = provider.buildRequest({
      systemPrompt,
      userPrompt,
      temperature,
      maxTokens,
      jsonMode,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();

    try {
      const res = await this.#fetchImpl(url, { ...init, signal: controller.signal });

      if (!res.ok) {
        const retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after'));
        if (res.status === 429) {
          this.#cooldownUntil = Math.max(this.#cooldownUntil, this.#now() + (retryAfterMs || 5000));
        }
        throw new LlmError(`${config.provider} API failed with status ${res.status}`, {
          status: res.status,
          retryable: res.status === 429 || res.status >= 500,
          code: res.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR',
          retryAfterMs,
        });
      }

      const data = await res.json();
      const text = provider.extractText(data);

      if (typeof text !== 'string' || !text.trim()) {
        throw new LlmError(`${config.provider} returned empty response`, {
          retryable: false,
          code: 'EMPTY_RESPONSE',
        });
      }

      return text.trim();
    } catch (err) {
      if (err instanceof LlmError) throw err;
      if (err?.name === 'AbortError') {
        throw new LlmError(`LLM request timed out after ${timeoutMs}ms`, {
          retryable: true,
          code: 'TIMEOUT',
        });
      }
      throw new LlmError(err?.message || 'LLM network failure', {
        retryable: true,
        code: 'NETWORK_ERROR',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async generateText({
    systemPrompt,
    userPrompt,
    timeoutMs = this.#defaultTimeoutMs,
    maxRetries = this.#defaultMaxRetries,
    temperature = 0.2,
    maxTokens = 200,
    jsonMode = false,
    config = resolveLlmConfig(this.#defaultConfig),
  }) {
    if (!config) {
      throw new LlmError('No LLM API key configured', {
        retryable: false,
        code: 'UNCONFIGURED',
      });
    }

    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.#singleAttempt({
          systemPrompt,
          userPrompt,
          timeoutMs,
          temperature,
          maxTokens,
          jsonMode,
          config,
        });
      } catch (err) {
        lastError = err;
        const canRetry = err?.retryable && attempt < maxRetries;
        if (!canRetry) {
          throw err;
        }
        if (err.status === 429 && err.retryAfterMs === 0) {
          throw err;
        }
        const expDelay = this.#baseBackoffMs * 2 ** attempt;
        const jitter = 0.5 + this.#random() * 0.5;
        const waitMs = Math.max(err.retryAfterMs || 0, Math.round(expDelay * jitter));
        await this.#sleep(waitMs);
      }
    }

    throw lastError;
  }

  reset() {
    this.#callTimestamps = [];
    this.#cooldownUntil = 0;
  }
}

export function createLlmClient(options = {}) {
  return new LlmClient(options);
}

export const defaultLlmClient = new LlmClient();

/**
 * Convenience wrapper used across moderation, commentary, Q&A, and innings summaries.
 */
export async function callLlmText(params) {
  if (params.fetchImpl) {
    const ephemeral = new LlmClient({ fetchImpl: params.fetchImpl, maxRetries: params.maxRetries ?? 1 });
    return ephemeral.generateText(params);
  }
  return defaultLlmClient.generateText(params);
}
