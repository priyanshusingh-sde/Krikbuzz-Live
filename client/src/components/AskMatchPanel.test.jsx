import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AskMatchPanel } from './AskMatchPanel.jsx';

describe('AskMatchPanel (voice + text fallback)', () => {
  afterEach(() => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    vi.restoreAllMocks();
  });

  it('supports text fallback and renders grounded answer when SpeechRecognition is unavailable', async () => {
    const onAsk = vi.fn().mockResolvedValue({
      answer: 'Solar Strikers are 12/0 after 1.0 overs.',
    });

    render(<AskMatchPanel matchId="demo" onAsk={onAsk} />);

    expect(screen.queryByRole('button', { name: /voice/i })).toBeNull();
    expect(screen.getByText(/voice input is unavailable/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/ask the match/i), {
      target: { value: 'What is the score?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^ask$/i }));

    await waitFor(() => {
      expect(screen.getByText('Solar Strikers are 12/0 after 1.0 overs.')).toBeInTheDocument();
    });
    expect(onAsk).toHaveBeenCalledWith('demo', 'What is the score?');
  });

  it('captures voice transcript via Web Speech API and submits the question', async () => {
    const onAsk = vi.fn().mockResolvedValue({
      answer: 'Aarav Sen is the top scorer with 10 runs.',
    });

    class MockSpeechRecognition {
      start() {
        this.onresult?.({
          results: [[{ transcript: 'Who is the top scorer?' }]],
        });
        this.onend?.();
      }
      stop() {}
    }
    window.SpeechRecognition = MockSpeechRecognition;

    render(<AskMatchPanel matchId="demo" onAsk={onAsk} />);

    const voiceBtn = screen.getByRole('button', { name: /ask using voice/i });
    fireEvent.click(voiceBtn);

    await waitFor(() => {
      expect(screen.getByText('Aarav Sen is the top scorer with 10 runs.')).toBeInTheDocument();
    });
    expect(onAsk).toHaveBeenCalledWith('demo', 'Who is the top scorer?');
  });
});
