// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import {
  computeRAtPrice,
  createInitialTrackingState,
  evaluateTradeTick,
} from '../tradeTracker';
import { tradeToDbRecord, dbRecordToTrade } from '../tradeMappers';

vi.mock('../db', () => ({
  getAllTradesFromIDB: vi.fn().mockResolvedValue([]),
  saveTradeToIDB: vi.fn().mockResolvedValue(undefined),
  saveTradesBatchToIDB: vi.fn().mockResolvedValue(undefined),
  deleteTradeFromIDB: vi.fn().mockResolvedValue(undefined),
  clearAllTradesFromIDB: vi.fn().mockResolvedValue(undefined),
  getAllAccountsFromIDB: vi.fn().mockResolvedValue([]),
  saveAccountToIDB: vi.fn().mockResolvedValue(undefined),
  saveAccountsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  getAllStrategiesFromIDB: vi.fn().mockResolvedValue([]),
  saveStrategyToIDB: vi.fn().mockResolvedValue(undefined),
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { ActiveTradesTracker } from '../../components/ActiveTradesTracker';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { OfflineIndicator } from '../../components/OfflineIndicator';
import type { Trade } from '../../types/trade';

function makeOpenTrade(overrides: Partial<Trade> = {}): Trade {
  const today = new Date().toISOString().split('T')[0];
  return {
    id: 'tr-user-track-1',
    accountId: 'acc-demo-primary',
    isBacktest: false,
    date: today,
    timeUTC: '07:30',
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.1000,
    stopLossPrice: 1.0950,
    takeProfitPrice: 1.1150,
    riskPercentage: 1.0,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 3.0,
    status: 'OPEN',
    rules: {
      notRangingAlignedHTF: true,
      validPOI: true,
      volumeAndZoneConfirmation: true,
      liquiditySweep: true,
      mssConfirmed: true,
      inKillZone: true,
      noNewsBlackout: true,
      minRRMet: true,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    ruleComplianceScore: 10,
    screenshots: [],
    mindset: 'Calm & Objective',
    notes: 'London session OB',
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    ...overrides,
  };
}

describe('Phase 9: Active Trade Lifecycle Tracking & PWA Standalone Compliance', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('tradeTracker pure engine', () => {
    it('tracks BUY and SELL MFE/MAE, deduplicates milestones, and closes accurately on TP/SL', () => {
      const openedAt = 1_760_000_000_000;
      const buyTrade = makeOpenTrade({
        createdAt: openedAt,
        tracking: createInitialTrackingState(
          {
            pair: 'EUR/USD',
            direction: 'BUY',
            entryPrice: 1.1000,
            stopLossPrice: 1.0950,
            takeProfitPrice: 1.1150,
            createdAt: openedAt,
          },
          openedAt
        ),
      });

      // Adverse tick -> MAE -0.5R
      const tick1 = evaluateTradeTick(
        buyTrade,
        { price: 1.0975, high: 1.1000, low: 1.0975, timestamp: openedAt + 60_000 },
        openedAt + 60_000
      );
      expect(tick1.kind).toBe('STILL_OPEN');
      if (tick1.kind === 'STILL_OPEN') {
        expect(tick1.tracking.currentR).toBe(-0.5);
        expect(tick1.tracking.maeR).toBe(-0.5);
      }

      // Favorable tick crossing +1R and +50% TP (at 1.1075 = +1.5R = 50% TP)
      const step2Trade = { ...buyTrade, tracking: tick1.tracking };
      const tick2 = evaluateTradeTick(
        step2Trade,
        { price: 1.1080, high: 1.1085, low: 1.1050, timestamp: openedAt + 120_000 },
        openedAt + 120_000
      );
      expect(tick2.kind).toBe('STILL_OPEN');
      if (tick2.kind === 'STILL_OPEN') {
        expect(tick2.tracking.currentR).toBe(1.6);
        expect(tick2.tracking.mfeR).toBe(1.7);
        expect(tick2.newMilestones.map((m) => m.type)).toContain('MILESTONE_1R');
        expect(tick2.newMilestones.map((m) => m.type)).toContain('MILESTONE_50_TP');
      }

      // Repeating +1.8R does not duplicate MILESTONE_1R or MILESTONE_50_TP
      const step3Trade = { ...step2Trade, tracking: tick2.tracking };
      const tick3 = evaluateTradeTick(
        step3Trade,
        { price: 1.1090, timestamp: openedAt + 180_000 },
        openedAt + 180_000
      );
      expect(tick3.kind).toBe('STILL_OPEN');
      if (tick3.kind === 'STILL_OPEN') {
        expect(tick3.newMilestones).toHaveLength(0);
      }

      // Reaching Take Profit closes as WIN
      const step4Trade = { ...step3Trade, tracking: tick3.tracking };
      const tick4 = evaluateTradeTick(
        step4Trade,
        { price: 1.1152, high: 1.1155, low: 1.1095, timestamp: openedAt + 240_000 },
        openedAt + 240_000
      );
      expect(tick4.kind).toBe('CLOSED');
      if (tick4.kind === 'CLOSED') {
        expect(tick4.outcome).toBe('WIN');
        expect(tick4.exitPrice).toBe(1.1150);
        expect(tick4.realizedR).toBe(3.0);
        expect(tick4.exitReason).toBe('TP_HIT');
      }

      // SELL trade test
      const sellTrade = makeOpenTrade({
        direction: 'SELL',
        entryPrice: 2750,
        stopLossPrice: 2760,
        takeProfitPrice: 2720,
        projectedRR: 3.0,
        createdAt: openedAt,
      });
      const sellEval = evaluateTradeTick(
        sellTrade,
        { price: 2740, timestamp: openedAt + 60_000 },
        openedAt + 60_000
      );
      expect(sellEval.kind).toBe('STILL_OPEN');
      if (sellEval.kind === 'STILL_OPEN') {
        expect(sellEval.tracking.currentR).toBe(1.0);
      }
    });

    it('guards against stale pre-entry candle extremes and enforces conservative SL-first + breakeven protection', () => {
      const openedAt = 1_760_000_120_000;
      const trade = makeOpenTrade({
        createdAt: openedAt,
        tracking: createInitialTrackingState(
          {
            pair: 'EUR/USD',
            direction: 'BUY',
            entryPrice: 1.1000,
            stopLossPrice: 1.0950,
            takeProfitPrice: 1.1150,
            createdAt: openedAt,
          },
          openedAt
        ),
      });

      // Stale candle (timestamp < openedAt) has a wick below SL, but current price is valid: should NOT stop out
      const staleTick = evaluateTradeTick(
        trade,
        { price: 1.1010, high: 1.1020, low: 1.0900, timestamp: openedAt - 60_000 },
        openedAt + 10_000
      );
      expect(staleTick.kind).toBe('STILL_OPEN');

      // Same-bar ambiguity where both SL and TP are touched -> conservative SL-first
      const ambiguousTick = evaluateTradeTick(
        trade,
        { price: 1.1150, high: 1.1160, low: 1.0940, timestamp: openedAt + 60_000 },
        openedAt + 60_000
      );
      expect(ambiguousTick.kind).toBe('CLOSED');
      if (ambiguousTick.kind === 'CLOSED') {
        expect(ambiguousTick.outcome).toBe('LOSS');
        expect(ambiguousTick.exitReason).toBe('SL_HIT');
      }

      // Moved SL to Breakeven preserves initialStopLossPrice for R and closes as BREAKEVEN 0R
      const beTrade: Trade = {
        ...trade,
        stopLossPrice: 1.1000,
        tracking: {
          ...trade.tracking!,
          breakevenMoved: true,
        },
      };
      expect(computeRAtPrice(beTrade, 1.1050)).toBe(1.0);
      const beHit = evaluateTradeTick(
        beTrade,
        { price: 1.0998, timestamp: openedAt + 90_000 },
        openedAt + 90_000
      );
      expect(beHit.kind).toBe('CLOSED');
      if (beHit.kind === 'CLOSED') {
        expect(beHit.outcome).toBe('BREAKEVEN');
        expect(beHit.realizedR).toBe(0);
        expect(beHit.exitReason).toBe('BE_HIT');
      }
    });

    it('round-trips tracking state through tradeToDbRecord and dbRecordToTrade', () => {
      const openedAt = 1_760_000_000_000;
      const trade = makeOpenTrade({
        tracking: createInitialTrackingState(
          {
            pair: 'EUR/USD',
            direction: 'BUY',
            entryPrice: 1.1000,
            stopLossPrice: 1.0950,
            takeProfitPrice: 1.1150,
            createdAt: openedAt,
          },
          openedAt
        ),
      });
      const dbRecord = tradeToDbRecord(trade, 'user-1');
      const restored = dbRecordToTrade(dbRecord);
      expect(restored.tracking?.initialStopLossPrice).toBe(1.0950);
      expect(restored.tracking?.milestones).toHaveLength(1);
    });
  });

  describe('TradingContext & ActiveTradesTracker integration', () => {
    it('initializes tracking on OPEN trade, updates via manual checkpoint & BE move, polls /api/market/quotes, and auto-logs closure to Journal', async () => {
      let quotePrice = 1.1050;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/api/market/quotes')) {
            return new Response(
              JSON.stringify({
                quotes: [
                  {
                    symbol: 'EUR/USD',
                    price: quotePrice,
                    timestamp: Date.now() + 5000,
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
        })
      );

      let ctx!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctx = useTrading();
        return null;
      };

      render(
        <TradingProvider>
          <GrabCtx />
          <ActiveTradesTracker />
        </TradingProvider>
      );

      const today = new Date().toISOString().split('T')[0];
      let openTrade!: Trade;
      act(() => {
        openTrade = ctx.addTrade({
          isBacktest: false,
          date: today,
          timeUTC: '07:30',
          pair: 'EUR/USD',
          direction: 'BUY',
          htfBias: 'Bullish',
          zone: 'Discount',
          poiType: 'Order Block',
          timeframeLTF: '5m',
          timeframeMTF: '15m',
          timeframeHTF: '4h',
          entryPrice: 1.1000,
          stopLossPrice: 1.0950,
          takeProfitPrice: 1.1150,
          riskPercentage: 1.0,
          accountEquity: 50000,
          riskAmountUSD: 500,
          projectedRR: 3.0,
          status: 'OPEN',
          rules: {
            notRangingAlignedHTF: true,
            validPOI: true,
            volumeAndZoneConfirmation: true,
            liquiditySweep: true,
            mssConfirmed: true,
            inKillZone: true,
            noNewsBlackout: true,
            minRRMet: true,
            fixedRiskSizing: true,
            heldPerPlan: true,
          },
          screenshots: [],
          mindset: 'Calm & Objective',
          notes: 'Tracked live entry',
          lessonsLearned: '',
          tags: [],
        });
      });

      expect(openTrade.tracking).toBeDefined();
      expect(ctx.activeOpenTrades).toHaveLength(1);
      expect(screen.getByText(/Active Trade Tracker/i)).toBeDefined();

      // Sync live price (+1.0R)
      await act(async () => {
        await ctx.syncActiveTradesNow();
      });

      await waitFor(() => {
        expect(ctx.trades[0].tracking?.currentPrice).toBe(1.1050);
        expect(ctx.trades[0].tracking?.currentR).toBe(1.0);
      });

      // Move SL to Breakeven
      act(() => {
        ctx.moveTradeStopToBreakeven(openTrade.id);
      });
      expect(ctx.trades[0].stopLossPrice).toBe(1.1000);
      expect(ctx.trades[0].tracking?.breakevenMoved).toBe(true);

      // Update checkpoint via ActiveTradesTracker UI to TP (1.1155) -> closes & auto-logs WIN
      const checkpointInput = screen.getByLabelText(/Checkpoint price for EUR\/USD/i);
      fireEvent.change(checkpointInput, { target: { value: '1.1155' } });
      fireEvent.click(screen.getByRole('button', { name: /Update Price/i }));

      await waitFor(() => {
        const closed = ctx.trades.find((t) => t.id === openTrade.id)!;
        expect(closed.status).toBe('WIN');
        expect(closed.exitPrice).toBe(1.1150);
        expect(closed.realizedR).toBe(3.0);
        expect(closed.pnlUSD).toBe(1500);
        expect(closed.notes).toContain('[AUTO-LOGGED OUTCOME');
        expect(ctx.activeOpenTrades).toHaveLength(0);
        expect(ctx.recentAutoClosedNotices).toHaveLength(1);
      });
    });
  });

  describe('PWA Assets, Standalone Install Button & Offline Indicator', () => {
    it('verifies all required PWA icons exist with valid PNG/SVG headers', () => {
      const publicDir = path.resolve(process.cwd(), 'public');
      const pngFiles = [
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
        'apple-touch-icon.png',
      ];
      for (const name of pngFiles) {
        const buf = fs.readFileSync(path.join(publicDir, name));
        // PNG magic bytes: 89 50 4E 47
        expect(buf[0]).toBe(0x89);
        expect(buf[1]).toBe(0x50);
        expect(buf[2]).toBe(0x4e);
        expect(buf[3]).toBe(0x47);
      }
      const svg = fs.readFileSync(path.join(publicDir, 'icon.svg'), 'utf8');
      expect(svg).toContain('<svg');
    });

    it('renders PWAInstallButton on beforeinstallprompt, calls prompt(), and hides in standalone mode', async () => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }))
      );

      render(<PWAInstallButton />);
      expect(screen.queryByRole('button', { name: /Install ODIN Standalone App/i })).toBeNull();

      const promptMock = vi.fn().mockResolvedValue(undefined);
      const evt = new Event('beforeinstallprompt') as any;
      evt.prompt = promptMock;
      evt.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

      act(() => {
        window.dispatchEvent(evt);
      });

      const installBtn = await waitFor(() =>
        screen.getByRole('button', { name: /Install ODIN Standalone App/i })
      );
      await act(async () => {
        fireEvent.click(installBtn);
      });
      expect(promptMock).toHaveBeenCalledTimes(1);

      cleanup();

      // Standalone mode hides the button
      vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
          matches: query === '(display-mode: standalone)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }))
      );
      render(<PWAInstallButton />);
      act(() => {
        window.dispatchEvent(evt);
      });
      expect(screen.queryByRole('button', { name: /Install ODIN/i })).toBeNull();
    });

    it('renders OfflineIndicator only when navigator goes offline', () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      render(<OfflineIndicator />);
      expect(screen.queryByText(/Offline Mode/i)).toBeNull();

      act(() => {
        window.dispatchEvent(new Event('offline'));
      });
      expect(screen.getByText(/Offline Mode — Cached data is being used\./i)).toBeDefined();

      act(() => {
        window.dispatchEvent(new Event('online'));
      });
      expect(screen.queryByText(/Offline Mode/i)).toBeNull();
    });
  });
});
