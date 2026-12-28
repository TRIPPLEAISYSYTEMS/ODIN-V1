# ODIN Trading System — AI Agent Handoff, Engineering Log & Owner Preferences

> **MANDATE FOR EVERY AI AGENT WORKING ON THIS REPOSITORY**
> 1. **Read this document first** before planning changes or debugging issues in ODIN.
> 2. **Keep this document updated at the end of every meaningful task or fix.** Append new completed work, root causes of bugs encountered, permanent fixes, verified test/build baselines, and any new owner preferences or architectural suggestions.
> 3. Never delete historical error/fix entries unless they become completely obsolete—past root causes prevent future regressions.

---

## 1. Owner Preferences & Non-Negotiable Product Rules

These rules reflect explicit decisions by the repository owner (`givenarori77@gmail.com`). Follow them strictly unless overridden by a direct prompt:

1. **Real Data & Real Integrations Only**
   - Zero synthetic/fake candles, fake quotes, hardcoded trades, or simulated AI outputs.
   - Always route live requests through real configured providers (TwelveData, OANDA, Gemini, OpenAI, OpenRouter, Groq, DeepSeek, Anthropic, NVIDIA NIM, or Custom OpenAI-compatible URLs).
2. **Self-Contained Open-Source Stack First**
   - Prefer self-contained libraries and server capabilities without requiring paid third-party SaaS dependencies:
     - `lightweight-charts` alongside existing TradingView widgets (keep both available).
     - `@tanstack/react-virtual` for Trade Journal and Market Screener tables.
     - Strict `zod` validation on Supabase cloud reads (`src/lib/tradeMappers.ts`, `src/context/TradingContext.tsx`).
     - Built-in server background alert check loop (`src/lib/server/app.ts`).
3. **Scout "View Chart" → Marked-Up TradingView Charts (Not Just Local Charts)**
   - Clicking **View Chart** on a Scout setup must open and mark up **TradingView** charts (with local chart controls also synchronized cleanly via `src/lib/charting/tradeMarkups.ts`).
   - Required markups and labels on setups:
     - **Swing High & Swing Low** clearly marked.
     - **Fibonacci Retracement tool** anchored cleanly on Swing High / Swing Low, highlighting **HTF Premium & Discount zones** (50% equilibrium + OTE/discount/premium regions).
     - **Market Structure labels**: `HH` (Higher High), `HL` (Higher Low), `LH` (Lower High), `LL` (Lower Low).
     - **Order Blocks (Pivot Method)** and **FVG / iFVG** marked in well-labeled boxes with distinct color shades.
     - **Nearby Liquidity** (BSL/SSL/equal highs & lows) marked and labeled clearly.
4. **Per-User Database API Key Persistence & Automatic Backup-Key Failover**
   - API keys (TwelveData, OANDA, AI providers) must persist **per user in the database / encrypted vault** (`user_secrets` via `src/lib/userSecretDb.ts`, `server.ts` `/api/secrets/*`, and browser encrypted `localVault.ts`) so the user does **not** have to re-enter keys on every login session.
   - Primary + **Backup API Keys** (`backupApiKey`) must be supported across Market Data (especially TwelveData) and AI providers:
     - Detect minute / weekly / monthly rate-limit or quota errors (HTTP `429`, rate/quota error messages, and HTTP-200 JSON `{ error: ... }` payloads).
     - Automatically fail over to the backup key, emit a user-visible notice in the **Notification Center** (`src/lib/keyFailover.ts`), and continue functioning seamlessly.
5. **Never Mislead on Connection Errors ("Key & Model Are Valid" Principle)**
   - When a provider fails (e.g., NVIDIA NIM, Groq, TwelveData), **never** blame the user's API key or model with a generic catch-all message when the failure is caused by static hosting (`404`/`405`), reverse-proxy timeouts (`502`/`504` HTML), empty reasoning fields (`reasoning_content`/`reasoning`), or browser CORS blocks. Always inspect status codes, content-type, and upstream payload text and surface actionable diagnostics.
6. **Multi-Platform Widgets (Android & Windows)**
   - Settings → **Widgets** (`src/components/settings/WidgetsSection.tsx`) includes an **Add Widget / Customize** workflow allowing the user to pick which widget telemetry features are enabled for Android PWA home-screen shortcuts/standalone widget (`?mode=widget`) and Windows 11 Adaptive Cards (`public/widgets/odin-card-template.json`, `public/sw-widgets.js`).
7. **Automatic Versioning on Every GitHub Push**
   - Every push to `main` automatically bumps the semantic version in both `package.json` and `package-lock.json` via GitHub Actions (`.github/workflows/ci-deploy.yml` + `scripts/bump-version.mjs`), rebuilds with the new version injected via Vite (`__ODIN_APP_VERSION__` → `src/lib/version.ts`), and exposes it in the Footer, Settings header, and `/healthz`.
8. **Lockfile & Clean CI Discipline**
   - Whenever dependencies or versions change, `package-lock.json` **must** remain 100% synchronized with `package.json` so `npm ci` passes cleanly in CI (`npm ci --dry-run` should always succeed).

---

## 2. Work Completed Log (Reverse Chronological)

### v1.0.1 (2026-12-28) — AI Routing Hardening, Automated GitHub Versioning & Agent Handoff
- **Fixed `isMissingBackendResponse` gateway bug (`src/lib/marketData/clientMarketRouter.ts`)**:
  - Guarded the `text/html` static-SPA heuristic with `res.status >= 200 && res.status < 400` so `5xx` HTML proxy errors (`502`/`504`) are never misclassified as missing static hosts and always report the real HTTP gateway status.
- **Built Universal Client AI Router (`src/lib/clientAiRouter.ts`)**:
  - Routes `/api/ai/chat`, `/api/ai/coach`, `/api/ai/scout-brief`, and `/api/strategy/parse-document` through Express first, with automatic primary→backup key failover notification (`notifyFailoverFromResponse`).
  - Falls back cleanly to direct CORS-capable browser AI providers (`GEMINI`, `OPENAI`, `OPENROUTER`, `DEEPSEEK`, `GROQ`, `ANTHROPIC`, `CUSTOM`) on static hosts (GitHub Pages) when `/api/*` returns `404`/`405` or `2xx` SPA HTML.
  - Explicitly detects and explains browser CORS restrictions for `NVIDIA NIM` when invoked on a static host without an Express backend or CORS proxy.
- **NVIDIA NIM & Reasoning Model Fixes (`src/lib/server/app.ts`, `src/lib/server/security.ts`, `src/lib/config/defaults.ts`)**:
  - Added `nvidia/nemotron-3.5-decision-8b` to NVIDIA recommended models.
  - Added `testConnection?: boolean` fast path on `/api/ai/chat` (`Reply with OK.`, minimal prompt, `maxTokens: 1024`, search off) to avoid proxy timeouts during Settings **Test Connection**.
  - Added `stream: false`, safe text→JSON parsing, HTTP-200 `{ error }` detection, and `choiceMsg.reasoning` / `reasoning_content` / `choices[0].text` / `<think>` fallback extraction on OpenAI-compatible AI calls.
  - Enabled backup key failover directly inside `/api/secrets/ai/test` and forwarded `backupApiKey` reliably inside `TradingContext.tsx` cloud draft payloads and secret change detection.
- **Automated Version Bumping & App Version Display**:
  - Created `scripts/bump-version.mjs` (bumps `package.json` + `package-lock.json` root and `packages[""]` atomically; respects `[major]`/`[minor]`/`feat:` commit hints, defaulting to `patch`).
  - Updated `.github/workflows/ci-deploy.yml` with a `bump_version` job (`[skip ci]` commit guard to avoid infinite loops) before `ci` and `deploy`.
  - Synchronized `package-lock.json` (`npm install --package-lock-only`) so `npm ci` passes cleanly.
  - Injected `__ODIN_APP_VERSION__` in `vite.config.ts` → `src/lib/version.ts`, rendered in Footer (`src/App.tsx`), Settings header (`src/components/SettingsView.tsx`), and `/healthz` + `/api/healthz` (`src/lib/server/app.ts`).
  - Added tests in `src/lib/__tests__/clientAiRouterAndNvidia.test.tsx`, `src/lib/server/__tests__/routingAndMarketFixes.test.ts`, and `src/lib/__tests__/versionBump.test.ts`.

### Earlier Completed Milestones (v1.0.0)
- **TradingView & Scout Chart Markups (`src/lib/charting/tradeMarkups.ts`, `src/lib/detectors/structure.ts`, `TradingViewWidget.tsx`, `ScoutAgentView.tsx`, `BacktestingView.tsx`)**:
  - Implemented pivot-based Order Blocks, FVG & iFVG detection, `HH`/`HL`/`LH`/`LL` swing structure labeling, Fibonacci retracement + HTF Premium/Discount zones, and nearby Liquidity zone markups rendered on TradingView & Lightweight Charts when viewing Scout setups or Backtest replays.
- **Multi-Key Failover & Per-User Secret Storage (`src/lib/keyFailover.ts`, `src/lib/userSecretDb.ts`, `src/lib/localVault.ts`, `IntegrationsSection.tsx`)**:
  - Per-user encrypted storage of primary + backup API keys in Supabase (`user_secrets`) / Postgres server vault / WebCrypto local vault, plus automatic 429/quota rollover and Notification Center alerts.
- **Self-Contained Upgrades & Cross-Platform Widgets (`public/sw-widgets.js`, `WidgetsSection.tsx`, `WidgetStandaloneView.tsx`, `chunkRecovery.ts`)**:
  - Added `lightweight-charts` dual view, `@tanstack/react-virtual` for Journal & Screener tables, strict Zod schema validation for Supabase reads, server alert evaluation loop, stale lazy-chunk recovery on deploy, and configurable Android/Windows PWA widgets.

---

## 3. Errors Encountered, Root Causes & Verified Fixes

| Error / Symptom | Root Cause | Permanent Fix | Reference Files |
|---|---|---|---|
| `npm ci` failed in GitHub Actions with `EUSAGE` missing packages | `package.json` was edited without regenerating `package-lock.json` (`lightweight-charts`, `@tanstack/react-virtual`, later `@sentry/*`). | Always update `package-lock.json` when packages or versions change (`npm install --package-lock-only` or `scripts/bump-version.mjs`), and verify with `npm ci --dry-run`. | `package.json`, `package-lock.json`, `scripts/bump-version.mjs` |
| Groq / AI keys failing & resetting between logins | Missing full client/server key routing parity across providers; `backupApiKey` not always forwarded in `buildCloudDraftPayload` / `hasNewSecretInput`; DB persistence needed per user. | Persist encrypted credentials per user in `user_secrets` + server vault; forward both primary & backup keys consistently and emit header-driven failover notices. | `src/lib/userSecretDb.ts`, `src/context/TradingContext.tsx`, `src/lib/keyFailover.ts` |
| NVIDIA NIM (`nvidia/nemotron-3.5-decision-8b`) Test Connection returned `"Connection failed. Check API Key and model."` | Three compounding issues: (1) non-JSON HTTP responses fell through to generic error message; (2) full ICT prompt + `max_tokens: 4096` caused slow reasoning models to exceed proxy timeouts; (3) OpenAI-compatible reasoning models can return text inside `reasoning` / `reasoning_content` / `<think>` or HTTP-200 error objects; (4) `integrate.api.nvidia.com` blocks direct browser CORS when running on GitHub Pages without Express backend. | Built `clientAiRouter.ts` with explicit HTTP/CORS error reporting; added `/api/ai/chat` `testConnection: true` fast path; extracted `reasoning`/`reasoning_content` & HTTP-200 `{ error }`; wired backup key failover into `/api/secrets/ai/test`. | `src/lib/clientAiRouter.ts`, `src/lib/server/app.ts`, `src/context/TradingContext.tsx`, `src/lib/server/security.ts` |
| HTTP `504 Gateway Timeout` HTML triggered direct static-host fallback | `isMissingBackendResponse()` checked `contentType.includes('text/html')` without checking status code range, treating `504 text/html` the same as a `200 text/html` SPA fallback. | Restricted the `text/html` heuristic in `isMissingBackendResponse()` to `res.status >= 200 && res.status < 400` (while keeping explicit `404`/`405` fallback). | `src/lib/marketData/clientMarketRouter.ts`, `src/lib/__tests__/clientAiRouterAndNvidia.test.tsx` |
| TypeScript error in `ScoutAgentView.tsx` (`string` vs `ScoutAiBrief`) | `directFallback.buildResponseData` returned `{ brief: string }` instead of `{ brief: ScoutAiBrief }` expected by `ScoutAlert.aiBrief`. | Imported `ScoutAiBrief` and `extractJsonFromAiTextClient` to return a structured `ScoutAiBrief` object in direct fallback mode. | `src/components/ScoutAgentView.tsx` |
| Stale JS dynamic-import chunk errors after new GitHub Pages deploys | Open browser tabs held old chunk hashes after a new deploy replaced `dist/`. | Added `retryLazyImport` wrapper in `src/lib/chunkRecovery.ts` with single-reload guard and user-safe recovery UI in `ErrorBoundary.tsx`. | `src/lib/chunkRecovery.ts`, `src/components/ErrorBoundary.tsx`, `src/App.tsx` |
| GitHub Actions `npx vitest run --coverage` failed (`74.19%` statements < `75%` threshold) & Vite native config warning | Newly added `clientAiRouter.ts` (`54.6%`) and `ScoutMarkupCanvas.tsx` (`14.2%`, due to unmocked `getContext('2d')` in jsdom) lowered global statement coverage below `75%`. Also `vitest.config.ts` imported `./vite.config` without `.ts` extension. | Expanded `clientAiRouterAndNvidia.test.tsx`, `chunkRecovery.test.tsx`, and created `scoutMarkupCanvas.test.tsx` (with clean 2D canvas mock + RTL `cleanup()`), raising coverage to `75.88%` statements / `78.11%` lines (71 files, 438 tests). Updated `vitest.config.ts` import to `./vite.config.ts`. | `vitest.config.ts`, `src/lib/__tests__/clientAiRouterAndNvidia.test.tsx`, `src/lib/__tests__/scoutMarkupCanvas.test.tsx`, `src/lib/__tests__/chunkRecovery.test.tsx` |

---

## 4. Architecture & Security Invariants (Do Not Break)

1. **Zero Secrets in Source or `VITE_*`**: Never embed API keys or server secrets in client bundles or commit `.env`. Public runtime config for Supabase comes from `/api/public-config` (full-stack) or workflow-injected `__ODIN_STATIC_PUBLIC_CONFIG__` (GitHub Pages).
2. **SSRF & URL Validation**: All outbound server HTTP fetches in `src/lib/server/app.ts` must continue passing through `safeFetch` / `validateSafeUrl` (`src/lib/server/safeFetch.ts`) and `validateAiBaseUrl` (`src/lib/server/security.ts`). Keep CSP strict.
3. **Coverage Thresholds (`vitest.config.ts`)**: Enforced minimum `75%` statements/lines globally and `90%` on `src/lib/backtest/engine.ts` and `src/lib/riskGate.ts`.
4. **Static vs. Full-Stack Parity**:
   - GitHub Pages serves static assets only (no Express `/api/*` server). Any feature expected to work on GitHub Pages must support client-side fallback (e.g., `clientMarketRouter.ts` for TwelveData, `clientAiRouter.ts` for CORS-enabled AI providers) OR display a clear, non-misleading diagnostic explaining when Node/Docker (`server.ts`) is required (e.g., OANDA v20, NVIDIA NIM, Anthropic direct without proxy).

### Mandatory Verification Commands Before Finishing Any Change
```bash
npx tsc --noEmit          # Zero TypeScript errors
npx vitest run            # All unit & integration tests pass (use --coverage in CI)
npm run build             # Production Vite bundle succeeds
npm ci --dry-run          # Verify package.json & package-lock.json are in sync
```

---

## 5. Suggestions & Recommended Next Improvements

1. **Per-Key Cooldown / Active Key Telemetry Indicator**:
   - Currently failover happens per-request (primary → backup). Caching a short-lived rate-limit cooldown timestamp per provider in memory (and showing a subtle `"Backup key active"` indicator in Settings / Header) will avoid wasting a doomed primary request on every call while a minute/monthly quota is exhausted.
2. **Lightweight Companion Proxy Option for Static GitHub Pages Users**:
   - Since `NVIDIA NIM` and `OANDA v20` block browser CORS on GitHub Pages, consider adding a ready-to-deploy 1-file Cloudflare Worker / Deno Deploy CORS relay template in `docs/` or `scripts/` that users can paste into **Custom Base URL** if they deploy the frontend on GitHub Pages without Cloud Run/Docker.
3. **Backtest Engine Open Enhancements (carried over from `SYSTEM_STATE_RECORD.md`)**:
   - Complete prop-firm `trailingDrawdown`, `profitTargetUSD`, and `minTradingDays` full state-machine enforcement.
   - Implement true intrabar `lowerTimeframe` candle resolution for `stopFirst`/`targetFirst` conflict resolution when LTF series are provided.
4. **Playwright Smoke E2E in CI**:
   - Add headless browser smoke checks covering Settings → Integrations UI, Scout → View Chart TradingView markup container, and PWA manifest/widget rendering.
5. **Agent Maintenance Reminder**:
   - Whenever you resolve a bug, add a feature, or discover a new user preference, update **Sections 1–3 & 5** of this `AGENTS.md` (and bump `src/lib/version.ts` fallback only if needed—`APP_VERSION` auto-reads `package.json` at build/test time).
