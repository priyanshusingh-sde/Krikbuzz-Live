import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('Express app foundation', () => {
  const app = createApp({ corsOrigins: ['http://localhost:5173'] });

  it('GET /api/health returns {"status":"ok"}', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns JSON 404 for unknown routes via central error handler', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: 'Route not found: GET /api/does-not-exist',
    });
  });

  it('allows configured CORS origin and rejects unknown origin', async () => {
    const allowed = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');

    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const blocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');

    expect(blocked.status).toBe(403);
    expect(blocked.body).toEqual({ error: 'Origin not allowed by CORS' });
  });

  it('handles malformed JSON payload with 400', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{bad-json');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid JSON payload' });
  });
});
