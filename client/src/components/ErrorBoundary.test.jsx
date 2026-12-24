import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.jsx';

function Boom() {
  throw new Error('Simulated render crash');
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders children when no error occurs', () => {
    render(
      <ErrorBoundary>
        <p>Live score ok</p>
      </ErrorBoundary>
    );
    expect(screen.getByText('Live score ok')).toBeInTheDocument();
  });

  it('renders a recovery card when a descendant throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    );
    expect(screen.getByText('Krikbuzz Live hit a snag')).toBeInTheDocument();
    expect(screen.getByText('Simulated render crash')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload match centre/i })).toBeInTheDocument();
  });
});
