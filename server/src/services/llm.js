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
}

export function resolveLlmConfig(overrides = {}) {
  const providerPref = overrides.provider ?? env.LLM_PROVIDER ?? 'auto';
  if (providerPref === 'none') {
    return null;
  }

  const geminiKey = (overrides.geminiApiKey ?? env.GEMINI_API_KEY ?? '').trim();
  const groqKey = (overrides.groqApiKey ?? env.GROQ_API_KEY ?? '').trim();
  const openrouterKey = (overrides.openrouterApiKey ?? env.OPENROUTER_API_KEY ?? '').trim();
  const openaiKey = (overrides.openaiApiKey ?? env.OPENAI_API_KEY ?? '').trim();
  const genericKey = (overrides.apiKey ?? env.LLM_API_KEY ?? '').trim();

  let provider = providerPref;
  let apiKey = genericKey;

  if (provider === 'auto') {
    if (geminiKey) {
      provider = 'gemini';
      apiKey = geminiKey;
    } else if (groqKey) {
      provider = 'groq';
      apiKey = groqKey;
    } else if (openrouterKey) {
      provider = 'openrouter';
      apiKey = openrouterKey;
    } else if (openaiKey) {
      provider = 'openai';
      apiKey = openaiKey;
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
    if (provider === 'gemini') apiKey = geminiKey;
    else if (provider === 'groq') apiKey = groqKey;
    else if (provider === 'openrouter') apiKey = openrouterKey;
    else if (provider === 'openai') apiKey = openaiKey;
  }

  if (!apiKey) {
    return null;
  }

  const defaults = {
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
  };

  const preset = defaults[provider] ?? defaults.openai;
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
 */
export function createLlmClient(options = {}) {
  const maxRpm = options.maxRpm ?? env.LLM_MAX_RPM ?? 30;
  const defaultTimeoutMs = options.timeoutMs ?? env.AI_TIMEOUT_MS ?? 4000;
  const defaultMaxRetries = options.maxRetries ?? env.AI_MAX_RETRIES ?? 2;
  const baseBackoffMs = options.baseBackoffMs ?? 250;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => Date.now());
  const random = options.random ?? Math.random;

  let callTimestamps = [];
  let cooldownUntil = 0;

  const checkBudget = () => {
    const current = now();
    if (current < cooldownUntil) {
      throw new LlmError('LLM provider rate-limit cooldown active', {
        status: 429,
        retryable: false,
        code: 'RATE_LIMIT_COOLDOWN',
        retryAfterMs: cooldownUntil - current,
      });
    }

    const cutoff = current - 60_000;
    callTimestamps = callTimestamps.filter((ts) => ts > cutoff);
    if (callTimestamps.length >= maxRpm) {
      throw new LlmError('Local LLM RPM budget exhausted', {
        status: 429,
        retryable: false,
        code: 'RATE_LIMIT_LOCAL',
        retryAfterMs: Math.max(0, callTimestamps[0] + 60_000 - current),
      });
    }

    callTimestamps.push(current);
  };

  const singleAttempt = async ({
    systemPrompt,
    userPrompt,
    timeoutMs,
    temperature,
    maxTokens,
    jsonMode,
    config,
  }) => {
    checkBudget();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();

    try {
      let res;
      if (config.provider === 'gemini') {
        const url = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
        res = await fetchImpl(url, {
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
          signal: controller.signal,
        });
      } else {
        const url = `${config.baseUrl}/chat/completions`;
        res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            temperature,
            max_tokens: maxTokens,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal: controller.signal,
        });
      }

      if (!res.ok) {
        const retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after'));
        if (res.status === 429) {
          cooldownUntil = Math.max(cooldownUntil, now() + (retryAfterMs || 5000));
        }
        throw new LlmError(`${config.provider} API failed with status ${res.status}`, {
          status: res.status,
          retryable: res.status === 429 || res.status >= 500,
          code: res.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR',
          retryAfterMs,
        });
      }

      const data = await res.json();
      const text =
        config.provider === 'gemini'
          ? data?.candidates?.[0]?.content?.parts?.[0]?.text
          : data?.choices?.[0]?.message?.content;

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
  };

  async function generateText({
    systemPrompt,
    userPrompt,
    timeoutMs = defaultTimeoutMs,
    maxRetries = defaultMaxRetries,
    temperature = 0.2,
    maxTokens = 200,
    jsonMode = false,
    config = resolveLlmConfig(options.config),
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
        return await singleAttempt({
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
        const expDelay = baseBackoffMs * 2 ** attempt;
        const jitter = 0.5 + random() * 0.5;
        const waitMs = Math.max(err.retryAfterMs || 0, Math.round(expDelay * jitter));
        // Avoid sleeping past cooldown if provider returned 429 and retryAfterMs exceeds short wait
        if (err.status === 429 && err.retryAfterMs === 0) {
          throw err;
        }
        await sleep(waitMs);
      }
    }

    throw lastError;
  }

  return {
    generateText,
    reset() {
      callTimestamps = [];
      cooldownUntil = 0;
    },
  };
}

export const defaultLlmClient = createLlmClient();

/**
 * Convenience wrapper used across moderation, commentary, Q&A, and innings summaries.
 */
export async function callLlmText(params) {
  if (params.fetchImpl) {
    const ephemeral = createLlmClient({ fetchImpl: params.fetchImpl, maxRetries: params.maxRetries ?? 1 });
    return ephemeral.generateText(params);
  }
  return defaultLlmClient.generateText(params);
}
