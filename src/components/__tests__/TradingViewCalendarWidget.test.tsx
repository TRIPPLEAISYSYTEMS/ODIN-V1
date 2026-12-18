// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { ConsentProvider } from '../../context/ConsentContext';
import { TradingViewCalendarWidget } from '../TradingViewCalendarWidget';

describe('TradingViewCalendarWidget', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('respects third-party embed consent and injects TradingView events script with filter toggles', async () => {
    const { container } = render(
      <ConsentProvider>
        <TradingViewCalendarWidget />
      </ConsentProvider>
    );

    // Paused before consent
    expect(screen.getByText(/TradingView Calendar Embed Paused/i)).toBeDefined();
    expect(container.querySelector('script')).toBeNull();

    // Enable third-party embeds
    fireEvent.click(screen.getByRole('button', { name: /Enable TradingView Calendar/i }));

    await waitFor(() => {
      const script = container.querySelector('script') as HTMLScriptElement | null;
      expect(script).not.toBeNull();
      expect(script?.src).toBe('https://s3.tradingview.com/external-embedding/embed-widget-events.js');
      const cfg = JSON.parse(script?.textContent || '{}');
      expect(cfg.importanceFilter).toBe('0,1');
      expect(cfg.colorTheme).toBe('dark');
    });

    // Switch to High only
    fireEvent.click(screen.getByRole('button', { name: /^High$/i }));
    await waitFor(() => {
      const script = container.querySelector('script') as HTMLScriptElement | null;
      const cfg = JSON.parse(script?.textContent || '{}');
      expect(cfg.importanceFilter).toBe('1');
    });

    // Switch to All events
    fireEvent.click(screen.getByRole('button', { name: /^All$/i }));
    await waitFor(() => {
      const script = container.querySelector('script') as HTMLScriptElement | null;
      const cfg = JSON.parse(script?.textContent || '{}');
      expect(cfg.importanceFilter).toBe('-1,0,1');
    });
  });
});
