import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, KrikbuzzApiClient } from './api.js';

describe('KrikbuzzApiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('attaches bearer token and returns parsed JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ subscribed: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new KrikbuzzApiClient({ baseUrl: 'https://api.example.com' });
    const res = await client.getAlertStatus('demo', 'jwt-token');

    expect(res).toEqual({ subscribed: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/alerts/status?matchId=demo',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer jwt-token' }),
      })
    );
  });

  it('triggers onAuthExpired and throws ApiError on authenticated 401', async () => {
    const onAuthExpired = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'User account not found' }),
      })
    );

    const client = new KrikbuzzApiClient({ baseUrl: '', onAuthExpired });
    await expect(client.getAlertStatus('demo', 'stale-token')).rejects.toSatisfy((err) => {
      return err instanceof ApiError && err.isUnauthorized && err.message === 'User account not found';
    });
    expect(onAuthExpired).toHaveBeenCalledWith('User account not found');
  });
});
