import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeBackoffDelay, useMatchSocket } from './useMatchSocket.js';

class MockWebSocket {
  static instances = [];
  static OPEN = 1;
  static CLOSED = 3;

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  receive(payload) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  send(data) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

describe('useMatchSocket hook', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', MockWebSocket);
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes exponential backoff with jitter within expected bounds', () => {
    expect(
      computeBackoffDelay(0, { baseDelayMs: 500, maxDelayMs: 10000, random: () => 0 })
    ).toBe(250);
    expect(
      computeBackoffDelay(0, { baseDelayMs: 500, maxDelayMs: 10000, random: () => 1 })
    ).toBe(500);
    expect(
      computeBackoffDelay(2, { baseDelayMs: 500, maxDelayMs: 10000, random: () => 1 })
    ).toBe(2000);
    expect(
      computeBackoffDelay(20, { baseDelayMs: 500, maxDelayMs: 10000, random: () => 1 })
    ).toBe(10000);
  });

  it('tracks lastSeq, ignores duplicate balls, and reconnects with updated since', () => {
    const { result, unmount } = renderHook(() =>
      useMatchSocket('demo', {
        initialSince: 0,
        persistSeq: false,
        baseDelayMs: 100,
        maxDelayMs: 1000,
      })
    );

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toContain('matchId=demo');
    expect(MockWebSocket.instances[0].url).toContain('since=0');

    act(() => {
      MockWebSocket.instances[0].open();
      MockWebSocket.instances[0].receive({ type: 'ready', matchId: 'demo', lastSeq: 0 });
      MockWebSocket.instances[0].receive({
        type: 'ball',
        seq: 1,
        ball: { seq: 1, runsOffBat: 4 },
      });
      // Duplicate seq 1 must be ignored
      MockWebSocket.instances[0].receive({
        type: 'ball',
        seq: 1,
        ball: { seq: 1, runsOffBat: 4 },
      });
      MockWebSocket.instances[0].receive({
        type: 'ball',
        seq: 2,
        ball: { seq: 2, runsOffBat: 1 },
      });
    });

    expect(result.current.status).toBe('live');
    expect(result.current.lastSeq).toBe(2);
    expect(result.current.balls.map((b) => b.seq)).toEqual([1, 2]);

    // Simulate disconnect -> must reconnect with since=2
    act(() => {
      MockWebSocket.instances[0].close();
    });
    expect(result.current.status).toBe('reconnecting');
    expect(result.current.reconnectAttempt).toBe(1);

    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1].url).toContain('since=2');

    // Unmount should close cleanly without scheduling another reconnect
    unmount();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  it('self-heals when stored lastSeq is ahead of serverLastSeq on ready', () => {
    window.sessionStorage.setItem('krikbuzz:lastSeq:demo', '500');
    const { result, unmount } = renderHook(() =>
      useMatchSocket('demo', {
        persistSeq: true,
        baseDelayMs: 50,
        maxDelayMs: 200,
      })
    );

    expect(MockWebSocket.instances[0].url).toContain('since=500');

    act(() => {
      MockWebSocket.instances[0].open();
      MockWebSocket.instances[0].receive({
        type: 'ready',
        matchId: 'demo',
        lastSeq: 12,
        serverLastSeq: 12,
      });
    });

    expect(window.sessionStorage.getItem('krikbuzz:lastSeq:demo')).toBe('0');
    expect(result.current.lastSeq).toBe(0);

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1].url).toContain('since=0');
    unmount();
  });
});
