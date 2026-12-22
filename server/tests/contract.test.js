import http from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Ball, ChatMessage, Match, Prediction, User } from '../src/models/index.js';
import { createSlidingWindowLimiter } from '../src/services/chatRateLimit.js';
import { getLeaderboard, scoreCompletedOver } from '../src/services/predictions.js';
import { DEMO_MATCH_ID, DEMO_MATCH_TEMPLATE, MatchSimulator } from '../src/services/simulator.js';
import { createWebSocketHub } from '../src/ws/hub.js';

function createContractDb() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const matches = new Map();
  const balls = [];
  const predictions = [];
  const chats = [];

  const toPlainObj = (doc) => {
    const rest = { ...doc };
    delete rest._id;
    delete rest.toJSON;
    delete rest.save;
    delete rest.passwordHash;
    return { ...structuredClone(rest), id: String(doc._id) };
  };

  const makeDoc = (raw) => {
    const _id = raw._id ?? new mongoose.Types.ObjectId().toString();
    const doc = {
      ...structuredClone(raw),
      _id,
      id: String(_id),
      createdAt: raw.createdAt ?? new Date(),
      updatedAt: new Date(),
      toJSON() {
        return toPlainObj(doc);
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
    select() {
      return this;
    },
    sort(spec = {}) {
      const [[field, dir]] = Object.entries(spec);
      return Promise.resolve(
        [...items].sort((a, b) => {
          if (a[field] < b[field]) return dir < 0 ? 1 : -1;
          if (a[field] > b[field]) return dir < 0 ? -1 : 1;
          return 0;
        })
      );
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(items).then(onFulfilled, onRejected);
    },
  });

  const install = () => {
    vi.spyOn(User, 'findOne').mockImplementation((f) => {
      const found = usersByEmail.get(f?.email?.toLowerCase()) ?? null;
      return makeQuery(found);
    });
    vi.spyOn(User, 'findById').mockImplementation((id) =>
      makeQuery(usersById.get(String(id)) ?? null)
    );
    vi.spyOn(User, 'create').mockImplementation(async (data) => {
      const email = data.email.toLowerCase();
      if (usersByEmail.has(email)) {
        const err = new Error('E11000');
        err.code = 11000;
        throw err;
      }
      const doc = makeDoc({ ...data, email });
      usersById.set(doc.id, doc);
      usersByEmail.set(email, doc);
      return doc;
    });

    vi.spyOn(Match, 'find').mockImplementation(() => makeQuery([...matches.values()]));
    vi.spyOn(Match, 'findOne').mockImplementation(async (f) => matches.get(f.matchId) ?? null);
    vi.spyOn(Match, 'findOneAndUpdate').mockImplementation(async (f, update, opts = {}) => {
      let existing = matches.get(f.matchId);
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
      if (update.$set) Object.assign(existing, update.$set);
      return existing;
    });

    vi.spyOn(Ball, 'create').mockImplementation(async (data) => {
      const doc = makeDoc(data);
      balls.push(doc);
      return doc;
    });
    vi.spyOn(Ball, 'findOne').mockImplementation(
      async (f) => balls.find((b) => matchFilter(b, f)) ?? null
    );
    vi.spyOn(Ball, 'find').mockImplementation((f) =>
      makeQuery(balls.filter((b) => matchFilter(b, f)))
    );
    vi.spyOn(Ball, 'deleteMany').mockResolvedValue({ deletedCount: 0 });

    vi.spyOn(Prediction, 'findOne').mockImplementation(
      async (f) => predictions.find((p) => matchFilter(p, f)) ?? null
    );
    vi.spyOn(Prediction, 'find').mockImplementation((f) =>
      makeQuery(predictions.filter((p) => matchFilter(p, f)))
    );
    vi.spyOn(Prediction, 'create').mockImplementation(async (data) => {
      const doc = makeDoc(data);
      predictions.push(doc);
      return doc;
    });
    vi.spyOn(Prediction, 'findOneAndUpdate').mockImplementation(async (f, update) => {
      const found = predictions.find((p) => matchFilter(p, f));
      if (!found) return null;
      if (update.$set) Object.assign(found, update.$set);
      return found;
    });
    vi.spyOn(Prediction, 'aggregate').mockImplementation(async (pipeline) => {
      const filtered = predictions.filter((p) => matchFilter(p, pipeline[0]?.$match ?? {}));
      const map = new Map();
      for (const p of filtered) {
        const uid = String(p.userId);
        if (!map.has(uid)) {
          map.set(uid, {
            userId: uid,
            name: usersById.get(uid)?.name ?? 'Fan',
            points: 0,
            scoredPredictions: 0,
            exactHits: 0,
          });
        }
        const entry = map.get(uid);
        entry.points += Number(p.points || 0);
        entry.scoredPredictions += 1;
        if (p.points === 10) entry.exactHits += 1;
      }
      return [...map.values()].sort((a, b) => b.points - a.points);
    });

    vi.spyOn(ChatMessage, 'create').mockImplementation(async (data) => {
      const doc = makeDoc(data);
      chats.push(doc);
      return doc;
    });
  };

  return { usersById, usersByEmail, matches, balls, predictions, chats, makeDoc, install };
}

describe('Full API & WebSocket contract suite', () => {
  let db;
  let server;
  let hub;
  let app;
  let baseHttp;
  let baseWs;

  beforeEach(async () => {
    db = createContractDb();
    db.install();
    db.matches.set(
      DEMO_MATCH_ID,
      db.makeDoc({
        ...DEMO_MATCH_TEMPLATE,
        lastSeq: 0,
        currentCycle: 1,
        currentInnings: 1,
        status: 'live',
        target: null,
        winner: null,
        inningsSummaries: [],
      })
    );

    const onBall = ({ match, ball, scorecard }) =>
      hub.broadcastBall({ matchId: match.matchId, ball, scorecard });

    const onOverComplete = async ({ matchId, cycle, innings, over, inningsComplete }) => {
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
    };

    const sim = new MatchSimulator({
      matchId: DEMO_MATCH_ID,
      rng: () => 0.3, // deterministic single -> 6 runs/over
      onBall,
      onOverComplete,
    });
    await sim.init();

    app = createApp({
      simulators: new Map([[DEMO_MATCH_ID, sim]]),
      onBall,
      onOverComplete,
      chatRateLimiter: createSlidingWindowLimiter({ max: 5, windowMs: 10_000 }),
      moderateChat: async (text) => ({
        allowed: !/abuse/i.test(text),
        layer: 'test',
        reason: /abuse/i.test(text) ? 'Abusive language' : null,
      }),
      onChatMessage: ({ matchId, message }) =>
        hub.broadcastEvent(matchId, { type: 'chat', matchId, message }),
      llmGenerate: null,
    });

    server = http.createServer(app);
    hub = createWebSocketHub(server, { path: '/ws' });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    baseHttp = `http://127.0.0.1:${port}`;
    baseWs = `ws://127.0.0.1:${port}/ws`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await hub.close();
    await new Promise((r) => server.close(r));
  });

  it('satisfies every required HTTP and WebSocket contract end-to-end', async () => {
    // 1. Health
    const health = await request(baseHttp).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    // 2. Auth signup + login (Bearer token)
    const signup = await request(baseHttp).post('/api/auth/signup').send({
      email: 'fan@example.com',
      password: 'Password123!',
      name: 'Fan One',
    });
    expect(signup.status).toBe(201);
    expect(signup.body.token).toBeTypeOf('string');
    expect(signup.body.user.role).toBe('fan');

    const login = await request(baseHttp).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'Password123!',
    });
    expect(login.status).toBe(200);
    const fanToken = login.body.token;

    // Seed admin directly in test store to verify admin-only /simulate
    const adminSignup = await request(baseHttp).post('/api/auth/signup').send({
      email: 'admin@example.com',
      password: 'Password123!',
      name: 'Admin User',
    });
    db.usersById.get(adminSignup.body.user.id).role = 'admin';
    const adminToken = (
      await request(baseHttp).post('/api/auth/login').send({
        email: 'admin@example.com',
        password: 'Password123!',
      })
    ).body.token;

    // 3. Fan blocked from /simulate (403)
    expect(
      (await request(baseHttp).post('/api/matches/demo/simulate').set('Authorization', `Bearer ${fanToken}`)).status
    ).toBe(403);

    // 4. Prediction before over 1 starts (201)
    const pred = await request(baseHttp)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(pred.status).toBe(201);

    // 5. Connect WS client and verify live ball + chat + leaderboard messages
    const ws = new WebSocket(`${baseWs}?matchId=demo&since=0`);
    const wsMessages = [];
    ws.on('message', (raw) => wsMessages.push(JSON.parse(raw.toString())));
    await new Promise((resolve) => ws.once('open', resolve));
    await new Promise((resolve) => {
      const t = setInterval(() => {
        if (wsMessages.some((m) => m.type === 'ready')) {
          clearInterval(t);
          resolve();
        }
      }, 10);
    });

    // 6. Admin simulates 6 balls (completes over 1 with 6 runs -> exact 10 pts)
    const simRes = await request(baseHttp)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 6 });
    expect(simRes.status).toBe(201);
    expect(simRes.body.balls).toHaveLength(6);

    // 7. GET /api/matches & /api/matches/:id/balls?since=3
    const matchesRes = await request(baseHttp).get('/api/matches');
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.matches.some((m) => m.matchId === 'demo')).toBe(true);

    const ballsRes = await request(baseHttp).get('/api/matches/demo/balls?since=3');
    expect(ballsRes.status).toBe(200);
    expect(ballsRes.body.balls.map((b) => b.seq)).toEqual([4, 5, 6]);

    // 8. Leaderboard contract
    const lbRes = await request(baseHttp).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard[0]).toMatchObject({
      rank: 1,
      name: 'Fan One',
      points: 10,
    });

    // 9. Chat contract (201 + 422)
    const chatOk = await request(baseHttp)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Great first over!' });
    expect(chatOk.status).toBe(201);

    const chatBlocked = await request(baseHttp)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'total abuse message' });
    expect(chatBlocked.status).toBe(422);

    // 10. Ask contract
    const askRes = await request(baseHttp)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the score?' });
    expect(askRes.status).toBe(200);
    expect(askRes.body.answer).toBeTypeOf('string');
    expect(askRes.body.answer).toContain('6/0');

    // Wait briefly for all WS events
    await new Promise((resolve, reject) => {
      const start = Date.now();
      const t = setInterval(() => {
        const hasBalls = wsMessages.filter((m) => m.type === 'ball').length === 6;
        const hasLb = wsMessages.some((m) => m.type === 'leaderboard');
        const hasChat = wsMessages.some((m) => m.type === 'chat');
        if (hasBalls && hasLb && hasChat) {
          clearInterval(t);
          resolve();
        } else if (Date.now() - start > 2000) {
          clearInterval(t);
          reject(new Error('Missing expected WS contract events'));
        }
      }, 10);
    });

    expect(wsMessages.filter((m) => m.type === 'ball').map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    ws.close();

    // 11. Reconnect replay contract: since=2 must deliver exactly [3, 4, 5, 6]
    const replayWs = new WebSocket(`${baseWs}?matchId=demo&since=2`);
    const replayMsgs = [];
    replayWs.on('message', (raw) => replayMsgs.push(JSON.parse(raw.toString())));
    await new Promise((resolve) => replayWs.once('open', resolve));
    await new Promise((resolve) => {
      const t = setInterval(() => {
        if (replayMsgs.some((m) => m.type === 'ready')) {
          clearInterval(t);
          resolve();
        }
      }, 10);
    });
    expect(replayMsgs.filter((m) => m.type === 'ball').map((m) => m.seq)).toEqual([3, 4, 5, 6]);
    replayWs.close();

    // 12. Prediction locking (over 1 already bowled) and duplicate rejection (over 2)
    expect(
      (
        await request(baseHttp)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ innings: 1, over: 1, bucket: '0-5' })
      ).status
    ).toBe(409);

    expect(
      (
        await request(baseHttp)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ innings: 1, over: 2, bucket: '11+' })
      ).status
    ).toBe(201);

    expect(
      (
        await request(baseHttp)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ innings: 1, over: 2, bucket: '0-5' })
      ).status
    ).toBe(409);

    // 13. Chat rate-limit contract (chatOk + chatBlocked consumed 2 slots before moderation; 3 more allowed -> 6th returns 429)
    for (let i = 0; i < 3; i += 1) {
      expect(
        (
          await request(baseHttp)
            .post('/api/matches/demo/chat')
            .set('Authorization', `Bearer ${fanToken}`)
            .send({ text: `msg ${i}` })
        ).status
      ).toBe(201);
    }
    expect(
      (
        await request(baseHttp)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ text: 'too fast' })
      ).status
    ).toBe(429);
  });
});
