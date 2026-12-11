# PRESTO Wrapped — Unofficial PRESTO Trip History & Year in Review

A mobile-first React + TypeScript web app for viewing your TTC, GO Transit, UP Express, and regional PRESTO card tap history with a Spotify-style **PRESTO Wrapped** slideshow — without storing credentials or running a database.

> **Disclaimer:** Unofficial community tool. Not affiliated with or endorsed by Metrolinx or PRESTO.

---

## Zero-Retention Architecture

Because PRESTO's Azure AD B2C login and APIs block cross-origin browser requests (`CORS`) and custom redirect URIs, a thin server-side proxy is required to perform the OAuth2 PKCE handshake.

PRESTO Wrapped keeps that proxy **100% stateless and auditable** (`api/prestoSync.ts`):

- **Credentials live strictly in RAM** for the duration of a single `POST /api/sync` request and are never written to disk, databases, KV stores, or logs.
- **No refresh tokens:** `offline_access` is omitted from the OAuth scope and `rememberMe=false` is sent to B2C, so no long-lived token is ever created.
- **No caching:** every response returns `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Referrer-Policy: no-referrer`.
- **Client-side storage only:** fetched cards and trip events are saved locally on your phone (`localStorage`) so repeated syncs merge cleanly and you can export CSV or JSON anytime.
- **Zero-PII shared stop catalog (`STOP_CATALOG_KV`):** Workers KV caches only anonymous numeric transit stop ID → stop name mappings (e.g., `18511 → "ST GEORGE STATION"`) so station/bus stop names are fetched once and reused across users; no credentials, tokens, cards, timestamps, or trip history are ever stored.
- **Bring-your-own proxy:** CORS is enabled on `/api/sync` and `/api/health`, so anyone can deploy their own Cloudflare Worker instance (`presto-wrapped`) and paste its URL into Settings.

---

## Local Development

Requirements: Node.js 20+ (tested on Node 22).

```bash
npm install
npm run dev
```

Vite serves the React frontend and automatically mounts `/api/health` and `/api/sync` in `vite.config.ts` using the exact same Web-Standard handler as the Cloudflare Worker. You can also preview the built static assets and Worker together locally with `npm run build && npx wrangler dev`.

### Scripts

- `npm run dev` — start local frontend + stateless API middleware
- `npm test` — run Vitest unit tests (`api/prestoSync.test.ts`, `src/wrappedStats.test.ts`, `src/storage.test.ts`, `src/lib/sound.test.ts`, `src/components/wrapped/slideshow.test.ts`)
- `npm run typecheck` — run TypeScript checks across `src/`, `api/`, `worker/`, and `vite.config.ts`
- `npm run lint` — run `oxlint` checks
- `npm run build` — typecheck and build production assets to `dist/`
- `npm run cf-typegen` — regenerate `worker-configuration.d.ts` from `wrangler.toml`
- `npm run deploy` — build `dist/` and deploy the Worker + Static Assets via Wrangler

---

## Deploying to Cloudflare Workers

This project deploys as a **Cloudflare Worker with Static Assets** configured in `wrangler.toml` (`name = "presto-wrapped"`, `main = "worker/index.ts"`, `assets.directory = "./dist"`):

1. Build the frontend:
   ```bash
   npm run build
   ```
2. Deploy with Wrangler:
   ```bash
   npx wrangler deploy
   ```

Or connect the GitHub repository in **Cloudflare Workers Builds** with:
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`

Cloudflare bundles `worker/index.ts` (serving `/api/health` and `/api/sync`) alongside the static frontend bundle in `dist/`.

---

## Known Limitations

- **Registered PRESTO account required:** Cards must be linked to an email/password PRESTO account; unregistered cards do not expose full transaction history.
- **MFA accounts:** Single-step sync cannot complete multi-factor challenges yet and will return a clear `MFA_REQUIRED` error.
- **Official delay:** PRESTO online tap records can take up to 24 hours to appear in Metrolinx's backend.
- **Unofficial endpoints:** Relies on PRESTO's first-party Azure AD B2C policy (`B2C_1A_MOBILE_SIGNINUP`) and mobile v3 API, which Metrolinx may change at any time.
