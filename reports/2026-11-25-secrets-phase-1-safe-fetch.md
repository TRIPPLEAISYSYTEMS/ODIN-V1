# ODIN Secrets & Security Hardening — Phase 1: One Safe Outbound Fetch (SSRF Closure)

**Date**: 2026-11-25  
**Scope**: Phase 1 — Create `src/lib/server/safeFetch.ts`, replace incomplete `isPrivateIp`, apply DNS pinning + manual redirects + timeouts + streaming byte caps + key redaction across webhook delivery, calendar feeds (header & env paths), news wire RSS, Anthropic/OpenAI-compatible AI calls, and grounding redirect resolution.

---

## 1. Files Created & Modified

### Created
- `src/lib/server/safeFetch.ts` — `safeFetch(url, init, opts)`, `validateSafeUrl`, exhaustive `isPrivateIp` (`net.BlockList` covering `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.0.0/24`, `192.168/16`, `198.18/15`, `224/4`, `240/4`, `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, dotted & hex IPv4-mapped IPv6 like `::ffff:7f00:1`, NAT64/6to4 embedded IPv4, plus decimal/hex/octal/shorthand IPv4 encodings), `redactSecrets`, and `sanitizeSnippet`. Connects directly to the single validated pinned IP with preserved `Host` header & TLS SNI `servername`, follows at most 3 manual redirects re-validating every hop and stripping cross-origin credentials, and enforces `AbortController` timeouts + streaming response byte caps.
- `src/lib/server/__tests__/safeFetch.test.ts` — 10 tests verifying exhaustive `isPrivateIp`, blocked encodings/ports/credentials/`http://`, `allowHttpLoopback` cloud-mode rejection, DNS pinning on live Node socket transport, redirect SSRF & hop limit, timeout & streaming byte limits, webhook retry cap (3 retries) with backoff & secret redaction, metadata webhook block with zero upstream body, and calendar env/header SSRF blocks.

### Modified
- `src/lib/server/security.ts` — Re-exports exhaustive `isPrivateIp` from `./safeFetch.js` and delegates `validateCalendarFeedUrl` to `validateSafeUrl`.
- `src/lib/server/grounding.ts` — Replaced `resolveRedirectSafely` network logic with `safeFetch(..., { method: 'HEAD' }, { maxRedirects, timeoutMs: 3000 })`.
- `src/lib/server/alertService.ts` — Routed `deliverSignedWebhook` through `safeFetch`, capped retries at 3 with exponential backoff + jitter + `overallDeadlineMs` (15s), stopped retries immediately on permanent SSRF/validation errors, and sanitized/capped `responseSnippet` (`<= 120` chars, key patterns redacted).
- `src/lib/server/app.ts` — Wired `safeFetch` + `lookupImpl` into Anthropic/OpenAI-compatible AI requests, `/api/news/wire`, `/api/alerts/evaluate`, `/api/alerts/webhook-test`, and `/api/calendar/events` (both header and env paths), sanitizing upstream error snippets.

---

## 2. Verification Outputs

### `npx tsc --noEmit && echo "TSC_EXIT=0" && npx vitest run`
```text
TSC_EXIT=0
 ✓ src/lib/__tests__/phase7LiveFeatures.test.tsx (15 tests) 1167ms
 ✓ src/components/__tests__/phase6BacktestingUi.test.tsx (9 tests) 896ms
 ✓ src/lib/__tests__/phase5TradingContextSync.test.tsx (2 tests) 274ms
 ✓ src/lib/server/__tests__/phase3Security.test.ts (9 tests) 272ms
 ✓ src/lib/server/__tests__/safeFetch.test.ts (10 tests) 283ms
 ...
 Test Files  32 passed (32)
      Tests  234 passed (234)
   Duration  41.18s
```
