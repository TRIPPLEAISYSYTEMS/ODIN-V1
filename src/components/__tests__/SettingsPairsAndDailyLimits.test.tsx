// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TradingProvider } from '../../context/TradingContext';
import { SettingsPanel } from '../SettingsPanel';
import { KillZoneBar } from '../KillZoneBar';

describe('Settings Watchlist Pair Add & Editable Daily Limits', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('adds typed custom pair to watchlist via Add Pair button and via Save & Apply Preferences', async () => {
    render(
      <TradingProvider>
        <SettingsPanel mode="page" />
      </TradingProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Currency Pairs/i }));
    const input = screen.getByLabelText(/Add Custom Pair/i) as HTMLInputElement;

    fireEvent.change(input, { target: { value: 'gbpjpy' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add Pair$/i }));

    expect(await screen.findByText('GBP/JPY')).toBeDefined();
    expect(screen.getByRole('status').textContent).toMatch(/Added GBP\/JPY/i);
    expect(input.value).toBe('');

    // Typing a pair and clicking the bottom Save & Apply button also adds it instead of dropping it
    fireEvent.change(input, { target: { value: 'BTC/USD' } });
    fireEvent.click(screen.getByRole('button', { name: /Save & Apply Preferences/i }));

    await waitFor(() => {
      expect(screen.getByText('BTC/USD')).toBeDefined();
    });
    expect(input.value).toBe('');
  });

  it('allows clearing and retyping Max Daily Losses and Trades without snapping back, and propagates to KillZoneBar', async () => {
    render(
      <TradingProvider>
        <KillZoneBar />
        <SettingsPanel mode="page" />
      </TradingProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Risk Rules & Trade Plan/i }));

    const lossesInput = screen.getByLabelText(/Max Daily Losses Cap/i) as HTMLInputElement;
    const tradesInput = screen.getByLabelText(/Max Daily Trades Cap/i) as HTMLInputElement;

    // Backspacing to empty must NOT snap back to 3 / 5
    fireEvent.change(lossesInput, { target: { value: '' } });
    expect(lossesInput.value).toBe('');
    fireEvent.change(lossesInput, { target: { value: '6' } });
    expect(lossesInput.value).toBe('6');

    fireEvent.change(tradesInput, { target: { value: '' } });
    expect(tradesInput.value).toBe('');
    fireEvent.change(tradesInput, { target: { value: '12' } });
    expect(tradesInput.value).toBe('12');

    await waitFor(() => {
      expect(screen.getByText('6 Losses / 12 Trades')).toBeDefined();
      expect(screen.getByText('0/12 Trades')).toBeDefined();
      expect(screen.getByText('0/6 Losses')).toBeDefined();
    });
  });
});
