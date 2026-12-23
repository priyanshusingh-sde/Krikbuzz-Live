import { WebSocket, WebSocketServer } from 'ws';
import { Ball } from '../models/Ball.js';

const DEFAULT_HEARTBEAT_MS = 30_000;
const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB

function parseSince(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function toPlainBall(doc) {
  return typeof doc?.toJSON === 'function' ? doc.toJSON() : doc;
}

export function buildBallMessage({ matchId, ball, scorecard = null, emittedAt = Date.now() }) {
  const plainBall = toPlainBall(ball);
  return {
    type: 'ball',
    seq: Number(plainBall.seq),
    matchId: matchId ?? plainBall.matchId,
    ball: plainBall,
    ...(scorecard !== null ? { scorecard } : {}),
    emittedAt,
  };
}

export function createWebSocketHub(server, options = {}) {
  const path = options.path ?? '/ws';
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  const loadMissedBalls =
    options.loadMissedBalls ??
    (async (matchId, since) => {
      const docs = await Ball.find({
        matchId,
        seq: { $gt: since },
      }).sort({ seq: 1 });
      return docs.map(toPlainBall);
    });
  const loadLatestScorecard = options.loadLatestScorecard ?? null;
  const loadLatestSeq = options.loadLatestSeq ?? null;

  // Map<matchId, Set<ClientEntry>>
  const rooms = new Map();
  const wss = new WebSocketServer({ server, path });

  const getRoom = (matchId) => {
    if (!rooms.has(matchId)) {
      rooms.set(matchId, new Set());
    }
    return rooms.get(matchId);
  };

  const removeClient = (entry) => {
    const room = rooms.get(entry.matchId);
    if (room) {
      room.delete(entry);
      if (room.size === 0) {
        rooms.delete(entry.matchId);
      }
    }
  };

  const sendRaw = (entry, raw) => {
    const { ws } = entry;
    if (ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (ws.bufferedAmount > maxBufferedBytes) {
      ws.terminate();
      removeClient(entry);
      return false;
    }
    try {
      ws.send(raw);
      return true;
    } catch {
      ws.terminate();
      removeClient(entry);
      return false;
    }
  };

  const broadcastRaw = (matchId, raw) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return 0;

    let sentCount = 0;
    for (const entry of [...room]) {
      if (sendRaw(entry, raw)) {
        sentCount += 1;
      }
    }
    return sentCount;
  };

  const broadcastBall = ({ matchId, ball, scorecard = null, emittedAt = Date.now() }) => {
    const message = buildBallMessage({ matchId, ball, scorecard, emittedAt });
    const targetMatchId = message.matchId;
    const room = rooms.get(targetMatchId);
    if (!room || room.size === 0) return 0;

    // Serialize ONCE for all connected clients in this match room
    const raw = JSON.stringify(message);
    let sentCount = 0;

    for (const entry of [...room]) {
      if (entry.ws.readyState !== WebSocket.OPEN) {
        removeClient(entry);
        continue;
      }

      if (entry.replaying) {
        // Buffer live balls until MongoDB replay finishes to guarantee zero gaps/duplicates
        entry.buffer.push({ seq: message.seq, raw });
        continue;
      }

      if (message.seq <= entry.lastSentSeq) {
        continue;
      }

      if (sendRaw(entry, raw)) {
        entry.lastSentSeq = message.seq;
        sentCount += 1;
      }
    }

    return sentCount;
  };

  const broadcastEvent = (matchId, payload) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return 0;
    const raw = JSON.stringify(payload);
    return broadcastRaw(matchId, raw);
  };

  wss.on('connection', async (ws, req) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      ws.close(1008, 'Invalid connection URL');
      return;
    }

    const matchId = (url.searchParams.get('matchId') || '').trim();
    if (!matchId) {
      ws.close(1008, 'Missing required matchId query parameter');
      return;
    }

    const since = parseSince(url.searchParams.get('since'));

    // Step 1: Register socket immediately in buffering mode BEFORE awaiting DB read
    const entry = {
      ws,
      matchId,
      lastSentSeq: since,
      replaying: true,
      buffer: [],
      isAlive: true,
      closed: false,
    };

    getRoom(matchId).add(entry);

    ws.on('pong', () => {
      entry.isAlive = true;
    });

    ws.on('close', () => {
      entry.closed = true;
      entry.buffer = [];
      removeClient(entry);
    });

    ws.on('error', () => {
      entry.closed = true;
      entry.buffer = [];
      removeClient(entry);
    });

    // Step 2: Read missed balls with seq > since from MongoDB
    let missedBalls = [];
    try {
      missedBalls = await loadMissedBalls(matchId, since);
    } catch (err) {
      if (!entry.closed && ws.readyState === WebSocket.OPEN) {
        ws.close(1011, `Failed to load missed balls: ${err.message}`);
      }
      removeClient(entry);
      return;
    }

    if (entry.closed || ws.readyState !== WebSocket.OPEN) {
      removeClient(entry);
      return;
    }

    // Step 3: Send missed balls in strictly increasing seq order
    const orderedMissed = [...missedBalls].sort((a, b) => Number(a.seq) - Number(b.seq));
    for (const ball of orderedMissed) {
      const seq = Number(ball.seq);
      if (seq <= entry.lastSentSeq) continue;

      const raw = JSON.stringify(buildBallMessage({ matchId, ball }));
      if (!sendRaw(entry, raw)) {
        return;
      }
      entry.lastSentSeq = seq;
    }

    // Check actual server DB head while still buffering live balls so a stale `since`
    // (e.g. after a dev in-memory DB restart) resets cleanly before buffer drain.
    let serverLastSeq = null;
    if (loadLatestSeq) {
      try {
        const latest = await loadLatestSeq(matchId);
        if (Number.isFinite(Number(latest))) {
          serverLastSeq = Number(latest);
        }
      } catch {
        serverLastSeq = null;
      }
    }

    if (serverLastSeq !== null && since > serverLastSeq && entry.lastSentSeq === since) {
      entry.lastSentSeq = serverLastSeq;
    }

    // Step 4: Flush buffered live balls, skipping any seq already sent
    const pending = entry.buffer.sort((a, b) => a.seq - b.seq);
    entry.buffer = [];
    for (const item of pending) {
      if (item.seq <= entry.lastSentSeq) continue;
      if (!sendRaw(entry, item.raw)) {
        return;
      }
      entry.lastSentSeq = item.seq;
    }

    // Step 5: Transition synchronously to live mode (no yield between buffer drain and flip)
    entry.replaying = false;

    let readyScorecard = null;
    if (loadLatestScorecard) {
      try {
        readyScorecard = await loadLatestScorecard(matchId);
      } catch {
        readyScorecard = null;
      }
    }

    sendRaw(
      entry,
      JSON.stringify({
        type: 'ready',
        matchId,
        lastSeq: entry.lastSentSeq,
        ...(serverLastSeq !== null ? { serverLastSeq } : {}),
        ...(readyScorecard ? { scorecard: readyScorecard } : {}),
      })
    );
  });

  // Heartbeat loop to drop dead or unresponsive sockets
  const heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const entry of [...room]) {
        if (!entry.isAlive || entry.ws.bufferedAmount > maxBufferedBytes) {
          entry.closed = true;
          entry.ws.terminate();
          removeClient(entry);
          continue;
        }
        entry.isAlive = false;
        try {
          entry.ws.ping();
        } catch {
          entry.closed = true;
          entry.ws.terminate();
          removeClient(entry);
        }
      }
    }
  }, heartbeatMs);
  heartbeatTimer.unref?.();

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeatTimer);
      for (const room of rooms.values()) {
        for (const entry of [...room]) {
          entry.ws.terminate();
        }
      }
      rooms.clear();
      wss.close(() => resolve());
    });

  const getClientCount = (matchId) => {
    if (matchId) {
      return rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of rooms.values()) {
      total += room.size;
    }
    return total;
  };

  return {
    wss,
    broadcastBall,
    broadcastEvent,
    getClientCount,
    close,
  };
}
