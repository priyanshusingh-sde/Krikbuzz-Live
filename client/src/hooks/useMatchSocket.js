import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 15_000;

export function computeBackoffDelay(
  attempt,
  { baseDelayMs = DEFAULT_BASE_DELAY_MS, maxDelayMs = DEFAULT_MAX_DELAY_MS, random = Math.random } = {}
) {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
  const jitterFactor = 0.5 + random() * 0.5;
  return Math.round(exp * jitterFactor);
}

export function buildMatchWsUrl(matchId, since = 0, explicitBaseUrl = '') {
  const envBase = (explicitBaseUrl || import.meta.env.VITE_WS_URL || '').trim();
  const safeSince = Number.isFinite(since) && since >= 0 ? Math.floor(since) : 0;
  const params = new URLSearchParams({
    matchId,
    since: String(safeSince),
  });

  if (envBase) {
    const normalized = envBase.replace(/\/$/, '').replace(/^http/i, 'ws');
    const path = normalized.endsWith('/ws') ? normalized : `${normalized}/ws`;
    return `${path}?${params.toString()}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?${params.toString()}`;
}

function readStoredSeq(storageKey) {
  try {
    const raw = window.sessionStorage?.getItem(storageKey);
    const parsed = Number.parseInt(raw || '0', 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeStoredSeq(storageKey, seq) {
  try {
    window.sessionStorage?.setItem(storageKey, String(seq));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function useMatchSocket(matchId, options = {}) {
  const {
    initialSince,
    persistSeq = true,
    enabled = true,
    wsUrl = '',
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    onBall,
    onMessage,
  } = options;

  const storageKey = `krikbuzz:lastSeq:${matchId}`;
  const getInitialSeq = () => {
    if (typeof initialSince === 'number' && initialSince >= 0) {
      return Math.floor(initialSince);
    }
    if (persistSeq && typeof window !== 'undefined' && matchId) {
      return readStoredSeq(storageKey);
    }
    return 0;
  };

  const [status, setStatus] = useState('idle');
  const [balls, setBalls] = useState([]);
  const [latestBall, setLatestBall] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [lastSeq, setLastSeq] = useState(getInitialSeq);
  const [error, setError] = useState(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const lastSeqRef = useRef(getInitialSeq());
  const seenSeqsRef = useRef(new Set());
  const wsRef = useRef(null);
  const retryTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const unmountedRef = useRef(false);

  const onBallRef = useRef(onBall);
  const onMessageRef = useRef(onMessage);

  useEffect(() => {
    onBallRef.current = onBall;
    onMessageRef.current = onMessage;
  }, [onBall, onMessage]);

  const send = useCallback((payload) => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    socket.send(raw);
    return true;
  }, []);

  const reset = useCallback(
    (newSince = 0) => {
      const safeSince = Math.max(0, Math.floor(newSince));
      lastSeqRef.current = safeSince;
      seenSeqsRef.current = new Set();
      setLastSeq(safeSince);
      setBalls([]);
      setLatestBall(null);
      setScorecard(null);
      if (persistSeq && typeof window !== 'undefined' && matchId) {
        writeStoredSeq(storageKey, safeSince);
      }
    },
    [matchId, persistSeq, storageKey]
  );

  useEffect(() => {
    if (!enabled || !matchId) {
      setStatus('idle');
      return undefined;
    }

    unmountedRef.current = false;

    const clearRetry = () => {
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };

    const connect = () => {
      if (unmountedRef.current) return;
      clearRetry();

      setStatus(attemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const url = buildMatchWsUrl(matchId, lastSeqRef.current, wsUrl);

      let socket;
      try {
        socket = new WebSocket(url);
      } catch (err) {
        setError(err.message);
        scheduleReconnect();
        return;
      }

      wsRef.current = socket;

      socket.onopen = () => {
        if (unmountedRef.current || wsRef.current !== socket) return;
        attemptRef.current = 0;
        setReconnectAttempt(0);
        setError(null);
        setStatus('connected');
      };

      socket.onmessage = (event) => {
        if (unmountedRef.current || wsRef.current !== socket) return;

        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }

        onMessageRef.current?.(message);

        if (message?.type === 'ball') {
          const seq = Number(message.seq ?? message.ball?.seq);
          if (!Number.isInteger(seq)) return;

          // Ignore duplicate or already-processed balls
          if (seq <= lastSeqRef.current || seenSeqsRef.current.has(seq)) {
            return;
          }

          seenSeqsRef.current.add(seq);
          lastSeqRef.current = seq;
          setLastSeq(seq);

          if (persistSeq) {
            writeStoredSeq(storageKey, seq);
          }

          const ballItem = message.ball ? { ...message.ball, seq } : { seq };
          setLatestBall(ballItem);
          setBalls((prev) => {
            const next = [...prev, ballItem];
            next.sort((a, b) => a.seq - b.seq);
            return next;
          });

          if (message.scorecard) {
            setScorecard(message.scorecard);
          }

          onBallRef.current?.(ballItem, message);
        } else if (message?.type === 'ready') {
          const serverLastSeq = Number(message.serverLastSeq ?? message.lastSeq);
          // Self-heal if client holds a stale seq higher than the server (e.g. after dev DB reset)
          if (Number.isFinite(serverLastSeq) && lastSeqRef.current > serverLastSeq) {
            lastSeqRef.current = 0;
            seenSeqsRef.current = new Set();
            attemptRef.current = 0;
            setReconnectAttempt(0);
            setLastSeq(0);
            setBalls([]);
            setLatestBall(null);
            if (persistSeq) {
              writeStoredSeq(storageKey, 0);
            }
            socket.close(1000, 'Resync from server head');
            return;
          }
          if (message.scorecard) {
            setScorecard(message.scorecard);
          }
          setStatus('live');
        }
      };

      socket.onerror = () => {
        if (unmountedRef.current || wsRef.current !== socket) return;
        setError('WebSocket connection error');
      };

      socket.onclose = () => {
        if (unmountedRef.current || wsRef.current !== socket) return;
        wsRef.current = null;
        setStatus('disconnected');
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (unmountedRef.current) return;
      const delay = computeBackoffDelay(attemptRef.current, { baseDelayMs, maxDelayMs });
      attemptRef.current += 1;
      setReconnectAttempt(attemptRef.current);
      setStatus('reconnecting');
      retryTimerRef.current = window.setTimeout(connect, delay);
    };

    connect();

    return () => {
      unmountedRef.current = true;
      clearRetry();
      const socket = wsRef.current;
      wsRef.current = null;
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        socket.close(1000, 'Component unmounted');
      }
    };
  }, [baseDelayMs, enabled, matchId, maxDelayMs, persistSeq, storageKey, wsUrl]);

  return {
    status,
    balls,
    latestBall,
    scorecard,
    lastSeq,
    error,
    reconnectAttempt,
    send,
    reset,
  };
}
