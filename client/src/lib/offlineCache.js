/**
 * Encapsulates offline scorecard persistence with safe privacy/quota error handling.
 */
export class OfflineScorecardStore {
  #prefix;

  constructor(prefix = 'krikbuzz:offline:scorecard:') {
    this.#prefix = prefix;
  }

  #getStorage() {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  }

  save(matchId, snapshot) {
    try {
      const storage = this.#getStorage();
      if (!storage) return false;
      storage.setItem(
        `${this.#prefix}${matchId}`,
        JSON.stringify({
          savedAt: new Date().toISOString(),
          ...snapshot,
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  load(matchId) {
    try {
      const storage = this.#getStorage();
      if (!storage) return null;
      const raw = storage.getItem(`${this.#prefix}${matchId}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  remove(matchId) {
    try {
      this.#getStorage()?.removeItem(`${this.#prefix}${matchId}`);
    } catch {
      // Ignore storage errors
    }
  }
}

export const offlineScorecardStore = new OfflineScorecardStore();

export const saveOfflineScorecard = (matchId, snapshot) =>
  offlineScorecardStore.save(matchId, snapshot);
export const loadOfflineScorecard = (matchId) => offlineScorecardStore.load(matchId);
