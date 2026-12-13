# ODIN Secrets & Security Hardening — Phase 2: Authentication, Rate Limiting & Headers

**Date**: 2026-11-25  
**Scope**: Phase 2 — Enforce mandatory Bearer auth on cloud `/api/*` routes, enforce loopback-only access in local mode regardless of `NODE_ENV`, key rate limiter on `req.user.id` when authenticated, enable real Helmet CSP, and add per-user concurrency & timeout guards on AI routes.

---

## 1. Files Modified & Created

### Modified
- `src/lib/server/app.ts` —
  - Moved `authenticateRequest` ahead of `apiLimiter` so `req.user` is attached before rate limiting runs.
  - Removed anonymous pass-through in cloud mode (`supabase !== null`): every `/api/*` route except `/api/healthz` (and `/healthz`) requires a valid `Authorization: Bearer <token>`, returning `401` otherwise.
  - Enforced local-mode loopback check (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`) respecting `TRUST_PROXY_HOPS` across all environments (removed `&& isProd` gap).
  - Updated `apiLimiter` `keyGenerator` to key on `user:${req.user.id}` when authenticated, falling back to `ipKeyGenerator(rawIp)` in local mode.
  - Enabled strict Helmet Content-Security-Policy (`default-src 'self'`, `script-src 'self' https://s3.tradingview.com`, `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src 'self' https://fonts.gstatic.com`, `connect-src 'self'` + runtime Supabase origin when configured, `frame-src https://*.tradingview.com`, `img-src 'self' data: blob:` + Supabase origin when configured, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`). `upgradeInsecureRequests` was set `null` so local `http://127.0.0.1:3000` production builds work without TLS, and `crossOriginEmbedderPolicy: false` preserves TradingView embeds.
  - Added per-user/per-IP AI concurrency guard (`aiConcurrencyGuard`, default max `3`) and `withAiTimeout` (`aiRouteTimeoutMs`, default `45000ms`) across `/api/news/live`, `/api/news/verify-source`, `/api/ai/chat`, `/api/strategy/translate`, and `/api/strategy/parse-document`.
- `src/lib/server/__tests__/phase3Security.test.ts` — Updated test `S5` (which previously asserted the insecure anonymous pass-through in cloud mode) to assert `401` on anonymous/invalid tokens and `200` on valid Bearer tokens.

### Created
- `src/lib/server/__tests__/phase2AuthRateLimitCsp.test.ts` — 5 tests covering cloud `401` enforcement across `/api/*` (while keeping `/healthz` and `/api/healthz` at `200`), per-`user.id` rate-limit isolation across shared IPs & IP header changes, `X-Forwarded-For: 127.0.0.1` spoof rejection (`403`) when `TRUST_PROXY_HOPS=0`, CSP directive assertions, and AI concurrency (`429`) + timeout (`504`) guards without slot leaks.

---

## 2. Verification Outputs

### `npx tsc --noEmit && echo "TSC_EXIT=0" && npx vitest run && npm run build`
```text
TSC_EXIT=0
 ✓ src/lib/server/__tests__/phase2AuthRateLimitCsp.test.ts (5 tests) 275ms
 ✓ src/lib/server/__tests__/phase3Security.test.ts (9 tests) 310ms
 ✓ src/lib/server/__tests__/safeFetch.test.ts (10 tests) 276ms
 ...
 Test Files  33 passed (33)
      Tests  239 passed (239)
   Duration  43.64s

> vite build
✓ 1869 modules transformed.
dist/index.html                              1.55 kB │ gzip:   0.71 kB
✓ built in 1.49s
```
