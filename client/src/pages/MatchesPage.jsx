import { motion } from 'framer-motion';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageTransition, SkeletonBlock } from '../components/ScoreEffects.jsx';
import { getMatches } from '../lib/api.js';
import { loadOfflineScorecard, saveOfflineScorecard } from '../lib/offlineCache.js';

export function MatchesPage() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offlineNote, setOfflineNote] = useState(false);

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError('');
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
      const cached = loadOfflineScorecard('demo');
      if (cached?.match) {
        setMatches([{ ...cached.match, scorecard: cached.scorecard }]);
        setOfflineNote(true);
        setError('');
      } else {
        setError(err.message || 'Failed to load matches.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <PageTransition>
      <section aria-labelledby="matches-heading" className="space-y-5">
        <div className="space-y-1">
          <h1 id="matches-heading" className="text-2xl font-black tracking-tight text-charcoal sm:text-3xl">
            Live Matches
          </h1>
          <p className="text-sm font-semibold text-charcoal/85">
            Tap any match to follow ball-by-ball commentary, predictions, chat, and grounded AI stats.
          </p>
          {offlineNote && (
            <p className="inline-block rounded-lg bg-charcoal px-3 py-1 text-xs font-bold text-lemon">
              Offline mode — showing your last cached scorecard
            </p>
          )}
        </div>

        {loading && (
          <div className="space-y-3" aria-busy="true" aria-label="Loading matches">
            <div className="rounded-2xl bg-charcoal p-5 space-y-3">
              <SkeletonBlock className="h-4 w-24" />
              <SkeletonBlock className="h-6 w-2/3" />
              <SkeletonBlock className="h-10 w-1/3" />
            </div>
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-2xl bg-charcoal p-6 text-white shadow-lg">
            <p className="text-sm font-bold text-lemon">Could not load live matches</p>
            <p className="mt-1 text-sm text-white/85">{error}</p>
            <button
              type="button"
              onClick={() => load()}
              className="mt-4 rounded-xl bg-lavender px-4 py-2 text-sm font-bold text-charcoal"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && matches.length === 0 && (
          <div className="rounded-2xl bg-charcoal p-6 text-center text-white shadow-lg">
            <p className="text-base font-bold text-lemon">No matches active right now</p>
            <p className="mt-1 text-sm text-white/80">
              Start the backend server to launch the always-live demo match.
            </p>
          </div>
        )}

        {!loading && !error && matches.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2">
            {matches.map((match) => {
              const sc = match.scorecard;
              const innNum = sc?.currentInnings || 1;
              const inn = sc?.innings?.[innNum];
              return (
                <motion.li
                  key={match.matchId}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                >
                  <Link
                    to={`/match/${encodeURIComponent(match.matchId)}`}
                    className="block rounded-2xl bg-charcoal p-5 text-white shadow-lg transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-lavender"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-lavender px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-charcoal">
                        <span className="h-1.5 w-1.5 rounded-full bg-charcoal" aria-hidden="true" />
                        {match.status === 'innings_break'
                          ? 'Innings Break'
                          : match.status === 'completed'
                            ? 'Final'
                            : 'Live'}
                      </span>
                      <span className="text-xs font-semibold text-white/75">
                        {match.oversPerInnings} ov format
                      </span>
                    </div>

                    <h2 className="mt-3 text-lg font-extrabold text-lemon">{match.title}</h2>

                    {sc ? (
                      <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-white/15 pt-3">
                        <div>
                          <p className="text-xs font-semibold text-white/75">
                            {inn?.team || 'Batting'} · Inn {innNum}
                          </p>
                          <p className="text-3xl font-black tabular-nums text-white">
                            {sc.runs}/{sc.wickets}
                          </p>
                        </div>
                        <div className="text-right text-xs">
                          <p className="font-bold text-lemon">{sc.overs} overs</p>
                          <p className="font-semibold text-lavender">RR {sc.runRate}</p>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-white/75">Tap to open live match centre</p>
                    )}

                    <div className="mt-4 inline-flex items-center rounded-lg bg-lavender px-3 py-1.5 text-xs font-extrabold text-charcoal">
                      Open Match Centre →
                    </div>
                  </Link>
                </motion.li>
              );
            })}
          </ul>
        )}
      </section>
    </PageTransition>
  );
}
