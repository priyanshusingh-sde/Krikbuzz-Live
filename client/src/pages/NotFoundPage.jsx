import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section className="rounded-2xl bg-charcoal p-8 text-center text-white shadow-lg">
      <h1 className="text-3xl font-black text-lemon">404 — Page not found</h1>
      <p className="mt-2 text-sm text-white/85">
        That screen is not part of this match centre.
      </p>
      <Link
        to="/"
        className="mt-6 inline-block rounded-lg bg-lavender px-5 py-2.5 text-sm font-bold text-charcoal transition-opacity hover:opacity-90"
      >
        Back to Match Centre
      </Link>
    </section>
  );
}
