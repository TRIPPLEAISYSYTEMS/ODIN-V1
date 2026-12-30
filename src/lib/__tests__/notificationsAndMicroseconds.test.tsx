// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  formatMicrosDateUTC,
  formatMicrosIso,
  formatMicrosTimeUTC,
  nowMicrosIso,
} from '../time/microseconds';
import { playNotificationChime } from '../soundAlert';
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

    fireEvent.click(screen.getByRole('button', { name: '10s' }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ popupDurationSec: 10 })
    );

    fireEvent.change(screen.getByLabelText(/Global notification sound tone/i), {
      target: { value: 'pulse' },
    });
    fireEvent.change(screen.getByLabelText(/Global notification sound volume/i), {
      target: { value: '45' },
    });
    fireEvent.change(screen.getByLabelText(/Critical alert duration seconds/i), {
      target: { value: '8' },
    });
    fireEvent.change(screen.getByLabelText(/Max visible popup notifications/i), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText(/Scout sound tone/i), {
      target: { value: 'urgent' },
    });
    fireEvent.change(screen.getByLabelText(/Scout sound volume/i), {
      target: { value: '80' },
    });
    fireEvent.change(screen.getByLabelText(/Minimum Scout setup grade/i), {
      target: { value: 'A+' },
    });
    fireEvent.click(screen.getByLabelText(/Enable Scout notifications/i));
    fireEvent.click(screen.getByLabelText(/New Scout Setups/i));
    fireEvent.click(screen.getByLabelText(/Show popup toasts/i));
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: /Send Test Notification/i }));
    expect(onTriggerTest).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'SESSION' })
    );

    fireEvent.click(screen.getByLabelText(/Enable notifications$/i));
    fireEvent.click(screen.getByLabelText(/Enable notification sound chimes/i));
    fireEvent.click(screen.getByLabelText(/Enable browser push notifications/i));
    fireEvent.click(screen.getByLabelText(/Scout Browser Push/i));
    fireEvent.click(screen.getByLabelText(/Trade Lifecycle & Outcomes/i));
  });
});

describe('Microsecond edge cases & soundAlert engine', () => {
  it('handles Date, timezone offsets, fallbacks, and UTC date extraction', () => {
    const dt = new Date(Date.UTC(2026, 11, 30, 8, 5, 6, 7));
    expect(formatMicrosIso(dt)).toBe('2026-12-30T08:05:06.007000Z');
    expect(formatMicrosDateUTC(dt)).toBe('2026-12-30');
    expect(formatMicrosIso('2026-12-30T11:05:06.123456+03:00')).toBe('2026-12-30T08:05:06.123456Z');
    expect(formatMicrosIso(null, '2026-01-01T00:00:00.000001Z')).toBe('2026-01-01T00:00:00.000001Z');
    expect(formatMicrosIso('not-a-date', '2026-01-01T00:00:00.000002Z')).toBe('2026-01-01T00:00:00.000002Z');
    expect(formatMicrosIso('Dec 30, 2026 UTC')).toMatch(/^2026-12-30T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect(formatMicrosIso(Number.NaN)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
  });

  it('plays all synthesized notification tones and skips audio at 0% volume', () => {
    const startMock = vi.fn();
    const stopMock = vi.fn();
    const closeMock = vi.fn(async () => {});
    const connectMock = vi.fn();
    const freqSetMock = vi.fn();
    const gainSetMock = vi.fn();
    const gainRampMock = vi.fn();

    class MockAudioContext {
      currentTime = 0;
      destination = {};
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: freqSetMock },
          connect: connectMock,
          start: startMock,
          stop: stopMock,
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: gainSetMock,
            exponentialRampToValueAtTime: gainRampMock,
          },
          connect: connectMock,
        };
      }
      close = closeMock;
    }

    const orig = (window as unknown as { AudioContext?: unknown }).AudioContext;
    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    try {
      playNotificationChime('info', { tone: 'chime', volume: 0 });
      expect(startMock).not.toHaveBeenCalled();

      playNotificationChime('info', { tone: 'soft', volume: 40 });
      playNotificationChime('info', { tone: 'pulse', volume: 50 });
      playNotificationChime('info', { tone: 'radar', volume: 65 });
      playNotificationChime('info', { tone: 'urgent', volume: 80 });
      playNotificationChime('critical', { tone: 'chime', volume: 70 });
      playNotificationChime('warning', { tone: 'chime', volume: 60 });
      playNotificationChime('success', { tone: 'chime', volume: 60 });
      playNotificationChime('info');

      expect(startMock).toHaveBeenCalled();
      expect(stopMock).toHaveBeenCalled();
      expect(connectMock).toHaveBeenCalled();
    } finally {
      (window as unknown as { AudioContext?: unknown }).AudioContext = orig;
    }
  });
});
