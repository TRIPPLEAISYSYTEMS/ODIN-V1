import { describe, it, expect } from 'vitest';
import { runFixture, runWithCandles, bar, FIXTURE_STRATEGY, eur, T0, STEP } from './fixtures';
import { buildJournalTrades } from '../journalExport';

const CTX = { timeframe: '5m', sizingValue: 1, accountId: 'acc-1', initialBalance: 50000, runHash: 'abc123', strategyName: 'Fixture', nowMs: 1700000000000 };
const PARTIAL = { ...FIXTURE_STRATEGY, management: [{ type: 'partialClose', atR: 1, percent: 50 }] };
const PARTIAL_BE = { ...FIXTURE_STRATEGY, management: [{ type: 'partialClose', atR: 1, percent: 50 }, { type: 'moveToBreakeven', atR: 1 }] };
const BE = { ...FIXTURE_STRATEGY, management: [{ type: 'moveToBreakeven', atR: 1 }] };
const TIME_STOP = { ...FIXTURE_STRATEGY, management: [{ type: 'timeStop', barsLimit: 1 }] };

describe('journal export: one entry per position', () => {
  it('J1: a partial close plus the target becomes ONE winning entry with merged numbers', () => {
    const r = runFixture(
      [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1055, 1.1038, 1.105)],
      PARTIAL
    );
    expect(r.trades.length).toBe(2);
    const entries = buildJournalTrades(r.trades, CTX);
    expect(entries.length).toBe(1);
    const e = entries[0];
    expect(e.id).toBe('bt-import-1700000000000-0');
    expect(e.status).toBe('WIN');
    expect(e.pnlUSD).toBeCloseTo(750, 2);
    expect(e.realizedR).toBeCloseTo(1.5, 2);
    expect(e.riskAmountUSD).toBeCloseTo(500, 2);
    expect(e.pair).toBe('EUR/USD');
    expect(e.direction).toBe('BUY');
    expect(e.entryPrice).toBeCloseTo(1.103, 5);
    expect(e.stopLossPrice).toBeCloseTo(1.102, 5);
    expect(e.takeProfitPrice).toBeCloseTo(1.105, 5);
    expect(e.exitPrice).toBeCloseTo(1.105, 5);
    expect(e.projectedRR).toBeCloseTo(2, 4);
    expect(e.lessonsLearned).toContain('after 1 partial close');
    expect(e.accountId).toBe('acc-1');
    expect(e.accountEquity).toBe(50000);
  });

  it('J2: a partial win followed by a breakeven remainder is ONE WIN entry with a finite projectedRR', () => {
    const r = runFixture(
      [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1041, 1.1029, 1.103)],
      PARTIAL_BE
    );
    const entries = buildJournalTrades(r.trades, CTX);
    expect(entries.length).toBe(1);
    const e = entries[0];
    expect(e.status).toBe('WIN');
    expect(e.pnlUSD).toBeCloseTo(250, 2);
    expect(e.stopLossPrice).toBeCloseTo(1.102, 5);
    expect(e.exitPrice).toBeCloseTo(1.103, 5);
    expect(Number.isFinite(e.projectedRR)).toBe(true);
    expect(e.projectedRR).toBeCloseTo(2, 4);
  });

  it('J3: a breakeven exit keeps the ORIGINAL stop and a finite projectedRR, status BREAKEVEN', () => {
    const r = runFixture(
      [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1041, 1.1029, 1.103)],
      BE
    );
    expect(r.trades.length).toBe(1);
    expect(r.trades[0].exitReason).toBe('BREAKEVEN');
    const e = buildJournalTrades(r.trades, CTX)[0];
    expect(e.status).toBe('BREAKEVEN');
    expect(e.pnlUSD).toBeCloseTo(0, 2);
    expect(e.stopLossPrice).toBeCloseTo(1.102, 5);
    expect(Number.isFinite(e.projectedRR)).toBe(true);
    expect(e.projectedRR).toBeCloseTo(2, 4);
  });

  it('J4: a stop loss is a LOSS entry', () => {
    const r = runFixture([bar(1.103, 1.1032, 1.1015, 1.1028), bar(1.1028, 1.106, 1.1027, 1.1055)]);
    const e = buildJournalTrades(r.trades, CTX)[0];
    expect(e.status).toBe('LOSS');
    expect(e.pnlUSD).toBeCloseTo(-500, 2);
    expect(e.realizedR).toBeCloseTo(-1, 2);
    expect(e.projectedRR).toBeCloseTo(2, 4);
  });

  it('J5: a profitable TIME_STOP exit is a WIN (the status follows the money, not the exit reason)', () => {
    const r = runFixture([bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104)], TIME_STOP);
    expect(r.trades.length).toBe(1);
    expect(r.trades[0].exitReason).toBe('TIME_STOP');
    const e = buildJournalTrades(r.trades, CTX)[0];
    expect(e.status).toBe('WIN');
    expect(e.pnlUSD).toBeCloseTo(500, 2);
    expect(e.lessonsLearned).toContain('TIME_STOP');
  });

  it('J6: over a random run with partial close and breakeven, entries match positions and money adds up', () => {
    let s = 7;
    const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
    let p = 1.1;
    const candles = Array.from({ length: 3000 }, (_, i) => {
      const o = p; const c = o + (rnd() - 0.5) * 0.0012; p = c;
      return { timestamp: T0 + i * STEP, open: o, high: Math.max(o, c) + rnd() * 0.0004, low: Math.min(o, c) - rnd() * 0.0004, close: c, volume: 1 };
    });
    const strategy: any = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, direction: 'both', allOf: [{ type: 'fairValueGap', minSizeAtr: 0.2 }] }, stopLoss: { type: 'atr', offsetAtr: 1.5 }, management: [{ type: 'partialClose', atR: 1, percent: 50 }, { type: 'moveToBreakeven', atR: 1 }] };
    const r = runWithCandles(candles, strategy);
    expect(r.totalRows).toBeGreaterThan(r.totalTrades);
    const entries = buildJournalTrades(r.trades, CTX);
    expect(entries.length).toBe(r.totalTrades);
    const sum = entries.reduce((acc, e) => acc + (e.pnlUSD ?? 0), 0);
    expect(Math.abs(sum - r.totalNetPnlUSD)).toBeLessThan(0.05 * entries.length + 0.01);
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    for (const e of entries) {
      expect(Number.isFinite(e.projectedRR)).toBe(true);
      expect(e.projectedRR).toBeGreaterThan(0);
      const pnl = e.pnlUSD ?? 0;
      expect(e.status).toBe(pnl > 0 ? 'WIN' : pnl < 0 ? 'LOSS' : 'BREAKEVEN');
      expect(e.accountEquity).toBe(50000);
    }
    expect(eur.symbol).toBe('EUR/USD');
  });
});
