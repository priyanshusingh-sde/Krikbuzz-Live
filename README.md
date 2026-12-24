# Krikbuzz Live

A real-time, mobile-first cricket match centre with replay-safe WebSockets, over predictions, moderated fan chat, grounded AI commentary, intent-routed **Ask the match** (with voice input), offline PWA scorecard, Web Push wicket alerts, and optional Redis multi-instance scaling.

---

## Architecture

```mermaid
flowchart LR
  Client["React + Vite PWA<br/>(Offline Scorecard, Voice Ask, Push)"]
  API1["Server Instance A<br/>(Express + ws /ws)"]
  API2["Server Instance B<br/>(Express + ws /ws)"]
  Redis["Redis (optional)<br/>Pub/Sub · Leader Lock · Rate Limits"]
  Mongo["MongoDB<br/>(Users, Matches, Balls, Predictions, Chat, PushSubs)"]
  LLM["LLM Provider<br/>(Gemini / Groq / OpenRouter / OpenAI)"]
  Push["Web Push (VAPID)<br/>Wicket Alerts"]

  Client <-->|"HTTP + WS /ws?matchId=demo&since=seq"| API1
  Client <-->|"HTTP + WS"| API2
  API1 <-->|"krikbuzz:events + lock + rl"| Redis
  API2 <-->|"krikbuzz:events + lock + rl"| Redis
  API1 <--> Mongo
  API2 <--> Mongo
  API1 -.->|"Moderation, Commentary, Ask, Summary"| LLM
  API1 -.->|"Wickets only"| Push
  Push -.-> Client
```

- **Monorepo**: `client/` (React 18, Vite 6, Tailwind CSS v4, React Router, Motion, Lenis, PWA Service Worker) and `server/` (Express, Mongoose, native `ws`, Zod, Helmet, CORS, bcrypt, JWT, ioredis, web-push).
- **Single-leader simulator**: When `REDIS_URL` is set, instances contend for a renewing distributed leader lock (`krikbuzz:simulator:leader:demo`). Only the lock holder advances the `demo` match every 2.5 seconds; other instances stay synchronized via Redis pub/sub.
- **No-gap, no-duplicate replay**: On `/ws?matchId=<id>&since=<seq>`, sockets register in buffering mode **before** querying MongoDB, emit DB rows with `seq > since` in ascending order, flush buffered live balls deduplicated by `lastSentSeq`, then flip synchronously to live mode.
- **Theme (60 / 30 / 10)**: Lemon yellow `#FFF27A` (background), Charcoal `#2F3437` (scoreboard, nav, cards, text), Lavender `#B9A6F2` (buttons, highlights, active tabs). Charcoal text on yellow/lavender; yellow/white text on charcoal.

---

## Local Setup

```bash
# 1. Install all workspace dependencies
npm install

# 2. Copy environment templates
cp server/.env.example server/.env
cp client/.env.example client/.env

# 3. Start Express (:4000) and Vite (:5173) together
npm run dev
```

On Windows PowerShell:

```powershell
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
npm run dev
```

### Key Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run server and client in watch mode |
| `npm run build` | Build production frontend bundle (`client/dist`) |
| `npm run start` | Start production Express + WebSocket server |
| `npm run lint` | Run ESLint across client and server |
| `npm test` | Run all server and client Vitest suites |
| `npm run loadtest:ws` | Open 50 WS clients, test reconnect replay, report per-ball latency |
| `npm run seed:admin --workspace=server` | Seed/promote admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

---

## Environment Variables

### Server (`server/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test`, or `production` |
| `PORT` | `4000` | HTTP + WebSocket port |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/krikbuzz_live` | MongoDB connection string |
| `JWT_SECRET` | dev fallback *(required ≥16 chars in prod)* | HS256 JWT signing secret |
| `JWT_EXPIRES_IN` | `7d` | JWT expiry duration |
| `BCRYPT_ROUNDS` | `10` | bcrypt cost factor |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | blank | Optional admin seed (skipped if blank) |
| `LOGIN_RATE_LIMIT_WINDOW_MS` / `LOGIN_RATE_LIMIT_MAX` | `900000` / `10` | Login rate limit window & cap |
| `ENABLE_SIMULATOR` | `true` | Enable always-live `demo` ball simulator |
| `SIMULATOR_INTERVAL_MS` | `2500` | Delay between emitted deliveries |
| `KEEP_OLD_CYCLES` | `5` | Number of historical match cycles retained |
| `LLM_PROVIDER` | `auto` | `auto`, `gemini`, `groq`, `openrouter`, `openai`, `none` |
| `LLM_API_KEY` *(or `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`)* | blank | Server-only API key (falls back to templates when unset) |
| `LLM_MODEL` / `LLM_BASE_URL` | provider default | Override model or API base URL |
| `MODERATION_TIMEOUT_MS` | `2000` | Timeout for Layer 2 LLM chat moderation |
| `AI_TIMEOUT_MS` / `AI_MAX_RETRIES` / `LLM_MAX_RPM` | `4000` / `2` / `30` | Timeout, retry, and rolling RPM limit for AI calls |
| `ASK_RATE_LIMIT_WINDOW_MS` / `ASK_RATE_LIMIT_MAX` | `60000` / `15` | Rate limit on `POST /api/matches/:id/ask` |
| `REDIS_URL` | blank | Optional Redis URL for pub/sub, leader lock & shared rate limits |
| `INSTANCE_ID` | random | Optional unique server instance identifier |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | blank | Optional Web Push keys (`npx web-push generate-vapid-keys`) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | `smtp.gmail.com` / `465` / blank | Optional Gmail SMTP wicket alerts (use a 16-char Google App Password) |

### Client (`client/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | empty (uses Vite proxy) | Backend HTTP origin in production |
| `VITE_WS_URL` | empty (uses Vite proxy) | Backend WS origin (`wss://.../ws`) in production |

---

## API & WebSocket Contract

| Method / Protocol | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` (ignores any client `role`), returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public (rate limited) | Verifies credentials, returns `{ token, user }` |
| `GET` | `/api/matches` | Public | Lists matches with live computed scorecards |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly after `seq` in ascending order |
| `POST` | `/api/matches/:id/simulate` | Admin | Emits `count` (1–30) deliveries and broadcasts over WS |
| `POST` | `/api/matches/:id/predictions` | Fan / Admin | `{ innings, over, bucket }` where bucket is `0-5`, `6-10`, or `11+` |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked fan leaderboard (`?scope=all\|cycle`, default `all`) |
| `POST` | `/api/matches/:id/chat` | Fan / Admin | `{ text }` — 5 msgs/10s sliding window (`429`), two-layer moderation (`422`) |
| `POST` | `/api/matches/:id/ask` | Public (rate limited) | `{ question }` — returns grounded `{ answer }` |
| `GET` | `/api/push/public-key` | Public | Returns `{ enabled, publicKey }` for Web Push |
| `POST` / `DELETE` | `/api/push/subscribe` | Public | Save or remove a Web Push subscription for wicket alerts |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Streams `ready`, `ball`, `commentary`, `leaderboard`, `chat`, `innings_summary` |

---

## Assumptions & Design Decisions

1. **Over numbering (1-indexed)**: Overs are numbered `1` through `oversPerInnings` (`1..5` for `demo`). Within each over, `ball` is the 1-indexed legal delivery slot (`1..6`). Wides and no-balls carry `isLegal: false`, share the current `ball` slot, and do **not** increment legal balls or overs. Scoreboard notation (`0.1`–`0.5`, `1.0`) counts legal balls only; run rate is `runs / (legalBalls / 6)`.
2. **Prediction locking & cycle isolation**: Predictions lock (`409`) as soon as **any** delivery (including a wide or no-ball) exists for `(matchId, cycle, innings, over)`. Fans may predict the next over while the current over is in progress. The server always assigns `cycle = match.currentCycle` so looping matches never collide across cycles, backed by the unique compound index `(matchId, cycle, userId, innings, over)`.
3. **Adjacent bucket assumption**: Buckets are ordered `0-5` (0), `6-10` (1), `11+` (2):
   - Exact match (distance `0`) → **10 points**
   - Adjacent bucket (distance `1`: `0-5 ↔ 6-10` or `6-10 ↔ 11+`) → **3 points**
   - Opposite ends (distance `2`: `0-5 ↔ 11+`) → **0 points**
   - All runs in the over count (`runsOffBat + extras`). Scoring is idempotent (`status: "pending"` filter).
4. **Looping `demo` match & pruning**: `Match.lastSeq` increments atomically via `findOneAndUpdate` `$inc` and **never resets** across cycles. On restart, simulator state reconstructs from MongoDB. Old cycles beyond `KEEP_OLD_CYCLES` are pruned to bound storage.
5. **AI grounding & graceful degradation**:
   - Commentary is generated asynchronously once per ball strictly from that delivery's data and never blocks ball fan-out.
   - `POST /api/matches/:id/ask` restricts the LLM to picking an allowed intent, computes facts from MongoDB (`currentCycle` only), and verifies every number in the phrased answer exists in the facts — rejecting hallucinations and falling back to deterministic templates. Unanswerable questions and prompt injections return a safe refusal.
   - Innings-end summaries always produce exactly 3 grounded highlights.
   - When no LLM API key is configured, rate limits hit, or the provider times out, deterministic templates and the local English/Hinglish moderation blocklist continue protecting the app.
6. **Scaling to 100,000 fans**: The primary single-node bottlenecks are per-socket memory/fan-out serialization, reconnect replay bursts against MongoDB, LLM rate limits/cost, and in-memory rate limits. This repo mitigates them via single serialization per broadcast, Redis pub/sub across horizontal WS nodes, Redis-backed rate limits, a single-leader simulator lock, single-flight commentary generation per ball, and cycle pruning. At 100k concurrent fans, add a recent-ball Redis ring buffer in front of MongoDB replays and serve static/PWA assets from a CDN.

### Running 2 Server Instances with Redis

```bash
# Terminal 1 (leader instance runs simulator)
PORT=4000 REDIS_URL=redis://127.0.0.1:6379 INSTANCE_ID=srv-a npm run start

# Terminal 2 (standby instance receives ball, chat & leaderboard via pub/sub)
PORT=4001 REDIS_URL=redis://127.0.0.1:6379 INSTANCE_ID=srv-b npm run start
```

Only the instance holding `krikbuzz:simulator:leader:demo` (renewed via atomic Lua script) runs the ball simulator. If Terminal 1 exits, Terminal 2 automatically acquires the lock and resumes emitting from MongoDB without resetting `seq`.

### PWA, Web Push & Voice Ask

- **Offline scorecard (PWA)**: Production builds register `client/public/sw.js` with `manifest.webmanifest`. The app shell is precached and `/api/matches` uses network-first caching; `localStorage` also stores the latest live scorecard snapshot so fans see the last score while offline.
- **Web Push for wickets**: Generate keys with `npx web-push generate-vapid-keys`, set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in `server/.env`, and click **Wicket Alerts** on a production/preview build (`npm run build && npm run preview --workspace=client`). Notifications fire **only** on wickets and auto-prune expired `404`/`410` subscriptions.
- **Voice Ask the match**: Uses Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`, `en-IN`) when available and cleanly falls back to the text input on unsupported browsers.

## OOP Architecture

- **Backend (`server/src/`)**:
  - `BaseNotificationService` → `EmailAlertService` (HTML-escaped templates, Gmail SMTP) & `PushNotificationService` (VAPID Web Push).
  - `BaseLlmProvider` → `GeminiProvider` & `OpenAiCompatibleProvider`, orchestrated by `LlmClient` with private rate-budget/cooldown state, retries, and `AbortController` timeouts.
  - `CompositeModerator` chaining `BlocklistModerator` (English + Hinglish) and `LlmModerator`.
  - `BaseSlidingWindowLimiter` → `InMemorySlidingWindowLimiter` & `RedisSlidingWindowLimiter`, alongside `RedisClusterBridge`, `SimulatorLeaderLock`, and `RedisRateLimitStore`.
  - `WebSocketHub` encapsulating per-match rooms, gap-free MongoDB replay, stale-`since` server-head self-healing, single serialization, and heartbeats.
- **Frontend (`client/src/`)**:
  - `KrikbuzzApiClient` + `ApiError` (automatic `401` session-expiry cleanup).
  - `MatchSocketClient` (sequence deduplication, backoff with jitter, self-healing) wrapped by `useMatchSocket`.
  - `OfflineScorecardStore` for offline scorecard persistence.
  - `ErrorBoundary` class component wrapping `<App />` for safe runtime recovery.

## Data Retention Policy (MongoDB Atlas)

- **`users`** (login details): kept permanently.
- **`emailalertsubscriptions` / `pushsubscriptions`**: kept while active (`404`/`410` push endpoints auto-pruned).
- **`chatmessages`**, **`balls`**, and **`predictions`**: 24-hour TTL indexes (`expireAfterSeconds: 86400`); simulator also prunes old ball cycles beyond `KEEP_OLD_CYCLES`.
- **`matches.inningsSummaries`**: capped at the latest 10 summaries (`$slice: -10`).

## Deployment (Render + Vercel)

- **Backend (`/server`)**: Pre-configured via `render.yaml` on **Render** (persistent Node process for `/ws` and the ball simulator; connect MongoDB Atlas `MONGODB_URI`, set `CORS_ORIGIN` to your Vercel URL, and optionally add `SMTP_*`, `GEMINI_API_KEY`/`GROQ_API_KEY`, `REDIS_URL`, and `VAPID_*`).
- **Frontend (`/client`)**: Pre-configured via `client/vercel.json` on **Vercel** (set Root Directory to `client`, `VITE_API_URL=https://<your-render>.onrender.com`, and `VITE_WS_URL=wss://<your-render>.onrender.com/ws`).
