import bcrypt from 'bcrypt';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { requireAdmin, requireAuth } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { createLoginRateLimiter } from '../src/middleware/rateLimit.js';
import { User } from '../src/models/User.js';
import { seedAdminIfConfigured } from '../src/scripts/seedAdmin.js';
import { hashPassword, signAccessToken, verifyAccessToken } from '../src/utils/auth.js';

function createInMemoryUserStore() {
  const byId = new Map();
  const byEmail = new Map();

  const makeDoc = (data) => {
    const id = data._id ? String(data._id) : new mongoose.Types.ObjectId().toString();
    const now = new Date();
    const record = {
      _id: id,
      id,
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      name: data.name,
      role: data.role ?? 'fan',
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
    };

    const doc = {
      ...record,
      async save() {
        record.role = this.role;
        record.name = this.name;
        if (this.passwordHash) {
          record.passwordHash = this.passwordHash;
        }
        record.updatedAt = new Date();
        doc.role = record.role;
        doc.name = record.name;
        doc.passwordHash = record.passwordHash;
        doc.updatedAt = record.updatedAt;
        byId.set(record._id, doc);
        byEmail.set(record.email, doc);
        return doc;
      },
      toJSON() {
        const rest = { ...record };
        delete rest.passwordHash;
        return rest;
      },
    };
    return doc;
  };

  const makeQuery = (doc) => {
    let includePassword = false;
    const resolve = () => {
      if (!doc) return null;
      if (includePassword) {
        return doc;
      }
      const clone = { ...doc };
      delete clone.passwordHash;
      return clone;
    };

    return {
      select(fields) {
        if (typeof fields === 'string' && fields.includes('+passwordHash')) {
          includePassword = true;
        }
        return this;
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve(resolve()).then(onFulfilled, onRejected);
      },
    };
  };

  const installMocks = () => {
    vi.spyOn(User, 'findOne').mockImplementation((filter) => {
      const email = filter?.email?.toLowerCase();
      const doc = email ? byEmail.get(email) ?? null : null;
      return makeQuery(doc);
    });

    vi.spyOn(User, 'findById').mockImplementation((id) => {
      const doc = byId.get(String(id)) ?? null;
      return makeQuery(doc);
    });

    vi.spyOn(User, 'create').mockImplementation(async (data) => {
      const email = data.email.toLowerCase();
      if (byEmail.has(email)) {
        const dup = new Error('E11000 duplicate key error');
        dup.code = 11000;
        throw dup;
      }
      const doc = makeDoc(data);
      byId.set(doc.id, doc);
      byEmail.set(email, doc);
      return doc;
    });
  };

  return { byId, byEmail, installMocks };
}

describe('User schema security & defaults', () => {
  it('defaults role to fan, marks passwordHash select:false, and strips hash in serialization', () => {
    const user = new User({
      email: 'Fan@Example.com',
      passwordHash: '$2b$10$hashedvalue',
      name: 'Rohit',
    });

    expect(user.validateSync()).toBeUndefined();
    expect(user.email).toBe('fan@example.com');
    expect(user.role).toBe('fan');
    expect(User.schema.path('passwordHash').options.select).toBe(false);

    const json = user.toJSON();
    const obj = user.toObject();
    expect(json.passwordHash).toBeUndefined();
    expect(obj.passwordHash).toBeUndefined();
    expect(json.id).toBeDefined();
    expect(json.__v).toBeUndefined();
  });

  it('rejects invalid role values', () => {
    const user = new User({
      email: 'x@example.com',
      passwordHash: 'hash',
      name: 'Test',
      role: 'superadmin',
    });

    const err = user.validateSync();
    expect(err?.errors?.role).toBeDefined();
  });
});

describe('Auth endpoints', () => {
  let store;
  let app;

  beforeEach(() => {
    store = createInMemoryUserStore();
    store.installMocks();
    app = createApp({
      corsOrigins: ['http://localhost:5173'],
      loginRateLimiter: createLoginRateLimiter({ windowMs: 60_000, max: 3 }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('POST /api/auth/signup creates a fan, hashes password, ignores client role, and hides passwordHash', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'Virat@Example.COM',
      password: 'strongPassword123',
      name: 'Virat',
      role: 'admin',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      email: 'virat@example.com',
      name: 'Virat',
      role: 'fan',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.user.password).toBeUndefined();

    const stored = store.byEmail.get('virat@example.com');
    expect(stored.role).toBe('fan');
    expect(stored.passwordHash).not.toBe('strongPassword123');
    expect(await bcrypt.compare('strongPassword123', stored.passwordHash)).toBe(true);

    const payload = verifyAccessToken(res.body.token);
    expect(payload.sub).toBe(stored.id);
    expect(payload.role).toBe('fan');
  });

  it('POST /api/auth/signup rejects duplicate emails with 409', async () => {
    await request(app).post('/api/auth/signup').send({
      email: 'fan@example.com',
      password: 'password123',
      name: 'Fan One',
    });

    const dup = await request(app).post('/api/auth/signup').send({
      email: 'FAN@example.com',
      password: 'password456',
      name: 'Fan Two',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatch(/already registered/i);
  });

  it('POST /api/auth/signup validates input with zod (400)', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: 'short',
      name: '',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details.length).toBeGreaterThanOrEqual(3);
  });

  it('POST /api/auth/login succeeds with valid credentials and never leaks passwordHash', async () => {
    await request(app).post('/api/auth/signup').send({
      email: 'dhoni@example.com',
      password: 'helicopterShot7',
      name: 'MS Dhoni',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'DHONI@example.com',
      password: 'helicopterShot7',
    });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      email: 'dhoni@example.com',
      name: 'MS Dhoni',
      role: 'fan',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('POST /api/auth/login rejects wrong password and unknown user with uniform 401', async () => {
    await request(app).post('/api/auth/signup').send({
      email: 'bumrah@example.com',
      password: 'yorkerKing93',
      name: 'Jasprit',
    });

    const wrongPass = await request(app).post('/api/auth/login').send({
      email: 'bumrah@example.com',
      password: 'wrongPassword',
    });
    const unknownUser = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'wrongPassword',
    });

    expect(wrongPass.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPass.body.error).toBe('Invalid email or password');
    expect(unknownUser.body.error).toBe('Invalid email or password');
  });

  it('POST /api/auth/login enforces rate limiting with 429', async () => {
    const payload = { email: 'nobody@example.com', password: 'wrong' };

    const r1 = await request(app).post('/api/auth/login').send(payload);
    const r2 = await request(app).post('/api/auth/login').send(payload);
    const r3 = await request(app).post('/api/auth/login').send(payload);
    const r4 = await request(app).post('/api/auth/login').send(payload);

    expect([r1.status, r2.status, r3.status]).toEqual([401, 401, 401]);
    expect(r4.status).toBe(429);
    expect(r4.body.error).toMatch(/too many login attempts/i);
  });
});

describe('requireAuth and requireAdmin middleware', () => {
  let store;
  let testApp;

  beforeEach(() => {
    store = createInMemoryUserStore();
    store.installMocks();

    testApp = express();
    testApp.use(express.json());
    testApp.get('/protected', requireAuth, (req, res) => {
      res.status(200).json({ user: req.user });
    });
    testApp.post('/admin-only', requireAuth, requireAdmin, (req, res) => {
      res.status(200).json({ ok: true, role: req.user.role });
    });
    testApp.use(errorHandler);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects missing, malformed, and invalid bearer tokens with 401', async () => {
    expect((await request(testApp).get('/protected')).status).toBe(401);
    expect(
      (await request(testApp).get('/protected').set('Authorization', 'Basic abc123')).status
    ).toBe(401);
    expect(
      (await request(testApp).get('/protected').set('Authorization', 'Bearer')).status
    ).toBe(401);
    expect(
      (await request(testApp).get('/protected').set('Authorization', 'Bearer bad.token.here'))
        .status
    ).toBe(401);
  });

  it('rejects valid token if user no longer exists', async () => {
    const ghostToken = signAccessToken({
      id: new mongoose.Types.ObjectId().toString(),
      email: 'ghost@example.com',
      name: 'Ghost',
      role: 'fan',
    });

    const res = await request(testApp)
      .get('/protected')
      .set('Authorization', `Bearer ${ghostToken}`);

    expect(res.status).toBe(401);
  });

  it('allows fan on requireAuth but blocks fan on requireAdmin with 403', async () => {
    const fan = await User.create({
      email: 'fan@krikbuzz.live',
      passwordHash: await hashPassword('fanPass123', 4),
      name: 'Fan User',
      role: 'fan',
    });
    const fanToken = signAccessToken(fan);

    const authRes = await request(testApp)
      .get('/protected')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(authRes.status).toBe(200);
    expect(authRes.body.user.role).toBe('fan');
    expect(authRes.body.user.passwordHash).toBeUndefined();

    const adminRes = await request(testApp)
      .post('/admin-only')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(adminRes.status).toBe(403);
    expect(adminRes.body.error).toMatch(/admin/i);
  });

  it('allows admin on requireAdmin', async () => {
    const admin = await User.create({
      email: 'admin@krikbuzz.live',
      passwordHash: await hashPassword('adminPass123', 4),
      name: 'Match Admin',
      role: 'admin',
    });
    const adminToken = signAccessToken(admin);

    const res = await request(testApp)
      .post('/admin-only')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, role: 'admin' });
  });
});

describe('seedAdminIfConfigured', () => {
  let store;

  beforeEach(() => {
    store = createInMemoryUserStore();
    store.installMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips when ADMIN_EMAIL or ADMIN_PASSWORD is not set', async () => {
    const result = await seedAdminIfConfigured({ email: '', password: '' });
    expect(result.status).toBe('skipped');
  });

  it('creates an admin with hashed password and is idempotent', async () => {
    const first = await seedAdminIfConfigured({
      email: 'boss@krikbuzz.live',
      password: 'superSecretAdminPassword',
      name: 'Boss',
      bcryptRounds: 4,
    });
    expect(first).toEqual({ status: 'created', email: 'boss@krikbuzz.live' });

    const saved = store.byEmail.get('boss@krikbuzz.live');
    expect(saved.role).toBe('admin');
    expect(await bcrypt.compare('superSecretAdminPassword', saved.passwordHash)).toBe(true);

    const second = await seedAdminIfConfigured({
      email: 'boss@krikbuzz.live',
      password: 'superSecretAdminPassword',
      name: 'Boss',
      bcryptRounds: 4,
    });
    expect(second).toEqual({ status: 'exists', email: 'boss@krikbuzz.live' });
  });

  it('promotes an existing fan account with matching email to admin', async () => {
    await User.create({
      email: 'promote@krikbuzz.live',
      passwordHash: await hashPassword('fanPassword123', 4),
      name: 'Soon Admin',
      role: 'fan',
    });

    const result = await seedAdminIfConfigured({
      email: 'promote@krikbuzz.live',
      password: 'ignoredSinceExists',
      name: 'Soon Admin',
      bcryptRounds: 4,
    });

    expect(result).toEqual({ status: 'promoted', email: 'promote@krikbuzz.live' });
    expect(store.byEmail.get('promote@krikbuzz.live').role).toBe('admin');
  });

  it('throws on invalid admin seed password', async () => {
    await expect(
      seedAdminIfConfigured({
        email: 'bad@krikbuzz.live',
        password: 'short',
      })
    ).rejects.toThrow(/Invalid admin seed configuration/i);
  });
});
