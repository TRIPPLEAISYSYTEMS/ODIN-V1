import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ScoutChartCandle, ScoutChartFocus, ScoutFibLevel } from '../../types/scout';

interface ScoutMarkupCanvasProps {
  focus: ScoutChartFocus;
  fibLevelsOverride?: ScoutFibLevel[];
  fibHighOverride?: number;
  fibLowOverride?: number;
  decimals: number;
  className?: string;
}

interface BoxStyle {
  fill: string;
  stroke: string;
  badgeBg: string;
  text: string;
  dashed?: boolean;
}

function getZoneBoxStyle(category: string | undefined, label: string): BoxStyle {
  const lower = label.toLowerCase();
  const isBull = lower.includes('bullish') || lower.includes('demand') || lower.includes('discount');

  if (category === 'HTF_ZONE') {
    if (lower.includes('premium')) {
      return {
        fill: 'rgba(244, 63, 94, 0.10)',
        stroke: 'rgba(251, 113, 133, 0.45)',
        badgeBg: 'rgba(136, 19, 55, 0.88)',
        text: '#fecdd3',
        dashed: true,
      };
    }
    return {
      fill: 'rgba(16, 185, 129, 0.10)',
      stroke: 'rgba(52, 211, 153, 0.45)',
      badgeBg: 'rgba(6, 78, 59, 0.88)',
      text: '#a7f3d0',
      dashed: true,
    };
  }

  if (category === 'OB' || lower.includes('order block') || lower.includes(' ob')) {
    return isBull
      ? {
          fill: 'rgba(56, 189, 248, 0.24)',
          stroke: '#38bdf8',
          badgeBg: 'rgba(12, 74, 110, 0.92)',
          text: '#e0f2fe',
        }
      : {
          fill: 'rgba(249, 115, 22, 0.24)',
          stroke: '#fb923c',
          badgeBg: 'rgba(124, 45, 18, 0.92)',
          text: '#ffedd5',
        };
  }

  if (category === 'FVG' || (lower.includes('fvg') && !lower.includes('ifvg'))) {
    return isBull
      ? {
          fill: 'rgba(16, 185, 129, 0.22)',
          stroke: '#34d399',
          badgeBg: 'rgba(6, 95, 70, 0.92)',
          text: '#d1fae5',
          dashed: true,
        }
      : {
          fill: 'rgba(244, 63, 94, 0.22)',
          stroke: '#fb7185',
          badgeBg: 'rgba(136, 19, 55, 0.92)',
          text: '#ffe4e6',
          dashed: true,
        };
  }

  if (category === 'IFVG' || lower.includes('ifvg')) {
    return isBull
      ? {
          fill: 'rgba(45, 212, 191, 0.20)',
          stroke: '#2dd4bf',
          badgeBg: 'rgba(19, 78, 74, 0.92)',
          text: '#ccfbf1',
          dashed: true,
        }
      : {
          fill: 'rgba(192, 132, 252, 0.22)',
          stroke: '#c084fc',
          badgeBg: 'rgba(88, 28, 135, 0.92)',
          text: '#f3e8ff',
          dashed: true,
        };
  }

  // Supply & Demand
  return isBull
    ? {
        fill: 'rgba(52, 211, 153, 0.14)',
        stroke: '#34d399',
        badgeBg: 'rgba(6, 78, 59, 0.85)',
        text: '#a7f3d0',
      }
    : {
        fill: 'rgba(239, 68, 68, 0.14)',
        stroke: '#ef4444',
        badgeBg: 'rgba(127, 29, 29, 0.85)',
        text: '#fecaca',
      };
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  textColor: string,
  borderColor?: string
) {
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  const metrics = ctx.measureText(text);
  const padX = 5;
  const h = 15;
  const w = Math.ceil(metrics.width) + padX * 2;
  const boxY = Math.round(y - h / 2);

  ctx.fillStyle = bgColor;
  ctx.fillRect(x, boxY, w, h);
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, boxY + 0.5, w - 1, h - 1);
  }
  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, boxY + h / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
}

export const ScoutMarkupCanvas: React.FC<ScoutMarkupCanvasProps> = ({
  focus,
  fibLevelsOverride,
  fibHighOverride,
  fibLowOverride,
  decimals,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [showHtfZones, setShowHtfZones] = useState(true);
  const [showOrderBlocks, setShowOrderBlocks] = useState(true);
  const [showFvgs, setShowFvgs] = useState(true);
  const [showSwings, setShowSwings] = useState(true);
  const [showLiquidity, setShowLiquidity] = useState(true);
  const [showFib, setShowFib] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; bar?: ScoutChartCandle; price: number } | null>(
    null
  );

  const activeFibLevels = useMemo(
    () => (fibLevelsOverride && fibLevelsOverride.length > 0 ? fibLevelsOverride : focus.fibLevels ?? []),
    [fibLevelsOverride, focus.fibLevels]
  );

  const candles = useMemo(() => focus.candles ?? [], [focus.candles]);

  const drawCanvas = useMemo(() => {
    return (width: number, height: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext?.('2d');
      if (!ctx) return;

      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      canvas.width = Math.max(300, Math.floor(width * dpr));
      canvas.height = Math.max(260, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Background
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, width, height);

      const priceAxisW = 76;
      const topPad = 18;
      const bottomPad = 24;
      const plotW = Math.max(120, width - priceAxisW);
      const plotH = Math.max(120, height - topPad - bottomPad);

      // Compute complete visible price bounds across candles + overlays + Fib
      let minP = Infinity;
      let maxP = -Infinity;
      for (const c of candles) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
      if (Number.isFinite(fibHighOverride) && Number.isFinite(fibLowOverride)) {
        minP = Math.min(minP, fibLowOverride as number, fibHighOverride as number);
        maxP = Math.max(maxP, fibLowOverride as number, fibHighOverride as number);
      }
      if (focus.swingHigh) {
        minP = Math.min(minP, focus.swingHigh.price);
        maxP = Math.max(maxP, focus.swingHigh.price);
      }
      if (focus.swingLow) {
        minP = Math.min(minP, focus.swingLow.price);
        maxP = Math.max(maxP, focus.swingLow.price);
      }
      for (const ov of focus.overlays) {
        if (ov.kind === 'zone') {
          if (ov.category === 'HTF_ZONE' && !showHtfZones) continue;
          minP = Math.min(minP, ov.bottom);
          maxP = Math.max(maxP, ov.top);
        } else if (ov.kind === 'line') {
          minP = Math.min(minP, ov.price);
          maxP = Math.max(maxP, ov.price);
        }
      }
      if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
        minP = 1;
        maxP = 2;
      }

      const rawRange = maxP - minP;
      const pad = rawRange * 0.08;
      const viewMin = minP - pad;
      const viewMax = maxP + pad;
      const viewRange = Math.max(1e-9, viewMax - viewMin);

      const getY = (price: number) =>
        topPad + plotH - ((price - viewMin) / viewRange) * plotH;

      const candleCount = candles.length;
      const rightFutureGap = candleCount > 0 ? Math.min(90, plotW * 0.14) : 0;
      const activeBarsW = Math.max(60, plotW - rightFutureGap);
      const barStepW = candleCount > 0 ? activeBarsW / candleCount : activeBarsW / 40;

      const getXForTs = (ts: number, fallbackRatio: number = 0.1): number => {
        if (candleCount === 0) return Math.max(8, plotW * fallbackRatio);
        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < candleCount; i++) {
          const d = Math.abs(candles[i].timestamp - ts);
          if (d < bestDiff) {
            bestDiff = d;
            bestIdx = i;
          }
        }
        return bestIdx * barStepW + barStepW / 2;
      };

      // Subtle grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 5; g++) {
        const y = Math.round(topPad + (plotH * g) / 5) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();

        const pVal = viewMax - (viewRange * g) / 5;
        ctx.fillStyle = '#64748b';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(pVal.toFixed(decimals), plotW + 6, y + 3);
      }

      // 1. HTF Premium & Discount Shaded Zones (Background layer)
      if (showHtfZones) {
        const htfZones = focus.overlays.filter((o) => o.kind === 'zone' && o.category === 'HTF_ZONE');
        for (const z of htfZones) {
          if (z.kind !== 'zone') continue;
          const style = getZoneBoxStyle(z.category, z.label);
          const yTop = getY(z.top);
          const yBot = getY(z.bottom);
          const rectY = Math.min(yTop, yBot);
          const rectH = Math.max(4, Math.abs(yBot - yTop));

          ctx.fillStyle = style.fill;
          ctx.fillRect(0, rectY, plotW, rectH);
          ctx.strokeStyle = style.stroke;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(0.5, rectY + 0.5, plotW - 1, rectH - 1);
          ctx.setLineDash([]);

          drawBadge(
            ctx,
            z.label,
            8,
            z.label.toLowerCase().includes('premium') ? rectY + 11 : rectY + rectH - 11,
            style.badgeBg,
            style.text,
            style.stroke
          );
        }
      }

      // 2. Fib Retracement Tool Levels + Golden OTE Pocket Band
      if (showFib && activeFibLevels.length > 0) {
        const fib618 = activeFibLevels.find((l) => Math.abs(l.ratio - 0.618) < 0.01);
        const fib786 = activeFibLevels.find((l) => Math.abs(l.ratio - 0.786) < 0.01);
        if (fib618 && fib786) {
          const y1 = getY(fib618.price);
          const y2 = getY(fib786.price);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.11)';
          ctx.fillRect(0, Math.min(y1, y2), plotW, Math.max(2, Math.abs(y2 - y1)));
        }

        for (const lvl of activeFibLevels) {
          const y = Math.round(getY(lvl.price)) + 0.5;
          if (y < topPad - 8 || y > topPad + plotH + 8) continue;
          const isEq = Math.abs(lvl.ratio - 0.5) < 0.01;
          const isBoundary = Math.abs(lvl.ratio) < 0.001 || Math.abs(lvl.ratio - 1) < 0.001;

          ctx.strokeStyle = lvl.isGoldenZone
            ? 'rgba(251, 191, 36, 0.75)'
            : isEq
              ? 'rgba(56, 189, 248, 0.75)'
              : isBoundary
                ? 'rgba(248, 250, 252, 0.45)'
                : 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = lvl.isGoldenZone || isEq ? 1.4 : 1;
          ctx.setLineDash(isBoundary ? [] : [4, 4]);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(plotW, y);
          ctx.stroke();
          ctx.setLineDash([]);

          const zoneShort = lvl.zone === 'PREMIUM' ? 'PREM' : lvl.zone === 'DISCOUNT' ? 'DISC' : 'EQ';
          const tag = `${lvl.label} (${zoneShort}) ${lvl.price.toFixed(decimals)}`;
          ctx.fillStyle = lvl.isGoldenZone ? '#fcd34d' : isEq ? '#7dd3fc' : '#94a3b8';
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(tag, Math.max(8, plotW - ctx.measureText(tag).width - 8), y - 3);
        }
      }

      // 3. Order Blocks (Pivot OB), Fair Value Gaps (FVG/IFVG), Supply & Demand Shaded Boxes
      const zoneOverlays = focus.overlays.filter((o) => {
        if (o.kind !== 'zone' || o.category === 'HTF_ZONE') return false;
        const lower = o.label.toLowerCase();
        if (o.category === 'OB' || lower.includes('order block') || lower.includes(' ob')) {
          return showOrderBlocks;
        }
        if (o.category === 'FVG' || o.category === 'IFVG' || lower.includes('fvg')) {
          return showFvgs;
        }
        return showOrderBlocks || showFvgs;
      });

      zoneOverlays.forEach((z, idx) => {
        if (z.kind !== 'zone') return;
        const style = getZoneBoxStyle(z.category, z.label);
        const x1 = Math.max(4, Math.min(plotW - 90, getXForTs(z.startTs, 0.12 + idx * 0.06)));
        const x2 = plotW - 4;
        const yTop = getY(z.top);
        const yBot = getY(z.bottom);
        const rectY = Math.min(yTop, yBot);
        const rectH = Math.max(14, Math.abs(yBot - yTop));
        const rectW = Math.max(60, x2 - x1);

        ctx.fillStyle = style.fill;
        ctx.fillRect(x1, rectY, rectW, rectH);

        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = 1.4;
        if (style.dashed) ctx.setLineDash([5, 3]);
        else ctx.setLineDash([]);
        ctx.strokeRect(x1 + 0.5, rectY + 0.5, rectW - 1, rectH - 1);
        ctx.setLineDash([]);

        const rangeText = `${z.bottom.toFixed(decimals)}–${z.top.toFixed(decimals)}`;
        const badgeLabel = `${z.label} · ${rangeText}`;
        drawBadge(
          ctx,
          badgeLabel,
          x1 + 5,
          rectY + 9,
          style.badgeBg,
          style.text,
          style.stroke
        );
      });

      // 4. Candlesticks (when candle bars are loaded)
      if (candleCount > 0) {
        const bodyW = Math.max(2, Math.min(11, barStepW * 0.66));
        for (let i = 0; i < candleCount; i++) {
          const c = candles[i];
          const cx = i * barStepW + barStepW / 2;
          const isUp = c.close >= c.open;
          const col = isUp ? '#10b981' : '#f43f5e';
          const yHigh = getY(c.high);
          const yLow = getY(c.low);
          const yOpen = getY(c.open);
          const yClose = getY(c.close);

          ctx.strokeStyle = col;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(cx, yHigh);
          ctx.lineTo(cx, yLow);
          ctx.stroke();

          ctx.fillStyle = col;
          const topY = Math.min(yOpen, yClose);
          const h = Math.max(1.5, Math.abs(yClose - yOpen));
          ctx.fillRect(cx - bodyW / 2, topY, bodyW, h);
        }
      }

      // 5. BOS / MSS / Nearby Liquidity / Swing High & Low / Plan Lines
      for (const ov of focus.overlays) {
        if (ov.kind !== 'line') continue;
        const isLiq = ov.category === 'LIQUIDITY';
        const isSwingLine = ov.category === 'SWING';
        const isPlan = ov.category === 'PLAN';

        if (isLiq && !showLiquidity) continue;
        if (isSwingLine && !showSwings) continue;

        const y = Math.round(getY(ov.price)) + 0.5;
        if (y < topPad - 6 || y > topPad + plotH + 6) continue;
        const x1 = ov.startTs ? Math.max(4, Math.min(plotW - 80, getXForTs(ov.startTs, 0.15))) : 4;

        ctx.strokeStyle = ov.color;
        ctx.lineWidth = isPlan ? 1.8 : isLiq ? 1.35 : 1.2;
        if (ov.dashed) ctx.setLineDash([5, 4]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        if (isLiq || isSwingLine || isPlan || ov.category === 'BOS' || ov.category === 'MSS') {
          const text = `${ov.label} (${ov.price.toFixed(decimals)})`;
          const bg = isLiq
            ? 'rgba(15, 23, 42, 0.92)'
            : isPlan
              ? 'rgba(12, 18, 30, 0.94)'
              : 'rgba(15, 23, 42, 0.88)';
          const approxW = text.length * 6.2 + 12;
          const labelX = isPlan ? 8 : Math.max(8, Math.min(plotW - approxW - 4, x1 + 6));
          drawBadge(ctx, text, labelX, y - 9, bg, ov.color, ov.color);
        }

        // Price axis pill for Plan / Key Swing High-Low
        if (isPlan || isSwingLine) {
          ctx.fillStyle = ov.color;
          ctx.fillRect(plotW + 2, y - 8, priceAxisW - 4, 16);
          ctx.fillStyle = '#020617';
          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(ov.price.toFixed(decimals), plotW + 6, y + 3);
        }
      }

      // 6. Swing Structure Markers (HH, HL, LH, LL, SH, SL)
      if (showSwings) {
        const markers = focus.overlays.filter((o) => o.kind === 'marker');
        for (const mk of markers) {
          if (mk.kind !== 'marker') continue;
          const x = Math.max(14, Math.min(plotW - 56, getXForTs(mk.timestamp, 0.35)));
          const anchorY = getY(mk.price);
          const tagY = mk.position === 'above' ? Math.max(topPad + 10, anchorY - 14) : Math.min(topPad + plotH - 10, anchorY + 14);
          const shortTag = mk.label.split(' ')[0]; // e.g., HH, HL, LH, LL, HTF
          const badgeText =
            shortTag === 'HH' || shortTag === 'HL' || shortTag === 'LH' || shortTag === 'LL'
              ? mk.label
              : mk.label;

          ctx.fillStyle = mk.color;
          ctx.beginPath();
          ctx.arc(x, anchorY, 3, 0, Math.PI * 2);
          ctx.fill();

          drawBadge(
            ctx,
            badgeText,
            Math.max(4, Math.min(plotW - 95, x - 22)),
            tagY,
            'rgba(9, 13, 24, 0.94)',
            mk.color,
            mk.color
          );
        }
      }

      // Right price axis divider
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotW + 0.5, 0);
      ctx.lineTo(plotW + 0.5, height);
      ctx.stroke();

      // Hover crosshair
      if (hoverInfo && hoverInfo.x <= plotW) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hoverInfo.x, topPad);
        ctx.lineTo(hoverInfo.x, topPad + plotH);
        ctx.moveTo(0, hoverInfo.y);
        ctx.lineTo(plotW, hoverInfo.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(plotW + 2, hoverInfo.y - 8, priceAxisW - 4, 16);
        ctx.fillStyle = '#020617';
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(hoverInfo.price.toFixed(decimals), plotW + 6, hoverInfo.y + 3);
      }

      // Empty candle notice pill (overlays still render accurately along price axis!)
      if (candleCount === 0) {
        drawBadge(
          ctx,
          'Structural Map (Connect live feed or CSV for candle wicks)',
          10,
          height - 12,
          'rgba(15, 23, 42, 0.9)',
          '#94a3b8'
        );
      }
    };
  }, [
    candles,
    focus,
    activeFibLevels,
    fibHighOverride,
    fibLowOverride,
    decimals,
    showHtfZones,
    showOrderBlocks,
    showFvgs,
    showSwings,
    showLiquidity,
    showFib,
    hoverInfo,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const render = () => {
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 420;
      drawCanvas(w, h);
    };
    render();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => render());
    obs.observe(container);
    return () => obs.disconnect();
  }, [drawCanvas]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const w = rect.width || 720;
    const h = rect.height || 420;
    const priceAxisW = 76;
    const topPad = 18;
    const bottomPad = 24;
    const plotW = Math.max(120, w - priceAxisW);
    const plotH = Math.max(120, h - topPad - bottomPad);

    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of candles) {
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
    }
    if (focus.swingHigh) maxP = Math.max(maxP, focus.swingHigh.price);
    if (focus.swingLow) minP = Math.min(minP, focus.swingLow.price);
    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      minP = 1;
      maxP = 2;
    }
    const pad = (maxP - minP) * 0.08;
    const viewMin = minP - pad;
    const viewMax = maxP + pad;
    const price = viewMax - ((y - topPad) / Math.max(1, plotH)) * (viewMax - viewMin);

    let bar: ScoutChartCandle | undefined;
    if (candles.length > 0 && x <= plotW) {
      const rightFutureGap = Math.min(90, plotW * 0.14);
      const activeBarsW = Math.max(60, plotW - rightFutureGap);
      const idx = Math.min(candles.length - 1, Math.max(0, Math.floor((x / activeBarsW) * candles.length)));
      bar = candles[idx];
    }

    setHoverInfo({ x, y, bar, price });
  };

  return (
    <div
      data-testid="scout-annotated-markup-canvas"
      className={`flex flex-col bg-[#070b14] border-b lg:border-b-0 border-white/10 ${className}`}
    >
      {/* Layer Toggle & Shade Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-black/55 border-b border-white/10 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowHtfZones((v) => !v)}
            aria-pressed={showHtfZones}
            className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
              showHtfZones
                ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            HTF Prem/Disc
          </button>
          <button
            type="button"
            onClick={() => setShowFib((v) => !v)}
            aria-pressed={showFib}
            className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
              showFib
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            HTF Fib
          </button>
          <button
            type="button"
            onClick={() => setShowOrderBlocks((v) => !v)}
            aria-pressed={showOrderBlocks}
            className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
              showOrderBlocks
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Pivot OB Boxes
          </button>
          <button
            type="button"
            onClick={() => setShowFvgs((v) => !v)}
            aria-pressed={showFvgs}
            className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
              showFvgs
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            FVG Boxes
          </button>
          <button
            type="button"
            onClick={() => setShowSwings((v) => !v)}
            aria-pressed={showSwings}
            className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
              showSwings
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            HH/HL/LH/LL
          </button>
          <button
            type="button"
            onClick={() => setShowLiquidity((v) => !v)}
            aria-pressed={showLiquidity}
            className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
              showLiquidity
                ? 'bg-pink-500/20 border-pink-400/50 text-pink-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            Liquidity
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-300 tabular-nums">
          {hoverInfo?.bar ? (
            <span>
              O {hoverInfo.bar.open.toFixed(decimals)} · H {hoverInfo.bar.high.toFixed(decimals)} · L{' '}
              {hoverInfo.bar.low.toFixed(decimals)} · C {hoverInfo.bar.close.toFixed(decimals)}
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-400/60 border border-sky-400 inline-block" />
                Bull OB
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-orange-500/60 border border-orange-400 inline-block" />
                Bear OB
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/60 border border-emerald-400 inline-block" />
                Bull FVG
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500/60 border border-rose-400 inline-block" />
                Bear FVG
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Interactive Shaded Box + Fib + Swing Canvas */}
      <div ref={containerRef} className="relative flex-1 min-h-[290px] w-full">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          className="block w-full h-full cursor-crosshair"
        />
      </div>
    </div>
  );
};
