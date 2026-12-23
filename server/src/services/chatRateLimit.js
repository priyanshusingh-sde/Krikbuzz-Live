export const CHAT_RATE_LIMIT_MAX = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

/**
 * Abstract base class for sliding-window rate limiters (in-memory or Redis-backed).
 */
export class BaseSlidingWindowLimiter {
  constructor(options = {}) {
    this.max = options.max ?? CHAT_RATE_LIMIT_MAX;
    this.windowMs = options.windowMs ?? CHAT_RATE_LIMIT_WINDOW_MS;
    this.now = options.now ?? (() => Date.now());
  }

  consume() {
    throw new Error(`${this.constructor.name} must implement consume(userId)`);
  }

  reset() {
    // Subclasses with mutable local state may override.
  }
}

/**
 * Per-user in-memory sliding-window rate limiter for chat messages.
 * Allows at most `max` messages in any rolling `windowMs` interval.
 */
export class InMemorySlidingWindowLimiter extends BaseSlidingWindowLimiter {
  #buckets = new Map();

  #pruneStaleUsers(cutoff) {
    for (const [key, timestamps] of this.#buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.#buckets.delete(key);
      } else if (fresh.length !== timestamps.length) {
        this.#buckets.set(key, fresh);
      }
    }
  }

  consume(userId) {
    const current = this.now();
    const cutoff = current - this.windowMs;
    const key = String(userId);
    const timestamps = (this.#buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.max) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(0, oldest + this.windowMs - current);
      this.#buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
        limit: this.max,
        windowMs: this.windowMs,
      };
    }

    timestamps.push(current);
    this.#buckets.set(key, timestamps);

    if (this.#buckets.size > 500) {
      this.#pruneStaleUsers(cutoff);
    }

    return {
      allowed: true,
      remaining: this.max - timestamps.length,
      retryAfterMs: 0,
      limit: this.max,
      windowMs: this.windowMs,
    };
  }

  reset() {
    this.#buckets.clear();
  }
}

export function createSlidingWindowLimiter(options = {}) {
  return new InMemorySlidingWindowLimiter(options);
}
