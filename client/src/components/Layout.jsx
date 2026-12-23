import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { SpaceSnowBackdrop } from './SpaceSnowBackdrop.jsx';

export const BRAND_LOGO_URL =
  'https://cdn.vectorstock.com/i/preview-1x/73/14/cricket-player-logo-inside-a-shape-of-circle-vector-50077314.jpg';

export function Layout() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const location = useLocation();
  const isMatchDetail = location.pathname.startsWith('/match/');
  const [homeViewMode, setHomeViewMode] = useState('cards');
  const [logoError, setLogoError] = useState(false);

  return (
    <div className="relative min-h-screen text-charcoal flex flex-col dark:text-[#F4F5F8]">
      <SpaceSnowBackdrop />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-charcoal focus:px-4 focus:py-2 focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>

      {/* Rounded floating pill navbar matching the search bar */}
      <header className="sticky top-3 z-40 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 rounded-full border border-charcoal/5 bg-surface/92 px-3 py-2 backdrop-blur-md soft-pill-shadow dark:border-white/10 dark:bg-[#141824]/92 sm:px-4">
          <NavLink
            to="/"
            className="flex shrink-0 items-center gap-2.5 text-charcoal dark:text-lemon"
          >
            {/* Circular logo container */}
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white ring-2 ring-charcoal/15 shadow-sm dark:ring-lavender/60">
              {!logoError ? (
                <img
                  src={BRAND_LOGO_URL}
                  alt="Krikbuzz Live logo"
                  onError={() => setLogoError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span
                  className="flex h-full w-full items-center justify-center bg-charcoal text-xs font-black text-lemon"
                  aria-hidden="true"
                >
                  KB
                </span>
              )}
            </div>
            <span className="font-brand translate-y-[3px] text-base leading-none tracking-[0.08em] sm:text-xl">
              Krikbuzz Live
            </span>
          </NavLink>

          <div className="flex items-center gap-2">
            {/* Dark / Light mode toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-canvas text-charcoal transition-colors hover:bg-lemon dark:bg-[#1E2434] dark:text-lemon dark:hover:bg-[#2A3248] sm:h-10 sm:w-10"
            >
              {isDark ? (
                <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" strokeLinejoin="round" />
                </svg>
              )}
            </button>

            <nav
              aria-label="Primary"
              className="flex items-center gap-1 rounded-full bg-canvas p-1 dark:bg-[#0D111C]"
            >
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `rounded-full px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-4 sm:text-sm ${
                    isActive
                      ? 'bg-charcoal text-white dark:bg-lemon dark:text-charcoal'
                      : 'text-charcoal/80 hover:text-charcoal dark:text-white/85 dark:hover:text-white'
                  }`
                }
              >
                Matches
              </NavLink>

              {user ? (
                <>
                  <span className="hidden max-w-[110px] truncate px-2 text-xs font-bold text-charcoal dark:text-lemon sm:inline">
                    {user.name}
                  </span>
                  <button
                    type="button"
                    onClick={logout}
                    className="rounded-full bg-lavender px-2.5 py-1.5 text-xs font-bold text-charcoal transition-opacity hover:opacity-90 sm:px-4 sm:text-sm"
                  >
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <NavLink
                    to="/login"
                    className={({ isActive }) =>
                      `rounded-full px-2.5 py-1.5 text-xs font-bold transition-colors sm:px-4 sm:text-sm ${
                        isActive
                          ? 'bg-charcoal text-white dark:bg-lemon dark:text-charcoal'
                          : 'text-charcoal/80 hover:text-charcoal dark:text-white/85 dark:hover:text-white'
                      }`
                    }
                  >
                    Log in
                  </NavLink>
                  <NavLink
                    to="/signup"
                    className={({ isActive }) =>
                      `rounded-full px-2.5 py-1.5 text-xs font-bold transition-opacity sm:px-4 sm:text-sm ${
                        isActive
                          ? 'bg-charcoal text-white dark:bg-lemon dark:text-charcoal'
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
        </div>
      </header>

      <main
        id="main-content"
        className={`relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6 lg:px-8 ${
          isMatchDetail ? 'pb-12' : 'pb-28'
        }`}
      >
        <Outlet context={{ homeViewMode, setHomeViewMode }} />
      </main>

      {!isMatchDetail && (
        <div className="fixed bottom-5 left-1/2 z-30 -translate-x-1/2">
          <div className="flex items-center gap-1 rounded-full border border-charcoal/5 bg-surface/95 p-1.5 backdrop-blur-md soft-pill-shadow dark:border-white/10 dark:bg-[#141824]/95">
            <NavLink
              to="/match/demo"
              className="rounded-full px-5 py-2 text-xs font-bold text-charcoal/75 transition-colors hover:text-charcoal dark:text-white/80 dark:hover:text-white sm:text-sm"
            >
              Live match
            </NavLink>
            <NavLink
              to="/"
              end
              data-testid="dock-mode-label"
              className={({ isActive }) =>
                `rounded-full px-5 py-2 text-xs font-bold transition-colors sm:text-sm ${
                  isActive
                    ? 'bg-charcoal text-white dark:bg-lemon dark:text-charcoal'
                    : 'text-charcoal/75 hover:text-charcoal dark:text-white/80 dark:hover:text-white'
                }`
              }
            >
              {homeViewMode === 'stack' ? 'Stack' : 'Cards'}
            </NavLink>
          </div>
        </div>
      )}
    </div>
  );
}
