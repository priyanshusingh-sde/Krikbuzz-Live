import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { hashPassword } from '../utils/auth.js';

const adminSeedSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8),
  name: z.string().trim().min(1).max(80).default('Admin'),
});

export async function seedAdminIfConfigured(options = {}) {
  const email = (options.email ?? env.ADMIN_EMAIL ?? '').trim();
  const password = options.password ?? env.ADMIN_PASSWORD ?? '';
  const name = (options.name ?? env.ADMIN_NAME ?? 'Admin').trim();
  const bcryptRounds = options.bcryptRounds ?? env.BCRYPT_ROUNDS;

  if (!email || !password) {
    return { status: 'skipped', reason: 'ADMIN_EMAIL or ADMIN_PASSWORD not configured' };
  }

  const parsed = adminSeedSchema.safeParse({ email, password, name });
  if (!parsed.success) {
    throw new Error(
      `Invalid admin seed configuration: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ')}`
    );
  }

  const existing = await User.findOne({ email: parsed.data.email });
  if (existing) {
    if (existing.role === 'admin') {
      return { status: 'exists', email: existing.email };
    }
    existing.role = 'admin';
    await existing.save();
    return { status: 'promoted', email: existing.email };
  }

  const passwordHash = await hashPassword(parsed.data.password, bcryptRounds);
  const created = await User.create({
    email: parsed.data.email,
    passwordHash,
    name: parsed.data.name,
    role: 'admin',
  });

  return { status: 'created', email: created.email };
}

const isDirectExecution =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  connectDB(env.MONGODB_URI)
    .then(() => seedAdminIfConfigured())
    .then((result) => {
      console.log('[seed:admin]', result);
      return disconnectDB();
    })
    .catch(async (err) => {
      console.error('[seed:admin] Failed:', err.message);
      await disconnectDB();
      process.exit(1);
    });
}
