import http from 'node:http';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { createLoginRateLimiter } from './middleware/rateLimit.js';
import { createAskRateLimiter } from './routes/ask.js';
import { seedAdminIfConfigured } from './scripts/seedAdmin.js';
import {
  createCommentaryQueue,
  generateAndSaveInningsSummary,
} from './services/ai.js';
import { createSlidingWindowLimiter } from './services/chatRateLimit.js';
import { createEmailAlertService } from './services/emailAlerts.js';
import { getLeaderboard, scoreCompletedOver } from './services/predictions.js';
import { createPushService } from './services/push.js';
import {
  createInstanceId,
  createRedisClusterBridge,
  createRedisRateLimitStore,
  createRedisSlidingWindowLimiter,
  createSimulatorLeaderLock,
} from './services/redis.js';
import { computeMatchScorecard } from './services/scorecard.js';
import { DEMO_MATCH_ID, MatchSimulator } from './services/simulator.js';
import { Ball, Match } from './models/index.js';
import { createWebSocketHub } from './ws/hub.js';

async function start() {
  const instanceId = createInstanceId(env.INSTANCE_ID);
  const simulators = new Map();
  let demoSimulator = null;
  let leaderLock = null;
  let wsHub = null;

  const pushService = createPushService();
  const emailAlertService = createEmailAlertService();

  // Optional Redis pub/sub bridge for scaling across 2+ instances
  const redisBridge = createRedisClusterBridge({
    redisUrl: env.REDIS_URL,
    instanceId,
    onRemoteEvent: (matchId, event) => {
      if (!wsHub || !event) return;
      if (event.type === 'ball') {
        wsHub.broadcastBall({
          matchId,
          ball: event.ball,
          scorecard: event.scorecard ?? null,
          emittedAt: event.emittedAt ?? Date.now(),
        });
      } else {
        wsHub.broadcastEvent(matchId, event);
      }
    },
  });

  if (redisBridge.enabled) {
    try {
      await redisBridge.connect();
      console.log(`[redis] Pub/sub connected as instance ${instanceId}`);
    } catch (err) {
      console.error('[redis] Failed to connect:', err.message);
      if (env.NODE_ENV === 'production') {
        process.exit(1);
      }
      console.warn('[redis] Continuing in single-instance mode.');
    }
  }

  const redisReady = redisBridge.enabled && redisBridge.cmdClient?.status === 'ready';
  const isPubSubReady = () =>
    redisBridge.enabled && redisBridge.pubClient?.status === 'ready';

  const emitToAllInstances = (matchId, event) => {
    if (wsHub) {
      if (event.type === 'ball') {
        wsHub.broadcastBall({
          matchId,
          ball: event.ball,
          scorecard: event.scorecard ?? null,
          emittedAt: event.emittedAt ?? Date.now(),
        });
      } else {
        wsHub.broadcastEvent(matchId, event);
      }
    }
    if (isPubSubReady()) {
      redisBridge.publishEvent(matchId, event).catch((err) => {
        console.error('[redis] publish failed:', err.message);
      });
    }
  };

  const commentaryQueue = createCommentaryQueue({
    onReady: (event) => emitToAllInstances(event.matchId, event),
  });

  const onBall = (payload) => {
    const matchId = payload.match.matchId;
    const emittedAt = Date.now();

    // 1. Broadcast ball immediately to local + remote instances (never wait on AI)
    emitToAllInstances(matchId, {
      type: 'ball',
      matchId,
      seq: payload.ball.seq,
      ball: payload.ball,
      scorecard: payload.scorecard,
      emittedAt,
    });

    // 2. Queue one non-blocking grounded commentary line per ball
    commentaryQueue.enqueue({
      matchId,
      ball: payload.ball,
      scorecard: payload.scorecard,
    });

    // 3. Fire non-blocking Web Push + Gmail email alerts for wickets
    if (payload.ball?.wicket) {
      if (pushService.enabled) {
        setImmediate(() => {
          pushService
            .sendWicketPush({ matchId, ball: payload.ball, scorecard: payload.scorecard })
            .catch((err) => console.error('[push] wicket notification failed:', err.message));
        });
      }
      setImmediate(() => {
        emailAlertService
          .sendWicketEmails({ matchId, ball: payload.ball, scorecard: payload.scorecard })
          .catch((err) => console.error('[email-alert] wicket email failed:', err.message));
      });
    }
  };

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
      emitToAllInstances(matchId, {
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

  const onInningsComplete = ({ matchId, cycle, innings, scorecard }) => {
    setImmediate(() => {
      generateAndSaveInningsSummary({
        matchId,
        cycle,
        innings,
        scorecard,
        onReady: (event) => emitToAllInstances(matchId, event),
      }).catch((err) => {
        console.error(`[ai:summary] failed for ${matchId} c${cycle} i${innings}:`, err.message);
      });
    });
  };

  const onChatMessage = ({ matchId, message }) => {
    emitToAllInstances(matchId, {
      type: 'chat',
      matchId,
      message,
    });
  };

  // Use Redis-backed rate limiters when REDIS_URL is connected; fallback to in-memory otherwise
  const localChatLimiter = createSlidingWindowLimiter();
  const chatRateLimiter = redisReady
    ? createRedisSlidingWindowLimiter({
        redisClient: redisBridge.cmdClient,
        fallback: localChatLimiter,
      })
    : localChatLimiter;

  const loginRateLimiter = createLoginRateLimiter(
    redisReady
      ? { store: createRedisRateLimitStore({ redisClient: redisBridge.cmdClient, prefix: 'krikbuzz:rl:login' }) }
      : {}
  );

  const askRateLimiter = createAskRateLimiter(
    redisReady
      ? { store: createRedisRateLimitStore({ redisClient: redisBridge.cmdClient, prefix: 'krikbuzz:rl:ask' }) }
      : {}
  );

  const app = createApp({
    simulators,
    onBall,
    onOverComplete,
    onInningsComplete,
    onChatMessage,
    chatRateLimiter,
    loginRateLimiter,
    askRateLimiter,
    pushService,
    emailAlertService,
  });

  const server = http.createServer(app);
  wsHub = createWebSocketHub(server, {
    path: '/ws',
    loadLatestSeq: async (matchId) => {
      const m = await Match.findOne({ matchId });
      return m ? Number(m.lastSeq ?? 0) : null;
    },
    loadLatestScorecard: async (matchId) => {
      const m = await Match.findOne({ matchId });
      if (!m) return null;
      const cycleBalls = await Ball.find({ matchId, cycle: m.currentCycle }).sort({ seq: 1 });
      const plainBalls = cycleBalls.map((b) => (typeof b.toJSON === 'function' ? b.toJSON() : b));
      return computeMatchScorecard(plainBalls, {
        oversPerInnings: m.oversPerInnings,
        maxWickets: Math.max(1, (m.teams?.[0]?.squad?.length || 11) - 1),
        teams: m.teams,
      });
    },
  });

  let usingMemoryStore = false;
  try {
    await connectDB(env.MONGODB_URI);
    console.log('[db] Connected to MongoDB');
  } catch (err) {
    if (env.NODE_ENV === 'production') {
      console.error('[db] Failed to connect to MongoDB:', err.message);
      process.exit(1);
    }
    console.warn(`[db] MongoDB unavailable (${err.message}).`);
    console.warn(
      '[db] Starting DEV-ONLY in-memory store so the app works immediately (data resets on restart).'
    );
    console.warn(
      '[db] Set MONGODB_URI in server/.env to connect a real MongoDB / Atlas database.'
    );
    const { installDevInMemoryStore } = await import('./dev/memoryDb.js');
    installDevInMemoryStore();
    usingMemoryStore = true;
  }

  try {
    const seedResult = await seedAdminIfConfigured();
    if (seedResult.status === 'skipped') {
      if (!usingMemoryStore) {
        console.log(`[seed] Admin seed skipped: ${seedResult.reason}`);
      }
    } else {
      console.log(`[seed] Admin account ${seedResult.status}: ${seedResult.email}`);
    }

    demoSimulator = new MatchSimulator({
      matchId: DEMO_MATCH_ID,
      intervalMs: env.SIMULATOR_INTERVAL_MS,
      keepCycles: env.KEEP_OLD_CYCLES,
      onBall,
      onOverComplete,
      onInningsComplete,
    });
    await demoSimulator.init();
    simulators.set(DEMO_MATCH_ID, demoSimulator);

    if (env.ENABLE_SIMULATOR) {
      leaderLock = createSimulatorLeaderLock({
        redisClient: redisReady ? redisBridge.cmdClient : null,
        instanceId,
        ttlMs: Math.max(10_000, env.SIMULATOR_INTERVAL_MS * 4),
        onAcquire: () => {
          console.log(`[simulator] Instance ${instanceId} acquired leader lock — starting simulator`);
          demoSimulator.start();
        },
        onLose: () => {
          console.log(`[simulator] Instance ${instanceId} lost leader lock — stopping simulator`);
          demoSimulator.stop();
        },
      });
      await leaderLock.tryAcquire();
      leaderLock.start();
    }
  } catch (err) {
    console.error('[server] Failed during initialization:', err.message);
    if (env.NODE_ENV === 'production') {
      process.exit(1);
    }
  }

  server.listen(env.PORT, () => {
    console.log(`[server] Krikbuzz Live (${instanceId}) listening on http://localhost:${env.PORT}`);
    console.log(`[ws] WebSocket hub ready at ws://localhost:${env.PORT}/ws`);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Received ${signal}, shutting down gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error('[server] Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
    forceTimer.unref?.();

    demoSimulator?.stop();
    Promise.allSettled([
      leaderLock?.stop(),
      redisBridge.close(),
      wsHub?.close(),
    ]).finally(() => {
      server.close(async () => {
        await disconnectDB();
        clearTimeout(forceTimer);
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    console.error('[server] Unhandled promise rejection:', reason);
  });
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
