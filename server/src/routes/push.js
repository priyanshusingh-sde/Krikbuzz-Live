import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import { PushSubscription } from '../models/PushSubscription.js';
import { createPushService } from '../services/push.js';

const subscribeSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  subscription: z.object({
    endpoint: z.string().url('Valid push endpoint URL required'),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url('Valid push endpoint URL required'),
});

export function createPushRouter(options = {}) {
  const router = Router();
  const pushService = options.pushService ?? createPushService();

  router.get('/public-key', (_req, res) => {
    res.status(200).json({
      enabled: pushService.enabled,
      publicKey: pushService.publicKey,
    });
  });

  router.post('/subscribe', async (req, res, next) => {
    try {
      const parsed = subscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }
      if (!pushService.enabled) {
        return next(new AppError(503, 'Web Push is not configured on this server'));
      }

      const { matchId, subscription } = parsed.data;
      await PushSubscription.findOneAndUpdate(
        { endpoint: subscription.endpoint },
        {
          $set: {
            endpoint: subscription.endpoint,
            keys: subscription.keys,
            matchId,
          },
        },
        { upsert: true, new: true }
      );

      return res.status(201).json({ subscribed: true, matchId });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/subscribe', async (req, res, next) => {
    try {
      const parsed = unsubscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }
      await PushSubscription.deleteOne({ endpoint: parsed.data.endpoint });
      return res.status(200).json({ unsubscribed: true });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createPushRouter;
