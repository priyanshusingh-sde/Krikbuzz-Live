import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { EmailAlertSubscription } from '../models/EmailAlertSubscription.js';

export function createEmailAlertService(options = {}) {
  const host = (options.host ?? env.SMTP_HOST ?? 'smtp.gmail.com').trim();
  const port = Number(options.port ?? env.SMTP_PORT ?? 465);
  const user = (options.user ?? env.SMTP_USER ?? '').trim();
  const pass = (options.pass ?? env.SMTP_PASS ?? '').trim();
  const from = (
    options.from ??
    env.SMTP_FROM ??
    (user || 'Krikbuzz Live <no-reply@krikbuzz.live>')
  ).trim();

  const smtpConfigured = Boolean(user && pass);
  const transporter =
    options.transporter ??
    (smtpConfigured
      ? nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: { user, pass },
        })
      : null);

  const sendMail = async ({ to, subject, text, html }) => {
    if (!transporter) {
      // Safe local preview when SMTP_USER / SMTP_PASS are not yet configured in server/.env
      console.log(`[email-alert:preview] To: ${to} | Subject: ${subject} | ${text}`);
      return { delivered: false, mode: 'preview' };
    }

    await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  };

  const sendConfirmationEmail = async ({ to, name, matchId }) => {
    const subject = `Krikbuzz Live: Alerts enabled for ${matchId}`;
    const text = `Hi ${name || 'Fan'}, wicket alerts are now active for match "${matchId}". You'll get an email whenever a wicket falls!`;
    const html = `
      <div style="font-family:Arial,sans-serif;background:#1E2022;color:#FFFFFF;padding:24px;border-radius:16px;">
        <h2 style="color:#FFF27A;margin:0 0 8px;">Krikbuzz Live Alerts On</h2>
        <p style="margin:0 0 12px;">Hi ${name || 'Fan'},</p>
        <p style="margin:0;color:#EAECEF;">You are subscribed to instant wicket alerts for match <strong>${matchId}</strong>.</p>
      </div>
    `;
    return sendMail({ to, subject, text, html });
  };

  const sendWicketEmails = async ({ matchId, ball, scorecard }) => {
    if (!ball?.wicket) {
      return { sent: 0, mode: smtpConfigured ? 'smtp' : 'preview', skipped: true };
    }

    const subs = await EmailAlertSubscription.find({ matchId, enabled: true });
    if (!subs.length) {
      return { sent: 0, mode: smtpConfigured ? 'smtp' : 'preview', skipped: false };
    }

    const batterOut = ball.wicket.batterOut || ball.batter || 'Batter';
    const kind = ball.wicket.kind || 'out';
    const scorePart = scorecard
      ? `${scorecard.runs}/${scorecard.wickets} (${scorecard.overs} ov)`
      : '';
    const subject = `WICKET! ${batterOut} (${kind}) — ${scorePart || matchId}`;
    const text = `${batterOut} is ${kind} off ${ball.bowler}! Current score: ${scorePart || 'Live'}.`;
    const html = `
      <div style="font-family:Arial,sans-serif;background:#1E2022;color:#FFFFFF;padding:24px;border-radius:16px;">
        <span style="display:inline-block;background:#B9A6F2;color:#1E2022;font-weight:bold;padding:4px 10px;border-radius:999px;font-size:12px;">WICKET ALERT</span>
        <h2 style="color:#FFF27A;margin:12px 0 6px;">${batterOut} (${kind})</h2>
        <p style="margin:0 0 8px;">Bowled by <strong>${ball.bowler}</strong></p>
        <p style="margin:0;font-size:18px;font-weight:bold;">Score: ${scorePart || 'Live'}</p>
      </div>
    `;

    let sent = 0;
    await Promise.allSettled(
      subs.map(async (sub) => {
        if (Number(sub.lastSentSeq || 0) >= Number(ball.seq)) return;
        await sendMail({ to: sub.email, subject, text, html });
        await EmailAlertSubscription.findOneAndUpdate(
          { _id: sub._id },
          { $set: { lastSentSeq: Number(ball.seq) } }
        );
        sent += 1;
      })
    );

    return { sent, mode: smtpConfigured ? 'smtp' : 'preview', skipped: false };
  };

  return {
    smtpConfigured,
    sendConfirmationEmail,
    sendWicketEmails,
  };
}
