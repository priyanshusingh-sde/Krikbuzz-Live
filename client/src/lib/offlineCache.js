const CACHE_PREFIX = 'krikbuzz:offline:scorecard:';

export function saveOfflineScorecard(matchId, snapshot) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      `${CACHE_PREFIX}${matchId}`,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        ...snapshot,
      })
    );
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

export function loadOfflineScorecard(matchId) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
