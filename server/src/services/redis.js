import crypto from 'node:crypto';
import Redis from 'ioredis';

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
export function createRedisClusterBridge(options = {}) {
  const redisUrl = (options.redisUrl ?? '').trim();
  const instanceId = createInstanceId(options.instanceId);
  const channel = options.channel ?? REDIS_EVENTS_CHANNEL;
  const onRemoteEvent = options.onRemoteEvent ?? null;

  if (!redisUrl && !options.pubClient && !options.subClient) {
    return {
      enabled: false,
      instanceId,
      cmdClient: null,
      async publishEvent() {
        return false;
      },
      async connect() {
        return false;
      },
      async close() {},
    };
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

  const cmdClient = options.cmdClient ?? createClient('cmd');
  const pubClient = options.pubClient ?? createClient('pub');
  const subClient = options.subClient ?? createClient('sub');

  const handleIncoming = (incomingChannel, rawMessage) => {
    if (incomingChannel !== channel || !onRemoteEvent) return;
    let envelope;
    try {
      envelope = JSON.parse(rawMessage);
    } catch {
      return;
    }
    if (!envelope || envelope.origin === instanceId) {
      return;
    }
    onRemoteEvent(envelope.matchId, envelope.event);
  };

  return {
    enabled: true,
    instanceId,
    cmdClient,
    pubClient,
    subClient,

    async connect() {
      const clients = [cmdClient, pubClient, subClient];
      await Promise.all(
        clients.map(async (c) => {
          if (typeof c.connect === 'function' && c.status === 'wait') {
            await c.connect();
          }
        })
      );
      subClient.on('message', handleIncoming);
      await subClient.subscribe(channel);
      return true;
    },

    async publishEvent(matchId, event) {
      const payload = JSON.stringify({
        origin: instanceId,
        matchId,
        event,
      });
      await pubClient.publish(channel, payload);
      return true;
    },

    async close() {
      subClient.off?.('message', handleIncoming);
      await Promise.allSettled([
        subClient.unsubscribe?.(channel),
        subClient.quit?.(),
        pubClient.quit?.(),
        cmdClient.quit?.(),
      ]);
    },
  };
}

/**
 * Distributed leader lock so only ONE server instance runs the demo ball simulator.
 * Periodically renews the lease while held and fails over automatically if leader dies.
 */
export function createSimulatorLeaderLock(options = {}) {
  const redisClient = options.redisClient ?? null;
  const lockKey = options.lockKey ?? DEFAULT_SIM_LOCK_KEY;
  const instanceId = createInstanceId(options.instanceId);
  const ttlMs = options.ttlMs ?? 10_000;
  const renewMs = options.renewMs ?? Math.floor(ttlMs / 3);
  const onAcquire = options.onAcquire ?? null;
  const onLose = options.onLose ?? null;

  if (!redisClient) {
    // Single-instance mode (no Redis): always leader
    return {
      isLeader: () => true,
      async tryAcquire() {
        return true;
      },
      async renew() {
        return true;
      },
      async release() {},
      start() {
        onAcquire?.();
      },
      async stop() {},
    };
  }

  let holding = false;
  let timer = null;

  const tryAcquire = async () => {
    const res = await redisClient.set(lockKey, instanceId, 'PX', ttlMs, 'NX');
    const acquired = res === 'OK';
    if (acquired && !holding) {
      holding = true;
      onAcquire?.();
    }
    return holding;
  };

  const renew = async () => {
    if (!holding) {
      return tryAcquire();
    }
    const res = await redisClient.eval(RENEW_LOCK_LUA, 1, lockKey, instanceId, String(ttlMs));
    const stillHolding = Number(res) === 1;
    if (!stillHolding && holding) {
      holding = false;
      onLose?.();
    }
    return stillHolding;
  };

  const release = async () => {
    if (!holding) return;
    holding = false;
    try {
      await redisClient.eval(RELEASE_LOCK_LUA, 1, lockKey, instanceId);
    } catch {
      // Lock will expire via TTL if Redis disconnects during shutdown
    }
    onLose?.();
  };

  const start = () => {
    if (timer) return;
    timer = setInterval(() => {
      renew().catch((err) => {
        console.error('[redis:lock] renew error:', err.message);
      });
    }, renewMs);
    timer.unref?.();
  };

  const stop = async () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    await release();
  };

  return {
    isLeader: () => holding,
    tryAcquire,
    renew,
    release,
    start,
    stop,
  };
}

/**
 * Redis-backed sliding-window rate limiter (e.g., 5 chat messages per 10 seconds)
 * with graceful fallback to an in-memory limiter if Redis errors.
 */
export function createRedisSlidingWindowLimiter(options = {}) {
  const redisClient = options.redisClient;
  const prefix = options.prefix ?? 'krikbuzz:rl:chat';
  const max = options.max ?? 5;
  const windowMs = options.windowMs ?? 10_000;
  const now = options.now ?? (() => Date.now());
  const fallback = options.fallback ?? null;

  return {
    async consume(userId) {
      const current = now();
      const key = `${prefix}:${userId}`;
      const member = `${current}-${crypto.randomBytes(3).toString('hex')}`;

      try {
        const [allowed, remaining, retryAfterMs] = await redisClient.eval(
          SLIDING_WINDOW_LUA,
          1,
          key,
          String(current),
          String(windowMs),
          String(max),
          member
        );

        return {
          allowed: Number(allowed) === 1,
          remaining: Number(remaining),
          retryAfterMs: Number(retryAfterMs),
          limit: max,
          windowMs,
        };
      } catch (err) {
        if (fallback) {
          console.warn('[redis:ratelimit] falling back to local limiter:', err.message);
          return fallback.consume(userId);
        }
        throw err;
      }
    },
  };
}

/**
 * Minimal express-rate-limit Store backed by Redis INCR + PEXPIRE.
 * Lets login and /ask rate limits share counters across server instances.
 */
export function createRedisRateLimitStore(options = {}) {
  const redisClient = options.redisClient;
  const prefix = options.prefix ?? 'krikbuzz:rl:http';
  let windowMs = options.windowMs ?? 60_000;

  return {
    prefix,
    init(cfg) {
      if (cfg?.windowMs) {
        windowMs = cfg.windowMs;
      }
    },
    async increment(key) {
      const redisKey = `${prefix}:${key}`;
      const totalHits = await redisClient.incr(redisKey);
      let ttl = await redisClient.pttl(redisKey);
      if (totalHits === 1 || ttl < 0) {
        await redisClient.pexpire(redisKey, windowMs);
        ttl = windowMs;
      }
      return {
        totalHits,
        resetTime: new Date(Date.now() + ttl),
      };
    },
    async decrement(key) {
      const redisKey = `${prefix}:${key}`;
      await redisClient.decr(redisKey);
    },
    async resetKey(key) {
      const redisKey = `${prefix}:${key}`;
      await redisClient.del(redisKey);
    },
  };
}
