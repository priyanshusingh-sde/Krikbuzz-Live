import { NavLink, Outlet } from 'react-router-dom';

export function Layout() {
  return (
    <div className="min-h-screen bg-lemon text-charcoal flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-lavender focus:px-4 focus:py-2 focus:font-semibold focus:text-charcoal"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 bg-charcoal text-white border-b-2 border-lavender/40">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-6">
          <NavLink
            to="/"
            className="flex items-center gap-2 font-extrabold tracking-tight text-lg text-lemon"
          >
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-lavender text-charcoal text-sm font-black"
              aria-hidden="true"
            >
              KB
            </span>
            <span>Krikbuzz Live</span>
          </NavLink>

          <nav aria-label="Primary">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-lavender text-charcoal'
                    : 'text-white hover:bg-white/10'
                }`
              }
            >
              Match Centre
            </NavLink>
          </nav>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="bg-charcoal text-lemon/90 py-4 text-center text-xs">
        <div className="mx-auto max-w-4xl px-4">
          Krikbuzz Live · Real-time cricket match centre
        </div>
      </footer>
    </div>
  );
}
