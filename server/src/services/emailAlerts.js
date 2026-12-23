import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { EmailAlertSubscription } from '../models/EmailAlertSubscription.js';
import { BaseNotificationService, escapeHtml } from './BaseNotificationService.js';

export class EmailAlertService extends BaseNotificationService {
  #transporter;
  #from;
  #smtpConfigured;

  constructor(options = {}) {
    super();
    const host = (options.host ?? env.SMTP_HOST ?? 'smtp.gmail.com').trim();
    const port = Number(options.port ?? env.SMTP_PORT ?? 465);
    const user = (options.user ?? env.SMTP_USER ?? '').trim();
    const pass = (options.pass ?? env.SMTP_PASS ?? '').replace(/\s+/g, '');

    this.#from = (
      options.from ??
      env.SMTP_FROM ??
      (user || 'Krikbuzz Live <no-reply@krikbuzz.live>')
    ).trim();
    this.#smtpConfigured = Boolean(options.transporter || (user && pass));
    this.#transporter =
      options.transporter ??
      (user && pass
        ? nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
          })
        : null);
  }

  get enabled() {
    return this.#smtpConfigured;
  }

  get smtpConfigured() {
    return this.#smtpConfigured;
  }

  async #sendMail({ to, subject, text, html }) {
    if (!this.#transporter) {
      // Safe local preview when SMTP_USER / SMTP_PASS are not yet configured in server/.env
      console.log(`[email-alert:preview] To: ${to} | Subject: ${subject} | ${text}`);
      return { delivered: false, mode: 'preview' };
    }

    await this.#transporter.sendMail({
      from: this.#from,
      to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  }

  async sendConfirmationEmail({ to, name, matchId }) {
    const safeName = escapeHtml(name || 'Fan');
    const safeMatchId = escapeHtml(matchId);
    const subject = `Krikbuzz Live: Alerts enabled for ${matchId}`;
    const text = `Hi ${name || 'Fan'}, wicket alerts are now active for match "${matchId}". You'll get an email whenever a wicket falls!`;
    const html = `
      <div style="font-family:Arial,sans-serif;background:#1E2022;color:#FFFFFF;padding:24px;border-radius:16px;">
        <h2 style="color:#FFF27A;margin:0 0 8px;">Krikbuzz Live Alerts On</h2>
        <p style="margin:0 0 12px;">Hi ${safeName},</p>
        <p style="margin:0;color:#EAECEF;">You are subscribed to instant wicket alerts for match <strong>${safeMatchId}</strong>.</p>
      </div>
    `;
    return this.#sendMail({ to, subject, text, html });
  }

  async sendWicketEmails({ matchId, ball, scorecard }) {
    const mode = this.#smtpConfigured ? 'smtp' : 'preview';
    if (!ball?.wicket) {
      return { sent: 0, mode, skipped: true };
    }

    const subs = await EmailAlertSubscription.find({ matchId, enabled: true });
    if (!subs.length) {
      return { sent: 0, mode, skipped: false };
    }

    const details = this.formatWicketDetails({ matchId, ball, scorecard });
    const subject = `${details.title} — ${details.scorePart || matchId}`;
    const text = `${details.batterOut} is ${details.kind} off ${details.bowler}! Current score: ${details.scorePart || 'Live'}.`;
    const html = `
      <div style="font-family:Arial,sans-serif;background:#1E2022;color:#FFFFFF;padding:24px;border-radius:16px;">
        <span style="display:inline-block;background:#B9A6F2;color:#1E2022;font-weight:bold;padding:4px 10px;border-radius:999px;font-size:12px;">WICKET ALERT</span>
        <h2 style="color:#FFF27A;margin:12px 0 6px;">${escapeHtml(details.batterOut)} (${escapeHtml(details.kind)})</h2>
        <p style="margin:0 0 8px;">Bowled by <strong>${escapeHtml(details.bowler)}</strong></p>
        <p style="margin:0;font-size:18px;font-weight:bold;">Score: ${escapeHtml(details.scorePart || 'Live')}</p>
      </div>
    `;

    let sent = 0;
    await Promise.allSettled(
      subs.map(async (sub) => {
        if (Number(sub.lastSentSeq || 0) >= Number(ball.seq)) return;
        await this.#sendMail({ to: sub.email, subject, text, html });
        await EmailAlertSubscription.findOneAndUpdate(
          { _id: sub._id },
          { $set: { lastSentSeq: Number(ball.seq) } }
        );
        sent += 1;
      })
    );

    return { sent, mode, skipped: false };
  }

  notifyWicket(payload) {
    return this.sendWicketEmails(payload);
  }
}

export function createEmailAlertService(options = {}) {
  return new EmailAlertService(options);
}
