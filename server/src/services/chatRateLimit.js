export const CHAT_RATE_LIMIT_MAX = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

/**
 * Per-user sliding-window rate limiter for chat messages.
 * Allows at most `max` messages in any rolling `windowMs` interval.
 */
export function createSlidingWindowLimiter(options = {}) {
  const max = options.max ?? CHAT_RATE_LIMIT_MAX;
  const windowMs = options.windowMs ?? CHAT_RATE_LIMIT_WINDOW_MS;
  const now = options.now ?? (() => Date.now());
  const buckets = new Map();

  const pruneStaleUsers = (cutoff) => {
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else if (fresh.length !== timestamps.length) {
        buckets.set(key, fresh);
      }
    }
  };

  return {
    consume(userId) {
      const current = now();
      const cutoff = current - windowMs;
      const key = String(userId);
      const timestamps = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);

      if (timestamps.length >= max) {
        const oldest = timestamps[0];
        const retryAfterMs = Math.max(0, oldest + windowMs - current);
        buckets.set(key, timestamps);
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs,
          limit: max,
          windowMs,
        };
      }

      timestamps.push(current);
      buckets.set(key, timestamps);

      if (buckets.size > 500) {
        pruneStaleUsers(cutoff);
      }

      return {
        allowed: true,
        remaining: max - timestamps.length,
        retryAfterMs: 0,
        limit: max,
        windowMs,
      };
    },

    reset() {
      buckets.clear();
    },
  };
}
