import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  getAlertStatus,
  getPushPublicKey,
  subscribePush,
  toggleEmailAlerts,
  unsubscribePush,
} from '../lib/api.js';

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
  const { user, token } = useAuth();
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!token) {
      setSubscribed(false);
      return undefined;
    }
    const controller = new AbortController();
    getAlertStatus(matchId, token, controller.signal)
      .then((data) => setSubscribed(Boolean(data.subscribed)))
      .catch(() => {});
    return () => controller.abort();
  }, [matchId, token]);

  const tryToggleWebPush = async (enable) => {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return;
      const existing = await reg.pushManager.getSubscription();
      if (!enable && existing) {
        await unsubscribePush(existing.endpoint);
        await existing.unsubscribe();
        return;
      }
      if (enable) {
        const keyData = await getPushPublicKey();
        if (!keyData.enabled || !keyData.publicKey) return;
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') return;
        const sub =
          existing ||
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
          }));
        await subscribePush(matchId, sub.toJSON());
      }
    } catch {
      // Email alert stays active even if optional browser push isn't available
    }
  };

  if (!user || !token) {
    return (
      <Link
        to="/login"
        className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-xs font-bold text-charcoal soft-pill-shadow transition-colors hover:bg-lemon dark:bg-[#191D2A] dark:text-lemon"
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Alerts
      </Link>
    );
  }

  const handleToggle = async () => {
    setBusy(true);
    setStatusMsg('');

    try {
      const next = !subscribed;
      const data = await toggleEmailAlerts(matchId, token, next);
      setSubscribed(Boolean(data.subscribed));
      setStatusMsg(data.message || (data.subscribed ? `Alerts sent to ${user.email}` : 'Alerts off'));
      await tryToggleWebPush(Boolean(data.subscribed));
    } catch (err) {
      setStatusMsg(
        err.status === 401
          ? 'Session reset after restart — please log in or sign up again.'
          : err.message || 'Could not update alerts'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleToggle}
        disabled={busy}
        aria-pressed={subscribed}
        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold soft-pill-shadow transition-colors disabled:opacity-60 ${
          subscribed
            ? 'bg-charcoal text-lemon dark:bg-lemon dark:text-charcoal'
            : 'bg-surface text-charcoal hover:bg-lemon dark:bg-[#191D2A] dark:text-white'
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {busy ? 'Saving...' : subscribed ? 'Alerts On' : 'Alerts'}
      </button>
      {statusMsg && (
        <span
          className="rounded-full bg-surface/90 px-2.5 py-1 text-[11px] font-bold text-charcoal dark:bg-[#191D2A] dark:text-lemon"
          role="status"
          aria-live="polite"
        >
          {statusMsg}
        </span>
      )}
    </div>
  );
}
