// Non-cryptographic 53-bit hash (cyrb53). Chained per candle so the order of candles matters.
export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function hashCandles(
  candles: { timestamp: number; open: number; high: number; low: number; close: number; volume?: number }[]
): number {
  let h = 0;
  for (const c of candles) {
    h = cyrb53(`${c.timestamp}|${c.open}|${c.high}|${c.low}|${c.close}|${c.volume ?? 0}`, h % 4294967296);
  }
  return h;
}
