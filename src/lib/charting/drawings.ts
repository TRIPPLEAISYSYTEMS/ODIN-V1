import { Candle, DrawingObject, DrawingToolType } from '../../types/charting';
import {
  computeAnchoredVWAP,
  computeFixedRangeVolumeProfile,
} from '../marketData/institutionalAnalytics';

export interface DrawingToolMeta {
  tool: DrawingToolType;
  label: string;
  short: string;
  category: 'Cursor' | 'Lines' | 'Channels' | 'Fib & Gann' | 'Patterns' | 'Shapes & Text' | 'Trade & Volume';
  pointsRequired: number; // 0 = cursor/freehand
  defaultColor: string;
}

export const DRAWING_TOOLS_METADATA: DrawingToolMeta[] = [
  { tool: 'CURSOR', label: 'Crosshair / Select', short: 'Cursor', category: 'Cursor', pointsRequired: 0, defaultColor: '#f59e0b' },
  { tool: 'TRENDLINE', label: 'Trend Line', short: 'Trend', category: 'Lines', pointsRequired: 2, defaultColor: '#f59e0b' },
  { tool: 'RAY', label: 'Ray', short: 'Ray', category: 'Lines', pointsRequired: 2, defaultColor: '#38bdf8' },
  { tool: 'EXTENDED_LINE', label: 'Extended Line', short: 'Ext Line', category: 'Lines', pointsRequired: 2, defaultColor: '#60a5fa' },
  { tool: 'HORIZONTAL_LINE', label: 'Horizontal Line', short: 'H-Line', category: 'Lines', pointsRequired: 1, defaultColor: '#eab308' },
  { tool: 'HORIZONTAL_RAY', label: 'Horizontal Ray', short: 'H-Ray', category: 'Lines', pointsRequired: 1, defaultColor: '#a855f7' },
  { tool: 'VERTICAL_LINE', label: 'Vertical Line', short: 'V-Line', category: 'Lines', pointsRequired: 1, defaultColor: '#94a3b8' },
  { tool: 'PARALLEL_CHANNEL', label: 'Parallel Channel', short: 'Channel', category: 'Channels', pointsRequired: 3, defaultColor: '#38bdf8' },
  { tool: 'PITCHFORK', label: 'Andrews Pitchfork', short: 'Pitchfork', category: 'Channels', pointsRequired: 3, defaultColor: '#14b8a6' },
  { tool: 'FIB_RETRACEMENT', label: 'Fib Retracement', short: 'Fib Ret', category: 'Fib & Gann', pointsRequired: 2, defaultColor: '#f59e0b' },
  { tool: 'FIB_EXTENSION', label: 'Trend-Based Fib Ext', short: 'Fib Ext', category: 'Fib & Gann', pointsRequired: 3, defaultColor: '#ec4899' },
  { tool: 'FIB_FAN', label: 'Fib Speed Fan', short: 'Fib Fan', category: 'Fib & Gann', pointsRequired: 2, defaultColor: '#818cf8' },
  { tool: 'FIB_ARC', label: 'Fib Arcs', short: 'Fib Arc', category: 'Fib & Gann', pointsRequired: 2, defaultColor: '#22d3ee' },
  { tool: 'GANN_BOX', label: 'Gann Box', short: 'Gann Box', category: 'Fib & Gann', pointsRequired: 2, defaultColor: '#fbbf24' },
  { tool: 'GANN_FAN', label: 'Gann Fan', short: 'Gann Fan', category: 'Fib & Gann', pointsRequired: 2, defaultColor: '#a3e635' },
  { tool: 'ELLIOTT_WAVE', label: 'Elliott Impulse (1-5)', short: 'Elliott', category: 'Patterns', pointsRequired: 5, defaultColor: '#38bdf8' },
  { tool: 'HARMONIC_XABCD', label: 'XABCD Harmonic', short: 'XABCD', category: 'Patterns', pointsRequired: 5, defaultColor: '#c084fc' },
  { tool: 'BRUSH', label: 'Brush', short: 'Brush', category: 'Shapes & Text', pointsRequired: 2, defaultColor: '#f59e0b' },
  { tool: 'HIGHLIGHTER', label: 'Highlighter', short: 'Highlight', category: 'Shapes & Text', pointsRequired: 2, defaultColor: '#fde047' },
  { tool: 'RECTANGLE', label: 'Rectangle Zone', short: 'Rect', category: 'Shapes & Text', pointsRequired: 2, defaultColor: '#3b82f6' },
  { tool: 'CIRCLE', label: 'Circle / Ellipse', short: 'Circle', category: 'Shapes & Text', pointsRequired: 2, defaultColor: '#06b6d4' },
  { tool: 'TRIANGLE', label: 'Triangle', short: 'Triangle', category: 'Shapes & Text', pointsRequired: 3, defaultColor: '#10b981' },
  { tool: 'TEXT', label: 'Text Note', short: 'Text', category: 'Shapes & Text', pointsRequired: 1, defaultColor: '#f8fafc' },
  { tool: 'CALLOUT', label: 'Callout', short: 'Callout', category: 'Shapes & Text', pointsRequired: 2, defaultColor: '#fbbf24' },
  { tool: 'PRICE_RANGE', label: 'Price Range Measure', short: 'Price Rng', category: 'Trade & Volume', pointsRequired: 2, defaultColor: '#38bdf8' },
  { tool: 'DATE_RANGE', label: 'Date / Bar Range', short: 'Date Rng', category: 'Trade & Volume', pointsRequired: 2, defaultColor: '#a78bfa' },
  { tool: 'LONG_POSITION', label: 'Long Position (R:R)', short: 'Long Pos', category: 'Trade & Volume', pointsRequired: 2, defaultColor: '#10b981' },
  { tool: 'SHORT_POSITION', label: 'Short Position (R:R)', short: 'Short Pos', category: 'Trade & Volume', pointsRequired: 2, defaultColor: '#f43f5e' },
  { tool: 'FRVP_BOX', label: 'Fixed Range VP (FRVP)', short: 'FRVP', category: 'Trade & Volume', pointsRequired: 2, defaultColor: '#f59e0b' },
  { tool: 'ANCHORED_VWAP', label: 'Anchored VWAP', short: 'AVWAP', category: 'Trade & Volume', pointsRequired: 1, defaultColor: '#22d3ee' },
];

export interface CanvasCoordHelpers {
  width: number;
  plotWidth: number;
  chartHeight: number;
  startIndex: number;
  endIndex: number;
  candleWidth: number;
  visibleCandles: Candle[];
  allCandles: Candle[];
  getY: (price: number) => number;
  getPriceFromY: (y: number) => number;
  getXForTimestamp: (ts: number, fallbackIdx?: number) => number;
  findIndexByTimestamp: (ts: number) => number;
}

export function createDrawingObject(
  tool: DrawingToolType,
  points: DrawingObject['points'],
  extra?: DrawingObject['extra'],
  text?: string
): DrawingObject {
  const meta = DRAWING_TOOLS_METADATA.find((m) => m.tool === tool);
  const color = meta?.defaultColor || '#f59e0b';
  const id = `drw-${tool}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    tool,
    name: text ? `${meta?.short || tool}: ${text.slice(0, 18)}` : meta?.label || tool,
    points,
    color,
    fillColor: `${color}22`,
    lineWidth: tool === 'HIGHLIGHTER' ? 10 : 1.6,
    lineStyle: tool.startsWith('FIB_') || tool.startsWith('GANN_') ? 'dashed' : 'solid',
    text,
    visible: true,
    locked: false,
    createdAt: Date.now(),
    extra,
  };
}

function applyDash(ctx: CanvasRenderingContext2D, style?: DrawingObject['lineStyle']) {
  if (style === 'dashed') ctx.setLineDash?.([5, 4]);
  else if (style === 'dotted') ctx.setLineDash?.([2, 3]);
  else ctx.setLineDash?.([]);
}

function drawRay(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  maxW: number,
  bothWays: boolean = false
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 0.001) {
    ctx.beginPath();
    ctx.moveTo(x1, bothWays ? 0 : y1);
    ctx.lineTo(x1, y2 > y1 ? 2000 : 0);
    ctx.stroke();
    return;
  }
  const slope = dy / dx;
  const targetX = dx >= 0 ? maxW : 0;
  const targetY = y1 + slope * (targetX - x1);
  const startX = bothWays ? (dx >= 0 ? 0 : maxW) : x1;
  const startY = bothWays ? y1 + slope * (startX - x1) : y1;
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(targetX, targetY);
  ctx.stroke();
}

export function renderDrawingsOnCanvas(
  ctx: CanvasRenderingContext2D,
  drawings: DrawingObject[],
  helpers: CanvasCoordHelpers,
  selectedDrawingId?: string | null
) {
  const { plotWidth, chartHeight, allCandles, getY, getXForTimestamp, findIndexByTimestamp } = helpers;

  for (const d of drawings) {
    if (!d.visible || d.points.length === 0) continue;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotWidth, chartHeight);
    ctx.clip();

    const pts = d.points.map((p) => ({
      x: getXForTimestamp(p.timestamp, p.index),
      y: getY(p.price),
      price: p.price,
      timestamp: p.timestamp,
      index: p.index ?? findIndexByTimestamp(p.timestamp),
    }));

    const isSelected = d.id === selectedDrawingId;
    ctx.strokeStyle = d.color;
    ctx.fillStyle = d.fillColor || `${d.color}22`;
    ctx.lineWidth = isSelected ? d.lineWidth + 0.8 : d.lineWidth;
    applyDash(ctx, d.lineStyle);

    const p0 = pts[0];
    const p1 = pts[1] ?? pts[0];

    switch (d.tool) {
      case 'TRENDLINE': {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        break;
      }
      case 'RAY':
        drawRay(ctx, p0.x, p0.y, p1.x, p1.y, plotWidth, false);
        break;
      case 'EXTENDED_LINE':
        drawRay(ctx, p0.x, p0.y, p1.x, p1.y, plotWidth, true);
        break;
      case 'HORIZONTAL_LINE': {
        ctx.beginPath();
        ctx.moveTo(0, p0.y);
        ctx.lineTo(plotWidth, p0.y);
        ctx.stroke();
        ctx.fillStyle = d.color;
        ctx.font = 'bold 10px monospace';
        ctx.fillText(p0.price.toFixed(p0.price > 100 ? 2 : 5), 6, p0.y - 4);
        break;
      }
      case 'HORIZONTAL_RAY': {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(plotWidth, p0.y);
        ctx.stroke();
        break;
      }
      case 'VERTICAL_LINE': {
        ctx.beginPath();
        ctx.moveTo(p0.x, 0);
        ctx.lineTo(p0.x, chartHeight);
        ctx.stroke();
        break;
      }
      case 'PARALLEL_CHANNEL': {
        const p2 = pts[2] ?? p1;
        const dy = p2.y - (p0.y + p1.y) / 2;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.moveTo(p0.x, p0.y + dy);
        ctx.lineTo(p1.x, p1.y + dy);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p1.x, p1.y + dy);
        ctx.lineTo(p0.x, p0.y + dy);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'PITCHFORK': {
        const p2 = pts[2] ?? p1;
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        drawRay(ctx, p0.x, p0.y, midX, midY, plotWidth, false);
        const slopeDx = midX - p0.x;
        const slopeDy = midY - p0.y;
        drawRay(ctx, p1.x, p1.y, p1.x + slopeDx, p1.y + slopeDy, plotWidth, false);
        drawRay(ctx, p2.x, p2.y, p2.x + slopeDx, p2.y + slopeDy, plotWidth, false);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        break;
      }
      case 'FIB_RETRACEMENT':
      case 'FIB_EXTENSION': {
        const levels =
          d.extra?.levels ??
          (d.tool === 'FIB_RETRACEMENT'
            ? [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
            : [0, 0.618, 1, 1.272, 1.618, 2.618]);
        const minX = Math.min(p0.x, p1.x);
        const maxX = Math.max(p0.x, p1.x, minX + 90);
        const p2 = pts[2] ?? p1;
        const basePrice = d.tool === 'FIB_EXTENSION' ? p2.price : p1.price;
        const diffPrice = p0.price - p1.price;
        ctx.font = '10px monospace';
        for (const lv of levels) {
          const priceVal =
            d.tool === 'FIB_EXTENSION' ? basePrice + diffPrice * lv : p1.price + diffPrice * lv;
          const ly = getY(priceVal);
          ctx.beginPath();
          ctx.moveTo(minX, ly);
          ctx.lineTo(maxX, ly);
          ctx.stroke();
          ctx.fillStyle = d.color;
          ctx.fillText(`${(lv * 100).toFixed(1)}% (${priceVal.toFixed(priceVal > 100 ? 2 : 5)})`, minX + 4, ly - 3);
        }
        break;
      }
      case 'FIB_FAN':
      case 'GANN_FAN': {
        const ratios =
          d.tool === 'FIB_FAN' ? [0.382, 0.5, 0.618, 1.0] : [0.25, 0.5, 1.0, 2.0, 4.0];
        const dx = p1.x - p0.x || 40;
        const dy = p1.y - p0.y || -40;
        for (const r of ratios) {
          drawRay(ctx, p0.x, p0.y, p0.x + dx, p0.y + dy * r, plotWidth, false);
        }
        break;
      }
      case 'FIB_ARC': {
        const rad = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        for (const r of [0.382, 0.5, 0.618, 1.0]) {
          ctx.beginPath();
          ctx.arc(p0.x, p0.y, rad * r, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }
      case 'GANN_BOX':
      case 'RECTANGLE': {
        const rx = Math.min(p0.x, p1.x);
        const ry = Math.min(p0.y, p1.y);
        const rw = Math.max(4, Math.abs(p1.x - p0.x));
        const rh = Math.max(4, Math.abs(p1.y - p0.y));
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        if (d.tool === 'GANN_BOX') {
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx + rw, ry + rh);
          ctx.moveTo(rx + rw, ry);
          ctx.lineTo(rx, ry + rh);
          ctx.moveTo(rx + rw / 2, ry);
          ctx.lineTo(rx + rw / 2, ry + rh);
          ctx.moveTo(rx, ry + rh / 2);
          ctx.lineTo(rx + rw, ry + rh / 2);
          ctx.stroke();
        }
        break;
      }
      case 'CIRCLE': {
        const rad = Math.max(4, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'TRIANGLE': {
        const p2 = pts[2] ?? { x: p0.x, y: p1.y };
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'ELLIOTT_WAVE':
      case 'HARMONIC_XABCD': {
        const labels =
          d.tool === 'ELLIOTT_WAVE' ? ['1', '2', '3', '4', '5'] : ['X', 'A', 'B', 'C', 'D'];
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.font = 'bold 11px monospace';
        pts.forEach((pt, idx) => {
          ctx.fillStyle = d.color;
          ctx.fillText(labels[idx] || String(idx + 1), pt.x - 4, pt.y - 6);
        });
        break;
      }
      case 'BRUSH':
      case 'HIGHLIGHTER': {
        if (d.tool === 'HIGHLIGHTER') ctx.globalAlpha = 0.35;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        break;
      }
      case 'TEXT':
      case 'CALLOUT': {
        if (d.tool === 'CALLOUT' && pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
        const label = d.text || 'Note';
        const anchor = d.tool === 'CALLOUT' ? p1 : p0;
        ctx.font = 'bold 11px sans-serif';
        const w = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(9, 13, 20, 0.9)';
        ctx.fillRect(anchor.x, anchor.y - 18, w, 20);
        ctx.strokeRect(anchor.x, anchor.y - 18, w, 20);
        ctx.fillStyle = d.color;
        ctx.fillText(label, anchor.x + 6, anchor.y - 4);
        break;
      }
      case 'PRICE_RANGE':
      case 'DATE_RANGE': {
        const rx = Math.min(p0.x, p1.x);
        const ry = Math.min(p0.y, p1.y);
        const rw = Math.max(4, Math.abs(p1.x - p0.x));
        const rh = Math.max(4, Math.abs(p1.y - p0.y));
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        const delta = p1.price - p0.price;
        const pct = p0.price !== 0 ? (delta / p0.price) * 100 : 0;
        const barDiff = Math.abs(p1.index - p0.index);
        const msg =
          d.tool === 'PRICE_RANGE'
            ? `${delta >= 0 ? '+' : ''}${delta.toFixed(4)} (${pct.toFixed(2)}%)`
            : `${barDiff} bars`;
        ctx.fillStyle = '#090d14';
        ctx.fillRect(rx + 4, ry + 4, ctx.measureText(msg).width + 10, 16);
        ctx.fillStyle = d.color;
        ctx.font = 'bold 10px monospace';
        ctx.fillText(msg, rx + 8, ry + 15);
        break;
      }
      case 'LONG_POSITION':
      case 'SHORT_POSITION': {
        const isLong = d.tool === 'LONG_POSITION';
        const entryPrice = p0.price;
        const dist = Math.max(Math.abs(p1.price - p0.price), entryPrice * 0.0015);
        const targetPrice = d.extra?.targetPrice ?? (isLong ? entryPrice + dist * 2 : entryPrice - dist * 2);
        const stopPrice = d.extra?.stopPrice ?? (isLong ? entryPrice - dist : entryPrice + dist);
        const rr = Math.abs(targetPrice - entryPrice) / Math.max(1e-8, Math.abs(entryPrice - stopPrice));

        const xL = Math.min(p0.x, p1.x);
        const wBox = Math.max(95, Math.abs(p1.x - p0.x));
        const yEntry = getY(entryPrice);
        const yTp = getY(targetPrice);
        const ySl = getY(stopPrice);

        ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
        ctx.fillRect(xL, Math.min(yEntry, yTp), wBox, Math.abs(yTp - yEntry));
        ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.fillRect(xL, Math.min(yEntry, ySl), wBox, Math.abs(ySl - yEntry));

        ctx.strokeStyle = '#94a3b8';
        ctx.setLineDash?.([]);
        ctx.beginPath();
        ctx.moveTo(xL, yEntry);
        ctx.lineTo(xL + wBox, yEntry);
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(`${isLong ? 'LONG' : 'SHORT'} · R:R 1:${rr.toFixed(2)}`, xL + 6, yEntry - 4);
        break;
      }
      case 'FRVP_BOX': {
        const i1 = findIndexByTimestamp(p0.timestamp);
        const i2 = findIndexByTimestamp(p1.timestamp);
        const frvp = computeFixedRangeVolumeProfile(allCandles, i1, i2, 20);
        const rx = Math.min(p0.x, p1.x);
        const rw = Math.max(40, Math.abs(p1.x - p0.x));
        let maxVol = 1;
        frvp.buckets.forEach((b) => {
          if (b.totalVolume > maxVol) maxVol = b.totalVolume;
        });
        frvp.buckets.forEach((b) => {
          const yt = getY(b.priceMax);
          const yb = getY(b.priceMin);
          const bh = Math.max(2, Math.abs(yb - yt));
          const bw = (b.totalVolume / maxVol) * rw * 0.85;
          ctx.fillStyle = b.isPOC ? 'rgba(245, 158, 11, 0.65)' : 'rgba(56, 189, 248, 0.28)';
          ctx.fillRect(rx, yt, bw, bh);
        });
        if (frvp.pocPrice !== null) {
          const yPoc = getY(frvp.pocPrice);
          ctx.strokeStyle = '#f59e0b';
          ctx.beginPath();
          ctx.moveTo(rx, yPoc);
          ctx.lineTo(rx + rw, yPoc);
          ctx.stroke();
        }
        break;
      }
      case 'ANCHORED_VWAP': {
        const avwap = computeAnchoredVWAP(allCandles, p0.timestamp);
        ctx.beginPath();
        let started = false;
        allCandles.forEach((c, idx) => {
          const val = avwap[idx];
          if (val !== null && idx >= helpers.startIndex && idx <= helpers.endIndex) {
            const x = getXForTimestamp(c.timestamp, idx);
            const y = getY(val);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
        break;
      }
    }

    // Draw anchor handles if selected
    if (isSelected) {
      ctx.setLineDash([]);
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#090d14';
      ctx.lineWidth = 1.5;
      pts.forEach((pt) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    ctx.restore();
  }
}

export function hitTestDrawing(
  drawings: DrawingObject[],
  x: number,
  y: number,
  helpers: CanvasCoordHelpers
): { drawingId: string; pointIndex: number | 'body' } | null {
  const threshold = 9;
  for (let idx = drawings.length - 1; idx >= 0; idx--) {
    const d = drawings[idx];
    if (!d.visible) continue;
    const pts = d.points.map((p) => ({
      x: helpers.getXForTimestamp(p.timestamp, p.index),
      y: helpers.getY(p.price),
    }));

    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(x - pts[i].x, y - pts[i].y) <= threshold) {
        return { drawingId: d.id, pointIndex: i };
      }
    }

    if (d.tool === 'HORIZONTAL_LINE' && pts[0] && Math.abs(y - pts[0].y) <= threshold) {
      return { drawingId: d.id, pointIndex: 'body' };
    }
    if (d.tool === 'VERTICAL_LINE' && pts[0] && Math.abs(x - pts[0].x) <= threshold) {
      return { drawingId: d.id, pointIndex: 'body' };
    }

    if (pts.length >= 2) {
      const minX = Math.min(...pts.map((p) => p.x)) - 6;
      const maxX = Math.max(...pts.map((p) => p.x)) + 6;
      const minY = Math.min(...pts.map((p) => p.y)) - 6;
      const maxY = Math.max(...pts.map((p) => p.y)) + 6;
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
        return { drawingId: d.id, pointIndex: 'body' };
      }
    }
  }
  return null;
}
