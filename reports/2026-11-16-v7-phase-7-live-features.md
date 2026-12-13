# ODIN Master Fix Protocol — Phase 7 Report: Live Features & Honest UI (7a–7e)

**Date**: 2026-11-16  
**Scope**: Phase 7 — Real-Data Charts (`7a`), Server-Side Alert Evaluator & HMAC-Signed Webhooks (`7b`), Strictly Dated Economic Calendar & Risk Gate Hook Wiring (`7c`), Deterministic Trade Compliance, Midnight-Crossing Sessions & News AI Errors (`7d`), and Dynamic Pair Breakdowns, Ledger Equity Curve, Merged Settings UI, Timezone & Rollover (`7e`).  
**Prerequisites Verified**: `sha256sum -c reports/manifest-2026-11-16-v7-phase-6b.sha256` passed prior to Phase 7 work.

---

## 1. Files Changed & Created (Verified via `/tmp/scope_check_v7.sh .`)

### Modified
- `FEATURES.md` — Documented Phase 7 live features and honest unconfigured-feed behavior.
- `src/types/trade.ts` — Added `date` (`YYYY-MM-DD`) and `source` (`PROVIDER` | `MANUAL` | `CSV`) fields on `EconomicNewsEvent`; `timezone` and `rolloverHourUTC` on `UserSettings`.
- `src/types/charting.ts` — Restricted `IndicatorType` to implemented indicators, removed `AutoDetectedPattern` / `showAutoPatterns`, and added HMAC `signature` / `attempts` metadata to `WebhookExecutionLog`.
- `src/utils/marketDataGenerator.ts` — Deleted synthetic `generateCandles` and fake `detectAutoPatterns`; computed indicators via `src/lib/indicators/index.ts` and real SMC overlays (`computeSMCOverlays`) via `src/lib/detectors/index.ts`.
- `src/data/newsEvents.ts` — Deleted dateless `SAMPLE_HIGH_IMPACT_NEWS`; enforced strict `YYYY-MM-DD` matching in `checkNewsBlackout`; handled midnight wrap in `isLondonKillZone`.
- `src/lib/metrics.ts` — Passed `rolloverHourUTC` + `timezone` into `getTradingDayKey` for `"Today"` trade attribution and daily loss caps.
- `src/lib/riskGate.ts` — Updated Step 6 daily loss/trade caps to use `getTradingDayKey` (`rolloverHourUTC` & `timezone`) alongside `newsBlackoutGate`.
- `src/lib/auditRunner.ts` — Passed `rolloverHourUTC` and `timezone` into math invariance and `RISK-01` checks.
- `src/lib/server/app.ts` — Added `POST /api/alerts/evaluate`, `POST /api/alerts/webhook-test`, and `GET /api/calendar/events`.
- `src/components/IndicatorCatalogModal.tsx` — Removed `AUTO_PATTERNS` and aligned `INDICATOR_CATALOG` 1:1 with canvas rendering.
- `src/components/UltimateChartCanvas.tsx`, `src/components/UltimateMultiChartWorkspace.tsx`, `src/components/__tests__/UltimateChartCanvas.test.tsx` — Fetches real candles from `/api/market/candles` (or uses supplied candles), computes real indicators + SMC overlays, and renders `"Live Market Data Unavailable"` when unconfigured.
- `src/components/AlertAndWebhookCenter.tsx` — Replaced seeded fake alerts and simulated webhook logs with empty initial state, `/api/market/quotes` probe, disabled creation guard when no price feed exists, and real `/api/alerts/evaluate` + `/api/alerts/webhook-test` calls.
- `src/context/TradingContext.tsx` — Added manual/provider economic calendar state (`calendarEvents`, `calendarConfigured`, `calendarProviderName`, `addManualNewsEvent`, `removeManualNewsEvent`, `refreshCalendar`), registered `setNewsBlackoutHook` cleanly, and passed `rolloverHourUTC` + `timezone` to `calculateMetrics`.
- `src/components/KillZoneBar.tsx`, `src/components/DashboardView.tsx` — Removed `SAMPLE_HIGH_IMPACT_NEWS`; displayed configured `timezone` + `Rollover HH:00 UTC` + honest calendar status and inline dated `"Add Event"` form.
- `src/components/TradeModal.tsx` — Derived `inKillZone`, `noNewsBlackout`, `minRRMet`, and `fixedRiskSizing` deterministically via `deriveObjectiveCompliance` (read-only/disabled), removed `"Check All"`, classified `session` accurately (supporting midnight wrap), and saved derived compliance score.
- `src/components/NewsAndAiFeedView.tsx` — Parsed non-OK `/api/ai/chat` JSON `{ error }` verbatim and replaced hardcoded `"Gemini 3.8"` badge with active `provider · model`.
- `src/components/charts/BreakdownCharts.tsx` — Dynamically populated pair breakdown from `useInstruments().activeInstruments` plus custom pairs present in `trades`.
- `src/components/charts/EquityCurveChart.tsx`, `src/components/AnalyticsView.tsx` — Interleaved chronological `DEPOSIT`/`WITHDRAWAL`/`ADJUSTMENT` ledger transactions with closed trades in Equity Curve series.
- `src/components/SettingsModal.tsx`, `src/components/SettingsView.tsx` — Unified both Settings UIs around shared `SettingsPanel`.

### Created
- `src/lib/tradingDay.ts` — `parseHHMMToMinutes`, `isTimeInSessionWindow`, `classifyTradeSession`, `deriveObjectiveCompliance`, `getTradingDayKey`, `getTradingDayKeyFromDate`, `formatClockInTimezone`.
- `src/lib/alerts/alertEvaluator.ts` — Pure client/server alert condition evaluator (`ABOVE`, `BELOW`, `TOUCHES`, `CROSS_UP`, `CROSS_DOWN`).
- `src/lib/server/alertService.ts` — HMAC-SHA256 webhook signer (`signWebhookPayload`) and retry delivery helper (`deliverSignedWebhook`).
- `src/lib/calendar/economicCalendar.ts` — Manual dated calendar persistence, `/api/calendar/events` fetcher, event merger, and `createCalendarNewsBlackoutHook`.
- `src/components/SettingsPanel.tsx` — Unified settings panel exposing timezone (`Display Timezone`) and `Rollover Hour UTC` alongside risk, session, prop firm, AI, and database settings.
- `src/lib/__tests__/phase7LiveFeatures.test.tsx` — 15 acceptance tests covering `7a`–`7e`.

---

## 2. Verification Highlights

1. **7a Real-Data Charts**: Verified `detectAutoPatterns` and `AUTO_PATTERNS` are completely deleted; `UltimateChartCanvas` displays `"Live Market Data Unavailable"` when unconfigured and renders real bars (`35 real bars`) with genuine `EMA` and `SMC_FVG` computation when supplied.
2. **7b Server Alerts & Signed Webhooks**: Verified `ABOVE`, `BELOW`, `TOUCHES`, `CROSS_UP`, `CROSS_DOWN` conditions, `/api/alerts/evaluate` retry recovery (502 -> 200) and `X-ODIN-Signature: sha256=...` HMAC verification, and empty state + disabled creation guard when `/api/market/quotes` is unconfigured.
3. **7c Dated Economic Calendar & Risk Gate Hook**: Verified dateless events never block trades, matching `YYYY-MM-DD` events inside the news window block `evaluateGates`, and manual dated events added via `economicCalendar` enforce Phase 1 gating.
4. **7d Deterministic Trade Entry & News AI**: Verified midnight-crossing sessions (`22:00`–`02:00` UTC), removed `"Check All"` button, locked objective compliance checkboxes, and exact JSON `{ error }` rendering in `NewsAndAiFeedView`.
5. **7e Dynamic Analytics, Ledger Equity Curve, Merged Settings, Timezone & Rollover**: Verified custom pairs appear dynamically in `BreakdownCharts`, `DEPOSIT` transactions shift `EquityCurveChart` account balance (`$61,000`), `rolloverHourUTC: 22` aligns `calculateMetrics` and `evaluateGates` to the same trading day, and unified `SettingsPanel` exposes `Display Timezone` & `Rollover Hour UTC`.

---

## 3. Command Outputs (Raw Verification)

### `npx tsc --noEmit`
Exited with code `0` (zero diagnostics).

### `npx vitest run`
```text
 ✓ src/lib/__tests__/phase7LiveFeatures.test.tsx (15 tests)
 Test Files  30 passed (30)
      Tests  198 passed (198)
   Duration  31.16s
```

### `npx vite build`
```text
dist/index.html                              1.56 kB │ gzip:   0.71 kB
dist/assets/backtest.worker-Dx__7q8q.js     35.33 kB
dist/assets/BacktestingView-B1ig-NWB.js    195.63 kB │ gzip:  43.78 kB
dist/assets/index-DLRGR1zP.js              649.47 kB │ gzip: 168.29 kB
✓ built in 1.52s
```

### `npm ci --dry-run`
Exited with code `0`.

### `/tmp/scope_check_v7.sh .`
```text
FEATURES.md
src/components/AlertAndWebhookCenter.tsx
src/components/AnalyticsView.tsx
src/components/charts/BreakdownCharts.tsx
src/components/charts/EquityCurveChart.tsx
src/components/DashboardView.tsx
src/components/IndicatorCatalogModal.tsx
src/components/KillZoneBar.tsx
src/components/NewsAndAiFeedView.tsx
src/components/SettingsModal.tsx
src/components/SettingsPanel.tsx
src/components/SettingsView.tsx
src/components/__tests__/UltimateChartCanvas.test.tsx
src/components/TradeModal.tsx
src/components/UltimateChartCanvas.tsx
src/components/UltimateMultiChartWorkspace.tsx
src/context/TradingContext.tsx
src/data/newsEvents.ts
src/lib/alerts/alertEvaluator.ts
src/lib/auditRunner.ts
src/lib/calendar/economicCalendar.ts
src/lib/metrics.ts
src/lib/riskGate.ts
src/lib/server/alertService.ts
src/lib/server/app.ts
src/lib/__tests__/phase7LiveFeatures.test.tsx
src/lib/tradingDay.ts
src/types/charting.ts
src/types/trade.ts
src/utils/marketDataGenerator.ts
```

---

## 4. Platform or Unexpected Changes
- None. All 29 changed/created workspace files match Phase 7 scope (`package.json`, `package-lock.json`, and all existing Phase 0–6B test fixtures remain intact and green).
