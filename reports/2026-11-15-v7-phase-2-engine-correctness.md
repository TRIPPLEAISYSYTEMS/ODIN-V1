# ODIN v7 — Phase 2 Report: Engine Correctness (A1–A5)

Date: 2026-11-15  
Scope: Issues A1 to A5 (`src/lib/backtest/engine.ts`, `src/lib/backtest/__tests__/enginePhase2.test.ts`, `FEATURES.md`, `reports/`). Zero changes to UI, providers, context, existing passing fixtures, or `package.json`/`package-lock.json`.

---

## 1. Pre-op check

- `sha256sum -c reports/manifest-2026-11-15-v7-phase-1.sha256`: exited `0` — all tracked Phase 1 files matched `OK`.
- Baseline snapshot verified at `/tmp/odin7_before` and `/tmp/odin7_manifest_before.txt`.
- Tripwire hashes prior to edit:
  - `0179a5f9b87406fc9338dc3dc0f9b1bedf0fd79fe1654b89d2e2c988533b5434  src/lib/backtest/engine.ts`
- Baseline metrics from Phase 1: `npx tsc --noEmit` exit `0`, `21 test files / 127 tests passed`, `engine.ts` line coverage `85.63%`, `vite build` main chunk `991.02 kB`, `npm ci --dry-run` exit `0`.

---

## 2. Commands and output (pasted verbatim)

### Fail-first reproduction (`npx vitest run src/lib/backtest/__tests__/enginePhase2.test.ts`)

```text
FAIL [1/13] A1: USD/JPY 1 pip spread on ~7.52 lots charges ~50.03 USD (costsUSD: 7520)
FAIL [2..6/13] A2.1-A2.5: Quote-currency conversion missing refusal & wrong GBP/JPY, EUR/GBP, EUR/CAD pip values & time-varying conversion
FAIL [7..10/13] A3.1-A3.4: propStatus undefined, evaluatePropStep missing, no two-instrument PROP_BREACH liquidation, trailing drawdown ignored
FAIL [11..12/13] A4.1-A4.3: lowerTimeframe accepted missing series without error and fell back silently to stopFirst
FAIL [13/13] A5: maxTradesPerDay=1 across two instruments produced 2 trades instead of 1

Test Files  1 failed (1)
     Tests  13 failed (13)
```

### Post-op checks (`npx tsc --noEmit && npx vitest run --coverage`)

```text
 Test Files  22 passed (22)
      Tests  144 passed (144)
All files          |   69.76 |    61.78 |   62.42 |   72.75 |
 lib/backtest      |   89.07 |     78.3 |   95.83 |   92.64 |
  engine.ts        |   86.46 |       75 |   94.87 |   90.68 | ...1109,1121-1123
```

### Build, lockfile & scope checks (`npx tsc --noEmit && npx vite build && npm ci --dry-run && /tmp/scope_check_v7.sh .`)

```text
dist/index.html                              1.47 kB │ gzip:   0.67 kB
dist/assets/index-B9pi09Pd.js              991.02 kB │ gzip: 266.52 kB
✓ built in 1.39s

npm ci --dry-run -> exit=0

/tmp/scope_check_v7.sh . :
FEATURES.md
src/lib/backtest/engine.ts
src/lib/backtest/__tests__/enginePhase2.test.ts
```

---

## 3. Step table

| Defect | Status | Change summary | Verification |
|---|---|---|---|
| A1 (Spread cost units) | Fixed | Replaced `costs.spreadPips * inst.pipSize * inst.contractSize * closedLots` (quote-currency units treated as USD) with `costs.spreadPips * pipValueUSD * closedLots`. | `enginePhase2.test.ts` A1 (`costsUSD = 50.03`, `grossPnlUSD = 1000.53`, `net = gross - cost`) |
| A2 (Quote-currency conversion) | Fixed | Added `conversionCandlesBySymbol` to `BacktestConfig`, `getRequiredConversionPair`, closed-bar binary lookup (`<= candles[i - 1].timestamp`, never current bar), strict upfront refusal naming missing required pair (`USD/Q` divide for JPY/CAD/CHF; `Q/USD` multiply for GBP/EUR/AUD/NZD), and hashed conversion series into `dataFingerprint`/`runHash`. | `enginePhase2.test.ts` A2.1–A2.5 + late-conversion edge case |
| A3 (Prop mode state machine) | Fixed | Extracted pure `evaluatePropStep`, added `propStatus` (`DISABLED`, `IN_PROGRESS`, `PASSED`, `FAILED_DAILY_LOSS`, `FAILED_MAX_DRAWDOWN`), `propEventDate`, `tradingDays` while keeping `propPass`. Evaluates UTC start-of-day daily loss, static vs trailing closed-balance drawdown floor, `PASSED` (`netPnl >= target && tradingDays >= minTradingDays`) halting new entries, and cross-instrument `PROP_BREACH` forced liquidation at current bar close. | `enginePhase2.test.ts` A3.1–A3.4 + terminal idempotency tests |
| A4 (`lowerTimeframe` resolution) | Fixed | Added upfront refusal naming missing symbol in `ltfCandlesBySymbol` and chronological LTF bar-slice replay (`resolveSameBarWithLtf`) inside `[barStart, barEnd)` for both BUY & SELL, with conservative stop tie-break inside identical sub-bars and LTF series hashing into `dataFingerprint`. | `enginePhase2.test.ts` A4.1–A4.3 + SELL LTF & missing-window tests |
| A5 (`maxTradesPerDay` per account) | Fixed | Replaced per-symbol `dailyTradesCountMap` with per-account `dailyAccountTradesCount` reset on canonical UTC date rollover (`YYYY-MM-DD`), incremented on position open and enforced before both market entries and pending limit fills. | `enginePhase2.test.ts` A5 & A5.2 |

---

## 4. Hand-derived expectations

1. **A1 (`USD/JPY`, 1 pip spread, scaled fixture)**:
   - Entry bar `43`: previous bar `42` close = `150.35` -> `pipValueUSD_entry = (0.01 * 100,000) / 150.35 = 6.651147...`.
   - Risk `$500`, SL `10` pips -> `rawLots = 500 / (10 * 6.651147) = 7.5175 -> 7.52 lots`.
   - Exit bar `44` (`+20 pips` target `150.51`): previous bar `43` close = `150.32` -> `pipValueUSD_exit = 1000 / 150.32 = 6.652475...`.
   - `grossPnlUSD = 20 * 6.652475 * 7.52 = $1,000.53`, `spreadCostUSD = 1 * 6.652475 * 7.52 = $50.03` (not `$7,520`), `netPnlUSD = $950.51`.
2. **A2 (`GBP/JPY`, `EUR/GBP`, `EUR/CAD` & Time-Varying)**:
   - `GBP/JPY` @ `USD/JPY 150`: `pipValueUSD = 1000 / 150 = 6.6667`, `lots = 500 / (10 * 6.6667) = 7.50`, `+20 pips` -> `gross = $1,000.00`, `1 pip spread` -> `cost = $50.00`, `net = $950.00`.
   - `EUR/GBP` @ `GBP/USD 1.27`: `pipValueUSD = 10 * 1.27 = 12.70`, `lots = round(500 / 127, 2) = 3.94`, `+20 pips` -> `gross = 20 * 12.70 * 3.94 = $1,000.76`.
   - `EUR/CAD` @ `USD/CAD 1.36`: `pipValueUSD = 10 / 1.36 = 7.352941...`, `lots = round(500 / 73.52941, 2) = 6.80`, `+20 pips` -> `gross = $1,000.00`.
   - Time-varying `GBP/JPY`: `USD/JPY` closed at `150` before bar 43 (`lots = 7.50`), `160` before bar 44, and `200` (or `120`) on bar 44 -> exit reads bar 43 closed `160` (`pipValueUSD = 1000 / 160 = 6.25`) -> `gross = 20 * 6.25 * 7.50 = $937.50` regardless of bar 44 mutation.
3. **A3 (Prop State Machine & Cross-Instrument `PROP_BREACH`)**:
   - Trailing vs Static: initial `$50,000`, `2%` max drawdown: trade 1 `+1,000` -> `$51,000` (peak `$51,000`), trade 2 `-1,100` -> `$49,900`. Static floor = `$50,000 * 0.98 = $49,000` (passes); trailing floor = `$51,000 * 0.98 = $49,980` (`49,900 <= 49,980` -> `FAILED_MAX_DRAWDOWN`).
   - Two-instrument breach: `GBP/USD` enters at `1.2030` (`5 lots`, risk `$500`); at bar 44 `EUR/USD` closes `-500` (`1% >= 0.5%` daily loss limit -> `FAILED_DAILY_LOSS`); `GBP/USD` force-closes at bar 44 close `1.2035` (`+5 pips * 5 * 10 = +$250.00`) with `exitReason = 'PROP_BREACH'`; final balance = `$50,000 - $500 + $250 = $49,750.00`.
4. **A4 (`lowerTimeframe`) & A5 (`maxTradesPerDay`)**:
   - LTF stop-first slice closes at SL `1.1020` (`-$500.00`); target-first closes at TP `1.1050` (`+$1,000.00`).
   - Two setups on same UTC day with `maxTradesPerDay = 1` execute `1` trade (`EUR/USD` fills, `GBP/USD` blocked).

---

## 5. Platform or unexpected changes / Unresolved issues

- Platform environment files (`bun.lock`, `public/assets/aistudio/Paste_*`) remain untouched as pre-existing runtime noise and are excluded from code changes.
- All Phase 2 exit criteria met (`engine.ts` line coverage `90.68% >= 90%`, `22/22` files / `144/144` tests passing, zero changes to protected tests/fixtures/UI).
