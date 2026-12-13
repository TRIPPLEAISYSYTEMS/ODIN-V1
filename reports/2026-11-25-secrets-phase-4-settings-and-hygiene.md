# Phase 4 Report: Settings as Single Source of Truth, Local WebCrypto Vault & Browser Hygiene

**Date**: 2026-11-25  
**Status**: Complete — `npx tsc --noEmit` and `npx vitest run` (`36 files`, `252 tests`) green; manifest checksums verified.

---

## Summary of Changes

1. **Typed Integration Settings (`src/types/trade.ts`)**:
   - Added `WebhookSettingsConfig`, `SupabaseOverrideConfig`, `NewsFeedConfigItem`, and `DEFAULT_NEWS_FEEDS`.
   - Extended `UserSettings` & `DEFAULT_USER_SETTINGS` with `webhookConfig`, `supabaseOverride`, `newsFeeds`, and `allowedAiHosts`.

2. **Local WebCrypto Vault (`src/lib/localVault.ts`)**:
   - Implemented volatile in-memory credential storage by default (nothing persisted to `localStorage`).
   - Added opt-in encrypted device persistence under `odin_local_vault_v1` using **PBKDF2-SHA256** (`120,000` iterations, random `16`-byte salt) + **AES-GCM** (`12`-byte IV), storing ciphertext only.
   - Added `maskSecretValue`, `generateClientWebhookSecret`, `unlockLocalVault`, `lockLocalVault`, and `clearLocalVault`.

3. **Supabase Settings Sync & Backup Export Hygiene (`src/lib/tradeMappers.ts`, `src/lib/importExport.ts`)**:
   - Added `stripSecretsFromSettings`; updated `settingsToDbRecord` so `ai_config` persists only `{ provider, model, baseUrl }` (never `apiKey`) and `dbRecordToSettings` always clears `apiKey: ''`.
   - Added `buildSafeExportPayload` and `scrubCredentialsDeep` so JSON backup exports exclude `settings`, `aiConfig`, `marketDataConfig`, `calendarConfig`, `webhookConfig`, `supabaseOverride`, `apiKey`, `secretToken`, and `anonKey`, and `validateAndParseImportData` scrubs parsed trades/accounts/strategies.

4. **Vault-Aware Auth Headers & Migration (`src/lib/aiClient.ts`, `src/context/TradingContext.tsx`)**:
   - Added `getSupabaseAccessToken` and `getAuthHeadersAsync`; suppressed BYO secret headers when a Supabase session Bearer token is active (server resolves secrets from encrypted Vault).
   - Fixed `userRef` synchronization inside `getSession` / `onAuthStateChange` so immediate post-auth `refreshSecretsMetadata()` and `updateSettings()` never read a stale `null` user closure.
   - Implemented `readLegacyPlaintextData` and `migrateLegacyPlaintextToCloud`: in local mode, legacy keys in `odin_trading_settings_v1` and `odin_webhook_config_v1` move to volatile memory and plaintext storage keys are scrubbed; in cloud mode, secrets upload via `PUT /api/secrets/:kind` and local copies are deleted only after `200 OK`, preserving non-secret delivery logs under `odin_webhook_logs_v1`.

5. **Settings & Alert Center UI (`src/components/settings/IntegrationsSection.tsx`, `src/components/SettingsPanel.tsx`, `src/components/AlertAndWebhookCenter.tsx`, `src/components/BacktestingView.tsx`, `src/components/UltimateChartCanvas.tsx`)**:
   - Created `IntegrationsSection` under **Integrations & Secrets** with 7 single-elevation cards (`AI Provider`, `Market Data Provider`, `Economic Calendar`, `Alerts & Webhooks`, `Platform Connection (Supabase)`, `News Feeds`, `Allowed AI Hosts`), masked `Configured ••••xxxx` / `Not set` / `Failed last test` indicators, blank password inputs with `Rotate` / `Clear` / `Save` / `Test` controls, one-time generated webhook secret display, OANDA `live` warning, HTTPS URL validation, and public hostname allowlist validation.
   - Removed `odin_webhook_config_v1` and password inputs from `AlertAndWebhookCenter`, replacing them with read-only masked status and a shortcut button to `Settings → Integrations & Secrets`.
   - Updated `BacktestingView` to read `hasMarketDataConfigured` and `UltimateChartCanvas` to track vault metadata updates.

---

## Tests Added / Updated

- `src/lib/__tests__/phase4VaultUiAndHygiene.test.tsx` (5 tests): PBKDF2 + AES-GCM encryption/lock/unlock/clear, secret masking, local legacy migration & scrubbing, Supabase mapper & export scrubbing, blank password fields & UI validation, and `AlertAndWebhookCenter` secret isolation.
- `src/lib/__tests__/phase4CloudMigration.test.tsx` (2 tests): cloud legacy secret upload to `/api/secrets/:kind` with cleanup only on `200 OK` and local retention on failure.
- `src/lib/__tests__/phase8Hardening.test.tsx`: updated tab name checks to `Integrations & Secrets` and added assertion verifying `odin_trading_settings_v1` does not retain plaintext API keys.

---

## Verification Output

### `npx tsc --noEmit`
Exited with code `0` (no diagnostics).

### `npx vitest run`
```text
Test Files  36 passed (36)
     Tests  252 passed (252)
  Start at  09:16:41
  Duration  49.86s
```

### `sha256sum -c reports/manifest-2026-11-25-secrets-phase-4.sha256`
```text
src/types/trade.ts: OK
src/lib/localVault.ts: OK
src/lib/tradeMappers.ts: OK
src/lib/importExport.ts: OK
src/lib/aiClient.ts: OK
src/context/TradingContext.tsx: OK
src/components/settings/IntegrationsSection.tsx: OK
src/components/SettingsPanel.tsx: OK
src/components/AlertAndWebhookCenter.tsx: OK
src/components/BacktestingView.tsx: OK
src/components/UltimateChartCanvas.tsx: OK
src/lib/__tests__/phase8Hardening.test.tsx: OK
src/lib/__tests__/phase4VaultUiAndHygiene.test.tsx: OK
src/lib/__tests__/phase4CloudMigration.test.tsx: OK
```
