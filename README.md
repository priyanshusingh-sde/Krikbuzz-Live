# Krikbuzz Live

A real-time mobile-first cricket match centre with AI commentary, grounded match Q&A, over predictions, fan chat, and replay-safe WebSocket delivery.

## Monorepo Structure

```text
.
├── client/          # React + Vite + Tailwind CSS + React Router + Motion + Lenis
├── server/          # Node + Express + Mongoose + native ws + Zod + Helmet + CORS
├── scripts/dev.mjs  # Runs server and client dev servers together
├── eslint.config.js # Shared ESLint 9 flat config for client and server
├── .env.example     # Root environment overview
└── package.json     # npm workspaces configuration
```

## Tech Stack

- **Frontend (`/client`)**: React 18, Vite, Tailwind CSS v4, React Router, Motion (`framer-motion`), Lenis
- **Backend (`/server`)**: Node.js (>=20), Express, MongoDB + Mongoose, native `ws` WebSockets, Zod, Helmet, CORS
- **Testing & Quality**: Vitest, Supertest, Testing Library, ESLint 9

## Theme (60 / 30 / 10)

- **60% Lemon yellow** `#FFF27A` — Page background
- **30% Charcoal** `#2F3437` — Scoreboard, navigation, cards, primary text
- **10% Lavender** `#B9A6F2` — Buttons, highlights, active tabs

Contrast guideline: charcoal text on yellow/lavender; yellow or white text on charcoal.

## Local Setup

1. **Install dependencies** from the monorepo root:

   ```bash
   npm install
   ```

2. **Configure environment files**:

   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   ```

   On PowerShell:

   ```powershell
   Copy-Item server/.env.example server/.env
   Copy-Item client/.env.example client/.env
   ```

3. **Run development servers** (starts Express on `:4000` and Vite on `:5173`):

   ```bash
   npm run dev
   ```

   Or run individually:

   ```bash
   npm run dev:server
   npm run dev:client
   ```

   Vite proxies `/api` and `/ws` to `http://localhost:4000` during local development.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start client and server in watch mode |
| `npm run build` | Build the production frontend bundle (`client/dist`) |
| `npm run start` | Start the Express server (`server/src/server.js`) |
| `npm run lint` | Run ESLint across the monorepo |
| `npm run lint:fix` | Auto-fix lint issues |
| `npm test` | Run server and client Vitest suites |
| `npm run test:server` | Run server Vitest + Supertest tests |
| `npm run test:client` | Run client Vitest + Testing Library tests |

## Server Architecture

- `server/src/app.js` exports `createApp(options)` separately from process boot so Supertest can test the Express app without opening a network port or requiring a live MongoDB connection.
- `server/src/server.js` validates environment variables, connects to MongoDB, starts the HTTP server, and handles graceful shutdown.
- `server/src/middleware/errorHandler.js` provides `AppError`, `notFoundHandler` (`404`), and centralized `errorHandler` mapping Zod, JSON parse, Mongoose, CORS, and unexpected errors consistently.

### Implemented Endpoints (Step 1)

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/health` | `{ "status": "ok" }` |

## Deployment Recommendation

- **Backend (`/server`)**: Deploy on **Render** or **Railway** (persistent Node process required for native WebSockets at `/ws` and the always-live ball simulator — avoid serverless platforms like Vercel Functions for the backend).
- **Frontend (`/client`)**: Deploy `client/dist` on **Vercel** or **Netlify**, setting `VITE_API_URL` and `VITE_WS_URL` to your deployed backend origin and adding the frontend domain to `CORS_ORIGIN` on the server.
- **Database**: MongoDB Atlas (free M0 cluster works for development and demos).
