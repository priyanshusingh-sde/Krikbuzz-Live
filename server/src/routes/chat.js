import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { Match } from '../models/Match.js';
import { createSlidingWindowLimiter } from '../services/chatRateLimit.js';
import { moderateChatMessage } from '../services/moderation.js';

export const CHAT_MAX_LENGTH = 280;

const chatBodySchema = z.object({
  text: z
    .string({ required_error: 'Message text is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(CHAT_MAX_LENGTH, `Message must be ${CHAT_MAX_LENGTH} characters or fewer`),
});

function toSafeChatMessage(doc) {
  const plain = typeof doc?.toJSON === 'function' ? doc.toJSON() : doc;
  return {
    id: plain.id ?? String(plain._id),
    matchId: plain.matchId,
    userId: String(plain.userId),
    userName: plain.userName,
    text: plain.text,
    createdAt: plain.createdAt,
  };
}

export function createChatRouter(options = {}) {
  const router = Router({ mergeParams: true });
  const rateLimiter = options.rateLimiter ?? createSlidingWindowLimiter();
  const moderate = options.moderate ?? moderateChatMessage;
  const onChatMessage = options.onChatMessage ?? null;

  // Shared chat history so multiple users joining at different times see the exact same chat
  router.get('/chat', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const match = await Match.findOne({ matchId });
      if (!match) {
        return next(new AppError(404, `Match not found: ${matchId}`));
      }

      const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
      const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;

      const query = ChatMessage.find({ matchId });
      const sorted = typeof query.sort === 'function' ? query.sort({ createdAt: -1 }) : query;
      const limited =
        typeof sorted.limit === 'function' ? await sorted.limit(limit) : (await sorted).slice(0, limit);

      const ordered = [...limited].reverse().map(toSafeChatMessage);
      return res.status(200).json({ messages: ordered });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/chat', requireAuth, async (req, res, next) => {
    try {
      const parsed = chatBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const matchId = req.params.id;
      const match = await Match.findOne({ matchId });
      if (!match) {
        return next(new AppError(404, `Match not found: ${matchId}`));
      }

      // Enforce per-user sliding window (5 messages / 10 seconds) BEFORE LLM moderation
      const rate = await rateLimiter.consume(req.user.id);
      if (!rate.allowed) {
        const retryAfterSec = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
        res.set('Retry-After', String(retryAfterSec));
        return next(
          new AppError(429, 'Rate limit exceeded: max 5 messages per 10 seconds', {
            retryAfterMs: rate.retryAfterMs,
          })
        );
      }

      // Two-layer moderation (local English/Hinglish blocklist -> LLM classifier with timeout)
      const moderation = await moderate(parsed.data.text);
      if (!moderation.allowed) {
        return next(
          new AppError(422, 'Message blocked by moderation', {
            reason: moderation.reason || 'Message violates community guidelines',
            layer: moderation.layer,
          })
        );
      }

      const saved = await ChatMessage.create({
        matchId,
        userId: req.user.id,
        userName: req.user.name,
        text: parsed.data.text,
        moderated: false,
        moderationReason: null,
      });

      const message = toSafeChatMessage(saved);

      if (onChatMessage) {
        onChatMessage({ matchId, message });
      }

      return res.status(201).json({ message });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createChatRouter;
