# ODIN Trading System — Full System Diagnostic Report
**Generated:** 2026-11-15 01:10:56 -08:00 (2026-11-15 09:10:56 UTC)  
**Scope:** End-to-end audit of Original Build Specs vs. Implemented Features, Fixed Defects, Broken/Incomplete Subsystems, Architectural Weaknesses, Improvement Recommendations, and Phased Next Steps.  
**Verification Baseline:** `tsc --noEmit` (clean), `vitest run --coverage` (`19 files / 117 tests passing`, `70.17%` stmts, `72.25%` lines, `85.63%` lines in `engine.ts`), `vite build` (clean, main chunk `980.89 kB` in AI Studio container / `714.25 kB` in reference sandbox), `npm ci --dry-run` (exit 0).

---

## 1. Original Build Specifications vs. Actual Product Architecture

The original blueprint (`public/assets/aistudio/trading-strategy-spec_f3e58053.md`) and app manifest (`metadata.json`) specified an **ICT / Smart Money Concepts (SMC) quantitative execution, risk-discipline, and backtesting platform** with:

| Original Spec Requirement | Planned Behavior | Actual State in Codebase |
|---|---|---|
| **Strategy Thesis & Rules (§1, §3–§6)** | HTF (4H) bias, MTF (1H/15m) POI marking (`FVG`, `IFVG`, `OB`, `S.Z/D.Z`, `Liquidity Pools`, `Flip Zone / Breaker`), LTF (1m/5m) liquidity sweep + MSS confirmation | **Partially Built**: Detectors exist in `src/lib/detectors/index.ts`; backtest engine executes FVG, MSS, and RSI only (`validateStrictStrategy.ts:13`). No HTF/MTF multi-timeframe wiring, no OB/IFVG/Flip Zone engine execution, no real sweep engine integration. |
| **Hard Risk & Trade Management (§2)** | Fixed 0.5%–1% risk per trade, max 5 trades/day, max 3 losses/day, hold per plan, post-trade review | **Partially Built / Buggy**: `src/lib/riskGate.ts` checks daily trade/loss limits, risk % (`0.25%–2.0%`), min R:R, breached prop status, and >7d backdating. However, same-tick stale state (`TradingContext.tsx`) lets 5 losses bypass the cap of 3, and there is no total/trailing drawdown gate or override audit trail. |
| **Kill Zone / Session Filter (§7)** | 06:00–09:00 UTC (Nairobi 09:00–12:00 EAT) active scanner window | **Partially Built**: Kill zone bar and settings exist; backtest engine supports session UTC filters, but live trade logging never auto-assigns `session` from entry time, and `timezone` / `rolloverHourUTC` settings are unused. |
| **News Blackout Filter (§8)** | High-impact ("red folder") events per currency (`USD, EUR, GBP, JPY, CAD, AUD`), ±15m standard / ±60m major (`NFP, FOMC, CPI`) blackout, flatten open trades before blackout | **Stubbed / Simulated**: `src/data/newsEvents.ts` holds 12 dateless static sample events that repeat daily (`timeUTC` only, no dates). `riskGate.ts` has no news gate, and `engine.ts` has no CSV historical news filter. |
| **RR & Setup Builder (§9)** | Minimum 1:2 RR, structural stop beyond POI invalidation, target at liquidity/structure | **Partially Built**: `riskGate.ts` enforces min RR (`strategy?.minTargetRR || 2.0`), while backtest engine only supports `atr` and `pips` stops and `rMultiple` / `pips` targets (`validateStrictStrategy.ts:15-16`). |
| **Pairs (§10)** | `EUR/USD`, `GBP/USD`, `USD/JPY`, `USD/CAD`, `AUD/USD` (plus Metals/Custom) | **Built**: Unified `InstrumentRegistry` (`src/lib/instruments/registry.ts`) persisted to IndexedDB with editable instrument specs (`PairManager.tsx`, `EditInstrumentModal.tsx`). |
| **Stack Architecture (§12)** | Original spec suggested Python + MT5 + `smartmoneyconcepts` + SQLite + Telegram | **Pivoted to Web Stack**: Rebuilt as React 19 + TypeScript + Vite SPA + Express (`server.ts`) + IndexedDB (`src/lib/db.ts`) + optional Supabase PostgreSQL (`supabase/migrations/20261025_initial_schema.sql`). |

---

## 2. Built & Verified Features (Working Core)

1. **Deterministic Candle Backtest Core (`src/lib/backtest/engine.ts`)**
   - Event-driven simulation over historical OHLCV `Candle[]` arrays (`candlesBySymbol`). Zero LLM trade invention.
   - **Strict Capability Validator (`src/lib/backtest/validateStrictStrategy.ts`)**: Explicitly rejects unsupported entry rules, indicators, order types, stop/TP types, and management rules before running.
   - **Deterministic Fingerprinting (`src/lib/backtest/hash.ts` & `engine.ts:107-127`)**: Chained 53-bit `cyrb53` candle hash + 32-bit FNV-1a run hash (`runHash`); verified order-sensitive and reproducible (`hash.test.ts`, `engineInvariants.test.ts`).
   - **Verified Fill & Exit Mechanics**: Entry-bar SL/TP checks, gap-open fills, `fvgMidpoint` limit fills (ask for buys, bid for sells, zero slippage, expiry tracking, max 1 pending limit order per instrument, no same-bar TP credit on limit fill bar), `moveToBreakeven`, `partialClose` (multi-row split with lot-step flooring and proportional costs), and `timeStop` (`engineFixtures.test.ts`, `limitFills.test.ts`).
   - **Per-Position Statistics (`engine.ts`, `positionStats.test.ts`)**: Shared `positionId` per position; win rate, trade count, profit factor, and expectancy count positions once rather than splitting partial-close rows.
   - **Position-Level Journal Export (`src/lib/backtest/journalExport.ts`, `BacktestingView.tsx`)**: Merges partial-close rows by `positionId`, preserves `initialStopPrice` so `projectedRR` never divides by zero after breakeven, and determines `WIN`/`LOSS`/`BREAKEVEN` strictly by net USD P&L (`journalExport.test.ts`).

2. **Pure Math Indicators & Non-Lookahead Detectors (`src/lib/indicators/`, `src/lib/detectors/`)**
   - Indicators: `SMA`, `EMA`, `WMA`, `Wilder RSI` (matches StockCharts reference 70.53 / 66.32), `MACD`, `Bollinger Bands`, `Wilder ATR`, `Stochastic`, `Donchian`, `Supertrend`, `VWAP`.
   - Detectors: `detectSwings`, $O(N)$ `detectMarketStructureShift`, `detectFairValueGap`, `detectLiquiditySweep` with explicit `confirmationBarIndex` look-ahead protection (`detectors.test.ts`).

3. **Instrument Registry & Market Data Plumbing**
   - `InstrumentRegistry` (`src/lib/instruments/`) shared across Trade Modal, Rules Hub, Settings, Charts, Journal, and Backtest Lab with safe archive/restore rules.
   - CSV Importer (`src/lib/marketData/csvImporter.ts`) supporting MT5, Dukascopy, and TradingView formats + `DataQualityReport` (`qualityReport.ts`) calculating coverage %, weekend gaps, and missing bars.
   - TwelveData and OANDA proxy adapters (`src/lib/server/marketProvider.ts`) and `/api/strategy/translate` compiler (`server.ts:606`).

4. **Derived Ledger Calculation (`src/lib/ledger.ts`)**
   - `getAccountCurrentBalance` and `buildAccountEquitySeries` derive balance cleanly from `initialBalance + closedLivePnL + deposits - withdrawals`.

---

## 3. Recently Fixed Issues (Verified in Codebase)

- **Backtest Limit Fills & Entry-Bar Honesty**: Eliminated slippage on limit fills, stopped crediting TP on the limit fill bar while enforcing SL, and fixed entry-bar arming for BE/partial/timeStop.
- **Per-Position Backtest Stats & Journal Merging**: Partial-close rows share `positionId`; `buildJournalTrades` consolidates them into one journal entry with finite `projectedRR` via `initialStopPrice`.
- **Lockfile & Unrequested PWA/Electron Removal**: Removed unrequested `vite-plugin-pwa`, `pngjs`, Electron wrappers, and zoom-blocking viewport tags (`index.html`); `npm ci --dry-run` now exits 0.
- **Documentation Truth Pass (Phase 0)**: Corrected false claims across `ODIN_OVERVIEW.md`, `SYSTEM_STATE_RECORD.md`, `README.md`, and `FEATURES.md`, and created baseline SHA-256 manifest `reports/manifest-2026-11-15-v7-phase-0.sha256`.

---

## 4. Broken Features & Critical Bugs (Active Defects)

### A. Critical Engine & Money Math Defects
1. **Spread Cost Charged in Quote Currency as USD (`engine.ts:320`) — CRITICAL**
   - `const spreadCostUSD = costs.spreadPips * inst.pipSize * inst.contractSize * closedLots;`
   - Example: On `USD/JPY` with 1 pip spread (`0.01 * 100,000 = 1,000 JPY/lot`) and `7.52` lots, `costsUSD` is calculated as `$7,520` instead of `spreadPips * pipValueUSD * lots` (`~$50.03`), flipping winning non-USD-quote trades into massive fake losses.
2. **Cross-Pair Pip Conversion Error (`engine.ts:90-102`) — HIGH**
   - `calculatePipValueUSD` divides `contractSize * pipSize` by the pair's own price instead of an explicit USD conversion pair (`USD/Q` or `Q/USD`). Fails for `GBP/JPY` (`5.263` vs `6.667` at `USDJPY=150`), `EUR/GBP` (`11.765` vs `12.70` at `GBPUSD=1.27`), and `EUR/CAD` (`6.667` vs `7.353` at `USDCAD=1.36`).
3. **Incomplete Prop Mode State Machine (`engine.ts:377-388`) — HIGH**
   - Ignores `propMode.trailingDrawdown`, `profitTargetUSD`, and `minTradingDays`.
   - `propPass` only means "no breach" (never `PASSED`), and breaches do **not** close open positions across instruments (`PROP_BREACH` never force-closes open exposure).
4. **Silent `lowerTimeframe` Fallback (`engine.ts:432`) & Per-Instrument `maxTradesPerDay` (`engine.ts:676`) — MEDIUM**
   - `sameBarResolution: 'lowerTimeframe'` silently executes `stopFirst` because `ltfCandlesBySymbol` replay is unimplemented.
   - `maxTradesPerDay` counts per instrument rather than across the whole account per UTC day.

### B. State Management, Balance & Risk Gate Defects
1. **`autoLogTradeOutcome` Returns `null` & Skips Cloud Write (`TradingContext.tsx:960-1015`) — HIGH**
   - Computes `resolvedTrade` inside React's lazy `setTrades((prev) => ...)` updater; outside the updater `resolvedTrade` is still `null`, causing the function to return `null` and skip the Supabase `update` call.
2. **Overdraft Withdrawals & Ignored Balance Edits (`TradingContext.tsx:427-490`) — HIGH**
   - `withdrawCash` writes arbitrary withdrawal transactions without validating against derived balance (allowing e.g. `$500,000` withdrawal from `$61,000` -> `-$439,000` equity).
   - `updateAccount` updates stored `currentBalance`, which `getAccountCurrentBalance` ignores because derived balance only sums `initialBalance + closedPnL + transactions`.
3. **Stale State in Same-Tick `addTrade` Gate Checks & Missing Gates (`TradingContext.tsx`, `riskGate.ts`) — HIGH/MEDIUM**
   - Calling `addTrade` multiple times in a single tick checks `evaluateGates` against a stale `trades` closure, bypassing `maxDailyLosses` and `maxDailyTrades`.
   - `riskGate.ts` lacks total drawdown, trailing drawdown, news blackout hooks, and an explicit override audit path (`gateOverrides`).
   - Import (`importExport.ts` / UI) is replace-only with no merge/preview option.

### C. Cloud Schema & Sync Breakages (`supabase/migrations/20261025_initial_schema.sql`, `tradeMappers.ts`, `TradingContext.tsx`)
1. **Broken `user_settings` Upsert (`TradingContext.tsx:533-543`) — HIGH**
   - Client upserts `default_risk_percent`, `max_daily_losses`, `max_daily_trades`, `active_pairs`, none of which exist in `public.user_settings` (which only has `custom_pairs`, `default_account_id`, `theme`, `news_blackout_alerts`). Every settings sync fails at PostgreSQL level.
2. **Broken `trades` Schema Constraints (`20261025_initial_schema.sql:65-81`, `tradeMappers.ts:12-13,51`) — HIGH**
   - `poi_type` CHECK constraint omits `'Liquidity Pool'` (which exists in `POIType` union in `src/types/trade.ts:22`).
   - `account_id` and `strategy_id` are `UUID` foreign keys, while app IDs are text strings (`acc-demo-primary`, `strat-...`), causing `tradeToDbRecord` to nullify them (`null`) and `dbRecordToTrade` to fall back to `'acc-demo-primary'`.
   - Missing `user_instruments` and `backtest_runs` Supabase tables; `accountEquity`, `source`, and overrides are dropped on sync.

### D. Market Data Layer, Server & Security Flaws (`server.ts`, `marketProvider.ts`)
1. **Provider 5,000-Bar Silent Truncation & Ephemeral Cache (`marketProvider.ts:15-16,58`) — HIGH/MEDIUM**
   - No pagination across multi-month ranges (silently capped at 5,000 bars); server cache is 5-minute in-memory only; no IndexedDB candle cache; `resampleCandles` is unused (`htfTrend` filter unsupported).
2. **Proxy & Endpoint Hardening Gaps (`server.ts:30,194,242,426,536`) — HIGH/MEDIUM**
   - `app.set('trust proxy', 1)` is hardcoded (clients can spoof `X-Forwarded-For` if directly exposed without reverse proxy).
   - Hardcoded stale AI model IDs (`claude-3-5-sonnet-20241022`, `anthropic/claude-3.5-sonnet`).
   - `/api/news/verify-source` compares hostnames against Gemini grounding URIs (which are Google redirect URLs), causing verification mismatches.
   - `/api/market/*` routes lack strict Zod input validation / range caps, and server API key fallback is implicit.

### E. Simulated / Unfinished UI Features
1. **Simulated Candles in Chart View (`UltimateChartCanvas.tsx:16`) — HIGH**: Draws synthetic candles from `marketDataGenerator.ts` rather than real Phase 4 market data.
2. **Non-Functional Alerts (`AlertAndWebhookCenter.tsx:53,63,130,150,225`) — HIGH**: `isTriggered` is hardcoded `false` everywhere (never evaluated); webhook test prints `'Simulated webhook logged (Local CORS restriction handled).'`.
3. **Static Dateless Calendar (`src/data/newsEvents.ts`) — HIGH**: 12 hardcoded events without dates that repeat every day.
4. **Trade Entry & Analytics Gaps (`TradeModal.tsx`, `BreakdownCharts`, `SettingsModal.tsx`/`SettingsView.tsx`) — MEDIUM**:
   - Manual/select-all compliance scoring instead of deriving objective rules (`inKillZone`, `minRRMet`, `fixedRiskSizing`) from data; `session` never auto-populated.
   - Two overlapping Settings UIs (`SettingsModal.tsx` at 827 lines + `SettingsView.tsx` at 1,238 lines = **2,065 lines**).
   - `0` `aria-label` attributes across all of `src/` (`grep -rn "aria-label" src/ | wc -l` = `0`), and screenshots are stored as base64 in `localStorage` (quota exhaustion risk).

---

## 5. System Weaknesses (Architectural & Operational)

| Area | Weakness | Risk / Impact |
|---|---|---|
| **Performance / Threading** | Backtest engine runs synchronously on the main browser thread (`engine.ts`) | Multi-year 1m simulations freeze the UI; no progress bar or cancellation. |
| **Bundle & Code Health** | `index-*.js` main chunk is large (`980.89 kB` in container / `714.25 kB` in sandbox); duplicate Settings components | Slower initial load; maintenance drift between modal and full-page settings. |
| **Storage Architecture** | Base64 trade screenshots in `localStorage` alongside IndexedDB stores | Exceeding ~5–10 MB `localStorage` quota silently drops writes. |
| **CI & Containerization** | `.github/workflows/ci.yml` has `npm ci \|\| npm install`, no coverage threshold enforcement, no `/healthz` smoke test; `Dockerfile` runs as `root` via `npx tsx` without `.dockerignore` | Coverage regressions pass CI; container runs unprivileged-unsafe and bundles dev tooling. |
| **Accessibility** | Zero `aria-label` attributes across UI; relies on native `window.confirm`/`alert` in places | Poor screen-reader and keyboard navigation support. |
| **Vite Config Warning** | `vite.config.ts` / Vitest native config loader logs `__dirname` deprecation warning | Noise in test/build logs. |

---

## 6. Suggestions for Improvement

1. **Unify Pure Domain Logic Outside React Updaters**: Move all balance mutations, cash-flow validation, trade updates, and risk-gate checks into pure, synchronously testable TypeScript functions/reducers before calling `setState` and async IDB/Supabase persistence.
2. **Isolate Quantitative Analytics in a Web Worker**: Offload `runDeterministicBacktest`, Monte Carlo resampling, and walk-forward sweeps to a dedicated Web Worker with chunked progress callbacks and `AbortController` cancellation.
3. **Adopt Strict Zero-Simulation UI Policy**: Replace `marketDataGenerator.ts` in `UltimateChartCanvas.tsx` with real cached market data (or explicitly disable/hide features that lack a live feed) and move screenshot blobs to IndexedDB/Supabase Storage.
4. **Consolidate Duplicate UI Surfaces**: Merge `SettingsModal.tsx` and `SettingsView.tsx` into a single shared settings module (`<SettingsPanel />`) rendered in either context.
5. **Enforce Schema Parity via Static CI Tests**: Add a Vitest test that parses `supabase/migrations/*.sql` against `tradeMappers.ts` and `src/types/trade.ts` so column or enum drift fails CI immediately.
6. **Split Heavy Bundles & Enforce Coverage Gates**: Lazy-load Recharts/charting heavy chunks, enforce Vitest coverage thresholds (`>= 90%` on `engine.ts` and `riskGate.ts`, `>= 75%` overall) in `.github/workflows/ci.yml`, and harden `Dockerfile` with a non-root user and `.dockerignore`.

---

## 7. Suggested Next Steps (Execution Roadmap)

The Phase 0 baseline (`reports/manifest-2026-11-15-v7-phase-0.sha256`) is verified and active. Recommended execution order follows the surgical **ODIN Master Fix Protocol (v7)**:

1. **Immediate Next Step — Phase 1 (Money & Gates)**:
   - Fix `autoLogTradeOutcome` / `updateTrade` purity & single Supabase write.
   - Block overdraft withdrawals, convert balance edits to adjustment transactions, and wire synchronous ref-backed `addTrade` gate checks.
   - Add total/trailing drawdown gates, `gateOverrides` audit log, and Merge/Replace import preview.
2. **Phase 2 (Engine Money Math — Highest Quant Priority)**:
   - Fix `A1` USD/JPY spread cost unit bug (`spreadPips * pipValueUSD * lots`).
   - Implement `A2` explicit `conversionCandlesBySymbol` cross-pair pip conversion with loud refusal on missing pairs.
   - Implement `A3` complete Prop Mode state machine (`PASSED`, `FAILED_DAILY_LOSS`, `FAILED_MAX_DRAWDOWN`, forced `PROP_BREACH` close), `A4` lower-timeframe bar replay, and `A5` account-wide `maxTradesPerDay`.
3. **Phase 3 (Server Security & News Verification)**:
   - Configurable `TRUST_PROXY_HOPS` (default `0`), env-driven AI model defaults, safe Gemini redirect URL resolution, explicit `ALLOW_SERVER_KEY_FALLBACK`, and Zod validation on `/api/market/*`.
4. **Phase 4 (Real Market Data Layer)**:
   - Paginated provider fetches (>5,000 bars), persistent monthly candle cache (server + IndexedDB), coverage gating, `htfTrend` resampler integration, and CSV historical news filter.
5. **Phase 5 (Cloud Schema & Sync Parity)**:
   - Additive Supabase migration fixing `user_settings`, `trades` (`poi_type`, `session`, `text` IDs), `user_instruments`, and `backtest_runs`, plus static SQL parity tests and `updatedAt` LWW merge.
6. **Phases 6–8 (Quant Lab Expansion, UI Honesty & Hardening)**:
   - Web Worker execution, Sharpe/Sortino/Monte Carlo/Walk-Forward, real liquidity sweep & OB detectors, elimination of simulated chart/alert/calendar stubs, IndexedDB screenshot storage, ARIA accessibility, non-root `Dockerfile`, and CI coverage thresholds.
