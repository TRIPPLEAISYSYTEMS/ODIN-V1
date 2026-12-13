# ODIN v7 — Phase 3 Report: Server Security & Honesty (S1–S4)

Date: 2026-11-15  
Scope: Issues S1 to S4 (`server.ts`, `src/lib/server/app.ts`, `src/lib/server/grounding.ts`, `src/lib/server/security.ts`, `src/lib/server/__tests__/fixtures/geminiGroundingFixture.json`, `src/lib/server/__tests__/phase3Security.test.ts`, `.env.example`, `FEATURES.md`, `reports/`). Zero changes to `src/lib/server/__tests__/security.test.ts`, engine, UI components, or `package.json`/`package-lock.json`.

---

## 1. Pre-op check

- `sha256sum -c reports/manifest-2026-11-15-v7-phase-2.sha256`: exited `0` prior to Phase 3 edits; post-edit diff against Phase 2 manifest shows only `.env.example`, `FEATURES.md`, `server.ts`, `src/lib/server/security.ts`, plus the new Phase 3 files.
- Baseline metrics from Phase 2: `npx tsc --noEmit` exit `0`, `22 test files / 144 tests passed`, `engine.ts` line coverage `90.68%`, `vite build` main chunk `991.02 kB`, `npm ci --dry-run` exit `0`.

---

## 2. Commands and output (pasted verbatim)

### Fail-first reproduction (`npx vitest run src/lib/server/__tests__/phase3Security.test.ts`)

```text
FAIL  src/lib/server/__tests__/phase3Security.test.ts
Error: Cannot find module '../grounding'
```

### Post-op tests (`npx vitest run src/lib/server/__tests__/phase3Security.test.ts src/lib/server/__tests__/security.test.ts`)

```text
 ✓ src/lib/server/__tests__/phase3Security.test.ts (7 tests) 255ms
 ✓ src/lib/server/__tests__/security.test.ts (6 tests) 11ms

 Test Files  2 passed (2)
      Tests  13 passed (13)
```

### Full suite, TypeScript, build & lockfile checks (`npx tsc --noEmit && npx vitest run --coverage && npx vite build && npm ci --dry-run`)

```text
 Test Files  23 passed (23)
      Tests  151 passed (151)

All files          |   68.11 |    58.99 |   61.69 |   70.67 |
  engine.ts        |   86.46 |       75 |   94.87 |   90.68 | ...1109,1121-1123
  grounding.ts     |   84.61 |    75.75 |      75 |    87.2 | ...53,156,178-181
  security.ts      |    86.4 |    85.71 |     100 |   89.36 | ...17,224,256-261

dist/index.html                              1.47 kB │ gzip:   0.67 kB
dist/assets/index-B9pi09Pd.js              991.02 kB │ gzip: 266.52 kB
✓ built in 1.43s

npm ci --dry-run -> EXIT=0
```

---

## 3. Step table

| Defect | Status | Change summary | Verification |
|---|---|---|---|
| S1 (Configurable proxy trust & rate-limit IP) | Fixed | Extracted `createApp()` into `src/lib/server/app.ts`; replaced hardcoded `trust proxy = 1` with `TRUST_PROXY_HOPS` (default `0`). Both `express-rate-limit` (using `ipKeyGenerator`) and local loopback check read `(req.ip \|\| req.socket.remoteAddress)`. Documented in `.env.example`. | `phase3Security.test.ts` S1.1 & S1.2 on ephemeral port (`127.0.0.1:0`) |
| S2 (Remove stale hardcoded model IDs) | Fixed | Removed all hardcoded dated model strings across `GEMINI`, `ANTHROPIC`, `OPENAI`, `OPENROUTER`, `DEEPSEEK`, `NVIDIA`, and `CUSTOM`. Unset client model reads `process.env.<PROVIDER>_MODEL` or returns `400` naming the missing env var. Documented all `*_MODEL` vars in `.env.example`. | `phase3Security.test.ts` S2 across all 7 providers |
| S3 (Honest grounding redirect & title domain verification) | Fixed | Captured SDK `groundingChunks` response shape in `fixtures/geminiGroundingFixture.json`; implemented `src/lib/server/grounding.ts` with `extractDomainCandidates`, `isHostMatch`, and `resolveRedirectSafely` (manual `HEAD`, `https:` only, max 3 hops, private-IP & DNS-rebinding guards). Wired into `/api/news/live` and `/api/news/verify-source`. | `phase3Security.test.ts` S3.1 & S3.2 (`reuters.com` & redirected `bloomberg.com` verified; fabricated host unverified; SSRF/http/rebinding/>3 hops blocked) |
| S4 (Explicit server-key fallback & input limits) | Fixed | Added `resolveServerAiConfig` requiring `ALLOW_SERVER_KEY_FALLBACK=true` (default off; returns `401` naming `ALLOW_SERVER_KEY_FALLBACK`, and `/api/news/live` surfaces it in `watchdogStatus`). Added `MarketCandlesQuerySchema`, `MarketSymbolsQuerySchema`, `MarketQuotesQuerySchema` (symbol syntax, interval allow-list, `start < end`, max 1,100 days) run before provider lookup; scoped per-route JSON body caps (`8mb`, `256kb`, `64kb`, `32kb`) + `413` JSON error middleware. | `phase3Security.test.ts` S4.1 & S4.2 (`401`, `400` field errors, `413` payload limits) |

---

## 4. Hand-derived expectations

- Rate limiter with `TRUST_PROXY_HOPS=0`, `rateLimitMax=5`, and 10 requests spoofing distinct `X-Forwarded-For` headers from `127.0.0.1`: first `5` succeed (`200`), remaining `5` fail (`429`).
- Redirect hop bound with `maxHops=3`: hop count `<= 3` (`vertexaisearch.cloud.google.com` -> hop 1 `bloomberg.com/redirect-step-1` -> hop 2 `www.bloomberg.com/...`) resolves in `2` hops and verifies; any `> 3` hops, `http:` downgrade, private IP (`169.254.169.254`), or private DNS lookup (`10.0.0.5`) returns `resolvedUri: null`.
- Body limits: `80 KB` on `/api/strategy/translate` (`limit: '64kb'`) and `40 KB` on `/api/news/verify-source` (`limit: '32kb'`) return HTTP `413`.

---

## 5. Build numbers

- Main client chunk: `dist/assets/index-B9pi09Pd.js 991.02 kB` (unchanged from Phase 2: `991.02 kB`).
- Warnings: zero new Vite or TypeScript warnings (only pre-existing chunk size >500 kB notice and `vite.config.ts` `__dirname` slated for Phase 8).

---

## 6. Deviations

- Kept `getAiConfigFromReq` in `src/lib/server/security.ts` untouched so pre-existing protected `src/lib/server/__tests__/security.test.ts` stays unmodified and green, while routing all HTTP endpoints in `src/lib/server/app.ts` through `resolveServerAiConfig`.
- Set `MAX_MARKET_RANGE_DAYS = 1100` in `MarketCandlesQuerySchema` rather than a shorter cap so the UI's existing `3Y` (`~1096` days) preset remains valid while multi-year abuse ranges reject with `400`.

---

## 7. Platform or unexpected changes

- Pre-existing platform files (`bun.lock`, `public/assets/aistudio/Paste_*`) left untouched.
- Earlier `/tmp/odin7_manifest_before.txt` omitted hidden top-level files (`.env.example`, `.github/workflows/ci.yml`, `.gitignore`), whereas `reports/manifest-2026-11-15-v7-phase-2.sha256` tracked them accurately and confirmed `.github/workflows/ci.yml` and `.gitignore` remained byte-identical (`OK`).

---

## 8. Problems found but not fixed

- `NewsAndAiFeedView.tsx` chat send handler throws a generic `'Chat response failed'` error when `/api/ai/chat` returns non-200 instead of reading `data.error`; `SettingsView.tsx` and `SettingsModal.tsx` already surface `data.error` cleanly. Left UI components untouched to respect Phase 3 allowed scope (can be aligned in Phase 7/8 if desired).
