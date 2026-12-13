# ODIN Master Fix Protocol (v7) — Phase 0: Truth in Labeling & First Baseline
Date: 2026-11-15

## 1. Pre-op check

### Tripwire SHA-256 Hash Check
```text
$ sha256sum index.html vite.config.ts package.json package-lock.json FEATURES.md src/lib/backtest/engine.ts
b7c7c8d2b6ea09c213ec6382819804a82b3a8326d2d72305a1fbd61f458e565c  index.html
5fdf438a33f93947b0dd3817fdd43f13dbd1ce3806198123d2e13a12dd049757  vite.config.ts
036c96d25fbdff05768f5abcc146c7c1174b2f789dff33849d4a2b50dd95ac33  package.json
6f21cff9fc4cd29de66ba7b8562fbce6b921129dbc57ff1f71bc82dd5a469d09  package-lock.json
48a3bcaad6a0d7d42462e8599507512f9054713af9d1d31324cc200a61795db8  FEATURES.md
0179a5f9b87406fc9338dc3dc0f9b1bedf0fd79fe1654b89d2e2c988533b5434  src/lib/backtest/engine.ts
```
All 6 tripwire hashes matched the audited chart byte-for-byte.

### Pre-op Baseline Checks
- `npx tsc --noEmit`: exit 0 (clean)
- `npx vitest run --coverage`: 19 test files passed (19), 117 tests passed (117); overall Stmts 70.17%, Lines 72.25%; `src/lib/backtest/engine.ts` Lines 85.63%
- `npx vite build`: built in 1.37s; main chunk `dist/assets/index-DxLczAPl.js` `980.89 kB │ gzip: 263.90 kB`
- `npm ci --dry-run`: exit 0 (`added 93 packages, removed 7 packages, and changed 5 packages in 843ms`)
- Snapshot & scope guard initialized at `/tmp/odin7_before` and `/tmp/scope_check_v7.sh` (initial scope diff empty).

---

## 2. Commands and output

### `npx tsc --noEmit` & `npx vitest run --coverage` (Post-op)
```text
TSC_EXIT=0
 RUN  v5.1.0 /app/applet
      Coverage enabled with v8

 ✓ src/lib/__tests__/metrics.test.ts (3 tests) 155ms
 ✓ src/lib/backtest/__tests__/journalExport.test.ts (6 tests) 116ms
 ✓ src/components/__tests__/UltimateChartCanvas.test.tsx (1 test) 75ms
 ✓ src/lib/__tests__/mappers.test.ts (2 tests) 60ms
 ✓ src/lib/backtest/__tests__/engineInvariants.test.ts (11 tests) 32ms
 ✓ src/lib/backtest/__tests__/engineFixtures.test.ts (12 tests) 26ms
 ✓ src/lib/backtest/__tests__/engine.test.ts (6 tests) 23ms
 ✓ src/lib/backtest/__tests__/limitFills.test.ts (5 tests) 18ms
 ✓ src/lib/backtest/__tests__/hash.test.ts (5 tests) 17ms
 ✓ src/lib/backtest/__tests__/positionStats.test.ts (3 tests) 15ms
 ✓ src/lib/backtest/__tests__/fixtureSanity.test.ts (3 tests) 14ms
 ✓ src/lib/backtest/__tests__/validateStrategy.test.ts (5 tests) 9ms
 ✓ src/lib/indicators/__tests__/indicators.test.ts (10 tests) 11ms
 ✓ src/lib/server/__tests__/security.test.ts (6 tests) 9ms
 ✓ src/lib/backtest/__tests__/validateLimitPartial.test.ts (15 tests) 11ms
 ✓ src/lib/detectors/__tests__/detectors.test.ts (5 tests) 8ms
 ✓ src/lib/backtest/__tests__/validateStrictStrategy.test.ts (11 tests) 11ms
 ✓ src/lib/__tests__/riskGate.test.ts (4 tests) 8ms
 ✓ src/lib/instruments/__tests__/instruments.test.ts (4 tests) 11ms

 Test Files  19 passed (19)
      Tests  117 passed (117)
   Start at  09:00:50
   Duration  8.73s

File               | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
-------------------|---------|----------|---------|---------|-------------------
All files          |   70.17 |    62.88 |   67.78 |   72.25 |
 lib/backtest      |   86.27 |    72.74 |   93.93 |   89.78 |
  engine.ts        |   81.41 |    65.86 |   91.66 |   85.63 | ...31-742,754-756
VITEST_EXIT=0
```

### `npx vite build`, `npm ci --dry-run`, `cmp`, and Scope Check (Post-op)
```text
vite v8.3.5 building client environment for production...
transforming...
✓ 1859 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                              1.47 kB │ gzip:   0.68 kB
dist/assets/index-DWiaTEMu.css              95.96 kB │ gzip:  13.00 kB
dist/assets/trending-up-D1G09Hbh.js          0.16 kB │ gzip:   0.16 kB
dist/assets/upload-CE1O6r46.js               0.21 kB │ gzip:   0.18 kB
dist/assets/bell-CVOnAeuf.js                 0.27 kB │ gzip:   0.22 kB
dist/assets/send-B30YCPbN.js                 0.27 kB │ gzip:   0.22 kB
dist/assets/wrench-CaefQDT5.js               0.36 kB │ gzip:   0.26 kB
dist/assets/flame-PiA0AMvU.js                0.38 kB │ gzip:   0.26 kB
dist/assets/minimize-2-Bpqn2ixF.js           0.41 kB │ gzip:   0.24 kB
dist/assets/auditRunner-BFo9RQHi.js          4.23 kB │ gzip:   2.05 kB
dist/assets/EquityCurveChart-3PHwtENC.js    11.10 kB │ gzip:   3.11 kB
dist/assets/RiskRulesHub-Bi_J3hsI.js        23.32 kB │ gzip:   4.52 kB
dist/assets/AnalyticsView-ButQrUp5.js       24.27 kB │ gzip:   4.28 kB
dist/assets/JournalView-DRQVuA9f.js         29.22 kB │ gzip:   5.28 kB
dist/assets/DashboardView-BSiN4a-3.js       34.54 kB │ gzip:   5.87 kB
dist/assets/NewsAndAiFeedView-DU5GNiGT.js   39.77 kB │ gzip:   8.42 kB
dist/assets/SettingsView-C0eQjXs6.js        68.36 kB │ gzip:  11.02 kB
dist/assets/ChartsView-Cf8a2oUB.js          70.62 kB │ gzip:  14.24 kB
dist/assets/BacktestingView-vltzjr9K.js     88.79 kB │ gzip:  23.20 kB
dist/assets/index-DxLczAPl.js              980.89 kB │ gzip: 263.90 kB
✓ built in 1.43s
[plugin builtin:vite-reporter] (!) Some chunks are larger than 500 kB after minification.
npm_ci_exit=0
PACKAGE_FILES_UNCHANGED
FEATURES.md
ODIN_OVERVIEW.md
README.md
SYSTEM_STATE_RECORD.md
```

---

## 3. Step table & Claim Audit

### Step Table
| Step | Status | Files Changed | Test Result |
|---|---|---|---|
| Pre-op | Done | None | 19 passed (19), 117 passed (117), `tsc` clean, `npm ci --dry-run` exit 0 |
| Claim Audit & Doc Fixes | Done | `ODIN_OVERVIEW.md`, `SYSTEM_STATE_RECORD.md`, `README.md`, `FEATURES.md` | 19 passed (19), 117 passed (117), `tsc` clean |
| Report & Manifest | Done | `reports/2026-11-15-v7-phase-0-truth-and-baseline.md`, `reports/manifest-2026-11-15-v7-phase-0.sha256` | Scope check lists only allowed docs + reports |

### Documentation Claim Table (Pre-Edit Audit)

| File | Line | Factual Claim (Original) | Verdict | Evidence |
|---|---|---|---|---|
| `ODIN_OVERVIEW.md` | 7 | "high-performance event-driven simulation backend" | **False** | Backtest engine (`src/lib/backtest/engine.ts`) runs client-side in TypeScript; `server.ts` only proxies market data and AI requests. |
| `ODIN_OVERVIEW.md` | 9 | "tick-level or candle-level historical market data... and 53-bit cryptographic run hashes" | **False** | `engine.ts` (`candlesBySymbol: Record<string, Candle[]>`, line 12) accepts OHLCV candles only, no tick data. `src/lib/backtest/hash.ts:1` explicitly marks `cyrb53` as `Non-cryptographic 53-bit hash`, and `generateRunHash` (`engine.ts:107-127`) uses 32-bit FNV-1a. |
| `ODIN_OVERVIEW.md` | 17 | "Deterministic Backtest Lab Engine: Event-driven backtesting execution with explicit order types (Market, Limit), gap filling, same-bar conflict resolution, and per-position metrics." | **True** | Implemented and tested in `src/lib/backtest/engine.ts` and `engineFixtures.test.ts` / `limitFills.test.ts` / `positionStats.test.ts`. |
| `ODIN_OVERVIEW.md` | 18 | "Strict Strategy Capability Validator... rejecting unsupported triggers with explicit diagnostic feedback." | **True** | Implemented in `src/lib/backtest/validateStrictStrategy.ts:20-87` and verified in `validateStrictStrategy.test.ts`. |
| `ODIN_OVERVIEW.md` | 19 | "hard daily loss caps (with 00:00 UTC resets), maximum total/trailing drawdown gates, and prop-firm challenge monitoring" | **False** | `src/lib/riskGate.ts:79-118` checks trade `date` daily count/USD loss, breached status, min R:R, risk %, and >7d backdating; live `riskGate.ts` has no total/trailing drawdown gate and no 00:00 UTC reset mechanism. |
| `ODIN_OVERVIEW.md` | 20 | "Non-lookahead detectors for Swings, MSS, FVG, and Liquidity Sweeps, paired with reference-grade indicator calculations" | **True** (with engine caveat) | Library exists in `src/lib/detectors/index.ts:50-231` and `src/lib/indicators/index.ts:14-406`, tested in `detectors.test.ts` and `indicators.test.ts`; however `validateStrictStrategy.ts:13,29-30` rejects `liquiditySweep` in the engine. |
| `ODIN_OVERVIEW.md` | 28 | "Every backtest run produces a 53-bit hash (cyrb53) generated from the strategy JSON, instrument specifications, and candle OHLCV data." | **False** (imprecise) | `hashCandles` (`hash.ts:15-23`) produces the 53-bit `cyrb53` candle fingerprint, while `runHash` (`engine.ts:107-127`) hashes JSON config + fingerprint via 32-bit FNV-1a. |
| `ODIN_OVERVIEW.md` | 37-39 | "Daily loss caps reset automatically at 00:00 UTC. Trailing and fixed peak drawdown monitoring. Automatic trading halt across all instruments upon rule breach." | **False** (partial) | `engine.ts:377-388` checks daily loss and static `maxDrawdownPercent`, ignores `propMode.trailingDrawdown` (line 28), `profitTargetUSD`, and `minTradingDays`, and does not close already-open positions on breach. |
| `ODIN_OVERVIEW.md` | 44 | "Wilder RSI: Exponential smoothing matching StockCharts reference values (e.g., 70.53 / 66.32)." | **True** | Verified in `src/lib/indicators/__tests__/indicators.test.ts` and `src/lib/indicators/index.ts:81`. |
| `ODIN_OVERVIEW.md` | 50 | "Liquidity Sweeps: High/Low liquidity pool sweeps with strict candle boundary validation." | **True** (library only) | Implemented in `src/lib/detectors/index.ts:206`; engine rejects `liquiditySweep` rules (`validateStrictStrategy.ts:13`). |
| `ODIN_OVERVIEW.md` | 55 | "remains finite and non-zero after breakeven or trailing adjustments" | **False** (trailing unsupported) | `validateStrictStrategy.ts:17,56-57` rejects trailing stops; only `moveToBreakeven`, `partialClose`, and `timeStop` are supported. |
| `ODIN_OVERVIEW.md` | 61 | "Natural language to declarative strategy translation (/api/strategy/translate)" | **True** | Implemented in `server.ts:606`. |
| `ODIN_OVERVIEW.md` | 86 | "Real-time warning systems for daily drawdown thresholds and lot-sizing compliance." | **False** | Listed under Section 4 commercial capabilities without clarifying unimplemented status; no real-time drawdown warning system exists. |
| `ODIN_OVERVIEW.md` | 89 | "The 53-bit cryptographic run hash enables verifiable performance proof for fund allocation and strategy licensing." | **False** | `cyrb53` (`hash.ts:1`) and FNV-1a (`engine.ts:121-125`) are non-cryptographic hashes and provide no cryptographic performance proof. |
| `SYSTEM_STATE_RECORD.md` | 3 | "System Status: VERIFIED & HEALTHY" | **Unverified** | Undated static banner with no attached command output; replaced with dated 2026-11-15 pre-op baseline output. |
| `SYSTEM_STATE_RECORD.md` | 9 | "FNV-1a cryptographic run hash stored with every backtest run." | **False** | `engine.ts:121-125` implements 32-bit FNV-1a, which is non-cryptographic. |
| `SYSTEM_STATE_RECORD.md` | 10 | "Order execution handling next-bar open market fills, limit/stop fills, and same-bar SL/TP conflict resolution." | **False** | Stop orders are rejected (`validateStrictStrategy.ts`); market fills occur at signal bar open (`candles[i].open`); `lowerTimeframe` resolution falls back to `stopFirst` (`engine.ts:432`). |
| `SYSTEM_STATE_RECORD.md` | 12 | "Prop firm simulation mode tracking daily loss caps and trailing drawdown limits." | **False** | `propMode.trailingDrawdown` is unused in `engine.ts:377-388`. |
| `SYSTEM_STATE_RECORD.md` | 26 | "Express trust proxy configured with socket remote IP verification." | **False** (imprecise) | `server.ts:30` hardcodes `app.set('trust proxy', 1);`. |
| `README.md` | 7-11 | Core capabilities summary (backtest engine, indicators/detectors, instrument registry, 5-min server cache data proxy & CSV importer, AI translator) | **True** (clarified) | Verified across `engine.ts`, `indicators/index.ts`, `detectors/index.ts`, `instruments/registry.ts`, `marketProvider.ts:16`, `server.ts:606`. Clarified that the engine executes FVG/MSS/RSI entry rules and cache is 5-minute in-memory. |
| `FEATURES.md` | 11, 30, 32 | Prop Firm Mode ("halting trading immediately across all instruments"), "Sweep entry rules fall back to FVG / MSS", "1:1 fallback" | **False** (wording updated) | `engine.ts:377-388` does not close open positions or enforce trailing/target/min-days; `validateStrictStrategy.ts` rejects `liquiditySweep` rather than falling back; `calculatePipValueUSD` (`engine.ts:90-102`) divides by pair close without conversion candles. |

---

## 4. Hand-derived expectations
N/A — Phase 0 is documentation-only with no numeric spec or code changes.

---

## 5. Build numbers
- **Pre-op main chunk**: `dist/assets/index-DxLczAPl.js` — `980.89 kB │ gzip: 263.90 kB`
- **Post-op main chunk**: `dist/assets/index-DxLczAPl.js` — `980.89 kB │ gzip: 263.90 kB` (delta: `0.00 kB`)
- **Note**: In the AI Studio container environment (`vite v8.3.5` / rolldown), the unmodified chart hashes build to `980.89 kB` rather than the `714.25 kB` reference in the external sandbox. Build output is byte-identical before and after Phase 0 edits.
- **Build warnings**: Standard Vite chunk-size warning (`Some chunks are larger than 500 kB after minification`); no new build warnings introduced.

---

## 6. Deviations
None. Scope check verified only the 4 allowed documentation files (`FEATURES.md`, `ODIN_OVERVIEW.md`, `README.md`, `SYSTEM_STATE_RECORD.md`) and the 2 new files under `reports/`.

---

## 7. Platform or unexpected changes
- `bun.lock` (`85,360` bytes) and `public/assets/aistudio/Paste_November_15__2026_-_11_58AM_c9473819` were present in the container environment at Pre-op start. Both were left untouched per Operating Protocol Rule 6.

---

## 8. Problems found but not fixed
All code, security, data, cloud-sync, UI, and hardening items in the Issue Register (Phases 1–8: `B1–B6`, `A1–A5`, `S1–S4`, `P1–P3`, `C1–C3`, `L1–L3`, `F1–F5`, `H1`) remain open and scheduled for Phases 1–8.
