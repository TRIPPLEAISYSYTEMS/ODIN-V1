// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { ActiveIndicator, Candle, DrawingObject, DrawingToolType, ObjectTreeGroup } from '../../types/charting';
import {
  DRAWING_TOOLS_METADATA,
  createDrawingObject,
  renderDrawingsOnCanvas,
  hitTestDrawing,
  CanvasCoordHelpers,
} from '../charting/drawings';
import { ObjectTreePanel } from '../../components/charts/ObjectTreePanel';
import { DrawingToolbar } from '../../components/charts/DrawingToolbar';
import { PaperTradingPanel } from '../../components/charts/PaperTradingPanel';
import {
  createInitialPaperAccount,
  loadPaperAccount,
  savePaperAccount,
  placePaperOrder,
  cancelPaperOrder,
  evaluatePaperTriggers,
  computeUnrealizedPnlUSD,
  getPaperContractMultiplier,
} from '../paperTrading';
import { UltimateChartCanvas } from '../../components/UltimateChartCanvas';
import { MarketScreenerView } from '../../components/MarketScreenerView';
import { TradingProvider } from '../../context/TradingContext';

function makeMockCanvasCtx(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    clearRect: vi.fn(),
    scale: vi.fn(),
    setTransform: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 42 } as TextMetrics)),
    setLineDash: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() } as unknown as CanvasGradient)),
    strokeStyle: '#ffffff',
    fillStyle: '#ffffff',
    lineWidth: 1,
    font: '10px sans-serif',
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
}

function makeSampleCandles(count: number = 40): Candle[] {
  const baseTs = Date.UTC(2026, 9, 1, 9, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const o = 100 + Math.sin(i * 0.35) * 3;
    const c = o + (i % 2 === 0 ? 1.2 : -0.9);
    return {
      timestamp: baseTs + i * 900_000,
      formattedTime: `Bar ${i}`,
      open: Number(o.toFixed(4)),
      high: Number((Math.max(o, c) + 0.9).toFixed(4)),
      low: Number((Math.min(o, c) - 0.8).toFixed(4)),
      close: Number(c.toFixed(4)),
      volume: 1000 + i * 50,
    };
  });
}

describe('TradingView Drawings, ObjectTree, PaperTrading & Screener UI Coverage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('1. Drawing Rendering & Hit-Testing Engine (all 29 drawing tools)', () => {
    it('creates, renders, selects, and hit-tests every drawing tool without error', () => {
      const candles = makeSampleCandles(40);
      const helpers: CanvasCoordHelpers = {
        width: 900,
        plotWidth: 820,
        chartHeight: 500,
        startIndex: 0,
        endIndex: 39,
        candleWidth: 18,
        visibleCandles: candles,
        allCandles: candles,
        getY: (price: number) => 400 - (price - 95) * 20,
        getPriceFromY: (y: number) => 95 + (400 - y) / 20,
        getXForTimestamp: (ts: number, fallbackIdx?: number) => {
          const idx = candles.findIndex((c) => c.timestamp === ts);
          return (idx >= 0 ? idx : fallbackIdx ?? 0) * 20 + 10;
        },
        findIndexByTimestamp: (ts: number) => Math.max(0, candles.findIndex((c) => c.timestamp === ts)),
      };

      const pts = (count: number): DrawingObject['points'] => {
        const out: DrawingObject['points'] = [];
        for (let i = 0; i < count; i++) {
          const barIdx = Math.min(35, 3 + i * 5);
          out.push({
            timestamp: candles[barIdx].timestamp,
            price: candles[barIdx].close + (i % 2 === 0 ? 1 : -1),
            index: barIdx,
          });
        }
        return out;
      };

      const drawings: DrawingObject[] = DRAWING_TOOLS_METADATA.filter((m) => m.tool !== 'CURSOR').map(
        (m, idx) => {
          const d = createDrawingObject(m.tool as DrawingToolType, pts(Math.max(1, m.pointsRequired)), undefined, idx === 0 ? 'Test Note' : undefined);
          if (idx % 3 === 1) d.lineStyle = 'dotted';
          return d;
        }
      );
      // Add vertical ray corner case + hidden drawing
      drawings.push({
        ...createDrawingObject('RAY', [
          { timestamp: candles[5].timestamp, price: 100, index: 5 },
          { timestamp: candles[5].timestamp, price: 104, index: 5 },
        ]),
        id: 'drw-vert-ray',
      });
      drawings.push({
        ...createDrawingObject('TRENDLINE', pts(2)),
        visible: false,
      });

      const ctx = makeMockCanvasCtx();
      renderDrawingsOnCanvas(ctx, drawings, helpers, drawings[0].id);

      expect(ctx.save).toHaveBeenCalled();
      expect(ctx.stroke).toHaveBeenCalled();
      expect(ctx.fillRect).toHaveBeenCalled();
      expect(ctx.arc).toHaveBeenCalled();

      // Hit test anchor handle of first drawing
      const p0x = helpers.getXForTimestamp(drawings[0].points[0].timestamp, drawings[0].points[0].index);
      const p0y = helpers.getY(drawings[0].points[0].price);
      const hitAnchor = hitTestDrawing(drawings, p0x, p0y, helpers);
      expect(hitAnchor).not.toBeNull();
      expect(typeof hitAnchor!.pointIndex).toBe('number');

      // Hit test horizontal line body away from handle
      const hLine = drawings.find((d) => d.tool === 'HORIZONTAL_LINE')!;
      const hy = helpers.getY(hLine.points[0].price);
      expect(hitTestDrawing([hLine], 500, hy, helpers)).toEqual({ drawingId: hLine.id, pointIndex: 'body' });

      // Hit test vertical line body away from handle
      const vLine = drawings.find((d) => d.tool === 'VERTICAL_LINE')!;
      const vx = helpers.getXForTimestamp(vLine.points[0].timestamp, vLine.points[0].index);
      expect(hitTestDrawing([vLine], vx, 20, helpers)).toEqual({ drawingId: vLine.id, pointIndex: 'body' });

      // Hit test bounding box body & miss
      const trend = drawings.find((d) => d.tool === 'TRENDLINE')!;
      const txMid =
        (helpers.getXForTimestamp(trend.points[0].timestamp, 3) +
          helpers.getXForTimestamp(trend.points[1].timestamp, 8)) /
        2;
      const tyMid = (helpers.getY(trend.points[0].price) + helpers.getY(trend.points[1].price)) / 2;
      expect(hitTestDrawing([trend], txMid, tyMid, helpers)?.drawingId).toBe(trend.id);
      expect(hitTestDrawing([trend], -500, -500, helpers)).toBeNull();
    });
  });

  describe('2. ObjectTreePanel & DrawingToolbar Interactive Management', () => {
    it('renders folders, toggles visibility/lock, renames, recolors, alerts, and deletes', () => {
      const candles = makeSampleCandles(15);
      const drawings: DrawingObject[] = [
        createDrawingObject('TRENDLINE', [
          { timestamp: candles[1].timestamp, price: 100, index: 1 },
          { timestamp: candles[5].timestamp, price: 105, index: 5 },
        ]),
      ];
      const indicators: ActiveIndicator[] = [
        {
          id: 'ind-ema',
          type: 'EMA',
          name: 'EMA 20',
          category: 'Trend',
          color: '#f59e0b',
          visible: true,
          isSubPane: false,
          params: { period: 20 },
        },
      ];
      const groups: ObjectTreeGroup[] = [];

      const onUpdateDrawings = vi.fn();
      const onUpdateIndicators = vi.fn();
      const onUpdateGroups = vi.fn();
      const onSelectDrawing = vi.fn();
      const onCreateAlertFromDrawing = vi.fn();
      const onClose = vi.fn();

      // Closed state renders null
      const { rerender } = render(
        <ObjectTreePanel
          isOpen={false}
          onClose={onClose}
          drawings={drawings}
          indicators={indicators}
          groups={groups}
          onUpdateDrawings={onUpdateDrawings}
          onUpdateIndicators={onUpdateIndicators}
          onUpdateGroups={onUpdateGroups}
        />
      );
      expect(screen.queryByLabelText('Object Tree Panel')).toBeNull();

      // Open state with a group
      const grp: ObjectTreeGroup = { id: 'grp-1', name: 'HTF Zones', expanded: true, visible: true, locked: false };
      rerender(
        <ObjectTreePanel
          isOpen={true}
          onClose={onClose}
          drawings={drawings}
          indicators={indicators}
          groups={[grp]}
          selectedDrawingId={drawings[0].id}
          onSelectDrawing={onSelectDrawing}
          onUpdateDrawings={onUpdateDrawings}
          onUpdateIndicators={onUpdateIndicators}
          onUpdateGroups={onUpdateGroups}
          onCreateAlertFromDrawing={onCreateAlertFromDrawing}
        />
      );

      // Create new folder
      const folderInput = screen.getByPlaceholderText('New layer folder...');
      fireEvent.change(folderInput, { target: { value: 'London Levels' } });
      fireEvent.click(screen.getByLabelText('Create folder'));
      expect(onUpdateGroups).toHaveBeenCalled();

      // Bulk Hide All & Show All
      fireEvent.click(screen.getByText('Hide All'));
      fireEvent.click(screen.getByText('Show All'));
      expect(onUpdateDrawings).toHaveBeenCalled();
      expect(onUpdateIndicators).toHaveBeenCalled();

      // Color, rename, folder assign, alert, lock, visibility, delete
      fireEvent.change(screen.getByLabelText(`Color for ${drawings[0].name}`), { target: { value: '#10b981' } });
      fireEvent.change(screen.getByLabelText(`Assign ${drawings[0].name} to folder`), { target: { value: 'grp-1' } });
      fireEvent.click(screen.getByTitle('Create price/trendline alert'));
      expect(onCreateAlertFromDrawing).toHaveBeenCalled();

      fireEvent.click(screen.getByTitle('Rename'));
      const renameInput = screen.getByDisplayValue(drawings[0].name);
      fireEvent.change(renameInput, { target: { value: 'Updated Trend' } });
      fireEvent.keyDown(renameInput, { key: 'Enter' });

      fireEvent.click(screen.getByLabelText(`Lock ${drawings[0].name}`));
      fireEvent.click(screen.getByLabelText(`Hide ${drawings[0].name}`));
      fireEvent.click(screen.getByLabelText(`Delete ${drawings[0].name}`));

      // Indicator actions
      fireEvent.change(screen.getByLabelText(`Assign ${indicators[0].name} to folder`), { target: { value: 'grp-1' } });
      fireEvent.click(screen.getByLabelText(`Hide ${indicators[0].name}`));
      fireEvent.click(screen.getByLabelText(`Remove ${indicators[0].name}`));

      // Folder expand / lock / visibility toggles
      fireEvent.click(screen.getByText(/HTF Zones \(/));
      fireEvent.click(screen.getByLabelText('Close Object Tree'));
      expect(onClose).toHaveBeenCalled();
    });

    it('renders DrawingToolbar categories, flyout selection, visibility toggle, and clear', () => {
      const onSelectTool = vi.fn();
      const onToggleShowAll = vi.fn();
      const onClearDrawings = vi.fn();

      render(
        <DrawingToolbar
          activeTool="CURSOR"
          onSelectTool={onSelectTool}
          showAllDrawings={true}
          onToggleShowAll={onToggleShowAll}
          onClearDrawings={onClearDrawings}
          drawingCount={3}
        />
      );

      fireEvent.click(screen.getByLabelText('Cursor'));
      expect(onSelectTool).toHaveBeenCalledWith('CURSOR');

      fireEvent.click(screen.getByLabelText('Trend & Lines'));
      expect(screen.getByText('Trend Line')).toBeDefined();
      fireEvent.click(screen.getByText('Trend Line'));
      expect(onSelectTool).toHaveBeenCalledWith('TRENDLINE');

      fireEvent.click(screen.getByLabelText('Hide all drawings'));
      expect(onToggleShowAll).toHaveBeenCalled();

      fireEvent.click(screen.getByLabelText('Delete all drawings'));
      expect(onClearDrawings).toHaveBeenCalled();
    });
  });

  describe('3. Paper Trading Panel, DOM Ladder & Order Lifecycle', () => {
    it('places LIMIT/STOP/MARKET orders via ticket & DOM ladder, evaluates triggers, and closes positions', () => {
      expect(getPaperContractMultiplier('BTC/USD')).toBe(1);
      expect(getPaperContractMultiplier('USD/JPY')).toBe(1000);
      expect(getPaperContractMultiplier('XAU/USD')).toBe(100);
      expect(getPaperContractMultiplier('XAG/USD')).toBe(5000);
      expect(getPaperContractMultiplier('SPX500')).toBe(100);

      let acct = createInitialPaperAccount(50_000);
      acct = placePaperOrder(acct, {
        symbol: 'USD/JPY',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 1,
        currentPrice: 150,
        limitPrice: 149,
        stopLoss: 148,
        takeProfit: 152,
      });
      expect(acct.orders[0].status).toBe('WORKING');

      // Trigger limit fill
      acct = evaluatePaperTriggers(acct, 'USD/JPY', { price: 149, high: 150, low: 148.8 });
      expect(acct.positions.filter((p) => p.status === 'OPEN')).toHaveLength(1);
      expect(computeUnrealizedPnlUSD(acct.positions[0], 150)).toBeGreaterThan(0);

      // Cancel working order
      acct = placePaperOrder(acct, {
        symbol: 'USD/JPY',
        side: 'SELL',
        type: 'STOP',
        quantity: 1,
        currentPrice: 150,
        stopPrice: 148,
      });
      const workingId = acct.orders.find((o) => o.status === 'WORKING')!.id;
      acct = cancelPaperOrder(acct, workingId);
      expect(acct.orders.find((o) => o.id === workingId)?.status).toBe('CANCELLED');

      savePaperAccount(acct);
      expect(loadPaperAccount().balanceUSD).toBe(50_000);

      const onClose = vi.fn();
      render(
        <PaperTradingPanel
          isOpen={true}
          onClose={onClose}
          symbol="EUR/USD"
          currentPrice={1.1}
          candleHigh={1.102}
          candleLow={1.098}
          isReplayActive={true}
        />
      );

      // Place Market Buy via Order Ticket
      fireEvent.click(screen.getByText(/Buy MARKET/i));

      // Place Limit Sell via DOM Ladder
      fireEvent.click(screen.getByText('DOM Ladder'));
      const sellDomBtns = screen.getAllByText(/SELL \d+/);
      fireEvent.click(sellDomBtns[0]);

      // Inspect Positions & Working Orders tab, close open position & cancel working order
      fireEvent.click(screen.getByText(/Pos \(/));
      fireEvent.click(screen.getAllByText('Close')[0]);
      fireEvent.click(screen.getAllByText('Cancel')[0]);

      // Reset account & close panel
      fireEvent.click(screen.getByTitle('Reset Paper Account ($100k)'));
      fireEvent.click(screen.getByLabelText('Close Paper Trading'));
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('4. UltimateChartCanvas Modes & MarketScreenerView Filters', () => {
    it('switches advanced chart modes, indicators, drawings, replay, formula, compare, and mouse/wheel events on UltimateChartCanvas', () => {
      const candles = makeSampleCandles(70);
      const richIndicators: ActiveIndicator[] = [
        { id: 'ema1', type: 'EMA', name: 'EMA 20', category: 'Trend', color: '#f59e0b', visible: true, isSubPane: false, params: { period: 20 } },
        { id: 'bb1', type: 'BB', name: 'BB 20', category: 'Volatility', color: '#38bdf8', visible: true, isSubPane: false, params: { period: 20, stdDev: 2 } },
        { id: 'vwap1', type: 'VWAP', name: 'VWAP', category: 'Volume', color: '#a855f7', visible: true, isSubPane: false, params: {} },
        { id: 'vp1', type: 'VOLUME_PROFILE', name: 'VPVR', category: 'Volume', color: '#f59e0b', visible: true, isSubPane: false, params: {} },
        { id: 'ichi1', type: 'ICHIMOKU', name: 'Ichimoku', category: 'Trend', color: '#22d3ee', visible: true, isSubPane: false, params: {} },
        { id: 'psar1', type: 'PSAR', name: 'PSAR', category: 'Trend', color: '#eab308', visible: true, isSubPane: false, params: {} },
        { id: 'piv1', type: 'PIVOTS', name: 'Pivots', category: 'Trend', color: '#94a3b8', visible: true, isSubPane: false, params: {} },
        { id: 'kc1', type: 'KELTNER', name: 'Keltner', category: 'Volatility', color: '#14b8a6', visible: true, isSubPane: false, params: { period: 20, multiplier: 1.5 } },
        { id: 'avwap1', type: 'ANCHORED_VWAP', name: 'AVWAP', category: 'Volume', color: '#22d3ee', visible: true, isSubPane: false, params: {} },
        { id: 'rsi1', type: 'RSI', name: 'RSI 14', category: 'Momentum', color: '#ec4899', visible: true, isSubPane: true, params: { period: 14 } },
        { id: 'macd1', type: 'MACD', name: 'MACD', category: 'Momentum', color: '#38bdf8', visible: true, isSubPane: true, params: { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 } },
        { id: 'atr1', type: 'ATR', name: 'ATR 14', category: 'Volatility', color: '#fb7185', visible: true, isSubPane: true, params: { period: 14 } },
        { id: 'adx1', type: 'ADX', name: 'ADX 14', category: 'Trend', color: '#a3e635', visible: true, isSubPane: true, params: { period: 14 } },
        { id: 'cci1', type: 'CCI', name: 'CCI 20', category: 'Momentum', color: '#c084fc', visible: true, isSubPane: true, params: { period: 20 } },
        { id: 'obv1', type: 'OBV', name: 'OBV', category: 'Volume', color: '#34d399', visible: true, isSubPane: true, params: {} },
        { id: 'mfi1', type: 'MFI', name: 'MFI 14', category: 'Volume', color: '#60a5fa', visible: true, isSubPane: true, params: { period: 14 } },
      ];

      // Spy on canvas getContext so every drawing operation runs with our mock 2D context
      const mockCtx = makeMockCanvasCtx();
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: any) {
        if (kind === '2d') return mockCtx;
        return origGetContext ? origGetContext.call(this, kind) : null;
      });

      const onOpenStrategyTester = vi.fn();
      const onOpenAlerts = vi.fn();
      const onOpenCatalog = vi.fn();
      const onToggleMaximize = vi.fn();

      const { container } = render(
        <UltimateChartCanvas
          id="pane-coverage"
          pair="XAU/USD"
          timeframe="15m"
          candles={candles}
          indicators={richIndicators}
          showVolumeProfile={true}
          onOpenStrategyTester={onOpenStrategyTester}
          onOpenAlerts={onOpenAlerts}
          onOpenCatalog={onOpenCatalog}
          onToggleMaximize={onToggleMaximize}
        />
      );

      const ctSelect = screen.getByLabelText(/Chart Type/i) as HTMLSelectElement;
      const allChartTypes = [
        'Hollow Candles',
        'Bars',
        'Line',
        'Line with Markers',
        'Step Line',
        'Area',
        'HLC Area',
        'Baseline',
        'Columns',
        'High-Low',
        'Volume Candles',
        'Heikin Ashi',
        'Renko',
        'Line Break',
        'Kagi',
        'Point & Figure',
        'Range',
        'Session Volume Profile',
        'Volume Footprint',
        'TPO',
        'Candles',
      ];
      for (const ct of allChartTypes) {
        fireEvent.change(ctSelect, { target: { value: ct } });
        expect(ctSelect.value).toBe(ct);
      }

      // Toggle Extended Hours, Smart Drawing Toolbar, Object Tree
      fireEvent.click(screen.getByTitle(/Toggle Extended \/ Off-Session Hours/i));
      fireEvent.click(screen.getByTitle(/Smart Drawing Tools/i));
      fireEvent.click(screen.getByTitle(/Object Tree & Layer Manager/i));
      expect(screen.getByLabelText('Object Tree Panel')).toBeDefined();

      // Open Custom Spread Formula bar and type formula
      fireEvent.click(screen.getByTitle(/Custom Spread \/ Formula Parser/i));
      const formulaInput = screen.getByPlaceholderText(/EURUSD\*GBPUSD/i);
      fireEvent.change(formulaInput, { target: { value: 'XAU/USD * 2' } });

      // Open Compare Symbol bar
      fireEvent.click(screen.getByTitle(/Compare Symbol Overlays/i));
      expect(screen.getByPlaceholderText(/Overlay symbol/i)).toBeDefined();

      // Open Bar Replay & step back / forward / session / speed / range
      fireEvent.click(screen.getByTitle(/Bar Replay/i));
      const stepBack = screen.queryByTitle(/Step Back 1 Bar/i);
      if (stepBack) fireEvent.click(stepBack);
      const stepFwd = screen.queryByTitle(/Step Forward 1 Bar/i);
      if (stepFwd) fireEvent.click(stepFwd);
      const nextSess = screen.queryByTitle(/Jump to Next Session/i);
      if (nextSess) fireEvent.click(nextSess);
      const resetReplay = screen.queryByTitle(/Reset Replay Start/i);
      if (resetReplay) fireEvent.click(resetReplay);

      // Action buttons: Add Indicators, Strategy Tester, Alert, Maximize
      fireEvent.click(screen.getByTitle(/Add Indicators/i));
      expect(onOpenCatalog).toHaveBeenCalled();
      fireEvent.click(screen.getByTitle(/Open Strategy Tester \/ Backtesting/i));
      expect(onOpenStrategyTester).toHaveBeenCalled();
      fireEvent.click(screen.getByTitle(/Create Alert \/ Webhook/i));
      expect(onOpenAlerts).toHaveBeenCalled();
      fireEvent.click(screen.getByTitle(/Maximize Pane/i));
      expect(onToggleMaximize).toHaveBeenCalled();

      // Canvas mouse & wheel interactions
      const canvas = container.querySelector('canvas');
      if (canvas) {
        fireEvent.mouseDown(canvas, { clientX: 120, clientY: 120 });
        fireEvent.mouseMove(canvas, { clientX: 160, clientY: 140 });
        fireEvent.mouseUp(canvas, { clientX: 160, clientY: 140 });
        fireEvent.wheel(canvas, { deltaY: -100 });
        fireEvent.mouseLeave(canvas);
      }
    });

    it('filters MarketScreenerView rows, switches to Heatmap, and handles live quotes response', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(
            JSON.stringify({
              quotes: [{ symbol: 'EUR/USD', price: 1.095, prevPrice: 1.09, timestamp: Date.now() }],
            }),
            { status: 200 }
          )
        )
      );

      render(
        <TradingProvider>
          <MarketScreenerView />
        </TradingProvider>
      );

      fireEvent.click(screen.getByText('Refresh'));
      fireEvent.change(screen.getByPlaceholderText(/Filter ticker/i), { target: { value: 'EUR' } });
      fireEvent.change(screen.getByLabelText('Trend filter'), { target: { value: 'BULLISH' } });
      fireEvent.change(screen.getByLabelText('RSI filter'), { target: { value: 'OVERSOLD' } });
      fireEvent.change(screen.getByLabelText('Trend filter'), { target: { value: 'ALL' } });
      fireEvent.change(screen.getByLabelText('RSI filter'), { target: { value: 'ALL' } });
      fireEvent.change(screen.getByPlaceholderText(/Filter ticker/i), { target: { value: '' } });

      fireEvent.click(screen.getByRole('button', { name: /Heatmap/i }));
      fireEvent.click(screen.getByRole('button', { name: /Screener/i }));
    });
  });
});
