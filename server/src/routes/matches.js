import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { computeMatchScorecard } from '../services/scorecard.js';
import { MatchSimulator } from '../services/simulator.js';

const sinceQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

const simulateBodySchema = z.object({
  count: z.coerce.number().int().min(1).max(30).default(1),
});

function toPlain(doc) {
  return typeof doc?.toJSON === 'function' ? doc.toJSON() : doc;
}

export function createMatchesRouter(options = {}) {
  const router = Router();
  const simulators = options.simulators ?? new Map();
  const onBall = options.onBall ?? null;
  const onOverComplete = options.onOverComplete ?? null;
  const onInningsComplete = options.onInningsComplete ?? null;

  const getOrCreateSimulator = async (matchId) => {
    if (simulators.has(matchId)) {
      return simulators.get(matchId);
    }
    const sim = new MatchSimulator({ matchId, onBall, onOverComplete, onInningsComplete });
    await sim.init();
    simulators.set(matchId, sim);
    return sim;
  };

  router.get('/', async (_req, res, next) => {
    try {
      const matches = await Match.find().sort({ createdAt: 1 });
      const results = await Promise.all(
        matches.map(async (match) => {
          const matchObj = toPlain(match);
          const cycleBalls = await Ball.find({
            matchId: matchObj.matchId,
            cycle: matchObj.currentCycle,
          }).sort({ seq: 1 });

          const plainBalls = cycleBalls.map(toPlain);
          const scorecard = computeMatchScorecard(plainBalls, {
            oversPerInnings: matchObj.oversPerInnings,
            maxWickets: Math.max(1, (matchObj.teams?.[0]?.squad?.length || 11) - 1),
            teams: matchObj.teams,
          });

          return {
            ...matchObj,
            scorecard,
          };
        })
      );

      return res.status(200).json({ matches: results });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/balls', async (req, res, next) => {
    try {
      const parsed = sinceQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const matchId = req.params.id;
      const match = await Match.findOne({ matchId });
      if (!match) {
        return next(new AppError(404, `Match not found: ${matchId}`));
      }

      const balls = await Ball.find({
        matchId,
        seq: { $gt: parsed.data.since },
      }).sort({ seq: 1 });

      return res.status(200).json({
        balls: balls.map(toPlain),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const parsed = simulateBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return next(parsed.error);
      }

      const matchId = req.params.id;
      const existing = await Match.findOne({ matchId });
      if (!existing && matchId !== 'demo') {
        return next(new AppError(404, `Match not found: ${matchId}`));
      }

      const simulator = await getOrCreateSimulator(matchId);
      const emitted = [];
      let lastResult = null;

      for (let i = 0; i < parsed.data.count; i += 1) {
        lastResult = await simulator.enqueueTick();
        emitted.push(lastResult.ball);
      }

      return res.status(201).json({
        ball: lastResult.ball,
        balls: emitted,
        scorecard: lastResult.scorecard,
        match: lastResult.match,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createMatchesRouter;
