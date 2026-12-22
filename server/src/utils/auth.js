import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function hashPassword(password, rounds = env.BCRYPT_ROUNDS) {
  return bcrypt.hash(password, rounds);
}

export function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

export function toSafeUser(user) {
  if (!user) return null;
  const id = user.id ?? (user._id ? String(user._id) : undefined);
  return {
    id,
    email: user.email,
    name: user.name,
    role: user.role,
    ...(user.createdAt ? { createdAt: user.createdAt } : {}),
    ...(user.updatedAt ? { updatedAt: user.updatedAt } : {}),
  };
}

export function signAccessToken(user) {
  const safe = toSafeUser(user);
  return jwt.sign(
    {
      sub: safe.id,
      role: safe.role,
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_EXPIRES_IN,
    }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    algorithms: ['HS256'],
  });
}
