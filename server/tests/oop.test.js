import { describe, expect, it, vi } from 'vitest';
import { BaseNotificationService, escapeHtml } from '../src/services/BaseNotificationService.js';
import {
  BaseSlidingWindowLimiter,
  InMemorySlidingWindowLimiter,
} from '../src/services/chatRateLimit.js';
import { EmailAlertService } from '../src/services/emailAlerts.js';
import {
  BaseLlmProvider,
  GeminiProvider,
  LlmClient,
  LlmError,
  OpenAiCompatibleProvider,
  createLlmProvider,
} from '../src/services/llm.js';
import {
  BlocklistModerator,
  CompositeModerator,
  LlmModerator,
} from '../src/services/moderation.js';
import { PushNotificationService } from '../src/services/push.js';
import {
  RedisClusterBridge,
  RedisRateLimitStore,
  RedisSlidingWindowLimiter,
  SimulatorLeaderLock,
} from '../src/services/redis.js';

describe('OOP architecture contracts', () => {
  it('shares BaseNotificationService contract and HTML-escapes untrusted email fields', async () => {
    const sent = [];
    const transporter = {
      sendMail: vi.fn(async (msg) => {
        sent.push(msg);
      }),
    };
    const emailSvc = new EmailAlertService({
      transporter,
      from: 'Krikbuzz Live <test@example.com>',
    });
    const pushSvc = new PushNotificationService({ publicKey: '', privateKey: '' });

    expect(emailSvc).toBeInstanceOf(BaseNotificationService);
    expect(pushSvc).toBeInstanceOf(BaseNotificationService);
    expect(emailSvc.enabled).toBe(true);
    expect(pushSvc.enabled).toBe(false);

    await emailSvc.sendConfirmationEmail({
      to: 'fan@example.com',
      name: '<script>alert(1)</script>',
      matchId: 'demo" onmouseover="x',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].html).not.toContain('<script>');
    expect(sent[0].html).toContain(escapeHtml('<script>alert(1)</script>'));
  });

  it('uses polymorphic LLM providers and typed LlmError helpers', () => {
    const gemini = createLlmProvider({
      provider: 'gemini',
      apiKey: 'g-key',
      model: 'gemini-2.0-flash',
      baseUrl: 'https://example.com',
    });
    const groq = createLlmProvider({
      provider: 'groq',
      apiKey: 'k-key',
      model: 'llama-3.1-8b-instant',
      baseUrl: 'https://api.groq.com/openai/v1',
    });

    expect(gemini).toBeInstanceOf(BaseLlmProvider);
    expect(gemini).toBeInstanceOf(GeminiProvider);
    expect(groq).toBeInstanceOf(BaseLlmProvider);
    expect(groq).toBeInstanceOf(OpenAiCompatibleProvider);
    expect(new LlmClient()).toBeInstanceOf(LlmClient);

    expect(new LlmError('rate', { status: 429, code: 'RATE_LIMITED' }).isRateLimited).toBe(true);
    expect(new LlmError('timeout', { code: 'TIMEOUT' }).isTimeout).toBe(true);
  });

  it('enforces shared BaseSlidingWindowLimiter and Redis helper class hierarchy', () => {
    expect(new InMemorySlidingWindowLimiter()).toBeInstanceOf(BaseSlidingWindowLimiter);
    expect(new RedisSlidingWindowLimiter({ redisClient: {} })).toBeInstanceOf(
      BaseSlidingWindowLimiter
    );
    expect(new RedisClusterBridge()).toBeInstanceOf(RedisClusterBridge);
    expect(new SimulatorLeaderLock().isLeader()).toBe(true);
    expect(new RedisRateLimitStore({ redisClient: {} }).prefix).toBe('krikbuzz:rl:http');
  });

  it('runs CompositeModerator layers as a short-circuiting chain', async () => {
    const llmSpy = vi.fn(async () => ({ flagged: false, reason: null }));
    const chain = new CompositeModerator([
      new BlocklistModerator(),
      new LlmModerator({ llmClassify: llmSpy }),
    ]);

    const blocked = await chain.moderate('you are a b.h.e.n.c.h.o.d');
    expect(blocked.allowed).toBe(false);
    expect(blocked.layer).toBe('blocklist');
    expect(llmSpy).not.toHaveBeenCalled();

    const clean = await chain.moderate('What a brilliant cover drive!');
    expect(clean.allowed).toBe(true);
    expect(llmSpy).toHaveBeenCalledTimes(1);
  });
});
