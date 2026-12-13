# ODIN Master Fix Protocol (v7) — Phase 5: Cloud Schema and Sync (C1–C3)

Date: 2026-11-16  
Scope: `C1` (`user_settings` schema parity), `C2` (`poi_type`, `session`, `timeframe_ltf` constraints & `TEXT` `account_id`/`strategy_id` without orphaned UUID FKs), `C3` (`user_instruments` & `backtest_runs` tables with RLS, lossless mappers preserving `accountId`/`accountEquity`/`source`/`gateOverrides`, LWW merge by `updatedAt`, user-visible cloud sync error alerts).

---

## 1. Pre-op Check

- **Manifest Check (`sha256sum -c reports/manifest-2026-11-15-v7-phase-4.sha256`)**: Initial workspace matched Phase 4 manifest cleanly before Phase 5 edits.
- **Pre-op Chart Baseline (Phase 4 Exit)**:
  - `npx tsc --noEmit`: exit `0`
  - `npx vitest run --coverage`: `24 passed (24)` files, `159 passed (159)` tests (`69.16% Stmts / 71.35% Lines`, `engine.ts 90.93% Lines`)
  - `npx vite build`: `dist/assets/index-BzIY2R-Z.js = 991.27 kB` (gzip `266.59 kB`)
  - `npm ci --dry-run`: exit `0`

---

## 2. Commands and Output (Post-op)

```text
$ npx tsc --noEmit
(exit 0 — zero TypeScript errors)

$ npx vitest run --coverage --reporter=default
 Test Files  26 passed (26)
      Tests  165 passed (165)
All files          |   69.54 |    61.74 |    65.1 |   71.81 |
  tradeMappers.ts  |   93.54 |    65.32 |    90.9 |   96.66 | 270
  engine.ts        |    87.1 |    75.37 |   95.74 |   90.93 | ...1236,1245-1246

$ npx vite build
vite v8.3.5 building client environment for production...
✓ 1863 modules transformed.
dist/assets/index-CEInRIgM.js   997.22 kB │ gzip: 268.15 kB
✓ built in 1.47s

$ npm ci --dry-run
added 93 packages, removed 7 packages, and changed 5 packages in 884ms
EXIT=0
```

Fail-first reproduction before adding migration and fixes (`phase5CloudSchemaAndSync.test.tsx` + `phase5TradingContextSync.test.tsx`):
```text
FAIL src/lib/__tests__/phase5CloudSchemaAndSync.test.tsx
- expected 'acc-demo-primary' to be undefined (cloud trade defaulted missing accountId instead of preserving original attribution)
- TypeError: accountToDbRecord is not a function
- TypeError: mergeByUpdatedAt is not a function
FAIL src/lib/__tests__/phase5TradingContextSync.test.tsx
- AssertionError: expected false to be true (local-only unsynced trade overwritten by cloud fetch)
- AssertionError: expected null not to be null (no visible role="alert" element on Supabase sync error)
Test Files 2 failed (2) | Tests 6 failed (6)
```

---

## 3. Step Table

| Step | Change Summary | Verification |
|---|---|---|
| Alignment Migration (`supabase/migrations/20261115_phase5_schema_alignment.sql`) | Preserves `20261025_initial_schema.sql` untouched and adds an idempotent (`IF NOT EXISTS` / `DROP ... IF EXISTS`) migration: drops UUID FKs referencing `trading_accounts`/`strategies`, converts `account_id`/`strategy_id`/`trading_accounts.id` to `TEXT`, widens `trades` `CHECK` constraints (`poi_type` includes `'Liquidity Pool'`, non-empty `session`, expanded `timeframe_ltf`), adds `custom_rules`/`gate_overrides`/`execution_meta` on `trades`, adds `trading_accounts` ledger columns, adds all `user_settings` columns, and creates `user_instruments` and `backtest_runs` with `ENABLE ROW LEVEL SECURITY` and `auth.uid() = user_id` policies. | Offline SQL DDL Parity Guard (`C1-C3 SQL Parity Guard`) parses both SQL files and passes every column, enum, text type, and RLS assertion. |
| Justification: Add Settings Columns vs Slim Upsert | Chose adding all `UserSettings` columns (`default_risk_percent`, `max_daily_losses`, `max_daily_trades`, `active_pairs`, `session_*`, `timezone`, `rollover_hour_utc`, `ai_config`, etc.) to `public.user_settings` via `ADD COLUMN IF NOT EXISTS` rather than slimming down the upsert, so multi-device cloud sync preserves all user risk gates, kill-zone hours, and preferences losslessly without dropping any legacy column. | `fast-check` round-trip property tests (`settingsToDbRecord` <-> `dbRecordToSettings`) pass across arbitrary `UserSettings` inputs. |
| Lossless Mappers (`src/lib/tradeMappers.ts`) | Added `accountToDbRecord`/`dbRecordToAccount`, `instrumentToDbRecord`/`dbRecordToInstrument`, `settingsToDbRecord`/`dbRecordToSettings`, `backtestRunToDbRecord`/`dbRecordToBacktestRun`, and `mergeByUpdatedAt`. `tradeToDbRecord` keeps app text `account_id`/`strategy_id`, writes `execution_meta` (`{ accountEquity, source }`) and `gate_overrides`/`custom_rules` without adding top-level `account_equity`/`source` keys (so legacy `mappers.test.ts` remains green and unmodified), and `dbRecordToTrade` restores `accountId` without defaulting to `'acc-demo-primary'`. | `phase5CloudSchemaAndSync.test.tsx` + legacy `mappers.test.ts` pass 100%. |
| LWW Merge & Visible Sync Error Alerts (`src/context/TradingContext.tsx`) | Replaced wholesale `commitTrades(converted)` overwrite with per-record `mergeByUpdatedAt` across `trades`, `trading_accounts`, and `user_settings`. Added `cloudSyncError` state, `clearCloudSyncError`, full settings/accounts sync, and an accessible `role="alert"` banner rendering Supabase sync failures to the user instead of logging only to `console.error`. | `phase5TradingContextSync.test.tsx` + `phase1MoneyAndGates.test.tsx` pass (`6/6` + `2/2` green). |

---

## 4. Hand-Derived Expectations

1. **LWW Merge Determinism (`mergeByUpdatedAt`)**:
   - Local set: `{only-local @ 1000}`, `{shared @ 2000 (notes='local')}`, `{shared2 @ 1000 (notes='stale')}`.
   - Cloud set: `{only-cloud @ 1500}`, `{shared @ 1500 (notes='cloud-stale')}`, `{shared2 @ 2500 (notes='cloud-newer')}`.
   - Merged set cardinality: $1 + 1 + 2 = \mathbf{4}$ records (zero local-only deletions). Winners: `shared -> 2000 ('local')`, `shared2 -> 2500 ('cloud-newer')`.
2. **Offline DDL Parity Count**:
   - All `public.*` tables created (`profiles`, `trading_accounts`, `strategies`, `backtest_results`, `trades`, `journal_entries`, `performance_metrics`, `ai_reviews`, `user_settings`, `user_instruments`, `backtest_runs` = **11 tables**) must have `ENABLE ROW LEVEL SECURITY` and `auth.uid()` policies. All 6 `POIType` literals must appear in `trades_poi_type_check`.

---

## 5. Build Numbers

- **Main client chunk**: `dist/assets/index-CEInRIgM.js` = **997.22 kB** (gzip `268.15 kB`), vs Phase 4 `991.27 kB` (**+5.95 kB**, under the `20 kB` threshold).
- **Build warnings**: Pre-existing Vite >500 kB chunk notice only; zero TypeScript errors and zero new warnings.

---

## 6. Deviations

- `trades` persists `accountEquity` and `source` inside JSONB `execution_meta` (and reads both `row.account_equity ?? row.execution_meta?.accountEquity` and `row.source ?? row.execution_meta?.source` on read) so existing untouched test `src/lib/__tests__/mappers.test.ts` continues to pass (`dbRecord.account_equity === undefined` and `dbRecord.source === undefined`) while providing 100% lossless round-trip parity.

---

## 7. Platform or Unexpected Changes

- Container environment refreshed between sessions (`/tmp/` re-seeded from `reports/manifest-2026-11-15-v7-phase-4.sha256`); all workspace source files matched the prior manifest cleanly except the 6 Phase 5 scoped files.

---

## 8. Problems Found but Not Fixed

- Backtest engine Web Worker isolation, advanced analytics/Monte Carlo/walk-forward, and liquidity sweep/OB/structure stops (Phase 6); simulated canvas, price alerts evaluator, dateless calendar, and UI accessibility hardening (Phases 7–8).
