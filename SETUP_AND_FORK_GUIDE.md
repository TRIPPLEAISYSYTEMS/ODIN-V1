# ODIN Trading System — Fork, Setup & User Guide

Welcome to **ODIN Trading System**. This guide walks new users through forking this repository, deploying it to **GitHub Pages**, installing it as a standalone app on **Android and PC**, optionally connecting a private **Supabase** cloud database, optionally running the **full-stack Express/Docker server**, and using ODIN's core trading workflows.

---

## Table of Contents

1. [Choose Your Deployment Mode](#1-choose-your-deployment-mode)
2. [Option A: Fork & Deploy to GitHub Pages (Free Static Hosting)](#2-option-a-fork--deploy-to-github-pages-free-static-hosting)
3. [Install ODIN as a Standalone App (Android, iOS & PC)](#3-install-odin-as-a-standalone-app-android-ios--pc)
4. [Optional: Connect Your Own Supabase Cloud Database & Auth](#4-optional-connect-your-own-supabase-cloud-database--auth)
5. [Option B: Run Locally or Self-Host Full-Stack (`server.ts` / Docker)](#5-option-b-run-locally-or-self-host-full-stack-serverts--docker)
6. [Security Best Practices for Public Forks](#6-security-best-practices-for-public-forks)
7. [How to Use ODIN (Core Trading Workflows)](#7-how-to-use-odin-core-trading-workflows)

---

## 1. Choose Your Deployment Mode

ODIN works in two ways:

- **Static Mode (GitHub Pages)**: Best for zero-cost hosting, personal journaling, active trade lifecycle tracking, risk-gate validation, multi-account ledger tracking, CSV-based backtesting, offline PWA usage, and optional client-side Supabase cloud sync.
- **Full-Stack Mode (Local Node.js or Docker)**: Runs `server.ts` alongside the Vite app, adding server-proxied live TwelveData/OANDA quote auto-polling for active trades, historical market candle downloads, AI Strategy Translator (`/api/strategy/translate`), News AI feed proxying, HMAC webhook dispatch, and server-side AES-256-GCM secret encryption.

---

## 2. Option A: Fork & Deploy to GitHub Pages (Free Static Hosting)

This repository includes a pre-configured GitHub Actions workflow at `.github/workflows/deploy-pages.yml` that handles sub-path routing (`PUBLIC_BASE_PATH`), PWA manifest/icon paths, and SPA 404 fallback automatically.

1. Click **Fork** at the top-right of this GitHub repository to create your own copy.
2. In your forked repository, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. Ensure your default branch is `main` (or `master`). Trigger a build by either:
   - Pushing any commit to `main`/`master`, **or**
   - Opening the **Actions** tab → **Deploy ODIN to GitHub Pages** → **Run workflow**.
5. Once the workflow finishes, GitHub Pages will display your live HTTPS URL:
   - Project repo: `https://<your-username>.github.io/<your-repo-name>/`
   - User/Org repo (`<your-username>.github.io`): `https://<your-username>.github.io/`

> **How sub-paths work:** The workflow automatically detects your repository name and sets `PUBLIC_BASE_PATH="/<repo-name>/"` (or `/` for `<username>.github.io`), then copies `dist/index.html` to `dist/404.html` so refreshing deep routes does not fail.

---

## 3. Install ODIN as a Standalone App (Android, iOS & PC)

Because GitHub Pages serves ODIN over HTTPS with a configured Web App Manifest and service worker, you can install it directly like a native desktop or mobile app:

### Android (Chrome / Edge / Brave)
1. Open your ODIN URL in Chrome on Android.
2. Tap the **Install App** button in the top navigation bar (or open the browser `⋮` menu and choose **Install app** / **Add to Home screen**).
3. Launch **ODIN** from your Android app drawer with no browser address bar.

### PC — Windows, macOS & Linux (Chrome / Edge)
1. Open your ODIN URL in Chrome or Edge.
2. Click the **Install App** button in the ODIN header (or click the **Install** icon on the right side of the browser address bar).
3. ODIN opens in its own standalone desktop window and can be pinned to your Taskbar or Dock.

### iOS / iPadOS (Safari)
1. Open your ODIN URL in **Safari**.
2. Tap the **Share** icon (`□↑`), scroll down, and tap **Add to Home Screen**.

> **Offline & Local Data Note:** Without Supabase cloud sync, all trades, accounts, strategies, and journal records are stored locally in your browser's **IndexedDB**. Use **Settings → Data & Backups → Export JSON** regularly to back up your workspace across devices or before clearing browser storage.

---

## 4. Optional: Connect Your Own Supabase Cloud Database & Auth

You can sync trades, accounts, settings, custom instruments, and backtest runs across Android and PC even while hosting ODIN statically on GitHub Pages.

### Step 1: Create a Supabase Project
1. Sign up or log in at [supabase.com](https://supabase.com) and create a new project.
2. Wait for the database to finish provisioning.

### Step 2: Run Database Migrations in Order
Open your Supabase **SQL Editor**, create a new query, and run each file in `supabase/migrations/` in exact chronological order:

1. `supabase/migrations/20261025_initial_schema.sql` — Core tables (`profiles`, `trading_accounts`, `trades`, `strategies`, `journal_entries`, `user_settings`, `performance_metrics`) and Row Level Security (RLS) policies.
2. `supabase/migrations/20261115_phase5_schema_alignment.sql` — Additive columns, multi-account ledger fields, `user_instruments`, and `backtest_runs` tables with RLS.
3. `supabase/migrations/20261126_user_secrets.sql` — Encrypted `user_secrets` table used when running the full-stack `server.ts` backend.
4. `supabase/migrations/20261218_persistence_hardening.sql` — Adds `user_settings.preferences_meta` (for Trade Plan, Pre-Trading Checklist, Notification Preferences & integration metadata), creates `user_strategies` with RLS, and reloads the PostgREST schema cache.

### Step 3: Configure Authentication Redirect URLs
In your Supabase Dashboard, go to **Authentication → URL Configuration**:
- Set **Site URL** to your live app URL (e.g., `https://<your-username>.github.io/<your-repo-name>/` or `http://localhost:3000/`).
- Add both of the following to **Redirect URLs** (as needed):
  - `https://<your-username>.github.io/<your-repo-name>/**`
  - `http://localhost:3000/**`

*(Tip: During testing, if you do not have SMTP configured in Supabase, you can temporarily disable **Confirm email** under **Authentication → Providers → Email** to sign in immediately.)*

### Step 4: Link Supabase to ODIN
- **If using GitHub Pages (Static Mode):**
  1. Open your deployed ODIN app and go to **Settings → Integrations & Secrets**.
  2. Scroll to **Platform Connection (Supabase)**.
  3. Enter your **Supabase Project HTTPS URL** (`https://<project-ref>.supabase.co`) and **Supabase Public Anon Key** (from Supabase **Project Settings → API**).
  4. Click **Save Supabase Override**.
  5. Click **Cloud Sync** in the top header to create an account or sign in.
  6. ⚠️ **Never** paste your `SUPABASE_SERVICE_ROLE_KEY` into the browser UI or commit it to a public repository.

- **If running Full-Stack Mode (`server.ts`):**
  Configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `ODIN_MASTER_KEY` inside your private server `.env` file (see Section 5). The frontend will automatically hydrate at runtime from `/api/public-config`.

---

## 5. Option B: Run Locally or Self-Host Full-Stack (`server.ts` / Docker)

Run the Node.js Express server if you want live TwelveData/OANDA price auto-polling, historical market downloads, AI Strategy Translation, News AI chat, live RSS wire fetching, and server-side AES-256-GCM secret storage.

### Prerequisites
- **Node.js 22+** and **npm** (or **Docker**)

### Local Setup

```bash
# 1. Clone your fork
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>

# 2. Install dependencies
npm install

# 3. Create local environment file (ignored by git)
cp .env.example .env
```

Edit `.env` to set infrastructure options:
- `PORT="3000"`
- If enabling Supabase Cloud Auth + Server Secrets Vault:
  - Generate a 32-byte master key:
    ```bash
    openssl rand -base64 32
    ```
  - Set `ODIN_MASTER_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.env`.
- Do **not** add Gemini, OpenAI, Anthropic, TwelveData, or OANDA keys to `.env` — enter those directly inside **Settings → Integrations & Secrets** once the app is running.

Start the server:

```bash
# Development mode (Express + Vite middleware on port 3000)
npm run dev

# Or Production mode
npm run build
npm start
```

### Docker Self-Hosting (Render, Railway, Fly.io, VPS)
A production multi-stage `Dockerfile` is included:

```bash
docker build -t odin-trading-system .
docker run -d \
  -p 3000:3000 \
  --env-file .env \
  -v odin_cache:/app/.odin-cache \
  --name odin \
  odin-trading-system
```

Verify server health at `GET /healthz` (`{"status":"ok"}`).

---

## 6. Security Best Practices for Public Forks

Because your forked repository on GitHub Pages must be public on free GitHub plans (or may be intentionally public):

1. **Never commit `.env` files**: `.gitignore` already ignores `.env*` while keeping `.env.example`. Always verify `git status` before pushing.
2. **Never use `VITE_*` secret environment variables**: Vite embeds `VITE_*` values directly into public JavaScript bundles (`dist/assets/*.js`). ODIN enforces a test (`src/lib/__tests__/noHardcodedSecrets.test.ts`) that rejects any `VITE_` reads in source files.
3. **Never place private keys in `public/`**: Everything in `public/` is published verbatim to GitHub Pages.
4. **Never expose `SUPABASE_SERVICE_ROLE_KEY` or `ODIN_MASTER_KEY`**: Only use these on a private backend server (`server.ts`). In static GitHub Pages mode, only use the public **Supabase Anon Key** (protected by PostgreSQL Row Level Security).
5. **Local Vault Encryption**: When storing provider keys locally in static mode, enable passphrase encryption in **Settings → Integrations & Secrets → Local Encrypted Vault** to protect credentials with browser WebCrypto AES-GCM.

---

## 7. How to Use ODIN (Core Trading Workflows)

### A. Logging & Tracking an Active Trade Until Close
1. Click **+ Log Trade** in the header and select your trading account, instrument, direction (`BUY` / `SELL`), **Entry Price**, **Stop Loss**, **Take Profit**, and **Risk %**.
2. Confirm the **Risk Gate** checks (minimum R:R, kill-zone window, daily loss/trade caps, drawdown gates). If an overridable gate triggers, you can supply a documented override reason.
3. Save with outcome **`ACTIVE`** to launch live position tracking.
4. Inside the **Active Trade Monitor** (available on both **Dashboard** and **Journal**):
   - **Automatic tracking (Full-Stack with Market Feed)**: Enable a TwelveData or OANDA feed in **Settings → Integrations & Secrets**; ODIN polls live prices automatically.
   - **Manual tracking (Static GitHub Pages / Offline)**: Enter current price checkpoints (`Track Price`) at any time to compute live unrealized R, unrealized P&L, MFE/MAE excursions, and automatic milestone logs (`50% to TP`, `+1.0R`, `+2.0R`, `Approaching SL`).
   - Click **Move SL to BE** once price moves in your favor to lock risk at entry (`0R`).
5. **Automatic Journal Outcome Logging**: As soon as a tracked price touches **Stop Loss** or **Take Profit** (or when you click **Close @ Market / Target / BE**), ODIN immediately resolves the trade as **`WIN`**, **`LOSS`**, or **`BREAKEVEN`**, stamps exact exit price, realized R, net P&L USD, and hold duration, appends an audit summary to the Journal, and updates your account balance and equity curve.

### B. Deterministic Backtest Lab
1. Open the **Backtest Lab** tab.
2. Select a saved strategy or compose rules in the **Strategy Definition Editor** (validated live by `validateStrictStrategy.ts`).
3. Supply historical OHLCV candles via:
   - **CSV Import** (supports MetaTrader 5, Dukascopy, and TradingView CSV exports — works 100% offline on GitHub Pages), or
   - **Market Data Provider** (TwelveData / OANDA in full-stack mode).
4. Optionally import a dated high-impact economic news CSV (`date, time, impact, currency, [title]`) for news blackout filtering.
5. Run the simulation in a non-blocking Web Worker, inspect Monte Carlo & Walk-Forward panels, replay individual trades on real candles, or send any consolidated position to your Journal.

### C. Backups & Portability
- Open **Settings → Data & Backups** to export a full JSON workspace snapshot (accounts, trades, strategies, custom instruments, preferences — secrets excluded by design) or import a backup using **Merge** (non-destructive) or **Replace** mode.
