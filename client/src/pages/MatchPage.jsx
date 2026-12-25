import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { AskMatchPanel } from '../components/AskMatchPanel.jsx';
import { ChatMessageItem } from '../components/ChatMessageItem.jsx';
import { MatchHeroCard } from '../components/MatchHeroCard.jsx';
import {
  BallBurstOverlay,
  PageTransition,
  SkeletonList,
} from '../components/ScoreEffects.jsx';
import { WicketPushButton } from '../components/WicketPushButton.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useMatchSocket } from '../hooks/useMatchSocket.js';
import {
  getChatHistory,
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

function ballBadgeClass(ball) {
  if (ball?.wicket) return 'bg-lavender text-charcoal';
  if (ball?.runsOffBat >= 4) return 'bg-yellow-card text-charcoal';
  return 'bg-charcoal text-lemon';
}

function formatFallbackCommentary(ball) {
  if (!ball) return '';
  const batter = ball.batter || 'Batter';
  const bowler = ball.bowler || 'Bowler';
  if (ball.wicket) {
    const fielder = ball.wicket.fielder ? ` c ${ball.wicket.fielder}` : '';
    return `WICKET! ${ball.wicket.batterOut || batter} is ${ball.wicket.kind || 'out'}${fielder} off ${bowler}.`;
  }
  if (ball.extraType === 'wide') return `Wide ball from ${bowler}! 1 extra added.`;
  if (ball.extraType === 'no-ball') {
    const batNote = ball.runsOffBat > 0 ? ` plus ${ball.runsOffBat} off the bat` : '';
    return `No-ball by ${bowler}! ${ball.extras || 1} extra${batNote}.`;
  }
  if (ball.runsOffBat === 6) return `SIX! ${batter} launches ${bowler} over the ropes!`;
  if (ball.runsOffBat === 4) return `FOUR! ${batter} cracks ${bowler} to the boundary!`;
  if (ball.runsOffBat === 0) return `Dot ball. Tight delivery from ${bowler} to ${batter}.`;
  if (ball.runsOffBat === 1) return `1 run. ${batter} rotates strike off ${bowler}.`;
  return `${ball.runsOffBat} runs! ${batter} plays ${bowler} cleanly.`;
}

function isNearTop(el, threshold = 64) {
  if (!el) return true;
  return el.scrollTop <= threshold;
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
      <div className="rounded-2xl bg-canvas p-4 text-sm text-charcoal/75">
        <p className="font-extrabold text-charcoal">{title}</p>
        <p className="mt-1">No deliveries recorded for this innings yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl bg-canvas p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-black text-charcoal">{title}</h3>
        <span className="rounded-full bg-yellow-card px-2.5 py-0.5 text-xs font-extrabold text-charcoal">
          {inningsData.runs}/{inningsData.wickets} ({inningsData.overs} ov · RR {inningsData.runRate})
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] text-left text-xs">
          <thead className="border-b border-charcoal/15 text-charcoal/70">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-bold">Batter</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">R</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">B</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">4s</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">6s</th>
              <th scope="col" className="pl-2 py-1.5 text-right font-bold">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/10">
            {batters.map((b) => (
              <tr key={b.name}>
                <td className="py-2 pr-2">
                  <span className="font-bold text-charcoal">{b.name}</span>
                  <span className="block text-[11px] text-charcoal/60">
                    {b.out ? b.dismissal : 'not out'}
                  </span>
                </td>
                <td className="px-2 py-2 text-right font-black text-charcoal">{b.runs}</td>
                <td className="px-2 py-2 text-right text-charcoal/75">{b.balls}</td>
                <td className="px-2 py-2 text-right text-charcoal/75">{b.fours}</td>
                <td className="px-2 py-2 text-right text-charcoal/75">{b.sixes}</td>
                <td className="pl-2 py-2 text-right text-charcoal/75">{b.strikeRate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] font-medium text-charcoal/70">
        Extras: <strong className="text-charcoal">{extras.total}</strong> (wd {extras.wides}, nb{' '}
        {extras.noBalls}, b {extras.byes}, lb {extras.legByes})
      </p>

      <div className="overflow-x-auto pt-1">
        <table className="w-full min-w-[300px] text-left text-xs">
          <thead className="border-b border-charcoal/15 text-charcoal/70">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-bold">Bowler</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">O</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">R</th>
              <th scope="col" className="px-2 py-1.5 text-right font-bold">W</th>
              <th scope="col" className="pl-2 py-1.5 text-right font-bold">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/10">
            {bowlers.map((bw) => (
              <tr key={bw.name}>
                <td className="py-2 pr-2 font-bold text-charcoal">{bw.name}</td>
                <td className="px-2 py-2 text-right text-charcoal/75">{bw.overs}</td>
                <td className="px-2 py-2 text-right text-charcoal/75">{bw.runsConceded}</td>
                <td className="px-2 py-2 text-right font-black text-charcoal">{bw.wickets}</td>
                <td className="pl-2 py-2 text-right text-charcoal/75">{bw.economy}</td>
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
  const [searchParams] = useSearchParams();
  const { user, token } = useAuth();

  const tabParam = searchParams.get('tab');
  const initialTab = TABS.some((t) => t.id === tabParam) ? tabParam : 'live';

  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (tabParam && TABS.some((t) => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);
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
  const [copiedLink, setCopiedLink] = useState(false);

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
    }, 1450);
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

      if (ball?.cycle !== undefined) {
        setInningsSummary((prev) =>
          prev && Number(prev.cycle) < Number(ball.cycle) ? null : prev
        );
      }

      if (feedPinnedRef.current) {
        window.requestAnimationFrame(() => {
          const el = feedScrollRef.current;
          if (feedPinnedRef.current && el) el.scrollTop = 0;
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
        getChatHistory(matchId, 50, signal).catch(() => ({ messages: [] })),
      ])
        .then(([matchesData, lbData, chatData]) => {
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

            // Sync latest innings summary for current cycle so late joiners see the exact same state
            const cycleSummaries = (found.inningsSummaries || []).filter(
              (s) => Number(s.cycle) === Number(found.currentCycle)
            );
            if (cycleSummaries.length > 0) {
              setInningsSummary(cycleSummaries[cycleSummaries.length - 1]);
            }

            saveOfflineScorecard(matchId, { match: found, scorecard: found.scorecard });
          } else {
            setMatchError(`Match "${matchId}" was not found.`);
          }
          setLeaderboard(lbData.leaderboard || []);
          if (Array.isArray(chatData?.messages) && chatData.messages.length > 0) {
            setChatMessages(chatData.messages);
          }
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
    const pinned = isNearTop(feedScrollRef.current);
    feedPinnedRef.current = pinned;
    if (pinned) setNewBallsCount(0);
  };

  const jumpToNewestBall = () => {
    const el = feedScrollRef.current;
    if (el) {
      el.scrollTo?.({ top: 0, behavior: 'smooth' });
      if (!el.scrollTo) el.scrollTop = 0;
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

  const handleShare = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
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
  const liveStatus = scorecard?.result
    ? 'completed'
    : scorecard?.target &&
        activeInningsNum === 1 &&
        (scorecard?.legalBalls || 0) >= (match?.oversPerInnings || 5) * 6
      ? 'innings_break'
      : match?.status || 'live';
  const heroStatusLabel =
    liveStatus === 'innings_break'
      ? 'INNINGS BREAK'
      : liveStatus === 'completed'
        ? 'FINAL RESULT'
        : activeInnings
          ? `INNINGS ${activeInningsNum} · ${activeInnings.team}`
          : 'LIVE MATCH';
  const connectionLabel = offlineAt
    ? 'Offline'
    : socket.status === 'live'
      ? 'Live'
      : socket.status === 'reconnecting'
        ? `Reconnecting (${socket.reconnectAttempt})`
        : socket.status === 'disconnected'
          ? 'Reconnecting'
          : 'Connecting';

  const latestBall = socket.balls[socket.balls.length - 1];
  const latestCycle = latestBall?.cycle ?? match?.currentCycle ?? null;
  const currentCycleBalls = useMemo(() => {
    if (latestCycle === null || latestCycle === undefined) return socket.balls;
    const withCycle = socket.balls.filter((b) => b.cycle !== undefined);
    if (withCycle.length === 0) return socket.balls;
    return withCycle.filter((b) => Number(b.cycle) === Number(latestCycle));
  }, [latestCycle, socket.balls]);

  const newestFirstBalls = useMemo(
    () => [...currentCycleBalls].reverse(),
    [currentCycleBalls]
  );
  const recentBallsStrip = useMemo(
    () => currentCycleBalls.slice(-6),
    [currentCycleBalls]
  );

  const latestCommentary = latestBall
    ? commentaryBySeq[latestBall.seq] ||
      latestBall.commentary ||
      formatFallbackCommentary(latestBall)
    : 'Balls will stream here live';
  const topLeader = leaderboard[0];

  return (
    <PageTransition>
      <div className="space-y-5">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {/* Minimal Detail Header matching Screen 3 (< Back, Share, Alerts) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/"
            aria-label="Back to matches"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-charcoal soft-pill-shadow transition-transform hover:-translate-x-0.5"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <WicketPushButton matchId={matchId} />
            <button
              type="button"
              onClick={handleShare}
              aria-label="Copy match link"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface text-charcoal soft-pill-shadow transition-colors hover:bg-lemon"
            >
              {copiedLink ? (
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6">
                  <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="18" cy="5" r="3" />
                  <circle cx="6" cy="12" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Responsive 2-column Desktop / Stacked Mobile Layout */}
        <div className="grid gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
          {/* LEFT COLUMN: Wallet Hero Card + Title + 3-Stat Pill + Quick Actions + Info List */}
          <div className="min-w-0 space-y-4 lg:sticky lg:top-[80px] lg:col-span-5">
            {loadingMatch && !scorecard ? (
              <div className="h-48 animate-pulse rounded-[26px] bg-yellow-card/70 p-6 wallet-hero-shadow" aria-busy="true" />
            ) : matchError && !scorecard ? (
              <div role="alert" className="rounded-[26px] bg-charcoal p-6 text-white wallet-card-shadow">
                <p className="text-sm font-bold text-lemon">{matchError}</p>
                <button
                  type="button"
                  onClick={() => fetchInitialData()}
                  className="mt-3 rounded-full bg-lavender px-4 py-1.5 text-xs font-bold text-charcoal"
                >
                  Retry
                </button>
              </div>
            ) : (
              <MatchHeroCard
                compact
                title={match?.title || `Match ${matchId}`}
                teamLabel={activeInnings?.teamShort || activeInnings?.team || 'LIVE'}
                battingTeam={activeInnings?.team}
                scoreValue={scorecard ? `${scorecard.runs}/${scorecard.wickets}` : '0/0'}
                overs={scorecard?.overs ?? '0.0'}
                runRate={scorecard?.runRate ?? 0}
                target={scorecard?.target}
                statusLabel={heroStatusLabel}
              />
            )}

            {burstEvent && <BallBurstOverlay event={burstEvent} />}

            {socket.status === 'reconnecting' && !offlineAt && (
              <p
                role="status"
                className="rounded-2xl bg-lavender px-4 py-2 text-xs font-bold text-charcoal soft-pill-shadow"
              >
                Connection interrupted — catching up from ball #{socket.lastSeq}...
              </p>
            )}

            {/* Bold Title Row (matching "Rhea Santos ✓  • Saved") */}
            <div className="flex items-start justify-between gap-2 px-1">
              <div>
                <h1 id="scoreboard-heading" className="flex items-center gap-1.5 text-2xl font-black tracking-tight text-charcoal dark:text-white">
                  <span>{activeInnings?.team || match?.title || `Match ${matchId}`}</span>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-lavender text-[10px] font-black text-charcoal"
                  >
                    ✓
                  </span>
                </h1>
                <p className="text-sm font-medium text-charcoal/65 dark:text-white/70">
                  {match?.title || 'Live cricket match'}
                  {scorecard?.target ? ` · Target ${scorecard.target}` : ''}
                </p>
              </div>
              <span className="mt-1 inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-forest dark:text-lemon">
                <span className="h-2 w-2 rounded-full bg-forest dark:bg-lemon" aria-hidden="true" />
                {connectionLabel}
              </span>
            </div>

            {scorecard?.result && (
              <p className="rounded-2xl bg-charcoal px-4 py-2 text-xs font-extrabold text-lemon">
                {scorecard.result}
              </p>
            )}

            {/* 3-Stat Pill Card (matching "3× | 12 Oct | Lisbon") */}
            <div className="grid grid-cols-3 divide-x divide-charcoal/10 rounded-[22px] bg-surface py-3.5 text-center wallet-card-shadow">
              <div className="px-2">
                <p className="text-base font-black tabular-nums text-charcoal">
                  {scorecard ? `${scorecard.runs}/${scorecard.wickets}` : '—'}
                </p>
                <p className="text-[11px] font-semibold text-charcoal/55">Score</p>
              </div>
              <div className="px-2">
                <p className="text-base font-black tabular-nums text-charcoal">
                  {scorecard?.overs ?? '—'}
                </p>
                <p className="text-[11px] font-semibold text-charcoal/55">Overs</p>
              </div>
              <div className="px-2">
                <p className="text-base font-black tabular-nums text-charcoal">
                  {scorecard ? `RR ${scorecard.runRate}` : '—'}
                </p>
                <p className="text-[11px] font-semibold text-charcoal/55">Run rate</p>
              </div>
            </div>

            {/* Primary Action Pill Row (matching "[Call Rhea] [💬] [✉]") */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveTab('predict')}
                className="flex-1 rounded-full bg-charcoal py-3 text-sm font-extrabold text-white soft-pill-shadow transition-opacity hover:opacity-90"
              >
                Predict Next Over
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                aria-label="Open fan chat"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface text-charcoal soft-pill-shadow transition-colors hover:bg-lemon"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ask')}
                aria-label="Open Ask the match"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface text-charcoal soft-pill-shadow transition-colors hover:bg-lavender"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4M12 17h.01" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* Grouped Rounded Info List Card (matching Mobile / Email / Website) */}
            <div className="divide-y divide-charcoal/8 overflow-hidden rounded-[22px] bg-surface wallet-card-shadow">
              <button
                type="button"
                onClick={() => setActiveTab('live')}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas/70"
              >
                <span
                  className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    latestBall ? ballBadgeClass(latestBall) : 'bg-lemon text-charcoal'
                  }`}
                >
                  {latestBall ? ballBadgeLabel(latestBall) : '⚡'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-charcoal/55">
                    <span>Live commentary</span>
                    {latestBall && (
                      <span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-extrabold text-charcoal">
                        {latestBall.over}.{latestBall.ball}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs font-bold leading-snug text-charcoal">
                    {latestCommentary}
                  </span>
                  {recentBallsStrip.length > 0 && (
                    <span
                      className="mt-2 flex flex-wrap items-center gap-1"
                      aria-label="Recent deliveries"
                    >
                      {recentBallsStrip.map((b) => (
                        <span
                          key={b.seq}
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-[10px] font-black ${ballBadgeClass(b)}`}
                        >
                          {ballBadgeLabel(b)}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <span aria-hidden="true" className="mt-2 text-charcoal/40">›</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('leaderboard')}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas/70"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-soft text-xs font-black text-charcoal">
                  #1
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-bold text-charcoal/55">Top predictor</span>
                  <span className="block truncate text-xs font-bold text-charcoal">
                    {topLeader ? `${topLeader.name} · ${topLeader.points} pts` : 'No scores yet'}
                  </span>
                </span>
                <span aria-hidden="true" className="text-charcoal/40">›</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('scorecard')}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas/70"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-mint-soft text-xs font-black text-forest">
                  SC
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-bold text-charcoal/55">Format</span>
                  <span className="block truncate text-xs font-bold text-charcoal">
                    {match?.oversPerInnings || 5} overs/innings · Full scorecard
                  </span>
                </span>
                <span aria-hidden="true" className="text-charcoal/40">›</span>
              </button>
            </div>

            {inningsSummary && (
              <section
                aria-label="Innings summary"
                className="rounded-[22px] bg-surface p-4 wallet-card-shadow"
              >
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/60">
                  Innings {inningsSummary.innings} Summary
                </p>
                <p className="mt-1 text-sm font-black text-charcoal">{inningsSummary.summary}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-charcoal/80">
                  {(inningsSummary.highlights || []).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </section>
            )}

            {offlineAt && (
              <p className="px-2 text-xs font-semibold text-charcoal/65">
                Showing cached offline scorecard.
              </p>
            )}
          </div>

          {/* RIGHT COLUMN: Accessible 6-Tab Pill Bar + White Rounded Detail Card */}
          <div className="min-w-0 space-y-4 lg:col-span-7">
            <div
              role="tablist"
              aria-label="Match sections"
              className="grid grid-cols-3 gap-1 rounded-[22px] bg-surface p-1.5 soft-pill-shadow sm:grid-cols-6 sm:rounded-full"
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
                    className={`relative rounded-full px-2 py-2 text-xs font-extrabold transition-colors sm:text-sm ${
                      selected ? 'text-white' : 'text-charcoal/75 hover:text-charcoal'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="match-tab-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-charcoal"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <section
              id={`panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
              className="rounded-[26px] bg-surface p-4 wallet-card-shadow sm:p-6"
            >
              <AnimatePresence mode="wait" initial={false}>
                {activeTab === 'live' && (
                  <motion.div
                    key="live"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-black text-charcoal">Live Commentary</h2>
                          {activeInnings?.team && (
                            <span className="rounded-full bg-yellow-card px-2.5 py-0.5 text-[11px] font-extrabold text-charcoal">
                              {activeInnings.team} batting
                            </span>
                          )}
                        </div>
                        {recentBallsStrip.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1" aria-label="Last 6 balls">
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-wide text-charcoal/55">
                              Recent:
                            </span>
                            {recentBallsStrip.map((b) => (
                              <span
                                key={b.seq}
                                className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-[10px] font-black ${ballBadgeClass(b)}`}
                              >
                                {ballBadgeLabel(b)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className="rounded-full bg-canvas px-3 py-1 text-xs font-bold text-charcoal/70">
                        {currentCycleBalls.length} balls synced
                      </span>
                    </div>

                    {newBallsCount > 0 && (
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={jumpToNewestBall}
                          className="rounded-full bg-charcoal px-4 py-2 text-xs font-extrabold text-lemon soft-pill-shadow transition-opacity hover:opacity-90"
                        >
                          New balls ({newBallsCount}) ↑
                        </button>
                      </div>
                    )}

                    {newestFirstBalls.length === 0 ? (
                      loadingMatch ? (
                        <SkeletonList count={4} />
                      ) : (
                        <p className="rounded-2xl bg-canvas p-4 text-sm text-charcoal/75">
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
                        className="max-h-[460px] space-y-2.5 overflow-y-auto overscroll-contain pr-1"
                      >
                        {newestFirstBalls.map((ball) => {
                          const commentary =
                            commentaryBySeq[ball.seq] ||
                            ball.commentary ||
                            formatFallbackCommentary(ball);
                          return (
                            <motion.article
                              key={ball.seq}
                              initial={{ opacity: 0, y: -12 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.22, ease: 'easeOut' }}
                              className="flex items-start gap-3 rounded-2xl bg-canvas p-3.5"
                            >
                              <span
                                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black ${ballBadgeClass(ball)}`}
                              >
                                {ballBadgeLabel(ball)}
                              </span>
                              <div className="min-w-0 flex-1 text-sm">
                                <p className="font-extrabold text-charcoal">
                                  {ball.over}.{ball.ball} · {ball.bowler} to {ball.batter}
                                </p>
                                <p className="mt-0.5 text-charcoal/85 leading-snug">
                                  {commentary}
                                </p>
                              </div>
                            </motion.article>
                          );
                        })}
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
                    <h2 className="text-base font-black text-charcoal">Full Scorecard</h2>
                    {!scorecard ? (
                      loadingMatch ? (
                        <SkeletonList count={3} />
                      ) : (
                        <p className="rounded-2xl bg-canvas p-4 text-sm text-charcoal/75">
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
                    <h2 className="text-base font-black text-charcoal">Predict the Next Over</h2>
                    <p className="text-xs font-medium text-charcoal/70">
                      Exact bucket = <strong className="text-charcoal">10 pts</strong> · Adjacent ={' '}
                      <strong className="text-charcoal">3 pts</strong>. Locks as soon as the over&apos;s first delivery (including a wide or no-ball) is bowled.
                    </p>

                    {!user ? (
                      <div className="space-y-3 rounded-2xl bg-canvas p-5 text-center">
                        <p className="text-sm font-semibold text-charcoal/85">
                          Sign in to lock in your predictions and climb the leaderboard.
                        </p>
                        <div className="flex justify-center gap-2">
                          <Link
                            to="/login"
                            state={{ from: location.pathname }}
                            className="rounded-full bg-charcoal px-5 py-2 text-sm font-bold text-white"
                          >
                            Log in
                          </Link>
                          <Link
                            to="/signup"
                            state={{ from: location.pathname }}
                            className="rounded-full bg-lavender px-5 py-2 text-sm font-bold text-charcoal"
                          >
                            Sign up
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handlePredict} className="space-y-4 rounded-2xl bg-canvas p-4">
                        <div className="grid grid-cols-2 gap-3">
                          <label className="text-xs font-extrabold text-charcoal">
                            Innings
                            <select
                              value={predInnings}
                              onChange={(e) => setPredInnings(Number(e.target.value))}
                              className="mt-1 w-full rounded-2xl bg-surface px-3 py-2.5 text-sm font-bold text-charcoal"
                            >
                              <option value={1}>Innings 1</option>
                              <option value={2}>Innings 2</option>
                            </select>
                          </label>
                          <label className="text-xs font-extrabold text-charcoal">
                            Over (1–{match?.oversPerInnings || 5})
                            <input
                              type="number"
                              min={1}
                              max={match?.oversPerInnings || 5}
                              value={predOver}
                              onChange={(e) => setPredOver(Number(e.target.value))}
                              className="mt-1 w-full rounded-2xl bg-surface px-3 py-2.5 text-sm font-bold text-charcoal"
                            />
                          </label>
                        </div>

                        <fieldset>
                          <legend className="text-xs font-extrabold text-charcoal">Runs bucket</legend>
                          <div className="mt-2 grid grid-cols-3 gap-2">
                            {BUCKETS.map((b) => {
                              const active = predBucket === b;
                              return (
                                <button
                                  key={b}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setPredBucket(b)}
                                  className={`rounded-2xl py-2.5 text-sm font-black transition-colors ${
                                    active
                                      ? 'bg-yellow-card text-charcoal shadow-sm'
                                      : 'bg-surface text-charcoal/80 hover:bg-lavender/35'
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
                          className="w-full rounded-full bg-charcoal py-3 text-sm font-extrabold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                        >
                          {predBusy ? 'Submitting...' : 'Lock Prediction'}
                        </button>

                        {predStatus && (
                          <p
                            role="status"
                            className={`rounded-2xl px-4 py-2 text-xs font-bold ${
                              predTone === 'ok'
                                ? 'bg-mint-soft text-forest'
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
                    <h2 className="text-base font-black text-charcoal">Prediction Leaderboard</h2>
                    {loadingLb ? (
                      <SkeletonList count={4} />
                    ) : leaderboard.length === 0 ? (
                      <p className="rounded-2xl bg-canvas p-4 text-sm text-charcoal/75">
                        No scored predictions yet. Be the first on the board!
                      </p>
                    ) : (
                      <ol className="space-y-2">
                        {leaderboard.map((row) => (
                          <motion.li
                            layout
                            key={row.userId}
                            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                            className="flex items-center justify-between rounded-2xl bg-canvas px-4 py-3 text-sm"
                          >
                            <div className="flex items-center gap-3">
                              <span
                                className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-black ${
                                  row.rank === 1
                                    ? 'bg-yellow-card text-charcoal'
                                    : 'bg-lavender text-charcoal'
                                }`}
                              >
                                {row.rank}
                              </span>
                              <div>
                                <p className="font-extrabold text-charcoal">{row.name}</p>
                                <p className="text-[11px] font-medium text-charcoal/60">
                                  {row.exactHits} exact · {row.scoredPredictions} scored
                                </p>
                              </div>
                            </div>
                            <span className="text-base font-black tabular-nums text-charcoal">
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-black text-charcoal">Fan Chat</h2>
                      <span className="whitespace-nowrap rounded-full bg-canvas px-3 py-1 text-[11px] font-bold text-charcoal/65">
                        5 msgs / 10s · Moderated
                      </span>
                    </div>

                    <div
                      ref={chatScrollRef}
                      onScroll={handleChatScroll}
                      data-lenis-prevent
                      role="log"
                      aria-label="Fan chat messages"
                      className="max-h-[360px] space-y-2 overflow-y-auto overscroll-contain pr-1"
                    >
                      {chatMessages.length === 0 ? (
                        <p className="rounded-2xl bg-canvas p-4 text-sm text-charcoal/75">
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
                          className="rounded-full bg-charcoal px-4 py-1.5 text-xs font-extrabold text-lemon soft-pill-shadow"
                        >
                          New messages ({newChatCount}) ↓
                        </button>
                      </div>
                    )}

                    {!user ? (
                      <p className="rounded-2xl bg-canvas p-3.5 text-center text-xs font-medium text-charcoal/80">
                        <Link
                          to="/login"
                          state={{ from: location.pathname }}
                          className="font-extrabold text-charcoal underline"
                        >
                          Log in
                        </Link>{' '}
                        to join the live fan chat.
                      </p>
                    ) : (
                      <form onSubmit={handleChatSend} className="space-y-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            type="text"
                            maxLength={280}
                            value={chatInput}
                            onChange={(e) => setChatInput(e.target.value)}
                            aria-label="Chat message"
                            placeholder="Cheer your team..."
                            className="min-w-0 flex-1 rounded-full bg-canvas px-3.5 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/45 sm:px-4"
                          />
                          <button
                            type="submit"
                            disabled={chatBusy || !chatInput.trim()}
                            className="shrink-0 whitespace-nowrap rounded-full bg-charcoal px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 sm:px-5"
                          >
                            {chatBusy ? '...' : 'Send'}
                          </button>
                        </div>
                        <div className="flex items-center justify-between px-2 text-[11px] font-medium text-charcoal/60">
                          <span>{chatInput.length}/280</span>
                          {chatStatus && (
                            <span role="alert" className="font-bold text-terracotta">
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
        </div>
      </div>
    </PageTransition>
  );
}
