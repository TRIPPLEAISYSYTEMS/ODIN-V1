# Trading Strategy Rules Specification
*ICT / Smart Money Concepts — Forex, POI-based reversal entries*

This document converts the handwritten strategy notes into a structured spec — precise enough to hand to a developer or configure a no-code alerting tool. It maps onto a human-in-the-loop system: the AI scans, filters, and flags qualifying setups; you decide to act or skip.

---

## 1. Overview

An ICT/SMC-style approach: trade reversals at high-quality Points of Interest (POI) that align with higher-timeframe bias, are confirmed by a liquidity sweep and market structure shift, and meet a minimum 1:2 risk-to-reward. Strict daily risk and trade-frequency limits govern execution discipline.

---

## 2. Risk & Trade Management Rules (hard gates — always enforced)

| Rule | Value |
|---|---|
| Risk per trade | 0.5%–1% of account equity — **fixed**, does not scale with RR or setup quality |
| Max trades per day | 5 |
| Max losses per day | 3 — stop trading for the day after the 3rd loss |
| Revenge trading | Not permitted (enforced by the daily loss cap) |
| Trade discipline | Once entered, hold per the original plan — no emotion-driven early exits |
| Post-trade routine | Every trade backtested, journaled, and reviewed |

> *"A missed trade is not a lost trade"* — not a checkable system rule, but worth surfacing as a standing reminder next to any setup you skip, so the system never pressures you into chasing a passed-up alert.

---

## 3. Timeframe Definitions

- **HTF** (bias determination): 4H
- **MTF** (POI marking): 1H and 15min
- **LTF** (entry trigger / MSS confirmation): 1min and 5min

---

## 4. Bias & Market Phase

1. Determine HTF market phase/bias. Only take setups aligned with that bias.
2. Mark Premium and Discount zones (typically the 50% level of the relevant swing range) — look for sells in premium, buys in discount.

---

## 5. POI (Point of Interest) Identification

Marked on MTF & HTF:

- IFVG (Inverse Fair Value Gap)
- FVG (Fair Value Gap)
- OB (Order Block)
- S.Z / D.Z (Supply Zone / Demand Zone)
- Liquidity pools (equal highs/lows, prior swing points)
- Flip Zones / Breaker Blocks (a broken OB, FVG, or S/R level that flips polarity — old resistance retested as new support, or old support retested as new resistance)

---

## 6. Entry Criteria — the AI's confluence checklist

A setup only qualifies as a candidate alert if **all** of the following are true:

- [ ] Market is not ranging, and not in a pullback against bias
- [ ] Entry POI is a valid FVG / IFVG / OB / Flip Zone (Breaker Block)
- [ ] POI is confirmed by S.Z/D.Z confluence and above-average volume
- [ ] A liquidity sweep has occurred at/near the POI
- [ ] A Market Structure Shift (MSS) has occurred at the POI
- [ ] Setup falls within your kill zone (see §7)
- [ ] No high-impact news blackout active for either currency in the pair (see §8)
- [ ] Resulting RR ≥ 1:2

This is deliberately a pass/fail checklist rather than a fuzzy probability score — the right starting point before you have logged outcomes to train a real confidence model against. POI quality and volume confirmation are the most natural candidates to later become weighted scores instead of binary gates.

---

## 7. Kill Zone / Session Filter

**Trading window: 9:00 AM–12:00 PM Nairobi time (EAT, UTC+3) = 06:00–09:00 UTC.**

Nairobi doesn't observe DST, so the UTC window is constant year-round — use 06:00–09:00 UTC as the scanner's active-hours filter regardless of season. This window lines up closely with the **London Kill Zone** (roughly London's 7–10 AM open session), which is the classic ICT rationale for trading it: London's opening volatility and initial liquidity sweeps.

---

## 8. News Block Filter

**Purpose:** avoid entries during high-impact scheduled news, which can spike volatility and blow out spreads in ways disconnected from your POI-based logic.

**Currencies to monitor:** USD, EUR, GBP, JPY, CAD, AUD — every currency represented across your five pairs.

**Impact tier to block:** High-impact ("red folder") events only. Medium/low-impact events rarely move price enough to threaten a 1:2+ setup, and blocking on every medium-impact release would eat into your already-narrow 3-hour kill zone.

**Representative high-impact events by currency:**

| Currency | Watch for |
|---|---|
| USD | NFP, CPI, FOMC rate decisions, ISM PMI, GDP |
| EUR | ECB rate decisions, EU/German CPI, German ZEW/IFO |
| GBP | BOE rate decisions, UK CPI, UK GDP |
| JPY | BOJ rate decisions |
| CAD | BOC rate decisions, Canada CPI, employment data |
| AUD | RBA rate decisions, Australia CPI, employment data |

**Blackout window:**

- Standard high-impact release: 15 min before → 15 min after *(default — flag if you want this adjusted too)*
- Major releases (NFP, FOMC, CPI): **60 min before → 60 min after** — confirmed

**Open trade during blackout:** Flatten/close it before the blackout window begins. This matches the risk-first logic of the rest of the spec (§2's fixed risk sizing, hard daily loss cap) — the same volatility the 60/60 min buffer protects new entries from can also blow out the stop on an existing trade. Revisit this once you have live data on how often it costs you a trade that would've hit target versus how often it saves you from a bad stop-out.

**Implementation note:** requires a live economic calendar feed with impact ratings — Forex Factory, Investing.com, TradingEconomics, and FXStreet all publish calendars a developer could pull from (several offer APIs).

---

## 9. RR & Setup Builder

- Minimum acceptable RR: **1:2**
- Stop: beyond the POI invalidation point (e.g. beyond the OB/FVG boundary)
- Target: next relevant liquidity pool or structural level
- Any setup whose structural stop/target doesn't clear 1:2 is discarded before it reaches you

---

## 10. Pairs

- USD/JPY
- EUR/USD
- USD/CAD
- AUD/USD
- GBP/USD

*(EUR/USD confirmed active. "USD/GPB" read as GBP/USD.)*

---

## 11. How this maps to the alert system

| Stage | What it does |
|---|---|
| Config | Rules, RR minimum, pairs, kill zone, news filter (§2, 7, 8, 9, 10) |
| Market scanner | Applies kill zone filter, news blackout filter, HTF bias, premium/discount, excludes ranging markets |
| AI scoring | Checks the §6 confluence checklist |
| RR builder | Computes stop/target from structure, enforces 1:2 minimum |
| Alert | Shows pair, direction, entry POI, stop, target, RR, and which criteria triggered it |
| You | Act or skip — outcome logged either way, feeds back into refining the checklist over time |

---

## 12. Suggested Implementation Stack

| Layer | Tool / library | Notes |
|---|---|---|
| Language | Python | Standard for this kind of system — data handling, broker connectivity, quant libraries |
| Market data / broker | `MetaTrader5` (pip) — confirmed | Official package is Windows-only natively; run it on a Windows VPS so your own laptop's OS doesn't matter |
| Data handling | `pandas`, `numpy` | OHLC candle manipulation across timeframes |
| Pattern detection (§5–6) | `smartmoneyconcepts` (pip) | Actively maintained package purpose-built for ICT/SMC: FVG, order blocks, liquidity, swing highs/lows, BOS/CHOCH. Flip zones/breaker blocks and your specific confluence rules need custom logic on top |
| News calendar (§8) | Third-party Forex Factory feed, or Trading Economics / Finnhub API | No free official Forex Factory API; third-party feeds republish it with impact ratings |
| Scheduling | `APScheduler` or cron | Kill zone is only a 3-hour window/day, so a simple scheduler is enough |
| Alert delivery | Telegram Bot API (`python-telegram-bot`) | Standard for solo trading bots — free, near-instant push to your phone |
| Logging / feedback loop | SQLite, or Google Sheets API | SQLite is simplest (file-based, no server); Sheets if you want to review by hand |
| Backtesting | `backtesting.py` or `vectorbt` | Test §5–8 rules against history before trusting live alerts |
| Hosting | Windows VPS (e.g. ~$10–15/mo) | Runs MT5 + the scanner continuously through the kill zone without needing your own PC on |

---

## 13. Recommended Rollout Sequence (since you're building this from scratch)

Building the tool and proving the strategy are two separate problems — worth sequencing them rather than doing both at once:

1. **Manual backtest.** Mark up §4–9 by hand on historical charts (aim for a real sample — 50+ instances) before writing any code. This is also how you build the discretionary skill to judge what a "valid" POI actually looks like.
2. **Manual demo trading.** Trade the rules by hand on a demo account for a sustained stretch to confirm the edge holds walking forward, not just in hindsight.
3. **Build & validate the code.** Once manual results are consistent, build the §12 detection logic and check it against the same historical data — its flagged setups should match what you found by hand.
4. **Alert-only demo run.** Run the finished scanner against a demo account before it ever touches real capital.
5. **Start small.** When you do go live, size well below your 0.5–1% cap at first while you confirm live spread/slippage match your backtest assumptions.

---

## Status

**Spec fully complete.** Every parameter is defined: risk rules, timeframes, POI types (including flip zones/breaker blocks), entry checklist, kill zone, news blackout (buffers and open-trade handling), RR builder, pairs, platform (MT5), implementation stack, and a rollout sequence for validating the strategy before automating it.

This is ready to hand to a developer or configure in a no-code alerting tool. Given you're building from scratch, §13 step 1 — manually backtesting §4–9 on historical charts — is the natural next move before any code gets written.
