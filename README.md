# ODIN Trading System

ODIN is a Forex & Commodities trading journal, risk-gate workspace, and deterministic candle-based Backtest Lab built with React 19, TypeScript, Vite, and Express.

## Core Capabilities & Architecture

- **Deterministic Backtest Engine (`src/lib/backtest/engine.ts`)**: Candle-based simulation engine computing P&L, drawdown, R-multiples, and win rate from historical OHLCV data, validated by `validateStrictStrategy.ts`.
- **Pure Indicator & Detector Library (`src/lib/indicators/`, `src/lib/detectors/`)**: Wilder RSI, EMA MACD, Bollinger Bands, ATR, Stochastic, Supertrend, VWAP, Swings, MSS, FVG, and Liquidity Sweeps with `confirmationBarIndex` look-ahead protection (the backtest engine currently executes FVG, MSS, and RSI entry rules).
- **Instrument Registry (`src/lib/instruments/`)**: Centralized pair manager supplying symbol specs (pip size, decimals, contract size, quote currency) across all views with safe archive rules.
- **Historical Market Data Proxy & CSV Importer (`src/lib/marketData/`)**: Server-cached (5-minute in-memory) TwelveData & OANDA adapters plus MT5/Dukascopy/TradingView CSV import and data quality reports.
- **AI Strategy Translator (`server.ts`)**: Translates plain-English strategy descriptions into candidate declarative JSON definitions without generating fake trades or statistics.
- **Settings-First Credentials & Runtime Config (`Settings → Integrations & Secrets`, `/api/public-config`)**: All AI, market data, calendar, webhook, and Supabase override credentials are configured in-app (encrypted in the Cloud Secrets Vault with `ODIN_MASTER_KEY` or in-memory / WebCrypto local vault) with zero build-time `VITE_*` secrets.

## Local Development & Testing

```bash
# Install dependencies
npm install

# Run TypeScript typecheck
npx tsc --noEmit

# Run unit tests with Vitest coverage
npx vitest run --coverage

# Run local development server
npm run dev

# Production build
npm run build
```
