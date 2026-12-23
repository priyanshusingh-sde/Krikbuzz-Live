import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-md rounded-[26px] bg-surface p-8 text-center wallet-card-shadow">
      <p className="inline-block rounded-full bg-yellow-card px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-charcoal">
        404
      </p>
      <h1 className="mt-3 text-3xl font-black tracking-tight text-charcoal">Page not found</h1>
      <p className="mt-2 text-sm text-charcoal/70">
        That card is not part of this match centre.
      </p>
      <Link
        to="/"
        className="mt-6 inline-block rounded-full bg-charcoal px-6 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90"
      >
        Back to Cards
      </Link>
    </section>
  );
}
