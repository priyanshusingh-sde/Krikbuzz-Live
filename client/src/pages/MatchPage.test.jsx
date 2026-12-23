import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext.jsx';
import { MatchPage } from './MatchPage.jsx';

class MockWebSocket {
  static instances = [];
  static OPEN = 1;
  static CLOSED = 3;

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
    MockWebSocket.instances.push(this);
  }

  emit(payload) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

const sampleMatch = {
  matchId: 'demo',
  title: 'Solar Strikers vs Monsoon Royals',
  oversPerInnings: 5,
  status: 'live',
  scorecard: {
    currentInnings: 1,
    runs: 10,
    wickets: 0,
    overs: '1.0',
    runRate: 10,
    target: null,
    result: null,
    innings: {
      1: {
        team: 'Solar Strikers',
        runs: 10,
        wickets: 0,
        overs: '1.0',
        runRate: 10,
        extras: { total: 1, wides: 1, noBalls: 0, byes: 0, legByes: 0 },
        batters: [
          { name: 'Aarav Sen', runs: 9, balls: 6, fours: 1, sixes: 0, out: false, dismissal: null, strikeRate: 150 },
        ],
        bowlers: [
          { name: 'Ritvik Bose', overs: '1.0', runsConceded: 10, wickets: 0, economy: 10 },
        ],
      },
      2: {
        team: 'Monsoon Royals',
        runs: 0,
        wickets: 0,
        overs: '0.0',
        runRate: 0,
        extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
        batters: [],
        bowlers: [],
      },
    },
  },
};

function renderMatchPage() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/match/demo']}>
        <Routes>
          <Route path="/match/:id" element={<MatchPage />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe('MatchPage mobile-first UI', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url) => {
        if (String(url).includes('/leaderboard')) {
          return {
            ok: true,
            json: async () => ({
              leaderboard: [
                { rank: 1, userId: 'u1', name: 'Priya', points: 10, exactHits: 1, scoredPredictions: 1 },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ matches: [sampleMatch] }),
        };
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports keyboard tab switching and displays Scorecard & Leaderboard', async () => {
    renderMatchPage();

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Solar Strikers vs Monsoon Royals' })
      ).toBeInTheDocument();
    });

    const liveTab = screen.getByRole('tab', { name: 'Live' });
    liveTab.focus();
    fireEvent.keyDown(liveTab, { key: 'ArrowRight' });

    const scorecardTab = screen.getByRole('tab', { name: 'Scorecard' });
    expect(scorecardTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(screen.getByText('Aarav Sen')).toBeInTheDocument();
      expect(screen.getByText('Ritvik Bose')).toBeInTheDocument();
    });

    // Jump to Ask with End key
    fireEvent.keyDown(scorecardTab, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');

    // Click Leaderboard
    fireEvent.click(screen.getByRole('tab', { name: 'Board' }));
    await waitFor(() => {
      expect(screen.getByText('Priya')).toBeInTheDocument();
      expect(screen.getByText('10 pts')).toBeInTheDocument();
    });
  });

  it('shows "New balls" button instead of auto-scrolling when user has scrolled up', async () => {
    renderMatchPage();

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Solar Strikers vs Monsoon Royals' })
      ).toBeInTheDocument();
    });

    const ws = MockWebSocket.instances[0];
    act(() => {
      ws.emit({ type: 'ready', matchId: 'demo', lastSeq: 0 });
      ws.emit({
        type: 'ball',
        seq: 1,
        ball: {
          seq: 1,
          over: 1,
          ball: 1,
          runsOffBat: 4,
          batter: 'Aarav Sen',
          bowler: 'Ritvik Bose',
        },
        scorecard: { ...sampleMatch.scorecard, runs: 4, wickets: 0, overs: '0.1' },
      });
    });

    const feed = await screen.findByRole('log', { name: /live deliveries/i });

    // Simulate user scrolling UP away from bottom
    Object.defineProperty(feed, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(feed, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(feed, 'scrollTop', { value: 100, writable: true, configurable: true });
    fireEvent.scroll(feed);

    // Emit another ball while scrolled up
    act(() => {
      ws.emit({
        type: 'ball',
        seq: 2,
        ball: {
          seq: 2,
          over: 1,
          ball: 2,
          runsOffBat: 6,
          batter: 'Aarav Sen',
          bowler: 'Ritvik Bose',
        },
        scorecard: { ...sampleMatch.scorecard, runs: 10, wickets: 0, overs: '0.2' },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /new balls \(1\)/i })).toBeInTheDocument();
    });
    // Verify scrollTop was NOT forcibly pulled down to bottom
    expect(feed.scrollTop).toBe(100);
  });
});
