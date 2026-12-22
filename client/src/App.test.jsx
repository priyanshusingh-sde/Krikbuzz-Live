import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';

describe('App routing & Match List', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders brand shell, auth links, and live match list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          matches: [
            {
              matchId: 'demo',
              title: 'Solar Strikers vs Monsoon Royals',
              oversPerInnings: 5,
              status: 'live',
              scorecard: {
                currentInnings: 1,
                runs: 14,
                wickets: 1,
                overs: '1.2',
                runRate: 10.5,
                innings: {
                  1: { team: 'Solar Strikers' },
                  2: { team: 'Monsoon Royals' },
                },
              },
            },
          ],
        }),
      })
    );

    render(<App />);

    expect(screen.getByText('Krikbuzz Live')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /log in/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign up/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Solar Strikers vs Monsoon Royals')).toBeInTheDocument();
      expect(screen.getByText('14/1')).toBeInTheDocument();
    });
  });
});
