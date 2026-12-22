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
      <span className="text-xs text-white/75">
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
        setStatusMsg('Run production build/preview to enable push alerts');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();

      if (subscribed && existing) {
        await unsubscribePush(existing.endpoint);
        await existing.unsubscribe();
        setSubscribed(false);
        setStatusMsg('Wicket alerts off');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatusMsg('Notification permission denied');
        return;
      }

      const keyData = await getPushPublicKey();
      if (!keyData.enabled || !keyData.publicKey) {
        setStatusMsg('Push keys not configured on server');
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
      setStatusMsg('Wicket alerts on');
    } catch (err) {
      setStatusMsg(err.message || 'Could not toggle alerts');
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
        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-opacity disabled:opacity-60 ${
          subscribed
            ? 'bg-lemon text-charcoal'
            : 'bg-lavender text-charcoal hover:opacity-90'
        }`}
      >
        {busy ? 'Saving...' : subscribed ? 'Alerts On' : 'Wicket Alerts'}
      </button>
      {statusMsg && (
        <span className="text-xs text-white/85" role="status" aria-live="polite">
          {statusMsg}
        </span>
      )}
    </div>
  );
}
