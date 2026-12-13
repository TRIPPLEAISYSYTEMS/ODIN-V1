# ODIN Master Fix Protocol (v7) — Phase 4: The Real Data Layer (P1–P3)

Date: 2026-11-15  
Scope: `P1` (provider pagination & verification), `P2` (persistent disk & IndexedDB month-chunk cache), `P3` (higher-timeframe `htfTrend` resampling, user historical news CSV filter, coverage gating & auto-fetched conversion/LTF series in `BacktestingView.tsx`).

---

## 1. Pre-op Check

- **Manifest Check (`sha256sum -c reports/manifest-2026-11-15-v7-phase-3.sha256`)**: Initial workspace matched the Phase 3 manifest with 0 unexpected changes prior to Phase 4 code edits.
- **Pre-op Chart Baseline (Phase 3 Exit)**:
  - `npx tsc --noEmit`: exit `0`
  - `npx vitest run --coverage`: `23 passed (23)` test files, `151 passed (151)` tests (`68.11% Stmts / 70.67% Lines`, `engine.ts 90.68% Lines`)
  - `npx vite build`: `dist/assets/index-B9pi09Pd.js 991.02 kB | gzip: 266.52 kB`
  - `npm ci --dry-run`: exit `0`

---

## 2. Commands and Output (Post-op)

```text
$ npx tsc --noEmit
(exit 0 — zero TypeScript errors)

$ npx vitest run --coverage --reporter=default
 Test Files  24 passed (24)
      Tests  159 passed (159)
All files          |   69.16 |    61.66 |   64.22 |   71.35 |
  engine.ts        |    87.1 |    75.37 |   95.74 |   90.93 | ...1236,1245-1246
  cache.ts         |   86.44 |    72.13 |   88.88 |   90.65 | ...73-179,229-230
  newsCsv.ts       |   81.25 |    66.17 |     100 |   82.69 | 21-22,41,61-65,94
  marketProvider.ts|   83.18 |    66.47 |   77.14 |   86.06 | ...16-527,541,544

$ npx vite build
vite v8.3.5 building client environment for production...
✓ 1863 modules transformed.
dist/assets/index-BzIY2R-Z.js   991.27 kB │ gzip: 266.59 kB
✓ built in 1.47s

$ npm ci --dry-run
added 93 packages, removed 7 packages, and changed 5 packages in 878ms
EXIT=0
```

Fail-first reproduction before adding `src/lib/marketData/cache.ts` and `newsCsv.ts`:
```text
FAIL src/lib/marketData/__tests__/phase4DataLayer.test.ts
Error: Failed to resolve import "../cache" from "src/lib/marketData/__tests__/phase4DataLayer.test.ts". Does the file exist?
```

---

## 3. Step Table

| Step | Change Summary | Verification |
|---|---|---|
| Verified Provider Contracts | Confirmed TwelveData (`outputsize <= 5000`, default descending unless `order=asc`, `timezone=UTC`, inclusive bounds) and OANDA v20 (`count <= 5000`, `from` + `to` forbidden together with `count`, incomplete candles have `complete: false`) via documentation and `PROVIDER_BEHAVIOR_SPECS`. | `P1.1` + `P1.4` pass with recorded fixtures (`twelveDataRecorded.json`, `oandaRecorded.json`). |
| Pagination & Retry (`marketProvider.ts`) | Added `splitRangeIntoWindows`, `fetchWithRetry` (exponential backoff on 429/5xx), duplicate-free chronological stitching, mid-range error propagation, and explicit `truncated` boolean when `maxWindowsPerRequest` is hit; surfaced `truncated`, `windowsFetched`, and `cacheHits` in `src/lib/server/app.ts`. | `P1.2` + `P1.3` pass (`75,000` 5m bars across `15` windows + `429` retry, zero duplicates, strict monotonic increase). |
| Persistent Server & Client Cache (`marketProvider.ts`, `cache.ts`, `db.ts`) | Added `DiskMonthCandleCache` on server and `IndexedDBCandleMonthStore` (`MemoryCandleMonthStore` for unit tests) in `src/lib/marketData/cache.ts`, keyed by UTC month chunks with `coveredRanges` tracking. | `P2.1` + `P2.2` pass (`0` provider/API calls on repeat run; overlapping expansion fetches only missing February month). |
| Historical News CSV & `htfTrend` (`newsCsv.ts`, `engine.ts`, `validate*`) | Implemented UTC CSV parser `parseNewsEventsCsv` (`date, time, impact, currency, [title]`); wired `resampleCandles` + `findLatestClosedHtfIndex` into `engine.ts` and enabled `htfTrend`/`newsFilter` in `validateStrategy.ts` / `validateStrictStrategy.ts` while preserving legacy bare-rule rejection tests. | `P3.1` + `P3.2` pass (look-ahead invariance, 10:00 closed hourly bucket visibility, CSV blackout window & `DISABLED` status). |
| Pre-Flight Coverage, Auto-Fetch & Overrides (`BacktestingView.tsx`) | Wired `fetchCandlesWithClientCache`, auto-fetch for required non-USD conversion pairs and `1m` LTF candles, configurable `coverageThreshold` with explicit recorded `coverageOverride`, `truncated` banner, and news CSV upload into `BacktestingView.tsx`. | Full `vite build`, `tsc --noEmit`, and `24` test suites green. |

---

## 4. Hand-Derived Expectations

1. **Pagination Window Arithmetic (`P1.2`)**:
   - Execution bar interval = `5m` = $300{,}000\text{ ms}$.
   - Total requested bars = $75{,}000$ bars spanning $[T_0,\ T_0 + 75{,}000 \times 300{,}000\text{ ms})$.
   - Verified provider cap per request = $5{,}000$ bars.
   - Expected non-overlapping windows = $\frac{75{,}000}{5{,}000} = \mathbf{15}$ windows ($15{,}000\text{ ms} \times \text{bars}$ per window: window $k \in [0..14]$ covers bars $[5000k,\, 5000(k+1)-1]$).
   - With one injected `HTTP 429` retry on call #3, expected fetch calls = $15 + 1 = \mathbf{16}$. Observed: `15` windows, `75,000` stitched candles, `16` HTTP calls, `truncated: false`.
2. **Closed HTF Bucket Visibility (`P3.1`)**:
   - `1h` bucket opening at `09:00:00Z` covers `[09:00, 09:59:59.999Z]` and closes at `09:00 + 3,600,000 ms = 10:00:00Z`.
   - At execution bar `09:55:00Z`: latest closed HTF bucket is `08:00` (`08:00 + 1h = 09:00 <= 09:55`); the `09:00` bucket is excluded.
   - At execution bar `10:00:00Z`: `09:00` bucket becomes visible (`10:00 <= 10:00`) and future `10:00+` closes never affect `<= 09:55` signals.
3. **Month-Chunk Boundary Precision (`P2.1`, `P2.2`)**:
   - Asking for `2025-01-01T00:00:00Z` to `2025-01-31T23:00:00Z` on `1h` (`barMs = 3,600,000`) covers up to `2025-01-31T23:59:59.999Z` (`subEnd + barMs - 1`), so expanding a second run to `2025-01-15 .. 2025-02-10` treats January as fully cached and requests only `2025-02-01` onward.

---

## 5. Build Numbers

- **Main client chunk**: `dist/assets/index-BzIY2R-Z.js` = **991.27 kB** (gzip `266.59 kB`), vs Phase 3 baseline `991.02 kB` (**+0.25 kB**, well under the `20 kB` threshold).
- **BacktestingView chunk**: `dist/assets/BacktestingView-CSdyIlXG.js` = `109.83 kB` (gzip `28.86 kB`).
- **Build warnings**: Pre-existing Vite >500 kB chunk warning and baseline `vite.config.ts` `__dirname` check (addressed in Phase 8). Zero TypeScript errors, zero runtime test warnings.

---

## 6. Deviations

- `src/lib/server/app.ts` received a 3-line additive change in `/api/market/candles` to forward `truncated`, `windowsFetched`, and `cacheHits` metadata alongside `candles` so `BacktestingView.tsx` can surface partial-range `truncated` warnings returned by `MarketDataProvider`.

---

## 7. Platform or Unexpected Changes

- Pre-existing platform files `bun.lock` and `public/assets/aistudio/*` remain untouched per Protocol Section 6.
- Fixed a minor TypeScript error discovered after compaction in `src/lib/backtest/engine.ts:505` (`pairBase` used instead of non-existent `Instrument.baseCurrency`).

---

## 8. Problems Found but Not Fixed

- `src/components/NewsAndAiFeedView.tsx:179` still throws a generic `'Chat response failed'` error when `/api/ai/chat` returns JSON `{ error }` (tracked from Phase 3, deferred to Phase 7/8 UI pass).
- Unencrypted browser storage for imported candle chunks remains IndexedDB only; full worker offloading (`Phase 6a`) and cloud `backtest_runs` schema (`Phase 5`) follow next.
