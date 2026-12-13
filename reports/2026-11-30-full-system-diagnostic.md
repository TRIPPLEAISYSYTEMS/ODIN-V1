# ODIN Trading System — Full System Audit & Diagnostic Report

**Generated:** 2026-11-30 04:58 PST (2026-11-30 12:58 UTC)  
**Scope:** Full end-to-end diagnostic across TypeScript compilation, Vitest suite & coverage thresholds, production Vite build, `npm` dependency audit, live `server.ts` HTTP endpoints & security headers, secrets/SSRF/auth hygiene, accessibility, module complexity, and documentation alignment.

---

## 1. Executive Health Summary

| Check | Result | Measured Output / Details |
|---|---|---|
| **TypeScript (`npx tsc --noEmit`)** | PASS | Exit `0` (0 diagnostics) |
| **Test Suite (`npx vitest run --coverage`)** | PASS | **38 test files passed (38)**, **265 tests passed (265)** |
| **Overall Coverage (`v8`)** | PASS (Thin Margin) | Statements **75.08%** (CI gate `75%`), Lines **77.01%** (CI gate `75%`), Functions `64.33%`, Branches `62.62%` |
| **Critical Module Coverage** | PASS | `engine.ts`: **90.10%** stmts / **92.68%** lines (`100%` fn); `riskGate.ts`: **98.26%** stmts / **98.05%** lines (`100%` fn) |
| **Production Build (`npm run build`)** | PASS (Chunk Warning) | Built `1,872` modules in `1.41s`; main chunk `dist/assets/index-BebkONrM.js` = **711.69 kB** (gzip `177.82 kB`) |
| **Dependency Security (`npm audit --audit-level=high`)** | PASS | `found 0 vulnerabilities`; `npm ci --dry-run` exits `0` |
| **Live Production Server Probe (`server.ts`)** | PASS | `/healthz` `200 OK`, `/api/public-config` `200 OK` (`no-store`), `/api/secrets` `501` (local mode), `/api/market/quotes` `503` (unconfigured feed), `/` `200 OK` |
| **Manifest Integrity (`sha256sum -c`)** | PASS | Phases 5 & 6 manifests verify `OK` across all 23 tracked files |

---

## 2. Subsystem Audit Matrix

### A. Quantitative Backtest Engine & Analytics (`src/lib/backtest/`, `src/lib/indicators/`, `src/lib/detectors/`)
- **Status**: **Healthy & Verified**
- Deterministic event-driven simulation over historical OHLCV candles with `cyrb53` + FNV-1a reproducibility fingerprints, Web Worker execution (`backtest.worker.ts`) with progress and cancellation, `O(1)` candle indexing, and strict capability validation (`validateStrictStrategy.ts`).
- Verified support for non-USD quote conversion (`conversionCandlesBySymbol`), USD spread/commission/slippage accounting, `lowerTimeframe` conflict replay, full prop-firm state machine (`IN_PROGRESS`, `PASSED`, `FAILED_DAILY_LOSS`, `FAILED_MAX_DRAWDOWN`, forced `PROP_BREACH` closes), causal `htfTrend`, CSV `newsFilter`, causal `liquiditySweep`, `orderBlock`, `structure` SL, `trailingStop`, Sharpe/Sortino, seeded Monte Carlo, Walk-Forward sweeps, real-candle replay, and `backtest_runs` LWW sync.
- Known explicit design limit: breakout stop orders (`orderType: 'stop'`) remain rejected by `validateStrictStrategy.ts`.

### B. Risk Discipline, Cash-Flow Ledger & Journal (`src/lib/riskGate.ts`, `src/lib/ledger.ts`, `src/lib/importExport.ts`)
- **Status**: **Healthy & Verified**
- Pure outside-updater trade mutations (`updateTrade`, `autoLogTradeOutcome`), synchronous ref-backed `addTrade` gate checks, overdraft withdrawal blocking, manual adjustment ledger transactions, static/trailing prop drawdown gates, non-empty `gateOverrides` audit trail, dated calendar `newsBlackoutGate`, deterministic 4-rule objective compliance derivation in `TradeModal.tsx`, and Merge/Replace JSON import with secret scrubbing.
- `riskGate.ts` maintains **98.26%** statement / **98.05%** line coverage.

### C. Express API Server, Security & Secrets Architecture (`src/lib/server/`)
- **Status**: **Hardened & Verified**
- **SSRF Closure (`safeFetch.ts`)**: `net.BlockList` IPv4/IPv6/CGNAT/loopback/link-local/IPv4-mapped/non-canonical IP blocking, single DNS lookup with pinned-IP socket connection + SNI preservation, manual redirect validation (`<= 3` hops), `AbortController` timeouts, streaming byte limits, and secret/JWT/HTML error redaction (`redactSecrets`, `sanitizeSnippet`). Zero raw `fetch(` calls exist in `src/lib/server/`.
- **Auth, Rate Limiting & CSP (`app.ts`)**: Configurable `TRUST_PROXY_HOPS` (default `0`), mandatory Bearer auth in Cloud mode, loopback-only guard in Local mode regardless of `NODE_ENV`, per-`user.id` rate-limit keys, per-user/IP AI concurrency guard + `AbortController` timeouts (`504`), per-route body limits, and live-verified Helmet CSP + security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`).
- **Vault & Runtime Config (`vault.ts`, `supabase.ts`, `localVault.ts`, `defaults.ts`)**:
  - Zero `VITE_*` secret reads, zero hardcoded API keys or `.run.app` literals, zero deprecated Gemini models, and zero `console.*` calls in `src/lib/server/`.
  - Browser Supabase client initializes lazily at runtime via `GET /api/public-config` or user Settings override.
  - Cloud Secrets Vault (`AES-256-GCM`, `ODIN_MASTER_KEY`, RLS + `user_secrets_public`) never echoes plaintext secrets after saving (`Configured ••••xxxx` metadata only). Local mode uses volatile memory or opt-in PBKDF2-SHA256 + AES-GCM encrypted `odin_local_vault_v1`.

### D. Live HTTP Endpoint Probe (`NODE_ENV=production tsx server.ts`, No Env Keys)
- `GET /healthz` → `200 OK` (`{"status":"ok","timestamp":"2026-11-30T12:57:47.713Z"}`) + full Helmet CSP/security headers
- `GET /api/public-config` → `200 OK`, `Cache-Control: no-store`, `RateLimit-Limit: 100`
- `GET /api/secrets` (local mode) → `501` (`"Server secrets vault requires Cloud mode (Supabase auth + ODIN_MASTER_KEY). Local mode uses client WebCrypto storage."`)
- `GET /api/market/quotes?symbols=EUR/USD` (unconfigured) → `503` (`"No market data provider configured. Configure Market Data API Key in Settings."`)
- `GET /` → `200 OK` (`1558` bytes)

### E. UI Accessibility, Error Handling & Media Storage
- `93` `aria-label` attributes present across `src/`.
- `0` uses of `window.alert(...)`, `window.confirm(...)`, or `window.open(...)`; destructive confirmations use accessible `ConfirmDialog.tsx`.
- Top-level `ErrorBoundary` wraps `TradingProvider` in `src/App.tsx`; view chunks lazy-load via `React.lazy` + `Suspense`.

---

## 3. Active Issues, Risks & Recommendations

### 1. High Priority — Stale Top-Level Documentation (`ODIN_OVERVIEW.md`, `SYSTEM_STATE_RECORD.md`)
- **Finding**: Both files remain frozen at the `2026-11-15` pre-v7 snapshot and actively contradict `FEATURES.md`, `src/`, and passing tests:
  - `ODIN_OVERVIEW.md` (`:19, :20, :38-39, :49, :78, :91`) claims total/trailing drawdown gates, `liquiditySweep`, `trailingStop`, `profitTargetUSD`, `minTradingDays`, and `PROP_BREACH` force-closes are unimplemented.
  - `SYSTEM_STATE_RECORD.md` (`:3-8, :15-17, :21, :24, :30`) cites `19 files / 117 tests` (`70.17%` stmts) and lists fixed v7 bugs (`lowerTimeframe` fallback, non-USD spread conversion, `trust proxy = 1`, 5,000-bar cap, ephemeral cache) as open issues.
- **Recommendation**: Update `ODIN_OVERVIEW.md` and `SYSTEM_STATE_RECORD.md` to match the verified 2026-11-30 codebase and test metrics (`38 files / 265 tests`, `75.08%` stmts / `77.01%` lines).

### 2. High Priority — Razor-Thin CI Coverage Margins
- **Finding**: `vitest.config.ts` enforces CI failure below `75%` overall statements/lines and `90%` statements/lines on `engine.ts` and `riskGate.ts`:
  - Overall Statements = **75.08%** (`+0.08%` above threshold)
  - `engine.ts` Statements = **90.10%** (`+0.10%` above threshold)
- **Lowest-Covered Active Modules**:
  - `src/components/backtest/StrategyDefinitionEditor.tsx`: `43.85%` stmts / `43.80%` lines
  - `src/components/UltimateMultiChartWorkspace.tsx`: `44.36%` stmts / `49.60%` lines
  - `src/lib/backtest/backtest.worker.ts`: `57.14%` stmts / `57.14%` lines
  - `src/components/settings/IntegrationsSection.tsx`: `57.18%` stmts / `58.99%` lines
  - `src/lib/backtest/backtestSync.ts`: `62.16%` stmts / `61.76%` lines
  - `src/lib/backtest/workerClient.ts`: `62.62%` stmts / `65.26%` lines
  - `src/lib/instruments/useInstruments.ts`: `66.10%` stmts / `69.23%` lines
  - `src/lib/localVault.ts`: `69.12%` stmts / `70.00%` lines
  - `src/context/TradingContext.tsx`: `69.76%` stmts / `73.39%` lines
- **Recommendation**: Add targeted unit tests for `localVault.ts` error/passphrase paths, `backtestSync.ts`, `IntegrationsSection.tsx` handlers, and `engine.ts` trailing/breach edge branches to raise buffers comfortably above `78%` overall and `92%+` on `engine.ts`.

### 3. Medium Priority — Monolithic File Size & Responsibility Concentration
- **Finding**: Four files total **7,804 lines**:
  - `src/context/TradingContext.tsx` (`2,558` lines)
  - `src/lib/server/app.ts` (`1,938` lines)
  - `src/components/settings/IntegrationsSection.tsx` (`1,701` lines)
  - `src/lib/backtest/engine.ts` (`1,607` lines)
- **Recommendation**: Split `src/lib/server/app.ts` into Express routers (`routes/secrets.ts`, `routes/ai.ts`, `routes/market.ts`, `routes/alerts.ts`, `routes/calendar.ts`) and extract modular sub-cards from `IntegrationsSection.tsx` and cloud/vault slices from `TradingContext.tsx`.

### 4. Medium Priority — Production Main Chunk Warning & Vitest Config Warning
- **Finding**:
  - `dist/assets/index-BebkONrM.js` is **711.69 kB** (`177.82 kB` gzip) and `TradingContext` chunk is **423.90 kB** (`119.33 kB` gzip), triggering Vite's >500 kB chunk warning.
  - `vitest.config.ts:2` imports `'./vite.config'` without `.ts`, producing a `configLoader: 'native'` deprecation warning on every Vitest run.
- **Recommendation**: Update `vitest.config.ts:2` to `'./vite.config.ts'` (or inline Vite config) and configure `build.rolldownOptions.output.manualChunks` / code-splitting for `recharts` / `@supabase/supabase-js` / Lucide icons to clear the >500 kB warning.

### 5. Low Priority — Minor Dead Wrapper & Operational Notes
- `src/components/AiBacktestingStudio.tsx` (`12` lines) is unreferenced in `src/` and can be removed cleanly.
- `DiskMonthCandleCache` writes to `os.tmpdir()/odin-market-cache` unless `ODIN_CANDLE_CACHE_DIR` is mounted to persistent storage in containerized deployments.
