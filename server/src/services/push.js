import * as webpush from 'web-push';
import { env } from '../config/env.js';
import { PushSubscription } from '../models/PushSubscription.js';
import { BaseNotificationService } from './BaseNotificationService.js';

export class PushNotificationService extends BaseNotificationService {
  #publicKey;
  #sender;
  #enabled;

  constructor(options = {}) {
    super();
    const publicKey = (options.publicKey ?? env.VAPID_PUBLIC_KEY ?? '').trim();
    const privateKey = (options.privateKey ?? env.VAPID_PRIVATE_KEY ?? '').trim();
    const subject = (options.subject ?? env.VAPID_SUBJECT ?? 'mailto:admin@krikbuzz.live').trim();

    this.#sender = options.webpush ?? webpush;
    this.#enabled = Boolean(publicKey && privateKey);
    this.#publicKey = this.#enabled ? publicKey : null;

    if (this.#enabled && typeof this.#sender.setVapidDetails === 'function') {
      this.#sender.setVapidDetails(subject, publicKey, privateKey);
    }
  }

  get enabled() {
    return this.#enabled;
  }

  get publicKey() {
    return this.#publicKey;
  }

  async sendWicketPush({ matchId, ball, scorecard }) {
    if (!this.#enabled || !ball?.wicket) {
      return { sent: 0, removed: 0, skipped: true };
    }

    const subscriptions = await PushSubscription.find({ matchId });
    if (!subscriptions.length) {
      return { sent: 0, removed: 0, skipped: false };
    }

    const details = this.formatWicketDetails({ matchId, ball, scorecard });
    const payload = JSON.stringify({
      title: details.title,
      body: details.body,
      matchId,
      seq: ball.seq,
      url: '/',
    });

    let sent = 0;
    let removed = 0;

    await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await this.#sender.sendNotification(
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
  }

  notifyWicket(payload) {
    return this.sendWicketPush(payload);
  }
}

export function createPushService(options = {}) {
  return new PushNotificationService(options);
}
