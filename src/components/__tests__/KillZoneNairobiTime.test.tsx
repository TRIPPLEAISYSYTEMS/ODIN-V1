// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import {
  formatClockInTimezone,
  formatSessionWindowInTimezone,
  formatUtcHHMMInTimezone,
  NAIROBI_TIMEZONE,
} from '../../lib/tradingDay';
import { TradingProvider } from '../../context/TradingContext';
import { KillZoneBar } from '../KillZoneBar';

describe('Nairobi (EAT) Kill Zone Time Display', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('converts UTC session times and rollover hours cleanly into Nairobi (EAT)', () => {
    const ref = new Date('2026-12-18T16:47:35Z');
    expect(formatUtcHHMMInTimezone('06:00', NAIROBI_TIMEZONE, ref)).toBe('09:00');
    expect(formatUtcHHMMInTimezone('09:00', NAIROBI_TIMEZONE, ref)).toBe('12:00');
    expect(formatUtcHHMMInTimezone('00:00', NAIROBI_TIMEZONE, ref)).toBe('03:00');
    expect(formatUtcHHMMInTimezone('22:00', NAIROBI_TIMEZONE, ref)).toBe('01:00');
    expect(formatUtcHHMMInTimezone('21:00', NAIROBI_TIMEZONE, ref)).toBe('00:00');

    expect(formatSessionWindowInTimezone('06:00', '09:00', NAIROBI_TIMEZONE, ref)).toBe('09:00–12:00 EAT');
    expect(formatSessionWindowInTimezone('12:00', '15:00', NAIROBI_TIMEZONE, ref)).toBe('15:00–18:00 EAT');

    const clock = formatClockInTimezone(ref, NAIROBI_TIMEZONE);
    expect(clock.fullTimeStr).toBe('19:47:35');
    expect(clock.shortLabel).toBe('EAT');
  });

  it('renders Nairobi time, session window, and rollover in KillZoneBar without UTC', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T16:47:35Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );

    const { container } = render(
      <TradingProvider>
        <KillZoneBar />
      </TradingProvider>
    );

    expect(screen.getByText('Nairobi')).toBeDefined();
    expect(screen.getByText('19:47:35')).toBeDefined();
    expect(screen.getByText('09:00–12:00 EAT')).toBeDefined();
    expect(screen.getByText('Rollover 03:00 EAT')).toBeDefined();
    expect(container.textContent).not.toMatch(/\bUTC\b/);
  });
});
