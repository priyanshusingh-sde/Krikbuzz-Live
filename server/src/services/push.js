import * as webpush from 'web-push';
import { env } from '../config/env.js';
import { PushSubscription } from '../models/PushSubscription.js';

export function createPushService(options = {}) {
  const publicKey = (options.publicKey ?? env.VAPID_PUBLIC_KEY ?? '').trim();
  const privateKey = (options.privateKey ?? env.VAPID_PRIVATE_KEY ?? '').trim();
  const subject = (options.subject ?? env.VAPID_SUBJECT ?? 'mailto:admin@krikbuzz.live').trim();
  const sender = options.webpush ?? webpush;

  const enabled = Boolean(publicKey && privateKey);
  if (enabled && typeof sender.setVapidDetails === 'function') {
    sender.setVapidDetails(subject, publicKey, privateKey);
  }

  const sendWicketPush = async ({ matchId, ball, scorecard }) => {
    if (!enabled || !ball?.wicket) {
      return { sent: 0, removed: 0, skipped: true };
    }

    const subscriptions = await PushSubscription.find({ matchId });
    if (!subscriptions.length) {
      return { sent: 0, removed: 0, skipped: false };
    }

    const batterOut = ball.wicket.batterOut || ball.batter || 'Batter';
    const kind = ball.wicket.kind || 'out';
    const scorePart = scorecard
      ? `${scorecard.runs}/${scorecard.wickets} (${scorecard.overs})`
      : '';

    const payload = JSON.stringify({
      title: `WICKET! ${batterOut} (${kind})`,
      body: `${ball.bowler} strikes! ${scorePart}`.trim(),
      matchId,
      seq: ball.seq,
      url: '/',
    });

    let sent = 0;
    let removed = 0;

    await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await sender.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            payload
          );
          sent += 1;
        } catch (err) {
          // 404/410 means subscription expired or was revoked — prune it cleanly
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await PushSubscription.deleteOne({ endpoint: sub.endpoint });
            removed += 1;
          }
        }
      })
    );

    return { sent, removed, skipped: false };
  };

  return {
    enabled,
    publicKey: enabled ? publicKey : null,
    sendWicketPush,
  };
}
