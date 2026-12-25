import gsap from 'gsap';
import { motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { FeatureCardArtwork, MatchHeroCard } from '../components/MatchHeroCard.jsx';
import { BallBurstOverlay, PageTransition, SkeletonBlock } from '../components/ScoreEffects.jsx';
import { useMatchSocket } from '../hooks/useMatchSocket.js';
import { getMatches } from '../lib/api.js';
import { loadOfflineScorecard, saveOfflineScorecard } from '../lib/offlineCache.js';

const FEATURE_CARDS = [
  {
    id: 'live',
    title: 'Live Feed',
    eyebrow: 'BALL-BY-BALL',
    subtitle: 'Instant deliveries & AI commentary',
    bgClass: 'bg-charcoal text-white dark:bg-[#191E2C]',
    eyebrowClass: 'text-lemon/90',
    subClass: 'text-white/80',
    ctaClass: 'bg-lemon text-charcoal',
    to: '/match/demo?tab=live',
    artwork: 'live',
  },
  {
    id: 'predict',
    title: 'Predict Over',
    eyebrow: '10 EXACT · 3 ADJ',
    subtitle: 'Lock 0-5, 6-10, or 11+ before first ball',
    bgClass: 'bg-lavender text-charcoal',
    eyebrowClass: 'text-charcoal/75',
    subClass: 'text-charcoal/80',
    ctaClass: 'bg-charcoal text-white',
    to: '/match/demo?tab=predict',
    artwork: 'predict',
  },
  {
    id: 'scorecard',
    title: 'Scorecard',
    eyebrow: 'FULL STATS',
    subtitle: 'Batting, bowling, extras & strike rates',
    bgClass: 'bg-cream text-charcoal border border-charcoal/10',
    eyebrowClass: 'text-charcoal/70',
    subClass: 'text-charcoal/75',
    ctaClass: 'bg-charcoal text-white',
    to: '/match/demo?tab=scorecard',
    artwork: 'scorecard',
  },
  {
    id: 'leaderboard',
    title: 'Leaderboard',
    eyebrow: 'LIVE RANKS',
    subtitle: 'Climb the board after every over',
    bgClass: 'bg-forest text-white',
    eyebrowClass: 'text-lemon',
    subClass: 'text-white/80',
    ctaClass: 'bg-lavender text-charcoal',
    to: '/match/demo?tab=leaderboard',
    artwork: 'leaderboard',
  },
  {
    id: 'chat',
    title: 'Fan Chat',
    eyebrow: 'MODERATED LIVE',
    subtitle: 'Cheer with fans · English & Hinglish filter',
    bgClass: 'bg-terracotta text-white',
    eyebrowClass: 'text-lemon',
    subClass: 'text-white/85',
    ctaClass: 'bg-white text-charcoal',
    to: '/match/demo?tab=chat',
    artwork: 'chat',
    checker: true,
  },
  {
    id: 'ask',
    title: 'Ask the Match',
    eyebrow: 'VOICE + TEXT AI',
    subtitle: 'Grounded answers straight from live stats',
    bgClass: 'bg-surface text-charcoal border border-charcoal/10 dark:bg-[#191E2C] dark:text-white dark:border-white/10',
    eyebrowClass: 'text-charcoal/65 dark:text-lemon',
    subClass: 'text-charcoal/75 dark:text-white/75',
    ctaClass: 'bg-lavender text-charcoal',
    to: '/match/demo?tab=ask',
    artwork: 'ask',
  },
];

export function MatchesPage() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offlineNote, setOfflineNote] = useState(false);
  const [search, setSearch] = useState('');
  const [burstEvent, setBurstEvent] = useState(null);
  const burstTimerRef = useRef(null);
  // 'cards' (first folder icon) shows Cards heading + cards grid as-is;
  // 'stack' (second windows icon) shows Stack heading + overlapping stacked cards.
  const outletCtx = useOutletContext();
  const [localViewMode, setLocalViewMode] = useState('cards');
  const viewMode = outletCtx?.homeViewMode ?? localViewMode;
  const setViewMode = outletCtx?.setHomeViewMode ?? setLocalViewMode;
  const cardsContainerRef = useRef(null);

  const triggerBurst = useCallback((kind, detail) => {
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    setBurstEvent({ id: `${kind}-${Date.now()}`, kind, detail });
    burstTimerRef.current = window.setTimeout(() => setBurstEvent(null), 1400);
  }, []);

  useEffect(
    () => () => {
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    },
    []
  );

  const load = useCallback(async (signal, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const data = await getMatches(signal);
      const list = data.matches || [];
      setMatches(list);
      setOfflineNote(false);
      for (const m of list) {
        saveOfflineScorecard(m.matchId, { match: m, scorecard: m.scorecard });
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (!silent) {
        const cached = loadOfflineScorecard('demo');
        if (cached?.match) {
          setMatches([{ ...cached.match, scorecard: cached.scorecard }]);
          setOfflineNote(true);
          setError('');
        } else {
          setError(err.message || 'Failed to load matches.');
        }
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal, false);

    // Periodic refresh keeps match status & any new matches synchronized
    const interval = window.setInterval(() => {
      load(undefined, true);
    }, 15_000);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [load]);

  // Real-time WebSocket updates for the homepage live match card
  const handleLiveBall = useCallback(
    (ball, rawMsg) => {
      if (ball?.wicket) {
        triggerBurst('wicket', `${ball.wicket.batterOut || ball.batter} (${ball.wicket.kind})`);
      } else if (ball?.runsOffBat === 6) {
        triggerBurst('six', `${ball.batter} clears the ropes!`);
      } else if (ball?.runsOffBat === 4) {
        triggerBurst('four', `${ball.batter} finds the fence!`);
      }

      const liveScorecard = rawMsg?.scorecard;
      if (!liveScorecard) return;

      setMatches((prev) => {
        const targetId = rawMsg.matchId || ball?.matchId || 'demo';
        const idx = prev.findIndex((m) => m.matchId === targetId);
        if (idx === -1) return prev;

        const current = prev[idx];
        const nextStatus = liveScorecard.result
          ? 'completed'
          : liveScorecard.target &&
              liveScorecard.currentInnings === 1 &&
              liveScorecard.legalBalls >= (current.oversPerInnings || 5) * 6
            ? 'innings_break'
            : 'live';

        const updated = {
          ...current,
          status: nextStatus,
          currentCycle: ball?.cycle ?? current.currentCycle,
          currentInnings: liveScorecard.currentInnings ?? current.currentInnings,
          scorecard: liveScorecard,
        };
        saveOfflineScorecard(targetId, { match: updated, scorecard: liveScorecard });

        const next = [...prev];
        next[idx] = updated;
        return next;
      });
    },
    [triggerBurst]
  );

  // Never persist lastSeq from the homepage preview socket so /match/demo keeps full replay cleanly
  useMatchSocket('demo', {
    enabled: true,
    persistSeq: false,
    initialSince: 0,
    onBall: handleLiveBall,
    onMessage: (msg) => {
      if (msg?.type === 'ready' && msg.scorecard) {
        setMatches((prev) => {
          const idx = prev.findIndex((m) => m.matchId === (msg.matchId || 'demo'));
          if (idx === -1) return prev;
          const next = [...prev];
          next[idx] = { ...next[idx], scorecard: msg.scorecard };
          return next;
        });
      }
    },
  });

  // GSAP stagger entrance when switching between Cards and Stack views
  useEffect(() => {
    const el = cardsContainerRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return undefined;

    const ctx = gsap.context(() => {
      const items = el.querySelectorAll('[data-gsap-card]');
      if (items.length === 0) return;
      gsap.fromTo(
        items,
        { opacity: 0, y: viewMode === 'stack' ? 28 : 18, scale: 0.97 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.42,
          stagger: 0.055,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );
    }, el);

    return () => ctx.revert();
  }, [viewMode]);

  const query = search.trim().toLowerCase();

  const filteredMatches = useMemo(() => {
    if (!query) return matches;
    return matches.filter((m) => m.title.toLowerCase().includes(query));
  }, [matches, query]);

  const filteredCards = useMemo(() => {
    if (!query) return FEATURE_CARDS;
    return FEATURE_CARDS.filter(
      (c) =>
        c.title.toLowerCase().includes(query) ||
        c.subtitle.toLowerCase().includes(query) ||
        c.eyebrow.toLowerCase().includes(query)
    );
  }, [query]);

  return (
    <PageTransition>
      <section aria-labelledby="matches-heading" className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1
              id="matches-heading"
              className="text-3xl font-black tracking-tight text-charcoal dark:text-lemon sm:text-4xl"
            >
              {viewMode === 'stack' ? 'Stack' : 'Cards'}
            </h1>
            {offlineNote && (
              <p className="mt-1 inline-block rounded-full bg-charcoal px-3 py-0.5 text-[11px] font-bold text-lemon dark:bg-lemon dark:text-charcoal">
                Offline — showing cached scorecard
              </p>
            )}
          </div>

          {/* Toggle pill right below Sign up:
              1st icon (folder) -> displays "Cards" as it is now
              2nd icon (windows) -> displays "Stack" */}
          <div
            role="group"
            aria-label="Card layout view"
            className="flex items-center gap-1 rounded-full bg-surface p-1 soft-pill-shadow dark:bg-[#141824]"
          >
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-pressed={viewMode === 'cards'}
              aria-label="Cards view"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                viewMode === 'cards'
                  ? 'bg-charcoal text-white dark:bg-lemon dark:text-charcoal'
                  : 'text-charcoal/70 hover:text-charcoal dark:text-white/75 dark:hover:text-white'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="4" y="6" width="16" height="12" rx="3" />
                <path d="M7 3h10" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('stack')}
              aria-pressed={viewMode === 'stack'}
              aria-label="Stack view"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                viewMode === 'stack'
                  ? 'bg-charcoal text-white dark:bg-lemon dark:text-charcoal'
                  : 'text-charcoal/70 hover:text-charcoal dark:text-white/75 dark:hover:text-white'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="4" y="4" width="6.5" height="6.5" rx="2" />
                <rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
                <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" />
                <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" />
              </svg>
            </button>
          </div>
        </div>

        <div className="relative">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/45 dark:text-lemon/80"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search matches and match cards"
            placeholder={`Search live matches & ${FEATURE_CARDS.length} cards`}
            className="w-full rounded-full bg-surface/95 py-3 pl-11 pr-4 text-sm font-medium text-charcoal placeholder:text-charcoal/45 soft-pill-shadow backdrop-blur-sm dark:bg-[#141824]/90 dark:text-white dark:placeholder:text-white/55"
          />
        </div>

        {loading && (
          <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading matches">
            <div className="h-44 rounded-[26px] bg-yellow-card/70 p-6 space-y-3 wallet-card-shadow">
              <SkeletonBlock className="h-4 w-24 bg-charcoal/15" />
              <SkeletonBlock className="h-7 w-2/3 bg-charcoal/15" />
              <SkeletonBlock className="h-10 w-1/3 bg-charcoal/15" />
            </div>
            <div className="h-44 rounded-[26px] bg-charcoal/90 p-6 space-y-3 wallet-card-shadow">
              <SkeletonBlock className="h-4 w-20 bg-white/15" />
              <SkeletonBlock className="h-7 w-1/2 bg-white/15" />
            </div>
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-[26px] bg-charcoal p-6 text-white wallet-card-shadow dark:bg-[#141824]">
            <p className="text-base font-extrabold text-lemon">Could not load live matches</p>
            <p className="mt-1 text-sm text-white/80">{error}</p>
            <button
              type="button"
              onClick={() => load()}
              className="mt-4 rounded-full bg-lavender px-5 py-2 text-sm font-bold text-charcoal"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && filteredMatches.length === 0 && (
          <div className="rounded-[26px] bg-surface p-6 text-center wallet-card-shadow dark:bg-[#141824]">
            <p className="text-base font-extrabold text-charcoal dark:text-lemon">No matches active right now</p>
            <p className="mt-1 text-sm text-charcoal/70 dark:text-white/75">
              Start the backend server to launch the always-live demo match.
            </p>
          </div>
        )}

        {!loading && !error && filteredMatches.length > 0 && (
          <div className="grid gap-5 lg:grid-cols-12">
            {filteredMatches.map((match) => {
              const sc = match.scorecard;
              const innNum = sc?.currentInnings || 1;
              const inn = sc?.innings?.[innNum];
              const statusLabel =
                match.status === 'innings_break'
                  ? 'INNINGS BREAK'
                  : match.status === 'completed'
                    ? 'FINAL RESULT'
                    : 'LIVE MATCH';
              return (
                <motion.div
                  key={match.matchId}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24 }}
                  className={filteredMatches.length === 1 ? 'lg:col-span-7' : 'lg:col-span-6'}
                >
                  <Link
                    to={`/match/${encodeURIComponent(match.matchId)}`}
                    className="block transition-transform duration-200 hover:-translate-y-1 focus-visible:rounded-[26px]"
                    aria-label={`Open ${match.title}`}
                  >
                    <MatchHeroCard
                      title={match.title}
                      teamLabel={`${inn?.teamShort || inn?.team || 'LIVE'} · Inn ${innNum}`}
                      battingTeam={inn?.team}
                      scoreValue={sc ? `${sc.runs}/${sc.wickets}` : '0/0'}
                      overs={sc?.overs ?? '0.0'}
                      runRate={sc?.runRate ?? 0}
                      target={sc?.target}
                      statusLabel={statusLabel}
                    />
                  </Link>
                  {burstEvent && (
                    <div className="mt-3">
                      <BallBurstOverlay event={burstEvent} />
                    </div>
                  )}
                </motion.div>
              );
            })}

            {filteredMatches.length === 1 && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.26, delay: 0.04 }}
                className="hidden lg:col-span-5 lg:block"
              >
                <div className="flex h-full flex-col justify-between rounded-[26px] bg-surface/95 p-6 backdrop-blur-sm wallet-card-shadow dark:bg-[#141824]/92">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-mint-soft px-3 py-1 text-xs font-extrabold text-forest">
                      <span className="h-2 w-2 rounded-full bg-forest" aria-hidden="true" />
                      Live Centre Ready
                    </span>
                    <h2 className="mt-3 text-xl font-black text-charcoal dark:text-white">
                      Every delivery synced in under a second
                    </h2>
                    <p className="mt-1.5 text-sm text-charcoal/70 dark:text-white/75">
                      Jump into the ball-by-ball feed, lock over predictions, climb the leaderboard, or ask the match with voice or text.
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2">
                    <Link
                      to={`/match/${encodeURIComponent(filteredMatches[0].matchId)}?tab=live`}
                      className="rounded-full bg-charcoal px-5 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90 dark:bg-lemon dark:text-charcoal"
                    >
                      Open Match Centre →
                    </Link>
                    <Link
                      to={`/match/${encodeURIComponent(filteredMatches[0].matchId)}?tab=ask`}
                      className="rounded-full bg-lavender px-4 py-2.5 text-sm font-bold text-charcoal transition-opacity hover:opacity-90"
                    >
                      Ask AI
                    </Link>
                  </div>
                </div>
              </motion.div>
            )}
          </div>
        )}

        {filteredCards.length > 0 && (
          <div ref={cardsContainerRef} className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-charcoal/70 dark:text-white/75">
                {viewMode === 'stack' ? 'Match Centre Stack' : 'Match Centre Cards'}
              </h2>
              <span className="text-xs font-bold text-charcoal/60 dark:text-white/65">
                {filteredCards.length} cards
              </span>
            </div>

            {viewMode === 'stack' ? (
              <div data-testid="stack-view" className="mx-auto max-w-lg pb-6">
                {filteredCards.map((card, idx) => (
                  <div
                    key={card.id}
                    data-gsap-card
                    style={{ zIndex: idx + 1 }}
                    className={`relative transition-transform duration-200 hover:-translate-y-3 ${
                      idx === 0 ? '' : '-mt-8 sm:-mt-10'
                    }`}
                  >
                    <Link
                      to={card.to}
                      className={`block overflow-hidden rounded-[26px] p-5 pb-12 wallet-card-shadow ${card.bgClass}`}
                    >
                      {card.checker && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-x-0 top-0 h-3 opacity-30"
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(90deg, #fff 0 14px, transparent 14px 28px)',
                          }}
                        />
                      )}
                      <div className="relative z-10 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className={`text-[11px] font-extrabold uppercase tracking-wider ${card.eyebrowClass}`}>
                            {card.eyebrow}
                          </p>
                          <h3 className="mt-1 text-2xl font-black tracking-tight">
                            {card.title}
                          </h3>
                          <p className={`mt-1 text-xs font-medium sm:text-sm ${card.subClass}`}>
                            {card.subtitle}
                          </p>
                        </div>
                        <div className="shrink-0 scale-90 sm:scale-100">
                          <FeatureCardArtwork variant={card.artwork} />
                        </div>
                      </div>
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <div data-testid="cards-view" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredCards.map((card) => (
                  <div key={card.id} data-gsap-card>
                    <Link
                      to={card.to}
                      className={`relative flex h-full min-h-[168px] flex-col justify-between overflow-hidden rounded-[24px] p-5 wallet-card-shadow transition-transform duration-200 hover:-translate-y-1 ${card.bgClass}`}
                    >
                      {card.checker && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-x-0 top-0 h-3 opacity-30"
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(90deg, #fff 0 14px, transparent 14px 28px)',
                          }}
                        />
                      )}
                      <div className="relative z-10 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={`text-[11px] font-extrabold uppercase tracking-wider ${card.eyebrowClass}`}>
                            {card.eyebrow}
                          </p>
                          <h3 className="mt-1 text-2xl font-black leading-tight tracking-tight">
                            {card.title}
                          </h3>
                        </div>
                        <div className="-mr-2 -mt-1 shrink-0">
                          <FeatureCardArtwork variant={card.artwork} />
                        </div>
                      </div>

                      <div className="relative z-10 mt-3 flex items-end justify-between gap-3">
                        <p className={`text-xs font-medium leading-snug ${card.subClass}`}>
                          {card.subtitle}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${card.ctaClass}`}
                        >
                          Open →
                        </span>
                      </div>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </PageTransition>
  );
}
