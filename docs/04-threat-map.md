# 04 — Threat Map (ODIN Trading System)

Last updated: **2026-12-25**  
Owner: **ODIN Owner Admin (`tripple.ai.systems@gmail.com`)**

## 1. Entry Points & Risk Ratings

| Way In | Risk Rating | Main Threat | Control Built & Verified | Status |
| --- | --- | --- | --- | --- |
| **Sign-in & Session Tokens** | **High** | Token theft, brute-force guesses, indefinite sessions | Supabase PKCE + auth rate limits, server-enforced **24h max / 1h idle** timeout (`SessionPolicyTracker`), instant logout revocation (`POST /api/auth/logout`) | Mitigated |
| **Role Escalation / Owner Admin Endpoint** | **High** | Trader spoofing admin role via editable profile fields | Server resolves role strictly from `ODIN_OWNER_EMAILS` / `app_metadata`; `user_metadata` ignored; `GET /api/admin/status` returns `403` to traders | Mitigated |
| **Strategy File Uploads (`/api/strategy/parse-document`)** | **High** | Script/SVG/spoofed executables, oversized payloads | Strict MIME allowlist (`PDF`, `PNG`, `JPEG`, `WebP`, `GIF`), **magic-byte signature verification**, `5 MB` decoded limit, `8 MB` HTTP cap | Mitigated |
| **Forms, Journal & AI Prompts** | **Medium** | Script injection, prompt injection, malformed JSON | Zod schemas on server, React escaping on client, strict Helmet CSP, `<user_data_input>` wrapping in AI prompts, JSON `400`/`413` handlers | Mitigated |
| **Widget Feed (`/api/widget/feed`)** | **Medium** | Token leakage in URLs, proxy logs, or browser history | Query-string `?token=` **rejected (`401`)**; `Authorization: Bearer` header only; SHA-256 hashed tokens; `Cache-Control: no-store` | Mitigated |
| **Encrypted Secrets (`/api/secrets`)** | **High** | Key exposure or cross-user read | Per-user AES-256-GCM server vault, masked `last4` responses, tight `20 req / 15m` limit, auth required | Mitigated |
| **Outbound Webhooks & Custom URLs** | **High** | Internal network probing (SSRF) | `safeFetch` restricts schemes, blocks loopback/private/metadata IPs, enforces timeouts and byte caps | Mitigated |
| **REST API & Market/Calendar Feeds** | **Medium** | Abuse floods, provider outages, disk cache bloat | Rate limiters (`100/15m`), AI concurrency cap, exponential backoff + jitter on alert polling, bounded `250 MB / 500 file` disk candle cache | Mitigated |
| **Production Container & Shutdown** | **Medium** | Dropped requests, blind container errors | `Dockerfile` copies & preloads `instrument.node.mjs`; `server.ts` handles `SIGTERM`/`SIGINT`, drains requests, stops timers, flushes Sentry | Mitigated |
| **Static GitHub Pages Hosting** | **Low–Medium** | Missing HTTP security headers on static host | Express enforces Helmet/CSP + `no-cache` shell headers; GitHub Pages stays static with strict client escaping & chunk recovery | Documented (accept if hosting remains static) |

## 2. Pre-Launch Security Testing
- **Automated abuse & governance test suite:** `src/lib/__tests__/fiveDocsGovernance.test.ts` tests spoofed/oversized/unsupported file uploads, role-escalation attempts, idle/max-age session expiry, full account deletion + non-PII receipt, and disclosure policy invariants.
- **Existing server hardening suites:** `phase2AuthRateLimitCsp.test.ts`, `noHardcodedSecrets.test.ts`, `phase10UpgradesAndWidgets.test.tsx`, `chunkRecovery.test.tsx`, and full Vitest coverage suite.
- **External human penetration test:** Recommended before onboarding external paying clients. Current status: automated internal verification completed; **external third-party pen test pending** if/when opening beyond private beta.

## 3. Open Issues Summary
- **Critical / High code issues open:** **0** (pending final verification command run below).
- **Non-code pre-launch operational actions:** Fill legal placeholder contact fields in `src/lib/compliance/legalConfig.ts` (`businessName`, `supportEmail`, `privacyEmail`), set `ODIN_OWNER_EMAILS` in production server environment, and confirm `SENTRY_AUTH_TOKEN` is stored in GitHub Secrets for source map uploads.
