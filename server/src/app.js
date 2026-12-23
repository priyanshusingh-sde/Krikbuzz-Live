import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAlertsRouter } from './routes/alerts.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import healthRouter from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createPushRouter } from './routes/push.js';

export function createApp(options = {}) {
  const app = express();
  const allowedOrigins = options.corsOrigins ?? env.corsOrigins;

  app.disable('x-powered-by');
  if (options.trustProxy ?? env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.use(helmet());

  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser clients (curl, server-to-server, tests) without Origin header
        if (!origin) {
          return callback(null, true);
        }
        if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter({ loginRateLimiter: options.loginRateLimiter }));
  app.use('/api/push', createPushRouter({ pushService: options.pushService }));
  app.use('/api/alerts', createAlertsRouter({ emailAlertService: options.emailAlertService }));
  app.use(
    '/api/matches',
    createMatchesRouter({
      simulators: options.simulators,
      onBall: options.onBall,
      onOverComplete: options.onOverComplete,
      onInningsComplete: options.onInningsComplete,
    })
  );
  app.use('/api/matches/:id', createPredictionsRouter());
  app.use(
    '/api/matches/:id',
    createChatRouter({
      rateLimiter: options.chatRateLimiter,
      moderate: options.moderateChat,
      onChatMessage: options.onChatMessage,
    })
  );
  app.use(
    '/api/matches/:id',
    createAskRouter({
      rateLimiter: options.askRateLimiter,
      answerQuestion: options.answerQuestion,
      llmGenerate: options.llmGenerate,
      llmConfig: options.llmConfig,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
