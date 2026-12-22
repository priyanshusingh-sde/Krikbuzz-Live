import mongoose from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Ball, ChatMessage, Match, Prediction, User } from '../src/models/index.js';
import {
  DEMO_MATCH_ID,
  DEMO_MATCH_TEMPLATE,
  MatchSimulator,
  advanceStateAfterBall,
} from '../src/services/simulator.js';
import { signAccessToken } from '../src/utils/auth.js';

function createInMemoryCricketDb() {
  const matches = new Map();
  const balls = [];
  const predictions = [];
  const users = new Map();

  const makeMatchDoc = (raw) => {
    const doc = {
      ...structuredClone(raw),
      _id: raw._id ?? new mongoose.Types.ObjectId().toString(),
      createdAt: raw.createdAt ?? new Date(),
      updatedAt: new Date(),
      toJSON() {
        const rest = { ...doc };
        delete rest._id;
        delete rest.toJSON;
        return { ...structuredClone(rest), id: String(doc._id) };
      },
    };
    return doc;
  };

  const makeBallDoc = (raw) => {
    const doc = {
      ...structuredClone(raw),
      _id: raw._id ?? new mongoose.Types.ObjectId().toString(),
      createdAt: raw.createdAt ?? new Date(),
      updatedAt: new Date(),
      toJSON() {
        const rest = { ...doc };
        delete rest._id;
        delete rest.toJSON;
        return { ...structuredClone(rest), id: String(doc._id) };
      },
    };
    return doc;
  };

  const filterBalls = (filter = {}) =>
    balls.filter((b) => {
      if (filter.matchId !== undefined && b.matchId !== filter.matchId) return false;
      if (filter.cycle !== undefined) {
        if (typeof filter.cycle === 'object' && filter.cycle.$lte !== undefined) {
          if (!(b.cycle <= filter.cycle.$lte)) return false;
        } else if (b.cycle !== filter.cycle) {
          return false;
        }
      }
      if (filter.seq !== undefined) {
        if (typeof filter.seq === 'object' && filter.seq.$gt !== undefined) {
          if (!(b.seq > filter.seq.$gt)) return false;
        } else if (b.seq !== filter.seq) {
          return false;
        }
      }
      return true;
    });

  const makeSortableQuery = (items) => ({
    sort(spec = {}) {
      const [[field, dir]] = Object.entries(spec);
      const sorted = [...items].sort((a, b) => {
        const av = a[field] ?? 0;
        const bv = b[field] ?? 0;
        if (av < bv) return dir < 0 ? 1 : -1;
        if (av > bv) return dir < 0 ? -1 : 1;
        return 0;
      });
      return Promise.resolve(sorted);
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(items).then(onFulfilled, onRejected);
    },
  });

  const installMocks = () => {
    vi.spyOn(Match, 'find').mockImplementation(() => makeSortableQuery([...matches.values()]));
    vi.spyOn(Match, 'findOne').mockImplementation(async (filter) => {
      return matches.get(filter.matchId) ?? null;
    });
    vi.spyOn(Match, 'findOneAndUpdate').mockImplementation(async (filter, update, opts = {}) => {
      let existing = matches.get(filter.matchId);
      if (!existing && opts.upsert && update.$setOnInsert) {
        existing = makeMatchDoc({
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
      existing.updatedAt = new Date();
      return existing;
    });

    vi.spyOn(Ball, 'create').mockImplementation(async (data) => {
      const dup = balls.find((b) => b.matchId === data.matchId && b.seq === data.seq);
      if (dup) {
        const err = new Error('E11000 duplicate key error on (matchId, seq)');
        err.code = 11000;
        throw err;
      }
      const doc = makeBallDoc(data);
      balls.push(doc);
      return doc;
    });

    vi.spyOn(Ball, 'find').mockImplementation((filter) => makeSortableQuery(filterBalls(filter)));

    vi.spyOn(Ball, 'deleteMany').mockImplementation(async (filter) => {
      const toDelete = new Set(filterBalls(filter));
      let deletedCount = 0;
      for (let i = balls.length - 1; i >= 0; i -= 1) {
        if (toDelete.has(balls[i])) {
          balls.splice(i, 1);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    });

    vi.spyOn(Prediction, 'deleteMany').mockImplementation(async (filter) => {
      let deletedCount = 0;
      for (let i = predictions.length - 1; i >= 0; i -= 1) {
        const p = predictions[i];
        const matchOk = !filter.matchId || p.matchId === filter.matchId;
        const cycleOk =
          !filter.cycle ||
          (typeof filter.cycle === 'object' && p.cycle <= filter.cycle.$lte);
        if (matchOk && cycleOk) {
          predictions.splice(i, 1);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    });

    vi.spyOn(User, 'findById').mockImplementation(async (id) => users.get(String(id)) ?? null);
  };

  return { matches, balls, predictions, users, installMocks, makeMatchDoc };
}

describe('Domain Mongoose schemas & indexes', () => {
  it('Ball defines unique compound index on (matchId, seq)', () => {
    const indexes = Ball.schema.indexes();
    const hasUniqueSeq = indexes.some(
      ([fields, opts]) => fields.matchId === 1 && fields.seq === 1 && opts?.unique === true
    );
    expect(hasUniqueSeq).toBe(true);
  });

  it('Prediction defines unique index per user/over/cycle and restricts bucket values', () => {
    const indexes = Prediction.schema.indexes();
    const hasUniquePred = indexes.some(
      ([fields, opts]) =>
        fields.matchId === 1 &&
        fields.cycle === 1 &&
        fields.userId === 1 &&
        fields.innings === 1 &&
        fields.over === 1 &&
        opts?.unique === true
    );
    expect(hasUniquePred).toBe(true);

    const invalid = new Prediction({
      matchId: 'demo',
      cycle: 1,
      userId: new mongoose.Types.ObjectId(),
      innings: 1,
      over: 2,
      bucket: '20+',
    });
    expect(invalid.validateSync()?.errors?.bucket).toBeDefined();
  });

  it('ChatMessage validates required text', () => {
    const emptyMsg = new ChatMessage({
      matchId: 'demo',
      userId: new mongoose.Types.ObjectId(),
      userName: 'Fan',
      text: '',
    });
    expect(emptyMsg.validateSync()?.errors?.text).toBeDefined();
  });

  it('Match requires exactly 2 teams', () => {
    const bad = new Match({
      matchId: 'bad',
      title: 'Invalid',
      teams: [{ name: 'Solo', shortName: 'SOL' }],
    });
    expect(bad.validateSync()?.errors?.teams).toBeDefined();
  });
});

describe('MatchSimulator behavior', () => {
  let db;

  beforeEach(() => {
    db = createInMemoryCricketDb();
    db.installMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rotates strike on odd runs and swaps strike + changes bowler at over end', () => {
    const match = DEMO_MATCH_TEMPLATE;
    let state = {
      cycle: 1,
      innings: 1,
      target: null,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      striker: 'Aarav Sen',
      nonStriker: 'Rohan Mehta',
      nextBatterIdx: 2,
      bowlerIdx: 0,
      bowler: 'Ritvik Bose',
      inningsComplete: false,
    };

    // Single rotates strike
    state = advanceStateAfterBall(
      state,
      { runsOffBat: 1, extras: 0, isLegal: true, wicket: null },
      match
    );
    expect(state.striker).toBe('Rohan Mehta');
    expect(state.nonStriker).toBe('Aarav Sen');

    // Wide does NOT advance legalBalls or rotate strike
    state = advanceStateAfterBall(
      state,
      { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, wicket: null },
      match
    );
    expect(state.legalBalls).toBe(1);
    expect(state.striker).toBe('Rohan Mehta');

    // 4 dot balls + 1 dot ball finish the over -> swap strike & change bowler
    for (let i = 0; i < 5; i += 1) {
      state = advanceStateAfterBall(
        state,
        { runsOffBat: 0, extras: 0, isLegal: true, wicket: null },
        match
      );
    }
    expect(state.legalBalls).toBe(6);
    expect(state.striker).toBe('Aarav Sen');
    expect(state.bowler).toBe('Varun Pillai');
    expect(state.bowler).not.toBe('Ritvik Bose');
  });

  it('uses findOneAndUpdate $inc for seq, loops across innings and cycles, and prunes old cycles', async () => {
    const matchDoc = db.makeMatchDoc({
      ...DEMO_MATCH_TEMPLATE,
      oversPerInnings: 1, // short match for fast full-loop verification
      lastSeq: 0,
      currentCycle: 1,
      currentInnings: 1,
      status: 'live',
      target: null,
      winner: null,
    });
    db.matches.set(DEMO_MATCH_ID, matchDoc);

    // Deterministic RNG always returning 0.3 -> weighted outcome 'single' (legal ball, 1 run)
    const sim = new MatchSimulator({
      matchId: DEMO_MATCH_ID,
      keepCycles: 2,
      rng: () => 0.3,
    });
    await sim.init();

    // 6 balls for innings 1 -> innings_break
    for (let i = 0; i < 6; i += 1) {
      await sim.tick();
    }
    expect(matchDoc.status).toBe('innings_break');
    expect(matchDoc.target).toBe(7);

    // Next ball seamlessly starts innings 2 (seq 7)
    const inn2First = await sim.tick();
    expect(inn2First.ball.seq).toBe(7);
    expect(inn2First.ball.innings).toBe(2);
    expect(inn2First.ball.cycle).toBe(1);

    // 5 more singles tie/finish innings 2 -> 6 more balls finish cycle 1 (total 12)
    for (let i = 0; i < 5; i += 1) {
      await sim.tick();
    }
    expect(matchDoc.status).toBe('completed');
    expect(matchDoc.lastSeq).toBe(12);

    // Tick starts cycle 2 with seq 13 (seq never resets!)
    const cycle2Ball = await sim.tick();
    expect(cycle2Ball.ball.cycle).toBe(2);
    expect(cycle2Ball.ball.innings).toBe(1);
    expect(cycle2Ball.ball.seq).toBe(13);

    // Play through rest of cycle 2 (11 more balls: seq 14..24) and start cycle 3 -> cycle 1 gets pruned
    for (let i = 0; i < 11; i += 1) {
      await sim.tick();
    }
    const cycle3Ball = await sim.tick();
    expect(cycle3Ball.ball.cycle).toBe(3);
    expect(cycle3Ball.ball.seq).toBe(25);
    expect(db.balls.some((b) => b.cycle === 1)).toBe(false);
    expect(db.balls.some((b) => b.cycle === 2)).toBe(true);
    expect(db.balls.some((b) => b.cycle === 3)).toBe(true);

    // Confirm atomic $inc was used
    expect(Match.findOneAndUpdate).toHaveBeenCalledWith(
      { matchId: DEMO_MATCH_ID },
      { $inc: { lastSeq: 1 } },
      { new: true }
    );
  });

  it('resumes from DB state on restart without resetting seq or overs', async () => {
    const sim1 = new MatchSimulator({ matchId: DEMO_MATCH_ID, rng: () => 0.3 });
    await sim1.init();
    await sim1.tick(); // seq 1
    await sim1.tick(); // seq 2
    await sim1.tick(); // seq 3

    // Brand new simulator instance simulating process restart
    const sim2 = new MatchSimulator({ matchId: DEMO_MATCH_ID, rng: () => 0.3 });
    await sim2.init();
    const next = await sim2.tick();

    expect(next.ball.seq).toBe(4);
    expect(next.ball.cycle).toBe(1);
    expect(next.ball.innings).toBe(1);
    expect(next.ball.over).toBe(1);
    expect(next.ball.ball).toBe(4);
    expect(next.scorecard.runs).toBe(4);
    expect(next.scorecard.overs).toBe('0.4');
  });
});

describe('Matches API contract', () => {
  let db;
  let app;
  let fanToken;
  let adminToken;

  beforeEach(() => {
    db = createInMemoryCricketDb();
    db.installMocks();

    const fanId = new mongoose.Types.ObjectId().toString();
    const adminId = new mongoose.Types.ObjectId().toString();
    const fanUser = { id: fanId, email: 'fan@k.live', name: 'Fan', role: 'fan' };
    const adminUser = { id: adminId, email: 'admin@k.live', name: 'Admin', role: 'admin' };
    db.users.set(fanId, fanUser);
    db.users.set(adminId, adminUser);

    fanToken = signAccessToken(fanUser);
    adminToken = signAccessToken(adminUser);

    const sim = new MatchSimulator({ matchId: DEMO_MATCH_ID, rng: () => 0.5 });
    const simulators = new Map([[DEMO_MATCH_ID, sim]]);
    app = createApp({ simulators });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('POST /api/matches/:id/simulate enforces admin-only access (401 / 403 / 201)', async () => {
    const noAuth = await request(app).post('/api/matches/demo/simulate');
    expect(noAuth.status).toBe(401);

    const fanRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanRes.status).toBe(403);

    const adminRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 3 });

    expect(adminRes.status).toBe(201);
    expect(adminRes.body.balls).toHaveLength(3);
    expect(adminRes.body.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(adminRes.body.scorecard).toBeDefined();
  });

  it('GET /api/matches returns matches with computed scorecard', async () => {
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 2 });

    const res = await request(app).get('/api/matches');
    expect(res.status).toBe(200);
    expect(res.body.matches).toHaveLength(1);
    expect(res.body.matches[0].matchId).toBe('demo');
    expect(res.body.matches[0].scorecard).toMatchObject({
      currentInnings: 1,
      lastSeq: 2,
    });
  });

  it('GET /api/matches/:id/balls?since=<seq> returns ordered balls strictly after seq', async () => {
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 5 });

    const res = await request(app).get('/api/matches/demo/balls?since=2');
    expect(res.status).toBe(200);
    expect(res.body.balls.map((b) => b.seq)).toEqual([3, 4, 5]);

    const allRes = await request(app).get('/api/matches/demo/balls');
    expect(allRes.status).toBe(200);
    expect(allRes.body.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-1');
    expect(badSince.status).toBe(400);

    const missing = await request(app).get('/api/matches/nope/balls?since=0');
    expect(missing.status).toBe(404);
  });
});
