import { Router } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import { createLoginRateLimiter } from '../middleware/rateLimit.js';
import { User } from '../models/User.js';
import {
  hashPassword,
  signAccessToken,
  toSafeUser,
  verifyPassword,
} from '../utils/auth.js';
import { loginSchema, signupSchema } from '../validation/auth.js';

export function createAuthRouter(options = {}) {
  const router = Router();
  const loginRateLimiter = options.loginRateLimiter ?? createLoginRateLimiter();

  router.post('/signup', async (req, res, next) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      // Note: any `role` field sent by the client is stripped by Zod AND hardcoded below.
      const { email, password, name } = parsed.data;

      const existing = await User.findOne({ email });
      if (existing) {
        return next(new AppError(409, 'Email is already registered'));
      }

      const passwordHash = await hashPassword(password);
      const user = await User.create({
        email,
        passwordHash,
        name,
        role: 'fan',
      });

      const safeUser = toSafeUser(user);
      const token = signAccessToken(safeUser);

      return res.status(201).json({
        token,
        user: safeUser,
      });
    } catch (err) {
      if (err?.code === 11000) {
        return next(new AppError(409, 'Email is already registered'));
      }
      return next(err);
    }
  });

  router.post('/login', loginRateLimiter, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const { email, password } = parsed.data;

      const user = await User.findOne({ email }).select('+passwordHash');
      if (!user || !user.passwordHash) {
        return next(new AppError(401, 'Invalid email or password'));
      }

      const matches = await verifyPassword(password, user.passwordHash);
      if (!matches) {
        return next(new AppError(401, 'Invalid email or password'));
      }

      const safeUser = toSafeUser(user);
      const token = signAccessToken(safeUser);

      return res.status(200).json({
        token,
        user: safeUser,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createAuthRouter;
