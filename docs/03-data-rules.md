# 03 — Data Rules (ODIN Trading System)

Last updated: **2026-12-25**  
Owner: **ODIN Owner Admin (`tripple.ai.systems@gmail.com`)**

## 1. What client information does ODIN keep, and is every item necessary?

| Data Category | Where Stored | Why Needed | Retention |
| --- | --- | --- | --- |
| Account email, user ID, optional display name/avatar | Supabase Auth & `profiles` | Unique login, ownership isolation, and profile display | Until immediate account deletion |
| Age confirmation (`18+`) & consent timestamps | `profiles` / `localStorage` | Compliance proof and cookie/embed consent tracking | Until account deletion / cleared |
| Trading journal, accounts, strategies, backtests, alerts | Supabase Postgres (RLS) & browser IndexedDB | Core app functionality | Until user deletes record or account |
| Encrypted user API keys (AI, market data, calendar, webhooks) | `user_secrets` (AES-256-GCM) / `user_client_vault` | Running user-requested quotes, alerts, and AI features | Until rotated, cleared, or account deleted |
| Hashed widget feed token & latest filtered snapshot | Server `WidgetRegistry` (SHA-256 hash only) | Serving user-enabled live desk widgets | Until revoked, restart, or account deleted |
| Session policy timing (`issuedAt`, `lastActivityAt`) | Server `SessionPolicyTracker` (token hash only) | Enforcing 24h max / 1h idle logout | Max 24h or cleared on logout/deletion |
| Operational error, latency, and masked replay telemetry | Sentry (`trippleaisystems/odin`) | Reliability and bug diagnostics (PII/prompts off) | **30 days** |

## 2. Does any card number touch our database, or does a payment provider hold it?
- **No card numbers or payment details ever touch ODIN.** ODIN does not process payments or store billing credentials. If subscriptions are added in the future, a PCI-compliant hosted payment provider will handle cards entirely outside ODIN's database.

## 3. Is data encrypted from the form to the database, and where is the database?
- **In transit:** HTTPS/TLS encrypts all communication between browser, Express server, Supabase, market/AI APIs, and Sentry.
- **At rest:** Supabase Postgres encrypts stored database records at rest; sensitive user API keys receive additional application-level AES-256-GCM encryption before storage.
- **Database location:** Hosted in your configured **Supabase** project region (see your Supabase dashboard settings for exact region pinning). Browser-local offline data stays strictly on the user's device inside IndexedDB/localStorage.
- **Monitoring region:** Sentry project `trippleaisystems/odin` uses EU ingest (`ingest.de.sentry.io`) with personal info, cookies, headers, request bodies, and AI prompts disabled.

## 4. When is data deleted after a client leaves, and who checks that it happened?
- **Immediate deletion on request:** Triggering `DELETE /api/account` immediately deletes:
  1. Encrypted server secrets (`user_secrets`)
  2. All user-scoped Postgres tables (`ai_reviews`, `performance_metrics`, `journal_entries`, `trades`, `backtest_runs`, `backtest_results`, `strategies`, `trading_accounts`, `user_instruments`, `user_price_alerts`, `user_client_vault`, `user_settings`, `profiles`)
  3. The authentication account (`auth.users`)
  4. Active in-memory `background_alert_monitors`, `widget_state_and_tokens`, and `active_sessions`
- **Verification proof:** The endpoint returns a **non-personal deletion receipt** containing `{ ok: true, purgedAt, deletedTables, logRetentionDays: 30 }` (without echoing user email or user ID back).
- **Operational logs:** Expire automatically within **30 days**.
- **Automated check:** `fiveDocsGovernance.test.ts` verifies full multi-store purge and receipt structure in CI.

## 5. Which countries do users live in, and which laws apply?
- **Active target baseline:** **Global baseline including the United States** (data minimization, 18+ confirmation, clear SDK/cookie disclosures in `src/lib/compliance/legalConfig.ts`, self-service deletion, and zero unnecessary tracking).
- **Before actively marketing in regulated regions**, add region-specific legal entity details and notices for:
  - **European Union:** GDPR
  - **United Kingdom:** UK GDPR
  - **Brazil:** LGPD
  - **Canada:** PIPEDA (and provincial rules in Alberta, BC, or Québec)
