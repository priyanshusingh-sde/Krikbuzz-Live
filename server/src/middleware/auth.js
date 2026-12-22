import { User } from '../models/User.js';
import { toSafeUser, verifyAccessToken } from '../utils/auth.js';
import { AppError } from './errorHandler.js';

function extractBearerToken(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const parts = headerValue.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

export async function requireAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      return next(new AppError(401, 'Authentication required'));
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return next(new AppError(401, 'Invalid or expired token'));
    }

    if (!payload?.sub) {
      return next(new AppError(401, 'Invalid token payload'));
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      return next(new AppError(401, 'User account not found'));
    }

    req.user = toSafeUser(user);
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required'));
  }
  if (req.user.role !== 'admin') {
    return next(new AppError(403, 'Admin privileges required'));
  }
  return next();
}
