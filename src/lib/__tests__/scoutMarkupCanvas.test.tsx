// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ScoutMarkupCanvas } from '../../components/charting/ScoutMarkupCanvas';
import type { ScoutChartFocus } from '../../types/scout';

function createMockCanvasContext() {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'alphabetic',
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 6 })),
    setLineDash: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function makeRichFocus(withCandles = true): ScoutChartFocus {
  const baseTs = Date.UTC(2026, 9, 15, 8, 0, 0);
  const candles = withCandles
    ? Array.from({ length: 10 }, (_, idx) => {
        const open = 1.08 + idx * 0.001;
        const close = idx % 2 === 0 ? open + 0.0015 : open - 0.0005;
        return {
          timestamp: baseTs + idx * 300_000,
          open,
          high: Math.max(open, close) + 0.0008,
          low: Math.min(open, close) - 0.0008,
          close,
          volume: 100 + idx,
        };
      })
    : [];

  return {
    alertId: 'alert-rich-1',
    pair: 'EUR/USD',
    timeframe: '15m',
    htfTimeframe: '1h',
    direction: 'BULLISH',
    primaryLabel: 'Bullish Pivot OB + FVG',
    windowStartTs: baseTs,
    windowEndTs: baseTs + 9 * 300_000,
    swingHigh: { type: 'HIGH', price: 1.095, timestamp: baseTs + 7 * 300_000 },
    swingLow: { type: 'LOW', price: 1.078, timestamp: baseTs + 300_000 },
    fibLevels: [
      { ratio: 0, label: '0', price: 1.095, zone: 'PREMIUM' },
      { ratio: 0.5, label: '0.5', price: 1.0865, zone: 'EQUILIBRIUM' },
      { ratio: 1, label: '1', price: 1.078, zone: 'DISCOUNT' },
    ],
    candles,
    overlays: [
      {
        kind: 'zone',
        id: 'htf-prem',
        label: 'HTF Premium Zone',
        color: '#fb7185',
        top: 1.095,
        bottom: 1.0865,
        startTs: baseTs,
        endTs: baseTs + 9 * 300_000,
        category: 'HTF_ZONE',
      },
      {
        kind: 'zone',
        id: 'htf-disc',
        label: 'HTF Discount Zone',
        color: '#34d399',
        top: 1.0865,
        bottom: 1.078,
        startTs: baseTs,
        endTs: baseTs + 9 * 300_000,
        category: 'HTF_ZONE',
      },
      {
        kind: 'zone',
        id: 'ob-bull',
        label: 'Bullish Pivot Order Block',
        color: '#38bdf8',
        top: 1.083,
        bottom: 1.0815,
        startTs: baseTs + 2 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'OB',
      },
      {
        kind: 'zone',
        id: 'ob-bear',
        label: 'Bearish Order Block',
        color: '#fb923c',
        top: 1.093,
        bottom: 1.0915,
        startTs: baseTs + 4 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'OB',
      },
      {
        kind: 'zone',
        id: 'fvg-bull',
        label: 'Bullish FVG',
        color: '#34d399',
        top: 1.0848,
        bottom: 1.0838,
        startTs: baseTs + 3 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'FVG',
      },
      {
        kind: 'zone',
        id: 'fvg-bear',
        label: 'Bearish FVG',
        color: '#fb7185',
        top: 1.091,
        bottom: 1.09,
        startTs: baseTs + 5 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'FVG',
      },
      {
        kind: 'zone',
        id: 'ifvg-bull',
        label: 'Bullish IFVG',
        color: '#2dd4bf',
        top: 1.0856,
        bottom: 1.085,
        startTs: baseTs + 6 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'IFVG',
      },
      {
        kind: 'zone',
        id: 'ifvg-bear',
        label: 'Bearish IFVG',
        color: '#c084fc',
        top: 1.0895,
        bottom: 1.089,
        startTs: baseTs + 6 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'IFVG',
      },
      {
        kind: 'zone',
        id: 'sd-demand',
        label: 'Fresh Demand Zone',
        color: '#34d399',
        top: 1.0805,
        bottom: 1.0792,
        startTs: baseTs + 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'SUPPLY_DEMAND',
      },
      {
        kind: 'zone',
        id: 'sd-supply',
        label: 'Supply Zone',
        color: '#ef4444',
        top: 1.0942,
        bottom: 1.0932,
        startTs: baseTs + 7 * 300_000,
        endTs: baseTs + 9 * 300_000,
        category: 'SUPPLY_DEMAND',
      },
      {
        kind: 'line',
        id: 'liq-bsl',
        label: 'BSL Equal Highs',
        color: '#f472b6',
        price: 1.0948,
        startTs: baseTs + 6 * 300_000,
        dashed: true,
        category: 'LIQUIDITY',
      },
      {
        kind: 'line',
        id: 'sw-high',
        label: 'HTF Swing High',
        color: '#f59e0b',
        price: 1.095,
        category: 'SWING',
      },
      {
        kind: 'line',
        id: 'plan-entry',
        label: 'Entry',
        color: '#38bdf8',
        price: 1.0842,
        category: 'PLAN',
      },
      {
        kind: 'line',
        id: 'mss-line',
        label: 'Bullish MSS',
        color: '#10b981',
        price: 1.087,
        startTs: baseTs + 5 * 300_000,
        category: 'MSS',
      },
      {
        kind: 'marker',
        id: 'mk-hh',
        label: 'HH 1.09500',
        color: '#34d399',
        price: 1.095,
        timestamp: baseTs + 7 * 300_000,
        position: 'above',
        category: 'SWING',
      },
      {
        kind: 'marker',
        id: 'mk-ll',
        label: 'LL 1.07800',
        color: '#fb7185',
        price: 1.078,
        timestamp: baseTs + 300_000,
        position: 'below',
        category: 'SWING',
      },
    ],
    createdAt: baseTs,
  };
}

describe('ScoutMarkupCanvas ICT Overlay & Fib Rendering', () => {
  let mockCtx: CanvasRenderingContext2D;

  beforeEach(() => {
    mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx as any);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('draws HTF zones, Fib OTE pocket, Pivot OBs, FVGs, IFVGs, liquidity, swings, candles, and crosshair', () => {
    const { container } = render(
      <ScoutMarkupCanvas focus={makeRichFocus(true)} decimals={5} />
    );

    const canvas = container.querySelector('canvas')!;
    expect(canvas).toBeTruthy();
    expect((mockCtx.fillRect as any).mock.calls.length).toBeGreaterThan(10);
    expect((mockCtx.fillText as any).mock.calls.length).toBeGreaterThan(5);
    const renderedFibTexts = (mockCtx.fillText as any).mock.calls.map((c: any[]) => String(c[0]));
    expect(renderedFibTexts.some((t: string) => /^0\.5 \(1\.08650\)$/.test(t))).toBe(true);
    expect((mockCtx.setLineDash as any).mock.calls.some((args: any[]) => JSON.stringify(args[0]) === '[4,4]')).toBe(true);

    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 720,
      height: 420,
      right: 720,
      bottom: 420,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.mouseMove(canvas, { clientX: 200, clientY: 180 });
    expect(screen.getByText(/O 1\./)).toBeTruthy();

    fireEvent.mouseLeave(canvas);
    expect(screen.getByText('Bull OB')).toBeTruthy();
  });

  it('toggles every structural overlay layer and renders empty-candle structural map mode cleanly', () => {
    render(
      <ScoutMarkupCanvas
        focus={makeRichFocus(false)}
        fibHighOverride={1.096}
        fibLowOverride={1.077}
        decimals={5}
      />
    );

    const toggleLabels = [
      'HTF Prem/Disc',
      'HTF Fib',
      'Pivot OB Boxes',
      'FVG Boxes',
      'HH/HL/LH/LL',
      'Liquidity',
    ];

    for (const label of toggleLabels) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn.getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(btn);
      expect(btn.getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('supports interactive wheel zoom, drag pan, reset view, and strips duplicated price suffixes', () => {
    const rich = makeRichFocus(true);
    const baseTs = rich.windowStartTs!;
    const manyCandles = Array.from({ length: 30 }, (_, idx) => {
      const open = 1.08 + idx * 0.0005;
      const close = idx % 2 === 0 ? open + 0.001 : open - 0.0004;
      return {
        timestamp: baseTs + idx * 300_000,
        open,
        high: Math.max(open, close) + 0.0006,
        low: Math.min(open, close) - 0.0006,
        close,
        volume: 100 + idx,
      };
    });
    const { container } = render(
      <ScoutMarkupCanvas
        focus={{ ...rich, candles: manyCandles, windowEndTs: baseTs + 29 * 300_000 }}
        decimals={5}
      />
    );
    const canvas = container.querySelector('canvas')!;
    fireEvent.wheel(canvas, { deltaY: -120 });
    expect(screen.getByRole('button', { name: 'Reset View' })).toBeTruthy();

    fireEvent.mouseDown(canvas, { clientX: 250, clientY: 180 });
    fireEvent.mouseMove(canvas, { clientX: 210, clientY: 180 });
    fireEvent.mouseUp(canvas);
    fireEvent.doubleClick(canvas);
    expect(screen.queryByRole('button', { name: 'Reset View' })).toBeNull();

    const renderedTexts = (mockCtx.fillText as any).mock.calls.map((c: any[]) => String(c[0]));
    expect(renderedTexts.some((t: string) => /1\.09500 \(1\.09500\)/.test(t))).toBe(false);
  });
});
