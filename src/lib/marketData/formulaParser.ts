import { Candle } from '../../types/charting';

type Token =
  | { type: 'NUMBER'; value: number }
  | { type: 'SYMBOL'; value: string }
  | { type: 'OP'; value: '+' | '-' | '*' | '/' }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' };

type AstNode =
  | { kind: 'NUMBER'; value: number }
  | { kind: 'SYMBOL'; symbol: string }
  | { kind: 'UNARY'; op: '+' | '-'; operand: AstNode }
  | { kind: 'BINARY'; op: '+' | '-' | '*' | '/'; left: AstNode; right: AstNode };

const SLASH_SYMBOL_RE = /^[A-Za-z0-9]{2,5}\/[A-Za-z0-9]{2,4}(?![A-Za-z0-9])/;
const BARE_SYMBOL_RE = /^[A-Za-z][A-Za-z0-9_-]{1,15}/;

/**
 * Normalizes a ticker symbol token by removing whitespace.
 */
function normalizeSymbolToken(sym: string): string {
  return sym.trim().toUpperCase();
}

/**
 * Tokenizes a spread/formula expression (e.g. "EUR/USD*GBP/USD", "2*XAU/USD - XAG/USD", "(BTCUSD/ETHUSD)")
 * Safe deterministic tokenizer without eval or dynamic code execution.
 */
export function tokenizeSpreadExpression(expression: string): Token[] {
  const input = (expression || '').trim();
  if (!input) {
    throw new Error('Formula expression cannot be empty.');
  }
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i++;
      continue;
    }

    // Number literal
    if (/[0-9.]/.test(ch)) {
      const rest = input.slice(i);
      const numMatch = /^(?:\d+\.?\d*|\.\d+)/.exec(rest);
      if (!numMatch) {
        throw new Error(`Invalid number near index ${i}`);
      }
      tokens.push({ type: 'NUMBER', value: parseFloat(numMatch[0]) });
      i += numMatch[0].length;
      continue;
    }

    // Symbol or operator
    const prevToken = tokens[tokens.length - 1];
    const expectsOperand =
      !prevToken || prevToken.type === 'OP' || prevToken.type === 'LPAREN';

    if (expectsOperand && /[A-Za-z]/.test(ch)) {
      const rest = input.slice(i);
      // Prefer slash pair like EUR/USD or XAU/USD when starting an operand
      const slashMatch = SLASH_SYMBOL_RE.exec(rest);
      if (slashMatch) {
        // Check what follows the slash pair — if it's an operator/paren/end, consume the whole EUR/USD symbol.
        // Note: "EUR/USD/GBP/USD" -> first is EUR/USD, followed by '/' op, then GBP/USD!
        tokens.push({ type: 'SYMBOL', value: normalizeSymbolToken(slashMatch[0]) });
        i += slashMatch[0].length;
        continue;
      }
      const bareMatch = BARE_SYMBOL_RE.exec(rest);
      if (bareMatch) {
        tokens.push({ type: 'SYMBOL', value: normalizeSymbolToken(bareMatch[0]) });
        i += bareMatch[0].length;
        continue;
      }
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    // Bare symbol after unary or edge cases
    if (/[A-Za-z]/.test(ch)) {
      const rest = input.slice(i);
      const slashMatch = SLASH_SYMBOL_RE.exec(rest);
      if (slashMatch) {
        tokens.push({ type: 'SYMBOL', value: normalizeSymbolToken(slashMatch[0]) });
        i += slashMatch[0].length;
        continue;
      }
      const bareMatch = BARE_SYMBOL_RE.exec(rest);
      if (bareMatch) {
        tokens.push({ type: 'SYMBOL', value: normalizeSymbolToken(bareMatch[0]) });
        i += bareMatch[0].length;
        continue;
      }
    }

    throw new Error(`Unexpected character "${ch}" in formula at position ${i + 1}`);
  }

  return tokens;
}

export function parseSpreadExpression(expression: string): AstNode {
  const tokens = tokenizeSpreadExpression(expression);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): AstNode {
    let left = parseTerm();
    while (peek()?.type === 'OP' && (peek() as any).value in { '+': 1, '-': 1 }) {
      const op = (consume() as { type: 'OP'; value: '+' | '-' }).value;
      const right = parseTerm();
      left = { kind: 'BINARY', op, left, right };
    }
    return left;
  }

  function parseTerm(): AstNode {
    let left = parseUnary();
    while (peek()?.type === 'OP' && (peek() as any).value in { '*': 1, '/': 1 }) {
      const op = (consume() as { type: 'OP'; value: '*' | '/' }).value;
      const right = parseUnary();
      left = { kind: 'BINARY', op, left, right };
    }
    return left;
  }

  function parseUnary(): AstNode {
    const tok = peek();
    if (tok?.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
      consume();
      return { kind: 'UNARY', op: tok.value, operand: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary(): AstNode {
    const tok = peek();
    if (!tok) {
      throw new Error('Unexpected end of formula expression.');
    }
    if (tok.type === 'NUMBER') {
      consume();
      return { kind: 'NUMBER', value: tok.value };
    }
    if (tok.type === 'SYMBOL') {
      consume();
      return { kind: 'SYMBOL', symbol: tok.value };
    }
    if (tok.type === 'LPAREN') {
      consume();
      const inner = parseExpr();
      if (peek()?.type !== 'RPAREN') {
        throw new Error('Missing closing parenthesis in formula expression.');
      }
      consume();
      return inner;
    }
    throw new Error(`Unexpected token in formula expression.`);
  }

  const ast = parseExpr();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens in formula expression.');
  }
  return ast;
}

export function validateSpreadExpression(expression: string): { valid: boolean; error?: string } {
  try {
    parseSpreadExpression(expression);
    return { valid: true };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'Invalid formula expression.' };
  }
}

function collectSymbols(node: AstNode, set: Set<string>) {
  if (node.kind === 'SYMBOL') set.add(node.symbol);
  else if (node.kind === 'UNARY') collectSymbols(node.operand, set);
  else if (node.kind === 'BINARY') {
    collectSymbols(node.left, set);
    collectSymbols(node.right, set);
  }
}

export function extractFormulaSymbols(expression: string): string[] {
  const ast = parseSpreadExpression(expression);
  const set = new Set<string>();
  collectSymbols(ast, set);
  return Array.from(set);
}

function evalAst(node: AstNode, values: Record<string, number>): number {
  switch (node.kind) {
    case 'NUMBER':
      return node.value;
    case 'SYMBOL': {
      const v = values[node.symbol];
      return Number.isFinite(v) ? v : NaN;
    }
    case 'UNARY': {
      const v = evalAst(node.operand, values);
      return node.op === '-' ? -v : v;
    }
    case 'BINARY': {
      const l = evalAst(node.left, values);
      const r = evalAst(node.right, values);
      if (!Number.isFinite(l) || !Number.isFinite(r)) return NaN;
      if (node.op === '+') return l + r;
      if (node.op === '-') return l - r;
      if (node.op === '*') return l * r;
      if (node.op === '/') return r === 0 ? NaN : l / r;
      return NaN;
    }
  }
}

function lookupSeriesMap(
  candlesBySymbol: Record<string, Candle[]>
): Map<string, Candle[]> {
  const map = new Map<string, Candle[]>();
  for (const [k, arr] of Object.entries(candlesBySymbol)) {
    const upper = k.trim().toUpperCase();
    map.set(upper, arr);
    map.set(upper.replace('/', ''), arr);
  }
  return map;
}

/**
 * Evaluates a spread/formula expression over component symbol candles into synthetic OHLC candles.
 * Aligns timestamps across all component series using carry-forward of the latest bar at or before ts.
 */
export function computeFormulaCandles(
  expression: string,
  candlesBySymbol: Record<string, Candle[]>
): Candle[] {
  const ast = parseSpreadExpression(expression);
  const symbols = extractFormulaSymbols(expression);
  if (symbols.length === 0) return [];

  const seriesLookup = lookupSeriesMap(candlesBySymbol);
  const perSymbolMaps = new Map<string, Candle[]>();

  for (const sym of symbols) {
    const bars = seriesLookup.get(sym) || seriesLookup.get(sym.replace('/', ''));
    if (!bars || bars.length === 0) return [];
    const sorted = [...bars].sort((a, b) => a.timestamp - b.timestamp);
    perSymbolMaps.set(sym, sorted);
  }

  // Build sorted union of timestamps where all series have started
  const earliestCommonTs = Math.max(
    ...Array.from(perSymbolMaps.values()).map((arr) => arr[0].timestamp)
  );
  const tsSet = new Set<number>();
  for (const arr of perSymbolMaps.values()) {
    for (const bar of arr) {
      if (bar.timestamp >= earliestCommonTs) tsSet.add(bar.timestamp);
    }
  }
  const timestamps = Array.from(tsSet).sort((a, b) => a - b);
  if (timestamps.length === 0) return [];

  const pointers = new Map<string, number>();
  for (const sym of symbols) pointers.set(sym, 0);

  const out: Candle[] = [];
  for (const ts of timestamps) {
    const openMap: Record<string, number> = {};
    const highMap: Record<string, number> = {};
    const lowMap: Record<string, number> = {};
    const closeMap: Record<string, number> = {};
    let volSum = 0;
    let formattedTime = '';

    for (const sym of symbols) {
      const arr = perSymbolMaps.get(sym)!;
      let ptr = pointers.get(sym)!;
      while (ptr + 1 < arr.length && arr[ptr + 1].timestamp <= ts) {
        ptr++;
      }
      pointers.set(sym, ptr);
      const bar = arr[ptr];
      openMap[sym] = bar.open;
      highMap[sym] = bar.high;
      lowMap[sym] = bar.low;
      closeMap[sym] = bar.close;
      volSum += bar.volume || 0;
      if (!formattedTime) formattedTime = bar.formattedTime;
    }

    const o = evalAst(ast, openMap);
    const c = evalAst(ast, closeMap);
    const hCand = evalAst(ast, highMap);
    const lCand = evalAst(ast, lowMap);
    if (![o, c, hCand, lCand].every((v) => Number.isFinite(v))) continue;

    out.push({
      timestamp: ts,
      formattedTime: formattedTime || new Date(ts).toISOString().slice(5, 16).replace('T', ' '),
      open: Number(o.toFixed(6)),
      high: Number(Math.max(o, c, hCand, lCand).toFixed(6)),
      low: Number(Math.min(o, c, hCand, lCand).toFixed(6)),
      close: Number(c.toFixed(6)),
      volume: Math.round(volSum / symbols.length),
    });
  }

  return out;
}
