const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 15_000;

/**
 * Stateful WebSocket client for a single live cricket match stream.
 * Encapsulates sequence deduplication, sessionStorage persistence, server-head self-healing,
 * and exponential backoff reconnects with jitter.
 */
export class MatchSocketClient {
  #matchId;
  #persistSeq;
  #storageKey;
  #wsUrl;
  #baseDelayMs;
  #maxDelayMs;
  #lastSeq;
  #seenSeqs = new Set();
  #ws = null;
  #retryTimer = null;
  #attempt = 0;
  #stopped = false;
  #callbacks;

  constructor(matchId, options = {}) {
    this.#matchId = matchId;
    this.#persistSeq = options.persistSeq ?? true;
    this.#storageKey = `krikbuzz:lastSeq:${matchId}`;
    this.#wsUrl = options.wsUrl ?? '';
    this.#baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    this.#maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
    this.#callbacks = {
      onStatus: options.onStatus,
      onBall: options.onBall,
      onBallReceived: options.onBallReceived,
      onScorecard: options.onScorecard,
      onLastSeq: options.onLastSeq,
      onError: options.onError,
      onReconnectAttempt: options.onReconnectAttempt,
      onReset: options.onReset,
      onMessage: options.onMessage,
    };
    this.#lastSeq = this.#resolveInitialSeq(options.initialSince);
  }

  static computeBackoffDelay(
    attempt,
    {
      baseDelayMs = DEFAULT_BASE_DELAY_MS,
      maxDelayMs = DEFAULT_MAX_DELAY_MS,
      random = Math.random,
    } = {}
  ) {
    const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
    const jitterFactor = 0.5 + random() * 0.5;
    return Math.round(exp * jitterFactor);
  }

  static buildUrl(matchId, since = 0, explicitBaseUrl = '') {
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

  get lastSeq() {
    return this.#lastSeq;
  }

  #resolveInitialSeq(initialSince) {
    if (typeof initialSince === 'number' && initialSince >= 0) {
      return Math.floor(initialSince);
    }
    if (this.#persistSeq && typeof window !== 'undefined' && this.#matchId) {
      try {
        const raw = window.sessionStorage?.getItem(this.#storageKey);
        const parsed = Number.parseInt(raw || '0', 10);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      } catch {
        return 0;
      }
    }
    return 0;
  }

  #writeStoredSeq(seq) {
    if (!this.#persistSeq || typeof window === 'undefined' || !this.#matchId) return;
    try {
      window.sessionStorage?.setItem(this.#storageKey, String(seq));
    } catch {
      // Ignore storage quota/privacy mode errors
    }
  }

  #clearRetry() {
    if (this.#retryTimer) {
      window.clearTimeout(this.#retryTimer);
      this.#retryTimer = null;
    }
  }

  #scheduleReconnect() {
    if (this.#stopped) return;
    const delay = MatchSocketClient.computeBackoffDelay(this.#attempt, {
      baseDelayMs: this.#baseDelayMs,
      maxDelayMs: this.#maxDelayMs,
    });
    this.#attempt += 1;
    this.#callbacks.onReconnectAttempt?.(this.#attempt);
    this.#callbacks.onStatus?.('reconnecting');
    this.#retryTimer = window.setTimeout(() => this.#connect(), delay);
  }

  #handleMessage(socket, event) {
    if (this.#stopped || this.#ws !== socket) return;

    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }

    this.#callbacks.onMessage?.(message);

    if (message?.type === 'ball') {
      const seq = Number(message.seq ?? message.ball?.seq);
      if (!Number.isInteger(seq)) return;

      if (seq <= this.#lastSeq || this.#seenSeqs.has(seq)) {
        return;
      }

      this.#seenSeqs.add(seq);
      this.#lastSeq = seq;
      this.#writeStoredSeq(seq);
      this.#callbacks.onLastSeq?.(seq);

      const ballItem = message.ball ? { ...message.ball, seq } : { seq };
      this.#callbacks.onBallReceived?.(ballItem);

      if (message.scorecard) {
        this.#callbacks.onScorecard?.(message.scorecard);
      }

      this.#callbacks.onBall?.(ballItem, message);
      return;
    }

    if (message?.type === 'ready') {
      const serverLastSeq = Number(message.serverLastSeq ?? message.lastSeq);
      // Self-heal if client holds a stale seq higher than the server (e.g. after dev DB reset)
      if (Number.isFinite(serverLastSeq) && this.#lastSeq > serverLastSeq) {
        this.#lastSeq = 0;
        this.#seenSeqs.clear();
        this.#attempt = 0;
        this.#writeStoredSeq(0);
        this.#callbacks.onReconnectAttempt?.(0);
        this.#callbacks.onReset?.(0);
        socket.close(1000, 'Resync from server head');
        return;
      }
      if (message.scorecard) {
        this.#callbacks.onScorecard?.(message.scorecard);
      }
      this.#callbacks.onStatus?.('live');
    }
  }

  #connect() {
    if (this.#stopped) return;
    this.#clearRetry();

    this.#callbacks.onStatus?.(this.#attempt > 0 ? 'reconnecting' : 'connecting');
    const url = MatchSocketClient.buildUrl(this.#matchId, this.#lastSeq, this.#wsUrl);

    let socket;
    try {
      socket = new WebSocket(url);
    } catch (err) {
      this.#callbacks.onError?.(err.message);
      this.#scheduleReconnect();
      return;
    }

    this.#ws = socket;

    socket.onopen = () => {
      if (this.#stopped || this.#ws !== socket) return;
      this.#attempt = 0;
      this.#callbacks.onReconnectAttempt?.(0);
      this.#callbacks.onError?.(null);
      this.#callbacks.onStatus?.('connected');
    };

    socket.onmessage = (event) => this.#handleMessage(socket, event);

    socket.onerror = () => {
      if (this.#stopped || this.#ws !== socket) return;
      this.#callbacks.onError?.('WebSocket connection error');
    };

    socket.onclose = () => {
      if (this.#stopped || this.#ws !== socket) return;
      this.#ws = null;
      this.#callbacks.onStatus?.('disconnected');
      this.#scheduleReconnect();
    };
  }

  start() {
    this.#stopped = false;
    this.#connect();
  }

  send(payload) {
    if (!this.#ws || this.#ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.#ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
    return true;
  }

  reset(newSince = 0) {
    const safeSince = Math.max(0, Math.floor(newSince));
    this.#lastSeq = safeSince;
    this.#seenSeqs.clear();
    this.#writeStoredSeq(safeSince);
    this.#callbacks.onReset?.(safeSince);
  }

  stop() {
    this.#stopped = true;
    this.#clearRetry();
    const socket = this.#ws;
    this.#ws = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close(1000, 'Component unmounted');
    }
  }
}
