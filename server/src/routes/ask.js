import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { answerMatchQuestion } from '../services/ai.js';
import { resolveLlmConfig } from '../services/llm.js';

const askBodySchema = z.object({
  question: z
    .string({ required_error: 'Question is required' })
    .trim()
    .min(1, 'Question cannot be empty')
    .max(240, 'Question must be 240 characters or fewer'),
});

const transcribeBodySchema = z.object({
  audioBase64: z.string().min(10, 'Audio recording is empty').max(3_000_000, 'Audio clip too large'),
  mimeType: z.string().trim().min(3).max(80).default('audio/webm'),
});

export function createAskRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? env.ASK_RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? env.ASK_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(options.store ? { store: options.store } : {}),
    handler(_req, res) {
      res.status(429).json({
        error: 'Too many questions. Please wait a moment and try again.',
      });
    },
  });
}

export function createAskRouter(options = {}) {
  const router = Router({ mergeParams: true });
  const limiter = options.rateLimiter ?? createAskRateLimiter();
  const askHandler =
    options.answerQuestion ??
    ((params) =>
      answerMatchQuestion({
        ...params,
        llmGenerate: options.llmGenerate,
        llmConfig: options.llmConfig,
      }));

  router.post('/ask', limiter, async (req, res, next) => {
    try {
      const parsed = askBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const result = await askHandler({
        matchId: req.params.id,
        question: parsed.data.question,
      });

      if (!result) {
        return next(new AppError(404, `Match not found: ${req.params.id}`));
      }

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  // Fallback audio transcription for browsers where Web Speech API returns "network" (Brave, embedded panes, Chromium)
  router.post('/transcribe', limiter, async (req, res, next) => {
    try {
      const parsed = transcribeBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return next(parsed.error);
      }

      const config = resolveLlmConfig(options.llmConfig);
      if (!config || (config.provider !== 'gemini' && config.provider !== 'groq')) {
        return next(
          new AppError(
            503,
            'Server voice transcription needs GEMINI_API_KEY or GROQ_API_KEY in server/.env.'
          )
        );
      }

      const { audioBase64, mimeType } = parsed.data;
      const cleanMime = mimeType.split(';')[0].trim();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      timer.unref?.();

      try {
        if (config.provider === 'gemini') {
          const url = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { text: 'Transcribe this short cricket question exactly. Return only the spoken text, nothing else.' },
                    { inlineData: { mimeType: cleanMime, data: audioBase64 } },
                  ],
                },
              ],
              generationConfig: { temperature: 0, maxOutputTokens: 100 },
            }),
          });
          if (!response.ok) {
            return next(new AppError(502, `Audio transcription failed (${response.status})`));
          }
          const data = await response.json();
          const transcript = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          return res.status(200).json({ transcript });
        }

        // Groq Whisper transcription
        const buffer = Buffer.from(audioBase64, 'base64');
        const form = new FormData();
        const ext = cleanMime.includes('mp4') ? 'mp4' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
        form.append('file', new Blob([buffer], { type: cleanMime }), `question.${ext}`);
        form.append('model', 'whisper-large-v3-turbo');
        form.append('language', 'en');

        const response = await fetch(`${config.baseUrl}/audio/transcriptions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${config.apiKey}` },
          signal: controller.signal,
          body: form,
        });
        if (!response.ok) {
          return next(new AppError(502, `Whisper transcription failed (${response.status})`));
        }
        const data = await response.json();
        return res.status(200).json({ transcript: String(data?.text || '').trim() });
      } catch (fetchErr) {
        if (fetchErr?.name === 'AbortError') {
          return next(new AppError(504, 'Audio transcription timed out. Please try again.'));
        }
        throw fetchErr;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createAskRouter;
