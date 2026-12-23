import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { EmailAlertSubscription } from '../models/EmailAlertSubscription.js';
import { createEmailAlertService } from '../services/emailAlerts.js';

const toggleSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  enabled: z.boolean().optional(),
});

export function createAlertsRouter(options = {}) {
  const router = Router();
  const emailAlertService = options.emailAlertService ?? createEmailAlertService();

  router.get('/status', requireAuth, async (req, res, next) => {
    try {
      const matchId = String(req.query.matchId || 'demo').trim();
      const existing = await EmailAlertSubscription.findOne({
        matchId,
        userId: req.user.id,
      });
      return res.status(200).json({
        matchId,
        subscribed: Boolean(existing?.enabled),
        email: req.user.email,
        smtpConfigured: emailAlertService.smtpConfigured,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/toggle', requireAuth, async (req, res, next) => {
    try {
      const parsed = toggleSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return next(parsed.error);
      }

      const { matchId } = parsed.data;
      const existing = await EmailAlertSubscription.findOne({
        matchId,
        userId: req.user.id,
      });

      const nextEnabled =
        parsed.data.enabled !== undefined ? parsed.data.enabled : !existing?.enabled;

      await EmailAlertSubscription.findOneAndUpdate(
        { matchId, userId: req.user.id },
        {
          $set: {
            matchId,
            userId: req.user.id,
            email: req.user.email,
            enabled: nextEnabled,
          },
        },
        { upsert: true, new: true }
      );

      let confirmationMode = null;
      if (nextEnabled) {
        const result = await emailAlertService.sendConfirmationEmail({
          to: req.user.email,
          name: req.user.name,
          matchId,
        });
        confirmationMode = result.mode;
      }

      return res.status(200).json({
        matchId,
        subscribed: nextEnabled,
        email: req.user.email,
        smtpConfigured: emailAlertService.smtpConfigured,
        confirmationMode,
        message: nextEnabled
          ? emailAlertService.smtpConfigured
            ? `Email alerts sent to ${req.user.email}`
            : `Alerts active for ${req.user.email} (set Gmail SMTP in server/.env to deliver to inbox)`
          : 'Email alerts turned off',
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createAlertsRouter;
