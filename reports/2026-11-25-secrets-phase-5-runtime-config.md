# Phase 5 Report: Runtime Public Config, Single Config Module, Upstream Redaction & Env Cleanup

**Date**: 2026-11-25  
**Status**: Complete — `npx tsc --noEmit`, `npx vitest run` (`37 files`, `259 tests`), `npm run build`, `dist/` hygiene scan, and `sha256sum -c` manifest checks all passed.

---

## Summary of Changes

1. **Centralized Configuration Defaults (`src/lib/config/defaults.ts`, `src/types/trade.ts`, `src/components/settings/IntegrationsSection.tsx`)**:
   - Consolidated `AI_PROVIDER_PRESETS`, `DEFAULT_AI_MODELS` (`gemini-4-hydrogen`, `gpt-6.2-sol`, `claude-sonnet-5-5`, etc.), `BUILTIN_ALLOWED_AI_HOSTS`, `PROVIDER_BASE_URL_DEFAULTS`, and `DEFAULT_PUBLIC_NEWS_FEEDS` into `src/lib/config/defaults.ts`.
   - Removed stale/deprecated model presets (`gemini-1.5-pro`, `gemini-3.8-flash`, `gpt-4o`) and duplicated provider lists from components and `src/types/trade.ts`.

2. **Zero Build-Time Secrets / Lazy Runtime Supabase Client (`src/lib/supabase.ts`, `src/context/TradingContext.tsx`, `src/components/SupabaseAuthModal.tsx`, `src/lib/mediaStorage.ts`, `src/lib/auditRunner.ts`)**:
   - Deleted `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL`, `PRODUCTION_APP_URL`, and `PREVIEW_APP_URL` literals from `src/lib/supabase.ts`.
   - Added unauthenticated `GET /api/public-config` (`Cache-Control: no-store`) in `src/lib/server/app.ts` serving `{ supabaseUrl, supabaseAnonKey, cloudAuthEnabled }` from server runtime `SUPABASE_URL`/`SUPABASE_ANON_KEY` (filtering out unconfigured placeholder URLs/keys and never exposing `SUPABASE_SERVICE_ROLE_KEY` or `ODIN_MASTER_KEY`).
   - Updated `src/lib/supabase.ts` with `initSupabaseRuntime()`, `reinitializeSupabase()`, `subscribeSupabaseConfig()`, `getAuthCallbackUrl()`, and `resetSupabaseRuntimeForTests()`, preserving compatibility with partial `vi.mock('../supabase')` tests via `Object.prototype.hasOwnProperty.call` checks.

3. **Settings-Driven Allowed AI Hosts & News Feeds (`src/lib/server/security.ts`, `src/lib/server/app.ts`, `src/lib/aiClient.ts`, `src/components/NewsAndAiFeedView.tsx`, `src/components/DashboardView.tsx`)**:
   - Removed `process.env.ALLOW_CUSTOM_AI_BASE_URL` and `MODEL_ENV_BY_PROVIDER` (`GEMINI_MODEL`..`CUSTOM_MODEL`) from server runtime resolution.
   - Added `parseAllowedAiHostsHeader()` validating Settings-supplied `x-ai-allowed-hosts` (filtering out localhost, private IPs, URLs with paths/protocols) and wired it into local mode, Cloud Secrets Vault `PUT /api/secrets/ai`, and `/api/ai/*` runtime calls; `CUSTOM` HTTP loopback URLs remain opt-in strictly for non-cloud local mode.
   - Removed hardcoded news feed arrays from `src/lib/server/app.ts`; `GET /api/news/wire` reads Settings `x-news-feeds` (with `validateSafeUrl` SSRF validation) and `NewsAndAiFeedView` includes `getAuthHeadersAsync()`.
   - Replaced remaining `VITE_SUPABASE_*` and `ECONOMIC_CALENDAR_PROVIDER` setup strings in UI views with Settings → Integrations & Secrets guidance.

4. **Gemini `AbortController` Timeout & Expanded Error/HTML Redaction (`src/lib/server/app.ts`, `src/lib/server/safeFetch.ts`)**:
   - Wired `AbortController` (`config.abortSignal`) and `httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout }` on Gemini SDK requests so aborted timeouts cleanly return HTTP `504` (`abortController.signal.aborted`).
   - Extended `redactSecrets` and `sanitizeSnippet` in `src/lib/server/safeFetch.ts` to redact `gsk_*`, `xai-*`, compact/full JWTs (`[REDACTED_JWT]`), `x-ai-api-key`/`x-goog-api-key`/`x-market-api-key`/`x-calendar-api-key`, strip HTML tags, and omit full upstream HTML error documents (`[HTML error response omitted]`).

5. **Infrastructure-Only `.env.example` & Documentation (`.env.example`, `README.md`, `FEATURES.md`)**:
   - Rewrote `.env.example` strictly to infrastructure variables (`PORT`, `NODE_ENV`, `TRUST_PROXY_HOPS`, `RATE_LIMIT_MAX`, `ODIN_MASTER_KEY`, `ODIN_MASTER_KEY_PREV`, `SUPABASE_SERVICE_ROLE_KEY`, optional `SUPABASE_URL`/`SUPABASE_ANON_KEY`, `ODIN_CANDLE_CACHE_DIR`).

---

## Tests Added / Updated

- `src/lib/server/__tests__/phase5RuntimeConfig.test.ts` (6 tests):
  1. `GET /api/public-config` without auth + non-disclosure of `SUPABASE_SERVICE_ROLE_KEY` and `ODIN_MASTER_KEY`.
  2. Filtering placeholder `SUPABASE_URL`/`SUPABASE_ANON_KEY` in `/api/public-config`.
  3. Lazy runtime hydration in `src/lib/supabase.ts` + Settings override re-initialization + `getAuthCallbackUrl()`.
  4. `x-ai-allowed-hosts` header parsing and SSRF / Cloud-loopback enforcement across `/api/secrets/ai` and `/api/ai/chat`.
  5. `x-news-feeds` RSS fetching and SSRF blocking (`169.254.169.254`) on `GET /api/news/wire`.
  6. Gemini `AbortController` 504 timeout handling + JWT / `gsk_` / `xai-` / HTML error page redaction.
- `src/lib/server/__tests__/security.test.ts`: updated to assert removal of `ALLOW_CUSTOM_AI_BASE_URL` and validate Settings `allowedAiHosts`.
- `src/lib/server/__tests__/phase3Security.test.ts`: updated `S2` assertions to verify Settings-supplied models, `DEFAULT_AI_MODELS` defaults, and ignored legacy `*_MODEL` env overrides.

---

## Verification Output

### `npx tsc --noEmit`
Exited with code `0` (no diagnostics).

### `npx vitest run`
```text
 Test Files  37 passed (37)
      Tests  259 passed (259)
   Start at  09:29:16
   Duration  49.74s
```

### `npm run build`
```text
> odin-trading-system@1.0.0 build
> vite build

vite v8.3.5 building client environment for production...
transforming...
✓ 1872 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                              1.55 kB │ gzip:   0.70 kB
dist/assets/backtest.worker-Dx__7q8q.js     35.33 kB
dist/assets/index-DLPvhRCN.css              97.24 kB │ gzip:  13.93 kB
...
dist/assets/BacktestingView-Clsi-2cb.js    112.51 kB │ gzip:  28.65 kB
dist/assets/TradingContext-DmPcUSAP.js     423.90 kB │ gzip: 119.33 kB
dist/assets/index-BebkONrM.js              711.69 kB │ gzip: 177.82 kB
✓ built in 1.62s
```

### Bundle Secret Scan (`dist/`)
```text
$ grep -rnE 'service_role|ODIN_MASTER_KEY|PRODUCTION_APP_URL|PREVIEW_APP_URL|VITE_SUPABASE_|odin-default-signing-secret|run\.app' dist || echo "DIST_HYGIENE_CLEAN"
DIST_HYGIENE_CLEAN
```

### `sha256sum -c reports/manifest-2026-11-25-secrets-phase-5.sha256`
```text
src/lib/config/defaults.ts: OK
src/types/trade.ts: OK
src/components/settings/IntegrationsSection.tsx: OK
src/lib/supabase.ts: OK
src/lib/server/safeFetch.ts: OK
src/lib/server/security.ts: OK
src/lib/server/app.ts: OK
src/lib/aiClient.ts: OK
src/lib/mediaStorage.ts: OK
src/lib/auditRunner.ts: OK
src/components/DashboardView.tsx: OK
src/components/NewsAndAiFeedView.tsx: OK
src/components/SupabaseAuthModal.tsx: OK
src/context/TradingContext.tsx: OK
.env.example: OK
README.md: OK
FEATURES.md: OK
src/lib/server/__tests__/security.test.ts: OK
src/lib/server/__tests__/phase3Security.test.ts: OK
src/lib/server/__tests__/phase5RuntimeConfig.test.ts: OK
```
