# ODIN Trading System

**ODIN** is an institutional-style ICT & Smart Money Concepts trading journal, active trade tracker, risk-gate compliance workspace, and deterministic candle-based Backtest Lab built with React 19, TypeScript, Vite, and Express.

It runs **100% client-side on GitHub Pages** (with offline IndexedDB persistence, installable standalone PWA support for Android & PC, and optional Supabase cloud sync) or as a **full-stack Node/Docker service** for live market data proxying, AI strategy translation, live RSS feeds, and encrypted server-side credential storage.

> **Forking or deploying this repository yourself?**
> Follow the complete step-by-step **[Fork, Setup & User Guide](./SETUP_AND_FORK_GUIDE.md)** for GitHub Pages deployment, PWA installation, optional Supabase setup, full-stack hosting, and trading workflows.

---

## Core Capabilities

- **Active Trade Lifecycle Tracker & Auto-Logged Journal (`src/lib/tradeTracker.ts`, `src/components/ActiveTradesTracker.tsx`)**: Log an active setup (`ACTIVE`), track live or manual price checkpoints, monitor R-multiple progress, MFE/MAE excursions, and move-to-breakeven status, and automatically log final `WIN` / `LOSS` / `BREAKEVEN` outcomes into the Journal when SL, TP, or a manual close triggers.
- **Standalone Installable PWA (`vite-plugin-pwa`)**: Installable as a standalone app on Android, iOS, Windows, macOS, and Linux with offline support and automatic asset caching.
- **Risk Discipline & Prop Firm Gates (`src/lib/riskGate.ts`)**: Pre-trade enforcement for minimum R:R, risk % bounds, daily trade/loss limits, news blackout hooks, and prop firm static/trailing drawdown rules.
- **Multi-Account Ledger (`src/lib/ledger.ts`)**: Demo, Live, and Prop Firm accounts with deposit, withdrawal, adjustment, and P&L transaction history.
- **Deterministic Backtest Lab Engine (`src/lib/backtest/engine.ts`)**: Event-driven OHLCV candle simulation in a Web Worker with `validateStrictStrategy.ts`, Monte Carlo fan charts, walk-forward validation, and MT5/Dukascopy/TradingView CSV imports.
- **Pure Indicator & Causal Detector Library (`src/lib/indicators/`, `src/lib/detectors/`)**: Wilder RSI, SMA/EMA/WMA, MACD, Bollinger Bands, ATR, Stochastic, Donchian, Supertrend, VWAP, Swings, MSS, FVG, Order Blocks, and Liquidity Sweeps with `confirmationBarIndex` look-ahead protection.
- **Settings-First Credential Model (`Settings → Integrations & Secrets`)**: Zero hardcoded secrets and zero `VITE_*` build-time secrets. Keys are entered in-app and kept either in browser storage (with optional WebCrypto passphrase encryption) or encrypted per-user in PostgreSQL via AES-256-GCM (`ODIN_MASTER_KEY`).

---

## Deployment Modes: GitHub Pages vs. Full-Stack Server

| Capability | GitHub Pages (Static) | Full-Stack (`server.ts` / Docker) |
|---|---|---|
| Active Trade Tracker & Auto-Logged Journal | ✅ Included | ✅ Included |
| Risk Gates, Multi-Account Ledger & Prop Rules | ✅ Included | ✅ Included |
| Deterministic Backtest Lab (CSV Candles) | ✅ Included | ✅ Included |
| Standalone PWA Install (Android & PC) + Offline Mode | ✅ Included | ✅ Included |
| Optional Supabase Cloud Sync & Auth (`Settings → Platform Connection`) | ✅ Included | ✅ Included (plus `/api/public-config`) |
| Live TwelveData / OANDA Quote Polling & Candle Downloads | ❌ Requires server proxy | ✅ Included |
| AI Strategy Translator & News AI Chat (`/api/ai/*`) | ❌ Requires server proxy | ✅ Included |
| Live Economic Calendar & RSS News Proxy | ℹ️ Manual event entry | ✅ Included |
| AES-256-GCM Server Secrets Vault (`/api/secrets`) | ℹ️ Uses local WebCrypto vault | ✅ Included |

---

## Quick Start

### 1. Deploy Your Own Fork to GitHub Pages (Zero Backend)
1. **Fork** this repository to your GitHub account.
2. Open your fork's **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main` (or run **Actions → Deploy ODIN to GitHub Pages → Run workflow**).
4. GitHub Actions automatically builds `dist/` with the correct repository sub-path (`PUBLIC_BASE_PATH`) and publishes your live PWA URL (`https://<your-username>.github.io/<repo-name>/`).

### 2. Run Locally (Full-Stack Mode)

```bash
# Install dependencies
npm install

# Optional: copy infrastructure environment template if enabling Supabase or server vault
cp .env.example .env

# Run TypeScript typecheck
npx tsc --noEmit

# Run test suite with coverage thresholds
npx vitest run --coverage

# Run full-stack development server on http://localhost:3000
npm run dev

# Production static bundle build
npm run build
```

---

## Security & Public Repository Guarantees

- No API keys, tokens, personal identifiers, or `VITE_*` secrets exist in source code or static assets.
- `.gitignore` excludes `.env*` (except `.env.example`), `dist/`, `dev-dist/`, `.odin-cache/`, and local editor/tool folders.
- All user API keys (AI providers, market feeds, webhooks, economic calendar feeds) are configured strictly inside **Settings → Integrations & Secrets** after deployment.

See **[SETUP_AND_FORK_GUIDE.md](./SETUP_AND_FORK_GUIDE.md)** for full setup, Supabase migration, PWA install, and trading usage instructions.
