import http from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Ball, Match, Prediction, User } from '../src/models/index.js';
import {
  computeOverTotalRuns,
  getLeaderboard,
  runsToBucket,
  scoreCompletedOver,
  scorePredictionBucket,
} from '../src/services/predictions.js';
import { DEMO_MATCH_ID, DEMO_MATCH_TEMPLATE, MatchSimulator } from '../src/services/simulator.js';
import { signAccessToken } from '../src/utils/auth.js';
import { createWebSocketHub } from '../src/ws/hub.js';

function createInMemoryPredictionDb() {
  const matches = new Map();
  const balls = [];
  const predictions = [];
  const users = new Map();

  const makePlain = (doc) => {
    const rest = { ...doc };
    delete rest._id;
    delete rest.toJSON;
    return { ...structuredClone(rest), id: String(doc._id) };
  };

  const makeDoc = (raw) => {
    const doc = {
      ...structuredClone(raw),
      _id: raw._id ?? new mongoose.Types.ObjectId().toString(),
      createdAt: raw.createdAt ?? new Date(),
      updatedAt: new Date(),
      toJSON() {
        return makePlain(doc);
      },
    };
    return doc;
  };

  const matchFilter = (item, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (v.$gt !== undefined && !(item[k] > v.$gt)) return false;
        if (v.$lte !== undefined && !(item[k] <= v.$lte)) return false;
      } else if (String(item[k]) !== String(v)) {
        return false;
      }
    }
    return true;
  };

  const makeQuery = (items) => ({
    sort(spec = {}) {
      const [[field, dir]] = Object.entries(spec);
      const sorted = [...items].sort((a, b) => {
        if (a[field] < b[field]) return dir < 0 ? 1 : -1;
        if (a[field] > b[field]) return dir < 0 ? -1 : 1;
        return 0;
      });
      return Promise.resolve(sorted);
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(items).then(onFulfilled, onRejected);
    },
  });

  const installMocks = () => {
    vi.spyOn(Match, 'findOne').mockImplementation(async (filter) => matches.get(filter.matchId) ?? null);
    vi.spyOn(Match, 'findOneAndUpdate').mockImplementation(async (filter, update, opts = {}) => {
      let existing = matches.get(filter.matchId);
      if (!existing && opts.upsert && update.$setOnInsert) {
        existing = makeDoc({
          lastSeq: 0,
          currentCycle: 1,
          currentInnings: 1,
          status: 'live',
          target: null,
          winner: null,
          inningsSummaries: [],
          ...update.$setOnInsert,
        });
        matches.set(existing.matchId, existing);
      }
      if (!existing) return null;
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          existing[k] = Number(existing[k] || 0) + Number(v);
        }
      }
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          existing[k] = v;
        }
      }
      return existing;
    });

    vi.spyOn(Ball, 'findOne').mockImplementation(async (filter) => {
      return balls.find((b) => matchFilter(b, filter)) ?? null;
    });
    vi.spyOn(Ball, 'find').mockImplementation((filter) =>
      makeQuery(balls.filter((b) => matchFilter(b, filter)))
    );
    vi.spyOn(Ball, 'create').mockImplementation(async (data) => {
      const doc = makeDoc(data);
      balls.push(doc);
      return doc;
    });
    vi.spyOn(Ball, 'deleteMany').mockResolvedValue({ deletedCount: 0 });

    vi.spyOn(Prediction, 'findOne').mockImplementation(async (filter) => {
      return predictions.find((p) => matchFilter(p, filter)) ?? null;
    });
    vi.spyOn(Prediction, 'find').mockImplementation((filter) =>
      makeQuery(predictions.filter((p) => matchFilter(p, filter)))
    );
    vi.spyOn(Prediction, 'create').mockImplementation(async (data) => {
      const dup = predictions.find(
        (p) =>
          p.matchId === data.matchId &&
          p.cycle === data.cycle &&
          String(p.userId) === String(data.userId) &&
          p.innings === data.innings &&
          p.over === data.over
      );
      if (dup) {
        const err = new Error('E11000 duplicate key error');
        err.code = 11000;
        throw err;
      }
      const doc = makeDoc(data);
      predictions.push(doc);
      return doc;
    });
    vi.spyOn(Prediction, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
      const found = predictions.find((p) => matchFilter(p, filter));
      if (!found) return null;
      if (update.$set) {
        Object.assign(found, update.$set);
      }
      return found;
    });
    vi.spyOn(Prediction, 'aggregate').mockImplementation(async (pipeline) => {
      const matchStage = pipeline[0]?.$match ?? {};
      const filtered = predictions.filter((p) => matchFilter(p, matchStage));
      const grouped = new Map();
      for (const p of filtered) {
        const uid = String(p.userId);
        if (!grouped.has(uid)) {
          const user = users.get(uid);
          grouped.set(uid, {
            userId: uid,
            name: user?.name ?? 'Fan',
            points: 0,
            scoredPredictions: 0,
            exactHits: 0,
          });
        }
        const entry = grouped.get(uid);
        entry.points += Number(p.points || 0);
        entry.scoredPredictions += 1;
        if (p.points === 10) entry.exactHits += 1;
      }
      return [...grouped.values()].sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
        return a.name.localeCompare(b.name);
      });
    });

    vi.spyOn(User, 'findById').mockImplementation(async (id) => users.get(String(id)) ?? null);
  };

  return { matches, balls, predictions, users, installMocks, makeDoc };
}

describe('Pure prediction bucket & scoring rules', () => {
  it('maps total runs to exact bucket boundaries', () => {
    expect(runsToBucket(0)).toBe('0-5');
    expect(runsToBucket(5)).toBe('0-5');
    expect(runsToBucket(6)).toBe('6-10');
    expect(runsToBucket(10)).toBe('6-10');
    expect(runsToBucket(11)).toBe('11+');
    expect(runsToBucket(24)).toBe('11+');
  });

  it('scores 10 for exact, 3 for adjacent, and 0 for opposite ends', () => {
    expect(scorePredictionBucket('0-5', 4)).toBe(10);
    expect(scorePredictionBucket('6-10', 8)).toBe(10);
    expect(scorePredictionBucket('11+', 15)).toBe(10);

    expect(scorePredictionBucket('0-5', 6)).toBe(3);
    expect(scorePredictionBucket('6-10', 5)).toBe(3);
    expect(scorePredictionBucket('6-10', 11)).toBe(3);
    expect(scorePredictionBucket('11+', 10)).toBe(3);

    expect(scorePredictionBucket('0-5', 11)).toBe(0);
    expect(scorePredictionBucket('11+', 5)).toBe(0);
  });

  it('counts all runs including wides, no-balls, byes, and leg-byes', () => {
    const overBalls = [
      { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false },
      { runsOffBat: 1, extras: 1, extraType: 'no-ball', isLegal: false },
      { runsOffBat: 4, extras: 0, extraType: null, isLegal: true },
      { runsOffBat: 0, extras: 2, extraType: 'bye', isLegal: true },
    ];
    expect(computeOverTotalRuns(overBalls)).toBe(9);
  });
});

describe('Predictions API locking, duplicates, cycle isolation & scoring', () => {
  let db;
  let app;
  let matchDoc;
  let userA;
  let userB;
  let userC;
  let tokenA;
  let tokenB;
  let tokenC;

  beforeEach(() => {
    db = createInMemoryPredictionDb();
    db.installMocks();

    matchDoc = db.makeDoc({
      ...DEMO_MATCH_TEMPLATE,
      lastSeq: 0,
      currentCycle: 1,
      currentInnings: 1,
      status: 'live',
      target: null,
      winner: null,
      inningsSummaries: [],
    });
    db.matches.set(DEMO_MATCH_ID, matchDoc);

    userA = { id: new mongoose.Types.ObjectId().toString(), name: 'Aarav', email: 'a@k.live', role: 'fan' };
    userB = { id: new mongoose.Types.ObjectId().toString(), name: 'Meera', email: 'b@k.live', role: 'fan' };
    userC = { id: new mongoose.Types.ObjectId().toString(), name: 'Zoya', email: 'c@k.live', role: 'fan' };
    db.users.set(userA.id, userA);
    db.users.set(userB.id, userB);
    db.users.set(userC.id, userC);

    tokenA = signAccessToken(userA);
    tokenB = signAccessToken(userB);
    tokenC = signAccessToken(userC);

    app = createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requires authentication and validates innings/over/bucket', async () => {
    const noAuth = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(noAuth.status).toBe(401);

    const badBucket = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '20+' });
    expect(badBucket.status).toBe(400);

    const overTooHigh = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 6, bucket: '6-10' });
    expect(overTooHigh.status).toBe(400);
  });

  it('locks over immediately on wide, no-ball, or legal first delivery, while allowing next over', async () => {
    // Wide locks over 1
    db.balls.push(
      db.makeDoc({
        matchId: DEMO_MATCH_ID,
        seq: 1,
        cycle: 1,
        innings: 1,
        over: 1,
        ball: 1,
        runsOffBat: 0,
        extras: 1,
        extraType: 'wide',
        isLegal: false,
      })
    );

    const lockedByWide = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(lockedByWide.status).toBe(409);

    // Fan CAN still predict over 2 while over 1 is being played
    const nextOverOk = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 2, bucket: '6-10', cycle: 99 }); // client cycle ignored
    expect(nextOverOk.status).toBe(201);
    expect(nextOverOk.body.prediction.cycle).toBe(1);

    // No-ball locks over 2 immediately too
    db.balls.push(
      db.makeDoc({
        matchId: DEMO_MATCH_ID,
        seq: 2,
        cycle: 1,
        innings: 1,
        over: 2,
        ball: 1,
        runsOffBat: 0,
        extras: 1,
        extraType: 'no-ball',
        isLegal: false,
      })
    );

    const lockedByNoBall = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(lockedByNoBall.status).toBe(409);

    // Innings 1 is locked once innings 2 begins
    matchDoc.currentInnings = 2;
    const pastInnings = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ innings: 1, over: 5, bucket: '11+' });
    expect(pastInnings.status).toBe(409);
  });

  it('rejects duplicate predictions in same cycle (409) but allows same over in next cycle', async () => {
    const first = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(dup.status).toBe(409);

    // Advance demo match to cycle 2 -> same user can predict innings 1, over 1 again
    matchDoc.currentCycle = 2;
    const nextCycle = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(nextCycle.status).toBe(201);
    expect(nextCycle.body.prediction.cycle).toBe(2);
  });

  it('scores completed over once (idempotent), counts extras, and ranks leaderboard safely', async () => {
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '6-10' }); // exact -> 10
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ innings: 1, over: 1, bucket: '0-5' }); // adjacent -> 3
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ innings: 1, over: 1, bucket: '11+' }); // adjacent -> 3

    // Over 1 total: 1 (wide) + 1 (no-ball) + 4 + 0 + 0 + 0 + 0 + 0 = 6 runs (bucket 6-10)
    db.balls.push(
      db.makeDoc({ matchId: 'demo', seq: 1, cycle: 1, innings: 1, over: 1, ball: 1, runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false }),
      db.makeDoc({ matchId: 'demo', seq: 2, cycle: 1, innings: 1, over: 1, ball: 1, runsOffBat: 0, extras: 1, extraType: 'no-ball', isLegal: false }),
      db.makeDoc({ matchId: 'demo', seq: 3, cycle: 1, innings: 1, over: 1, ball: 1, runsOffBat: 4, extras: 0, extraType: null, isLegal: true }),
      db.makeDoc({ matchId: 'demo', seq: 4, cycle: 1, innings: 1, over: 1, ball: 2, runsOffBat: 0, extras: 0, extraType: null, isLegal: true }),
      db.makeDoc({ matchId: 'demo', seq: 5, cycle: 1, innings: 1, over: 1, ball: 3, runsOffBat: 0, extras: 0, extraType: null, isLegal: true }),
      db.makeDoc({ matchId: 'demo', seq: 6, cycle: 1, innings: 1, over: 1, ball: 4, runsOffBat: 0, extras: 0, extraType: null, isLegal: true }),
      db.makeDoc({ matchId: 'demo', seq: 7, cycle: 1, innings: 1, over: 1, ball: 5, runsOffBat: 0, extras: 0, extraType: null, isLegal: true }),
      db.makeDoc({ matchId: 'demo', seq: 8, cycle: 1, innings: 1, over: 1, ball: 6, runsOffBat: 0, extras: 0, extraType: null, isLegal: true })
    );

    const firstRun = await scoreCompletedOver({ matchId: 'demo', cycle: 1, innings: 1, over: 1 });
    expect(firstRun).toMatchObject({
      scoredCount: 3,
      actualRuns: 6,
      actualBucket: '6-10',
      alreadyScored: false,
    });

    // Running a second time MUST be a safe no-op
    const secondRun = await scoreCompletedOver({ matchId: 'demo', cycle: 1, innings: 1, over: 1 });
    expect(secondRun).toMatchObject({
      scoredCount: 0,
      actualRuns: 6,
      actualBucket: '6-10',
      alreadyScored: true,
    });

    const res = await request(app).get('/api/matches/demo/leaderboard');
    expect(res.status).toBe(200);
    expect(res.body.leaderboard).toEqual([
      { rank: 1, userId: userA.id, name: 'Aarav', points: 10, scoredPredictions: 1, exactHits: 1 },
      { rank: 2, userId: userB.id, name: 'Meera', points: 3, scoredPredictions: 1, exactHits: 0 },
      { rank: 3, userId: userC.id, name: 'Zoya', points: 3, scoredPredictions: 1, exactHits: 0 },
    ]);
    expect(res.body.leaderboard[0].email).toBeUndefined();
    expect(res.body.leaderboard[0].passwordHash).toBeUndefined();
  });

  it('pushes leaderboard updates over WebSocket when an over finishes', async () => {
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '6-10' }); // 6 singles -> 6 runs -> exact 10 pts

    const server = http.createServer();
    const hub = createWebSocketHub(server, {
      loadMissedBalls: async () => [],
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const messages = [];
    ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
    await new Promise((resolve) => ws.once('open', resolve));
    await new Promise((resolve) => {
      const t = setInterval(() => {
        if (messages.some((m) => m.type === 'ready')) {
          clearInterval(t);
          resolve();
        }
      }, 10);
    });

    const sim = new MatchSimulator({
      matchId: DEMO_MATCH_ID,
      rng: () => 0.3, // always 'single' (1 run, legal ball)
      onBall: (payload) =>
        hub.broadcastBall({
          matchId: payload.match.matchId,
          ball: payload.ball,
          scorecard: payload.scorecard,
        }),
      onOverComplete: async ({ matchId, cycle, innings, over, inningsComplete }) => {
        const result = await scoreCompletedOver({
          matchId,
          cycle,
          innings,
          over,
          allowPartialInningsEnd: inningsComplete,
        });
        if (!result.skipped) {
          const leaderboard = await getLeaderboard(matchId);
          hub.broadcastEvent(matchId, {
            type: 'leaderboard',
            matchId,
            cycle,
            innings,
            over,
            actualRuns: result.actualRuns,
            actualBucket: result.actualBucket,
            leaderboard,
          });
        }
      },
    });
    await sim.init();

    for (let i = 0; i < 6; i += 1) {
      await sim.tick();
    }

    await new Promise((resolve, reject) => {
      const start = Date.now();
      const t = setInterval(() => {
        if (messages.some((m) => m.type === 'leaderboard')) {
          clearInterval(t);
          resolve();
        } else if (Date.now() - start > 2000) {
          clearInterval(t);
          reject(new Error('Timed out waiting for leaderboard WS event'));
        }
      }, 10);
    });

    const lbEvent = messages.find((m) => m.type === 'leaderboard');
    expect(lbEvent).toMatchObject({
      type: 'leaderboard',
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      actualRuns: 6,
      actualBucket: '6-10',
    });
    expect(lbEvent.leaderboard[0]).toMatchObject({
      rank: 1,
      userId: userA.id,
      name: 'Aarav',
      points: 10,
    });

    ws.close();
    await hub.close();
    await new Promise((r) => server.close(r));
  });
});
