import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(statusCode, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  const isProd = process.env.NODE_ENV === 'production';

  let statusCode = 500;
  let message = 'Internal server error';
  let details;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    message = 'Validation failed';
    details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
  } else if (err?.type === 'entity.parse.failed') {
    statusCode = 400;
    message = 'Invalid JSON payload';
  } else if (err?.name === 'CastError') {
    statusCode = 400;
    message = `Invalid identifier for ${err.path}`;
  } else if (err?.code === 11000) {
    statusCode = 409;
    message = 'Duplicate resource';
  } else if (err?.message === 'Origin not allowed by CORS') {
    statusCode = 403;
    message = err.message;
  } else if (!isProd && err?.message) {
    message = err.message;
  }

  if (statusCode >= 500 && process.env.NODE_ENV !== 'test') {
    console.error('[error]', err);
  }

  const payload = { error: message };
  if (details !== undefined) {
    payload.details = details;
  }
  if (!isProd && statusCode >= 500 && err?.stack) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
}
