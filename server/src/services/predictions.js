import { Ball } from '../models/Ball.js';
import { Prediction, PREDICTION_BUCKETS } from '../models/Prediction.js';

export const EXACT_BUCKET_POINTS = 10;
export const ADJACENT_BUCKET_POINTS = 3;
export const MISS_BUCKET_POINTS = 0;

export function runsToBucket(totalRuns) {
  const runs = Math.max(0, Number(totalRuns || 0));
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(predictedBucket, actualRuns) {
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  if (predictedIdx === -1) {
    throw new Error(`Invalid prediction bucket: ${predictedBucket}`);
  }
  const actualBucket = runsToBucket(actualRuns);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const distance = Math.abs(predictedIdx - actualIdx);

  if (distance === 0) return EXACT_BUCKET_POINTS;
  if (distance === 1) return ADJACENT_BUCKET_POINTS;
  return MISS_BUCKET_POINTS;
}

export function computeOverTotalRuns(balls = []) {
  return balls.reduce(
    (sum, ball) => sum + Number(ball.runsOffBat || 0) + Number(ball.extras || 0),
    0
  );
}

/**
 * Idempotently scores all pending predictions for a finished over.
 * Safe to invoke multiple times or concurrently: only documents with status === 'pending'
 * are atomically transitioned to 'scored'.
 */
export async function scoreCompletedOver({
  matchId,
  cycle,
  innings,
  over,
  allowPartialInningsEnd = false,
}) {
  const overBalls = await Ball.find({ matchId, cycle, innings, over }).sort({ seq: 1 });
  const legalBalls = overBalls.filter((b) => b.isLegal !== false).length;

  if (overBalls.length === 0 || (legalBalls < 6 && !allowPartialInningsEnd)) {
    return {
      scoredCount: 0,
      actualRuns: null,
      actualBucket: null,
      alreadyScored: false,
      skipped: true,
    };
  }

  const actualRuns = computeOverTotalRuns(overBalls);
  const actualBucket = runsToBucket(actualRuns);

  const pending = await Prediction.find({
    matchId,
    cycle,
    innings,
    over,
    status: 'pending',
  });

  if (pending.length === 0) {
    return {
      scoredCount: 0,
      actualRuns,
      actualBucket,
      alreadyScored: true,
      skipped: false,
    };
  }

  const now = new Date();
  let scoredCount = 0;

  for (const pred of pending) {
    const points = scorePredictionBucket(pred.bucket, actualRuns);
    const updated = await Prediction.findOneAndUpdate(
      { _id: pred._id, status: 'pending' },
      {
        $set: {
          status: 'scored',
          actualRuns,
          points,
          scoredAt: now,
        },
      },
      { new: true }
    );
    if (updated) {
      scoredCount += 1;
    }
  }

  return {
    scoredCount,
    actualRuns,
    actualBucket,
    alreadyScored: scoredCount === 0,
    skipped: false,
  };
}

export async function getLeaderboard(matchId, options = {}) {
  const matchStage = {
    matchId,
    status: 'scored',
  };

  if (options.cycle !== undefined && options.cycle !== null) {
    matchStage.cycle = Number(options.cycle);
  }

  const rows = await Prediction.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: '$userId',
        points: { $sum: '$points' },
        scoredPredictions: { $sum: 1 },
        exactHits: {
          $sum: {
            $cond: [{ $eq: ['$points', EXACT_BUCKET_POINTS] }, 1, 0],
          },
        },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'user',
      },
    },
    {
      $unwind: {
        path: '$user',
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $project: {
        _id: 0,
        userId: { $toString: '$_id' },
        name: { $ifNull: ['$user.name', 'Fan'] },
        points: 1,
        scoredPredictions: 1,
        exactHits: 1,
      },
    },
    {
      $sort: {
        points: -1,
        exactHits: -1,
        name: 1,
      },
    },
  ]);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.userId,
    name: row.name,
    points: row.points,
    scoredPredictions: row.scoredPredictions,
    exactHits: row.exactHits,
  }));
}
