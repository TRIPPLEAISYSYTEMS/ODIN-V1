// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  formatMicrosIso,
  formatMicrosTimeUTC,
  nowMicrosIso,
} from '../time/microseconds';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
  DEFAULT_USER_SETTINGS,
} from '../../types/trade';
import { hydrateSettingsWithDefaults } from '../settingsMigration';
import { exportBacktestTradesToCsv } from '../backtest/runExport';
import { generateStandaloneScoutMt5Bot } from '../mt5/scoutMt5BotGenerator';
import { NotificationsSettingsSection } from '../../components/settings/NotificationsSettingsSection';

afterEach(() => {
  cleanup();
});

describe('Microsecond UTC timestamps', () => {
  it('emits monotonic YYYY-MM-DDTHH:mm:ss.uuuuuuZ timestamps', () => {
    const a = nowMicrosIso();
    const b = nowMicrosIso();
    const isoMicrosRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
    expect(a).toMatch(isoMicrosRegex);
    expect(b).toMatch(isoMicrosRegex);
    expect(b > a).toBe(true);
  });

  it('normalizes epoch ms (including fractional ms) and ISO strings to 6 fractional digits', () => {
    expect(formatMicrosIso('2026-12-30T16:41:48Z')).toBe('2026-12-30T16:41:48.000000Z');
    expect(formatMicrosIso('2026-12-30T16:41:48.123456Z')).toBe('2026-12-30T16:41:48.123456Z');
    expect(formatMicrosIso(1798648908123.456)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.123456Z$/);
    expect(formatMicrosTimeUTC('2026-12-30T16:41:48.654321Z')).toBe('16:41:48.654321');
  });

  it('uses microsecond precision in backtest CSV exports and standalone MT5 bot CSV logger', () => {
    const csv = exportBacktestTradesToCsv([
      {
        id: 'bt-1',
        positionId: 'bt-pos-1',
        symbol: 'EUR/USD',
        direction: 'BUY',
        entryTime: Date.UTC(2026, 11, 30, 16, 41, 48, 123),
        exitTime: Date.UTC(2026, 11, 30, 17, 0, 0, 456),
        entryPrice: 1.1,
        exitPrice: 1.104,
        initialStopPrice: 1.098,
        stopLossPrice: 1.098,
        takeProfitPrice: 1.104,
        lots: 0.5,
        riskUSD: 100,
        grossPnlUSD: 200,
        costsUSD: 5,
        netPnlUSD: 195,
        realizedR: 1.95,
        maeR: -0.2,
        mfeR: 2.1,
        barsHeld: 8,
        exitReason: 'TAKE_PROFIT',
        sameBarAmbiguity: false,
        ruleTriggers: ['FVG'],
      },
    ]);
    expect(csv).toContain('2026-12-30T16:41:48.123000Z');
    expect(csv).toContain('2026-12-30T17:00:00.456000Z');

    const mq5 = generateStandaloneScoutMt5Bot();
    expect(mq5).toContain('FormatUtcMicros()');
    expect(mq5).toContain('TimeUTC_Micros');
    expect(mq5).toContain('GetMicrosecondCount()');
  });
});

describe('Notification defaults & Scout customization', () => {
  it('defaults popup auto-dismiss duration to 3 seconds with full Scout controls', () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES.popupDurationSec).toBe(3);
    expect(DEFAULT_NOTIFICATION_PREFERENCES.criticalDurationSec).toBe(3);
    expect(DEFAULT_NOTIFICATION_PREFERENCES.scout?.soundTone).toBe('radar');

    const hydrated = hydrateSettingsWithDefaults({
      ...DEFAULT_USER_SETTINGS,
      notificationPreferences: {
        enabled: true,
        browserPush: false,
        soundChime: true,
        popupDurationSec: 55, // clamped to 30
        soundVolume: 150, // clamped to 100
        categories: DEFAULT_NOTIFICATION_PREFERENCES.categories,
        scout: {
          ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
          popupDurationSec: 5,
          minGrade: 'A',
        },
      },
    });
    expect(hydrated.notificationPreferences?.popupDurationSec).toBe(30);
    expect(hydrated.notificationPreferences?.soundVolume).toBe(100);
    expect(hydrated.notificationPreferences?.scout?.popupDurationSec).toBe(5);
    expect(hydrated.notificationPreferences?.scout?.minGrade).toBe('A');
  });

  it('renders customizable global & Scout controls and triggers test alerts', () => {
    const onChange = vi.fn();
    const onTriggerTest = vi.fn();
    render(
      <NotificationsSettingsSection
        prefs={DEFAULT_NOTIFICATION_PREFERENCES}
        browserPushPermission="default"
        onChange={onChange}
        onRequestBrowserPermission={vi.fn(async () => {})}
        onTriggerTest={onTriggerTest}
      />
    );

    expect(screen.getByText(/Scout Notifications \(Customizable\)/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /3s default/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Test Scout Alert/i }));
    expect(onTriggerTest).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'SCOUT', scoutEvent: 'NEW_SETUP' })
    );

    fireEvent.change(screen.getByLabelText(/Scout popup duration/i), {
      target: { value: '5' },
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        scout: expect.objectContaining({ popupDurationSec: 5 }),
      })
    );
  });
});
