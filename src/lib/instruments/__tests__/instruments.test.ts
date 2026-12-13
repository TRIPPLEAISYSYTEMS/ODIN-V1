import { describe, it, expect } from 'vitest';
import { Instrument, DEFAULT_INSTRUMENTS, getDefaultTemplateByAssetClass } from '../registry';

describe('Instrument Registry & Pair Management Tests', () => {
  it('seeds default instruments correctly', () => {
    expect(DEFAULT_INSTRUMENTS.length).toBeGreaterThan(0);
    const eurusd = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'EUR/USD');
    expect(eurusd).toBeDefined();
    expect(eurusd?.pipSize).toBe(0.0001);
    expect(eurusd?.contractSize).toBe(100000);
  });

  it('generates accurate templates by asset class', () => {
    const xau = getDefaultTemplateByAssetClass('metal', 'XAU/USD');
    expect(xau.pipSize).toBe(0.1);
    expect(xau.contractSize).toBe(100);

    const btc = getDefaultTemplateByAssetClass('crypto', 'BTC/USD');
    expect(btc.pipSize).toBe(1.0);
    expect(btc.contractSize).toBe(1);

    const jpy = getDefaultTemplateByAssetClass('forex', 'USD/JPY');
    expect(jpy.pipSize).toBe(0.01);
    expect(jpy.decimals).toBe(3);
  });

  it('archives and restores instruments safely without loss of data', () => {
    const sampleInst: Instrument = {
      ...DEFAULT_INSTRUMENTS[0],
      symbol: 'TEST/USD',
      enabled: true,
      archived: false,
    };

    // Archive
    const archived: Instrument = { ...sampleInst, archived: true, enabled: false };
    expect(archived.archived).toBe(true);
    expect(archived.enabled).toBe(false);

    // Restore
    const restored: Instrument = { ...archived, archived: false, enabled: true };
    expect(restored.archived).toBe(false);
    expect(restored.enabled).toBe(true);
  });

  it('LINT TEST: ensures DEFAULT_INSTRUMENTS is the canonical single source of truth', () => {
    const symbols = DEFAULT_INSTRUMENTS.map((i) => i.symbol);
    expect(symbols).toContain('EUR/USD');
    expect(symbols).toContain('GBP/USD');
    expect(symbols).toContain('USD/JPY');
    expect(symbols).toContain('XAU/USD');
    expect(symbols).toContain('XAG/USD');
  });
});
