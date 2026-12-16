import { Candle, CustomScriptDefinition } from '../../types/charting';
import { calculateSMA, calculateEMA, calculateWMA, calculateRSI, calculateATR } from './index';

export const STORAGE_KEY_CUSTOM_SCRIPTS = 'odin_custom_scripts_v1';

export const PRESET_CUSTOM_SCRIPTS: CustomScriptDefinition[] = [
  {
    id: 'preset-zlema-diff',
    name: 'EMA Momentum Spread',
    description: 'Plots difference between EMA(9) and EMA(21) momentum legs',
    formula: 'fast = ema(close, 9)\nslow = ema(close, 21)\nfast - slow',
    isSubPane: true,
    color: '#22d3ee',
    defaultPeriod: 14,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  },
  {
    id: 'preset-smoothed-rsi',
    name: 'Smoothed RSI (SMA of RSI)',
    description: 'Demonstrates indicator-on-indicator stacking in Pine-style script',
    formula: 'r = rsi(close, period)\nsma(r, 5)',
    isSubPane: true,
    color: '#f472b6',
    defaultPeriod: 14,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  },
  {
    id: 'preset-dynamic-mid',
    name: 'Volatility Envelope Midline',
    description: 'EMA(20) + 0.5 * ATR(14) upper dynamic threshold',
    formula: 'ema(hlc3, period) + 0.5 * atr(period)',
    isSubPane: false,
    color: '#a3e635',
    defaultPeriod: 20,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  },
];

export function loadCustomScripts(): CustomScriptDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_SCRIPTS);
    if (!raw) return PRESET_CUSTOM_SCRIPTS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {}
  return PRESET_CUSTOM_SCRIPTS;
}

export function saveCustomScripts(scripts: CustomScriptDefinition[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_CUSTOM_SCRIPTS, JSON.stringify(scripts));
  } catch {}
}

// =========================================================================
// Safe Sandboxed Vectorized Script Engine (Zero eval / Zero new Function)
// =========================================================================

type Tok =
  | { type: 'NUM'; value: number }
  | { type: 'ID'; value: string }
  | { type: 'OP'; value: string }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' }
  | { type: 'COMMA' }
  | { type: 'EQ' };

type ExprNode =
  | { kind: 'NUM'; value: number }
  | { kind: 'VAR'; name: string }
  | { kind: 'UNARY'; op: '+' | '-' | '!'; operand: ExprNode }
  | { kind: 'BIN'; op: string; left: ExprNode; right: ExprNode }
  | { kind: 'CALL'; fn: string; args: ExprNode[] };

function tokenizeLine(line: string): Tok[] {
  const s = line.trim();
  const toks: Tok[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (s.slice(i, i + 2) === '//') break;

    if (ch === '(') { toks.push({ type: 'LPAREN' }); i++; continue; }
    if (ch === ')') { toks.push({ type: 'RPAREN' }); i++; continue; }
    if (ch === ',') { toks.push({ type: 'COMMA' }); i++; continue; }

    const two = s.slice(i, i + 2);
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) {
      toks.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }

    if (ch === '=') {
      toks.push({ type: 'EQ' });
      i++;
      continue;
    }

    if (['+', '-', '*', '/', '>', '<', '!'].includes(ch)) {
      toks.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!m) throw new Error(`Invalid numeric literal near "${s.slice(i, i + 10)}"`);
      toks.push({ type: 'NUM', value: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      if (!m) throw new Error(`Invalid identifier near "${s.slice(i, i + 10)}"`);
      const id = m[0];
      if (id === 'and') toks.push({ type: 'OP', value: '&&' });
      else if (id === 'or') toks.push({ type: 'OP', value: '||' });
      else if (id === 'not') toks.push({ type: 'OP', value: '!' });
      else toks.push({ type: 'ID', value: id });
      i += id.length;
      continue;
    }

    throw new Error(`Unsupported character "${ch}" in custom script.`);
  }

  return toks;
}

function parseExpression(toks: Tok[]): ExprNode {
  let pos = 0;
  const peek = () => toks[pos];
  const next = () => toks[pos++];

  function parseOr(): ExprNode {
    let left = parseAnd();
    while (peek()?.type === 'OP' && (peek() as any).value === '||') {
      next();
      left = { kind: 'BIN', op: '||', left, right: parseAnd() };
    }
    return left;
  }

  function parseAnd(): ExprNode {
    let left = parseEq();
    while (peek()?.type === 'OP' && (peek() as any).value === '&&') {
      next();
      left = { kind: 'BIN', op: '&&', left, right: parseEq() };
    }
    return left;
  }

  function parseEq(): ExprNode {
    let left = parseCmp();
    while (peek()?.type === 'OP' && ['==', '!='].includes((peek() as any).value)) {
      const op = (next() as any).value;
      left = { kind: 'BIN', op, left, right: parseCmp() };
    }
    return left;
  }

  function parseCmp(): ExprNode {
    let left = parseAdd();
    while (peek()?.type === 'OP' && ['>', '<', '>=', '<='].includes((peek() as any).value)) {
      const op = (next() as any).value;
      left = { kind: 'BIN', op, left, right: parseAdd() };
    }
    return left;
  }

  function parseAdd(): ExprNode {
    let left = parseMul();
    while (peek()?.type === 'OP' && ['+', '-'].includes((peek() as any).value)) {
      const op = (next() as any).value;
      left = { kind: 'BIN', op, left, right: parseMul() };
    }
    return left;
  }

  function parseMul(): ExprNode {
    let left = parseUnary();
    while (peek()?.type === 'OP' && ['*', '/'].includes((peek() as any).value)) {
      const op = (next() as any).value;
      left = { kind: 'BIN', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary(): ExprNode {
    const t = peek();
    if (t?.type === 'OP' && (t.value === '+' || t.value === '-' || t.value === '!')) {
      next();
      return { kind: 'UNARY', op: t.value, operand: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary(): ExprNode {
    const t = peek();
    if (!t) throw new Error('Unexpected end of script expression.');

    if (t.type === 'NUM') {
      next();
      return { kind: 'NUM', value: t.value };
    }

    if (t.type === 'ID') {
      next();
      if (peek()?.type === 'LPAREN') {
        next();
        const args: ExprNode[] = [];
        if (peek()?.type !== 'RPAREN') {
          args.push(parseOr());
          while (peek()?.type === 'COMMA') {
            next();
            args.push(parseOr());
          }
        }
        if (peek()?.type !== 'RPAREN') {
          throw new Error(`Missing closing ")" after function ${t.value}`);
        }
        next();
        return { kind: 'CALL', fn: t.value.toLowerCase(), args };
      }
      return { kind: 'VAR', name: t.value };
    }

    if (t.type === 'LPAREN') {
      next();
      const inner = parseOr();
      if (peek()?.type !== 'RPAREN') {
        throw new Error('Missing closing parenthesis ")"');
      }
      next();
      return inner;
    }

    throw new Error(`Unexpected token in script expression.`);
  }

  const root = parseOr();
  if (pos < toks.length) {
    throw new Error('Unexpected trailing tokens in script line.');
  }
  return root;
}

type Series = (number | null)[];

function toNumArr(s: Series): { nums: number[]; validFrom: number } {
  const firstValid = s.findIndex((v) => v !== null && Number.isFinite(v));
  if (firstValid === -1) return { nums: [], validFrom: s.length };
  const nums: number[] = [];
  let last = 0;
  for (let i = firstValid; i < s.length; i++) {
    const v = s[i];
    if (v !== null && Number.isFinite(v)) last = v;
    nums.push(last);
  }
  return { nums, validFrom: firstValid };
}

function alignWithOffset(
  totalLen: number,
  validFrom: number,
  calc: (nums: number[]) => (number | null)[],
  src: Series
): Series {
  const { nums, validFrom: fv } = toNumArr(src);
  const out: Series = new Array(totalLen).fill(null);
  if (nums.length === 0) return out;
  const computed = calc(nums);
  for (let j = 0; j < computed.length; j++) {
    const targetIdx = (validFrom > fv ? validFrom : fv) + j;
    if (targetIdx < totalLen) out[targetIdx] = computed[j];
  }
  return out;
}

function scalarOrDefault(s: Series, fallback: number): number {
  for (let i = s.length - 1; i >= 0; i--) {
    const v = s[i];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return fallback;
}

function evalExprNode(
  node: ExprNode,
  candles: Candle[],
  env: Record<string, Series>
): Series {
  const n = candles.length;

  switch (node.kind) {
    case 'NUM':
      return new Array(n).fill(node.value);

    case 'VAR': {
      if (env[node.name]) return env[node.name];
      const lower = node.name.toLowerCase();
      if (env[lower]) return env[lower];
      throw new Error(`Unknown identifier "${node.name}" in custom script.`);
    }

    case 'UNARY': {
      const arr = evalExprNode(node.operand, candles, env);
      return arr.map((v) => {
        if (v === null) return null;
        if (node.op === '-') return -v;
        if (node.op === '!') return v === 0 ? 1 : 0;
        return v;
      });
    }

    case 'BIN': {
      const l = evalExprNode(node.left, candles, env);
      const r = evalExprNode(node.right, candles, env);
      return l.map((lv, i) => {
        const rv = r[i];
        if (lv === null || rv === null) return null;
        switch (node.op) {
          case '+': return lv + rv;
          case '-': return lv - rv;
          case '*': return lv * rv;
          case '/': return rv === 0 ? null : lv / rv;
          case '>': return lv > rv ? 1 : 0;
          case '<': return lv < rv ? 1 : 0;
          case '>=': return lv >= rv ? 1 : 0;
          case '<=': return lv <= rv ? 1 : 0;
          case '==': return lv === rv ? 1 : 0;
          case '!=': return lv !== rv ? 1 : 0;
          case '&&': return lv !== 0 && rv !== 0 ? 1 : 0;
          case '||': return lv !== 0 || rv !== 0 ? 1 : 0;
          default: return null;
        }
      });
    }

    case 'CALL': {
      const args = node.args.map((a) => evalExprNode(a, candles, env));
      const fn = node.fn;

      if (fn === 'sma' || fn === 'ema' || fn === 'wma' || fn === 'rsi') {
        const src = args[0] ?? env.close;
        const p = Math.max(1, Math.round(scalarOrDefault(args[1] ?? [14], 14)));
        return alignWithOffset(
          n,
          0,
          (nums) =>
            fn === 'sma'
              ? calculateSMA(nums, p)
              : fn === 'ema'
              ? calculateEMA(nums, p)
              : fn === 'wma'
              ? calculateWMA(nums, p)
              : calculateRSI(nums, p),
          src
        );
      }

      if (fn === 'atr') {
        const p = Math.max(1, Math.round(scalarOrDefault(args[0] ?? [14], 14)));
        return calculateATR(candles, p);
      }

      if (fn === 'stdev') {
        const src = args[0] ?? env.close;
        const p = Math.max(2, Math.round(scalarOrDefault(args[1] ?? [20], 20)));
        const out: Series = new Array(n).fill(null);
        for (let i = p - 1; i < n; i++) {
          let sum = 0;
          let ok = true;
          for (let j = i - p + 1; j <= i; j++) {
            const v = src[j];
            if (v === null) { ok = false; break; }
            sum += v;
          }
          if (!ok) continue;
          const mean = sum / p;
          let vSum = 0;
          for (let j = i - p + 1; j <= i; j++) {
            vSum += Math.pow((src[j] as number) - mean, 2);
          }
          out[i] = Math.sqrt(vSum / p);
        }
        return out;
      }

      if (fn === 'highest' || fn === 'lowest') {
        const src = args[0] ?? (fn === 'highest' ? env.high : env.low);
        const p = Math.max(1, Math.round(scalarOrDefault(args[1] ?? [14], 14)));
        const out: Series = new Array(n).fill(null);
        for (let i = p - 1; i < n; i++) {
          let ext = fn === 'highest' ? -Infinity : Infinity;
          let hasAny = false;
          for (let j = i - p + 1; j <= i; j++) {
            const v = src[j];
            if (v !== null) {
              hasAny = true;
              ext = fn === 'highest' ? Math.max(ext, v) : Math.min(ext, v);
            }
          }
          if (hasAny) out[i] = ext;
        }
        return out;
      }

      if (fn === 'change') {
        const src = args[0] ?? env.close;
        const len = Math.max(1, Math.round(scalarOrDefault(args[1] ?? [1], 1)));
        return src.map((v, i) =>
          i >= len && v !== null && src[i - len] !== null ? v - (src[i - len] as number) : null
        );
      }

      if (fn === 'crossover' || fn === 'crossunder' || fn === 'cross') {
        const a = args[0] ?? env.close;
        const b = args[1] ?? env.close;
        return a.map((av, i) => {
          if (i === 0 || av === null || b[i] === null || a[i - 1] === null || b[i - 1] === null) {
            return 0;
          }
          const prevA = a[i - 1] as number;
          const prevB = b[i - 1] as number;
          const curB = b[i] as number;
          const up = prevA <= prevB && av > curB;
          const dn = prevA >= prevB && av < curB;
          if (fn === 'crossover') return up ? 1 : 0;
          if (fn === 'crossunder') return dn ? 1 : 0;
          return up || dn ? 1 : 0;
        });
      }

      if (fn === 'iff') {
        const cond = args[0] ?? [];
        const tVal = args[1] ?? [];
        const fVal = args[2] ?? [];
        return candles.map((_, i) => (cond[i] ? (tVal[i] ?? null) : (fVal[i] ?? null)));
      }

      if (fn === 'abs') {
        return (args[0] ?? []).map((v) => (v === null ? null : Math.abs(v)));
      }
      if (fn === 'max') {
        const a = args[0] ?? [];
        const b = args[1] ?? [];
        return a.map((v, i) => (v !== null && b[i] !== null ? Math.max(v, b[i] as number) : null));
      }
      if (fn === 'min') {
        const a = args[0] ?? [];
        const b = args[1] ?? [];
        return a.map((v, i) => (v !== null && b[i] !== null ? Math.min(v, b[i] as number) : null));
      }
      if (fn === 'nz') {
        const a = args[0] ?? [];
        const rep = scalarOrDefault(args[1] ?? [0], 0);
        return a.map((v) => (v === null || !Number.isFinite(v) ? rep : v));
      }

      throw new Error(`Unsupported script function "${node.fn}()"`);
    }
  }
}

/**
 * Evaluates a user-authored declarative script formula cleanly over candles.
 * Supports multi-line variable bindings + final expression.
 */
export function evaluateCustomScript(
  formula: string,
  candles: Candle[],
  options: { period?: number; sourceSeries?: Series } = {}
): { series: (number | null)[]; error?: string } {
  if (candles.length === 0) return { series: [] };
  const lines = (formula || '')
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'));

  if (lines.length === 0) {
    return { series: new Array(candles.length).fill(null), error: 'Script cannot be empty.' };
  }

  const env: Record<string, Series> = {
    open: candles.map((c) => c.open),
    high: candles.map((c) => c.high),
    low: candles.map((c) => c.low),
    close: candles.map((c) => c.close),
    volume: candles.map((c) => c.volume || 0),
    hl2: candles.map((c) => (c.high + c.low) / 2),
    hlc3: candles.map((c) => (c.high + c.low + c.close) / 3),
    ohlc4: candles.map((c) => (c.open + c.high + c.low + c.close) / 4),
    bar_index: candles.map((_, i) => i),
    period: new Array(candles.length).fill(Math.max(1, options.period || 14)),
    source: options.sourceSeries ?? candles.map((c) => c.close),
  };

  try {
    let lastSeries: Series = new Array(candles.length).fill(null);
    for (const line of lines) {
      const toks = tokenizeLine(line);
      if (toks.length === 0) continue;

      if (toks.length >= 3 && toks[0].type === 'ID' && toks[1].type === 'EQ') {
        const varName = toks[0].value;
        const ast = parseExpression(toks.slice(2));
        lastSeries = evalExprNode(ast, candles, env);
        env[varName] = lastSeries;
      } else {
        const ast = parseExpression(toks);
        lastSeries = evalExprNode(ast, candles, env);
      }
    }
    return { series: lastSeries };
  } catch (err: any) {
    return {
      series: new Array(candles.length).fill(null),
      error: err?.message || 'Script evaluation error',
    };
  }
}
