import { useState } from 'react';
import { getPushPublicKey, subscribePush, unsubscribePush } from '../lib/api.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function WicketPushButton({ matchId = 'demo' }) {
  const supported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  if (!supported) {
    return (
      <span className="sr-only">
        Wicket alerts unavailable on this browser
      </span>
    );
  }

  const handleToggle = async () => {
    setBusy(true);
    setStatusMsg('');

    try {
      const existingReg = await navigator.serviceWorker.getRegistration();
      if (!existingReg) {
        setStatusMsg('Run production build/preview for push alerts');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();

      if (subscribed && existing) {
        await unsubscribePush(existing.endpoint);
        await existing.unsubscribe();
        setSubscribed(false);
        setStatusMsg('Alerts off');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatusMsg('Permission denied');
        return;
      }

      const keyData = await getPushPublicKey();
      if (!keyData.enabled || !keyData.publicKey) {
        setStatusMsg('Push keys not set');
        return;
      }

      const sub =
        existing ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        }));

      await subscribePush(matchId, sub.toJSON());
      setSubscribed(true);
      setStatusMsg('Alerts on');
    } catch (err) {
      setStatusMsg(err.message || 'Could not toggle');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={handleToggle}
        disabled={busy}
        aria-pressed={subscribed}
        className={`rounded-full px-3.5 py-2 text-xs font-bold soft-pill-shadow transition-colors disabled:opacity-60 ${
          subscribed
            ? 'bg-charcoal text-lemon'
            : 'bg-surface text-charcoal hover:bg-lemon'
        }`}
      >
        {busy ? 'Saving...' : subscribed ? 'Alerts On' : 'Alerts'}
      </button>
      {statusMsg && (
        <span className="text-[11px] font-semibold text-charcoal/70" role="status" aria-live="polite">
          {statusMsg}
        </span>
      )}
    </div>
  );
}
