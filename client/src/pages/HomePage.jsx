import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api.js';

export function HomePage() {
  const [health, setHealth] = useState({ status: 'loading', error: null });

  useEffect(() => {
    const controller = new AbortController();

    getHealth(controller.signal)
      .then((data) => {
        setHealth({ status: data.status === 'ok' ? 'ok' : 'error', error: null });
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setHealth({ status: 'error', error: err.message });
        }
      });

    return () => controller.abort();
  }, []);

  return (
    <section aria-labelledby="welcome-heading" className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="rounded-2xl bg-charcoal p-6 text-white shadow-lg sm:p-8"
      >
        <p className="inline-block rounded-full bg-lavender px-3 py-1 text-xs font-bold uppercase tracking-wider text-charcoal">
          Foundation Ready
        </p>
        <h1
          id="welcome-heading"
          className="mt-4 text-3xl font-black tracking-tight text-lemon sm:text-4xl"
        >
          Every ball, live in under a second.
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/90 sm:text-base">
          Krikbuzz Live workspace is initialized with React, Vite, Tailwind CSS, React Router,
          Motion, Lenis, Express, Mongoose, native WebSockets, Zod, and Vitest.
        </p>

        <div
          className="mt-6 flex flex-wrap items-center gap-3 rounded-xl bg-white/10 px-4 py-3 text-sm"
          role="status"
          aria-live="polite"
        >
          <span className="font-semibold text-lemon">API Health:</span>
          {health.status === 'loading' && (
            <span className="text-white/90">Checking /api/health...</span>
          )}
          {health.status === 'ok' && (
            <span className="inline-flex items-center gap-2 font-semibold text-white">
              <span className="h-2.5 w-2.5 rounded-full bg-lemon" aria-hidden="true" />
              ok
            </span>
          )}
          {health.status === 'error' && (
            <span className="font-semibold text-lavender">
              Unavailable ({health.error})
            </span>
          )}
        </div>
      </motion.div>
    </section>
  );
}
