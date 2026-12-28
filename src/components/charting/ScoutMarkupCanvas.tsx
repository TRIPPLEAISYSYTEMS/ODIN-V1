import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScoutChartCandle, ScoutChartFocus, ScoutChartOverlay, ScoutFibLevel } from '../../types/scout';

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

interface PlacedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: PlacedRect, b: PlacedRect, pad: number = 3): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

function findNonOverlappingRect(
  placed: PlacedRect[],
  baseX: number,
  baseY: number,
  w: number,
  h: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  dyOffsets: number[] = [0, -17, 17, -34, 34]
): PlacedRect | null {
  const clampedX = Math.max(minX, Math.min(maxX - w, baseX));
  for (const dy of dyOffsets) {
    const candidateY = Math.round(baseY + dy);
    if (candidateY < minY || candidateY + h > maxY) continue;
    const candidate: PlacedRect = { x: clampedX, y: candidateY, w, h };
    if (!placed.some((p) => rectsOverlap(p, candidate))) {
      placed.push(candidate);
      return candidate;
    }
  }
  return null;
}

function formatUniquePriceLabel(label: string, price: number, decimals: number): string {
  const priceStr = price.toFixed(decimals);
  if (label.includes(priceStr)) {
    return label;
  }
  // Avoid redundant trailing price if e.g. 162.89 vs 162.890
  const trimmedNum = Number(priceStr).toString();
  if (label.includes(trimmedNum)) {
    return label;
  }
  return `${label} ${priceStr}`;
}

function formatCompactZoneLabel(label: string): string {
  return label
    .replace(/\s*\((?:FRESH|TAPPED|MITIGATED|INVERTED)\)/gi, '')
    .replace(/\bOrder Block\b/gi, 'OB')
    .trim();
}

function getZoneBoxStyle(category: string | undefined, label: string): BoxStyle {
  const lower = label.toLowerCase();
  const isBull = lower.includes('bullish') || lower.includes('demand') || lower.includes('discount');

  if (category === 'HTF_ZONE') {
    if (lower.includes('premium')) {
      return {
        fill: 'rgba(244, 63, 94, 0.08)',
        stroke: 'rgba(251, 113, 133, 0.40)',
        badgeBg: 'rgba(136, 19, 55, 0.90)',
        text: '#fecdd3',
        dashed: true,
      };
    }
    return {
      fill: 'rgba(16, 185, 129, 0.08)',
      stroke: 'rgba(52, 211, 153, 0.40)',
      badgeBg: 'rgba(6, 78, 59, 0.90)',
      text: '#a7f3d0',
      dashed: true,
    };
  }

  if (category === 'OB' || lower.includes('order block') || lower.includes(' ob')) {
    return isBull
      ? {
          fill: 'rgba(56, 189, 248, 0.17)',
          stroke: '#38bdf8',
          badgeBg: 'rgba(12, 74, 110, 0.92)',
          text: '#e0f2fe',
        }
      : {
          fill: 'rgba(249, 115, 22, 0.17)',
          stroke: '#fb923c',
          badgeBg: 'rgba(124, 45, 18, 0.92)',
          text: '#ffedd5',
        };
  }

  if (category === 'FVG' || (lower.includes('fvg') && !lower.includes('ifvg'))) {
    return isBull
      ? {
          fill: 'rgba(16, 185, 129, 0.16)',
          stroke: '#34d399',
          badgeBg: 'rgba(6, 95, 70, 0.92)',
          text: '#d1fae5',
          dashed: true,
        }
      : {
          fill: 'rgba(244, 63, 94, 0.16)',
          stroke: '#fb7185',
          badgeBg: 'rgba(136, 19, 55, 0.92)',
          text: '#ffe4e6',
          dashed: true,
        };
  }

  if (category === 'IFVG' || lower.includes('ifvg')) {
    return isBull
      ? {
          fill: 'rgba(45, 212, 191, 0.15)',
          stroke: '#2dd4bf',
          badgeBg: 'rgba(19, 78, 74, 0.92)',
          text: '#ccfbf1',
          dashed: true,
        }
      : {
          fill: 'rgba(192, 132, 252, 0.16)',
          stroke: '#c084fc',
          badgeBg: 'rgba(88, 28, 135, 0.92)',
          text: '#f3e8ff',
          dashed: true,
        };
  }

  return isBull
    ? {
        fill: 'rgba(52, 211, 153, 0.12)',
        stroke: '#34d399',
        badgeBg: 'rgba(6, 78, 59, 0.88)',
        text: '#a7f3d0',
      }
    : {
        fill: 'rgba(239, 68, 68, 0.12)',
        stroke: '#ef4444',
        badgeBg: 'rgba(127, 29, 29, 0.88)',
        text: '#fecaca',
      };
}

function drawBadgeAtRect(
  ctx: CanvasRenderingContext2D,
  text: string,
  rect: PlacedRect,
  bgColor: string,
  textColor: string,
  borderColor?: string
) {
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = bgColor;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);
  }
  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rect.x + 5, rect.y + rect.h / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
}

function measureBadgeWidth(ctx: CanvasRenderingContext2D, text: string): number {
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  return Math.ceil(ctx.measureText(text).width) + 10;
}

type ZoneOverlayItem = Extract<ScoutChartOverlay, { kind: 'zone' }>;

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

  const [zoomBars, setZoomBars] = useState<number>(80);
  const [panOffset, setPanOffset] = useState<number>(0);
  const dragStateRef = useRef<{ startX: number; startPan: number; isDragging: boolean }>({
    startX: 0,
    startPan: 0,
    isDragging: false,
  });

  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    bar?: ScoutChartCandle;
    price: number;
    hoveredZone?: ZoneOverlayItem;
  } | null>(null);

  const allCandles = useMemo(() => focus.candles ?? [], [focus.candles]);

  // Reset zoom/pan cleanly when alert or dataset changes
  useEffect(() => {
    setZoomBars(Math.min(Math.max(allCandles.length, 30), 80));
    setPanOffset(0);
    setHoverInfo(null);
  }, [focus.alertId, focus.createdAt, allCandles.length]);

  const { visibleCandles, startIdx } = useMemo(() => {
    if (allCandles.length === 0) {
      return { visibleCandles: [] as ScoutChartCandle[], startIdx: 0 };
    }
    const clampedCount = Math.max(15, Math.min(allCandles.length, zoomBars));
    const maxOffset = Math.max(0, allCandles.length - clampedCount);
    const clampedOffset = Math.max(0, Math.min(maxOffset, panOffset));
    const sIdx = Math.max(0, allCandles.length - clampedCount - clampedOffset);
    const eIdx = Math.min(allCandles.length, sIdx + clampedCount);
    return { visibleCandles: allCandles.slice(sIdx, eIdx), startIdx: sIdx };
  }, [allCandles, zoomBars, panOffset]);

  const activeFibLevels = useMemo(
    () => (fibLevelsOverride && fibLevelsOverride.length > 0 ? fibLevelsOverride : focus.fibLevels ?? []),
    [fibLevelsOverride, focus.fibLevels]
  );

  // Compute reference close for prioritizing closest OB / FVG / S&D zones cleanly on the canvas
  const referencePrice = useMemo(() => {
    if (visibleCandles.length > 0) return visibleCandles[visibleCandles.length - 1].close;
    const entryOv = focus.overlays.find((o) => o.kind === 'line' && o.id === 'ov-entry');
    if (entryOv && entryOv.kind === 'line') return entryOv.price;
    return focus.swingHigh?.price ?? 0;
  }, [visibleCandles, focus.overlays, focus.swingHigh]);

  // Cap zone clutter on the canvas while keeping every zone listed in the right-hand dock
  const filteredZones = useMemo(() => {
    const obs: ZoneOverlayItem[] = [];
    const fvgs: ZoneOverlayItem[] = [];
    const ifvgs: ZoneOverlayItem[] = [];
    const sds: ZoneOverlayItem[] = [];
    const htfZones: ZoneOverlayItem[] = [];

    for (const ov of focus.overlays) {
      if (ov.kind !== 'zone') continue;
      const lower = ov.label.toLowerCase();
      if (ov.category === 'HTF_ZONE') {
        if (showHtfZones) htfZones.push(ov);
      } else if (ov.category === 'OB' || lower.includes('order block') || lower.includes(' ob')) {
        if (showOrderBlocks) obs.push(ov);
      } else if (ov.category === 'IFVG' || lower.includes('ifvg')) {
        if (showFvgs) ifvgs.push(ov);
      } else if (ov.category === 'FVG' || lower.includes('fvg')) {
        if (showFvgs) fvgs.push(ov);
      } else if (showOrderBlocks || showFvgs) {
        sds.push(ov);
      }
    }

    const byProximity = (a: ZoneOverlayItem, b: ZoneOverlayItem) => {
      const distA = Math.abs((a.top + a.bottom) / 2 - referencePrice);
      const distB = Math.abs((b.top + b.bottom) / 2 - referencePrice);
      return distA - distB;
    };

    return {
      htfZones,
      structuralZones: [
        ...obs.sort(byProximity).slice(0, 3),
        ...fvgs.sort(byProximity).slice(0, 3),
        ...ifvgs.sort(byProximity).slice(0, 2),
        ...sds.sort(byProximity).slice(0, 2),
      ],
    };
  }, [focus.overlays, showHtfZones, showOrderBlocks, showFvgs, referencePrice]);

  // Compute cleanly framed Y-bounds so far-away HTF boundaries never squash LTF candlesticks
  const computeViewportBounds = useCallback((): { viewMin: number; viewMax: number } => {
    let coreMin = Infinity;
    let coreMax = -Infinity;

    for (const c of visibleCandles) {
      if (c.low < coreMin) coreMin = c.low;
      if (c.high > coreMax) coreMax = c.high;
    }

    for (const ov of focus.overlays) {
      if (ov.kind === 'line' && (ov.category === 'PLAN' || ov.category === 'BOS' || ov.category === 'MSS')) {
        coreMin = Math.min(coreMin, ov.price);
        coreMax = Math.max(coreMax, ov.price);
      }
    }

    for (const z of filteredZones.structuralZones) {
      coreMin = Math.min(coreMin, z.bottom);
      coreMax = Math.max(coreMax, z.top);
    }

    const hasCore = Number.isFinite(coreMin) && Number.isFinite(coreMax) && coreMax > coreMin;
    const coreSpan = hasCore ? coreMax - coreMin : 0;

    let minP = coreMin;
    let maxP = coreMax;

    const considerBound = (price: number | undefined) => {
      if (price === undefined || !Number.isFinite(price)) return;
      if (!hasCore) {
        minP = Math.min(minP, price);
        maxP = Math.max(maxP, price);
        return;
      }
      // Include HTF/Fib swing level if within 1.8x the active candle span so candles remain sharply legible
      if (price >= coreMin - coreSpan * 0.9 && price <= coreMax + coreSpan * 0.9) {
        minP = Math.min(minP, price);
        maxP = Math.max(maxP, price);
      }
    };

    if (Number.isFinite(fibHighOverride) && Number.isFinite(fibLowOverride)) {
      considerBound(fibHighOverride);
      considerBound(fibLowOverride);
    }
    considerBound(focus.swingHigh?.price);
    considerBound(focus.swingLow?.price);

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      minP = 1;
      maxP = 2;
    }

    const rawRange = Math.max(1e-9, maxP - minP);
    const pad = rawRange * 0.1;
    return {
      viewMin: minP - pad,
      viewMax: maxP + pad,
    };
  }, [visibleCandles, focus.overlays, focus.swingHigh, focus.swingLow, fibHighOverride, fibLowOverride, filteredZones]);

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

      const priceAxisW = 74;
      const topPad = 18;
      const bottomPad = 24;
      const plotW = Math.max(120, width - priceAxisW);
      const plotH = Math.max(120, height - topPad - bottomPad);

      const { viewMin, viewMax } = computeViewportBounds();
      const viewRange = Math.max(1e-9, viewMax - viewMin);

      const getY = (price: number) => topPad + plotH - ((price - viewMin) / viewRange) * plotH;

      const candleCount = visibleCandles.length;
      const rightFutureGap = candleCount > 0 ? Math.min(92, plotW * 0.13) : 0;
      const activeBarsW = Math.max(60, plotW - rightFutureGap);
      const barStepW = candleCount > 0 ? activeBarsW / candleCount : activeBarsW / 40;
      const firstVisibleTs = candleCount > 0 ? visibleCandles[0].timestamp : 0;
      const lastVisibleTs = candleCount > 0 ? visibleCandles[candleCount - 1].timestamp : 0;

      const getXForTs = (ts: number | undefined, fallbackRatio: number = 0.1): number => {
        if (candleCount === 0 || ts === undefined || !Number.isFinite(ts)) {
          return Math.max(8, plotW * fallbackRatio);
        }
        if (ts <= firstVisibleTs) return Math.max(4, barStepW / 2);
        if (ts >= lastVisibleTs) return Math.min(plotW - 8, activeBarsW + Math.min(28, rightFutureGap * 0.4));

        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < candleCount; i++) {
          const d = Math.abs(visibleCandles[i].timestamp - ts);
          if (d < bestDiff) {
            bestDiff = d;
            bestIdx = i;
          }
        }
        return bestIdx * barStepW + barStepW / 2;
      };

      const placedBadges: PlacedRect[] = [];
      const placedAxisYs: number[] = [];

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

      // 1. HTF Premium & Discount Shaded Zones (Background layer, clipped cleanly to plot bounds)
      if (showHtfZones) {
        for (const z of filteredZones.htfZones) {
          const style = getZoneBoxStyle(z.category, z.label);
          const rawYTop = getY(z.top);
          const rawYBot = getY(z.bottom);
          const yTop = Math.max(topPad, Math.min(topPad + plotH, Math.min(rawYTop, rawYBot)));
          const yBot = Math.max(topPad, Math.min(topPad + plotH, Math.max(rawYTop, rawYBot)));
          const rectH = yBot - yTop;
          if (rectH < 4) continue;

          ctx.fillStyle = style.fill;
          ctx.fillRect(0, yTop, plotW, rectH);
          ctx.strokeStyle = style.stroke;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(0.5, yTop + 0.5, plotW - 1, rectH - 1);
          ctx.setLineDash([]);

          const isPrem = z.label.toLowerCase().includes('premium');
          const badgeW = measureBadgeWidth(ctx, z.label);
          const prefY = isPrem ? yTop + 4 : yBot - 19;
          const rect = findNonOverlappingRect(
            placedBadges,
            8,
            prefY,
            badgeW,
            15,
            4,
            plotW - 4,
            topPad,
            topPad + plotH,
            [0, 16, -16]
          );
          if (rect) {
            drawBadgeAtRect(ctx, z.label, rect, style.badgeBg, style.text, style.stroke);
          }
        }
      }

      // 2. Fib Retracement Tool (0, 0.5 green, 1; thin solid lines; Don't extend; dashed grey Trendline; green fill)
      if (showFib && activeFibLevels.length > 0) {
        const displayFibs = activeFibLevels.filter(
          (l) =>
            Math.abs(l.ratio) < 0.001 ||
            Math.abs(l.ratio - 0.5) < 0.001 ||
            Math.abs(l.ratio - 1) < 0.001
        );
        const fibSet = displayFibs.length > 0 ? displayFibs : activeFibLevels;
        const lvl0 = fibSet.find((l) => Math.abs(l.ratio) < 0.001) ?? fibSet[0];
        const lvl1 =
          fibSet.find((l) => Math.abs(l.ratio - 1) < 0.001) ?? fibSet[fibSet.length - 1];

        const swingHi = focus.htfSwingHigh ?? focus.swingHigh;
        const swingLo = focus.htfSwingLow ?? focus.swingLow;
        let anchor0Ts = swingHi?.timestamp;
        let anchor1Ts = swingLo?.timestamp;
        if (lvl0 && lvl1 && swingHi && swingLo) {
          const d0ToHi = Math.abs(lvl0.price - swingHi.price);
          const d0ToLo = Math.abs(lvl0.price - swingLo.price);
          if (d0ToLo < d0ToHi) {
            anchor0Ts = swingLo.timestamp;
            anchor1Ts = swingHi.timestamp;
          }
        }

        const rawX0 = getXForTs(anchor0Ts, 0.72);
        const rawX1 = getXForTs(anchor1Ts, 0.28);
        let xLeft = Math.max(8, Math.min(rawX0, rawX1));
        let xRight = Math.min(plotW - 8, Math.max(rawX0, rawX1));
        if (xRight - xLeft < 96) {
          const mid = Math.max(60, Math.min(plotW - 60, (xLeft + xRight) / 2 || plotW * 0.5));
          xLeft = Math.max(8, Math.round(mid - 70));
          xRight = Math.min(plotW - 8, Math.round(mid + 70));
        }

        if (lvl0 && lvl1) {
          const y0 = Math.max(topPad, Math.min(topPad + plotH, getY(lvl0.price)));
          const y1 = Math.max(topPad, Math.min(topPad + plotH, getY(lvl1.price)));
          const boxTop = Math.min(y0, y1);
          const boxH = Math.abs(y1 - y0);
          if (boxH >= 2) {
            ctx.fillStyle = 'rgba(34, 197, 94, 0.09)';
            ctx.fillRect(xLeft, boxTop, xRight - xLeft, boxH);
          }

          // Dashed grey diagonal Trendline connecting Anchor 0 <-> Anchor 1
          const trendX0 = rawX0 <= rawX1 ? xLeft : xRight;
          const trendX1 = rawX0 <= rawX1 ? xRight : xLeft;
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(trendX0, y0);
          ctx.lineTo(trendX1, y1);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const fibTagYs: number[] = [];
        for (const lvl of fibSet) {
          const y = Math.round(getY(lvl.price)) + 0.5;
          if (y < topPad + 2 || y > topPad + plotH - 2) continue;
          const isEq = Math.abs(lvl.ratio - 0.5) < 0.001;
          const lineColor = isEq ? '#22c55e' : '#94a3b8';

          // Thin solid horizontal level bounded strictly within [xLeft, xRight] (Extend: Don't extend)
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(xLeft, y);
          ctx.lineTo(xRight, y);
          ctx.stroke();

          if (fibTagYs.some((py) => Math.abs(py - y) < 13)) continue;
          fibTagYs.push(y);

          const ratioLabel = isEq ? '0.5' : Math.abs(lvl.ratio) < 0.001 ? '0' : '1';
          const tag = `${ratioLabel} (${lvl.price.toFixed(decimals)})`;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tagW = Math.ceil(ctx.measureText(tag).width) + 4;
          const prefLeftX = xLeft - tagW - 4;
          const tagX = prefLeftX >= 6 ? prefLeftX : Math.min(plotW - tagW - 6, xLeft + 4);
          const tagRect: PlacedRect = { x: tagX, y: Math.round(y - 10), w: tagW, h: 12 };
          if (!placedBadges.some((p) => rectsOverlap(p, tagRect, 2))) {
            placedBadges.push(tagRect);
            ctx.fillStyle = isEq ? '#22c55e' : '#94a3b8';
            ctx.fillText(tag, tagX, y - 2);
          }
        }
      }

      // 3. Order Blocks (Pivot OB), Fair Value Gaps (FVG/IFVG), Supply & Demand Shaded Boxes
      filteredZones.structuralZones.forEach((z, idx) => {
        const style = getZoneBoxStyle(z.category, z.label);
        const rawYTop = getY(z.top);
        const rawYBot = getY(z.bottom);
        if (Math.max(rawYTop, rawYBot) < topPad || Math.min(rawYTop, rawYBot) > topPad + plotH) {
          return;
        }
        const x1 = Math.max(4, Math.min(plotW - 84, getXForTs(z.startTs, 0.14 + idx * 0.05)));
        const x2 = plotW - 6;
        const yTop = Math.max(topPad, Math.min(rawYTop, rawYBot));
        const yBot = Math.min(topPad + plotH, Math.max(rawYTop, rawYBot));
        const rectH = Math.max(10, yBot - yTop);
        const rectW = Math.max(54, x2 - x1);
        const isHovered = hoverInfo?.hoveredZone?.id === z.id;

        ctx.fillStyle = style.fill;
        ctx.fillRect(x1, yTop, rectW, rectH);

        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = isHovered ? 2.1 : 1.25;
        if (style.dashed) ctx.setLineDash([5, 3]);
        else ctx.setLineDash([]);
        ctx.strokeRect(x1 + 0.5, yTop + 0.5, rectW - 1, rectH - 1);
        ctx.setLineDash([]);

        const compactLabel = isHovered
          ? `${formatCompactZoneLabel(z.label)} ${z.bottom.toFixed(decimals)}–${z.top.toFixed(decimals)}`
          : formatCompactZoneLabel(z.label);
        const badgeW = measureBadgeWidth(ctx, compactLabel);
        const placedRect = findNonOverlappingRect(
          placedBadges,
          x1 + 4,
          yTop + 2,
          badgeW,
          15,
          4,
          plotW - 6,
          topPad,
          topPad + plotH,
          isHovered ? [0, -16, 16, -32, 32] : [0, 16, -16]
        );
        if (placedRect) {
          drawBadgeAtRect(ctx, compactLabel, placedRect, style.badgeBg, style.text, style.stroke);
        }
      });

      // 4. Candlesticks (drawn above background/zones for clear price visibility)
      if (candleCount > 0) {
        const bodyW = Math.max(2, Math.min(12, barStepW * 0.66));
        for (let i = 0; i < candleCount; i++) {
          const c = visibleCandles[i];
          const cx = i * barStepW + barStepW / 2;
          const isUp = c.close >= c.open;
          const col = isUp ? '#10b981' : '#f43f5e';
          const yHigh = getY(c.high);
          const yLow = getY(c.low);
          const yOpen = getY(c.open);
          const yClose = getY(c.close);

          ctx.strokeStyle = col;
          ctx.lineWidth = 1.15;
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

      // 5. PLAN, SWING, BOS, MSS, and LIQUIDITY Lines (priority-ordered so Entry/SL/TP & Swings always win placement)
      const lineOverlays = focus.overlays
        .filter((o): o is Extract<ScoutChartOverlay, { kind: 'line' }> => o.kind === 'line')
        .sort((a, b) => {
          const rank = (cat?: string) =>
            cat === 'PLAN' ? 0 : cat === 'SWING' ? 1 : cat === 'LIQUIDITY' ? 2 : 3;
          return rank(a.category) - rank(b.category);
        });

      for (const ov of lineOverlays) {
        const isLiq = ov.category === 'LIQUIDITY';
        const isSwingLine = ov.category === 'SWING';
        const isPlan = ov.category === 'PLAN';

        if (isLiq && !showLiquidity) continue;
        if (isSwingLine && !showSwings) continue;

        const y = Math.round(getY(ov.price)) + 0.5;
        if (y < topPad + 1 || y > topPad + plotH - 1) continue;
        const x1 = ov.startTs ? Math.max(4, Math.min(plotW - 80, getXForTs(ov.startTs, 0.15))) : 4;

        ctx.strokeStyle = ov.color;
        ctx.lineWidth = isPlan ? 1.8 : isLiq ? 1.3 : 1.15;
        if (ov.dashed) ctx.setLineDash([5, 4]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        if (isLiq || isSwingLine || isPlan || ov.category === 'BOS' || ov.category === 'MSS') {
          const text = formatUniquePriceLabel(ov.label, ov.price, decimals);
          const bg = isPlan
            ? 'rgba(9, 14, 26, 0.96)'
            : isLiq
              ? 'rgba(15, 23, 42, 0.92)'
              : 'rgba(15, 23, 42, 0.88)';
          const badgeW = measureBadgeWidth(ctx, text);
          const preferredX = isPlan ? 8 : Math.max(8, Math.min(plotW - badgeW - 6, x1 + 6));
          const offsets = isPlan ? [-17, 2, -33, 18] : [-17, 2];
          const rect = findNonOverlappingRect(
            placedBadges,
            preferredX,
            y - 17,
            badgeW,
            15,
            4,
            plotW - 6,
            topPad,
            topPad + plotH,
            offsets
          );
          if (rect) {
            drawBadgeAtRect(ctx, text, rect, bg, ov.color, ov.color);
          }
        }

        // Price axis pill for Plan & Swing High/Low (de-overlapped vertically along price axis)
        if (isPlan || isSwingLine) {
          let axisY = Math.max(topPad + 8, Math.min(topPad + plotH - 8, y));
          while (placedAxisYs.some((py) => Math.abs(py - axisY) < 17) && axisY + 17 <= topPad + plotH - 6) {
            axisY += 17;
          }
          if (!placedAxisYs.some((py) => Math.abs(py - axisY) < 16)) {
            placedAxisYs.push(axisY);
            ctx.fillStyle = ov.color;
            ctx.fillRect(plotW + 2, axisY - 8, priceAxisW - 4, 16);
            ctx.fillStyle = '#020617';
            ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillText(ov.price.toFixed(decimals), plotW + 6, axisY + 3);
          }
        }
      }

      // 6. Swing Structure Markers (HH, HL, LH, LL, SH, SL) — compact pill anchored at candle wick tip
      if (showSwings) {
        const markers = focus.overlays.filter(
          (o): o is Extract<ScoutChartOverlay, { kind: 'marker' }> => o.kind === 'marker'
        );
        for (const mk of markers) {
          if (candleCount > 0 && (mk.timestamp < firstVisibleTs - 60_000 || mk.timestamp > lastVisibleTs + 60_000)) {
            continue;
          }
          const x = Math.max(12, Math.min(plotW - 36, getXForTs(mk.timestamp, 0.35)));
          const anchorY = getY(mk.price);
          if (anchorY < topPad - 4 || anchorY > topPad + plotH + 4) continue;

          const firstWord = mk.label.split(' ')[0];
          const badgeText =
            firstWord === 'HH' || firstWord === 'HL' || firstWord === 'LH' || firstWord === 'LL'
              ? firstWord
              : mk.label;

          ctx.fillStyle = mk.color;
          ctx.beginPath();
          ctx.arc(x, anchorY, 2.8, 0, Math.PI * 2);
          ctx.fill();

          const badgeW = measureBadgeWidth(ctx, badgeText);
          const prefY = mk.position === 'above' ? anchorY - 19 : anchorY + 5;
          const rect = findNonOverlappingRect(
            placedBadges,
            x - badgeW / 2,
            prefY,
            badgeW,
            15,
            4,
            plotW - 6,
            topPad,
            topPad + plotH,
            mk.position === 'above' ? [0, -16] : [0, 16]
          );
          if (rect) {
            drawBadgeAtRect(ctx, badgeText, rect, 'rgba(9, 13, 24, 0.94)', mk.color, mk.color);
          }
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

      // Empty candle notice pill
      if (candleCount === 0) {
        const noticeText = 'Structural Map (Connect live feed or CSV for candle wicks)';
        const noticeW = measureBadgeWidth(ctx, noticeText);
        drawBadgeAtRect(
          ctx,
          noticeText,
          { x: 10, y: height - 24, w: noticeW, h: 16 },
          'rgba(15, 23, 42, 0.9)',
          '#94a3b8'
        );
      }
    };
  }, [
    visibleCandles,
    focus,
    activeFibLevels,
    decimals,
    showHtfZones,
    showSwings,
    showLiquidity,
    showFib,
    hoverInfo,
    filteredZones,
    computeViewportBounds,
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
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (dragStateRef.current.isDragging && allCandles.length > 0) {
      const dx = e.clientX - dragStateRef.current.startX;
      const barsPerPixel = zoomBars / Math.max(120, (rect.width || 720) - 74);
      const deltaBars = Math.round(dx * barsPerPixel);
      const maxOff = Math.max(0, allCandles.length - Math.max(15, Math.min(allCandles.length, zoomBars)));
      setPanOffset(Math.max(0, Math.min(maxOff, dragStateRef.current.startPan + deltaBars)));
      return;
    }

    const w = rect.width || 720;
    const h = rect.height || 420;
    const priceAxisW = 74;
    const topPad = 18;
    const bottomPad = 24;
    const plotW = Math.max(120, w - priceAxisW);
    const plotH = Math.max(120, h - topPad - bottomPad);

    const { viewMin, viewMax } = computeViewportBounds();
    const price = viewMax - ((y - topPad) / Math.max(1, plotH)) * (viewMax - viewMin);

    let bar: ScoutChartCandle | undefined;
    if (visibleCandles.length > 0 && x <= plotW) {
      const rightFutureGap = Math.min(92, plotW * 0.13);
      const activeBarsW = Math.max(60, plotW - rightFutureGap);
      const idx = Math.min(visibleCandles.length - 1, Math.max(0, Math.floor((x / activeBarsW) * visibleCandles.length)));
      bar = visibleCandles[idx];
    }

    const hoveredZone = filteredZones.structuralZones.find(
      (z) => price >= Math.min(z.bottom, z.top) && price <= Math.max(z.bottom, z.top)
    );

    setHoverInfo({ x, y, bar, price, hoveredZone });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (allCandles.length <= 15) return;
    e.preventDefault();
    const step = Math.max(3, Math.round(zoomBars * 0.15));
    const nextZoom =
      e.deltaY > 0
        ? Math.min(allCandles.length, zoomBars + step)
        : Math.max(15, zoomBars - step);
    setZoomBars(nextZoom);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || allCandles.length === 0) return;
    dragStateRef.current = {
      startX: e.clientX,
      startPan: panOffset,
      isDragging: true,
    };
  };

  const handleMouseUp = () => {
    dragStateRef.current.isDragging = false;
  };

  const handleResetZoom = () => {
    setZoomBars(Math.min(Math.max(allCandles.length, 30), 80));
    setPanOffset(0);
  };

  const isZoomedOrPanned =
    allCandles.length > 0 &&
    (zoomBars !== Math.min(Math.max(allCandles.length, 30), 80) || panOffset !== 0 || startIdx > 0 && zoomBars < allCandles.length);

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
          {isZoomedOrPanned && (
            <button
              type="button"
              onClick={handleResetZoom}
              className="px-2 py-0.5 rounded border border-white/15 bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
              title="Double-click chart or click to reset zoom & pan"
            >
              Reset View
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-300 tabular-nums">
          {hoverInfo?.hoveredZone ? (
            <span className="text-amber-300 font-semibold">
              {hoverInfo.hoveredZone.label} · {hoverInfo.hoveredZone.bottom.toFixed(decimals)}–
              {hoverInfo.hoveredZone.top.toFixed(decimals)}
            </span>
          ) : hoverInfo?.bar ? (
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

      {/* Interactive Zoomable & Pannable Shaded Box + Fib + Swing Canvas */}
      <div ref={containerRef} className="relative flex-1 min-h-[290px] w-full">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            dragStateRef.current.isDragging = false;
            setHoverInfo(null);
          }}
          onDoubleClick={handleResetZoom}
          onWheel={handleWheel}
          className="block w-full h-full cursor-crosshair"
        />
      </div>
    </div>
  );
};
