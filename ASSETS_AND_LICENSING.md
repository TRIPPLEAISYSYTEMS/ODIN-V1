# Media Assets, Icons & Third-Party SDK Inventory

This file tracks all bundled media assets and third-party dependencies in the repository so the operator can verify ownership/licensing prior to commercial distribution.

## 1. Bundled Visual Assets (`/public`)

Zero external stock photography directories (`src/assets/`, stock JPEGs/WebPs) exist in this repository. Only the application sigil and generated PWA icons are bundled:

| Asset Path | Format | Usage | License / Origin Verification Checklist |
| :--- | :--- | :--- | :--- |
| `public/icon.svg` | Vector SVG | Browser favicon & vector app mark | [ ] Confirm original/commissioned ownership before commercial release |
| `public/odin-sigil.png` | Raster PNG (1.04 MB) | Background watermark (`aria-hidden="true"`) & ODIN Sigil badge (`alt="ODIN Sigil"`) | [ ] Confirm original/AI-generated commercial usage rights or replace with owned brand artwork |
| `public/apple-touch-icon.png` | Raster PNG | iOS home-screen touch icon | [ ] Confirm derived from `odin-sigil.png` / `icon.svg` with valid rights |
| `public/pwa-192x192.png` | Raster PNG | Web App Manifest 192px icon | [ ] Confirm derived from `odin-sigil.png` / `icon.svg` with valid rights |
| `public/pwa-512x512.png` | Raster PNG | Web App Manifest 512px icon | [ ] Confirm derived from `odin-sigil.png` / `icon.svg` with valid rights |
| `public/pwa-maskable-512x512.png` | Raster PNG | Web App Manifest maskable icon | [ ] Confirm derived from `odin-sigil.png` / `icon.svg` with valid rights |

> Note: User-uploaded chart screenshots (`TradeScreenshot`) and strategy attachments are supplied strictly by the authenticated user and stored locally in IndexedDB or in the user's private Supabase storage bucket.

---

## 2. Third-Party SDK & External Script Audit

No advertising networks, session-replay tools, or third-party behavioral analytics trackers (Google Analytics, Meta Pixel, Mixpanel, Segment, Hotjar) are installed or loaded.

| Dependency / Host | Type | License | Data & Consent Notes |
| :--- | :--- | :--- | :--- |
| `react`, `react-dom` | UI Runtime | MIT | Local execution only |
| `lucide-react` | Icon Library | ISC | Local SVG icons (`aria-hidden="true"` on decorative glyphs) |
| `motion` | Animation | MIT | Local animations; respects `prefers-reduced-motion` |
| `idb` | IndexedDB Wrapper | ISC | Local browser journal & cache storage |
| `@supabase/supabase-js` | Cloud Auth & DB Client | MIT | Optional; only initializes when user/operator configures Supabase project |
| `@google/genai` | Server AI SDK | Apache-2.0 | Server-side `/api/*` proxy only when user invokes AI features |
| `express`, `helmet`, `express-rate-limit`, `zod`, `dotenv` | Backend & Security | MIT | Server security headers (CSP, rate limiting, schema validation) |
| TradingView Widget (`https://s3.tradingview.com/tv.js`) | External Chart Embed | Third-Party TOS | **Gated behind user cookie/external embed consent (`thirdPartyEmbeds`)** |
| Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) | Web Fonts | SIL OFL (fonts) | Optional external stylesheet fetch; consider self-hosting with `@fontsource` for zero-external-request GDPR strict mode |
