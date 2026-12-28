# 02 — Login Rules (ODIN Trading System)

Last updated: **2026-12-25**  
Owner: **ODIN Owner Admin (`tripple.ai.systems@gmail.com`)**

## 1. Who signs in? Does each person have their own sign-in?
- **Individual trader accounts (`trader`):** Every trader creates and signs in with their own unique account via Supabase Auth (Google OAuth / Email OTP / Email & Password). No shared logins are used.
- **One owner admin account (`owner_admin`):** A single owner account identified strictly on the server via `ODIN_OWNER_EMAILS` environment variable or server-controlled `app_metadata.role = 'owner_admin'`. Client-editable `user_metadata` is explicitly ignored so no trader can elevate their own role.
- **Local single-device mode (no Supabase configured):** Restricted exclusively to loopback addresses (`127.0.0.1` / `::1`).

## 2. How long before someone is signed out automatically, and is that enforced on the server?
- **Maximum session lifetime:** **24 hours** from sign-in.
- **Idle timeout:** **1 hour (60 minutes)** without activity.
- **Server enforcement:** Express runs `SessionPolicyTracker` on every authenticated `/api/*` request, hashing the Bearer token via SHA-256 (raw tokens are never stored in memory). Exceeding either limit returns `HTTP 401` (`max_age_exceeded` or `idle_timeout`).
- **Browser enforcement:** The client mirrors both timers (`odin_session_started_at` / `odin_last_activity_at`), calls `POST /api/auth/logout` on expiry or manual sign-out to clear the server session immediately, and redirects back to Sign In.

## 3. Permissions Table — What can each type of person see?

| Resource / Action | Signed-Out Visitor | Trader (`trader`) | Owner Admin (`owner_admin`) |
| --- | --- | --- | --- |
| Public health & config (`/healthz`, `/readyz`, `/api/public-config`) | Read | Read | Read |
| Own trades, accounts, strategies, journal, backtests, alerts | Denied (`401`) | Full CRUD (own rows only) | Full CRUD (own rows only) |
| Other traders' trades, keys, vaults, or settings | Denied (`401`) | Denied (RLS isolation) | Denied via app routes (DB admin only when authorized) |
| Own encrypted API keys & widget token | Denied (`401`) | Create / View masked `last4` / Delete | Create / View masked `last4` / Delete |
| Delete own account (`DELETE /api/account`) | Denied (`401`) | Own account only | Own account only |
| Owner system status (`GET /api/admin/status`) | Denied (`401`) | Denied (`403`) | Read (non-PII operational status) |
| Billing / payment card storage | None (no billing in app) | None | None |
| Change role assignments / server secrets | Denied (`401`) | Denied (`403`) | Server config / Supabase admin only |

## 4. Who can change those permissions, and is it written down?
- Only the **ODIN Owner Admin** can change role assignments by updating server-side environment configuration (`ODIN_OWNER_EMAILS`) or server-controlled `app_metadata.role` in Supabase.
- Changes are governed by this document and verified by automated role-separation tests (`fiveDocsGovernance.test.ts`).
