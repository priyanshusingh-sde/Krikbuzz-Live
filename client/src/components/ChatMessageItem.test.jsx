import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChatMessageItem } from './ChatMessageItem.jsx';

describe('ChatMessageItem safe rendering', () => {
  it('renders HTML and script payloads strictly as escaped text nodes', () => {
    const xssText = '<script>alert("xss")</script><img src=x onerror=alert(1) />';
    const { container } = render(
      <ChatMessageItem
        message={{
          id: 'm1',
          userName: '<b>EvilFan</b>',
          text: xssText,
          createdAt: '2026-12-22T15:00:00.000Z',
        }}
      />
    );

    expect(screen.getByText(xssText)).toBeInTheDocument();
    expect(screen.getByText('<b>EvilFan</b>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
  });
});
