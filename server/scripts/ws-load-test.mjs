import { WebSocket } from 'ws';

const WS_BASE_URL = process.env.WS_URL || 'ws://localhost:4000/ws';
const MATCH_ID = process.env.MATCH_ID || 'demo';
const CLIENT_COUNT = Number(process.env.CLIENTS || 50);
const RECONNECT_COUNT = Math.min(CLIENT_COUNT, Number(process.env.RECONNECT_CLIENTS || 10));
const TARGET_LIVE_BALLS = Number(process.env.BALLS || 4);
const MAX_LATENCY_MS = Number(process.env.MAX_LATENCY_MS || 1000);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 45_000);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function connectClient(id, since = 0) {
  const url = `${WS_BASE_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
  const ws = new WebSocket(url);

  const client = {
    id,
    ws,
    lastSeq: since,
    seqs: [],
    duplicates: 0,
    gaps: 0,
    latenciesBySeq: new Map(),
    ready: false,
    error: null,
  };

  ws.on('message', (data) => {
    const receivedAt = Date.now();
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (msg.type === 'ready') {
      client.ready = true;
      return;
    }

    if (msg.type !== 'ball') return;

    const seq = Number(msg.seq);
    if (client.seqs.includes(seq)) {
      client.duplicates += 1;
      return;
    }
    if (client.lastSeq > 0 && seq > client.lastSeq + 1) {
      client.gaps += seq - (client.lastSeq + 1);
    }

    client.seqs.push(seq);
    client.lastSeq = Math.max(client.lastSeq, seq);

    if (typeof msg.emittedAt === 'number') {
      client.latenciesBySeq.set(seq, Math.max(0, receivedAt - msg.emittedAt));
    }
  });

  ws.on('error', (err) => {
    client.error = err.message;
  });

  const opened = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Client ${id} open timeout`)), 10_000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(client);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return { client, opened };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log(
    `[loadtest] Connecting ${CLIENT_COUNT} clients to ${WS_BASE_URL}?matchId=${MATCH_ID}`
  );

  const initial = Array.from({ length: CLIENT_COUNT }, (_, idx) => connectClient(idx + 1, 0));
  const clients = await Promise.all(initial.map((c) => c.opened));

  const startTime = Date.now();

  // Wait for baseline live balls on all clients
  while (Date.now() - startTime < TIMEOUT_MS) {
    const minLive = Math.min(...clients.map((c) => c.latenciesBySeq.size));
    if (minLive >= Math.max(1, Math.floor(TARGET_LIVE_BALLS / 2))) {
      break;
    }
    await sleep(250);
  }

  // Disconnect a subset of clients to simulate network drops
  const reconnectingSlice = clients.slice(0, RECONNECT_COUNT);
  const droppedAtSeq = new Map();

  for (const client of reconnectingSlice) {
    droppedAtSeq.set(client.id, client.lastSeq);
    client.ws.close(1000, 'Simulated network drop');
  }
  console.log(
    `[loadtest] Dropped ${reconnectingSlice.length} clients to test reconnect replay`
  );

  // Wait for remaining clients to observe additional live balls
  const anchorClient = clients[clients.length - 1];
  const targetSeq = anchorClient.lastSeq + 2;
  while (Date.now() - startTime < TIMEOUT_MS && anchorClient.lastSeq < targetSeq) {
    await sleep(250);
  }

  // Reconnect dropped clients with since=<lastSeq>
  const reconnected = await Promise.all(
    reconnectingSlice.map(async (oldClient) => {
      const since = droppedAtSeq.get(oldClient.id);
      const { client, opened } = connectClient(oldClient.id, since);
      await opened;
      return { oldClient, client, since };
    })
  );

  // Wait until every reconnected client catches up AND receives at least 1 more live ball
  const catchupTargetSeq = anchorClient.lastSeq + 1;
  while (Date.now() - startTime < TIMEOUT_MS) {
    const allSteadyCaughtUp = clients
      .slice(RECONNECT_COUNT)
      .every((c) => c.lastSeq >= catchupTargetSeq);
    const allReconnectedCaughtUp = reconnected.every(
      ({ client }) => client.ready && client.lastSeq >= catchupTargetSeq
    );
    if (allSteadyCaughtUp && allReconnectedCaughtUp) {
      break;
    }
    await sleep(250);
  }

  // Build per-ball latency report across steady clients
  const perBallLatencies = new Map();
  for (const client of clients.slice(RECONNECT_COUNT)) {
    for (const [seq, latency] of client.latenciesBySeq.entries()) {
      if (!perBallLatencies.has(seq)) perBallLatencies.set(seq, []);
      perBallLatencies.get(seq).push(latency);
    }
  }

  console.log('\n[loadtest] Latency per ball (ms):');
  let maxObservedLatency = 0;
  for (const seq of [...perBallLatencies.keys()].sort((a, b) => a - b)) {
    const vals = perBallLatencies.get(seq).sort((a, b) => a - b);
    const min = vals[0];
    const max = vals[vals.length - 1];
    const avg = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
    const p95 = percentile(vals, 95);
    maxObservedLatency = Math.max(maxObservedLatency, max);
    console.log(
      `  seq ${seq}: clients=${vals.length} min=${min}ms avg=${avg}ms p95=${p95}ms max=${max}ms`
    );
  }

  // Verify zero gaps & zero duplicates on all steady clients and reconnecting clients
  let failures = 0;
  for (const client of clients.slice(RECONNECT_COUNT)) {
    if (client.duplicates > 0 || client.gaps > 0 || client.error) {
      console.error(
        `[fail] Steady client ${client.id}: dup=${client.duplicates} gaps=${client.gaps} err=${client.error}`
      );
      failures += 1;
    }
  }

  for (const { oldClient, client, since } of reconnected) {
    const merged = [...oldClient.seqs, ...client.seqs];
    const unique = new Set(merged);
    const replayedMissing = [];
    for (let s = since + 1; s <= catchupTargetSeq; s += 1) {
      if (!unique.has(s)) replayedMissing.push(s);
    }

    if (client.duplicates > 0 || replayedMissing.length > 0 || client.error) {
      console.error(
        `[fail] Reconnect client ${client.id} (since=${since}): dup=${client.duplicates} missing=[${replayedMissing.join(',')}] err=${client.error}`
      );
      failures += 1;
    }
  }

  if (maxObservedLatency > MAX_LATENCY_MS) {
    console.error(
      `[fail] Max observed latency ${maxObservedLatency}ms exceeded SLA ${MAX_LATENCY_MS}ms`
    );
    failures += 1;
  }

  // Close all sockets cleanly
  for (const client of clients) {
    client.ws.terminate();
  }
  for (const { client } of reconnected) {
    client.ws.terminate();
  }

  if (failures > 0) {
    console.error(`\n[loadtest] FAILED with ${failures} issue(s).`);
    process.exit(1);
  }

  console.log(
    `\n[loadtest] PASS: ${CLIENT_COUNT} clients connected, ${RECONNECT_COUNT} reconnected with 0 gaps & 0 duplicates, max latency ${maxObservedLatency}ms (<= ${MAX_LATENCY_MS}ms).`
  );
}

main().catch((err) => {
  console.error('[loadtest] Fatal error:', err);
  process.exit(1);
});
