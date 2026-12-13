# ODIN Master Fix Protocol — Phase 6A Report: Quant Engine, Analytics, Monte Carlo, Walk-Forward & Detectors (6a, 6b, 6c, 6d, 6g, 6h)

**Date**: 2026-11-16  
**Scope**: Phase 6A — Engine optimization & Web Worker isolation (`6a`), Quant Analytics (`6b`), Monte Carlo Simulation (`6c`), Walk-Forward & Grid Parameter Sweep (`6d`), Order Blocks, Causal Liquidity Sweeps, Structure Stops & Trailing Stops (`6g`, `6h`), keeping `orderType: 'stop'` explicitly rejected.  
**Prerequisites Verified**: `sha256sum -c reports/manifest-2026-11-16-v7-phase-5.sha256` passed prior to snapshot baseline (`OK` across tracked repo files).

---

## 1. Files Changed & Created (Verified via `/tmp/scope_check_v7.sh .`)

### Modified
- `FEATURES.md` — Updated Phase 6A verified capabilities and Phase 6B / `orderType: 'stop'` boundaries.
- `src/lib/backtest/engine.ts` — Added `BacktestCancelledError`, `BacktestRuntimeOptions` (`onProgress`, `shouldCancel`), `'TRAILING_STOP'` exit reason, `O(1)` lookup maps (`fvgByConfirmBar`, `mssByConfirmBar`, `sweepByBar`), zero-allocation `Int32Array` chronological k-way cursor merge, integer UTC day key (`Math.floor(ts / 86_400_000)`), hoisted parsed sessions & daily limit, real Order Block mitigation filter, causal Liquidity Sweep trigger filter, `structure` stop-loss placement (skips entry cleanly if no strictly prior confirmed swing exists), and monotonic `trailingStop` ratchet (`atr` / `swing` mode, never armed on entry bar). Preserved `engineVersion: 'v6.1'` in `runHash` for all existing fixtures.
- `src/lib/backtest/strategySchema.ts` — Extended `StrategyManagementSchema` with optional `trailMode: z.enum(['atr', 'swing'])`, `atrMultiple`, `swingLeft`.
- `src/lib/backtest/validateStrategy.ts` & `src/lib/backtest/validateStrictStrategy.ts` — Allowed configured `liquiditySweep` (`reference` mode required), configured `orderBlock` (`lookbackBars`, `minSizeAtr`), `stopLoss.type === 'structure'` (`offsetAtr >= 0`), and `management.trailingStop` (`trailMode: 'atr' | 'swing'`, `atrMultiple > 0`). Preserved legacy bare-config rejection errors and explicit rejection of `orderType === 'stop'` (6h).
- `src/lib/detectors/index.ts` — Added `detectOrderBlocks(candles, { lookbackBars, minSizeAtr, atrSeries })` and `detectCausalLiquiditySweeps(candles, { reference, toleranceAtr, swings, atrSeries })` strictly causally (`< i`) supporting `asianRange` (`00:00–05:59 UTC`), `pdhl`, `pwhl`, `equalLevels`, `confirmedSwings`, and `all`.
- `src/lib/metrics.ts` — Added `computeBacktestAnalytics(trades, initialBalance)` for annualized Sharpe/Sortino (`rf=0`, `sqrt(252)`), monthly returns heatmap matrix, breakdowns (instrument, session, weekday, hour, direction), R histogram, and underwater drawdown curve.

### Created
- `src/lib/backtest/backtest.worker.ts` — Web Worker entrypoint executing deterministic backtests off the main thread.
- `src/lib/backtest/workerClient.ts` — `createWorkerMessageProcessor` and `runBacktestWithWorkerProtocol` with progress reporting, cancellation propagation, and synchronous protocol fallback for SSR/test runtimes.
- `src/lib/backtest/monteCarlo.ts` — Seeded Mulberry32 resampling per **position** (`positionId` grouped, `100 <= iterations <= 5000`), returning `p5`/`p50`/`p95` final equity, max DD USD, max DD %, and fan quantile curves.
- `src/lib/backtest/walkForward.ts` — Strict causal `sliceCandlesByWindow` (`< splitTs` for IS, `[splitTs, endTs]` for OOS) across candles, conversion series, LTF candles, and news events, plus parameter grid sweep with explicit OOS comparison and overfitting detection.
- `src/lib/backtest/__tests__/phase6QuantAndEngine.test.ts` — 1M-bar benchmark, worker bit-identity & cancel tests, hand-derived Sharpe/Sortino fixture, Monte Carlo per-position resampling & bounds tests, and Walk-Forward OOS mutation isolation test.
- `src/lib/backtest/__tests__/phase6DetectorsAndStops.test.ts` — Order Block, Causal Sweep, Structure SL (+ skip-when-none), Trailing Stop ratchet (`TRAILING_STOP`), and `orderType: 'stop'` rejection tests.

---

## 2. Hand-Derived Proofs & Mathematical Verification

1. **Sharpe & Sortino (`6b`)**:
   - Initial balance: `$50,000`. Closed daily UTC balances: Day 1 `+$1,000` (`$51,000`, `r1 = +0.02`), Day 2 `-$510` (`$50,490`, `r2 = -0.01`), Day 3 `+$1,514.70` (`$52,004.70`, `r3 = +0.03`).
   - Mean return `mu = 0.04 / 3 = 0.013333...`. Sample std dev `s = sqrt(0.0039) / 3`.
   - Annualized Sharpe (`rf=0`): `(mu / s) * sqrt(252) = (0.04 / sqrt(0.0039)) * sqrt(252) = 10.1678`.
   - Downside deviation below `0`: `sqrt((0 + (-0.01)^2 + 0) / 3) = 0.01 / sqrt(3)`.
   - Annualized Sortino (`rf=0`): `(mu / dd) * sqrt(252) = 4 * sqrt(84) = 36.6606`. Both matched to `1e-2` in test assertions.
2. **Walk-Forward Non-Leakage (`6d`)**:
   - Mutated all OOS bars (`idx >= 260`) to `{ open: 1.9, high: 2.2, low: 0.8, close: 1.5 }`.
   - In-sample selected parameters (`bestInSampleCandidate.params`) and every IS PnL column remained bit-for-bit identical.
3. **1,000,000-Bar Benchmark (`6a`)**:
   - Executed `4 x 250,000 = 1,000,000` bars with `10,000` executed positions in `7086.6 ms` even under v8 coverage instrumentation (and `2661.5 ms` in standard run), strictly under the `10,000 ms` SLA.
4. **Detectors & Stops (`6g`, `6h`)**:
   - `structure` SL places SL at latest confirmed swing `+/- offsetAtr * ATR` and skips entry cleanly when zero confirmed swings precede entry.
   - `trailingStop` ratchets monotonically in trade direction (not armed on entry bar) and exits with `exitReason: 'TRAILING_STOP'`.
   - `orderType: 'stop'` remains explicitly rejected by `validateStrategy` / `validateStrictStrategy`.

---

## 3. Command Outputs (Raw Verification)

### `npx tsc --noEmit`
Exited with code `0` (zero diagnostics).

### `npx vitest run --coverage`
```text
[BENCHMARK 1M BARS] 4x250,000 = 1,000,000 bars completed in 7086.6 ms (10000 positions)
 ✓ src/lib/detectors/__tests__/detectors.test.ts (5 tests) 8ms
 Test Files  28 passed (28)
      Tests  174 passed (174)
   Duration  34.98s
All files          |   70.75 |     61.7 |   67.63 |   72.79 |
  engine.ts        |   87.24 |     74.4 |     100 |   90.34 |
  metrics.ts       |   92.24 |    71.08 |   97.05 |   93.08 |
  monteCarlo.ts    |   96.47 |    74.19 |     100 |   97.33 |
  walkForward.ts   |   88.77 |    51.51 |    92.3 |   88.17 |
  lib/detectors    |   76.54 |    66.35 |     100 |   80.19 |
```

### `npx vite build`
```text
dist/index.html                              1.47 kB │ gzip:   0.67 kB
dist/assets/BacktestingView-D1Jdf8Xo.js    117.38 kB │ gzip:  31.23 kB
dist/assets/index-Bz6miwcP.js              997.22 kB │ gzip: 268.16 kB
✓ built in 1.54s
```

### `npm ci --dry-run`
Exited with code `0`.

### `/tmp/scope_check_v7.sh .`
```text
FEATURES.md
src/lib/backtest/backtest.worker.ts
src/lib/backtest/engine.ts
src/lib/backtest/monteCarlo.ts
src/lib/backtest/strategySchema.ts
src/lib/backtest/__tests__/phase6DetectorsAndStops.test.ts
src/lib/backtest/__tests__/phase6QuantAndEngine.test.ts
src/lib/backtest/validateStrategy.ts
src/lib/backtest/validateStrictStrategy.ts
src/lib/backtest/walkForward.ts
src/lib/backtest/workerClient.ts
src/lib/detectors/index.ts
src/lib/metrics.ts
```

---

## 4. Platform or Unexpected Changes
- None. All 13 modified/created paths match the planned Phase 6A scope (`package.json`, `package-lock.json`, and existing test fixtures untouched).
