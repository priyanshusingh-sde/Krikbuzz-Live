import { EventEmitter } from 'node:events';
import http from 'node:http';
import { WebSocket } from 'ws';
import { describe, expect, it, vi } from 'vitest';
import {
  createRedisClusterBridge,
  createRedisRateLimitStore,
  createRedisSlidingWindowLimiter,
  createSimulatorLeaderLock,
} from '../src/services/redis.js';
import { createWebSocketHub } from '../src/ws/hub.js';

function createFakePubSubPair() {
  const bus = new EventEmitter();

  const makeClient = () => {
    const client = new EventEmitter();
    client.status = 'ready';
    client.subscribe = vi.fn(async (channel) => {
      bus.on(channel, (msg) => client.emit('message', channel, msg));
    });
    client.unsubscribe = vi.fn(async () => {});
    client.publish = vi.fn(async (channel, msg) => {
      bus.emit(channel, msg);
      return 1;
    });
    client.quit = vi.fn(async () => {});
    return client;
  };

  return { makeClient };
}

describe('Redis pub/sub dual-instance bridge', () => {
  it('delivers ball, chat, and leaderboard events across 2 instances without self-echo', async () => {
    const { makeClient } = createFakePubSubPair();
    const receivedA = [];
    const receivedB = [];

    const bridgeA = createRedisClusterBridge({
      instanceId: 'inst-a',
      pubClient: makeClient(),
      subClient: makeClient(),
      cmdClient: makeClient(),
      onRemoteEvent: (matchId, event) => receivedA.push({ matchId, event }),
    });
    const bridgeB = createRedisClusterBridge({
      instanceId: 'inst-b',
      pubClient: makeClient(),
      subClient: makeClient(),
      cmdClient: makeClient(),
      onRemoteEvent: (matchId, event) => receivedB.push({ matchId, event }),
    });

    await bridgeA.connect();
    await bridgeB.connect();

    await bridgeA.publishEvent('demo', { type: 'ball', seq: 1 });
    await bridgeB.publishEvent('demo', { type: 'chat', message: { text: 'Six!' } });
    await bridgeA.publishEvent('demo', { type: 'leaderboard', leaderboard: [] });

    expect(receivedA).toEqual([{ matchId: 'demo', event: { type: 'chat', message: { text: 'Six!' } } }]);
    expect(receivedB).toEqual([
      { matchId: 'demo', event: { type: 'ball', seq: 1 } },
      { matchId: 'demo', event: { type: 'leaderboard', leaderboard: [] } },
    ]);

    await bridgeA.close();
    await bridgeB.close();
  });

  it('stays cleanly disabled when REDIS_URL is not configured', async () => {
    const bridge = createRedisClusterBridge({ redisUrl: '' });
    expect(bridge.enabled).toBe(false);
    expect(await bridge.publishEvent('demo', { type: 'ball', seq: 1 })).toBe(false);
  });

  it('fans out ball, chat, and leaderboard across 2 real WebSocket hubs via pub/sub', async () => {
    const { makeClient } = createFakePubSubPair();
    const serverA = http.createServer();
    const serverB = http.createServer();
    const hubA = createWebSocketHub(serverA, { loadMissedBalls: async () => [] });
    const hubB = createWebSocketHub(serverB, { loadMissedBalls: async () => [] });

    await Promise.all([
      new Promise((r) => serverA.listen(0, '127.0.0.1', r)),
      new Promise((r) => serverB.listen(0, '127.0.0.1', r)),
    ]);

    const bridgeA = createRedisClusterBridge({
      instanceId: 'inst-a',
      pubClient: makeClient(),
      subClient: makeClient(),
      cmdClient: makeClient(),
      onRemoteEvent: (matchId, evt) =>
        evt.type === 'ball'
          ? hubA.broadcastBall({ matchId, ball: evt.ball, emittedAt: evt.emittedAt })
          : hubA.broadcastEvent(matchId, evt),
    });
    const bridgeB = createRedisClusterBridge({
      instanceId: 'inst-b',
      pubClient: makeClient(),
      subClient: makeClient(),
      cmdClient: makeClient(),
      onRemoteEvent: (matchId, evt) =>
        evt.type === 'ball'
          ? hubB.broadcastBall({ matchId, ball: evt.ball, emittedAt: evt.emittedAt })
          : hubB.broadcastEvent(matchId, evt),
    });

    await bridgeA.connect();
    await bridgeB.connect();

    const wsA = new WebSocket(`ws://127.0.0.1:${serverA.address().port}/ws?matchId=demo&since=0`);
    const wsB = new WebSocket(`ws://127.0.0.1:${serverB.address().port}/ws?matchId=demo&since=0`);
    const msgsA = [];
    const msgsB = [];
    wsA.on('message', (raw) => msgsA.push(JSON.parse(raw.toString())));
    wsB.on('message', (raw) => msgsB.push(JSON.parse(raw.toString())));

    await Promise.all([
      new Promise((r) => wsA.once('open', r)),
      new Promise((r) => wsB.once('open', r)),
    ]);
    await new Promise((resolve) => {
      const t = setInterval(() => {
        if (msgsA.some((m) => m.type === 'ready') && msgsB.some((m) => m.type === 'ready')) {
          clearInterval(t);
          resolve();
        }
      }, 10);
    });

    // Instance A publishes a ball & leaderboard; Instance B publishes chat
    const ballEvt = { type: 'ball', seq: 1, ball: { seq: 1, matchId: 'demo', runsOffBat: 4 } };
    hubA.broadcastBall({ matchId: 'demo', ball: ballEvt.ball });
    await bridgeA.publishEvent('demo', ballEvt);

    const lbEvt = { type: 'leaderboard', matchId: 'demo', leaderboard: [{ rank: 1, points: 10 }] };
    hubA.broadcastEvent('demo', lbEvt);
    await bridgeA.publishEvent('demo', lbEvt);

    const chatEvt = { type: 'chat', matchId: 'demo', message: { id: 'c1', text: 'Go!' } };
    hubB.broadcastEvent('demo', chatEvt);
    await bridgeB.publishEvent('demo', chatEvt);

    await new Promise((resolve, reject) => {
      const start = Date.now();
      const t = setInterval(() => {
        const aDone =
          msgsA.filter((m) => m.type === 'ball').length === 1 &&
          msgsA.filter((m) => m.type === 'chat').length === 1 &&
          msgsA.filter((m) => m.type === 'leaderboard').length === 1;
        const bDone =
          msgsB.filter((m) => m.type === 'ball').length === 1 &&
          msgsB.filter((m) => m.type === 'chat').length === 1 &&
          msgsB.filter((m) => m.type === 'leaderboard').length === 1;
        if (aDone && bDone) {
          clearInterval(t);
          resolve();
        } else if (Date.now() - start > 2000) {
          clearInterval(t);
          reject(new Error('Dual-instance WS delivery failed'));
        }
      }, 10);
    });

    wsA.close();
    wsB.close();
    await bridgeA.close();
    await bridgeB.close();
    await hubA.close();
    await hubB.close();
    await Promise.all([new Promise((r) => serverA.close(r)), new Promise((r) => serverB.close(r))]);
  });
});

describe('Simulator leader lock', () => {
  it('allows only one instance to hold the lock, renews safely, and fails over on release', async () => {
    const store = new Map();
    const fakeRedis = {
      async set(key, value, _px, _ttl, nx) {
        if (nx === 'NX' && store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      },
      async eval(script, _numKeys, key, value) {
        if (store.get(key) !== value) return 0;
        if (script.includes('DEL')) {
          store.delete(key);
        }
        return 1;
      },
    };

    const eventsA = [];
    const eventsB = [];
    const lockA = createSimulatorLeaderLock({
      redisClient: fakeRedis,
      instanceId: 'a',
      ttlMs: 5000,
      onAcquire: () => eventsA.push('acquire'),
      onLose: () => eventsA.push('lose'),
    });
    const lockB = createSimulatorLeaderLock({
      redisClient: fakeRedis,
      instanceId: 'b',
      ttlMs: 5000,
      onAcquire: () => eventsB.push('acquire'),
      onLose: () => eventsB.push('lose'),
    });

    expect(await lockA.tryAcquire()).toBe(true);
    expect(await lockB.tryAcquire()).toBe(false);
    expect(lockA.isLeader()).toBe(true);
    expect(lockB.isLeader()).toBe(false);

    // Renewal succeeds for owner
    expect(await lockA.renew()).toBe(true);

    // Release lets standby instance take over
    await lockA.release();
    expect(lockA.isLeader()).toBe(false);
    expect(await lockB.tryAcquire()).toBe(true);
    expect(lockB.isLeader()).toBe(true);

    expect(eventsA).toEqual(['acquire', 'lose']);
    expect(eventsB).toEqual(['acquire']);
  });
});

describe('Redis rate limiters', () => {
  it('enforces Redis sliding window and falls back cleanly on Redis failure', async () => {
    const fallback = { consume: vi.fn(() => ({ allowed: true, remaining: 4, retryAfterMs: 0 })) };
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce([1, 4, 0])
      .mockResolvedValueOnce([0, 0, 3200])
      .mockRejectedValueOnce(new Error('redis down'));

    const limiter = createRedisSlidingWindowLimiter({
      redisClient: { eval: evalMock },
      fallback,
      max: 5,
      windowMs: 10_000,
    });

    expect(await limiter.consume('u1')).toMatchObject({ allowed: true, remaining: 4 });
    expect(await limiter.consume('u1')).toMatchObject({ allowed: false, retryAfterMs: 3200 });
    expect(await limiter.consume('u1')).toMatchObject({ allowed: true });
    expect(fallback.consume).toHaveBeenCalledTimes(1);
  });

  it('provides express-rate-limit compatible Redis store', async () => {
    const counts = new Map();
    const redisClient = {
      async incr(k) {
        const next = (counts.get(k) ?? 0) + 1;
        counts.set(k, next);
        return next;
      },
      async pttl() {
        return 60_000;
      },
      async pexpire() {
        return 1;
      },
      async decr(k) {
        counts.set(k, Math.max(0, (counts.get(k) ?? 1) - 1));
      },
      async del(k) {
        counts.delete(k);
      },
    };

    const store = createRedisRateLimitStore({ redisClient, prefix: 'test:rl', windowMs: 60_000 });
    const h1 = await store.increment('ip-1');
    const h2 = await store.increment('ip-1');
    expect(h1.totalHits).toBe(1);
    expect(h2.totalHits).toBe(2);
    await store.resetKey('ip-1');
    expect((await store.increment('ip-1')).totalHits).toBe(1);
  });
});
