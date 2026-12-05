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
- **Bring-your-own proxy:** CORS is enabled on `/api/sync` and `/api/health`, so anyone can deploy their own Cloudflare Pages instance (`presto-wrapped`) and paste its URL into Settings.

---

## Local Development

Requirements: Node.js 20+ (tested on Node 22).

```bash
npm install
npm run dev
```

Vite serves the React frontend and automatically mounts `/api/health` and `/api/sync` in `vite.config.ts` using the exact same Web-Standard handler as Cloudflare Pages Functions.

### Scripts

- `npm run dev` — start local frontend + stateless API middleware
- `npm test` — run Vitest unit tests (`api/prestoSync.test.ts`, `src/wrappedStats.test.ts`, `src/storage.test.ts`, `src/lib/sound.test.ts`, `src/components/wrapped/slideshow.test.ts`)
- `npm run typecheck` — run TypeScript checks across `src/`, `api/`, `functions/`, and `vite.config.ts`
- `npm run lint` — run `oxlint` checks
- `npm run build` — typecheck and build production assets to `dist/`

---

## Deploying to Cloudflare Pages (No Vercel)

This project uses `wrangler.toml` (`name = "presto-wrapped"`) and `functions/api/` (`sync.ts`, `health.ts`) for zero-config deployment on Cloudflare Pages:

1. Build the frontend:
   ```bash
   npm run build
   ```
2. Deploy with Wrangler:
   ```bash
   npx wrangler pages deploy dist
   ```

Or connect the repository in the Cloudflare Pages dashboard with:
- **Build command:** `npm run build`
- **Build output directory:** `dist`

Cloudflare automatically compiles `functions/api/sync.ts` and `functions/api/health.ts` alongside the static bundle.

---

## Known Limitations

- **Registered PRESTO account required:** Cards must be linked to an email/password PRESTO account; unregistered cards do not expose full transaction history.
- **MFA accounts:** Single-step sync cannot complete multi-factor challenges yet and will return a clear `MFA_REQUIRED` error.
- **Official delay:** PRESTO online tap records can take up to 24 hours to appear in Metrolinx's backend.
- **Unofficial endpoints:** Relies on PRESTO's first-party Azure AD B2C policy (`B2C_1A_MOBILE_SIGNINUP`) and mobile v3 API, which Metrolinx may change at any time.
