import crypto from 'node:crypto';
import Redis from 'ioredis';
import { BaseSlidingWindowLimiter } from './chatRateLimit.js';

export const REDIS_EVENTS_CHANNEL = 'krikbuzz:events';
export const DEFAULT_SIM_LOCK_KEY = 'krikbuzz:simulator:leader:demo';

// Lua scripts keep lock renewal and release atomic across competing instances
const RENEW_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], ARGV[2])
else
  return 0
end
`;

const RELEASE_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_count = tonumber(ARGV[3])
local member = ARGV[4]

redis.call("ZREMRANGEBYSCORE", key, "-inf", now - window_ms)
local current = redis.call("ZCARD", key)

if current >= max_count then
  local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
  local retry_after = window_ms
  if oldest[2] then
    retry_after = math.max(0, tonumber(oldest[2]) + window_ms - now)
  end
  return {0, 0, retry_after}
end

redis.call("ZADD", key, now, member)
redis.call("PEXPIRE", key, window_ms)
return {1, max_count - current - 1, 0}
`;

export function createInstanceId(preferred = '') {
  return preferred.trim() || `srv-${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Redis pub/sub bridge for scaling WebSocket fan-out across 2+ server instances.
 * Publishes { origin, matchId, event } and invokes onRemoteEvent ONLY for messages
 * originating from other instances (suppresses self-echo).
 */
export class RedisClusterBridge {
  #channel;
  #onRemoteEvent;
  #handleIncoming;

  constructor(options = {}) {
    const redisUrl = (options.redisUrl ?? '').trim();
    this.instanceId = createInstanceId(options.instanceId);
    this.#channel = options.channel ?? REDIS_EVENTS_CHANNEL;
    this.#onRemoteEvent = options.onRemoteEvent ?? null;

    if (!redisUrl && !options.pubClient && !options.subClient) {
      this.enabled = false;
      this.cmdClient = null;
      this.pubClient = null;
      this.subClient = null;
      this.#handleIncoming = null;
      return;
    }

    const createClient = (role) => {
      const client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
      });
      client.on('error', (err) => {
        console.error(`[redis:${role}] error:`, err.message);
      });
      return client;
    };

    this.enabled = true;
    this.cmdClient = options.cmdClient ?? createClient('cmd');
    this.pubClient = options.pubClient ?? createClient('pub');
    this.subClient = options.subClient ?? createClient('sub');

    this.#handleIncoming = (incomingChannel, rawMessage) => {
      if (incomingChannel !== this.#channel || !this.#onRemoteEvent) return;
      let envelope;
      try {
        envelope = JSON.parse(rawMessage);
      } catch {
        return;
      }
      if (!envelope || envelope.origin === this.instanceId) {
        return;
      }
      this.#onRemoteEvent(envelope.matchId, envelope.event);
    };
  }

  async connect() {
    if (!this.enabled) return false;
    const clients = [this.cmdClient, this.pubClient, this.subClient];
    await Promise.all(
      clients.map(async (c) => {
        if (typeof c.connect === 'function' && c.status === 'wait') {
          await c.connect();
        }
      })
    );
    this.subClient.on('message', this.#handleIncoming);
    await this.subClient.subscribe(this.#channel);
    return true;
  }

  async publishEvent(matchId, event) {
    if (!this.enabled) return false;
    const payload = JSON.stringify({
      origin: this.instanceId,
      matchId,
      event,
    });
    await this.pubClient.publish(this.#channel, payload);
    return true;
  }

  async close() {
    if (!this.enabled) return;
    this.subClient.off?.('message', this.#handleIncoming);
    await Promise.allSettled([
      this.subClient.unsubscribe?.(this.#channel),
      this.subClient.quit?.(),
      this.pubClient.quit?.(),
      this.cmdClient.quit?.(),
    ]);
  }
}

/**
 * Distributed leader lock so only ONE server instance runs the demo ball simulator.
 * Periodically renews the lease while held and fails over automatically if leader dies.
 */
export class SimulatorLeaderLock {
  #redisClient;
  #lockKey;
  #instanceId;
  #ttlMs;
  #renewMs;
  #onAcquire;
  #onLose;
  #holding = false;
  #timer = null;

  constructor(options = {}) {
    this.#redisClient = options.redisClient ?? null;
    this.#lockKey = options.lockKey ?? DEFAULT_SIM_LOCK_KEY;
    this.#instanceId = createInstanceId(options.instanceId);
    this.#ttlMs = options.ttlMs ?? 10_000;
    this.#renewMs = options.renewMs ?? Math.floor(this.#ttlMs / 3);
    this.#onAcquire = options.onAcquire ?? null;
    this.#onLose = options.onLose ?? null;
  }

  isLeader() {
    return this.#redisClient ? this.#holding : true;
  }

  async tryAcquire() {
    if (!this.#redisClient) return true;
    const res = await this.#redisClient.set(this.#lockKey, this.#instanceId, 'PX', this.#ttlMs, 'NX');
    const acquired = res === 'OK';
    if (acquired && !this.#holding) {
      this.#holding = true;
      this.#onAcquire?.();
    }
    return this.#holding;
  }

  async renew() {
    if (!this.#redisClient) return true;
    if (!this.#holding) {
      return this.tryAcquire();
    }
    const res = await this.#redisClient.eval(
      RENEW_LOCK_LUA,
      1,
      this.#lockKey,
      this.#instanceId,
      String(this.#ttlMs)
    );
    const stillHolding = Number(res) === 1;
    if (!stillHolding && this.#holding) {
      this.#holding = false;
      this.#onLose?.();
    }
    return stillHolding;
  }

  async release() {
    if (!this.#redisClient || !this.#holding) return;
    this.#holding = false;
    try {
      await this.#redisClient.eval(RELEASE_LOCK_LUA, 1, this.#lockKey, this.#instanceId);
    } catch {
      // Lock will expire via TTL if Redis disconnects during shutdown
    }
    this.#onLose?.();
  }

  start() {
    if (!this.#redisClient) {
      this.#onAcquire?.();
      return;
    }
    if (this.#timer) return;
    this.#timer = setInterval(() => {
      this.renew().catch((err) => {
        console.error('[redis:lock] renew error:', err.message);
      });
    }, this.#renewMs);
    this.#timer.unref?.();
  }

  async stop() {
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
    await this.release();
  }
}

/**
 * Redis-backed sliding-window rate limiter (e.g., 5 chat messages per 10 seconds)
 * with graceful fallback to an in-memory limiter if Redis errors.
 */
export class RedisSlidingWindowLimiter extends BaseSlidingWindowLimiter {
  #redisClient;
  #prefix;
  #fallback;

  constructor(options = {}) {
    super({
      max: options.max ?? 5,
      windowMs: options.windowMs ?? 10_000,
      now: options.now,
    });
    this.#redisClient = options.redisClient;
    this.#prefix = options.prefix ?? 'krikbuzz:rl:chat';
    this.#fallback = options.fallback ?? null;
  }

  async consume(userId) {
    const current = this.now();
    const key = `${this.#prefix}:${userId}`;
    const member = `${current}-${crypto.randomBytes(3).toString('hex')}`;

    try {
      const [allowed, remaining, retryAfterMs] = await this.#redisClient.eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(current),
        String(this.windowMs),
        String(this.max),
        member
      );

      return {
        allowed: Number(allowed) === 1,
        remaining: Number(remaining),
        retryAfterMs: Number(retryAfterMs),
        limit: this.max,
        windowMs: this.windowMs,
      };
    } catch (err) {
      if (this.#fallback) {
        console.warn('[redis:ratelimit] falling back to local limiter:', err.message);
        return this.#fallback.consume(userId);
      }
      throw err;
    }
  }
}

/**
 * Minimal express-rate-limit Store backed by Redis INCR + PEXPIRE.
 * Lets login and /ask rate limits share counters across server instances.
 */
export class RedisRateLimitStore {
  #redisClient;
  #windowMs;

  constructor(options = {}) {
    this.#redisClient = options.redisClient;
    this.prefix = options.prefix ?? 'krikbuzz:rl:http';
    this.#windowMs = options.windowMs ?? 60_000;
  }

  init(cfg) {
    if (cfg?.windowMs) {
      this.#windowMs = cfg.windowMs;
    }
  }

  async increment(key) {
    const redisKey = `${this.prefix}:${key}`;
    const totalHits = await this.#redisClient.incr(redisKey);
    let ttl = await this.#redisClient.pttl(redisKey);
    if (totalHits === 1 || ttl < 0) {
      await this.#redisClient.pexpire(redisKey, this.#windowMs);
      ttl = this.#windowMs;
    }
    return {
      totalHits,
      resetTime: new Date(Date.now() + ttl),
    };
  }

  async decrement(key) {
    const redisKey = `${this.prefix}:${key}`;
    await this.#redisClient.decr(redisKey);
  }

  async resetKey(key) {
    const redisKey = `${this.prefix}:${key}`;
    await this.#redisClient.del(redisKey);
  }
}

export function createRedisClusterBridge(options = {}) {
  return new RedisClusterBridge(options);
}

export function createSimulatorLeaderLock(options = {}) {
  return new SimulatorLeaderLock(options);
}

export function createRedisSlidingWindowLimiter(options = {}) {
  return new RedisSlidingWindowLimiter(options);
}

export function createRedisRateLimitStore(options = {}) {
  return new RedisRateLimitStore(options);
}
