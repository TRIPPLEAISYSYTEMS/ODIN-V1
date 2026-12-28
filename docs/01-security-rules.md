# 01 — Security Rules (ODIN Trading System)

Last updated: **2026-12-25**  
Owner: **ODIN Owner Admin (`tripple.ai.systems@gmail.com`)**

## 1. Is every field checked on the server before anything is saved, not just in the browser?
- **Yes.** Every backend API route validates request bodies using strict Zod schemas (`ChatInputSchema`, `CoachAnalysisInputSchema`, `ScoutBriefInputSchema`, `StrategyTranslateInputSchema`, `ParseDocumentInputSchema`, and database row validation schemas) before calling upstream providers or saving records.
- Per-route JSON payload caps are enforced on the Express server (`32 KB` to `256 KB` standard routes, `64 KB` default `/api/*`, `8 MB` strictly for `/api/strategy/parse-document`).
- Uploaded strategy documents are verified server-side for **allowed file type** (`PDF`, `PNG`, `JPEG`, `WebP`, `GIF`), **5 MB decoded binary limit**, and **actual file header signature (magic bytes)**—client-provided labels are never trusted alone.

## 2. What happens when someone types code into a form instead of a message?
- All UI rendering uses React's safe text escaping (no raw HTML injection sinks for user content).
- Outbound AI prompts wrap raw user text inside delimited `<user_data_input>` blocks instructing the model to treat it strictly as data.
- Malformed or spoofed uploads (such as HTML/script or SVG disguised as PDF/PNG) are rejected with `HTTP 400` before reaching the AI provider.
- HTTP security headers (Helmet CSP with strict `default-src 'self'`, `object-src 'none'`, `script-src-attr 'none'`) block inline script injection in production.

## 3. Where do passwords and keys live?
- **Never in source code.** Automated tests (`noHardcodedSecrets.test.ts`) scan `src/`, `server.ts`, `index.html`, `vite.config.ts`, and `Dockerfile` on every CI run to guarantee zero hardcoded API keys, JWTs, private keys, or `VITE_*` secret reads.
- Server infrastructure secrets (`SUPABASE_SERVICE_ROLE_KEY`, `ODIN_MASTER_KEY`, `ODIN_MASTER_KEY_PREV`) live strictly in host environment variables (`process.env`).
- User-supplied AI, Market Data, Calendar, and Webhook API keys are encrypted at rest with **AES-256-GCM** in the server vault (`user_secrets`) or client-side **PBKDF2 + AES-256-GCM** (`user_client_vault` / local vault), and API responses return only masked metadata (`last4`).
- Widget feed tokens are stored only as SHA-256 hashes and accepted strictly in the `Authorization: Bearer` header—never in URLs.

## 4. How many wrong passwords or excessive requests before a client is slowed down or locked?
- **General API routes:** `100` requests per `15 minutes` per authenticated user ID or client IP (`HTTP 429` once exceeded).
- **Encrypted secrets routes (`/api/secrets`):** `20` requests per `15 minutes` per user ID or client IP.
- **Sign-in brute-force protection:** Supabase Auth enforces built-in rate limiting on password and OTP attempts; OAuth uses PKCE flow.
- **AI concurrency protection:** Concurrent AI requests per user/IP are capped on the server with a `45s` timeout.

## 5. Is client data encrypted, and who installs updates and how often?
- **Encryption in transit:** All production traffic uses HTTPS/TLS.
- **Encryption at rest:** Supabase Postgres encrypts data at rest; user API keys receive an extra layer of application-level AES-256-GCM encryption.
- **Monitoring privacy:** Sentry error/performance monitoring is explicitly configured with `userInfo`, `cookies`, `httpHeaders`, `httpBodies`, `urlQueryParams`, and `genAI` inputs/outputs all **disabled**.
- **Updates owner & cadence:** The **ODIN Owner Admin** owns dependency and security updates:
  - **Every CI push to `main`:** Automated `npm audit --audit-level=high` blocks high/critical dependency vulnerabilities.
  - **Monthly review:** Run dependency checks and rotate/test backups.
  - **Critical security advisories:** Patched within `48 hours` of alert.
