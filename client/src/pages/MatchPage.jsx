import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { AskMatchPanel } from '../components/AskMatchPanel.jsx';
import { ChatMessageItem } from '../components/ChatMessageItem.jsx';
import {
  BallBurstOverlay,
  PageTransition,
  RollingScore,
  SkeletonList,
} from '../components/ScoreEffects.jsx';
import { WicketPushButton } from '../components/WicketPushButton.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useMatchSocket } from '../hooks/useMatchSocket.js';
import {
  getLeaderboard,
  getMatches,
  sendChatMessage,
  submitPrediction,
} from '../lib/api.js';
import { loadOfflineScorecard, saveOfflineScorecard } from '../lib/offlineCache.js';

const TABS = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'predict', label: 'Predict' },
  { id: 'leaderboard', label: 'Board' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

const BUCKETS = ['0-5', '6-10', '11+'];

function ballBadgeLabel(ball) {
  if (ball?.wicket) return 'W';
  if (ball?.extraType === 'wide') return 'WD';
  if (ball?.extraType === 'no-ball') return 'NB';
  return String(Number(ball?.runsOffBat ?? 0));
}

function isNearBottom(el, threshold = 64) {
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}

function ScorecardTable({ inningsData, title }) {
  const batters = inningsData?.batters || [];
  const bowlers = inningsData?.bowlers || [];
  const extras = inningsData?.extras || { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  if (batters.length === 0 && bowlers.length === 0) {
    return (
      <div className="rounded-xl bg-white/10 p-4 text-sm text-white/80">
        <p className="font-bold text-lemon">{title}</p>
        <p className="mt-1">No deliveries recorded for this innings yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl bg-white/10 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-extrabold text-lemon">{title}</h3>
        <span className="text-xs font-bold text-white">
          {inningsData.runs}/{inningsData.wickets} ({inningsData.overs} ov · RR {inningsData.runRate})
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[340px] text-left text-xs">
          <thead className="border-b border-white/20 text-lemon">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-bold">Batter</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">R</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">B</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">4s</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">6s</th>
              <th scope="col" className="pl-2 py-1.5 text-right font-bold">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {batters.map((b) => (
              <tr key={b.name}>
                <td className="py-1.5 pr-2">
                  <span className="font-bold text-white">{b.name}</span>
                  <span className="block text-[11px] text-white/70">
                    {b.out ? b.dismissal : 'not out'}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right font-extrabold text-lemon">{b.runs}</td>
                <td className="px-2 py-1.5 text-right text-white/90">{b.balls}</td>
                <td className="px-2 py-1.5 text-right text-white/90">{b.fours}</td>
                <td className="px-2 py-1.5 text-right text-white/90">{b.sixes}</td>
                <td className="pl-2 py-1.5 text-right text-white/90">{b.strikeRate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-white/80">
        Extras: <strong className="text-lemon">{extras.total}</strong> (wd {extras.wides}, nb{' '}
        {extras.noBalls}, b {extras.byes}, lb {extras.legByes})
      </p>

      <div className="overflow-x-auto pt-1">
        <table className="w-full min-w-[320px] text-left text-xs">
          <thead className="border-b border-white/20 text-lemon">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-bold">Bowler</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">O</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">R</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">W</th>
              <th scope="col" className="pl-2 py-1.5 text-right font-bold">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {bowlers.map((bw) => (
              <tr key={bw.name}>
                <td className="py-1.5 pr-2 font-bold text-white">{bw.name}</td>
                <td className="px-2 py-1.5 text-right text-white/90">{bw.overs}</td>
                <td className="px-2 py-1.5 text-right text-white/90">{bw.runsConceded}</td>
                <td className="px-2 py-1.5 text-right font-extrabold text-lemon">{bw.wickets}</td>
                <td className="pl-2 py-1.5 text-right text-white/90">{bw.economy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MatchPage() {
  const { id: matchId = 'demo' } = useParams();
  const location = useLocation();
  const { user, token } = useAuth();

  const [activeTab, setActiveTab] = useState('live');
  const [match, setMatch] = useState(null);
  const [initialScorecard, setInitialScorecard] = useState(null);
  const [loadingMatch, setLoadingMatch] = useState(true);
  const [matchError, setMatchError] = useState('');
  const [offlineAt, setOfflineAt] = useState(null);

  const [commentaryBySeq, setCommentaryBySeq] = useState({});
  const [inningsSummary, setInningsSummary] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loadingLb, setLoadingLb] = useState(true);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatStatus, setChatStatus] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  const [predInnings, setPredInnings] = useState(1);
  const [predOver, setPredOver] = useState(2);
  const [predBucket, setPredBucket] = useState('6-10');
  const [predStatus, setPredStatus] = useState('');
  const [predTone, setPredTone] = useState('info');
  const [predBusy, setPredBusy] = useState(false);

  const [burstEvent, setBurstEvent] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [newBallsCount, setNewBallsCount] = useState(0);
  const [newChatCount, setNewChatCount] = useState(0);

  const feedScrollRef = useRef(null);
  const feedPinnedRef = useRef(true);
  const chatScrollRef = useRef(null);
  const chatPinnedRef = useRef(true);
  const tabRefs = useRef([]);
  const burstTimerRef = useRef(null);

  const triggerBurst = useCallback((kind, detail) => {
    if (burstTimerRef.current) {
      window.clearTimeout(burstTimerRef.current);
    }
    setBurstEvent({ id: `${kind}-${Date.now()}`, kind, detail });
    burstTimerRef.current = window.setTimeout(() => {
      setBurstEvent(null);
    }, 1100);
  }, []);

  useEffect(
    () => () => {
      if (burstTimerRef.current) {
        window.clearTimeout(burstTimerRef.current);
      }
    },
    []
  );

  const handleBall = useCallback(
    (ball, rawMsg) => {
      const sc = rawMsg?.scorecard;
      if (ball.wicket) {
        const who = ball.wicket.batterOut || ball.batter;
        triggerBurst('wicket', `${who} (${ball.wicket.kind})`);
        setAnnouncement(`Wicket! ${who} is ${ball.wicket.kind}.`);
      } else if (ball.runsOffBat === 6) {
        triggerBurst('six', `${ball.batter} clears the ropes!`);
        setAnnouncement(`Six runs by ${ball.batter}!`);
      } else if (ball.runsOffBat === 4) {
        triggerBurst('four', `${ball.batter} finds the fence!`);
        setAnnouncement(`Four runs by ${ball.batter}!`);
      } else if (sc) {
        setAnnouncement(`Score ${sc.runs} for ${sc.wickets} in ${sc.overs} overs.`);
      }

      if (feedPinnedRef.current) {
        window.requestAnimationFrame(() => {
          const el = feedScrollRef.current;
          if (feedPinnedRef.current && el) el.scrollTop = el.scrollHeight;
        });
      } else {
        setNewBallsCount((n) => n + 1);
      }
    },
    [triggerBurst]
  );

  const handleWsMessage = useCallback((msg) => {
    if (!msg?.type) return;
    if (msg.type === 'commentary' && Number.isInteger(Number(msg.seq))) {
      setCommentaryBySeq((prev) => ({
        ...prev,
        [Number(msg.seq)]: msg.commentary,
      }));
    } else if (msg.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
      setLeaderboard(msg.leaderboard);
      setLoadingLb(false);
    } else if (msg.type === 'chat' && msg.message) {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === msg.message.id)) return prev;
        return [...prev.slice(-149), msg.message];
      });
      if (chatPinnedRef.current) {
        window.requestAnimationFrame(() => {
          const el = chatScrollRef.current;
          if (chatPinnedRef.current && el) el.scrollTop = el.scrollHeight;
        });
      } else {
        setNewChatCount((n) => n + 1);
      }
    } else if (msg.type === 'innings_summary') {
      setInningsSummary(msg);
    }
  }, []);

  const socket = useMatchSocket(matchId, {
    enabled: Boolean(matchId),
    onBall: handleBall,
    onMessage: handleWsMessage,
  });

  const scorecard = socket.scorecard || initialScorecard;

  const fetchInitialData = useCallback(
    (signal) => {
      setLoadingMatch(true);
      setLoadingLb(true);
      setMatchError('');

      Promise.all([
        getMatches(signal),
        getLeaderboard(matchId, signal).catch(() => ({ leaderboard: [] })),
      ])
        .then(([matchesData, lbData]) => {
          const found = matchesData.matches?.find((m) => m.matchId === matchId) || null;
          if (found) {
            setMatch(found);
            setInitialScorecard(found.scorecard || null);
            setOfflineAt(null);
            const nextOver = Math.min(
              found.oversPerInnings || 5,
              Math.floor((found.scorecard?.legalBalls || 0) / 6) + 2
            );
            setPredInnings(found.scorecard?.currentInnings || 1);
            setPredOver(nextOver);
            saveOfflineScorecard(matchId, { match: found, scorecard: found.scorecard });
          } else {
            setMatchError(`Match "${matchId}" was not found.`);
          }
          setLeaderboard(lbData.leaderboard || []);
        })
        .catch((err) => {
          if (err.name === 'AbortError') return;
          const cached = loadOfflineScorecard(matchId);
          if (cached?.scorecard) {
            setMatch(cached.match || null);
            setInitialScorecard(cached.scorecard);
            setOfflineAt(cached.savedAt || 'offline');
            setMatchError('');
          } else {
            setMatchError(err.message || 'Unable to load match data.');
          }
        })
        .finally(() => {
          setLoadingMatch(false);
          setLoadingLb(false);
        });
    },
    [matchId]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchInitialData(controller.signal);
    return () => controller.abort();
  }, [fetchInitialData]);

  useEffect(() => {
    if (socket.scorecard && match) {
      saveOfflineScorecard(matchId, { match, scorecard: socket.scorecard });
      setOfflineAt(null);
    }
  }, [match, matchId, socket.scorecard]);

  const handleFeedScroll = () => {
    const pinned = isNearBottom(feedScrollRef.current);
    feedPinnedRef.current = pinned;
    if (pinned) setNewBallsCount(0);
  };

  const jumpToNewestBall = () => {
    const el = feedScrollRef.current;
    if (el) {
      el.scrollTo?.({ top: el.scrollHeight, behavior: 'smooth' });
      if (!el.scrollTo) el.scrollTop = el.scrollHeight;
    }
    feedPinnedRef.current = true;
    setNewBallsCount(0);
  };

  const handleChatScroll = () => {
    const pinned = isNearBottom(chatScrollRef.current);
    chatPinnedRef.current = pinned;
    if (pinned) setNewChatCount(0);
  };

  const jumpToNewestChat = () => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTo?.({ top: el.scrollHeight, behavior: 'smooth' });
      if (!el.scrollTo) el.scrollTop = el.scrollHeight;
    }
    chatPinnedRef.current = true;
    setNewChatCount(0);
  };

  const handleTabKeyDown = (event, index) => {
    let nextIdx = index;
    if (event.key === 'ArrowRight') nextIdx = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIdx = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = TABS.length - 1;
    else return;

    event.preventDefault();
    setActiveTab(TABS[nextIdx].id);
    tabRefs.current[nextIdx]?.focus();
  };

  const handlePredict = async (e) => {
    e.preventDefault();
    if (!token) {
      setPredTone('error');
      setPredStatus('Please log in to submit a prediction.');
      return;
    }
    setPredBusy(true);
    setPredStatus('');
    try {
      await submitPrediction(
        matchId,
        { innings: Number(predInnings), over: Number(predOver), bucket: predBucket },
        token
      );
      setPredTone('ok');
      setPredStatus(`Locked in! Innings ${predInnings}, Over ${predOver}: ${predBucket} runs.`);
    } catch (err) {
      setPredTone('error');
      setPredStatus(err.message || 'Could not save prediction.');
    } finally {
      setPredBusy(false);
    }
  };

  const handleChatSend = async (e) => {
    e.preventDefault();
    if (!token) {
      setChatStatus('Please log in to send chat messages.');
      return;
    }
    const text = chatInput.trim();
    if (!text) return;
    setChatBusy(true);
    setChatStatus('');
    try {
      await sendChatMessage(matchId, text, token);
      setChatInput('');
    } catch (err) {
      setChatStatus(err.message || 'Message blocked or failed.');
    } finally {
      setChatBusy(false);
    }
  };

  const activeInningsNum = scorecard?.currentInnings || 1;
  const activeInnings = scorecard?.innings?.[activeInningsNum];
  const connectionLabel = offlineAt
    ? 'Offline'
    : socket.status === 'live'
      ? 'Live'
      : socket.status === 'reconnecting'
        ? `Reconnecting (${socket.reconnectAttempt})`
        : socket.status === 'disconnected'
          ? 'Reconnecting'
          : 'Connecting';

  return (
    <PageTransition>
      <div className="space-y-4">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {/* Sticky Scoreboard */}
        <section
          aria-labelledby="scoreboard-heading"
          className="sticky top-[57px] z-30 rounded-2xl bg-charcoal p-4 text-white shadow-xl sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Link
                to="/"
                className="rounded-lg bg-white/10 px-2 py-1 text-xs font-bold text-lemon hover:bg-white/20"
                aria-label="Back to matches"
              >
                ←
              </Link>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lavender px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-charcoal">
                <span className="h-1.5 w-1.5 rounded-full bg-charcoal" aria-hidden="true" />
                {connectionLabel}
              </span>
              <h1 id="scoreboard-heading" className="truncate text-xs font-bold text-lemon sm:text-sm">
                {match?.title || `Match ${matchId}`}
              </h1>
            </div>
            <WicketPushButton matchId={matchId} />
          </div>

          {socket.status === 'reconnecting' && !offlineAt && (
            <p
              role="status"
              className="mt-2 rounded-lg bg-lavender/20 px-3 py-1.5 text-xs font-semibold text-lemon"
            >
              Connection interrupted — catching up from ball #{socket.lastSeq}...
            </p>
          )}

          {loadingMatch && !scorecard && (
            <div className="mt-3 space-y-2" aria-busy="true">
              <div className="h-10 w-36 animate-pulse rounded-lg bg-white/15" />
              <div className="h-3 w-48 animate-pulse rounded-lg bg-white/10" />
            </div>
          )}

          {matchError && !scorecard && (
            <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-lavender/25 p-3 text-xs font-semibold text-white">
              <span>{matchError}</span>
              <button
                type="button"
                onClick={() => fetchInitialData()}
                className="rounded-lg bg-lavender px-3 py-1 font-bold text-charcoal"
              >
                Retry
              </button>
            </div>
          )}

          {scorecard && (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                    {activeInnings?.team || 'Batting'} · Innings {activeInningsNum}
                  </p>
                  <p className="mt-0.5 text-4xl font-black tracking-tight text-lemon sm:text-5xl">
                    <RollingScore value={`${scorecard.runs}/${scorecard.wickets}`} />
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-lg font-extrabold tabular-nums text-white">
                    {scorecard.overs} <span className="text-xs font-semibold text-white/75">ov</span>
                  </p>
                  <p className="text-xs font-bold text-lavender">
                    RR {scorecard.runRate}
                    {scorecard.target ? ` · Target ${scorecard.target}` : ''}
                  </p>
                </div>
              </div>

              {scorecard.result && (
                <p className="rounded-lg bg-white/10 px-3 py-1 text-xs font-bold text-lemon">
                  {scorecard.result}
                </p>
              )}

              {offlineAt && (
                <p className="text-[11px] font-semibold text-white/75">
                  Showing cached offline scorecard.
                </p>
              )}
            </div>
          )}

          {burstEvent && (
            <div className="mt-3">
              <BallBurstOverlay event={burstEvent} />
            </div>
          )}
        </section>

        {inningsSummary && (
          <section
            aria-label="Innings summary"
            className="rounded-2xl bg-charcoal p-4 text-white shadow-md sm:p-5"
          >
            <p className="text-xs font-extrabold uppercase tracking-wider text-lavender">
              Innings {inningsSummary.innings} Summary
            </p>
            <p className="mt-1 text-sm font-bold text-lemon">{inningsSummary.summary}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-white/90">
              {(inningsSummary.highlights || []).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </section>
        )}

        {/* 6 Tabs with animated lavender indicator */}
        <div
          role="tablist"
          aria-label="Match sections"
          className="grid grid-cols-3 gap-1.5 rounded-2xl bg-charcoal p-1.5 shadow-md sm:grid-cols-6"
        >
          {TABS.map((tab, index) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`relative rounded-xl px-2 py-2 text-xs font-extrabold transition-colors sm:text-sm ${
                  selected ? 'text-charcoal' : 'text-white hover:bg-white/10'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="match-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-lavender"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab Panel */}
        <section
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="rounded-2xl bg-charcoal p-4 text-white shadow-lg sm:p-6"
        >
          <AnimatePresence mode="wait" initial={false}>
            {activeTab === 'live' && (
              <motion.div
                key="live"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="relative space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-lemon">Ball-by-ball feed</h2>
                  <span className="text-xs font-semibold text-white/75">
                    {socket.balls.length} balls synced
                  </span>
                </div>

                {socket.balls.length === 0 ? (
                  loadingMatch ? (
                    <SkeletonList count={4} />
                  ) : (
                    <p className="rounded-xl bg-white/10 p-4 text-sm text-white/80">
                      Waiting for the next delivery. New balls will slide in live.
                    </p>
                  )
                ) : (
                  <div
                    ref={feedScrollRef}
                    onScroll={handleFeedScroll}
                    data-lenis-prevent
                    role="log"
                    aria-label="Live deliveries"
                    className="max-h-[420px] space-y-2.5 overflow-y-auto overscroll-contain pr-1"
                  >
                    {socket.balls.map((ball) => {
                      const commentary = commentaryBySeq[ball.seq] || ball.commentary;
                      return (
                        <motion.article
                          key={ball.seq}
                          initial={{ opacity: 0, y: -12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22, ease: 'easeOut' }}
                          className="flex items-start gap-3 rounded-xl bg-white/10 p-3"
                        >
                          <span
                            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-black ${
                              ball.wicket
                                ? 'bg-lavender text-charcoal'
                                : ball.runsOffBat >= 4
                                  ? 'bg-lemon text-charcoal'
                                  : 'border border-white/25 bg-charcoal text-lemon'
                            }`}
                          >
                            {ballBadgeLabel(ball)}
                          </span>
                          <div className="min-w-0 flex-1 text-sm">
                            <p className="font-bold text-lemon">
                              {ball.over}.{ball.ball} · {ball.bowler} to {ball.batter}
                            </p>
                            <p className="mt-0.5 text-white/90">
                              {commentary || 'Generating commentary...'}
                            </p>
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                )}

                {newBallsCount > 0 && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={jumpToNewestBall}
                      className="rounded-full bg-lavender px-4 py-1.5 text-xs font-extrabold text-charcoal shadow-md transition-opacity hover:opacity-90"
                    >
                      New balls ({newBallsCount}) ↓
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'scorecard' && (
              <motion.div
                key="scorecard"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                <h2 className="text-sm font-extrabold text-lemon">Full Scorecard</h2>
                {!scorecard ? (
                  loadingMatch ? (
                    <SkeletonList count={3} />
                  ) : (
                    <p className="rounded-xl bg-white/10 p-4 text-sm text-white/80">
                      Scorecard unavailable yet.
                    </p>
                  )
                ) : (
                  <>
                    <ScorecardTable
                      inningsData={scorecard.innings?.[1]}
                      title={`Innings 1 — ${scorecard.innings?.[1]?.team || 'Team A'}`}
                    />
                    <ScorecardTable
                      inningsData={scorecard.innings?.[2]}
                      title={`Innings 2 — ${scorecard.innings?.[2]?.team || 'Team B'}`}
                    />
                  </>
                )}
              </motion.div>
            )}

            {activeTab === 'predict' && (
              <motion.div
                key="predict"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                <h2 className="text-sm font-extrabold text-lemon">Predict the Next Over</h2>
                <p className="text-xs text-white/85">
                  Exact bucket = <strong className="text-lemon">10 pts</strong> · Adjacent bucket ={' '}
                  <strong className="text-lemon">3 pts</strong>. Locks as soon as the over&apos;s first delivery (including a wide or no-ball) is bowled.
                </p>

                {!user ? (
                  <div className="rounded-xl bg-white/10 p-5 text-center space-y-3">
                    <p className="text-sm text-white/90">
                      Sign in to lock in your predictions and climb the leaderboard.
                    </p>
                    <div className="flex justify-center gap-2">
                      <Link
                        to="/login"
                        state={{ from: location.pathname }}
                        className="rounded-xl bg-lavender px-5 py-2 text-sm font-extrabold text-charcoal"
                      >
                        Log in
                      </Link>
                      <Link
                        to="/signup"
                        state={{ from: location.pathname }}
                        className="rounded-xl bg-lemon px-5 py-2 text-sm font-extrabold text-charcoal"
                      >
                        Sign up
                      </Link>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handlePredict} className="space-y-4 rounded-xl bg-white/10 p-4">
                    <div className="grid grid-cols-2 gap-3">
                      <label className="text-xs font-bold text-lemon">
                        Innings
                        <select
                          value={predInnings}
                          onChange={(e) => setPredInnings(Number(e.target.value))}
                          className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm font-semibold text-charcoal"
                        >
                          <option value={1}>Innings 1</option>
                          <option value={2}>Innings 2</option>
                        </select>
                      </label>
                      <label className="text-xs font-bold text-lemon">
                        Over (1–{match?.oversPerInnings || 5})
                        <input
                          type="number"
                          min={1}
                          max={match?.oversPerInnings || 5}
                          value={predOver}
                          onChange={(e) => setPredOver(Number(e.target.value))}
                          className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm font-semibold text-charcoal"
                        />
                      </label>
                    </div>

                    <fieldset>
                      <legend className="text-xs font-bold text-lemon">Runs bucket</legend>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        {BUCKETS.map((b) => {
                          const active = predBucket === b;
                          return (
                            <button
                              key={b}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setPredBucket(b)}
                              className={`rounded-xl py-2.5 text-sm font-black transition-opacity ${
                                active
                                  ? 'bg-lemon text-charcoal'
                                  : 'border border-white/25 bg-charcoal text-white hover:bg-white/10'
                              }`}
                            >
                              {b}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>

                    <button
                      type="submit"
                      disabled={predBusy}
                      className="w-full rounded-xl bg-lavender py-2.5 text-sm font-extrabold text-charcoal transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                      {predBusy ? 'Submitting...' : 'Lock Prediction'}
                    </button>

                    {predStatus && (
                      <p
                        role="status"
                        className={`rounded-lg px-3 py-2 text-xs font-bold ${
                          predTone === 'ok'
                            ? 'bg-lemon text-charcoal'
                            : 'bg-lavender text-charcoal'
                        }`}
                      >
                        {predStatus}
                      </p>
                    )}
                  </form>
                )}
              </motion.div>
            )}

            {activeTab === 'leaderboard' && (
              <motion.div
                key="leaderboard"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <h2 className="text-sm font-extrabold text-lemon">Prediction Leaderboard</h2>
                {loadingLb ? (
                  <SkeletonList count={4} />
                ) : leaderboard.length === 0 ? (
                  <p className="rounded-xl bg-white/10 p-4 text-sm text-white/80">
                    No scored predictions yet. Be the first on the board!
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {leaderboard.map((row) => (
                      <motion.li
                        layout
                        key={row.userId}
                        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                        className="flex items-center justify-between rounded-xl bg-white/10 px-4 py-3 text-sm"
                      >
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-lavender text-xs font-black text-charcoal">
                            {row.rank}
                          </span>
                          <div>
                            <p className="font-bold text-white">{row.name}</p>
                            <p className="text-[11px] text-white/75">
                              {row.exactHits} exact · {row.scoredPredictions} scored
                            </p>
                          </div>
                        </div>
                        <span className="text-base font-black tabular-nums text-lemon">
                          {row.points} pts
                        </span>
                      </motion.li>
                    ))}
                  </ol>
                )}
              </motion.div>
            )}

            {activeTab === 'chat' && (
              <motion.div
                key="chat"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-lemon">Fan Chat</h2>
                  <span className="text-[11px] font-semibold text-white/75">
                    5 msgs / 10s · Moderated
                  </span>
                </div>

                <div
                  ref={chatScrollRef}
                  onScroll={handleChatScroll}
                  data-lenis-prevent
                  role="log"
                  aria-label="Fan chat messages"
                  className="max-h-[340px] space-y-2 overflow-y-auto overscroll-contain pr-1"
                >
                  {chatMessages.length === 0 ? (
                    <p className="rounded-xl bg-white/10 p-4 text-sm text-white/80">
                      No messages yet. Start the cheer!
                    </p>
                  ) : (
                    chatMessages.map((msg) => (
                      <ChatMessageItem
                        key={msg.id}
                        message={msg}
                        isOwn={user?.id === msg.userId}
                      />
                    ))
                  )}
                </div>

                {newChatCount > 0 && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={jumpToNewestChat}
                      className="rounded-full bg-lavender px-4 py-1 text-xs font-extrabold text-charcoal"
                    >
                      New messages ({newChatCount}) ↓
                    </button>
                  </div>
                )}

                {!user ? (
                  <p className="rounded-xl bg-white/10 p-3 text-center text-xs text-white/90">
                    <Link
                      to="/login"
                      state={{ from: location.pathname }}
                      className="font-bold text-lemon underline"
                    >
                      Log in
                    </Link>{' '}
                    to join the live fan chat.
                  </p>
                ) : (
                  <form onSubmit={handleChatSend} className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={280}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        aria-label="Chat message"
                        placeholder="Cheer your team..."
                        className="flex-1 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/50"
                      />
                      <button
                        type="submit"
                        disabled={chatBusy || !chatInput.trim()}
                        className="rounded-xl bg-lavender px-5 py-2.5 text-sm font-extrabold text-charcoal disabled:opacity-50"
                      >
                        {chatBusy ? '...' : 'Send'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-white/75">
                      <span>{chatInput.length}/280</span>
                      {chatStatus && (
                        <span role="alert" className="font-bold text-lemon">
                          {chatStatus}
                        </span>
                      )}
                    </div>
                  </form>
                )}
              </motion.div>
            )}

            {activeTab === 'ask' && (
              <motion.div
                key="ask"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
              >
                <AskMatchPanel matchId={matchId} />
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
    </PageTransition>
  );
}
