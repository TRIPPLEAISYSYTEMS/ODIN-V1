# ODIN v7 — Phase 1 Report: Money and the Gates (B1–B6)

Date: 2026-11-15  
Scope: Issues B1 to B6 (`TradingContext.tsx`, `riskGate.ts`, `ledger.ts`, `importExport.ts`, `trade.ts`, `CashFlowModal.tsx`, `AccountCustomizerModal.tsx`, plus UI wiring for override/import workflows in `TradeModal.tsx`, `ImportBackupModal.tsx`, `JournalView.tsx`, `SettingsView.tsx`, `FEATURES.md`, and Phase 1 tests).

---

## 1. Pre-op check

- `sha256sum -c reports/manifest-2026-11-15-v7-phase-0.sha256`: exited `0` — all tracked Phase 0 files matched `OK`.
- Tripwire hashes verified:
  - `b7c7c8d2b6ea09c213ec6382819804a82b3a8326d2d72305a1fbd61f458e565c  index.html`
  - `5fdf438a33f93947b0dd3817fdd43f13dbd1ce3806198123d2e13a12dd049757  vite.config.ts`
  - `036c96d25fbdff05768f5abcc146c7c1174b2f789dff33849d4a2b50dd95ac33  package.json`
  - `6f21cff9fc4cd29de66ba7b8562fbce6b921129dbc57ff1f71bc82dd5a469d09  package-lock.json`
  - `0179a5f9b87406fc9338dc3dc0f9b1bedf0fd79fe1654b89d2e2c988533b5434  src/lib/backtest/engine.ts`
- Baseline metrics recorded: `npx tsc --noEmit` exit `0`, `npx vitest run --coverage` `19 test files / 117 tests passed`, `npx vite build` main chunk `980.89 kB` (`dist/assets/index-DxLczAPl.js`), `npm ci --dry-run` `exit=0`.

---

## 2. Commands and output (pasted verbatim)

### Fail-first reproduction (`npx vitest run src/lib/__tests__/phase1MoneyAndGates.test.tsx`)

```text
 ❯ src/lib/__tests__/phase1MoneyAndGates.test.tsx (6 tests | 6 failed) 133ms
   ❯ Phase 1: Money and the gates (B1-B6) (6)
     × B1: autoLogTradeOutcome and updateTrade return merged trade and call Supabase update once outside updater 90ms
     × B2: cash flow enforces finite positive deposits and rejects overdraft withdrawals without state mutation 6ms
     × B3: updateAccount with currentBalance records a single manual adjustment transaction and updates derived equity 8ms
     × B4: five losing trades added in a single tick with maxDailyLosses 3 save 3 and reject 2 9ms
     × B5: trailing and static drawdown gates evaluate prop equity against floors and override requires non-empty reason 2ms
     × B6: importJSON defaults to merge with duplicate skipping, invalid reporting, and requires confirmation for replace 17ms

FAIL B1: AssertionError: expected undefined to be 'Edited note sync check'
FAIL B2: AssertionError: expected undefined to be true (depositCash)
FAIL B3: AssertionError: expected 50000 to be 123456
FAIL B4: AssertionError: expected [ ... ] to have a length of 3 but got 5
FAIL B5: AssertionError: expected true to be false (trailing drawdown violation)
FAIL B6: AssertionError: expected "vi.fn()" to not be called at all, but actually been called 1 times (clearAllTradesFromIDB)
```

### Post-op checks (`npx tsc --noEmit && npx vitest run --coverage && npx vite build && npm ci --dry-run`)

```text
 Test Files  21 passed (21)
      Tests  127 passed (127)
All files          |   67.68 |    58.77 |   60.68 |   70.55 |
  importExport.ts  |   66.19 |       46 |   69.23 |   71.87 |
  ledger.ts        |    91.3 |    59.37 |     100 |   97.43 |
  riskGate.ts      |   84.82 |    70.94 |   76.47 |      87 |

dist/index.html                              1.47 kB │ gzip:   0.67 kB
dist/assets/ImportBackupModal-CWy6vKpL.js    8.53 kB │ gzip:   2.03 kB
dist/assets/JournalView-CfcVr0gT.js         29.65 kB │ gzip:   5.47 kB
dist/assets/SettingsView-BGYEtfzZ.js        68.82 kB │ gzip:  11.22 kB
dist/assets/index-dLpUZ_Yb.js              991.02 kB │ gzip: 266.52 kB
✓ built in 1.39s

npm ci --dry-run -> exit=0
```

### Scope check (`/tmp/scope_check_v7.sh .`)

```text
FEATURES.md
src/components/AccountCustomizerModal.tsx
src/components/CashFlowModal.tsx
src/components/ImportBackupModal.tsx
src/components/JournalView.tsx
src/components/SettingsView.tsx
src/components/TradeModal.tsx
src/context/TradingContext.tsx
src/lib/importExport.ts
src/lib/ledger.ts
src/lib/riskGate.ts
src/lib/__tests__/phase1MoneyAndGates.test.tsx
src/lib/__tests__/phase1RiskGateAndImport.test.ts
src/types/trade.ts
```

---

## 3. Step table

| Defect | Status | Change summary | Verification |
|---|---|---|---|
| B1 (Updater purity) | Fixed | Computed merged trade outside `setTrades` in `updateTrade` and `autoLogTradeOutcome` using `tradesRef`, persisted once to IDB/Supabase, returned merged `Trade`. | `phase1MoneyAndGates.test.tsx` B1 (`mockUpdate` called once, returns merged record) |
| B2 (Cash flow validation) | Fixed | Enforced `Number.isFinite(amount) && amount > 0` on `depositCash` and `withdrawCash`; rejected withdrawals exceeding derived ledger balance without mutating state; added inline error state in `CashFlowModal.tsx`. | `phase1MoneyAndGates.test.tsx` B2 (`+10k = 60k`, `-70k/-500k/NaN` rejected, `-10k = 50k`) |
| B3 (Account balance edit) | Fixed | `updateAccount` computes `delta = target - derivedBalance` and appends an `ADJUSTMENT` tx (`note: 'manual adjustment'`); `ledger.ts` sums `ADJUSTMENT` in balance & equity curve. | `phase1MoneyAndGates.test.tsx` B3 & `phase1RiskGateAndImport.test.ts` |
| B4 (Same-tick gate state) | Fixed | Added synchronous `tradesRef` / `rawAccountsRef` / `settingsRef` in `TradingContext.tsx` read and updated immediately per action so 5 losses in 1 tick hit `maxDailyLosses: 3`. | `phase1MoneyAndGates.test.tsx` B4 (3 saved, 2 rejected) |
| B5 (Drawdown, news hook, override) | Fixed | Added prop static/trailing drawdown floor checks and `setNewsBlackoutHook` / `evaluateNewsBlackoutGate` to `riskGate.ts`; added audited `gateOverrides` requiring non-empty reason (`BACKDATING`, risk/daily limits, drawdown) + UI input in `TradeModal.tsx`. | `phase1MoneyAndGates.test.tsx` B5 & `phase1RiskGateAndImport.test.ts` |
| B6 (Import Merge/Replace) | Fixed | Added `previewImportData` (`new`, `duplicate`, `invalid` counts) and `applyImportPlan` in `importExport.ts`; `importJSON` defaults to `merge`, blocks unconfirmed `replace`, and `ImportBackupModal.tsx` previews counts/errors across `JournalView.tsx` & `SettingsView.tsx`. | `phase1MoneyAndGates.test.tsx` B6 & `phase1RiskGateAndImport.test.ts` |

---

## 4. Hand-derived expectations

1. **Cash Flow Ledger Arithmetic (B2)**:
   - Initial balance = `$50,000.00`, trades = `0`, transactions = `0`.
   - `depositCash(10000)` -> `$50,000 + $10,000 = $60,000.00`.
   - `withdrawCash(70000)` -> `70,000 > 60,000` -> rejected; balance remains `$60,000.00`.
   - `withdrawCash(500000)` -> `500,000 > 60,000` -> rejected; balance remains `$60,000.00`.
   - `withdrawCash(10000)` -> `10,000 <= 60,000` -> `$60,000 - $10,000 = $50,000.00`.
2. **Account Balance Adjustment (B3)**:
   - Current derived balance = `$50,000.00`; target balance = `$123,456.00`.
   - Adjustment delta = `$123,456.00 - $50,000.00 = +$73,456.00`.
   - Single `ADJUSTMENT` tx recorded with `amount = 73456`, `note = 'manual adjustment'`; derived equity = `$50,000 + $73,456 = $123,456.00`.
3. **Prop Drawdown Floors (B5)**:
   - Initial = `$50,000.00`, `maxTotalDrawdownPct = 2%`.
   - Static floor = `$50,000 × (1 - 0.02) = $49,000.00`.
   - Trade 1 `+1,000` -> closed balance & peak = `$51,000.00`.
   - Trailing floor = `$51,000 × (1 - 0.02) = $49,980.00`.
   - Case A (Trade 2 `-1,100`): equity = `$51,000 - $1,100 = $49,900.00`. Since `49,900 <= 49,980` (trailing violated) and `49,900 > 49,000` (static passes).
   - Case B (Trade 2 `-1,000`): equity = `$51,000 - $1,000 = $50,000.00`. Since `50,000 > 49,980` (trailing passes).
4. **Same-Tick Daily Loss Cap (B4)**:
   - `maxDailyLosses = 3`, 5 losing trades submitted in one synchronous tick -> calls 1–3 increment `dailyLossesCount` (`0 -> 1 -> 2 -> 3`); calls 4–5 observe `3 >= 3` and reject. Result: `3` saved, `2` rejected.
5. **Import Preview Counts (B6)**:
   - Existing `['tr-1', 'tr-2']`, file rows `['tr-2', 'tr-3', 'tr-3', invalid]`: `totalRows = 4`, `newCount = 1` (`tr-3`), `duplicateCount = 2` (`tr-2` existing + second `tr-3` duplicate in file), `invalidCount = 1` (row 4).

---

## 5. Build numbers

- **Main chunk**: `991.02 kB` (`gzip: 266.52 kB`), delta `+10.13 kB` vs Phase 0 baseline (`980.89 kB`), well below the `20 kB` threshold.
- **Warnings**: Pre-existing Vite >500 kB chunk-size notice and `vite.config.ts` existing config only; zero new TypeScript or build warnings.

---

## 6. Deviations

- Added `src/components/ImportBackupModal.tsx` and minimal UI wiring in `src/components/JournalView.tsx`, `src/components/SettingsView.tsx`, and `src/components/TradeModal.tsx` in addition to `CashFlowModal.tsx` and `AccountCustomizerModal.tsx` so Outcomes 4 and 5 (override reason entry UI on blocked trades, and Merge/Replace backup preview + explicit replacement confirmation replacing `window.alert`) function end-to-end in the browser UI.

---

## 7. Platform or unexpected changes

- `bun.lock` and `public/assets/aistudio/Paste_November_15__2026_-_11_58AM_c9473819` remain present in workspace per Operating Protocol Rule 6 (neither deleted nor relied upon).
- `/ODIN_SYSTEM_DIAGNOSTIC_REPORT_2026-11-15_0110PST.md` (created prior to Phase 1 per explicit user request) is tracked from Phase 1 forward in the Phase 1 manifest.

---

## 8. Problems found but not fixed

- Phases 2–8 items remain open as scheduled in the Master Fix Protocol (notably Phase 2 backtest `engine.ts` spread cost units on non-USD quotes `A1`, quote conversion `A2`, prop state machine `A3`, LTF replay `A4`, account-level `maxTradesPerDay` `A5`, and Phases 3–8 security, data layer, cloud schema sync, analytics, and accessibility hardening).
