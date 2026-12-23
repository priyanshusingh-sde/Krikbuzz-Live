import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/krikbuzz_live'),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  ADMIN_EMAIL: z.string().optional().default(''),
  ADMIN_PASSWORD: z.string().optional().default(''),
  ADMIN_NAME: z.string().trim().min(1).max(80).default('Admin'),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  ENABLE_SIMULATOR: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(2500),
  KEEP_OLD_CYCLES: z.coerce.number().int().min(1).max(100).default(5),
  LLM_PROVIDER: z.enum(['auto', 'gemini', 'openai', 'groq', 'openrouter', 'none']).default('auto'),
  LLM_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GROQ_API_KEY: z.string().optional().default(''),
  OPENROUTER_API_KEY: z.string().optional().default(''),
  OPENAI_API_KEY: z.string().optional().default(''),
  LLM_MODEL: z.string().optional().default(''),
  LLM_BASE_URL: z.string().optional().default(''),
  MODERATION_TIMEOUT_MS: z.coerce.number().int().min(100).max(10_000).default(2000),
  AI_TIMEOUT_MS: z.coerce.number().int().min(100).max(15_000).default(4000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(4).default(2),
  LLM_MAX_RPM: z.coerce.number().int().min(1).max(600).default(30),
  ASK_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  ASK_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(15),
  REDIS_URL: z.string().optional().default(''),
  INSTANCE_ID: z.string().optional().default(''),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default('mailto:admin@krikbuzz.live'),
  SMTP_HOST: z.string().optional().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

const rawJwtSecret = parsed.data.JWT_SECRET?.trim();
if (parsed.data.NODE_ENV === 'production' && (!rawJwtSecret || rawJwtSecret.length < 16)) {
  throw new Error('Invalid environment configuration: JWT_SECRET must be at least 16 characters in production');
}

const jwtSecret = rawJwtSecret || 'dev-only-insecure-jwt-secret-change-me';

export const env = {
  ...parsed.data,
  jwtSecret,
  corsOrigins: parsed.data.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};
