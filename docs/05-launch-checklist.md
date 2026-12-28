# 05 — Launch Checklist (ODIN Trading System)

Last updated: **2026-12-25**  
Owner: **ODIN Owner Admin (`tripple.ai.systems@gmail.com`)**

## Launch Readiness Status

- [x] **01 — Security Rules built and verified**
  - Strict Zod validation and payload size caps on backend API routes.
  - Real file signature (magic-byte) checking and `5 MB` cap on `/api/strategy/parse-document` (rejecting spoofed PDFs/SVGs/HTML with `HTTP 400`).
  - Zero hardcoded secrets and zero `VITE_*` secret reads confirmed by `noHardcodedSecrets.test.ts` (`6/6` passed).
  - Build-only tools (`vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`, `@sentry/bundler-plugins`, `@types/compression`) moved to `devDependencies`.
  - Dependency audit passed: `npm audit --audit-level=high` exited `0` (0 high/critical issues; 4 pre-existing moderate transitive issues via `vite-plugin-pwa`/`workbox-build`).

- [x] **02 — Login Rules built and tested with each account type**
  - Role separation tested in `fiveDocsGovernance.test.ts`: `trader` gets `HTTP 403` on `GET /api/admin/status` (even if spoofing `user_metadata.role`), while `owner_admin` gets `HTTP 200`.
  - Server-enforced **24-hour max session lifetime** and **1-hour idle timeout** tested (`SessionPolicyTracker` returns `HTTP 401` with `idle_timeout` / `max_age_exceeded`).
  - Browser mirrors 24h / 1h auto-logout and calls `POST /api/auth/logout` on sign-out.
  - Widget feed token query-string parameter (`?token=`) rejected with `HTTP 401`; `Authorization: Bearer` header verified (`phase10UpgradesAndWidgets.test.tsx`, `9/9` passed).

- [x] **03 — Data Rules built, including immediate deletion verification**
  - Legal & SDK disclosures (`src/lib/compliance/legalConfig.ts`) updated for **Sentry (privacy-safe defaults)**, **24h/1h session policy**, **30-day log retention**, **no card/payment data stored**, and **global/US baseline**.
  - `DELETE /api/account` tested end-to-end (`fiveDocsGovernance.test.ts`): deletes DB tables, vault secrets, auth user, active alert monitors, widget state/tokens, and active sessions, returning a non-personal receipt (`purgedAt`, `deletedTables`, `logRetentionDays: 30`, no user ID echoed).

- [x] **04 — Threat Map completed and verified**
  - All 10 entry points mapped with risk ratings and active controls in `docs/04-threat-map.md`.
  - Automated checks verified passing:
    - `compile_applet` (`vite build`): **Passed**
    - `lint_applet` (`tsc --noEmit`): **Passed**
    - `npm ci --dry-run`: **Passed**
    - `fiveDocsGovernance.test.ts`: **5/5 Passed**
    - `phase10UpgradesAndWidgets.test.tsx`: **9/9 Passed**
    - `phase2AuthRateLimitCsp.test.ts`: **5/5 Passed**
    - `noHardcodedSecrets.test.ts`: **6/6 Passed**
    - `chunkRecovery.test.tsx`: **3/3 Passed**
  - Critical / High open code issues: **0**.

- [x] **Caching, Delivery & Stability verified**
  - Production server smoke check passed: `/healthz` (`200 ok`), `/readyz` (`200 ready`), `/` (`Cache-Control: no-cache, no-store, must-revalidate`, `Content-Encoding: gzip`, `Document-Policy: js-profiling`, strict CSP), `/assets/index-*.js` (`Cache-Control: public, max-age=31536000, immutable`, `Content-Encoding: gzip`).
  - `DiskMonthCandleCache` bounded to `500` files / `250 MB`.
  - Client candle cache deduplicates concurrent identical requests.
  - `BackgroundAlertManager` applies exponential backoff + jitter on repeated upstream errors.
  - `Dockerfile` copies and preloads `instrument.node.mjs`; `server.ts` handles `SIGTERM`/`SIGINT` graceful shutdown and unhandled errors.

## Remaining Non-Code Actions Before Opening to External Users
- [ ] Replace legal placeholder contact fields (`businessName`, `legalEntity`, `supportEmail`, `privacyEmail`, `businessAddress`, `jurisdiction`, `websiteUrl`) in `src/lib/compliance/legalConfig.ts`.
- [ ] Set `ODIN_OWNER_EMAILS` on your hosted production backend server (e.g., `tripple.ai.systems@gmail.com`).
- [ ] Confirm `SENTRY_AUTH_TOKEN` is added to GitHub repository secrets so CI uploads source maps on deploy.
- [ ] Add region-specific notices (GDPR, UK GDPR, LGPD, PIPEDA) before actively marketing in those regions.
- [ ] Schedule an external human penetration test before scaling beyond private beta or adding paid billing.
