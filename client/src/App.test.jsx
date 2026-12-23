import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';

describe('App routing, GSAP Space/Snowfall & Cards/Stack toggle', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    vi.restoreAllMocks();
  });

  it('renders snowfall in light mode, space asteroids in dark mode, and Cards/Stack toggle', async () => {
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
    expect(screen.getByAltText('Krikbuzz Live logo')).toBeInTheDocument();
    expect(screen.getByTestId('snow-backdrop')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Cards' })).toBeInTheDocument();
    expect(screen.getByTestId('cards-view')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Solar Strikers vs Monsoon Royals')).toBeInTheDocument();
      expect(screen.getByLabelText('14/1')).toBeInTheDocument();
    });

    // Click second (windows) icon -> heading AND bottom dock change to "Stack"
    fireEvent.click(screen.getByRole('button', { name: 'Stack view' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Stack' })).toBeInTheDocument();
    expect(screen.getByTestId('dock-mode-label')).toHaveTextContent('Stack');
    expect(screen.getByTestId('stack-view')).toBeInTheDocument();

    // Click first (folder) icon -> heading AND bottom dock return to "Cards"
    fireEvent.click(screen.getByRole('button', { name: 'Cards view' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Cards' })).toBeInTheDocument();
    expect(screen.getByTestId('dock-mode-label')).toHaveTextContent('Cards');

    // Toggle dark mode -> activates space & asteroids backdrop
    fireEvent.click(screen.getByRole('button', { name: /switch to dark mode/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByTestId('space-backdrop')).toBeInTheDocument();
  });
});
