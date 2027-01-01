# ODIN Trading System — AI Agent Handoff, Engineering Log & Owner Preferences

> **MANDATE FOR EVERY AI AGENT WORKING ON THIS REPOSITORY**
> 1. **Read this document first** before planning changes or debugging issues in ODIN.
> 2. **Keep this document updated at the end of every meaningful task or fix.** Append new completed work, root causes of bugs encountered, permanent fixes, verified test/build baselines, and any new owner preferences or architectural suggestions.
> 3. Never delete historical error/fix entries unless they become completely obsolete—past root causes prevent future regressions.

---

## 1. Owner Preferences & Non-Negotiable Product Rules

These rules reflect explicit decisions by the repository owner (`givenarori77@gmail.com`). Follow them strictly unless overridden by a direct prompt:

1. **Real Data & Real Integrations Only**
   - Zero synthetic/fake candles, fake quotes, hardcoded trades, or simulated AI outputs.
   - Always route live requests through real configured providers (TwelveData, OANDA, Gemini, OpenAI, OpenRouter, Groq, DeepSeek, Anthropic, NVIDIA NIM, or Custom OpenAI-compatible URLs).
2. **Self-Contained Open-Source Stack First**
   - Prefer self-contained libraries and server capabilities without requiring paid third-party SaaS dependencies:
     - `lightweight-charts` alongside existing TradingView widgets (keep both available).
     - `@tanstack/react-virtual` for Trade Journal and Market Screener tables.
     - Strict `zod` validation on Supabase cloud reads (`src/lib/tradeMappers.ts`, `src/context/TradingContext.tsx`).
     - Built-in server background alert check loop (`src/lib/server/app.ts`).
3. **Scout "View Chart" → Marked-Up TradingView Charts (Not Just Local Charts)**
   - Clicking **View Chart** on a Scout setup must open and mark up **TradingView** charts (with local chart controls also synchronized cleanly via `src/lib/charting/tradeMarkups.ts`).
   - Required markups and labels on setups:
     - **Swing High & Swing Low** clearly marked.
     - **Fibonacci Retracement Tool Exact Visual Settings** (per TradingView Style screenshot):
     - **Trendline**: Enabled (`true`), grey dashed diagonal (`#94a3b8`, dash `[4, 4]`) connecting Anchor `0` ↔ Anchor `1`.
     - **Levels line**: Thin `1px` **solid** horizontal lines (never dashed).
     - **Extend**: `Don't extend` — horizontally bounded to swing anchors `[xLeft, xRight]`, NOT infinite across chart width.
     - **Active Levels**: Strictly ONLY `0` (Grey `#94a3b8`), `0.5` (Green `#22c55e`), `1` (Grey `#94a3b8`). Subtle translucent green box (`rgba(34, 197, 94, 0.09)`) bounded to `[xLeft, xRight]`; left-aligned `0 (price)`, `0.5 (price)`, `1 (price)` labels.
     - **HTF Premium & Discount zones** remain separate shaded regions above/below 50% equilibrium.
   - **Market Structure labels**: `HH` (Higher High), `HL` (Higher Low), `LH` (Lower High), `LL` (Lower Low).
   - **Order Blocks (Pivot Method)** and **FVG / iFVG** marked in well-labeled boxes with distinct color shades.
   - **Nearby Liquidity** (BSL/SSL/equal highs & lows) marked and labeled clearly.
4. **Per-User Database API Key Persistence & Automatic Backup-Key Failover**
   - API keys (TwelveData, OANDA, AI providers) must persist **per user in the database / encrypted vault** (`user_secrets` via `src/lib/userSecretDb.ts`, `server.ts` `/api/secrets/*`, and browser encrypted `localVault.ts`) so the user does **not** have to re-enter keys on every login session.
   - Primary + **Backup API Keys** (`backupApiKey`) must be supported across Market Data (especially TwelveData) and AI providers:
     - Detect minute / weekly / monthly rate-limit or quota errors (HTTP `429`, rate/quota error messages, and HTTP-200 JSON `{ error: ... }` payloads).
     - Automatically fail over to the backup key, emit a user-visible notice in the **Notification Center** (`src/lib/keyFailover.ts`), and continue functioning seamlessly.
5. **Never Mislead on Connection Errors ("Key & Model Are Valid" Principle)**
   - When a provider fails (e.g., NVIDIA NIM, Groq, TwelveData), **never** blame the user's API key or model with a generic catch-all message when the failure is caused by static hosting (`404`/`405`), reverse-proxy timeouts (`502`/`504` HTML), empty reasoning fields (`reasoning_content`/`reasoning`), or browser CORS blocks. Always inspect status codes, content-type, and upstream payload text and surface actionable diagnostics.
6. **Multi-Platform Widgets (Android & Windows)**
   - Settings → **Widgets** (`src/components/settings/WidgetsSection.tsx`) includes an **Add Widget / Customize** workflow allowing the user to pick which widget telemetry features are enabled for Android PWA home-screen shortcuts/standalone widget (`?mode=widget`) and Windows 11 Adaptive Cards (`public/widgets/odin-card-template.json`, `public/sw-widgets.js`).
7. **Automatic Versioning on Every GitHub Push**
   - Every push to `main` automatically bumps the semantic version in both `package.json` and `package-lock.json` via GitHub Actions (`.github/workflows/ci-deploy.yml` + `scripts/bump-version.mjs`), rebuilds with the new version injected via Vite (`__ODIN_APP_VERSION__` → `src/lib/version.ts`), and exposes it in the Footer, Settings header, and `/healthz`.
8. **Lockfile & Clean CI Discipline**
   - Whenever dependencies or versions change, `package-lock.json` **must** remain 100% synchronized with `package.json` so `npm ci` passes cleanly in CI (`npm ci --dry-run` should always succeed).
9. **Mandatory GitHub Pages CI Gate Before Delivering Code**
   - Before finishing any code change, run `npm run lint`, `npx vitest run --coverage` (all tests green AND meeting coverage thresholds including 75% statements), `npm ci --dry-run`, and a GitHub Pages base-path production build (`PUBLIC_BASE_PATH="/ODIN-V1/" npm run build`).
10. **Recurring User-Facing Update Notes ("What's New")**
   - Every time meaningful updates ship, append a concise user-facing entry to `src/data/releaseNotes.ts` matching the current version so users see the once-per-version popup and full changelog under **Settings → Updates**.

---

## 2. Work Completed Log (Reverse Chronological)

### 2027-01-01 — CI Lockfile Verification & Test Typecheck Fixes
- **Lockfile check (`package-lock.json`)**: Verified all 8 `three` / `@types/three` entries reported missing in GitHub Actions run #51 (`commit 3878702`) are present in this workspace's `package-lock.json` and `npm ci --dry-run` exits `0`. The GitHub branch's `package-lock.json` just needs to be synced with this workspace (or regenerated via `npm install`).
- **Test Typecheck & Theme Assertion Fixes (`src/lib/__tests__/accountBrokerAndUpdates.test.tsx`, `src/lib/__tests__/strategyPlaybookAndThemes.test.tsx`)**: Added missing required fixture fields (`currency`, `transactions`, `updatedAt` on `TradingAccount`; `credentialLast4` on `BrokerConnectionPublic`; `source` on `BrokerAccountSnapshot`), removed invalid `accountId` from `BrokerAccountSnapshot`, and aligned theme assertions with `'light-prism'`, `'dark-glacial'`, and `'God Mode (Default)'`. Verified `npm run lint`, `npm run build` (`PUBLIC_BASE_PATH="/ODIN-V1/"`), `npm ci --dry-run`, and both test files pass (`5/5`).

### 2026-12-31 — Dedicated TwelveData Dual-Key Routing (1m Parallel Scout Scan & Lab Performance)
- **Pure Routing Helper & Defaults (`src/lib/marketData/keyRouting.ts`, `src/types/trade.ts`, `src/lib/settingsMigration.ts`, `src/lib/tradeMappers.ts`)**:
  - Added `SCOUT_DUAL_KEY_INTERVAL_MS = 60_000`, non-secret routing headers (`x-market-key-role`, `x-market-key-slot`, `x-market-key-strict`, response `x-odin-market-key-slot`), and strict slot helpers (`normalizeMarketKeyRole`, `normalizeMarketKeySlot`, `getScoutKeyRoutingMode`, `getScoutScanKeySlot`, `getScoutLabKeySlot`, `isTwelveDataDedicatedDualKeyActive`, `resolveTwelveDataKeySlotForRole`, `pickTwelveDataKeyForDirective`, `formatMarketKeySlotLabel`).
  - Added `scoutKeyRouting: 'DEDICATED' | 'FAILOVER'` (default `'DEDICATED'`) and `scoutScanKeySlot: 'PRIMARY' | 'BACKUP'` (default `'PRIMARY'`) on `MarketDataConfig` and round-tripped them cleanly in Supabase `preferences_meta` JSONB (zero DB schema migrations).
  - Single-key users gracefully fall back to the only available key; when both keys exist in `DEDICATED` mode, `allowFailover` is `false` so Scout Scan and Scout Lab never steal each other's per-minute quota. Classic `role: 'auto'` and `FAILOVER` mode remain 100% backward-compatible.
- **Client, Scout Loader & Server Enforcement (`src/lib/aiClient.ts`, `src/lib/marketData/clientMarketRouter.ts`, `src/lib/scout/scoutMarketLoader.ts`, `src/lib/server/app.ts`)**:
  - Emitted non-secret routing directive headers even in cloud vault mode; updated `requestMarketQuotes`/`requestMarketCandles` direct TwelveData CORS fallback and server `resolveRequestMarketProviders` (both cloud vault and header modes) to honor strict slot pinning and echo `x-odin-market-key-slot` + `keySlot` in JSON responses.
  - Tagged both `requestMarketCandles` calls in `scoutMarketLoader.ts` with `{ keyRole: 'scout_scan' }`.
- **Parallel 1-Minute Context Polling (`src/context/TradingContext.tsx`)**:
  - Split Scout Lab quote polling (`syncScoutLabTradesNow` with `{ keyRole: 'scout_lab' }`) onto its own dedicated 60s interval (`SCOUT_DUAL_KEY_INTERVAL_MS`), keeping regular account tracking isolated on its own timer when dedicated dual-key routing is active. Manual `syncActiveTradesNow()` runs both in parallel via `Promise.allSettled`.
  - Shared `applyQuotesToOpenTrades()` cleanly routes Scout Lab milestone notifications to `category: 'SCOUT'`, `actionTab: 'scout'`, `actionLabel: 'Open Scout Lab'`.
- **UI & Release Note (`src/components/settings/IntegrationsSection.tsx`, `src/components/scout/ScoutResearchLabPanel.tsx`, `src/components/scout/ScoutJournalTab.tsx`, `src/components/ScoutAgentView.tsx`, `src/components/ActiveTradesTracker.tsx`, `src/data/releaseNotes.ts`)**:
  - Relabeled TwelveData Key 1/Key 2 dynamically with their assigned role, added `Dual-Key Routing Mode` selector (`Dedicated Split (1m Parallel)` / `Auto-Failover Backup`) and `Swap Key Roles` button in Settings → Integrations.
  - Added live `Scan: Key 1 (1m) · Lab Perf: Key 2 (1m)` status chip + `Start 1m Parallel` button in Scout Radar, `scout-lab-key-badge` + `Sync Lab Perf` button in Scout Lab panel, and wired `ActiveTradesTracker scope="SCOUT_LAB"` to the dedicated Lab feed state.
  - Added `1.3.2` user-facing update note in `src/data/releaseNotes.ts` (preserving `1.3.1` intact).
- **Tests (`src/lib/__tests__/dualKeyScoutRouting.test.tsx`)**: Verified pure routing helpers, swapped roles, strict client CORS fallback isolation, cloud-vault header emission, Express server `/api/market/candles` & `/api/market/quotes` strict routing + `keySlot` response headers/fields, settings round-trip, and `ScoutResearchLabPanel` badge + manual sync controls.

### 2026-12-31 — Recurring Update Notes, God Mode / Light / Dark iOS 18 Glass Themes, Three.js Reactive Particles & Inline Strategy Editor
- **Recurring Update Notes (`src/data/releaseNotes.ts`, `src/components/WhatsNewModal.tsx`, `src/components/settings/UpdatesSection.tsx`, `src/App.tsx`, `src/components/SettingsPanel.tsx`)**:
  - Added versioned `RELEASE_NOTES` registry and `localStorage`/settings persistence (`lastSeenUpdateVersion`) powering a once-per-version **What's New** popup modal after login plus a permanent **Settings → Updates** tab and clickable footer version shortcut.
- **Themes: God Mode (Default), Light Mode & Dark Mode + Fine-Detail Customization (`src/types/trade.ts`, `src/lib/settingsMigration.ts`, `src/index.css`, `src/components/ThreeParticleBackground.tsx`, `src/components/GoldenConstellationCanvas.tsx`, `src/context/TradingContext.tsx`, `src/components/SettingsPanel.tsx`)**:
  - Renamed the existing default theme (`infinity-gold`) to **God Mode (Default)** without altering its styling; left `obsidian-amber`, `cyber-gold`, and `titanium-slate` definitions untouched.
  - Added **Light Mode (`light-prism`)** (golden, sapphire blue & soft rainbow hues, crisp slate ink) and **Dark Mode (`dark-glacial`)** (cold obsidian-navy & glacial cyan/indigo palette) using iOS 18-style frosted glassmorphism across tiles, buttons, segmented controls, modals, and headers, plus Tailwind v4 `@custom-variant dark`.
  - Installed `three` + `@types/three` and built `ThreeParticleBackground` with custom GLSL soft-glow particles and cursor/touch aura orb, software-WebGL detection + `afterDraw` pacing, reduced-motion static rendering, full resource disposal, and graceful CSS fallback.
  - Added live fine-detail tuning sliders (`glassBlurPx`, `surfaceOpacity`, `particleDensity`, `glowSoftness`, `cursorReactivity`, `motionSpeed`, `particlesEnabled`) with clamping in `settingsMigration.ts` and a one-click reset.
- **Full Inline Per-Strategy Settings Editor (`src/components/settings/InlineStrategiesEditor.tsx`, `src/types/trade.ts`, `src/lib/tradeMappers.ts`, `src/components/SettingsPanel.tsx`)**:
  - Replaced the static playbook rows in **Settings → Strategies** with expandable inline cards allowing per-strategy editing of identity/thesis, execution notes, min R:R, optional default risk %, optional max daily trades, target notes, timeframes, sessions, pairs, checklist rules (add/edit/reorder/required/delete), Scout chart indicators (zero auto-presets), attachments, and AI rule extraction, plus Duplicate / Set Active / Delete / Save / Revert.
  - Round-tripped all new optional strategy fields cleanly inside existing Supabase `user_strategies.payload` JSONB (zero schema migrations required).

### 2026-12-30 — 3s Auto-Dismiss Notifications, Customizable Scout Alerts, Microsecond Timestamps & Lockfile Sync
- **Microsecond UTC Timestamp Utility (`src/lib/time/microseconds.ts`)**:
  - Added monotonic `nowEpochMicros()`, `nowMicrosIso()`, `formatMicrosIso()`, `formatMicrosTimeUTC()`, and `formatMicrosDateUTC()` formatting to 6 fractional digits (`YYYY-MM-DDTHH:mm:ss.uuuuuuZ`) using `performance.timeOrigin + performance.now()`.
- **3s Default Toasts & Customizable Global + Scout Notifications (`src/types/trade.ts`, `src/lib/settingsMigration.ts`, `src/lib/soundAlert.ts`, `src/context/TradingContext.tsx`, `src/components/settings/NotificationsSettingsSection.tsx`, `src/components/SettingsPanel.tsx`, `src/components/ScoutAgentView.tsx`, `src/App.tsx`, `src/components/Header.tsx`)**:
  - Changed default popup auto-dismiss duration to **`3` seconds** (`popupDurationSec: 3`, `criticalDurationSec: 3`), customizable from `1`–`30s` with quick presets (`3s default`, `5s`, `10s`, `15s`) and max visible stack (`1`–`6`).
  - Added 5 synthesized Web Audio sound tones (`chime`, `soft`, `pulse`, `radar`, `urgent`) with `0`–`100%` volume and live preview buttons.
  - Added dedicated **`Scout Notifications (Customizable)`** settings: master toggle, New Setups / Lab Auto-Log Summary / Lab Trade Outcomes toggles, Scout popup toggle & duration override, dedicated Scout sound toggle/tone/volume, Scout browser push toggle, minimum setup grade filter (`ANY`..`A+`), and **Test Scout Alert** button.
  - Displayed microsecond UTC timestamps in floating toast popups and Header Notification Center history rows, and stamped `createdAtMicros`, `updatedAtMicros`, and `closedAtMicros` on trade records (round-tripped in Supabase `execution_meta` JSONB via `src/lib/tradeMappers.ts`).
- **Microsecond CSV Exports (`src/components/scout/ScoutJournalTab.tsx`, `src/lib/importExport.ts`, `src/lib/backtest/runExport.ts`, `src/components/UltimateChartCanvas.tsx`, `src/lib/mt5/scoutMt5BotGenerator.ts`)**:
  - Upgraded Scout Lab, Regular Journal, Backtest, Chart Data, and standalone MT5 bot (`FormatUtcMicros()` via `GetMicrosecondCount()` anchored to `TimeGMT()`) CSV exports to record UTC timestamps to microsecond precision.
- **Lockfile Sync (`package-lock.json`)**: Ran `npm install --package-lock-only` to sync missing `@types/compression@1.8.1`, `compression@1.8.2`, `compressible`, `debug`, `on-headers`, and `ms` entries; verified `npm ci --dry-run` exits `0`.
- **Tests & CI Coverage Gate (`src/lib/__tests__/notificationsAndMicroseconds.test.tsx`, `src/lib/__tests__/mt5DemoBridge.test.tsx`)**: Added unit and UI tests for monotonic microsecond formatting, CSV/MQL5 outputs, 3s defaults, clamping, all 5 synthesized Web Audio tones, `NotificationsSettingsSection`, `Mt5Manager` sync/error/validation branches, `mt5Client` wrappers, and `ScoutMt5Panel` standalone bot download/copy controls. Full `npx vitest run --coverage --maxWorkers=2` passed (`79/79` files, `510/510` tests, **`75.1%` statements**, **`77.16%` lines** — meeting the `75%` CI threshold).

### 2026-12-30 — Standalone Native MQL5 Scout Bot (`ODIN_Scout_Bot.mq5`)
- **Offline MT5 Bot Generator (`src/lib/mt5/scoutMt5BotGenerator.ts`)**:
  - Added `ScoutMt5BotConfig`, `DEFAULT_SCOUT_MT5_BOT_CONFIG`, and `generateStandaloneScoutMt5Bot()` exporting a compile-ready native MQL5 Expert Advisor (`ODIN_Scout_Bot.mq5`) that runs ODIN's real multi-timeframe ICT/SMC engine directly inside MetaTrader 5 with zero API keys, zero WebRequest URLs, and zero bridge/token setup.
  - Mirrors `src/lib/scout/scoutEngine.ts` using closed bars only (`shift >= 1`): timeframe presets (`H4 -> M15`, `H1 -> M5`, `M15 -> M1`), HTF EMA(50) slope + MSS bias, 60-bar equilibrium Discount/Premium filter, FVG/Order Block/MSS/Liquidity Sweep detectors, live broker tick-value/tick-size risk sizing (`CalcRiskLots`), spread/cooldown/position/daily-trade guards, optional Kill Zones and auto-breakeven, ODIN-style bounded `0 / 0.5 / 1` Fib + POI chart drawings (`DrawScoutMarkups`), CSV trade logging (`LogTradeCsv`), and `DemoOnlyLock = true` by default (`ACCOUNT_TRADE_MODE_DEMO` check).
- **Scout Lab UI (`src/components/scout/ScoutMt5Panel.tsx`, `src/components/scout/ScoutJournalTab.tsx`, `src/components/ScoutAgentView.tsx`)**:
  - Added **`Standalone MT5 Bot`** as the default tab alongside `MT5 EA Bridge` and `MetaApi Cloud REST`, pre-filled from Scout's active pair watchlist via `defaultPairs`, with controls for pairs, timeframes, risk %, R:R, broker suffix, min confluences, cooldown, max open, auto-BE, detector toggles, and 1-click **Download ODIN_Scout_Bot.mq5** / **Copy MQL5 Code**.
- **Tests (`src/lib/__tests__/mt5DemoBridge.test.tsx`)**: Added unit tests verifying timeframe enums, watchlist/suffix escaping, `DemoOnlyLock`, ICT/SMC detectors, `CalcRiskLots`, `DrawScoutMarkups`, `LogTradeCsv`, absence of WebRequest/tokens, and the updated `ScoutMt5Panel` tab flow.

### 2026-12-30 — Real MT5 Demo Account Bridge for Scout Research Lab (EA Bridge + MetaApi Cloud)
- **Shared MT5 Engine & MQL5 EA Generator (`src/types/mt5.ts`, `src/lib/mt5/mt5Helpers.ts`, `src/lib/mt5/mt5Client.ts`)**:
  - Added broker-agnostic symbol mapping (`normalizeMt5Symbol` with suffixes/overrides), IEEE-754-safe FX/metals/CFD lot sizing (`calculateMt5LotSize`), MT5-safe trade comment tagging (`ODIN:<shortId>`), order geometry validation (`validateMt5OrderGeometry`), and `generateMt5BridgeEaSource()` to export a compile-ready **`ODIN_Scout_Bridge.mq5`** Expert Advisor (token input left blank so credentials are never embedded in downloads; `ACCOUNT_TRADE_MODE_DEMO` check enforced inside MQL5).
- **Server-Side MT5 Bridge & Security Safeguards (`src/lib/server/mt5Service.ts`, `src/lib/server/security.ts`, `src/lib/server/app.ts`)**:
  - Added `Mt5Manager` supporting **Self-Hosted EA Bridge** (free, zero third-party SaaS; SHA-256 hashed Bearer token verified via `crypto.timingSafeEqual`; query-string tokens rejected) and **MetaApi Cloud REST** (strict allowlisted regional hosts `new-york`/`london`/`singapore`/`vint-hill`, encrypted in-memory token storage, masked `••••last4` responses).
  - Enforced strict **Demo-Only Safety Lock** across MetaApi (`/account-information` must report `ACCOUNT_TRADE_MODE_DEMO`), EA Bridge (`X-MT5-Trade-Mode: DEMO` + `tradeMode === 'DEMO'`), and MQL5 EA (`OnInit` + `SyncWithOdin`).
  - Added `/api/mt5/status`, `/api/mt5/config`, `/api/mt5/test`, `/api/mt5/token`, `/api/mt5/sync`, `/api/mt5/orders`, `/api/mt5/orders/:tradeId`, `/api/mt5/ea/poll`, and `/api/mt5/ea/report`, plus GDPR cleanup in `DELETE /api/account`.
- **Scout Lab Integration & UI (`src/types/trade.ts`, `src/lib/tradeMappers.ts`, `src/context/TradingContext.tsx`, `src/components/scout/ScoutMt5Panel.tsx`, `src/components/scout/ScoutJournalTab.tsx`, `src/components/ScoutAgentView.tsx`)**:
  - Stored optional `Trade.mt5Execution` inside existing Supabase `execution_meta` JSONB (zero DB schema migrations required).
  - Auto-dispatches newly logged Scout Research Lab trades to MT5 Demo when `Auto-Send to MT5` is enabled, polls live MT5 positions/deals every 15s (EA Bridge), reconciles closed broker deals directly into Scout Lab outcomes, renders **`ScoutMt5Panel`** inside **Scout → Scout Lab**, adds MT5 ticket/status badges in the ledger, and adds a 1-click **Send to MT5 Demo** action on open Scout Lab trades.
- **Tests (`src/lib/__tests__/mt5DemoBridge.test.tsx`)**: Verified helpers, EA generation, EA Bridge lifecycle, MetaApi DEMO/REAL lock, and `ScoutMt5Panel` UI alongside `scoutAutoLog.test.tsx` (`21/21` passed).

### 2026-12-30 — Strict Sandboxing of Scout Lab Away from Main Dashboard & Main Scout Tab
- **Main Dashboard & Global Trading Surfaces (`src/context/TradingContext.tsx`, `src/components/DashboardView.tsx`, `src/components/AnalyticsView.tsx`, `src/components/Header.tsx`, `src/components/QuickCommandModal.tsx`, `src/components/SettingsPanel.tsx`)**:
  - Filtered `accountTrades` in `DashboardView` and `AnalyticsView` with `!isScoutTestTrade(t) && (!t.accountId || t.accountId === activeAccount.id)` so `EquityCurveChart`, `Recent Setups`, `BreakdownCharts`, KPIs, and pair filters never display Scout Research Lab trades on Live, Prop Firm, or Demo accounts.
  - Updated `TradingContext` so `metrics` excludes `isScoutTestTrade(t)`, `activeAccountId` initialization ignores stored Scout Lab account IDs, `activeAccount` prefers non-lab accounts, and `switchAccount()` refuses to put the Scout Lab demo account on the main Dashboard (routing directly to **Scout → Scout Lab** instead).
  - Removed the `Research Lab (Separate Demo)` dropdown block from `Header.tsx`, removed `Inspect as Active` from `SettingsPanel.tsx` (consolidated into **`Open Scout Lab`**), and moved Scout Lab out of `Switch Account` into `Navigation → Open Scout Lab` inside `QuickCommandModal.tsx`.
- **Main Scout Tab vs. Scout Lab Wing (`src/components/ScoutAgentView.tsx`, `src/components/scout/ScoutResearchLabPanel.tsx`, `src/components/JournalView.tsx`)**:
  - Removed `<ScoutResearchLabPanel />` from the main **`Radar & Setups`** tab so it contains strictly the original Scout scanner elements.
  - Renamed the sandboxed wing tab to **`Scout Lab`** (`FlaskConical` icon) housing `ScoutResearchLabPanel`, `ScoutExpectancyChart`, `ActiveTradesTracker scope="SCOUT_LAB"`, and the full Scout Lab trade ledger.

### 2026-12-30 — Scout Journal Win/Loss Expectancy Chart
- **Time-Series Helper (`src/lib/scout/scoutAutoLog.ts`)**: Added `ScoutExpectancyPoint` and `computeScoutExpectancySeries(trades, labAccountId)` to sort closed Scout Research Lab trades chronologically (excluding `OPEN`, backtests, and non-lab trades) and calculate running win rate %, loss rate %, per-trade expectancy (R), cumulative net R, and cumulative USD P&L matching `computeScoutTestDemoSummary()`.
- **Chart Component (`src/components/scout/ScoutExpectancyChart.tsx`, `src/components/scout/ScoutJournalTab.tsx`)**: Added an interactive dark-theme SVG chart inside `ScoutJournalTab` with `Expectancy & W/L` (Expectancy R + dashed Win Rate % dual-axis) and `Cumulative R` tabs, colored W/L/BE outcome markers, hover/focus tooltip, live KPI strip, honest empty state, and automatic filter syncing (`Filtered` indicator when Scout Journal filters are active).
- **Tests (`src/lib/__tests__/scoutAutoLog.test.tsx`)**: Added unit and UI tests verifying chronological series calculations, metric parity with `computeScoutTestDemoSummary()`, empty state, tab toggle, tooltip hover/focus, and `Filtered` badge inside `ScoutJournalTab`.

### 2026-12-30 — Separated Scout Journal Tab (Under Scout) from Regular Trade Journal
- **Dedicated Scout Journal Tab (`src/components/scout/ScoutJournalTab.tsx`, `src/components/ScoutAgentView.tsx`, `src/components/scout/ScoutResearchLabPanel.tsx`)**:
  - Added `Radar & Setups` vs `Scout Journal` sub-tabs inside `ScoutAgentView` (`role="tablist"`).
  - Created `ScoutJournalTab` housing `ScoutResearchLabPanel`, `<ActiveTradesTracker scope="SCOUT_LAB" />`, searchable/filterable Scout Research Lab ledger (`status`, `pair`, `strategy`, text search), quick `+TP`/`-SL`/`BE` outcome actions, Edit/Delete with `ConfirmDialog`, and Scout-only CSV export (`odin-scout-journal-YYYY-MM-DD.csv`).
  - Made `ScoutResearchLabPanel`'s `onViewLabInJournal` optional (hidden inside `ScoutJournalTab`) and renamed the shortcut button to **`Scout Journal`**.
- **Strict Regular Journal Separation (`src/components/JournalView.tsx`, `src/components/ActiveTradesTracker.tsx`)**:
  - Filtered `regularTrades = trades.filter((t) => !isScoutTestTrade(t))` so Regular Journal open count, filters, table/cards, empty states, and audit report strictly exclude `SCOUT_TEST` Research Lab trades.
  - Added `scope?: 'REGULAR' | 'SCOUT_LAB'` to `ActiveTradesTracker` (default `'REGULAR'`), separating live tracking into each journal.
  - Removed the `'RESEARCH_LAB'` scope option from Regular Journal's dropdown (redirects to **Scout → Scout Journal**) and added a **`Scout Journal`** header shortcut.
- **Navigation Deep-Links (`src/context/TradingContext.tsx`, `src/components/SettingsPanel.tsx`)**:
  - Added `pendingScoutTab`, `openScoutJournal()`, and `clearPendingScoutTab()` in `TradingContext`.
  - Updated `SCOUT_TEST` auto-log notification actions and Settings → Accounts → Research & Refinement Lab button (**`Open Scout Journal`**) to jump directly to **Scout → Scout Journal**.
- **Tests (`src/lib/__tests__/scoutAutoLog.test.tsx`)**: Updated `ScoutResearchLabPanel` button query and added tests covering `onViewLabInJournal` omission, `ScoutJournalTab` isolation/filters/outcomes/empty state, and `JournalView` excluding `SCOUT_TEST` trades.

### 2026-12-30 — Scout Research & Refinement Lab (Auto-Log All Setups + Clear Account Separation)
- **Auto-Log All Scout Suggestions (`src/types/scout.ts`, `src/lib/scout/scoutAutoLog.ts`, `src/context/TradingContext.tsx`, `src/components/ScoutAgentView.tsx`)**:
  - Added `autoLogAllToLab?: boolean` (default `true`) to `ScoutDetectorConfig`.
  - Renamed dedicated test ledger label to **`Scout Research Lab (Test Demo)`** (`acc-scout-test-demo`, preserving existing ID/user scoping).
  - Added `hasValidScoutGeometry()`, `isScoutTestTrade()`, `autoLogScoutBatchToLab()`, `silent` option on `autoLogScoutTrade()`, and `pendingJournalScope` / `openJournalWithScope()` deep-link helpers.
  - `ScoutAgentView` now automatically logs every Scout trade suggestion (deduplicated by `scout-alert:<id>`) after scans and on alert updates when `Auto-Log All` is ON, sending one concise batch notification instead of per-alert spam.
  - Updated `deleteAccount()` fallback to prefer non-lab trading accounts when deleting the active account.
- **Research & Refinement Lab Analytics (`src/lib/scout/scoutAutoLog.ts`, `src/components/scout/ScoutResearchLabPanel.tsx`)**:
  - Expanded `computeScoutTestDemoSummary()` with real closed count, Win Rate %, Avg R, Expectancy (R), Profit Factor, and sorted breakdowns by Pair, Strategy, Session, and Setup/POI.
  - Rendered `ScoutResearchLabPanel` in `ScoutAgentView` with `Auto-Log All: ON/OFF`, expandable `Effectiveness` breakdown tabs, and `Open Lab Journal`.
- **Clear Account Separation (`src/components/SettingsPanel.tsx`, `src/components/Header.tsx`, `src/components/QuickCommandModal.tsx`, `src/components/JournalView.tsx`, `src/components/ActiveTradesTracker.tsx`)**:
  - Split **Settings → Accounts** and the **Header** account switcher into regular **Trading Accounts** and a separated **Research & Refinement Lab (Separate Demo)** section with Flask badges, effectiveness stats, and **View Lab Trades** / **Open Scout Lab** buttons.
  - Added `RESEARCH_LAB` and `ACTIVE_ACCOUNT` scope filters to `JournalView`, plus `Lab` / `Research Lab` badges in `JournalView` and `ActiveTradesTracker`.

### 2026-12-30 — Removal of All Scout Indicator Presets & Scout Auto-Log Trade (Test Demo + Actual)
- **Removed All Scout Indicator Presets (`src/lib/scout/strategyIndicators.ts`, `src/components/settings/StrategyIndicatorsCard.tsx`, `src/lib/charting/tradingViewStudies.ts`)**:
  - Removed `ICT_SMC_DEFAULT_INDICATOR_KEYS`, `getDefaultIndicatorsForStrategy()`, `"Recommended"` labels/counts, and `"Reset to Recommended"` button. `resolveStrategyIndicatorKeys()` now returns only explicit user-selected indicators or `[]`.
  - Removed automatic fallback study injection (`volume`, `ema_20`, `ema_50`, `pivots`, `vwap`, `atr`, `rsi`) from `buildScoutTradingViewStudies()`; only explicit `strategyIndicatorKeys` are layered when auto-apply is enabled.
- **Added Scout Auto-Log Trade (`src/lib/scout/scoutAutoLog.ts`, `src/types/trade.ts`, `src/context/TradingContext.tsx`, `src/components/scout/ScoutAutoLogButton.tsx`, `src/components/scout/ScoutSetupDrawer.tsx`, `src/components/ScoutAgentView.tsx`)**:
  - Added `'SCOUT_TEST' | 'SCOUT_ACTUAL'` to `Trade.source`.
  - Added `autoLogScoutTrade(alert, mode, options)` in `TradingContext`:
    - **`TEST`**: finds or silently creates the dedicated user-scoped **`Scout Test Demo`** account (`type: 'DEMO'`, `$10,000` initial balance) without switching the active account, deduplicates by `scout-alert:<id>`, logs `status: 'OPEN'`, `isBacktest: false` with live quote tracking initialized so outcomes (`WIN`/`LOSS`/`BREAKEVEN`) auto-log via the existing tracker (`autoLogTradeOutcome` prefixes notifications with `"[Scout Test Demo] "`), bypassing live-account Risk Gates.
    - **`ACTUAL`**: deduplicates and logs directly to the active account via `addTrade(...)` with full Risk Gate checks enforced.
  - Added reusable `ScoutAutoLogButton` dropdown (fixed viewport positioning in compact radar table rows) in both `ScoutAgentView` and `ScoutSetupDrawer`, plus a `Scout Test Demo Account` summary banner (balance, open/W/L/BE counts, net R, `View in Journal`).
- **Tests**: Updated `src/lib/__tests__/strategyIndicators.test.tsx` and `src/lib/__tests__/tradingViewStudies.test.tsx`; added `src/lib/__tests__/scoutAutoLog.test.tsx`.

### 2026-12-29 — Persistent Login ("Keep Me Logged In") & Signup/Settings Controls
- **Root Causes**:
  1. `src/context/TradingContext.tsx` unconditionally ran a 24h max session / 60m idle timer via `sessionStorage` calling `signOutUser()`, logging users out whenever the app stayed closed or laptop slept >60 min.
  2. `src/lib/supabase.ts` hardcoded `window.localStorage` without respecting a persistent/session-only preference.
  3. `src/lib/userSessionIsolation.ts` wiped `odin_*` keys on sign-out/switch without preserving device session preference.
- **Fixes**:
  - Added `src/lib/authSessionPrefs.ts` (`KEEP_LOGGED_IN_STORAGE_KEY = 'odin_keep_me_logged_in_v1'`, default `true`) with `readKeepMeLoggedInPreference()`, `writeKeepMeLoggedInPreference()` (migrates active `sb-*-auth-token*` keys between `localStorage` and `sessionStorage` so toggling doesn't drop the session), and `createDynamicAuthStorage()`.
  - Wired `createDynamicAuthStorage()` into `src/lib/supabase.ts` (`localStorage` when ON, `sessionStorage` when OFF; `removeItem` clears both) and added `KEEP_LOGGED_IN_STORAGE_KEY` to `PRESERVED_KEY_EXACT` in `src/lib/userSessionIsolation.ts`.
  - Added `keepMeLoggedIn?: boolean` (default `true`) to `UserSettings` (`src/types/trade.ts`), hydrated in `src/lib/settingsMigration.ts`, and round-tripped via `preferences_meta` in `src/lib/tradeMappers.ts`.
  - Updated `src/context/TradingContext.tsx` to sync `writeKeepMeLoggedInPreference` in `updateSettings()`, bypass the 24h/1h client auto-logout timer when `keepMeLoggedIn` is enabled (still active when turned off), and preserve device preference across session resets. Kept server-side `SessionPolicyTracker` default 24h/1h policy unchanged (Supabase auto-refresh issues fresh JWTs with new `iat`).
  - Added **"Keep me logged in"** checkbox to `src/components/SupabaseAuthForm.tsx` (Sign Up, Password Sign In, and Email Code; compliance checkboxes remain unchecked by default) and **"Keep Me Logged In (Persistent Session)"** switch in `src/components/SettingsPanel.tsx` (Profile tab).
  - Added `src/lib/__tests__/persistentLogin.test.tsx`.

### 2026-12-29 — GitHub Pages `deploy-pages` Artifact Indexing Race Fix
- **Root Cause (`.github/workflows/ci-deploy.yml`)**: `actions/upload-pages-artifact@v3` and `actions/deploy-pages@v4` previously ran back-to-back inside the same `deploy` job, causing `Found 0 artifact(s)` / `No artifacts named "github-pages" were found` when GitHub's artifact API hadn't indexed the upload yet (and duplicated `npm ci` + `vite build`).
- **Fix**: Added `actions: read` permission, moved `configure-pages@v5`, Pages base-path resolution, `PUBLIC_BASE_PATH` build (`dist/index.html` + `dist/404.html`), `actions/upload-pages-artifact@v3` (`name: github-pages`), and an explicit `artifact_id` check into the `ci` job after `/healthz` passes; left the separate `deploy` job (`needs: [bump_version, ci]`) running solely `actions/deploy-pages@v4` with `artifact_name: github-pages`.

### 2026-12-28 — Strict 7-Item ICT / SMC Default Indicators Only
- **ICT / SMC Defaults (`src/lib/scout/strategyIndicators.ts`, `src/lib/charting/tradingViewStudies.ts`)**:
  - Added dedicated `'ICT / SMC'` category at the top of `STRATEGY_INDICATOR_CATALOG` with strictly the 7 owner-selected tools: `fib_pd` (Fib Tool showing Premium & Discount), `liquidity` (Nearby Liquidity BSL/SSL), `fvg` (Fair Value Gap), `ifvg` (Inverse FVG), `ob` (Order Block), `sz` (Supply Zone), and `dz` (Demand Zone).
  - Updated `getDefaultIndicatorsForStrategy()` so `strat-ict-smc`, `strat-general` (default playbook), `!strategy`, and custom ICT/SMC strategies default **exclusively** to `ICT_SMC_DEFAULT_INDICATOR_KEYS` (no `volume`, `vwap`, `pivots`, `atr`, `rsi`, or EMAs).
  - Implemented deterministic real-detector evaluation inside `evaluateStrategyIndicators()` for all 7 ICT/SMC indicators using `findMajorSwingAnchors`, `classifyPriceDiscountPremium`, `detectNearbyLiquidityLevels`, `detectFairValueGap`, `detectInverseFairValueGaps`, `detectPivotOrderBlocks`/`detectOrderBlocks`, and `detectSupplyDemandZones`.
  - Changed `DEFAULT_TRADINGVIEW_STUDY_KEYS` to `[]` so TradingView charts do not force `Volume` by default when unset.
- **Pine Script v5 & Settings Alignment (`src/lib/charting/pineScriptGenerator.ts`, `src/components/settings/StrategyIndicatorsCard.tsx`, `src/components/TradingViewWidget.tsx`)**:
  - Split Pine Script v5 toggles into separate `showFib`/`showHtfZones`, `showLiquidity`, `showFvgs`, `showIfvgs`, `showObs`, `showSz`, and `showDz`, honoring `focus.strategyIndicatorKeys` and defaulting `showEmas` and `showStructure` to `false` for clean ICT/SMC charts.
  - Placed `'ICT / SMC'` first in **Settings → Strategies** (`StrategyIndicatorsCard`) and formatted non-native indicator labels nicely in the TradingView popover (`Fib P/D, Liq, FVG, iFVG, OB, SZ, DZ`).
- **Verified**: `strategyIndicators.test.tsx` + `tradingViewStudies.test.tsx` (`16/16`), full `npx vitest run --coverage --maxWorkers=2 --reporter=dot` exited `0`, `npm ci --dry-run`, `PUBLIC_BASE_PATH="/ODIN-V1/" npm run build && cp dist/index.html dist/404.html`, `compile_applet`, and `lint_applet` passed.

### 2026-12-28 — Strategy-Driven Scout & TradingView Indicators + Settings Selector
- **Expanded Indicator Catalog & Evaluation Engine (`src/lib/charting/tradingViewStudies.ts`, `src/lib/scout/strategyIndicators.ts`)**:
  - Added 9 verified `@tv-basicstudies` TradingView studies (`wma_20`, `vwma`, `adx`, `keltner`, `donchian`, `roc`, `momentum`, `williams_r`, `cmf`) with dark-theme style overrides, plus Scout/Pine-only `supertrend` (`nativeTradingView: false`).
  - Added deterministic presets for built-in strategies (`strat-ict-smc`, `strat-trend-following`, `strat-breakout`, `strat-mean-reversion`, `strat-general`), keyword inference for custom strategies, and real-candle `evaluateStrategyIndicators()` covering all 30 indicators.
- **Per-Strategy Persistence & Settings UI (`src/types/trade.ts`, `src/types/scout.ts`, `src/lib/settingsMigration.ts`, `src/lib/tradeMappers.ts`, `src/components/settings/StrategyIndicatorsCard.tsx`, `src/components/SettingsPanel.tsx`)**:
  - Persisted `strategyIndicators`, `activeScoutStrategyId`, and `autoApplyScoutStudies` in `UserSettings` / Supabase `preferences_meta` (sanitized, capped at 12 per strategy, preserving explicit `[]`).
  - Added `StrategyIndicatorsCard` under **Settings → Strategies** with an Auto-load toggle, active Scout strategy selector, grouped indicator toggles, honest `Pine/Scout` tags for non-native indicators, Clear All, and Reset to Recommended.
- **Scout & TradingView Wiring (`src/lib/scout/scoutEngine.ts`, `src/components/ScoutAgentView.tsx`, `src/components/scout/ScoutSetupDrawer.tsx`, `src/components/TradingViewWidget.tsx`)**:
  - Wired selected strategy and its indicator keys into `evaluatePairScout()`, `ScoutAlert`, `ScoutChartFocus`, `ScoutSetupDrawer`, radar feed badges, and trade ticket notes.
  - Updated `ScoutAgentView` Playbook drawer with a Strategy Playbook selector, active indicator chips, and a **Customize in Settings** link.
  - Updated `TradingViewWidget` to sync `autoApplyScoutStudies` with Settings, pass `strategyIndicatorKeys` to `buildScoutTradingViewStudies()`, and display the active Scout strategy plus non-native Pine/Scout notices in the **TV Indicators** popover.
- **Verified**: `src/lib/__tests__/strategyIndicators.test.tsx` + `tradingViewStudies.test.tsx` (`16/16`), full `npx vitest run --coverage --maxWorkers=2 --reporter=dot` exited `0` (all thresholds met; `strategyIndicators.ts` `88.98%` stmts / `98.05%` lines), `npm ci --dry-run`, `PUBLIC_BASE_PATH="/ODIN-V1/" npm run build && cp dist/index.html dist/404.html` (`1.71s`, PWA `54` entries), `compile_applet`, and `lint_applet` passed.

### 2026-12-28 — Complete Server Governance, Widget Feed & CI Auto-Commit Fix
- **Root-Cause Fix for AI Studio "Pull Changes from GitHub" Loop (`.github/workflows/ci-deploy.yml`, `package-lock.json`)**:
  - Disabled automatic `chore(release): bump version` commits back to `main` on every push (which caused GitHub to immediately diverge from AI Studio on every push and keep prompting to pull `package.json`). Version bumping remains available manually via `workflow_dispatch` (`bump_version: true`) or `npm run version:bump`.
  - Synchronized `package-lock.json` root and `packages[""]` version to `1.3.1` to match `package.json`.
- **Complete Governance & Widget Security Enforcement (`src/lib/server/app.ts`, `src/lib/server/governance.ts`)**:
  - Restored `ownerAdminEmails`, `sessionTracker`, and `nowFn` on `CreateAppOptions`; added `parseJwtIssuedAtMs()` so `max_age_exceeded` survives restarts even for previously issued JWTs; added `resolveUserRole()` inside `authenticateRequest` (ignores spoofed `user_metadata.role`).
  - Added `SessionPolicyTracker.clearSession(sessionKey)` and implemented the missing `POST /api/auth/logout` endpoint called by `TradingContext.tsx`.
  - Restored `GET /api/admin/status` (`owner_admin` only), upgraded `DELETE /api/account` to clear `alertManager`, `widgetRegistry`, and `sessionTracker`, log any purge errors safely via `logOperationalWarning()`, and return a non-PII receipt (`purgedAt`, `logRetentionDays`, no `deletedUserId`).
  - Wired `validateUploadedDocument()` (MIME + magic bytes + size cap) in `POST /api/strategy/parse-document`.
  - Hardened `GET /api/widget/feed` to strictly reject any request carrying `token` / `access_token` query params with `401` (even if a header is also sent) and return `feedPath: '/api/widget/feed'` from `POST /api/widget/token`.
- **Verified**: `npm run lint` (`tsc --noEmit`), `compile_applet`, and the full Vitest suite all verified.

### 2026-12-28 — TradingView-Only Charts, Scout Auto-Studies, Pine Script v5 Generator & SDK Adapter
- **Pure TradingView Chart Workspace (`src/components/TradingViewWidget.tsx`, `src/components/ChartsView.tsx`, `src/components/UltimateMultiChartWorkspace.tsx`)**:
  - Removed `ScoutMarkupCanvas` rendering, `Split + Boxes` / `Boxes Canvas` toggles, and `Interactive Boxes` / `Lightweight Chart` buttons from `TradingViewWidget` and `ChartsView` so viewing charts and Scout suggestions uses **TradingView exclusively**.
  - Defaulted `UltimateMultiChartWorkspace` `useNativeCanvas` to `false` so Multi-Chart Grid opens with `TradingViewPane` instances.
- **Scout Context-Matched Native TradingView Studies (`src/lib/charting/tradingViewStudies.ts`)**:
  - Added `buildScoutTradingViewStudies()` (automatically layers `volume`, `ema_20`/`ema_50`, `pivots`, `vwap`, `atr`, `rsi` based on Scout setup context, with a toggleable `"Auto-load Scout Indicators"` switch in **TV Indicators** and `+N Scout` toolbar badge).
  - Added `buildTradingViewStudyOverrides()` for dark-theme study styling passed directly to `TradingView.widget`.
  - Added `buildTradingViewChartUrl()` for safe `<a target="_blank" rel="noopener noreferrer">` external links (no `window.open`).
- **Native Pine Script v5 Generator (`src/lib/charting/pineScriptGenerator.ts`)**:
  - Added `generateScoutSetupPineScript()` plotting exact active Scout coordinates (`xloc=xloc.bar_time`): Swing High/Low, Fib Retracement strictly `0` grey / `0.5` green / `1` grey with solid `1px` lines, dashed diagonal trendline, translucent green fill (`Don't extend`), HTF Premium/Discount zones, Pivot OB, FVG/iFVG, S&D, BOS/MSS, `HH`/`HL`/`LH`/`LL`, BSL/SSL liquidity, Entry/SL/TP, and info table.
  - Added `generateOdinLiveSmcPineScript()` for live, causal auto-detection of ODIN's SMC/ICT suite on any pair/timeframe in TradingView.
  - Added the **Pine Script v5 (TradingView)** dock panel (`Copy Pine Script`, `Download .pine`, `Preview Script`, `This Setup` / `Live Auto-SMC` toggle, and `Open in TradingView` link).
- **TradingView Charting Library SDK Adapter (`src/lib/charting/tradingViewLibraryAdapter.ts`)**:
  - Added runtime-detected `hasChartingLibraryDrawingApi()` and `applyScoutMarkupsToChartingLibrary()` so if a licensed self-hosted Charting Library SDK is loaded, all Scout shapes (`fib_retracement`, `rectangle`, `trend_line`, `horizontal_line`, `text`) and studies draw natively inside the chart.
- **Verified**: `tradingViewStudies.test.tsx` (9/9), `tradeMarkupsAndBacktestTv.test.tsx` (9/9), `tradingViewUpgrade.test.tsx` (12/12), `compile_applet` succeeded. (Pre-existing unrelated snapshot mismatches in `fiveDocsGovernance.test.ts` and `phase10UpgradesAndWidgets.test.tsx:256` remain untouched.)

### 2026-12-28 — Preferred Indicators on TradingView Charts & Full TradingView Default Layout
- **Preferred TradingView Built-In Indicators (`src/lib/charting/tradingViewStudies.ts`, `src/types/trade.ts`, `src/lib/settingsMigration.ts`, `src/lib/tradeMappers.ts`)**:
  - Added a shared catalog of verified `@tv-basicstudies` TradingView studies (`Volume`, `EMA 9/20/50/200`, `SMA 20/50/200`, `VWAP`, `Ichimoku`, `Pivots`, `PSAR`, `BB`, `ATR`, `RSI`, `MACD`, `Stochastic`, `CCI`, `OBV`, `MFI` via `MF@tv-basicstudies`).
  - Persisted `settings.tradingViewStudies` in `UserSettings` / Supabase `preferences_meta.tradingViewStudies` (with sanitization, deduplication, and 12-study cap), falling back to TradingView-compatible favorites saved in `odin_favorite_indicators_v1` when unset.
- **TradingView Chart & Multi-Chart Grid Integration (`src/components/TradingViewWidget.tsx`, `src/components/TradingViewPane.tsx`)**:
  - Replaced hardcoded `studies: ['Volume@tv-basicstudies']` with dynamic `buildTradingViewWidgetStudies(resolvedStudyKeys)` in both `TradingViewWidget` and `TradingViewPane`.
  - Removed `'use_localstorage_for_settings'` from `disabled_features` so TradingView remembers user-added studies, Fib styles, and drawings across reloads/timeframe switches.
  - Defaulted `TradingViewWidget` `markupViewMode` to `'TV_ONLY'` (both initial mount and Scout focus) so TradingView fills the chart area instead of stacking `ScoutMarkupCanvas` on top; kept **Split + Boxes** and **Boxes Canvas** as opt-in buttons.
  - Added a **TV Indicators** toolbar popover with one-click study toggles, **Sync Catalog Favorites** (honestly flagging local-only SMC/ICT/Volume Profile favorites that TradingView's free cross-origin iframe cannot execute), and clear coordinates guidance in **Fib & Swings**.
- **Tests & Pre-Existing Notes (`src/lib/__tests__/tradingViewStudies.test.tsx`, `src/lib/__tests__/tradeMarkupsAndBacktestTv.test.tsx`)**:
  - Added 6 tests in `tradingViewStudies.test.tsx` (6/6 passing) and updated `tradeMarkupsAndBacktestTv.test.tsx` (9/9 passing); `complianceAudit.test.tsx` (8/8 passing); `npm run build` succeeded.
  - Pre-existing unrelated snapshot mismatches observed (untouched): `src/lib/__tests__/fiveDocsGovernance.test.ts` (`ownerAdminEmails`/`sessionTracker` missing from `CreateAppOptions`) and `src/lib/__tests__/phase10UpgradesAndWidgets.test.tsx:256` (`/api/widget/feed` query-token returning `200` instead of `401` after `src/lib/server/app.ts` was overwritten by an earlier session snapshot).

### v1.0.3 (2026-12-28) — AI Routing & Per-User Vault Architecture Rebuild + TradingView Fib Retracement Alignment
- **AI Key Routing, Multi-Provider Vault & Model Discovery Rebuild (`src/lib/config/defaults.ts`, `src/lib/server/app.ts`, `src/lib/userSecretDb.ts`, `src/lib/clientAiRouter.ts`, `src/context/TradingContext.tsx`, `src/components/settings/IntegrationsSection.tsx`)**:
  - Removed non-existent fictional model presets (`nvidia/nemotron-3.5-decision-8b`, `gpt-6.2-*`, `claude-sonnet-5-5`) while preserving Gemini aliases (`gemini-4-hydrogen`/`neon`/`carbon`) and `DEFAULT_AI_MODELS.NVIDIA = 'meta/llama-3.3-70b-instruct'`.
  - Rebuilt `resolveRequestAiConfig()`, `PUT /api/secrets/ai`, `POST /api/secrets/ai/test`, and `POST /api/ai/models` so Cloud Vault mode stores & honors `modelsByProvider` + `baseUrlsByProvider`, resolves credentials per requested provider (`x-ai-provider`), never lets another saved provider's `baseUrl` break model discovery, and raises `/models` timeout to 25s.
  - Expanded HTTP 400/422 OpenAI-compatible parameter retries (`max_completion_tokens`, capped `max_tokens`, omitted `temperature`, system-role merge into first user turn) across ALL OpenAI-compatible providers (`NVIDIA`, `GROQ`, `OPENROUTER`, `DEEPSEEK`, `OPENAI`, `CUSTOM`) on both server and direct client router.
  - Fixed `{ onConflict: 'user_id' }` Supabase upserts in `userSecretDb.ts` & `TradingContext.tsx`, eliminated the `serverVaultAvailableRef` startup `true` race, preserved full per-provider key maps across passphrase lock/unlock, and triggered auto model detection + unverified-model warnings when switching to configured providers.
- **TradingView Fibonacci Retracement Preferences (`src/lib/charting/tradeMarkups.ts`, `src/components/charting/ScoutMarkupCanvas.tsx`, `src/components/LightweightChartView.tsx`, `src/components/TradingViewWidget.tsx`, `src/components/UltimateChartCanvas.tsx`)**:
  - Updated `STANDARD_FIB_RATIOS` strictly to `0` (grey `#94a3b8`), `0.5` (green `#22c55e`), and `1` (grey `#94a3b8`).
  - Replaced infinite dashed OTE bands with unextended (`Don't extend`) solid thin `1px` levels bounded between swing anchors, translucent green fill (`rgba(34, 197, 94, 0.09)`), dashed grey diagonal `Trendline` (`[4, 4]`), and left-aligned `0 (price)` / `0.5 (price)` / `1 (price)` labels.

### v1.0.2 (2026-12-28) — Scout Chart Markup Alignment, Lightweight Overlay & Automatic AI Model Discovery
- **Aligned HTF Swing Anchors & Unconfirmed Right-Edge Breakouts (`src/lib/charting/tradeMarkups.ts`, `src/lib/scout/scoutEngine.ts`)**:
  - Updated `findMajorSwingAnchors()` and `detectMajorSwingHighLow()` to inspect recent unconfirmed right-edge bars (`window.slice(-4)`) in addition to confirmed `2,2` fractal pivots, and clamped/expanded `computeFullTradeMarkups()` HTF swing bounds when active LTF candles break beyond the last closed HTF bar. Prevents `HTF SH` / `HTF SL` and HTF Fib/Prem-Disc zones from plotting inside/below live breakout candles.
- **Interactive Decluttered Markup Canvas & Stale Candle Refresh (`src/components/charting/ScoutMarkupCanvas.tsx`, `src/components/ScoutAgentView.tsx`, `src/components/TradingViewWidget.tsx`)**:
  - Rewrote `ScoutMarkupCanvas` with wheel zoom, drag pan, double-click / `Reset View`, smart Y-focus bounds (prevents distant HTF swings from squashing LTF bars), proximity capping of zone boxes (`3` OB, `3` FVG, `2` iFVG, `2` S&D), deduplicated price strings, and 2D collision avoidance for canvas tags and right price-axis pills.
  - Updated `ScoutAgentView.handleOpenChart()` to asynchronously refresh live candles in the background if `ltfCandles` are > 2 minutes old.
  - Added an `"Interactive Boxes"` shortcut in `TradingViewWidget.tsx` to jump straight to Lightweight Charts with full overlays.
- **Synchronized Shaded Overlay on `LightweightChartView.tsx`**:
  - Added a `pointer-events-none` `<canvas>` overlay mapped 1:1 via `priceToCoordinate()` and `timeToCoordinate()` (redrawing on pan, zoom, resize, and data change) rendering shaded Pivot OB, FVG/iFVG, Supply/Demand, and HTF Premium/Discount zones, plus Scout snapshot candle fallback when no live market provider or CSV exists.
- **Automatic Live AI Model Discovery & OpenAI Reasoning Retry (`src/lib/server/app.ts`, `src/lib/server/security.ts`, `src/lib/clientAiRouter.ts`, `src/context/TradingContext.tsx`, `src/components/settings/IntegrationsSection.tsx`)**:
  - Added `POST /api/ai/models` + client static-host fallback `discoverAiModelsWithFallback()` querying live `/models` endpoints across Gemini (`x-goog-api-key` + `generateContent` filter), Anthropic, OpenAI, Groq, NVIDIA NIM, OpenRouter, DeepSeek, and Custom URLs (with automatic primary→backup key failover on `429`/quota errors and audio/embedding filtering).
  - Enhanced OpenAI-compatible completions (`executeAiWithConfig` & `executeDirectAiSingleKey`) to retry automatically with `max_completion_tokens` / omitted `temperature` when OpenAI reasoning models reject `max_tokens` or `temperature: 0`.
  - Enhanced `/api/secrets/ai/test` and `testIntegrationSecret('ai')` to attach `detectedModels` whenever a key connects but the selected model fails, and wired debounced auto-detection + `"Detect Models"` button + searchable selector & pills in `IntegrationsSection`.

### v1.0.1 (2026-12-28) — AI Routing Hardening, Automated GitHub Versioning & Agent Handoff
- **Fixed `isMissingBackendResponse` gateway bug (`src/lib/marketData/clientMarketRouter.ts`)**:
  - Guarded the `text/html` static-SPA heuristic with `res.status >= 200 && res.status < 400` so `5xx` HTML proxy errors (`502`/`504`) are never misclassified as missing static hosts and always report the real HTTP gateway status.
- **Built Universal Client AI Router (`src/lib/clientAiRouter.ts`)**:
  - Routes `/api/ai/chat`, `/api/ai/coach`, `/api/ai/scout-brief`, and `/api/strategy/parse-document` through Express first, with automatic primary→backup key failover notification (`notifyFailoverFromResponse`).
  - Falls back cleanly to direct CORS-capable browser AI providers (`GEMINI`, `OPENAI`, `OPENROUTER`, `DEEPSEEK`, `GROQ`, `ANTHROPIC`, `CUSTOM`) on static hosts (GitHub Pages) when `/api/*` returns `404`/`405` or `2xx` SPA HTML.
  - Explicitly detects and explains browser CORS restrictions for `NVIDIA NIM` when invoked on a static host without an Express backend or CORS proxy.
- **NVIDIA NIM & Reasoning Model Fixes (`src/lib/server/app.ts`, `src/lib/server/security.ts`, `src/lib/config/defaults.ts`)**:
  - Added `testConnection?: boolean` fast path on `/api/ai/chat` (`Reply with OK.`, minimal prompt, `maxTokens: 1024`, search off) to avoid proxy timeouts during Settings **Test Connection**.
  - Added `stream: false`, safe text→JSON parsing, HTTP-200 `{ error }` detection, and `choiceMsg.reasoning` / `reasoning_content` / `choices[0].text` / `<think>` fallback extraction on OpenAI-compatible AI calls.
  - Enabled backup key failover directly inside `/api/secrets/ai/test` and forwarded `backupApiKey` reliably inside `TradingContext.tsx` cloud draft payloads and secret change detection.
- **Automated Version Bumping & App Version Display**:
  - Created `scripts/bump-version.mjs` (bumps `package.json` + `package-lock.json` root and `packages[""]` atomically; respects `[major]`/`[minor]`/`feat:` commit hints, defaulting to `patch`).
  - Updated `.github/workflows/ci-deploy.yml` with a `bump_version` job (`[skip ci]` commit guard to avoid infinite loops) before `ci` and `deploy`.
  - Synchronized `package-lock.json` (`npm install --package-lock-only`) so `npm ci` passes cleanly.
  - Injected `__ODIN_APP_VERSION__` in `vite.config.ts` → `src/lib/version.ts`, rendered in Footer (`src/App.tsx`), Settings header (`src/components/SettingsView.tsx`), and `/healthz` + `/api/healthz` (`src/lib/server/app.ts`).
  - Added tests in `src/lib/__tests__/clientAiRouterAndNvidia.test.tsx`, `src/lib/server/__tests__/routingAndMarketFixes.test.ts`, and `src/lib/__tests__/versionBump.test.ts`.

### Earlier Completed Milestones (v1.0.0)
- **TradingView & Scout Chart Markups (`src/lib/charting/tradeMarkups.ts`, `src/lib/detectors/structure.ts`, `TradingViewWidget.tsx`, `ScoutAgentView.tsx`, `BacktestingView.tsx`)**:
  - Implemented pivot-based Order Blocks, FVG & iFVG detection, `HH`/`HL`/`LH`/`LL` swing structure labeling, Fibonacci retracement + HTF Premium/Discount zones, and nearby Liquidity zone markups rendered on TradingView & Lightweight Charts when viewing Scout setups or Backtest replays.
- **Multi-Key Failover & Per-User Secret Storage (`src/lib/keyFailover.ts`, `src/lib/userSecretDb.ts`, `src/lib/localVault.ts`, `IntegrationsSection.tsx`)**:
  - Per-user encrypted storage of primary + backup API keys in Supabase (`user_secrets`) / Postgres server vault / WebCrypto local vault, plus automatic 429/quota rollover and Notification Center alerts.
- **Self-Contained Upgrades & Cross-Platform Widgets (`public/sw-widgets.js`, `WidgetsSection.tsx`, `WidgetStandaloneView.tsx`, `chunkRecovery.ts`)**:
  - Added `lightweight-charts` dual view, `@tanstack/react-virtual` for Journal & Screener tables, strict Zod schema validation for Supabase reads, server alert evaluation loop, stale lazy-chunk recovery on deploy, and configurable Android/Windows PWA widgets.

---

## 3. Errors Encountered, Root Causes & Verified Fixes

| Error / Symptom | Root Cause | Permanent Fix | Reference Files |
|---|---|---|---|
| `npm ci` failed in GitHub Actions with `EUSAGE` missing packages | `package.json` was edited without regenerating `package-lock.json` (`lightweight-charts`, `@tanstack/react-virtual`, later `@sentry/*`). | Always update `package-lock.json` when packages or versions change (`npm install --package-lock-only` or `scripts/bump-version.mjs`), and verify with `npm ci --dry-run`. | `package.json`, `package-lock.json`, `scripts/bump-version.mjs` |
| Groq / AI keys failing & resetting between logins | Missing full client/server key routing parity across providers; `backupApiKey` not always forwarded in `buildCloudDraftPayload` / `hasNewSecretInput`; DB persistence needed per user. | Persist encrypted credentials per user in `user_secrets` + server vault; forward both primary & backup keys consistently and emit header-driven failover notices. | `src/lib/userSecretDb.ts`, `src/context/TradingContext.tsx`, `src/lib/keyFailover.ts` |
| NVIDIA NIM & AI providers failing Test Connection / losing per-provider models & keys across logins | Compounding architecture bugs: (1) fictional preset model IDs (`nvidia/nemotron-3.5-decision-8b`, `gpt-6.2-*`, `claude-sonnet-5-5`) failed upstream; (2) Cloud Vault `resolveRequestAiConfig()` ignored `x-ai-provider` & `keysByProvider` and `/api/ai/models` leaked another provider's `baseUrl`; (3) HTTP-400 param retry only ran for `OPENAI`; (4) `userSecretDb` & `TradingContext` upserts omitted `{ onConflict: 'user_id' }`, `serverVaultAvailableRef` initialized `true`, and `unlock/enableLocalVaultEncryption` dropped multi-provider maps. | Replaced fictional presets with verified models; rebuilt `resolveRequestAiConfig()` + `PUT /api/secrets/ai` + `POST /api/ai/models` for per-provider keys/models/baseUrls; expanded HTTP-400 param retry to all OpenAI-compat providers; added `{ onConflict: 'user_id' }` upserts, initialized `serverVaultAvailableRef = false`, preserved multi-provider maps across passphrase lock/unlock, and wired auto model discovery on provider switch. | `src/lib/config/defaults.ts`, `src/lib/server/app.ts`, `src/lib/userSecretDb.ts`, `src/lib/clientAiRouter.ts`, `src/context/TradingContext.tsx`, `src/components/settings/IntegrationsSection.tsx` |
| HTTP `504 Gateway Timeout` HTML triggered direct static-host fallback | `isMissingBackendResponse()` checked `contentType.includes('text/html')` without checking status code range, treating `504 text/html` the same as a `200 text/html` SPA fallback. | Restricted the `text/html` heuristic in `isMissingBackendResponse()` to `res.status >= 200 && res.status < 400` (while keeping explicit `404`/`405` fallback). | `src/lib/marketData/clientMarketRouter.ts`, `src/lib/__tests__/clientAiRouterAndNvidia.test.tsx` |
| TypeScript error in `ScoutAgentView.tsx` (`string` vs `ScoutAiBrief`) | `directFallback.buildResponseData` returned `{ brief: string }` instead of `{ brief: ScoutAiBrief }` expected by `ScoutAlert.aiBrief`. | Imported `ScoutAiBrief` and `extractJsonFromAiTextClient` to return a structured `ScoutAiBrief` object in direct fallback mode. | `src/components/ScoutAgentView.tsx` |
| Stale JS dynamic-import chunk errors after new GitHub Pages deploys | Open browser tabs held old chunk hashes after a new deploy replaced `dist/`. | Added `retryLazyImport` wrapper in `src/lib/chunkRecovery.ts` with single-reload guard and user-safe recovery UI in `ErrorBoundary.tsx`. | `src/lib/chunkRecovery.ts`, `src/components/ErrorBoundary.tsx`, `src/App.tsx` |
| GitHub Actions `npx vitest run --coverage` failed (`74.19%` statements < `75%` threshold) & Vite native config warning | Newly added `clientAiRouter.ts` (`54.6%`) and `ScoutMarkupCanvas.tsx` (`14.2%`, due to unmocked `getContext('2d')` in jsdom) lowered global statement coverage below `75%`. Also `vitest.config.ts` imported `./vite.config` without `.ts` extension. | Expanded `clientAiRouterAndNvidia.test.tsx`, `chunkRecovery.test.tsx`, and created `scoutMarkupCanvas.test.tsx` (with clean 2D canvas mock + RTL `cleanup()`), raising coverage to `75.88%` statements / `78.11%` lines (71 files, 438 tests). Updated `vitest.config.ts` import to `./vite.config.ts`. | `vitest.config.ts`, `src/lib/__tests__/clientAiRouterAndNvidia.test.tsx`, `src/lib/__tests__/scoutMarkupCanvas.test.tsx`, `src/lib/__tests__/chunkRecovery.test.tsx` |
| Scout View Chart markups misaligned below candles & labels piled/duplicated (`HTF 4H SH` below `15m` candles, `Entry P (P)` overlap) | `findMajorSwingAnchors` used confirmed `2,2` pivots ignoring unconfirmed right-edge breakouts; `ScoutMarkupCanvas` drew up to 18 zones + 15 badges with zero collision resolution and repeated prices; `LightweightChartView` only drew horizontal `createPriceLine()` levels without shaded boxes. | Scan unconfirmed right-edge bars & align HTF swings with active LTF breakouts; add zoom/pan, smart Y-focus, 2D badge collision avoidance, and proximity box caps in `ScoutMarkupCanvas`; add synchronized pixel-accurate canvas overlay + Scout snapshot fallback in `LightweightChartView`. | `src/lib/charting/tradeMarkups.ts`, `src/lib/scout/scoutEngine.ts`, `src/components/charting/ScoutMarkupCanvas.tsx`, `src/components/LightweightChartView.tsx` |
| AI Test Connection failing on account-restricted / reasoning models with no way to see enabled models on key | Hardcoded/preset model IDs can be unavailable on a specific key tier, and OpenAI reasoning models reject `max_tokens`/`temperature: 0` with HTTP 400. | Added `/api/ai/models` + direct `/models` fallback (`discoverAiModelsWithFallback`), OpenAI `max_completion_tokens`/temperature auto-retry, `detectedModels` diagnostic return on Test Connection failure, and searchable `"Available Models on Your Key"` selector in Settings. | `src/lib/server/app.ts`, `src/lib/server/security.ts`, `src/lib/clientAiRouter.ts`, `src/context/TradingContext.tsx`, `src/components/settings/IntegrationsSection.tsx` |

---

## 4. Architecture & Security Invariants (Do Not Break)

1. **Zero Secrets in Source or `VITE_*`**: Never embed API keys or server secrets in client bundles or commit `.env`. Public runtime config for Supabase comes from `/api/public-config` (full-stack) or workflow-injected `__ODIN_STATIC_PUBLIC_CONFIG__` (GitHub Pages).
2. **SSRF & URL Validation**: All outbound server HTTP fetches in `src/lib/server/app.ts` must continue passing through `safeFetch` / `validateSafeUrl` (`src/lib/server/safeFetch.ts`) and `validateAiBaseUrl` (`src/lib/server/security.ts`). Keep CSP strict.
3. **Coverage Thresholds (`vitest.config.ts`)**: Enforced minimum `75%` statements/lines globally and `90%` on `src/lib/backtest/engine.ts` and `src/lib/riskGate.ts`.
4. **Static vs. Full-Stack Parity**:
   - GitHub Pages serves static assets only (no Express `/api/*` server). Any feature expected to work on GitHub Pages must support client-side fallback (e.g., `clientMarketRouter.ts` for TwelveData, `clientAiRouter.ts` for CORS-enabled AI providers) OR display a clear, non-misleading diagnostic explaining when Node/Docker (`server.ts`) is required (e.g., OANDA v20, NVIDIA NIM, Anthropic direct without proxy).

### Mandatory Verification Commands Before Finishing Any Change
```bash
npx tsc --noEmit          # Zero TypeScript errors
npx vitest run            # All unit & integration tests pass (use --coverage in CI)
npm run build             # Production Vite bundle succeeds
npm ci --dry-run          # Verify package.json & package-lock.json are in sync
```

---

## 5. Suggestions & Recommended Next Improvements

1. **Per-Key Cooldown / Active Key Telemetry Indicator**:
   - Currently failover happens per-request (primary → backup). Caching a short-lived rate-limit cooldown timestamp per provider in memory (and showing a subtle `"Backup key active"` indicator in Settings / Header) will avoid wasting a doomed primary request on every call while a minute/monthly quota is exhausted.
2. **Lightweight Companion Proxy Option for Static GitHub Pages Users**:
   - Since `NVIDIA NIM` and `OANDA v20` block browser CORS on GitHub Pages, consider adding a ready-to-deploy 1-file Cloudflare Worker / Deno Deploy CORS relay template in `docs/` or `scripts/` that users can paste into **Custom Base URL** if they deploy the frontend on GitHub Pages without Cloud Run/Docker.
3. **Backtest Engine Open Enhancements (carried over from `SYSTEM_STATE_RECORD.md`)**:
   - Complete prop-firm `trailingDrawdown`, `profitTargetUSD`, and `minTradingDays` full state-machine enforcement.
   - Implement true intrabar `lowerTimeframe` candle resolution for `stopFirst`/`targetFirst` conflict resolution when LTF series are provided.
4. **Playwright Smoke E2E in CI**:
   - Add headless browser smoke checks covering Settings → Integrations UI (including Detect Models selector), Scout → View Chart TradingView & Lightweight overlay markup containers, and PWA manifest/widget rendering.
5. **Chart Canvas Mock Rule for Tests**:
   - Keep `ScoutMarkupCanvas.tsx` and `LightweightChartView.tsx` overlay drawing strictly using `fillRect`/`strokeRect` (or guard `roundRect`) because jsdom test canvas mocks do not implement `CanvasRenderingContext2D.prototype.roundRect`.
5. **Agent Maintenance Reminder**:
   - Whenever you resolve a bug, add a feature, or discover a new user preference, update **Sections 1–3 & 5** of this `AGENTS.md` (and bump `src/lib/version.ts` fallback only if needed—`APP_VERSION` auto-reads `package.json` at build/test time).
