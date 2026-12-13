# ODIN Trading System — Architecture, Capabilities & Vision

---

## Executive Summary

**ODIN** is a quantitative trading journal, risk-gate tracker, and deterministic candle-based backtesting workspace built with React 19, TypeScript, and an Express API server (`server.ts`) for market data proxying and AI strategy translation.

Rather than relying on generative AI models to invent trade logs, ODIN executes declarative strategy rules in a **candle-based backtesting engine (`src/lib/backtest/engine.ts`)** with spread/commission/slippage modeling, position-based trade tracking, and deterministic non-cryptographic run fingerprints.

---

## 1. What ODIN Is

ODIN integrates five core modules:

1. **Deterministic Backtest Lab Engine**: Event-driven candle simulation (`Candle` OHLCV bars only; no tick-level simulation) with Market and Limit order types (`fvgMidpoint`), gap filling, same-bar conflict resolution (`stopFirst` / `targetFirst`), and per-position metrics.
2. **Strict Strategy Capability Validator**: A declarative validator (`src/lib/backtest/validateStrictStrategy.ts`) that verifies rules prior to execution and rejects unsupported rules with explicit error messages.
3. **Risk Discipline Hub & Trade Gates**: Multi-account trade tracking and live execution gates (`src/lib/riskGate.ts`) enforcing price-level sanity, minimum R:R, risk % bounds (0.25%–2.0%), daily loss count/USD caps, daily trade count caps, breached prop-account blocks, and >7-day backdating notices. (Total drawdown and trailing drawdown gates are not yet implemented in live `riskGate.ts`.)
4. **Technical Indicator & Market Structure Library**: Pure math indicator calculations (Wilder RSI, SMA, EMA, WMA, MACD, Bollinger Bands, ATR, Stochastic, Donchian, Supertrend, VWAP) and non-lookahead detectors (`src/lib/detectors/index.ts`) for Swings, Market Structure Shifts (MSS), Fair Value Gaps (FVG), and Liquidity Sweeps. Note: the backtest engine currently executes FVG, MSS, and RSI entry conditions and rejects `liquiditySweep` entries.
5. **Unified Trade Journal & Analytics Suite**: Multi-row partial-close aggregation (`buildJournalTrades`) into position-level journal records, complete with projected vs. realized Risk-to-Reward (R:R), execution tags, and performance breakdown.

---

## 2. Core Capabilities

### A. The Backtest Lab Engine
- **100% Deterministic Execution**: Every backtest run produces a 53-bit non-cryptographic candle data fingerprint (`cyrb53` via `hashCandles`) and a 32-bit FNV-1a `runHash` (`generateRunHash`) computed from the strategy JSON, instrument specs, run settings, and candle data fingerprint. Identical inputs yield identical output hashes.
- **Realistic Limit & Market Fill Mechanics**:
  - Limit orders fill at the Fair Value Gap (`fvgMidpoint`) or exact target prices without unearned price improvement.
  - Ask price applied for buys, Bid price applied for sells, incorporating spread and slippage on market orders (limit fills never apply slippage).
  - Entry-bar rules prevent premature target crediting on limit-fill bars while immediately enforcing stop-loss protection.
- **Partial Close & Position Sizing Engine**:
  - Supports % Risk, Risk USD, Fixed Lots, and % Initial Balance sizing models.
  - Floor-clamping to lot steps (`0.01`) with automatic trade rejection when minimum lot requirements are not met.
  - Multi-row execution tracking: Partial closes split positions into separate execution rows without inflating trade counts or skewing win-rate statistics.
- **Prop-Firm Compliance Mode (Partial in Engine)**:
  - Tracks daily loss limits (with UTC day boundary resets) and static peak-to-trough max drawdown (`maxDrawdownPercent`), setting `propPass = false` and halting new entries when breached.
  - Known limits: `trailingDrawdown`, `profitTargetUSD`, and `minTradingDays` are not yet enforced as a full state machine, and open positions on other instruments are not force-closed at a breach.

### B. Pure Mathematics & Market Structure Suite
- **Reference-Grade Indicators**:
  - **Wilder RSI**: Exponential smoothing matching StockCharts reference values (70.53 / 66.32 in unit tests).
  - **Moving Averages & Oscillators**: SMA, EMA, WMA, MACD, Bollinger Bands, ATR, VWAP, Supertrend, Donchian Channels, Stochastic.
- **Non-Lookahead Market Structure Detectors**:
  - **Swing Detection**: Higher Highs (HH), Higher Lows (HL), Lower Highs (LH), Lower Lows (LL).
  - **Market Structure Shift (MSS)**: $O(N)$ state-machine tracking structural breaks without referencing future bars.
  - **Fair Value Gap (FVG)**: 3-candle imbalance detection recording exact `confirmationBarIndex`.
  - **Liquidity Sweeps**: High/Low liquidity pool sweep detector in `src/lib/detectors/index.ts` (available in the detector library; currently rejected as a backtest engine entry condition by `validateStrictStrategy.ts`).

### C. Trade Journal & Multi-Account Analytics
- **Position-Level Aggregation (`buildJournalTrades`)**:
  - Merges multi-part execution rows sharing a `positionId` into a single consolidated position record for the trade journal.
  - Preserves the original `initialStopPrice` to ensure projected Risk-to-Reward (R:R) calculations remain finite and non-zero after `moveToBreakeven` adjustments. (Trailing stops are not supported and are rejected by the validator.)
  - Outcome status (`WIN`, `LOSS`, `BREAKEVEN`) is governed strictly by net dollar P&L, never by secondary exit labels.
- **Performance Metrics**:
  - Net P&L (USD & R-multiples), Win Rate %, Profit Factor, Expectancy (R & USD), Max Drawdown %, Average Win/Loss R.

### D. AI Strategy Translation Layer
- Natural language to declarative strategy translation (`/api/strategy/translate`) allowing traders to express strategies in plain English and compile them into candidate JSON schemas for user review and strict validation.

---

## 3. Product Vision

ODIN is designed to reduce look-ahead bias and non-reproducibility in personal strategy testing and journaling.

### Guiding Principles
1. **Deterministic Simulation over Generative Fiction**: AI is used for natural-language strategy translation into candidate JSON rules, not for fabricating backtest trade logs or synthetic backtest candles.
2. **Zero-Lookahead Detectors & Strict Validation**: Indicators and structure detectors expose `confirmationBarIndex` and avoid referencing future bars; unsupported strategy rules fail validation explicitly rather than being silently ignored.
3. **Explicit Risk Tracking**: Live trade gates and prop-mode limits enforce explicit rule checks before recording trades or opening simulated positions.

---

## 4. Future Roadmap (Not Yet Implemented)

The following capabilities are future goals and are **not** currently implemented in the shipped codebase:
1. **Live Prop-Firm Drawdown Gates & Real-Time Warnings**: Total/trailing drawdown enforcement and real-time drawdown warning systems.
2. **Audit-Grade Strategy Packaging**: Cryptographic signing/attestation for third-party performance verification (`cyrb53` and FNV-1a are non-cryptographic reproducibility hashes only).
3. **Brokerage Execution & Desktop Packaging**: Webhook/FIX execution gateways and packaged desktop builds.

---

## 5. System Status (Verified Baseline)

*Note: Live test counts, coverage, and build checks are verified via `npx vitest run --coverage` and `.github/workflows/ci.yml`.*

| Subsystem | Current State | Notes |
|---|---|---|
| **Backtest Engine** | `Candle-Only Deterministic` | Non-cryptographic hashes (`cyrb53` + FNV-1a); known cross-pair spread/pip-conversion limits documented in `FEATURES.md` |
| **Validator** | `Strict Rejection` | Supports FVG, MSS, RSI, ATR/pips SL, rMultiple/pips TP, BE/partialClose/timeStop; rejects sweeps & trailing stops |
| **Journal Export** | `Position-Based` | Single consolidated entry per `positionId` via `buildJournalTrades` |

---

*ODIN Trading System — Built for Quantitative Precision and Capital Discipline.*
