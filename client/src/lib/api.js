const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function requestJson(path, options = {}) {
  const { token, headers, body, ...rest } = options;
  const response = await fetch(`${API_BASE}${path}`, {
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
    const err = new Error(data.error || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.details = data.details;
    throw err;
  }
  return data;
}

export function getHealth(signal) {
  return requestJson('/api/health', { signal });
}

export function getMatches(signal) {
  return requestJson('/api/matches', { signal });
}

export function getBallsSince(matchId, since = 0, signal) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`, { signal });
}

export function signupUser(payload) {
  return requestJson('/api/auth/signup', { method: 'POST', body: payload });
}

export function loginUser(payload) {
  return requestJson('/api/auth/login', { method: 'POST', body: payload });
}

export function submitPrediction(matchId, payload, token) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    body: payload,
    token,
  });
}

export function getLeaderboard(matchId, signal) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`, { signal });
}

export function getChatHistory(matchId, limit = 50, signal) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`, { signal });
}

export function sendChatMessage(matchId, text, token) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    body: { text },
    token,
  });
}

export function getAlertStatus(matchId, token, signal) {
  return requestJson(`/api/alerts/status?matchId=${encodeURIComponent(matchId)}`, {
    token,
    signal,
  });
}

export function toggleEmailAlerts(matchId, token, enabled) {
  return requestJson('/api/alerts/toggle', {
    method: 'POST',
    body: { matchId, ...(enabled !== undefined ? { enabled } : {}) },
    token,
  });
}

export function askMatch(matchId, question) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: { question },
  });
}

export function transcribeAudio(matchId, payload) {
  return requestJson(`/api/matches/${encodeURIComponent(matchId)}/transcribe`, {
    method: 'POST',
    body: payload,
  });
}

export function getPushPublicKey() {
  return requestJson('/api/push/public-key');
}

export function subscribePush(matchId, subscription) {
  return requestJson('/api/push/subscribe', {
    method: 'POST',
    body: { matchId, subscription },
  });
}

export function unsubscribePush(endpoint) {
  return requestJson('/api/push/subscribe', {
    method: 'DELETE',
    body: { endpoint },
  });
}
