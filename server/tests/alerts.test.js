import mongoose from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ChatMessage, EmailAlertSubscription, Match, User } from '../src/models/index.js';
import { createEmailAlertService } from '../src/services/emailAlerts.js';
import { DEMO_MATCH_ID, DEMO_MATCH_TEMPLATE } from '../src/services/simulator.js';
import { signAccessToken } from '../src/utils/auth.js';

describe('Gmail email alerts & shared chat history', () => {
  let subs;
  let user;
  let token;

  beforeEach(() => {
    subs = [];
    user = {
      id: new mongoose.Types.ObjectId().toString(),
      name: 'Fan Gmail',
      email: 'fan@gmail.com',
      role: 'fan',
    };
    token = signAccessToken(user);

    vi.spyOn(User, 'findById').mockImplementation(async (id) =>
      String(id) === user.id ? user : null
    );
    vi.spyOn(Match, 'findOne').mockImplementation(async (f) =>
      f.matchId === DEMO_MATCH_ID ? { ...DEMO_MATCH_TEMPLATE } : null
    );
    vi.spyOn(EmailAlertSubscription, 'findOne').mockImplementation(async (f) =>
      subs.find((s) => s.matchId === f.matchId && String(s.userId) === String(f.userId)) ?? null
    );
    vi.spyOn(EmailAlertSubscription, 'find').mockImplementation(async (f) =>
      subs.filter((s) => s.matchId === f.matchId && s.enabled === f.enabled)
    );
    vi.spyOn(EmailAlertSubscription, 'findOneAndUpdate').mockImplementation(
      async (filter, update, opts = {}) => {
        let existing = subs.find(
          (s) =>
            (filter._id && String(s._id) === String(filter._id)) ||
            (s.matchId === filter.matchId && String(s.userId) === String(filter.userId))
        );
        if (!existing && opts.upsert) {
          existing = {
            _id: new mongoose.Types.ObjectId().toString(),
            lastSentSeq: 0,
            ...(update.$set || {}),
          };
          subs.push(existing);
          return existing;
        }
        if (existing && update.$set) {
          Object.assign(existing, update.$set);
        }
        return existing;
      }
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requires auth and toggles Gmail email alerts with confirmation email', async () => {
    const sentEmails = [];
    const mockTransporter = {
      sendMail: vi.fn(async (mail) => {
        sentEmails.push(mail);
      }),
    };
    const emailAlertService = createEmailAlertService({
      user: 'sender@gmail.com',
      pass: 'app-password',
      transporter: mockTransporter,
    });
    const app = createApp({ emailAlertService });

    expect((await request(app).post('/api/alerts/toggle').send({ matchId: 'demo' })).status).toBe(
      401
    );

    const onRes = await request(app)
      .post('/api/alerts/toggle')
      .set('Authorization', `Bearer ${token}`)
      .send({ matchId: 'demo', enabled: true });

    expect(onRes.status).toBe(200);
    expect(onRes.body).toMatchObject({
      subscribed: true,
      email: 'fan@gmail.com',
      smtpConfigured: true,
      confirmationMode: 'smtp',
    });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe('fan@gmail.com');

    // Wicket sends email once per seq
    const wicketResult = await emailAlertService.sendWicketEmails({
      matchId: 'demo',
      ball: {
        seq: 12,
        bowler: 'Ritvik Bose',
        wicket: { kind: 'bowled', batterOut: 'Aarav Sen' },
      },
      scorecard: { runs: 22, wickets: 1, overs: '2.0' },
    });
    expect(wicketResult).toMatchObject({ sent: 1, mode: 'smtp' });
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1].subject).toContain('WICKET! Aarav Sen');

    // Duplicate call for same seq does NOT resend
    const dupResult = await emailAlertService.sendWicketEmails({
      matchId: 'demo',
      ball: {
        seq: 12,
        bowler: 'Ritvik Bose',
        wicket: { kind: 'bowled', batterOut: 'Aarav Sen' },
      },
    });
    expect(dupResult.sent).toBe(0);
    expect(sentEmails).toHaveLength(2);
  });

  it('supports GET /api/matches/:id/chat history so all users see the same chat', async () => {
    const msgs = [
      { id: 'c2', matchId: 'demo', userId: 'u2', userName: 'Meera', text: 'Six!', createdAt: new Date(2000) },
      { id: 'c1', matchId: 'demo', userId: 'u1', userName: 'Aarav', text: 'Go team!', createdAt: new Date(1000) },
    ];
    vi.spyOn(ChatMessage, 'find').mockReturnValue({
      sort() {
        return {
          limit: async () => msgs,
        };
      },
    });

    const app = createApp();
    const res = await request(app).get('/api/matches/demo/chat?limit=50');
    expect(res.status).toBe(200);
    expect(res.body.messages.map((m) => m.id)).toEqual(['c1', 'c2']);
  });
});
