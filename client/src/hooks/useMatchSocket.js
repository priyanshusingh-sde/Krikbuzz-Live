import { useCallback, useEffect, useRef, useState } from 'react';
import { MatchSocketClient } from '../lib/MatchSocketClient.js';

export const computeBackoffDelay = MatchSocketClient.computeBackoffDelay;
export const buildMatchWsUrl = MatchSocketClient.buildUrl;

export function useMatchSocket(matchId, options = {}) {
  const {
    initialSince,
    persistSeq = true,
    enabled = true,
    wsUrl = '',
    baseDelayMs,
    maxDelayMs,
    onBall,
    onMessage,
  } = options;

  const getInitialSeq = () => {
    if (typeof initialSince === 'number' && initialSince >= 0) {
      return Math.floor(initialSince);
    }
    if (persistSeq && typeof window !== 'undefined' && matchId) {
      try {
        const raw = window.sessionStorage?.getItem(`krikbuzz:lastSeq:${matchId}`);
        const parsed = Number.parseInt(raw || '0', 10);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      } catch {
        return 0;
      }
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

  const clientRef = useRef(null);
  const onBallRef = useRef(onBall);
  const onMessageRef = useRef(onMessage);

  useEffect(() => {
    onBallRef.current = onBall;
    onMessageRef.current = onMessage;
  }, [onBall, onMessage]);

  const send = useCallback((payload) => clientRef.current?.send(payload) ?? false, []);

  const reset = useCallback((newSince = 0) => {
    clientRef.current?.reset(newSince);
  }, []);

  useEffect(() => {
    if (!enabled || !matchId) {
      setStatus('idle');
      return undefined;
    }

    const client = new MatchSocketClient(matchId, {
      initialSince,
      persistSeq,
      wsUrl,
      baseDelayMs,
      maxDelayMs,
      onStatus: setStatus,
      onLastSeq: setLastSeq,
      onScorecard: setScorecard,
      onError: setError,
      onReconnectAttempt: setReconnectAttempt,
      onBallReceived: (ballItem) => {
        setLatestBall(ballItem);
        setBalls((prev) => {
          const next = [...prev, ballItem];
          next.sort((a, b) => a.seq - b.seq);
          return next;
        });
      },
      onReset: (safeSince) => {
        setLastSeq(safeSince);
        setBalls([]);
        setLatestBall(null);
        if (safeSince === 0) {
          setScorecard(null);
        }
      },
      onBall: (ballItem, rawMessage) => onBallRef.current?.(ballItem, rawMessage),
      onMessage: (message) => onMessageRef.current?.(message),
    });

    clientRef.current = client;
    client.start();

    return () => {
      client.stop();
      clientRef.current = null;
    };
  }, [baseDelayMs, enabled, initialSince, matchId, maxDelayMs, persistSeq, wsUrl]);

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
