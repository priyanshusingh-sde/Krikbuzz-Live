import http from 'node:http';
import { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWebSocketHub } from '../src/ws/hub.js';

const sampleBall = (seq, matchId = 'demo') => ({
  matchId,
  seq,
  cycle: 1,
  innings: 1,
  over: Math.floor((seq - 1) / 6) + 1,
  ball: ((seq - 1) % 6) + 1,
  runsOffBat: seq % 4,
  extras: 0,
  extraType: null,
  isLegal: true,
  wicket: null,
  batter: 'Aarav Sen',
  bowler: 'Ritvik Bose',
  commentary: null,
});

function waitForOpen(ws) {
  return new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}

function collectMessages(ws) {
  const messages = [];
  ws.on('message', (raw) => {
    messages.push(JSON.parse(raw.toString()));
  });
  return messages;
}

function waitFor(predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for condition'));
      }
    }, 10);
  });
}

async function startTestServer(hubOptions = {}) {
  const server = http.createServer();
  const hub = createWebSocketHub(server, hubOptions);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `ws://127.0.0.1:${port}/ws`;
  return { server, hub, baseUrl };
}

describe('Native WebSocket hub (/ws)', () => {
  const cleanups = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it('closes connections missing matchId with code 1008', async () => {
    const { server, hub, baseUrl } = await startTestServer({
      loadMissedBalls: async () => [],
    });
    cleanups.push(async () => {
      await hub.close();
      await new Promise((r) => server.close(r));
    });

    const ws = new WebSocket(baseUrl);
    const closeCode = await new Promise((resolve) => {
      ws.once('close', (code) => resolve(code));
    });
    expect(closeCode).toBe(1008);
  });

  it('replays missed balls with seq > since in order, then buffers/dedups concurrent live balls', async () => {
    let releaseReplay;
    const replayGate = new Promise((resolve) => {
      releaseReplay = resolve;
    });

    const { server, hub, baseUrl } = await startTestServer({
      loadMissedBalls: async (matchId, since) => {
        expect(matchId).toBe('demo');
        expect(since).toBe(1);
        await replayGate;
        // Return balls 2 and 3 from MongoDB snapshot
        return [sampleBall(3), sampleBall(2)];
      },
    });
    cleanups.push(async () => {
      await hub.close();
      await new Promise((r) => server.close(r));
    });

    const ws = new WebSocket(`${baseUrl}?matchId=demo&since=1`);
    const messages = collectMessages(ws);
    await waitForOpen(ws);
    await waitFor(() => hub.getClientCount('demo') === 1);

    // Broadcast live ball 3 (duplicate of DB snapshot) and ball 4 (newer) WHILE replay query is pending
    hub.broadcastBall({ matchId: 'demo', ball: sampleBall(3) });
    hub.broadcastBall({ matchId: 'demo', ball: sampleBall(4) });

    // Now release MongoDB replay
    releaseReplay();

    await waitFor(() => messages.some((m) => m.type === 'ready'));

    const ballMessages = messages.filter((m) => m.type === 'ball');
    expect(ballMessages.map((m) => m.seq)).toEqual([2, 3, 4]);
    expect(ballMessages.every((m) => Number.isInteger(m.seq))).toBe(true);

    // Now send live ball 5 (and duplicate 4) after switching to live mode
    hub.broadcastBall({ matchId: 'demo', ball: sampleBall(4) });
    hub.broadcastBall({ matchId: 'demo', ball: sampleBall(5) });

    await waitFor(() => messages.filter((m) => m.type === 'ball').length === 4);
    expect(messages.filter((m) => m.type === 'ball').map((m) => m.seq)).toEqual([2, 3, 4, 5]);
    ws.close();
  });

  it('serializes a broadcast ball message ONCE for all clients in a room', async () => {
    const { server, hub, baseUrl } = await startTestServer({
      loadMissedBalls: async () => [],
    });
    cleanups.push(async () => {
      await hub.close();
      await new Promise((r) => server.close(r));
    });

    const sockets = [];
    const logs = [];
    for (let i = 0; i < 10; i += 1) {
      const ws = new WebSocket(`${baseUrl}?matchId=demo&since=0`);
      logs.push(collectMessages(ws));
      sockets.push(ws);
      await waitForOpen(ws);
    }
    await waitFor(() => logs.every((m) => m.some((x) => x.type === 'ready')));

    const spy = vi.spyOn(JSON, 'stringify');
    const ball = sampleBall(1);
    hub.broadcastBall({ matchId: 'demo', ball });

    expect(spy).toHaveBeenCalledTimes(1);
    await waitFor(() => logs.every((m) => m.some((x) => x.type === 'ball' && x.seq === 1)));

    for (const ws of sockets) ws.close();
  });

  it('drops dead sockets on ping/pong heartbeat timeout', async () => {
    const { server, hub, baseUrl } = await startTestServer({
      heartbeatMs: 50,
      loadMissedBalls: async () => [],
    });
    cleanups.push(async () => {
      await hub.close();
      await new Promise((r) => server.close(r));
    });

    // Use autoPong: false to simulate a frozen/dead socket that ignores pings
    const deadWs = new WebSocket(`${baseUrl}?matchId=demo&since=0`, { autoPong: false });
    await waitForOpen(deadWs);
    const closed = new Promise((resolve) => deadWs.once('close', resolve));

    await closed;
    await waitFor(() => hub.getClientCount('demo') === 0);
  });

  it('fans out a ball to 50 concurrent WebSocket clients within 1 second', async () => {
    const { server, hub, baseUrl } = await startTestServer({
      loadMissedBalls: async () => [],
    });
    cleanups.push(async () => {
      await hub.close();
      await new Promise((r) => server.close(r));
    });

    const sockets = [];
    const logs = [];
    await Promise.all(
      Array.from({ length: 50 }, async () => {
        const ws = new WebSocket(`${baseUrl}?matchId=demo&since=0`);
        logs.push(collectMessages(ws));
        sockets.push(ws);
        await waitForOpen(ws);
      })
    );
    await waitFor(() => logs.every((m) => m.some((x) => x.type === 'ready')));

    const emittedAt = Date.now();
    hub.broadcastBall({ matchId: 'demo', ball: sampleBall(10), emittedAt });

    await waitFor(() => logs.every((m) => m.some((x) => x.type === 'ball' && x.seq === 10)));
    const elapsed = Date.now() - emittedAt;

    expect(elapsed).toBeLessThan(1000);
    expect(hub.getClientCount('demo')).toBe(50);

    for (const ws of sockets) ws.terminate();
  });

  it('recovers when a client connects with a stale since ahead of the server head', async () => {
    const { server, hub, baseUrl } = await startTestServer({
      loadMissedBalls: async () => [],
      loadLatestSeq: async () => 5,
    });
    cleanups.push(async () => {
      await hub.close();
      await new Promise((r) => server.close(r));
    });

    const ws = new WebSocket(`${baseUrl}?matchId=demo&since=999`);
    const messages = collectMessages(ws);
    await waitForOpen(ws);

    await waitFor(() => messages.some((m) => m.type === 'ready'));
    const ready = messages.find((m) => m.type === 'ready');
    expect(ready.serverLastSeq).toBe(5);
    expect(ready.lastSeq).toBe(5);

    // Subsequent live ball 6 must NOT be silently dropped
    hub.broadcastBall({ matchId: 'demo', ball: sampleBall(6) });
    await waitFor(() => messages.some((m) => m.type === 'ball' && m.seq === 6));
    ws.close();
  });
});
