import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { answerMatchQuestion } from '../services/ai.js';

const askBodySchema = z.object({
  question: z
    .string({ required_error: 'Question is required' })
    .trim()
    .min(1, 'Question cannot be empty')
    .max(240, 'Question must be 240 characters or fewer'),
});

export function createAskRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? env.ASK_RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? env.ASK_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(options.store ? { store: options.store } : {}),
    handler(_req, res) {
      res.status(429).json({
        error: 'Too many questions. Please wait a moment and try again.',
      });
    },
  });
}

export function createAskRouter(options = {}) {
  const router = Router({ mergeParams: true });
  const limiter = options.rateLimiter ?? createAskRateLimiter();
  const askHandler =
    options.answerQuestion ??
    ((params) =>
      answerMatchQuestion({
        ...params,
        llmGenerate: options.llmGenerate,
        llmConfig: options.llmConfig,
      }));

  router.post('/ask', limiter, async (req, res, next) => {
    try {
      const parsed = askBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const result = await askHandler({
        matchId: req.params.id,
        question: parsed.data.question,
      });

      if (!result) {
        return next(new AppError(404, `Match not found: ${req.params.id}`));
      }

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createAskRouter;
