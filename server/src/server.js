import http from 'node:http';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { seedAdminIfConfigured } from './scripts/seedAdmin.js';
import { DEMO_MATCH_ID, MatchSimulator } from './services/simulator.js';
import { createWebSocketHub } from './ws/hub.js';

async function start() {
  const simulators = new Map();
  let demoSimulator = null;
  let wsHub = null;

  const onBall = (payload) => {
    if (wsHub) {
      wsHub.broadcastBall({
        matchId: payload.match.matchId,
        ball: payload.ball,
        scorecard: payload.scorecard,
      });
    }
  };

  const app = createApp({ simulators, onBall });
  const server = http.createServer(app);
  wsHub = createWebSocketHub(server, { path: '/ws' });

  try {
    await connectDB(env.MONGODB_URI);
    console.log('[db] Connected to MongoDB');

    const seedResult = await seedAdminIfConfigured();
    if (seedResult.status === 'skipped') {
      console.log(`[seed] Admin seed skipped: ${seedResult.reason}`);
    } else {
      console.log(`[seed] Admin account ${seedResult.status}: ${seedResult.email}`);
    }

    demoSimulator = new MatchSimulator({
      matchId: DEMO_MATCH_ID,
      intervalMs: env.SIMULATOR_INTERVAL_MS,
      keepCycles: env.KEEP_OLD_CYCLES,
      onBall,
    });
    await demoSimulator.init();
    simulators.set(DEMO_MATCH_ID, demoSimulator);

    if (env.ENABLE_SIMULATOR) {
      demoSimulator.start();
      console.log(
        `[simulator] Demo match simulator running every ${env.SIMULATOR_INTERVAL_MS}ms`
      );
    }
  } catch (err) {
    console.error('[db] Failed to connect to MongoDB:', err.message);
    if (env.NODE_ENV === 'production') {
      process.exit(1);
    }
    console.warn('[db] Continuing without DB connection in development mode.');
  }

  server.listen(env.PORT, () => {
    console.log(`[server] Krikbuzz Live API listening on http://localhost:${env.PORT}`);
    console.log(`[ws] WebSocket hub ready at ws://localhost:${env.PORT}/ws`);
  });

  const shutdown = (signal) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    if (demoSimulator) {
      demoSimulator.stop();
    }
    Promise.resolve(wsHub?.close()).finally(() => {
      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
