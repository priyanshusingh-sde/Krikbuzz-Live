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
      <section className="mx-auto max-w-md rounded-2xl bg-charcoal p-6 text-white shadow-lg sm:p-8">
        <span className="inline-block rounded-full bg-lavender px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-charcoal">
          Fan Account
        </span>
        <h1 className="mt-3 text-2xl font-black text-lemon">
          {isSignup ? 'Join Krikbuzz Live' : 'Welcome back'}
        </h1>
        <p className="mt-1 text-sm text-white/85">
          {isSignup
            ? 'Create a free fan account to predict overs, climb the leaderboard, and chat live.'
            : 'Log in to submit over predictions and join the fan chat.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {isSignup && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-bold text-lemon">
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
                className="mt-1.5 w-full rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/50"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-bold text-lemon">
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
              className="mt-1.5 w-full rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/50"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-bold text-lemon">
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
              className="mt-1.5 w-full rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/50"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-lavender px-4 py-2.5 text-xs font-bold text-charcoal"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-lavender py-3 text-sm font-extrabold text-charcoal transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy ? 'Please wait...' : isSignup ? 'Create Fan Account' : 'Log In'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-white/85">
          {isSignup ? 'Already have an account? ' : 'New to Krikbuzz Live? '}
          <Link
            to={isSignup ? '/login' : '/signup'}
            state={location.state}
            className="font-bold text-lemon underline"
          >
            {isSignup ? 'Log in' : 'Sign up'}
          </Link>
        </p>
      </section>
    </PageTransition>
  );
}
