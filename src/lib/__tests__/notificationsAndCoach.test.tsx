// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    configured: true,
    session: {
      user: {
        id: 'user-test-coach',
        email: 'coach@odin.test',
        user_metadata: { full_name: 'ODIN Trader' },
      },
      access_token: 'test-access-token',
    } as any,
  },
}));

vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() {
    return mockAuth.configured;
  },
  get supabase() {
    return mockAuth.configured
      ? {
          auth: {
            getSession: vi.fn(async () => ({ data: { session: mockAuth.session } })),
            onAuthStateChange: vi.fn(() => ({
              data: { subscription: { unsubscribe: vi.fn() } },
            })),
            signOut: vi.fn(async () => ({ error: null })),
          },
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(async () => ({ data: [], error: null })),
                single: vi.fn(async () => ({ data: null, error: { code: 'PGRST116' } })),
              })),
            })),
            upsert: vi.fn(async () => ({ error: null })),
          })),
        }
      : null;
  },
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({ configured: mockAuth.configured, url: 'https://proj.supabase.co' })),
  subscribeSupabaseConfig: vi.fn(() => () => {}),
}));

vi.mock('../../lib/db', () => ({
  getAllTradesFromIDB: vi.fn().mockResolvedValue([]),
  saveTradeToIDB: vi.fn().mockResolvedValue(undefined),
  saveTradesBatchToIDB: vi.fn().mockResolvedValue(undefined),
  deleteTradeFromIDB: vi.fn().mockResolvedValue(undefined),
  clearAllTradesFromIDB: vi.fn().mockResolvedValue(undefined),
  getAllAccountsFromIDB: vi.fn().mockResolvedValue([]),
  saveAccountToIDB: vi.fn().mockResolvedValue(undefined),
  saveAccountsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  getAllStrategiesFromIDB: vi.fn().mockResolvedValue([]),
  saveStrategyToIDB: vi.fn().mockResolvedValue(undefined),
  getAllInstrumentsFromIDB: vi.fn().mockResolvedValue([]),
  saveInstrumentsBatchToIDB: vi.fn().mockResolvedValue(undefined),
}));

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
  DEFAULT_PRE_TRADING_CHECKLIST,
  DEFAULT_USER_SETTINGS,
  Trade,
  UserSettings,
} from '../../types/trade';
import { playNotificationChime } from '../soundAlert';
import { analyzeCoachTelemetry, evaluateImmediateTiltWarning } from '../postTradeCoach';
import { hydrateSettingsWithDefaults, mergeUserSettingsPreservingFields } from '../settingsMigration';
import { settingsToDbRecord, dbRecordToSettings } from '../tradeMappers';
import { TradingProvider, useTrading } from '../../context/TradingContext';
import { Header } from '../../components/Header';
import { SettingsPanel } from '../../components/SettingsPanel';
import { QuickCommandModal } from '../../components/QuickCommandModal';
import { TradeModal } from '../../components/TradeModal';
import { AiPostTradeCoach } from '../../components/AiPostTradeCoach';

function makeIndexedDBStub() {
  return {
    open: () => {
      const req: any = {
        result: {
          objectStoreNames: { contains: () => true },
          transaction: () => ({
            objectStore: () => ({
              getAll: () => {
                const r: any = { result: [], onsuccess: null, onerror: null };
                setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                return r;
              },
              put: () => ({}),
              delete: () => ({}),
              clear: () => ({}),
            }),
            oncomplete: null,
          }),
        },
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      setTimeout(() => req.onsuccess && req.onsuccess(), 0);
      return req;
    },
  };
}

function makeSampleTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: `tr-${Math.random().toString(36).slice(2, 8)}`,
    accountId: 'acc-default',
    isBacktest: false,
    date: '2026-12-10',
    timeUTC: '08:00',
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.08,
    stopLossPrice: 1.078,
    takeProfitPrice: 1.084,
    riskPercentage: 1,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 2,
    status: 'WIN',
    realizedR: 2,
    pnlUSD: 1000,
    rules: {
      notRangingAlignedHTF: true,
      validPOI: true,
      volumeAndZoneConfirmation: true,
      liquiditySweep: true,
      mssConfirmed: true,
      inKillZone: true,
      noNewsBlackout: true,
      minRRMet: true,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    ruleComplianceScore: 10,
    screenshots: [],
    mindset: 'Calm & Objective',
    notes: 'Clean London sweep setup',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

describe('Notifications, AI Post-Trade Coach & Quick Command Workflow', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal('indexedDB', makeIndexedDBStub());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(async () => {
    vi.useRealTimers();
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('computes deterministic checklist expectancy edge, mindset tilt score, and post-loss decay accurately', () => {
    const reqAllChecked: Record<string, boolean> = {};
    const partialChecked: Record<string, boolean> = {};
    DEFAULT_PRE_TRADING_CHECKLIST.forEach((item, idx) => {
      reqAllChecked[item.id] = true;
      partialChecked[item.id] = idx === 0; // miss most required items
    });

    const trades: Trade[] = [
      makeSampleTrade({
        id: 't1',
        date: '2026-12-10',
        timeUTC: '08:00',
        status: 'WIN',
        realizedR: 2.5,
        mindset: 'Calm & Objective',
        ruleComplianceScore: 10,
        preTradingChecklist: reqAllChecked,
      }),
      makeSampleTrade({
        id: 't2',
        date: '2026-12-10',
        timeUTC: '09:30',
        status: 'WIN',
        realizedR: 2.0,
        mindset: 'Focused',
        ruleComplianceScore: 9,
        preTradingChecklist: reqAllChecked,
      }),
      makeSampleTrade({
        id: 't3',
        date: '2026-12-11',
        timeUTC: '08:15',
        status: 'LOSS',
        realizedR: -1.0,
        mindset: 'Calm & Objective',
        ruleComplianceScore: 8,
        preTradingChecklist: reqAllChecked,
      }),
      // Post-loss same-day rushed re-entry within 45 minutes with incomplete checklist
      makeSampleTrade({
        id: 't4',
        date: '2026-12-11',
        timeUTC: '09:00',
        status: 'LOSS',
        realizedR: -1.0,
        mindset: 'Revenge Bias',
        ruleComplianceScore: 4,
        preTradingChecklist: partialChecked,
      }),
      makeSampleTrade({
        id: 't5',
        date: '2026-12-11',
        timeUTC: '09:40',
        status: 'LOSS',
        realizedR: -1.0,
        mindset: 'FOMO / Rushed',
        ruleComplianceScore: 5,
        preTradingChecklist: partialChecked,
      }),
    ];

    const report = analyzeCoachTelemetry(trades, DEFAULT_PRE_TRADING_CHECKLIST);

    expect(report.totalClosedTrades).toBe(5);
    expect(report.fullChecklistStats.count).toBe(3);
    expect(report.incompleteChecklistStats.count).toBe(2);
    expect(report.checklistEdgeDeltaR).toBeGreaterThan(2.0);
    expect(report.postLossCluster.count).toBe(2);
    expect(report.postLossCluster.avgR).toBe(-1);
    expect(report.disciplineErosionScore).toBeGreaterThan(4);
    expect(report.tiltRiskScore).toBeGreaterThanOrEqual(60);
    expect(report.tiltStatus).toBe('TILT_WARNING');
    expect(report.signals.some((s) => s.id === 'sig-checklist-edge')).toBe(true);
    expect(report.signals.some((s) => s.id === 'sig-tilt-mindset')).toBe(true);

    const fomoWarning = evaluateImmediateTiltWarning(
      makeSampleTrade({ mindset: 'Revenge Bias', pair: 'XAU/USD' }),
      trades,
      DEFAULT_PRE_TRADING_CHECKLIST
    );
    expect(fomoWarning?.severity).toBe('critical');
    expect(fomoWarning?.title).toContain('Revenge Bias');

    const checklistGapWarning = evaluateImmediateTiltWarning(
      makeSampleTrade({ mindset: 'Calm & Objective', pair: 'GBP/USD', preTradingChecklist: partialChecked }),
      trades,
      DEFAULT_PRE_TRADING_CHECKLIST
    );
    expect(checklistGapWarning?.severity).toBe('warning');
    expect(checklistGapWarning?.title).toContain('Checklist Gap');
  });

  it('persists notificationPreferences (including 3s default, tones, volume & Scout settings) through migration and DB mappers', () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES.popupDurationSec).toBe(3);

    const customSettings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      notificationPreferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        soundChime: false,
        soundTone: 'urgent',
        soundVolume: 35,
        popupDurationSec: 6,
        criticalDurationSec: 10,
        maxVisibleToasts: 2,
        browserPush: true,
        scout: {
          ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
          popupEnabled: false,
          popupDurationSec: 8,
          soundEnabled: false,
          soundTone: 'pulse',
          browserPush: true,
          newSetups: true,
          batchAutoLog: false,
          outcomes: true,
          minGrade: 'A',
        },
        categories: {
          ...DEFAULT_NOTIFICATION_PREFERENCES.categories,
          killZone: false,
        },
      },
    };

    const hydrated = hydrateSettingsWithDefaults({ ...customSettings });
    expect(hydrated.notificationPreferences?.soundChime).toBe(false);
    expect(hydrated.notificationPreferences?.soundTone).toBe('urgent');
    expect(hydrated.notificationPreferences?.soundVolume).toBe(35);
    expect(hydrated.notificationPreferences?.popupDurationSec).toBe(6);
    expect(hydrated.notificationPreferences?.criticalDurationSec).toBe(10);
    expect(hydrated.notificationPreferences?.maxVisibleToasts).toBe(2);
    expect(hydrated.notificationPreferences?.browserPush).toBe(true);
    expect(hydrated.notificationPreferences?.scout?.popupEnabled).toBe(false);
    expect(hydrated.notificationPreferences?.scout?.popupDurationSec).toBe(8);
    expect(hydrated.notificationPreferences?.scout?.soundTone).toBe('pulse');
    expect(hydrated.notificationPreferences?.scout?.batchAutoLog).toBe(false);
    expect(hydrated.notificationPreferences?.scout?.outcomes).toBe(true);
    expect(hydrated.notificationPreferences?.scout?.minGrade).toBe('A');
    expect(hydrated.notificationPreferences?.categories.killZone).toBe(false);
    expect(hydrated.notificationPreferences?.categories.coachTilt).toBe(true);

    // Clamps out-of-range values safely
    const clamped = hydrateSettingsWithDefaults({
      ...DEFAULT_USER_SETTINGS,
      notificationPreferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        popupDurationSec: 99,
        soundVolume: 150,
        maxVisibleToasts: 20,
        scout: {
          ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
          minGrade: 'B',
          popupDurationSec: 0,
        },
      },
    });
    expect(clamped.notificationPreferences?.popupDurationSec).toBe(30);
    expect(clamped.notificationPreferences?.soundVolume).toBe(100);
    expect(clamped.notificationPreferences?.maxVisibleToasts).toBe(6);
    expect(clamped.notificationPreferences?.scout?.minGrade).toBe('B');
    expect(clamped.notificationPreferences?.scout?.popupDurationSec).toBe(1);

    // Deep-merges partial Scout notification patches without losing sibling fields
    const merged = mergeUserSettingsPreservingFields(hydrated, {
      username: 'AlphaTrader',
      notificationPreferences: {
        ...hydrated.notificationPreferences!,
        scout: {
          ...hydrated.notificationPreferences!.scout!,
          soundEnabled: true,
        },
      },
    });
    expect(merged.notificationPreferences?.soundChime).toBe(false);
    expect(merged.notificationPreferences?.categories.killZone).toBe(false);
    expect(merged.notificationPreferences?.scout?.soundEnabled).toBe(true);
    expect(merged.notificationPreferences?.scout?.batchAutoLog).toBe(false);
    expect(merged.notificationPreferences?.scout?.minGrade).toBe('A');

    const dbRow = settingsToDbRecord(customSettings, 'user-1', 1000);
    const restored = dbRecordToSettings(dbRow);
    expect(restored.notificationPreferences?.soundChime).toBe(false);
    expect(restored.notificationPreferences?.soundTone).toBe('urgent');
    expect(restored.notificationPreferences?.soundVolume).toBe(35);
    expect(restored.notificationPreferences?.popupDurationSec).toBe(6);
    expect(restored.notificationPreferences?.criticalDurationSec).toBe(10);
    expect(restored.notificationPreferences?.maxVisibleToasts).toBe(2);
    expect(restored.notificationPreferences?.browserPush).toBe(true);
    expect(restored.notificationPreferences?.scout?.soundTone).toBe('pulse');
    expect(restored.notificationPreferences?.scout?.popupEnabled).toBe(false);
    expect(restored.notificationPreferences?.scout?.minGrade).toBe('A');
    expect(restored.notificationPreferences?.categories.killZone).toBe(false);
  });

  it('auto-dismisses toast popups after 3 seconds by default and respects sticky/maxVisible/Scout popup toggles', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T15:00:00Z'));

    const oscillatorSpy = vi.fn();
    const gainValueSpy = vi.fn();
    class FakeAudioContext {
      currentTime = 0;
      state = 'running';
      destination = {};
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: oscillatorSpy,
          stop: vi.fn(),
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: gainValueSpy,
            linearRampToValueAtTime: gainValueSpy,
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);

    // Sound engine handles all custom tones and silent volume safely
    playNotificationChime('info', { tone: 'radar', volume: 40 });
    expect(oscillatorSpy).toHaveBeenCalled();
    const callsBeforeZero = oscillatorSpy.mock.calls.length;
    playNotificationChime('warning', { tone: 'urgent', volume: 0 });
    expect(oscillatorSpy.mock.calls.length).toBe(callsBeforeZero);

    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return (
        <div>
          <span data-testid="toast-count">{ctx.activeToastNotifications.length}</span>
          <span data-testid="inbox-count">{ctx.notifications.length}</span>
        </div>
      );
    };

    render(
      <TradingProvider>
        <Probe />
      </TradingProvider>
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Default toast disappears after 3 seconds
    act(() => {
      ctx.pushNotification({
        category: 'TRADE',
        severity: 'success',
        title: 'Quick TP Alert',
        message: 'Hit +2R target.',
      });
    });
    expect(screen.getByTestId('toast-count').textContent).toBe('1');

    act(() => {
      vi.advanceTimersByTime(2900);
    });
    expect(screen.getByTestId('toast-count').textContent).toBe('1');

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByTestId('toast-count').textContent).toBe('0');

    // Longer custom duration (20s) stays visible past default 3s; maxVisibleToasts caps visible popups
    act(() => {
      ctx.updateSettings({
        notificationPreferences: {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          popupDurationSec: 20,
          maxVisibleToasts: 2,
          scout: {
            ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
            popupEnabled: false,
          },
        },
      });
    });

    act(() => {
      ctx.pushNotification({ category: 'TRADE', severity: 'info', title: 'T1', message: 'm1' });
      ctx.pushNotification({ category: 'TRADE', severity: 'info', title: 'T2', message: 'm2' });
      ctx.pushNotification({ category: 'TRADE', severity: 'info', title: 'T3', message: 'm3' });
    });
    expect(screen.getByTestId('toast-count').textContent).toBe('2');

    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(screen.getByTestId('toast-count').textContent).toBe('2');

    // Scout notification with popupEnabled=false goes to bell inbox only (no popup)
    const inboxBefore = Number(screen.getByTestId('inbox-count').textContent);
    act(() => {
      ctx.pushNotification({
        category: 'SCOUT',
        severity: 'info',
        title: 'Scout Setup EUR/USD',
        message: 'Fresh tap on OB.',
        actionScoutAlertId: 'scout-123',
      });
    });
    expect(Number(screen.getByTestId('inbox-count').textContent)).toBe(inboxBefore + 1);
    expect(screen.getByTestId('toast-count').textContent).toBe('2');
  });

  it('renders Header Notification Center, filters categories, clears unread count, and navigates to Notification Settings', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-20T02:30:00Z'));

    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return (
        <div>
          <span data-testid="active-tab">{ctx.activeTab}</span>
          <span data-testid="settings-section">{ctx.requestedSettingsTab || 'none'}</span>
        </div>
      );
    };

    render(
      <TradingProvider>
        <Header />
        <Probe />
      </TradingProvider>
    );

    // Wait for initial Supabase auth hydration before invoking protected actions
    await waitFor(() => {
      expect(ctx?.user?.id).toBe('user-test-coach');
    });

    ctx.pushNotification({
      category: 'COACH',
      severity: 'critical',
      title: 'Tilt Guardrail Triggered',
      message: 'Revenge Bias logged on XAU/USD.',
    });
    ctx.pushNotification({
      category: 'TRADE',
      severity: 'success',
      title: 'TP Hit on EUR/USD',
      message: 'Closed at +2.4R.',
    });

    const badge = await screen.findByTestId('notification-unread-badge');
    expect(badge.textContent).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: /Notifications \(2 unread\)/i }));
    expect(screen.getByRole('dialog', { name: /Notification Center/i })).toBeDefined();
    expect(screen.getByText('Tilt Guardrail Triggered')).toBeDefined();
    expect(screen.getByText('TP Hit on EUR/USD')).toBeDefined();

    // Filter to Coach
    fireEvent.click(screen.getByRole('button', { name: /^Coach$/i }));
    expect(screen.getByText('Tilt Guardrail Triggered')).toBeDefined();
    expect(screen.queryByText('TP Hit on EUR/USD')).toBeNull();

    // Filter back to All and mark all read
    fireEvent.click(screen.getByRole('button', { name: /^All$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Read All/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('notification-unread-badge')).toBeNull();
    });

    // Deep-link directly to Notification Settings
    fireEvent.click(screen.getByRole('button', { name: /Notification Settings/i }));
    await waitFor(() => {
      expect(screen.getByTestId('active-tab').textContent).toBe('settings');
      expect(screen.getByTestId('settings-section').textContent).toBe('notifications');
    });
  });

  it('supports Notification Settings toggles & test notification delivery in SettingsPanel', async () => {
    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return <span data-testid="unread-count">{ctx.unreadNotificationsCount}</span>;
    };

    render(
      <TradingProvider>
        <SettingsPanel mode="page" />
        <Probe />
      </TradingProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /^Notifications$/i }));
    expect(screen.getByRole('region', { name: /Notifications Configuration/i })).toBeDefined();

    const soundCheckbox = screen.getByLabelText(/Enable notification sound chimes/i) as HTMLInputElement;
    expect(soundCheckbox.checked).toBe(true);
    fireEvent.click(soundCheckbox);
    await waitFor(() => {
      expect(ctx.settings.notificationPreferences?.soundChime).toBe(false);
    });

    fireEvent.click(screen.getByRole('button', { name: /Send Test Notification/i }));
    await waitFor(() => {
      expect(Number(screen.getByTestId('unread-count').textContent)).toBeGreaterThanOrEqual(1);
    });

    // Global pop-up duration, max visible, tone & volume controls
    fireEvent.click(screen.getByRole('button', { name: /^5s$/i }));
    await waitFor(() => {
      expect(ctx.settings.notificationPreferences?.popupDurationSec).toBe(5);
    });

    fireEvent.change(screen.getByLabelText(/Popup auto-dismiss duration seconds/i), {
      target: { value: '7' },
    });
    await waitFor(() => {
      expect(ctx.settings.notificationPreferences?.popupDurationSec).toBe(7);
    });

    fireEvent.change(screen.getByLabelText(/Global notification sound tone/i), {
      target: { value: 'urgent' },
    });
    fireEvent.change(screen.getByLabelText(/Global notification sound volume/i), {
      target: { value: '40' },
    });
    fireEvent.change(screen.getByLabelText(/Max visible popup notifications/i), {
      target: { value: '2' },
    });
    await waitFor(() => {
      expect(ctx.settings.notificationPreferences?.soundTone).toBe('urgent');
      expect(ctx.settings.notificationPreferences?.soundVolume).toBe(40);
      expect(ctx.settings.notificationPreferences?.maxVisibleToasts).toBe(2);
    });

    // Scout notification customization controls
    fireEvent.change(screen.getByLabelText(/Scout popup duration/i), {
      target: { value: '8' },
    });
    fireEvent.change(screen.getByLabelText(/Scout sound tone/i), {
      target: { value: 'pulse' },
    });
    fireEvent.change(screen.getByLabelText(/Minimum Scout setup grade for alerts/i), {
      target: { value: 'A' },
    });

    await waitFor(() => {
      expect(ctx.settings.notificationPreferences?.scout?.popupDurationSec).toBe(8);
      expect(ctx.settings.notificationPreferences?.scout?.soundTone).toBe('pulse');
      expect(ctx.settings.notificationPreferences?.scout?.minGrade).toBe('A');
    });
  });

  it('opens QuickCommandModal via Ctrl+K, filters commands, jumps to Analytics, and supports TradeModal Check All', async () => {
    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return <span data-testid="tab-probe">{ctx.activeTab}</span>;
    };

    render(
      <TradingProvider>
        <QuickCommandModal />
        <TradeModal />
        <Probe />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx?.user?.id).toBe('user-test-coach');
    });

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = await screen.findByRole('dialog', { name: /ODIN Quick Jump Command Palette/i });
    expect(palette).toBeDefined();

    const searchInput = screen.getByLabelText(/Search commands/i);
    fireEvent.change(searchInput, { target: { value: 'Analytics' } });
    fireEvent.click(screen.getByRole('button', { name: /Analytics & AI Post-Trade Coach/i }));

    await waitFor(() => {
      expect(screen.getByTestId('tab-probe').textContent).toBe('analytics');
      expect(screen.queryByRole('dialog', { name: /ODIN Quick Jump Command Palette/i })).toBeNull();
    });

    // Alt+N opens TradeModal cleanly without rubber-stamp Check All
    fireEvent.keyDown(window, { key: 'n', altKey: true });
    expect(await screen.findByRole('heading', { name: /Log New ODIN Trade/i })).toBeDefined();
    expect(screen.queryByText('Check All')).toBeNull();

    const preCheckSection = screen.getByRole('region', { name: 'Pre-Trading Checklist' });
    const firstPreCheck = preCheckSection.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(firstPreCheck);
    const clearBtn = await screen.findByRole('button', { name: /Clear Routine/i });
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(firstPreCheck.checked).toBe(false);
    });
  });

  it('renders AiPostTradeCoach telemetry and submits POST /api/ai/coach debrief', async () => {
    const mockCoaching = {
      headlineSummary: 'Full checklist setups outperform rushed entries by +2.4R.',
      tiltDiagnosis: {
        riskLevel: 'ELEVATED',
        triggerPatterns: ['Quick post-loss re-entry after London stop-out'],
        correctiveProtocol: 'Mandate a 15-minute cooldown after any -1R loss.',
      },
      checklistEdgeInsights: {
        strongestHabit: 'HTF liquidity sweep alignment',
        costliestSkip: 'Entering without News Blackout confirmation',
        recommendation: 'Keep strict Pre-Trading Checklist enforcement active.',
      },
      actionableDrills: ['Pause 15m after loss', 'Complete full checklist before lot sizing'],
      tradeDebrief: 'Good initial thesis but entered prior to displacement.',
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (input.toString().includes('/api/ai/coach')) {
        return new Response(JSON.stringify({ success: true, coaching: mockCoaching }), { status: 200 });
      }
      return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const trades = [
      makeSampleTrade({ id: 'c1', status: 'WIN', realizedR: 2.2, mindset: 'Calm & Objective' }),
      makeSampleTrade({ id: 'c2', status: 'LOSS', realizedR: -1, mindset: 'FOMO / Rushed', ruleComplianceScore: 5 }),
    ];

    render(
      <TradingProvider>
        <AiPostTradeCoach trades={trades} />
      </TradingProvider>
    );

    expect(screen.getByText(/Tilt Risk Meter/i)).toBeDefined();
    expect(screen.getByText(/Pre-Trade Checklist Edge/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Run AI Coach Analysis/i }));

    await waitFor(() => {
      expect(screen.getByText('Full checklist setups outperform rushed entries by +2.4R.')).toBeDefined();
      expect(screen.getByText('Mandate a 15-minute cooldown after any -1R loss.')).toBeDefined();
      expect(screen.getByText(/HTF liquidity sweep alignment/i)).toBeDefined();
    });
  });
});
