# Phase 3 Report: Server-Side Encrypted Secrets Vault & Env Fallback Removal

**Date**: 2026-11-25  
**Phase**: 3 — Encrypted Secrets Vault, Credential Isolation, Header Auth, and Env Fallback Deletion  

## Summary of Changes

1. **PostgreSQL Vault Schema (`supabase/migrations/20261126_user_secrets.sql`)**
   - Created `public.user_secrets` (`user_id`, `kind`, `ciphertext`, `iv`, `auth_tag`, `last4`, `meta`, `updated_at`) for kinds `ai`, `marketdata`, `calendar`, `webhook`, `supabase_override`.
   - Revoked all direct table privileges from `PUBLIC`, `anon`, and `authenticated`; granted `ALL` exclusively to `service_role`; enabled RLS with a restrictive `auth.uid()` policy denying direct table mutations from browser clients.
   - Created `public.user_secrets_public` (`WITH (security_barrier = true)`) exposing only `user_id, kind, last4, meta, updated_at WHERE user_id = auth.uid()`.
   - Scrubbed legacy plaintext `apiKey` properties from `public.user_settings.ai_config`.

2. **AES-256-GCM Secrets Vault (`src/lib/server/vault.ts`)**
   - Implemented `loadMasterKeyring` requiring a 32-byte base64 `ODIN_MASTER_KEY` and optional comma-separated `ODIN_MASTER_KEY_PREV` rotation keys (`VaultConfigError` on missing/invalid length).
   - Implemented `encryptSecretPayload` / `decryptSecretPayload` with AES-256-GCM, random 12-byte IV per save, Additional Authenticated Data (`${userId}:${kind}`) binding secrets to both owner and kind, auth-tag verification, and buffer zeroization.
   - Implemented `SecretsVault` (`saveSecret`, `getSecret`, `listMetadata`, `updateTestStatus`, `deleteSecret`, `rotateMasterKeyForRecord`), `InMemorySecretStore`, and `SupabaseSecretStore`.

3. **Express App Integration & `/api/secrets` Routes (`src/lib/server/app.ts`)**
   - Added fail-fast startup checks in cloud mode (`Boolean(supabase)`): refuses to start without a valid 256-bit `ODIN_MASTER_KEY` and (`secretStore` or `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`).
   - Added dedicated tight rate limiter (`secretsLimiter`, default 20 req / 15m per user) on `/api/secrets`.
   - Mounted authenticated CRUD & test routes:
     - `GET /api/secrets`: returns masked metadata only (`configured`, `last4`, sanitized `meta`, `updatedAt`)—never plaintext secrets.
     - `PUT /api/secrets/:kind`: validates inputs with Zod (`VaultAiSecretSchema`, `VaultMarketDataSecretSchema`, `VaultCalendarSecretSchema`, `VaultWebhookSecretSchema`, `VaultSupabaseOverrideSchema`), rejects SSRF URLs via `validateSafeUrl`, auto-generates 32-byte random hex `secretToken` on first `webhook` save or `generateSecret: true` (returned once as `generatedSecret`), and persists encrypted rows.
     - `DELETE /api/secrets/:kind`: deletes the caller's secret record.
     - `POST /api/secrets/:kind/test`: runs minimal live verification (`ai`, `marketdata`, `calendar`, `webhook`) through `safeFetch` / AI timeout guards and records sanitized `PASSED`/`FAILED` status in `meta`.
   - Enforced strict mode isolation: Cloud mode resolves AI, Market Data, Calendar, and Webhook credentials exclusively from the caller's vault row (ignoring request BYO keys). Local mode uses BYO request headers/body with zero server environment credential fallbacks.

4. **Market Provider Hardening & Cache Isolation (`src/lib/server/marketProvider.ts`)**
   - Routed `TwelveDataProvider` and `OandaProvider` HTTP requests (`fetchCandles` and `fetchSymbols`) through `safeFetch` and redacted upstream errors with `sanitizeSnippet`.
   - Moved Twelve Data API keys out of URL query strings (`?apikey=...`) into the `Authorization: apikey <key>` HTTP header.
   - Isolated `DiskMonthCandleCache` files per credential via `computeCredentialFingerprint` (`HMAC-SHA256` truncated to 12 hex chars) so users/keys never share disk cache entries.
   - **Cloud Run Note**: By default `DiskMonthCandleCache` writes to `ODIN_CANDLE_CACHE_DIR` or `os.tmpdir()/odin-market-cache`, which is ephemeral per container instance on Cloud Run (local memory-backed `/tmp`).
   - Removed `OANDA_ENVIRONMENT`, `MARKET_DATA_PROVIDER`, `TWELVEDATA_API_KEY`, `MARKET_DATA_API_KEY`, `OANDA_API_KEY`, and `OANDA_ACCOUNT_ID` environment fallbacks (`getMarketDataProvider()` returns `null`).

5. **Signing Secret & Env Fallback Deletion (`src/lib/server/alertService.ts`, `src/lib/server/security.ts`, `src/lib/server/app.ts`)**
   - Deleted `'odin-default-signing-secret'` from `signWebhookPayload` and required an explicit non-empty secret.
   - Deleted `GEMINI_API_KEY`, `ALLOW_SERVER_KEY_FALLBACK`, `ECONOMIC_CALENDAR_PROVIDER`, and `ECONOMIC_CALENDAR_URL` fallbacks.

## Verification Output

```text
$ npx tsc --noEmit && echo "TSC_EXIT:$?"
TSC_EXIT:0

$ npx vitest run
...
 ✓ src/lib/server/__tests__/phase3Security.test.ts (9 tests) 300ms
 ✓ src/lib/server/__tests__/safeFetch.test.ts (10 tests) 294ms
 ✓ src/lib/server/__tests__/vault.test.ts (6 tests) 216ms
 ✓ src/lib/server/__tests__/phase2AuthRateLimitCsp.test.ts (5 tests) 265ms
...
 ✓ src/lib/server/__tests__/security.test.ts (6 tests) 21ms
...
 Test Files  34 passed (34)
      Tests  245 passed (245)
   Duration  45.57s
```

```text
$ sha256sum -c reports/manifest-2026-11-25-secrets-phase-3.sha256
supabase/migrations/20261126_user_secrets.sql: OK
src/lib/server/vault.ts: OK
src/lib/server/marketProvider.ts: OK
src/lib/server/alertService.ts: OK
src/lib/server/security.ts: OK
src/lib/server/app.ts: OK
src/lib/server/__tests__/vault.test.ts: OK
src/lib/server/__tests__/security.test.ts: OK
src/lib/server/__tests__/phase3Security.test.ts: OK
src/lib/server/__tests__/phase2AuthRateLimitCsp.test.ts: OK
src/lib/server/__tests__/safeFetch.test.ts: OK
```
