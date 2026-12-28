import type { ScoutChartFocus } from '../../types/scout';
import { getPriceDecimalsForPair } from '../scout/scoutEngine';

function escapePineString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ')
    .slice(0, 96);
}

function fmtPrice(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  return value.toFixed(decimals);
}

function sanitizeTimeSpan(startTs: number | undefined, endTs: number | undefined, fallbackStart: number, fallbackEnd: number, minStepMs = 60_000): [number, number] {
  const left = Number.isFinite(startTs) && (startTs as number) > 0 ? Math.round(startTs as number) : Math.round(fallbackStart);
  let right = Number.isFinite(endTs) && (endTs as number) > 0 ? Math.round(endTs as number) : Math.round(fallbackEnd);
  if (right <= left) {
    right = left + minStepMs;
  }
  return [left, right];
}

function tfToMs(tf?: string): number {
  switch (tf) {
    case '1m': return 60_000;
    case '5m': return 5 * 60_000;
    case '15m': return 15 * 60_000;
    case '1h': return 60 * 60_000;
    case '4h': return 4 * 60 * 60_000;
    case '1D': return 24 * 60 * 60_000;
    default: return 15 * 60_000;
  }
}

function hexToPineColor(hex: string, fallback = '#38bdf8'): string {
  const trimmed = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return fallback;
}

/**
 * Generates a syntactically valid Pine Script v5 indicator that plots the exact
 * active ODIN Scout suggestion natively inside TradingView using xloc.bar_time:
 *   - Swing High / Swing Low anchors
 *   - Fib Retracement (strictly 0 grey, 0.5 green, 1 grey, solid thin 1px lines,
 *     Don't extend, dashed diagonal trendline, translucent green equilibrium fill)
 *   - HTF Premium / Discount zones
 *   - Pivot-Method Order Blocks (OB), FVGs, iFVGs, Supply & Demand zones
 *   - BOS / MSS horizontal lines
 *   - HH / HL / LH / LL swing markers
 *   - Nearby BSL / SSL Liquidity levels
 *   - Entry / Stop Loss / Take Profit trade plan lines + summary table
 */
export function generateScoutSetupPineScript(
  focus: ScoutChartFocus,
  options?: { decimals?: number }
): string {
  const refPrice =
    focus.htfSwingHigh?.price ??
    focus.swingHigh?.price ??
    focus.overlays.find((o) => o.kind === 'line')?.price;
  const decimals = options?.decimals ?? getPriceDecimalsForPair(focus.pair, refPrice);
  const stepMs = tfToMs(focus.timeframe);

  const nowFallback = Number.isFinite(focus.windowEndTs) && focus.windowEndTs > 0 ? focus.windowEndTs : focus.createdAt;
  const startFallback =
    Number.isFinite(focus.windowStartTs) && focus.windowStartTs > 0 && focus.windowStartTs < nowFallback
      ? focus.windowStartTs
      : nowFallback - stepMs * 60;
  const [winLeft, winRightRaw] = sanitizeTimeSpan(startFallback, nowFallback, startFallback, nowFallback, stepMs);
  const winRight = winRightRaw + stepMs * 8;

  const stratKeys = Array.isArray(focus.strategyIndicatorKeys)
    ? new Set(focus.strategyIndicatorKeys)
    : null;
  const defFib = stratKeys ? stratKeys.has('fib_pd') : true;
  const defLiq = stratKeys ? stratKeys.has('liquidity') : true;
  const defFvg = stratKeys ? stratKeys.has('fvg') : true;
  const defIfvg = stratKeys ? stratKeys.has('ifvg') : true;
  const defOb = stratKeys ? stratKeys.has('ob') : true;
  const defSz = stratKeys ? stratKeys.has('sz') : true;
  const defDz = stratKeys ? stratKeys.has('dz') : true;
  const defEmas = stratKeys ? (stratKeys.has('ema_20') || stratKeys.has('ema_50')) : false;

  const title = escapePineString(`ODIN Scout · ${focus.pair} ${focus.timeframe} (${focus.direction})`);
  const lines: string[] = [
    '//@version=5',
    `indicator("${title}", shorttitle="ODIN ${escapePineString(focus.pair)}", overlay=true, max_boxes_count=200, max_lines_count=200, max_labels_count=200)`,
    '',
    '// === Display Toggles ===',
    `showFib       = input.bool(${defFib},  "Show Fib Retracement (0 / 0.5 / 1)")`,
    `showHtfZones  = input.bool(${defFib},  "Show HTF Premium & Discount Zones")`,
    `showLiquidity = input.bool(${defLiq},  "Show Nearby Liquidity (BSL / SSL)")`,
    `showFvgs      = input.bool(${defFvg},  "Show Fair Value Gap (FVG) Boxes")`,
    `showIfvgs     = input.bool(${defIfvg}, "Show Inverse FVG (iFVG) Boxes")`,
    `showObs       = input.bool(${defOb},   "Show Pivot Order Blocks (OB)")`,
    `showSz        = input.bool(${defSz},   "Show Supply Zones (SZ)")`,
    `showDz        = input.bool(${defDz},   "Show Demand Zones (DZ)")`,
    'showStructure = input.bool(false, "Show BOS / MSS & HH/HL/LH/LL Swings")',
    'showPlan      = input.bool(true,  "Show Entry / SL / TP Levels")',
    `showEmas      = input.bool(${defEmas}, "Show EMA 20 / 50")`,
    '',
    '// === Optional Trend EMAs (disabled by default for ICT/SMC) ===',
    'ema20 = ta.ema(close, 20)',
    'ema50 = ta.ema(close, 50)',
    'plot(showEmas ? ema20 : na, "EMA 20", color=color.new(#f59e0b, 0), linewidth=1)',
    'plot(showEmas ? ema50 : na, "EMA 50", color=color.new(#38bdf8, 0), linewidth=1)',
    '',
    'if barstate.islast',
  ];

  const emit = (statement: string) => lines.push(`    ${statement}`);

  // 1. Swing High / Low + Fib Retracement (exact TradingView preferences)
  const fibHigh = focus.htfSwingHigh ?? focus.swingHigh;
  const fibLow = focus.htfSwingLow ?? focus.swingLow;
  if (fibHigh && fibLow && fibHigh.price !== fibLow.price) {
    const highVal = Math.max(fibHigh.price, fibLow.price);
    const lowVal = Math.min(fibHigh.price, fibLow.price);
    const eqVal = (highVal + lowVal) / 2;
    const isBull = focus.direction === 'BULLISH';
    const anchor0Price = isBull ? highVal : lowVal;
    const anchor1Price = isBull ? lowVal : highVal;
    const [fibLeft, fibRight] = sanitizeTimeSpan(
      Math.min(fibHigh.timestamp, fibLow.timestamp),
      Math.max(fibHigh.timestamp, fibLow.timestamp),
      winLeft,
      winRightRaw,
      stepMs * 2
    );
    const anchor0Ts = isBull
      ? (fibHigh.timestamp === Math.min(fibHigh.timestamp, fibLow.timestamp) ? fibLeft : fibRight)
      : (fibLow.timestamp === Math.min(fibHigh.timestamp, fibLow.timestamp) ? fibLeft : fibRight);
    const anchor1Ts = anchor0Ts === fibLeft ? fibRight : fibLeft;

    emit('// --- Swing Anchors & Fib Retracement (0 / 0.5 / 1, Don\'t extend) ---');
    emit('if showFib');
    lines.push(
      `        box.new(${fibLeft}, ${fmtPrice(highVal, decimals)}, ${fibRight}, ${fmtPrice(lowVal, decimals)}, xloc=xloc.bar_time, border_color=color.new(#22c55e, 100), bgcolor=color.new(#22c55e, 91))`,
      `        line.new(${anchor0Ts}, ${fmtPrice(anchor0Price, decimals)}, ${anchor1Ts}, ${fmtPrice(anchor1Price, decimals)}, xloc=xloc.bar_time, color=#94a3b8, style=line.style_dashed, width=1)`,
      `        line.new(${fibLeft}, ${fmtPrice(anchor0Price, decimals)}, ${fibRight}, ${fmtPrice(anchor0Price, decimals)}, xloc=xloc.bar_time, color=#94a3b8, style=line.style_solid, width=1)`,
      `        line.new(${fibLeft}, ${fmtPrice(eqVal, decimals)}, ${fibRight}, ${fmtPrice(eqVal, decimals)}, xloc=xloc.bar_time, color=#22c55e, style=line.style_solid, width=1)`,
      `        line.new(${fibLeft}, ${fmtPrice(anchor1Price, decimals)}, ${fibRight}, ${fmtPrice(anchor1Price, decimals)}, xloc=xloc.bar_time, color=#94a3b8, style=line.style_solid, width=1)`,
      `        label.new(${fibLeft}, ${fmtPrice(anchor0Price, decimals)}, "0 (${fmtPrice(anchor0Price, decimals)})", xloc=xloc.bar_time, style=label.style_none, textcolor=#cbd5e1, size=size.tiny)`,
      `        label.new(${fibLeft}, ${fmtPrice(eqVal, decimals)}, "0.5 (${fmtPrice(eqVal, decimals)})", xloc=xloc.bar_time, style=label.style_none, textcolor=#22c55e, size=size.tiny)`,
      `        label.new(${fibLeft}, ${fmtPrice(anchor1Price, decimals)}, "1 (${fmtPrice(anchor1Price, decimals)})", xloc=xloc.bar_time, style=label.style_none, textcolor=#cbd5e1, size=size.tiny)`
    );
  }

  // 2. Categorized Zone Boxes
  const htfZones = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'zone' }> => o.kind === 'zone' && o.category === 'HTF_ZONE');
  const obs = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'zone' }> => o.kind === 'zone' && o.category === 'OB').slice(0, 6);
  const fvgs = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'zone' }> => o.kind === 'zone' && o.category === 'FVG').slice(0, 6);
  const ifvgs = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'zone' }> => o.kind === 'zone' && o.category === 'IFVG').slice(0, 6);
  const szs = focus.overlays
    .filter((o): o is Extract<typeof o, { kind: 'zone' }> => o.kind === 'zone' && o.category === 'SUPPLY_DEMAND' && /supply/i.test(o.label))
    .slice(0, 4);
  const dzs = focus.overlays
    .filter((o): o is Extract<typeof o, { kind: 'zone' }> => o.kind === 'zone' && o.category === 'SUPPLY_DEMAND' && !/supply/i.test(o.label))
    .slice(0, 4);

  const emitZones = (guard: string, items: typeof htfZones, transp: number) => {
    if (items.length === 0) return;
    emit(`if ${guard}`);
    for (const z of items) {
      const [zLeft, zRight] = sanitizeTimeSpan(z.startTs, Math.max(z.endTs, winRight), winLeft, winRight, stepMs * 2);
      const col = hexToPineColor(z.color, '#38bdf8');
      const top = Math.max(z.top, z.bottom);
      const bot = Math.min(z.top, z.bottom);
      const lbl = escapePineString(z.label);
      lines.push(
        `        box.new(${zLeft}, ${fmtPrice(top, decimals)}, ${zRight}, ${fmtPrice(bot, decimals)}, xloc=xloc.bar_time, border_color=color.new(${col}, 20), border_width=1, bgcolor=color.new(${col}, ${transp}), text="${lbl}", text_color=${col}, text_size=size.tiny, text_halign=text.align_right)`
      );
    }
  };

  emitZones('showHtfZones', htfZones, 92);
  emitZones('showObs', obs, 82);
  emitZones('showFvgs', fvgs, 84);
  emitZones('showIfvgs', ifvgs, 84);
  emitZones('showSz', szs, 86);
  emitZones('showDz', dzs, 86);

  // 3. Structure Lines (BOS / MSS), Liquidity Lines, and Trade Plan Lines
  const bosMss = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'line' }> => o.kind === 'line' && (o.category === 'BOS' || o.category === 'MSS')).slice(0, 6);
  const liqLines = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'line' }> => o.kind === 'line' && o.category === 'LIQUIDITY').slice(0, 6);
  const planLines = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'line' }> => o.kind === 'line' && (o.category === 'PLAN' || o.id === 'ov-entry' || o.id === 'ov-sl' || o.id === 'ov-tp' || o.id === 'ov-exit'));
  const swingMarkers = focus.overlays.filter((o): o is Extract<typeof o, { kind: 'marker' }> => o.kind === 'marker' && (o.category === 'SWING' || /^(HH|HL|LH|LL|SH|SL)\b/.test(o.label))).slice(-10);

  if (bosMss.length > 0 || swingMarkers.length > 0) {
    emit('if showStructure');
    for (const ln of bosMss) {
      const [lLeft, lRight] = sanitizeTimeSpan(ln.startTs, Math.max(ln.endTs ?? winRight, winRight), winLeft, winRight, stepMs * 2);
      const col = hexToPineColor(ln.color, '#22d3ee');
      const style = ln.dashed ? 'line.style_dashed' : 'line.style_solid';
      lines.push(
        `        line.new(${lLeft}, ${fmtPrice(ln.price, decimals)}, ${lRight}, ${fmtPrice(ln.price, decimals)}, xloc=xloc.bar_time, color=${col}, style=${style}, width=1)`,
        `        label.new(${lRight}, ${fmtPrice(ln.price, decimals)}, "${escapePineString(ln.label)}", xloc=xloc.bar_time, style=label.style_label_left, color=color.new(${col}, 20), textcolor=color.white, size=size.tiny)`
      );
    }
    for (const sw of swingMarkers) {
      const col = hexToPineColor(sw.color, '#fbbf24');
      const style = sw.position === 'above' ? 'label.style_label_down' : 'label.style_label_up';
      const ts = Number.isFinite(sw.timestamp) && sw.timestamp > 0 ? Math.round(sw.timestamp) : winLeft;
      lines.push(
        `        label.new(${ts}, ${fmtPrice(sw.price, decimals)}, "${escapePineString(sw.label)}", xloc=xloc.bar_time, style=${style}, color=color.new(${col}, 20), textcolor=color.white, size=size.tiny)`
      );
    }
  }

  if (liqLines.length > 0) {
    emit('if showLiquidity');
    for (const ln of liqLines) {
      const [lLeft, lRight] = sanitizeTimeSpan(ln.startTs, Math.max(ln.endTs ?? winRight, winRight), winLeft, winRight, stepMs * 2);
      const col = hexToPineColor(ln.color, '#2dd4bf');
      lines.push(
        `        line.new(${lLeft}, ${fmtPrice(ln.price, decimals)}, ${lRight}, ${fmtPrice(ln.price, decimals)}, xloc=xloc.bar_time, color=${col}, style=line.style_dotted, width=1)`,
        `        label.new(${lRight}, ${fmtPrice(ln.price, decimals)}, "${escapePineString(ln.label)}", xloc=xloc.bar_time, style=label.style_label_left, color=color.new(${col}, 25), textcolor=color.white, size=size.tiny)`
      );
    }
  }

  if (planLines.length > 0) {
    emit('if showPlan');
    for (const ln of planLines) {
      const col = hexToPineColor(ln.color, '#f59e0b');
      lines.push(
        `        line.new(${winLeft}, ${fmtPrice(ln.price, decimals)}, ${winRight}, ${fmtPrice(ln.price, decimals)}, xloc=xloc.bar_time, color=${col}, style=line.style_solid, width=2)`,
        `        label.new(${winRight}, ${fmtPrice(ln.price, decimals)}, "${escapePineString(`${ln.label} ${fmtPrice(ln.price, decimals)}`)}", xloc=xloc.bar_time, style=label.style_label_left, color=${col}, textcolor=#0f172a, size=size.tiny)`
      );
    }
  }

  // 4. Compact Status Table
  lines.push(
    '    var table infoTbl = table.new(position.top_right, 2, 3, bgcolor=color.new(#0b0f17, 15), border_color=color.new(#f59e0b, 50), border_width=1)',
    `    table.cell(infoTbl, 0, 0, "ODIN SCOUT", text_color=#fbbf24, text_size=size.tiny)`,
    `    table.cell(infoTbl, 1, 0, "${escapePineString(`${focus.pair} · ${focus.timeframe}`)}", text_color=color.white, text_size=size.tiny)`,
    `    table.cell(infoTbl, 0, 1, "BIAS", text_color=#94a3b8, text_size=size.tiny)`,
    `    table.cell(infoTbl, 1, 1, "${escapePineString(focus.direction + (focus.entryZone ? ` (${focus.entryZone})` : ''))}", text_color=${focus.direction === 'BULLISH' ? '#22c55e' : '#f43f5e'}, text_size=size.tiny)`,
    `    table.cell(infoTbl, 0, 2, "SETUP", text_color=#94a3b8, text_size=size.tiny)`,
    `    table.cell(infoTbl, 1, 2, "${escapePineString(focus.primaryLabel)}", text_color=#e2e8f0, text_size=size.tiny)`,
    ''
  );

  return lines.join('\n');
}

/**
 * Generates a reusable, causal Pine Script v5 indicator that runs live on any
 * TradingView symbol and timeframe to auto-detect and draw ODIN's full SMC/ICT suite:
 *   - HH / HL / LH / LL swing structure & BOS / MSS
 *   - Pivot-method Bullish / Bearish Order Blocks (OB)
 *   - Fair Value Gaps (FVG) & Inverse FVGs (iFVG)
 *   - Nearby BSL / SSL Liquidity lines
 *   - HTF Premium / Discount zones
 *   - Fib Retracement (strictly 0 grey, 0.5 green, 1 grey, unextended, dashed trendline)
 *   - Optional EMA 20 / EMA 50 trend overlay
 */
export function generateOdinLiveSmcPineScript(): string {
  return [
    '//@version=5',
    'indicator("ODIN SMC Live Suite (OB · FVG · iFVG · BOS · Liq · Fib)", shorttitle="ODIN SMC Live", overlay=true, max_boxes_count=200, max_lines_count=200, max_labels_count=200)',
    '',
    '// === Inputs ===',
    'pivotLen      = input.int(3,     "Swing Pivot Length", minval=2, maxval=10)',
    'htfTf         = input.timeframe("240", "HTF Premium / Discount Timeframe")',
    'showStructure = input.bool(true, "Market Structure (HH / HL / LH / LL + BOS / MSS)")',
    'showObs       = input.bool(true, "Pivot Order Blocks (OB)")',
    'showFvgs      = input.bool(true, "Fair Value Gaps (FVG & iFVG)")',
    'showLiquidity = input.bool(true, "Nearby Liquidity (BSL / SSL)")',
    'showFib       = input.bool(true, "Fib Retracement (0 / 0.5 / 1, Don\'t extend)")',
    'showHtfPd     = input.bool(true, "HTF Premium / Discount Zones")',
    'showEmas      = input.bool(false, "EMA 20 & EMA 50")',
    '',
    '// === Trend EMAs ===',
    'plot(showEmas ? ta.ema(close, 20) : na, "EMA 20", color=#f59e0b, linewidth=1)',
    'plot(showEmas ? ta.ema(close, 50) : na, "EMA 50", color=#38bdf8, linewidth=1)',
    '',
    '// === Swing Pivots & HH / HL / LH / LL ===',
    'ph = ta.pivothigh(high, pivotLen, pivotLen)',
    'pl = ta.pivotlow(low, pivotLen, pivotLen)',
    '',
    'var float lastSwingHigh = na',
    'var int   lastSwingHighBar = na',
    'var float lastSwingLow  = na',
    'var int   lastSwingLowBar = na',
    'var int   trendDir = 0',
    '',
    'if not na(ph)',
    '    int pBar = bar_index - pivotLen',
    '    string tag = na(lastSwingHigh) ? "SH" : ph > lastSwingHigh ? "HH" : "LH"',
    '    if showStructure',
    '        label.new(pBar, ph, tag, style=label.style_label_down, color=color.new(ph > nz(lastSwingHigh, ph) ? #22c55e : #f43f5e, 20), textcolor=color.white, size=size.tiny)',
    '    if showLiquidity',
    '        line.new(pBar, ph, bar_index + 8, ph, color=color.new(#2dd4bf, 20), style=line.style_dotted, width=1)',
    '    lastSwingHigh := ph',
    '    lastSwingHighBar := pBar',
    '',
    'if not na(pl)',
    '    int pBar = bar_index - pivotLen',
    '    string tag = na(lastSwingLow) ? "SL" : pl > lastSwingLow ? "HL" : "LL"',
    '    if showStructure',
    '        label.new(pBar, pl, tag, style=label.style_label_up, color=color.new(pl > nz(lastSwingLow, pl) ? #22c55e : #f43f5e, 20), textcolor=color.white, size=size.tiny)',
    '    if showLiquidity',
    '        line.new(pBar, pl, bar_index + 8, pl, color=color.new(#38bdf8, 20), style=line.style_dotted, width=1)',
    '    lastSwingLow := pl',
    '    lastSwingLowBar := pBar',
    '',
    '// === BOS / MSS Detection ===',
    'bool bullBreak = not na(lastSwingHigh) and ta.crossover(close, lastSwingHigh)',
    'bool bearBreak = not na(lastSwingLow)  and ta.crossunder(close, lastSwingLow)',
    '',
    'if bullBreak',
    '    string lbl = trendDir == -1 ? "Bullish MSS" : "Bullish BOS"',
    '    if showStructure and not na(lastSwingHighBar)',
    '        line.new(lastSwingHighBar, lastSwingHigh, bar_index, lastSwingHigh, color=#22c55e, style=line.style_dashed, width=1)',
    '        label.new(bar_index, lastSwingHigh, lbl, style=label.style_label_left, color=color.new(#22c55e, 20), textcolor=color.white, size=size.tiny)',
    '    if showObs',
    '        // Nearest prior bearish candle becomes Bullish Pivot OB',
    '        for i = 1 to 10',
    '            if close[i] < open[i]',
    '                box.new(bar_index - i, high[i], bar_index + 20, low[i], border_color=#0ea5e9, bgcolor=color.new(#0ea5e9, 82), text="Bullish OB", text_color=#bae6fd, text_size=size.tiny)',
    '                break',
    '    trendDir := 1',
    '',
    'if bearBreak',
    '    string lbl = trendDir == 1 ? "Bearish MSS" : "Bearish BOS"',
    '    if showStructure and not na(lastSwingLowBar)',
    '        line.new(lastSwingLowBar, lastSwingLow, bar_index, lastSwingLow, color=#f43f5e, style=line.style_dashed, width=1)',
    '        label.new(bar_index, lastSwingLow, lbl, style=label.style_label_left, color=color.new(#f43f5e, 20), textcolor=color.white, size=size.tiny)',
    '    if showObs',
    '        for i = 1 to 10',
    '            if close[i] > open[i]',
    '                box.new(bar_index - i, high[i], bar_index + 20, low[i], border_color=#f97316, bgcolor=color.new(#f97316, 82), text="Bearish OB", text_color=#fed7aa, text_size=size.tiny)',
    '                break',
    '    trendDir := -1',
    '',
    '// === Fair Value Gaps (FVG) & Inverse FVG Tracking ===',
    'var box[] bullFvgs = array.new_box()',
    'var box[] bearFvgs = array.new_box()',
    '',
    'bool isBullFvg = low > high[2] and (low - high[2]) > ta.atr(14) * 0.2',
    'bool isBearFvg = high < low[2] and (low[2] - high) > ta.atr(14) * 0.2',
    '',
    'if showFvgs and isBullFvg',
    '    box b = box.new(bar_index - 2, low, bar_index + 16, high[2], border_color=color.new(#22c55e, 25), bgcolor=color.new(#22c55e, 86), text="Bullish FVG", text_color=#86efac, text_size=size.tiny)',
    '    array.push(bullFvgs, b)',
    '    if array.size(bullFvgs) > 12',
    '        box.delete(array.shift(bullFvgs))',
    '',
    'if showFvgs and isBearFvg',
    '    box b = box.new(bar_index - 2, low[2], bar_index + 16, high, border_color=color.new(#e879f9, 25), bgcolor=color.new(#e879f9, 86), text="Bearish FVG", text_color=#f5d0fe, text_size=size.tiny)',
    '    array.push(bearFvgs, b)',
    '    if array.size(bearFvgs) > 12',
    '        box.delete(array.shift(bearFvgs))',
    '',
    'if showFvgs and array.size(bullFvgs) > 0',
    '    for i = array.size(bullFvgs) - 1 to 0',
    '        box b = array.get(bullFvgs, i)',
    '        if close < box.get_bottom(b)',
    '            box.set_bgcolor(b, color.new(#a855f7, 84))',
    '            box.set_border_color(b, #a855f7)',
    '            box.set_text(b, "iFVG (Bear)")',
    '            box.set_right(b, bar_index + 10)',
    '            array.remove(bullFvgs, i)',
    '',
    'if showFvgs and array.size(bearFvgs) > 0',
    '    for i = array.size(bearFvgs) - 1 to 0',
    '        box b = array.get(bearFvgs, i)',
    '        if close > box.get_top(b)',
    '            box.set_bgcolor(b, color.new(#06b6d4, 84))',
    '            box.set_border_color(b, #06b6d4)',
    '            box.set_text(b, "iFVG (Bull)")',
    '            box.set_right(b, bar_index + 10)',
    '            array.remove(bearFvgs, i)',
    '',
    '// === HTF Swing High / Low + Fib Retracement (0 / 0.5 / 1) & Premium / Discount ===',
    'htfHi = request.security(syminfo.tickerid, htfTf, ta.highest(high, 24), lookahead=barmerge.lookahead_off)',
    'htfLo = request.security(syminfo.tickerid, htfTf, ta.lowest(low, 24), lookahead=barmerge.lookahead_off)',
    '',
    'var box   premBox = na',
    'var box   discBox = na',
    'var box   fibFill = na',
    'var line  fibTrend = na',
    'var line  fib0 = na',
    'var line  fib50 = na',
    'var line  fib1 = na',
    'var label fibL0 = na',
    'var label fibL50 = na',
    'var label fibL1 = na',
    '',
    'if barstate.islast and not na(htfHi) and not na(htfLo) and htfHi > htfLo',
    '    float eq = (htfHi + htfLo) * 0.5',
    '    int xL = math.max(0, bar_index - 60)',
    '    int xR = bar_index',
    '    box.delete(premBox), box.delete(discBox), box.delete(fibFill)',
    '    line.delete(fibTrend), line.delete(fib0), line.delete(fib50), line.delete(fib1)',
    '    label.delete(fibL0), label.delete(fibL50), label.delete(fibL1)',
    '    if showHtfPd',
    '        premBox := box.new(xL, htfHi, xR + 12, eq, border_color=color.new(#f43f5e, 60), bgcolor=color.new(#f43f5e, 93), text="HTF Premium", text_color=#fda4af, text_size=size.tiny, text_halign=text.align_right)',
    '        discBox := box.new(xL, eq, xR + 12, htfLo, border_color=color.new(#22c55e, 60), bgcolor=color.new(#22c55e, 93), text="HTF Discount", text_color=#86efac, text_size=size.tiny, text_halign=text.align_right)',
    '    if showFib',
    '        fibFill  := box.new(xL, htfHi, xR, htfLo, border_color=color.new(#22c55e, 100), bgcolor=color.new(#22c55e, 91))',
    '        fibTrend := line.new(xL, htfLo, xR, htfHi, color=#94a3b8, style=line.style_dashed, width=1)',
    '        fib0     := line.new(xL, htfHi, xR, htfHi, color=#94a3b8, style=line.style_solid, width=1)',
    '        fib50    := line.new(xL, eq,    xR, eq,    color=#22c55e, style=line.style_solid, width=1)',
    '        fib1     := line.new(xL, htfLo, xR, htfLo, color=#94a3b8, style=line.style_solid, width=1)',
    '        fibL0    := label.new(xL, htfHi, "0 (" + str.tostring(htfHi, format.mintick) + ")", style=label.style_none, textcolor=#cbd5e1, size=size.tiny)',
    '        fibL50   := label.new(xL, eq,    "0.5 (" + str.tostring(eq, format.mintick) + ")", style=label.style_none, textcolor=#22c55e, size=size.tiny)',
    '        fibL1    := label.new(xL, htfLo, "1 (" + str.tostring(htfLo, format.mintick) + ")", style=label.style_none, textcolor=#cbd5e1, size=size.tiny)',
    '',
  ].join('\n');
}
