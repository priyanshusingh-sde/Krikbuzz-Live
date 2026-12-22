import { useRef, useState } from 'react';
import { askMatch } from '../lib/api.js';

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function AskMatchPanel({ matchId = 'demo', onAsk = askMatch }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  const voiceSupported = Boolean(getSpeechRecognitionCtor());

  const runQuestion = async (rawQuestion) => {
    const trimmed = String(rawQuestion ?? '').trim();
    if (!trimmed) return;

    setLoading(true);
    setError('');
    try {
      const data = await onAsk(matchId, trimmed);
      setAnswer(data.answer || 'No answer returned.');
    } catch (err) {
      setError(err.message || 'Could not answer right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    runQuestion(question);
  };

  const handleVoiceToggle = () => {
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
      if (transcript) {
        setQuestion(transcript);
        runQuestion(transcript);
      }
    };

    recognition.onerror = () => {
      setError('Voice input failed. Please type your question below.');
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
    };

    setError('');
    setListening(true);
    recognition.start();
  };

  const quickPrompts = [
    'What is the score?',
    'Who is the top scorer?',
    'Who is the best bowler?',
    'What is the run rate?',
  ];

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="space-y-3">
        <label htmlFor="ask-question-input" className="block text-sm font-bold text-lemon">
          Ask the match (grounded in live data only)
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="ask-question-input"
            type="text"
            value={question}
            maxLength={240}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Who is the top scorer?"
            className="flex-1 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/55"
          />
          <div className="flex gap-2">
            {voiceSupported && (
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-pressed={listening}
                aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
                className={`rounded-xl px-4 py-2.5 text-sm font-bold transition-opacity ${
                  listening
                    ? 'bg-lemon text-charcoal'
                    : 'bg-white/15 text-lemon hover:bg-white/25'
                }`}
              >
                {listening ? 'Listening...' : 'Voice'}
              </button>
            )}
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="rounded-xl bg-lavender px-5 py-2.5 text-sm font-bold text-charcoal transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {loading ? 'Asking...' : 'Ask'}
            </button>
          </div>
        </div>
        {!voiceSupported && (
          <p className="text-xs text-white/75">
            Voice input is unavailable in this browser — type your question above.
          </p>
        )}
      </form>

      <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {quickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => {
              setQuestion(prompt);
              runQuestion(prompt);
            }}
            className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-lemon hover:bg-white/20"
          >
            {prompt}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-lavender/25 px-4 py-2.5 text-sm font-semibold text-white">
          {error}
        </p>
      )}

      <div
        role="status"
        aria-live="polite"
        className="rounded-xl bg-white/10 px-4 py-3 text-sm text-white"
      >
        {loading && <span>Checking stored match stats...</span>}
        {!loading && answer && <p className="leading-relaxed">{answer}</p>}
        {!loading && !answer && (
          <p className="text-white/75">
            Ask about the score, top scorer, best bowler, wickets, run rate, last over, or a batter&apos;s stats.
          </p>
        )}
      </div>
    </div>
  );
}
