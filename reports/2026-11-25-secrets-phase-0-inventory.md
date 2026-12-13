# ODIN Secrets & Security Hardening — Phase 0: Baseline & Secret Inventory

**Date**: 2026-11-25  
**Scope**: Phase 0 — Baseline verification (`npx tsc --noEmit`, `npx vitest run`) and exhaustive codebase audit of every credential, secret, token, webhook secret, provider endpoint, or private link read, written, stored, transmitted, or hardcoded. No application behavior modified in Phase 0.

---

## 1. Baseline Verification (Command Output)

### `npx tsc --noEmit`
```text
TSC_EXIT=0
```
Exited with code `0` (0 diagnostics).

### `npx vitest run`
```text
 ✓ src/lib/__tests__/phase7LiveFeatures.test.tsx (15 tests) 901ms
 ✓ src/components/__tests__/phase6BacktestingUi.test.tsx (9 tests) 948ms
 ✓ src/lib/__tests__/phase5TradingContextSync.test.tsx (2 tests) 260ms
 ✓ src/lib/server/__tests__/phase3Security.test.ts (9 tests) 246ms
 ✓ src/lib/__tests__/phase1MoneyAndGates.test.tsx (6 tests) 176ms
 ✓ src/lib/__tests__/phase5CloudSchemaAndSync.test.tsx (4 tests) 86ms
 ✓ src/components/__tests__/UltimateChartCanvas.test.tsx (1 test) 100ms
 ✓ src/lib/backtest/__tests__/journalExport.test.ts (6 tests) 72ms
 ✓ src/lib/__tests__/phase1RiskGateAndImport.test.ts (4 tests) 49ms
 ✓ src/lib/backtest/__tests__/enginePhase2.test.ts (17 tests) 59ms
 ✓ src/lib/__tests__/mappers.test.ts (2 tests) 44ms
 ✓ src/lib/__tests__/riskGate.test.ts (4 tests) 30ms
 ✓ src/lib/backtest/__tests__/engineInvariants.test.ts (11 tests) 33ms
 ✓ src/lib/backtest/__tests__/engineFixtures.test.ts (12 tests) 35ms
 ✓ src/lib/backtest/__tests__/engine.test.ts (6 tests) 25ms
 ✓ src/lib/backtest/__tests__/phase6DetectorsAndStops.test.ts (4 tests) 20ms
 ✓ src/lib/backtest/__tests__/limitFills.test.ts (5 tests) 17ms
 ✓ src/lib/backtest/__tests__/hash.test.ts (5 tests) 20ms
 ✓ src/lib/backtest/__tests__/positionStats.test.ts (3 tests) 17ms
 ✓ src/lib/backtest/__tests__/validateLimitPartial.test.ts (15 tests) 13ms
 ✓ src/lib/backtest/__tests__/fixtureSanity.test.ts (3 tests) 14ms
 ✓ src/lib/indicators/__tests__/indicators.test.ts (10 tests) 13ms
 ✓ src/lib/backtest/__tests__/validateStrictStrategy.test.ts (11 tests) 14ms
 ✓ src/lib/server/__tests__/security.test.ts (6 tests) 10ms
 ✓ src/lib/backtest/__tests__/validateStrategy.test.ts (5 tests) 10ms
 ✓ src/lib/detectors/__tests__/detectors.test.ts (5 tests) 8ms
 ✓ src/lib/instruments/__tests__/instruments.test.ts (4 tests) 7ms
 ✓ src/lib/marketData/__tests__/phase4DataLayer.test.ts (7 tests) ...
 ✓ src/lib/__tests__/metrics.test.ts
 ✓ src/lib/__tests__/phase8Hardening.test.tsx

 Test Files  31 passed (31)
      Tests  224 passed (224)
   Duration  41.43s
```

---

## 2. Seed List Verification

| # | Seed Location | Verified Finding | Risk / Planned Phase |
|---|---------------|------------------|----------------------|
| 1 | `src/lib/server/alertService.ts:8` | `const key = secret \|\| 'odin-default-signing-secret';` hardcodes a fallback HMAC signing key. Also `:23-45` uses raw `fetch` with no SSRF checks, no timeout/overall deadline, immediate unbacked retries (`retryCount` capped at 5), and returns raw `(await response.text()).slice(0, 200)` in `responseSnippet`. | Phase 1 (`safeFetch` + backoff/jitter/redaction) & Phase 3 (require real secret, remove fallback literal) |
| 2 | `src/lib/supabase.ts:4-12, 40-41` | Reads build-time `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` eagerly at module load (`:4-12`), initializes singleton `createClient` at module load (`:24-33`), and hardcodes `PRODUCTION_APP_URL` (`https://ais-dev-2dlyq4ncfph4h6x56fsruq-417592675216.europe-west3.run.app`) and `PREVIEW_APP_URL` (`https://ais-pre-...europe-west3.run.app`) at `:40-41`, falling back to `PRODUCTION_APP_URL` at `:74` when on localhost. | Phase 5 (lazy runtime `/api/public-config` + Settings override + delete hardcoded URLs) |
| 3 | `src/lib/server/marketProvider.ts:400, 427, 538-541` | `getMarketDataProvider()` (`:537-550`) silently falls back to `MARKET_DATA_PROVIDER`, `TWELVEDATA_API_KEY`, `MARKET_DATA_API_KEY`, `OANDA_API_KEY`, `OANDA_ACCOUNT_ID`, and `OANDA_ENVIRONMENT` (`:470, :520`) with no opt-in gate. `TwelveDataProvider` appends `&apikey=${this.apiKey}` directly in URL query strings (`:400, :427`). `fetchWithRetry` (`:183-184`) throws raw upstream `body` text. `DiskMonthCandleCache` (`:137-146`) writes files keyed only by `${providerKey}_${symbol}_${interval}_${yearMonth}.json` without credential isolation. | Phase 3 (remove all env key fallbacks, move TwelveData key to `Authorization: apikey <key>` header, redact errors, key disk cache by key HMAC fingerprint) |
| 4 | `src/lib/server/security.ts:6-12, 104, 142-210` | `:6-12` hardcodes `ALLOWED_AI_HOSTS`. `:14-44` incomplete `isPrivateIp` misses CGNAT `100.64/10`, `192.0.0/24`, `198.18/15`, multicast `224/4`, reserved `240/4`, IPv6 `::`, `ff00::/8`, hex IPv4-mapped `::ffff:7f00:1`, decimal/hex/octal IPs. `:104, :115` gates custom URLs via `ALLOW_CUSTOM_AI_BASE_URL` env flag instead of cloud vs local mode. `:142-172` (`getAiConfigFromReq`) falls back unconditionally to `GEMINI_API_KEY`. `:177-210` (`resolveServerAiConfig`) uses `ALLOW_SERVER_KEY_FALLBACK` + `GEMINI_API_KEY`. `:213-236` schemas accept plaintext `aiConfig.apiKey`. | Phase 1 (exhaustive `isPrivateIp` via `net.BlockList` + `safeFetch`) & Phase 3/5 (vault resolution, delete `GEMINI_API_KEY`/`ALLOW_*` env flags) |
| 5 | `src/lib/server/app.ts:54-70, 316, 529-542, 1081-1095` | `:54-69, :239, :316` read `GEMINI_MODEL`..`CUSTOM_MODEL` and hardcode provider URLs (`CUSTOM: 'http://localhost:11434/v1'`, Anthropic URL). `:86-87` reads `VITE_SUPABASE_*` / `SUPABASE_*`. `:95` disables CSP (`helmet({ contentSecurityPolicy: false })`). `:97-109` rate-limits by IP only. `:128-160` allows unauthenticated `/api/*` requests even when `supabase` is configured. `:256-401` AI calls lack timeouts on Gemini SDK, use raw `fetch` for Anthropic/OpenAI, and throw raw upstream `errText` verbatim (`:338-341, :389-391`). `:529-542, :613` hardcodes `PUBLIC_NEWS_FEEDS` and fetches XML via raw `fetch` without size cap/SSRF checks. `:931-1033` sends body `secretToken` to `deliverSignedWebhook`. `:1035-1101` fetches calendar URL via raw `fetch` (`:1056`) and falls back to `ECONOMIC_CALENDAR_PROVIDER`/`ECONOMIC_CALENDAR_URL` (`:1081-1085`) with zero SSRF validation! | Phases 1, 2, 3, 5 |
| 6 | `src/lib/tradeMappers.ts:205, 241` | `settingsToDbRecord` (`:205`) writes `ai_config: settings.aiConfig` (including plaintext `apiKey`) into Supabase `user_settings.ai_config`; `dbRecordToSettings` (`:241`) hydrates it verbatim back into browser state. | Phase 3 (SQL migration scrub) & Phase 4 (strip `apiKey` / secrets in mappers) |
| 7 | `src/context/TradingContext.tsx:222, 259, 747, 838` | `STORAGE_KEY_SETTINGS = 'odin_trading_settings_v1'` persists `settings` (including `aiConfig.apiKey`, `marketDataConfig.apiKey`, `calendarConfig.apiKey`) in browser `localStorage` in plaintext. `:759-770, :864-867` syncs via `settingsToDbRecord`. | Phase 4 (vault metadata in cloud mode; encrypted/in-memory local vault + migration helper) |
| 8 | `src/components/AlertAndWebhookCenter.tsx:28, 53, 125, 208-256` | `STORAGE_KEY_WEBHOOK = 'odin_webhook_config_v1'` stores `defaultWebhookUrl` and `secretToken` in browser `localStorage` in plaintext and sends `secretToken` + `defaultWebhookUrl` in POST request bodies. | Phase 3 (vault storage for webhook URL + secret) & Phase 4 (move config into Settings Integrations, remove `odin_webhook_config_v1`) |
| 9 | `src/lib/importExport.ts` & `TradingContext.tsx:1431-1438` | **Audit Result**: Currently `ExportDataPayload` (`:53-59`) and `exportJSON` (`TradingContext.tsx:1431-1438`) export `{ schemaVersion, exportedAt, trades, accounts, strategies }` — they do **not** currently include `settings`, `aiConfig`, `marketDataConfig`, `calendarConfig`, or `webhookConfig`. `exportToCSV` (`:238-293`) exports trade columns only. **Gap**: `validateAndParseImportData` and export helpers have no explicit defensive strip/guard against secret keys if present, and no dedicated test locking down secret exclusion. | Phase 4 (explicit defensive secret exclusion on export/import + regression test) |
| 10 | `.env.example` | Lines `1-47` document disallowed credentials and feature flags (`GEMINI_API_KEY`, `APP_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `ALLOW_SERVER_KEY_FALLBACK`, `GEMINI_MODEL`..`CUSTOM_MODEL`, `ALLOW_CUSTOM_AI_BASE_URL`, `MARKET_DATA_PROVIDER`, `TWELVEDATA_API_KEY`, `OANDA_*`) and omit `ODIN_MASTER_KEY`. | Phase 5 (rewrite to infrastructure-only variables) |

---

## 3. Additional Inventory Findings (Missed in Seed List)

1. **`src/lib/aiClient.ts:7-94`**: Reads plaintext `aiConfig.apiKey`, `marketDataConfig.apiKey`, and `calendarConfig.apiKey` from `UserSettings` and attaches `x-ai-api-key`, `x-market-api-key`, `x-calendar-api-key` headers on requests. In cloud mode, keys must NOT remain in client state or be sent on every request (server loads from vault); in local mode, keys come from in-memory / WebCrypto local vault.
2. **`src/lib/server/grounding.ts:55-137`**: `resolveRedirectSafely` / `verifyNewsItemAgainstGrounding` uses the incomplete `isPrivateIp` and raw `fetchFn` without `net.BlockList`, IP pinning, or byte caps. Should adopt `safeFetch` / exhaustive `isPrivateIp`.
3. **`src/components/SettingsPanel.tsx:39-90, 194-220, 639-890` & `src/types/trade.ts:373-390`**:
   - Prefills `<input type="password">` directly from stored plaintext `settings.*.apiKey`.
   - Hardcodes deprecated/stale model defaults (`gemini-1.5-pro`, `gemini-3.8-flash`) and `http://localhost:11434/v1`.
   - Allows editing `aiConfig`, `marketDataConfig`, and `calendarConfig` inside client state without masked vault status (`Configured ••••abcd` / Rotate / Clear).
4. **`src/components/SupabaseAuthModal.tsx:65, 182-191`**: References `VITE_SUPABASE_URL` in user-facing setup instructions (`:186`) and passes `window.location.origin` directly (`:65`) rather than unified `getAuthCallbackUrl()`.
5. **`supabase/migrations/20261115_phase5_schema_alignment.sql:79`**: Adds `ai_config JSONB` column to `public.user_settings`, creating the cloud DB column where plaintext `apiKey` values could be persisted prior to Phase 3 scrub.
6. **`src/components/NewsAndAiFeedView.tsx:55`**: Calls `fetch('/api/news/wire')` without `Authorization` header (will fail once Phase 2 enforces Bearer auth in cloud mode; must include auth headers via `aiClient`).
7. **`src/lib/calendar/economicCalendar.ts:64-65`**: Calls `/api/calendar/events` with `getCalendarHeadersAsync`; works in local mode and with Bearer token in cloud mode, needs vault support.
8. **Infrastructure vs Non-Infra Env Vars Check**:
   - `server.ts:18-19`: `PORT`, `NODE_ENV` (allowed).
   - `vite.config.ts:23-25`: `DISABLE_HMR` (Vite AI Studio dev flag; keep intact per Vite runtime comment).
   - `src/lib/server/marketProvider.ts:137`: `ODIN_CANDLE_CACHE_DIR` (allowed).
   - `src/lib/server/app.ts:75, 97`: `TRUST_PROXY_HOPS`, `RATE_LIMIT_MAX` (allowed).
   - `src/lib/server/app.ts:86-87`: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (to be handled cleanly via runtime `/api/public-config` in Phase 5).
9. **Test Suite Dependencies on Legacy Behavior** (to be updated alongside Phase 1–5 refactors):
   - `src/lib/server/__tests__/security.test.ts` tests `ALLOW_CUSTOM_AI_BASE_URL` and `getAiConfigFromReq` fallback to `GEMINI_API_KEY`.
   - `src/lib/server/__tests__/phase3Security.test.ts` tests `ALLOW_SERVER_KEY_FALLBACK` and anonymous pass-through when Supabase is configured.
   - `src/lib/__tests__/phase8Hardening.test.tsx` tests `SettingsPanel` plaintext key inputs (`x-ai-api-key`) and `MARKET_DATA_PROVIDER` / `ALLOW_*` behavior.
   - `src/lib/marketData/__tests__/phase4DataLayer.test.ts` parses `apikey` or query params on `TwelveDataProvider` mock URLs.
10. **Repository Hygiene Check** (deferred to Phase 6):
    - `public/assets/aistudio/` contains 8 PNG screenshots, `trading-strategy-spec_f3e58053.md`, and `Paste_November_15__2026_-_11_58AM_c9473819`.
    - `.gitignore` does not yet ignore `.aistudio/`.

---

## 4. Phase 0 Acceptance Check
- Baseline `npx tsc --noEmit`: passed (`0` errors).
- Baseline `npx vitest run`: `31 passed (31)` test files, `224 passed (224)` tests.
- Inventory complete and committed to `reports/2026-11-25-secrets-phase-0-inventory.md`.
