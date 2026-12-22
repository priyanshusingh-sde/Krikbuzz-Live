import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

export function createLoginRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? env.LOGIN_RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? env.LOGIN_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(options.store ? { store: options.store } : {}),
    handler(_req, res) {
      res.status(429).json({
        error: 'Too many login attempts. Please try again later.',
      });
    },
  });
}
