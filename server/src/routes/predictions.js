import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { Prediction, PREDICTION_BUCKETS } from '../models/Prediction.js';
import { getLeaderboard } from '../services/predictions.js';

const createPredictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1),
  bucket: z.enum(PREDICTION_BUCKETS),
});

const leaderboardQuerySchema = z.object({
  scope: z.enum(['all', 'cycle']).default('all'),
});

function toPlain(doc) {
  return typeof doc?.toJSON === 'function' ? doc.toJSON() : doc;
}

export function createPredictionsRouter() {
  const router = Router({ mergeParams: true });

  router.post('/predictions', requireAuth, async (req, res, next) => {
    try {
      const parsed = createPredictionSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const matchId = req.params.id;
      const match = await Match.findOne({ matchId });
      if (!match) {
        return next(new AppError(404, `Match not found: ${matchId}`));
      }

      // Server always enforces current match cycle — ignores any client-sent cycle
      const cycle = match.currentCycle;
      const { innings, over, bucket } = parsed.data;

      if (over > match.oversPerInnings) {
        return next(
          new AppError(400, `Over must be between 1 and ${match.oversPerInnings}`)
        );
      }

      // Lock innings 1 once innings 2 has started
      if (innings < match.currentInnings) {
        return next(new AppError(409, `Innings ${innings} has already ended`));
      }

      // Lock over the moment ANY delivery (legal, wide, or no-ball) exists for that over
      const firstDelivery = await Ball.findOne({
        matchId,
        cycle,
        innings,
        over,
      });

      if (firstDelivery) {
        return next(
          new AppError(
            409,
            `Predictions are locked for innings ${innings}, over ${over}`
          )
        );
      }

      // Also guard against predicting an earlier over if current innings moved ahead
      if (innings === match.currentInnings && over > 1) {
        const laterDelivery = await Ball.findOne({
          matchId,
          cycle,
          innings,
          over: { $gt: over },
        });
        if (laterDelivery) {
          return next(
            new AppError(
              409,
              `Predictions are locked for innings ${innings}, over ${over}`
            )
          );
        }
      }

      const existing = await Prediction.findOne({
        matchId,
        cycle,
        userId: req.user.id,
        innings,
        over,
      });

      if (existing) {
        return next(
          new AppError(
            409,
            `You already submitted a prediction for innings ${innings}, over ${over}`
          )
        );
      }

      const prediction = await Prediction.create({
        matchId,
        cycle,
        userId: req.user.id,
        innings,
        over,
        bucket,
        status: 'pending',
        points: 0,
      });

      return res.status(201).json({
        prediction: toPlain(prediction),
      });
    } catch (err) {
      if (err?.code === 11000) {
        return next(
          new AppError(409, 'You already submitted a prediction for this over')
        );
      }
      return next(err);
    }
  });

  router.get('/leaderboard', async (req, res, next) => {
    try {
      const parsed = leaderboardQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const matchId = req.params.id;
      const match = await Match.findOne({ matchId });
      if (!match) {
        return next(new AppError(404, `Match not found: ${matchId}`));
      }

      const leaderboard = await getLeaderboard(matchId, {
        cycle: parsed.data.scope === 'cycle' ? match.currentCycle : undefined,
      });

      return res.status(200).json({
        matchId,
        cycle: match.currentCycle,
        scope: parsed.data.scope,
        leaderboard,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createPredictionsRouter;
