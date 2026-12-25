import { useEffect, useRef, useState } from 'react';
import { askMatch, transcribeAudio } from '../lib/api.js';

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function describeVoiceError(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission blocked. Allow mic access in browser settings or type below.';
    case 'audio-capture':
      return 'No microphone detected. Please connect a mic or type your question.';
    case 'no-speech':
      return 'No speech heard. Tap Voice and try speaking closer to the mic.';
    case 'network':
      return 'This browser blocked built-in speech (common in embedded browsers/Brave). Open in Google Chrome for instant voice, or add GEMINI_API_KEY / GROQ_API_KEY in server/.env for universal voice.';
    default:
      return 'Voice input failed. Please type your question below.';
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function AskMatchPanel({ matchId = 'demo', onAsk = askMatch }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState('');
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const finalTranscriptRef = useRef('');

  const canRecordAudio =
    typeof window !== 'undefined' &&
    Boolean(window.MediaRecorder) &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const voiceSupported = Boolean(getSpeechRecognitionCtor()) || canRecordAudio;

  useEffect(
    () => () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore teardown error
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current?.state === 'recording') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore teardown error
        }
      }
    },
    []
  );

  const startServerFallbackRecording = async () => {
    if (!canRecordAudio) {
      setError(describeVoiceError('network'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data?.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaRecorderRef.current = null;
        setListening(false);
        setVoiceHint('Transcribing audio...');

        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const audioBase64 = await blobToBase64(blob);
          const data = await transcribeAudio(matchId, {
            audioBase64,
            mimeType: blob.type || 'audio/webm',
          });
          setVoiceHint('');
          if (data?.transcript) {
            setQuestion(data.transcript);
            runQuestion(data.transcript);
          } else {
            setError('Could not hear a question. Please try again or type below.');
          }
        } catch (err) {
          setVoiceHint('');
          setError(
            err.status === 503
              ? describeVoiceError('network')
              : err.message || 'Voice transcription failed. Please type below.'
          );
        }
      };

      setError('');
      setListening(true);
      setVoiceHint('Recording… tap Voice again to stop & ask');
      recorder.start();
    } catch {
      setListening(false);
      setVoiceHint('');
      setError(describeVoiceError('not-allowed'));
    }
  };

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
    if (listening && mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      return;
    }

    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) {
      startServerFallbackRecording();
      return;
    }

    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setListening(false);
      setVoiceHint('');
      return;
    }

    let recognition;
    try {
      recognition = new SpeechRecognition();
    } catch {
      setError('Could not start voice recognition. Please type your question below.');
      return;
    }

    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    finalTranscriptRef.current = '';
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setListening(true);
      setError('');
      setVoiceHint('Listening… speak your question now');
    };

    recognition.onresult = (event) => {
      let interim = '';
      let finalText = finalTranscriptRef.current;

      for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const text = res?.[0]?.transcript || '';
        if (res?.isFinal || res?.isFinal === undefined) {
          finalText += `${text} `;
        } else {
          interim += text;
        }
      }

      finalTranscriptRef.current = finalText;
      const combined = (finalText + interim).trim();
      if (combined) {
        setQuestion(combined);
      }
    };

    recognition.onerror = (event) => {
      recognitionRef.current = null;
      setListening(false);
      setVoiceHint('');
      if (event?.error === 'network' && canRecordAudio) {
        // Automatically switch to MediaRecorder -> server transcription fallback
        startServerFallbackRecording();
        return;
      }
      setError(describeVoiceError(event?.error));
    };

    recognition.onend = () => {
      setListening(false);
      setVoiceHint('');
      recognitionRef.current = null;
      const spoken = finalTranscriptRef.current.trim();
      if (spoken) {
        runQuestion(spoken);
      }
    };

    try {
      setError('');
      setListening(true);
      setVoiceHint('Starting microphone...');
      recognition.start();
    } catch {
      setError('Microphone could not start. Please allow mic permission or type below.');
      setListening(false);
      setVoiceHint('');
      recognitionRef.current = null;
    }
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
        <label htmlFor="ask-question-input" className="block text-sm font-extrabold text-charcoal">
          Ask the match (grounded in live data only)
        </label>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
          <input
            id="ask-question-input"
            type="text"
            value={question}
            maxLength={240}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Who is the top scorer?"
            className="min-w-0 flex-1 rounded-full bg-canvas px-4 py-2.5 text-sm font-medium text-charcoal placeholder:text-charcoal/45"
          />
          <div className="flex shrink-0 gap-2">
            {voiceSupported && (
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-pressed={listening}
                aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold transition-all ${
                  listening
                    ? 'animate-pulse bg-yellow-card text-charcoal ring-2 ring-charcoal'
                    : 'bg-lavender text-charcoal hover:opacity-90'
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <rect x="9" y="2" width="6" height="12" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0M12 19v3M8 22h8" strokeLinecap="round" />
                </svg>
                {listening ? 'Listening...' : 'Voice'}
              </button>
            )}
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="rounded-full bg-charcoal px-5 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {loading ? 'Asking...' : 'Ask'}
            </button>
          </div>
        </div>
        {voiceHint && (
          <p className="text-xs font-bold text-forest" role="status" aria-live="polite">
            {voiceHint}
          </p>
        )}
        {!voiceSupported && (
          <p className="text-xs font-medium text-charcoal/60">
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
            className="rounded-full bg-canvas px-3.5 py-1.5 text-xs font-bold text-charcoal transition-colors hover:bg-lemon"
          >
            {prompt}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-2xl bg-lavender px-4 py-2.5 text-sm font-bold text-charcoal">
          {error}
        </p>
      )}

      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl bg-canvas px-4 py-3.5 text-sm font-medium text-charcoal"
      >
        {loading && <span>Checking stored match stats...</span>}
        {!loading && answer && <p className="leading-relaxed">{answer}</p>}
        {!loading && !answer && (
          <p className="text-charcoal/65">
            Ask about the score, top scorer, best bowler, wickets, run rate, last over, or a batter&apos;s stats.
          </p>
        )}
      </div>
    </div>
  );
}
