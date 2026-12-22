import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';

describe('Client shell', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders brand shell and displays API health status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: 'ok' }),
      })
    );

    render(<App />);

    expect(screen.getByText('Krikbuzz Live')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('ok')).toBeInTheDocument();
    });
  });
});
