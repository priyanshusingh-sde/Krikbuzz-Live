import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { PushSubscription } from '../src/models/PushSubscription.js';
import { createPushService } from '../src/services/push.js';

describe('Web Push wicket notifications', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops cleanly when VAPID keys are not configured', async () => {
    const service = createPushService({ publicKey: '', privateKey: '' });
    expect(service.enabled).toBe(false);
    const res = await service.sendWicketPush({
      matchId: 'demo',
      ball: { seq: 1, wicket: { kind: 'bowled', batterOut: 'Aarav Sen' }, bowler: 'Ritvik Bose' },
    });
    expect(res).toEqual({ sent: 0, removed: 0, skipped: true });
  });

  it('sends push only on wickets and deletes expired 410 subscriptions', async () => {
    const subs = [
      { endpoint: 'https://push.test/ok', keys: { p256dh: 'p1', auth: 'a1' } },
      { endpoint: 'https://push.test/gone', keys: { p256dh: 'p2', auth: 'a2' } },
    ];
    vi.spyOn(PushSubscription, 'find').mockResolvedValue(subs);
    const delSpy = vi.spyOn(PushSubscription, 'deleteOne').mockResolvedValue({ deletedCount: 1 });

    const mockWebPush = {
      setVapidDetails: vi.fn(),
      sendNotification: vi.fn(async (sub) => {
        if (sub.endpoint.endsWith('/gone')) {
          const err = new Error('Gone');
          err.statusCode = 410;
          throw err;
        }
      }),
    };

    const service = createPushService({
      publicKey: 'pub-key',
      privateKey: 'priv-key',
      subject: 'mailto:test@krikbuzz.live',
      webpush: mockWebPush,
    });

    // Non-wicket ball skipped
    const nonWicket = await service.sendWicketPush({
      matchId: 'demo',
      ball: { seq: 1, runsOffBat: 4, wicket: null },
    });
    expect(nonWicket.skipped).toBe(true);
    expect(mockWebPush.sendNotification).not.toHaveBeenCalled();

    // Wicket ball notifies active sub and prunes 410 sub
    const result = await service.sendWicketPush({
      matchId: 'demo',
      ball: {
        seq: 2,
        bowler: 'Ritvik Bose',
        wicket: { kind: 'caught', batterOut: 'Aarav Sen' },
      },
      scorecard: { runs: 10, wickets: 1, overs: '0.2' },
    });

    expect(result).toEqual({ sent: 1, removed: 1, skipped: false });
    expect(delSpy).toHaveBeenCalledWith({ endpoint: 'https://push.test/gone' });
  });

  it('supports /api/push/public-key, subscribe, and unsubscribe routes', async () => {
    vi.spyOn(PushSubscription, 'findOneAndUpdate').mockResolvedValue({ ok: true });
    vi.spyOn(PushSubscription, 'deleteOne').mockResolvedValue({ deletedCount: 1 });

    const pushService = createPushService({
      publicKey: 'pub-123',
      privateKey: 'priv-123',
      webpush: { setVapidDetails: vi.fn(), sendNotification: vi.fn() },
    });
    const app = createApp({ pushService });

    const keyRes = await request(app).get('/api/push/public-key');
    expect(keyRes.status).toBe(200);
    expect(keyRes.body).toEqual({ enabled: true, publicKey: 'pub-123' });

    const subRes = await request(app)
      .post('/api/push/subscribe')
      .send({
        matchId: 'demo',
        subscription: {
          endpoint: 'https://push.example.com/sub1',
          keys: { p256dh: 'abc', auth: 'def' },
        },
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body).toEqual({ subscribed: true, matchId: 'demo' });

    const unsubRes = await request(app)
      .delete('/api/push/subscribe')
      .send({ endpoint: 'https://push.example.com/sub1' });
    expect(unsubRes.status).toBe(200);
    expect(unsubRes.body).toEqual({ unsubscribed: true });
  });
});
