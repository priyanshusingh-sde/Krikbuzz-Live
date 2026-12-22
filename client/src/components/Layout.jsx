import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export function Layout() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-lemon text-charcoal flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-lavender focus:px-4 focus:py-2 focus:font-bold focus:text-charcoal"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 h-[57px] bg-charcoal text-white border-b-2 border-lavender/40">
        <div className="mx-auto flex h-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <NavLink
            to="/"
            className="flex shrink-0 items-center gap-2 font-extrabold tracking-tight text-base text-lemon sm:text-lg"
          >
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-lavender text-charcoal text-xs font-black"
              aria-hidden="true"
            >
              KB
            </span>
            <span>Krikbuzz Live</span>
          </NavLink>

          <nav aria-label="Primary" className="flex items-center gap-1.5 sm:gap-2">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-3 sm:text-sm ${
                  isActive ? 'bg-lavender text-charcoal' : 'text-white hover:bg-white/10'
                }`
              }
            >
              Matches
            </NavLink>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden max-w-[120px] truncate text-xs font-bold text-lemon sm:inline">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25 sm:px-3"
                >
                  Log out
                </button>
              </div>
            ) : (
              <>
                <NavLink
                  to="/login"
                  className={({ isActive }) =>
                    `rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-3 sm:text-sm ${
                      isActive ? 'bg-lavender text-charcoal' : 'text-white hover:bg-white/10'
                    }`
                  }
                >
                  Log in
                </NavLink>
                <NavLink
                  to="/signup"
                  className={({ isActive }) =>
                    `rounded-lg px-2.5 py-1.5 text-xs font-bold transition-opacity sm:px-3 sm:text-sm ${
                      isActive
                        ? 'bg-lemon text-charcoal'
                        : 'bg-lavender text-charcoal hover:opacity-90'
                    }`
                  }
                >
                  Sign up
                </NavLink>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6 sm:py-6">
        <Outlet />
      </main>

      <footer className="bg-charcoal py-4 text-center text-xs text-lemon">
        <div className="mx-auto max-w-4xl px-4">
          Krikbuzz Live · Real-time cricket match centre
        </div>
      </footer>
    </div>
  );
}
