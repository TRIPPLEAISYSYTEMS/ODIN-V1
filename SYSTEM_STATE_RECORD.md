# ODIN Trading System — System State Record

## Recorded Verification Baseline (2026-11-15 Pre-Op Run)

- `npx tsc --noEmit`: Clean (exit 0)
- `npx vitest run --coverage`: 19 test files passed (19), 117 tests passed (117); overall statement coverage 70.17%, line coverage 72.25%, `src/lib/backtest/engine.ts` line coverage 85.63%
- `npx vite build`: Clean build (exit 0)
- `npm ci --dry-run`: Clean (exit 0)

### Current Architectural State
1. **Deterministic Backtest Engine (`src/lib/backtest/engine.ts`)**:
   - 100% candle-driven event loop with zero LLM trade generation (no tick-level data).
   - Declarative JSON strategy definitions (`StrategyDefinition`) with Zod schema (`strategySchema.ts`) and strict capability validation (`validateStrictStrategy.ts`).
   - Non-cryptographic reproducibility hashes: 53-bit chained `cyrb53` candle data fingerprint (`src/lib/backtest/hash.ts`) combined into a 32-bit FNV-1a `runHash` (`engine.ts`).
   - Order execution handling entry-bar open market fills, `fvgMidpoint` limit fills (stop orders and trailing stops are rejected by the strict validator), and `stopFirst`/`targetFirst` same-bar conflict resolution (`lowerTimeframe` currently falls back to `stopFirst`).
   - Friction model supporting spread pips, commission per lot USD, and slippage on market entries (non-USD quote spread conversion is a known open issue).
   - Prop firm simulation mode checks daily loss percentage and static max drawdown percentage (`trailingDrawdown`, `profitTargetUSD`, and `minTradingDays` are not yet enforced as a full state machine).

2. **Technical Indicators & Structure Detectors (`src/lib/indicators/`, `src/lib/detectors/`)**:
   - Pure indicator math: SMA, EMA, WMA, Wilder RSI, EMA MACD, Bollinger Bands, Wilder ATR, Stochastic, Donchian Channels, Supertrend, VWAP.
   - Strict look-ahead protection: Swings, MSS, FVG, and Liquidity Sweeps record `confirmationBarIndex`. (Liquidity sweeps exist in the detector library; `validateStrictStrategy.ts` currently rejects `liquiditySweep` as a backtest entry rule.)

3. **Real Market Data Layer & Instrument Registry (`src/lib/server/marketProvider.ts`, `src/lib/instruments/`)**:
   - Server-side TwelveData (default) and OANDA v20 practice adapters with 5-minute in-memory server cache and 5,000-bar request cap.
   - CSV dataset importer (MT5, Dukascopy, TradingView) with timezone offset selector and deduplication.
   - Data quality report measuring coverage %, gap count, and zero-volume bars.
   - Unified Instrument Registry (`useInstruments()`) persisted to IndexedDB with safe archive/restore/delete rules.

4. **Server Security & AI Strategy Translator (`server.ts`)**:
   - Express `trust proxy` currently hardcoded to `1` (`app.set('trust proxy', 1)`).
   - `/api/strategy/translate` converts plain-English strategy text into candidate JSON definitions without inventing fake stats.
