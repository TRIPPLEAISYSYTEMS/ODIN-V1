// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { UltimateChartCanvas } from '../UltimateChartCanvas';

describe('UltimateChartCanvas Real Market Data Behavior', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows unavailable banner when market data provider is unconfigured (never renders simulated candles)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'No market data provider configured.' }), { status: 501 }))
    );

    render(
      <UltimateChartCanvas
        id="pane-1"
        pair="XAU/USD"
        timeframe="15m"
        indicators={[]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Live Market Data Unavailable')).toBeDefined();
    });
    expect(screen.queryByText('SIMULATED DATA, NOT MARKET PRICES')).toBeNull();
    expect(screen.getByText('XAU/USD')).toBeDefined();
    expect(screen.getByText('15m')).toBeDefined();
  });
});
