import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PageTransition } from '../components/ScoreEffects.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export function AuthPage({ mode = 'login' }) {
  const isSignup = mode === 'signup';
  const navigate = useNavigate();
  const location = useLocation();
  const { login, signup } = useAuth();

  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const redirectTo = location.state?.from || '/match/demo';

  const handleSubmit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');

    try {
      if (isSignup) {
        await signup({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
        });
      } else {
        await login({
          email: form.email.trim(),
          password: form.password,
        });
      }
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message || 'Authentication failed. Please check your details.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageTransition>
      <div className="mx-auto max-w-md space-y-4 py-2">
        {/* Mini wallet pass card matching the screenshot */}
        <div className="relative overflow-hidden rounded-[26px] bg-yellow-card p-6 text-charcoal wallet-hero-shadow">
          <svg
            aria-hidden="true"
            viewBox="0 0 180 120"
            className="pointer-events-none absolute -bottom-2 -right-2 h-28 w-44 opacity-95"
          >
            <circle cx="88" cy="112" r="40" fill="#B9A6F2" />
            <circle cx="152" cy="84" r="46" fill="#2F3437" />
            <ellipse cx="140" cy="72" rx="3" ry="5" fill="#FFF27A" />
            <ellipse cx="156" cy="72" rx="3" ry="5" fill="#FFF27A" />
          </svg>
          <span className="relative z-10 inline-block rounded-full bg-charcoal px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-lemon">
            Fan Pass
          </span>
          <h1 className="relative z-10 mt-3 text-3xl font-black leading-tight tracking-tight text-charcoal">
            {isSignup ? 'Join Krikbuzz Live' : 'Welcome back'}
          </h1>
          <p className="relative z-10 mt-1 max-w-[75%] text-sm font-semibold text-charcoal/80">
            {isSignup
              ? 'Predict every over, chat live, and climb the leaderboard.'
              : 'Sign in to access predictions and fan chat.'}
          </p>
        </div>

        {/* Crisp white rounded form card */}
        <section className="rounded-[26px] bg-surface/95 p-6 backdrop-blur-sm wallet-card-shadow dark:bg-[#141824]/92">
          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignup && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-extrabold text-charcoal dark:text-lemon">
                  Display Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  maxLength={80}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Aarav"
                  className="mt-1.5 w-full rounded-2xl bg-canvas px-4 py-3 text-sm font-medium text-charcoal placeholder:text-charcoal/45 dark:bg-[#0B0E17] dark:text-white dark:placeholder:text-white/45"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-extrabold text-charcoal dark:text-lemon">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="fan@example.com"
                className="mt-1.5 w-full rounded-2xl bg-canvas px-4 py-3 text-sm font-medium text-charcoal placeholder:text-charcoal/45 dark:bg-[#0B0E17] dark:text-white dark:placeholder:text-white/45"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-extrabold text-charcoal dark:text-lemon">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={isSignup ? 8 : 1}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder={isSignup ? 'Minimum 8 characters' : 'Your password'}
                className="mt-1.5 w-full rounded-2xl bg-canvas px-4 py-3 text-sm font-medium text-charcoal placeholder:text-charcoal/45 dark:bg-[#0B0E17] dark:text-white dark:placeholder:text-white/45"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-2xl bg-lavender px-4 py-2.5 text-xs font-bold text-charcoal"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-charcoal py-3.5 text-sm font-extrabold text-white transition-opacity hover:opacity-90 disabled:opacity-60 dark:bg-lemon dark:text-charcoal"
            >
              {busy ? 'Please wait...' : isSignup ? 'Create Fan Account' : 'Log In'}
            </button>
          </form>

          <p className="mt-5 text-center text-xs font-medium text-charcoal/70 dark:text-white/75">
            {isSignup ? 'Already have an account? ' : 'New to Krikbuzz Live? '}
            <Link
              to={isSignup ? '/login' : '/signup'}
              state={location.state}
              className="font-extrabold text-charcoal underline dark:text-lemon"
            >
              {isSignup ? 'Log in' : 'Sign up'}
            </Link>
          </p>
        </section>
      </div>
    </PageTransition>
  );
}
