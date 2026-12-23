const DEFAULT_API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, { status = 500, details = undefined } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }

  get isUnauthorized() {
    return this.status === 401;
  }
}

/**
 * Encapsulated HTTP client for all Krikbuzz Live backend endpoints.
 * Handles bearer auth headers, structured ApiError mapping, and 401 session expiry events.
 */
export class KrikbuzzApiClient {
  #baseUrl;
  #onAuthExpired;

  constructor({ baseUrl = DEFAULT_API_BASE, onAuthExpired } = {}) {
    this.#baseUrl = String(baseUrl || '').replace(/\/$/, '');
    this.#onAuthExpired =
      onAuthExpired ??
      ((message) => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('krikbuzz:auth-expired', { detail: message }));
        }
      });
  }

  async request(path, options = {}) {
    const { token, headers, body, ...rest } = options;
    const response = await fetch(`${this.#baseUrl}${path}`, {
      ...rest,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errorMessage = data.error || `Request failed with status ${response.status}`;
      if (response.status === 401 && token) {
        this.#onAuthExpired(errorMessage);
      }
      throw new ApiError(errorMessage, {
        status: response.status,
        details: data.details,
      });
    }
    return data;
  }

  getHealth(signal) {
    return this.request('/api/health', { signal });
  }

  getMatches(signal) {
    return this.request('/api/matches', { signal });
  }

  getBallsSince(matchId, since = 0, signal) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`, {
      signal,
    });
  }

  signup(payload) {
    return this.request('/api/auth/signup', { method: 'POST', body: payload });
  }

  login(payload) {
    return this.request('/api/auth/login', { method: 'POST', body: payload });
  }

  submitPrediction(matchId, payload, token) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: payload,
      token,
    });
  }

  getLeaderboard(matchId, signal) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`, { signal });
  }

  getChatHistory(matchId, limit = 50, signal) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`, {
      signal,
    });
  }

  sendChatMessage(matchId, text, token) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: { text },
      token,
    });
  }

  getAlertStatus(matchId, token, signal) {
    return this.request(`/api/alerts/status?matchId=${encodeURIComponent(matchId)}`, {
      token,
      signal,
    });
  }

  toggleEmailAlerts(matchId, token, enabled) {
    return this.request('/api/alerts/toggle', {
      method: 'POST',
      body: { matchId, ...(enabled !== undefined ? { enabled } : {}) },
      token,
    });
  }

  askMatch(matchId, question) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: { question },
    });
  }

  transcribeAudio(matchId, payload) {
    return this.request(`/api/matches/${encodeURIComponent(matchId)}/transcribe`, {
      method: 'POST',
      body: payload,
    });
  }

  getPushPublicKey() {
    return this.request('/api/push/public-key');
  }

  subscribePush(matchId, subscription) {
    return this.request('/api/push/subscribe', {
      method: 'POST',
      body: { matchId, subscription },
    });
  }

  unsubscribePush(endpoint) {
    return this.request('/api/push/subscribe', {
      method: 'DELETE',
      body: { endpoint },
    });
  }
}

export const apiClient = new KrikbuzzApiClient();

// Backward-compatible named exports delegating to the singleton client
export const getHealth = (signal) => apiClient.getHealth(signal);
export const getMatches = (signal) => apiClient.getMatches(signal);
export const getBallsSince = (matchId, since = 0, signal) =>
  apiClient.getBallsSince(matchId, since, signal);
export const signupUser = (payload) => apiClient.signup(payload);
export const loginUser = (payload) => apiClient.login(payload);
export const submitPrediction = (matchId, payload, token) =>
  apiClient.submitPrediction(matchId, payload, token);
export const getLeaderboard = (matchId, signal) => apiClient.getLeaderboard(matchId, signal);
export const getChatHistory = (matchId, limit = 50, signal) =>
  apiClient.getChatHistory(matchId, limit, signal);
export const sendChatMessage = (matchId, text, token) =>
  apiClient.sendChatMessage(matchId, text, token);
export const getAlertStatus = (matchId, token, signal) =>
  apiClient.getAlertStatus(matchId, token, signal);
export const toggleEmailAlerts = (matchId, token, enabled) =>
  apiClient.toggleEmailAlerts(matchId, token, enabled);
export const askMatch = (matchId, question) => apiClient.askMatch(matchId, question);
export const transcribeAudio = (matchId, payload) => apiClient.transcribeAudio(matchId, payload);
export const getPushPublicKey = () => apiClient.getPushPublicKey();
export const subscribePush = (matchId, subscription) =>
  apiClient.subscribePush(matchId, subscription);
export const unsubscribePush = (endpoint) => apiClient.unsubscribePush(endpoint);
