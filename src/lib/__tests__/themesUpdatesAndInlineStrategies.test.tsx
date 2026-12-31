// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import {
  RELEASE_NOTES,
  LAST_SEEN_UPDATE_VERSION_KEY,
  getLatestReleaseNote,
  hasUnseenReleaseNote,
  readLastSeenUpdateVersion,
  writeLastSeenUpdateVersion,
} from '../../data/releaseNotes';
import { WhatsNewModal } from '../../components/WhatsNewModal';
import { UpdatesSection } from '../../components/settings/UpdatesSection';
import { InlineStrategiesEditor } from '../../components/settings/InlineStrategiesEditor';
import {
  hydrateSettingsWithDefaults,
  mergeUserSettingsPreservingFields,
  normalizeStoredTrades,
  mergeStrategiesByTimestamp,
  filterOutDeleted,
  sanitizeAccountsForStorage,
} from '../settingsMigration';
import { formatMicrosIso, formatMicrosTimeUTC, formatMicrosDateUTC } from '../time/microseconds';
import {
  getTutorialStorageKey,
  readTutorialCompletion,
  writeTutorialCompletion,
  shouldAutoShowTutorial,
} from '../tutorialState';
import {
  formatUtcDateTime,
  formatUtcAxisTick,
  formatLocalDateTime,
} from '../backtest/formatters';
import { generateDataQualityReport } from '../marketData/qualityReport';
import { strategyToDbRecord, dbRecordToStrategy, settingsToDbRecord, dbRecordToSettings } from '../tradeMappers';
import { ThreeParticleBackground } from '../../components/ThreeParticleBackground';
import { MAX_TRADINGVIEW_STUDIES } from '../charting/tradingViewStudies';
import { STRATEGY_INDICATOR_CATALOG } from '../scout/strategyIndicators';
import {
  DEFAULT_THEME_TUNING,
  DEFAULT_USER_SETTINGS,
  type CustomStrategy,
} from '../../types/trade';
import { THEME_OPTIONS } from '../../components/SettingsPanel';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('release notes & What\'s New popup', () => {
  it('returns the latest release note and tracks seen version state', () => {
    const latest = getLatestReleaseNote('1.3.1');
    expect(latest.version).toBe('1.3.1');
    expect(getLatestReleaseNote('9.9.9').version).toBe(RELEASE_NOTES[0].version);
    expect(hasUnseenReleaseNote(undefined, '1.3.1')).toBe(true);

    writeLastSeenUpdateVersion('1.3.1');
    expect(readLastSeenUpdateVersion()).toBe('1.3.1');
    expect(hasUnseenReleaseNote(undefined, '1.3.1')).toBe(false);
    expect(hasUnseenReleaseNote('1.3.1', '1.3.1')).toBe(false);
    expect(hasUnseenReleaseNote('1.2.0', '1.3.1')).toBe(true);
    expect(window.localStorage.getItem(LAST_SEEN_UPDATE_VERSION_KEY)).toBe('1.3.1');
  });

  it('renders WhatsNewModal and handles closed, backdrop, dismiss, and view all actions', () => {
    const onDismiss = vi.fn();
    const onViewAll = vi.fn();
    const { rerender } = render(
      <WhatsNewModal
        isOpen={false}
        entry={RELEASE_NOTES[0]}
        onDismiss={onDismiss}
        onViewAll={onViewAll}
      />
    );
    expect(screen.queryByTestId('whats-new-modal')).toBeNull();

    rerender(
      <WhatsNewModal
        isOpen
        entry={RELEASE_NOTES[0]}
        onDismiss={onDismiss}
        onViewAll={onViewAll}
      />
    );

    expect(screen.getByTestId('whats-new-modal')).toBeTruthy();
    expect(screen.getByText(RELEASE_NOTES[0].title)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /View All Updates/i }));
    expect(onViewAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Got It/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Close update notes/i }));
    expect(onDismiss).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId('whats-new-modal'));
    expect(onDismiss).toHaveBeenCalledTimes(3);
  });

  it('renders UpdatesSection history and triggers replay popup', () => {
    const onShowLatestPopup = vi.fn();
    render(<UpdatesSection onShowLatestPopup={onShowLatestPopup} />);
    expect(screen.getByTestId('settings-updates-section')).toBeTruthy();
    expect(screen.getByText(RELEASE_NOTES[0].title)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Show Latest Popup/i }));
    expect(onShowLatestPopup).toHaveBeenCalledTimes(1);
  });
});

describe('ThreeParticleBackground fallback & themes', () => {
  it('mounts safely for light-prism and dark-glacial without WebGL crashing', () => {
    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ThreeParticleBackground theme="light-prism" tuning={DEFAULT_THEME_TUNING} />
    );
    expect(screen.getByTestId('three-particle-bg-light-prism')).toBeTruthy();

    rerender(
      <ThreeParticleBackground
        theme="dark-glacial"
        tuning={{ ...DEFAULT_THEME_TUNING, particlesEnabled: false }}
      />
    );
    expect(screen.getByTestId('three-particle-bg-dark-glacial')).toBeTruthy();
    warnSpy.mockRestore();
  });

  it('exposes God Mode (default), Light Mode, Dark Mode, and keeps classic themes', () => {
    const ids = THEME_OPTIONS.map((t) => t.id);
    expect(ids).toContain('infinity-gold');
    expect(ids).toContain('light-prism');
    expect(ids).toContain('dark-glacial');
    expect(ids).toContain('obsidian-amber');
    expect(ids).toContain('cyber-gold');
    expect(ids).toContain('titanium-slate');
    expect(THEME_OPTIONS.find((t) => t.id === 'infinity-gold')?.name).toContain('God Mode');
    expect(DEFAULT_USER_SETTINGS.theme).toBe('infinity-gold');
  });

  it('clamps themeTuning values and round-trips theme & update version via tradeMappers', () => {
    const hydrated = hydrateSettingsWithDefaults({
      theme: 'light-prism',
      themeTuning: {
        glassBlurPx: 999,
        surfaceOpacity: 5,
        particleDensity: 120,
        glowSoftness: 0,
        cursorReactivity: -10,
        motionSpeed: 200,
        particlesEnabled: false,
      },
      lastSeenUpdateVersion: '1.3.1',
    });

    expect(hydrated.themeTuning).toEqual({
      glassBlurPx: 32,
      surfaceOpacity: 20,
      particleDensity: 100,
      glowSoftness: 10,
      cursorReactivity: 0,
      motionSpeed: 100,
      particlesEnabled: false,
    });
    expect(hydrated.lastSeenUpdateVersion).toBe('1.3.1');

    const dbRow = settingsToDbRecord(hydrated, 'user-1');
    const decodedSettings = dbRecordToSettings(dbRow);
    expect(decodedSettings.theme).toBe('light-prism');
    expect(decodedSettings.themeTuning?.glassBlurPx).toBe(32);
    expect(decodedSettings.lastSeenUpdateVersion).toBe('1.3.1');

    const merged = mergeUserSettingsPreservingFields(hydrated, {
      theme: 'dark-glacial',
      themeTuning: { ...DEFAULT_THEME_TUNING, glassBlurPx: 18 },
    });
    expect(merged.theme).toBe('dark-glacial');
    expect(merged.themeTuning?.glassBlurPx).toBe(18);
  });

  it('round-trips extended optional per-strategy fields via tradeMappers', () => {
    const strat: CustomStrategy = {
      id: 'strat-test',
      name: 'ICT Precision',
      category: 'ICT / SMC',
      description: 'Sweep + FVG',
      preferredTimeframes: ['15m', '5m'],
      minTargetRR: 2.5,
      defaultRiskPercent: 0.75,
      maxDailyTrades: 3,
      preferredSessions: ['London Kill Zone', 'New York AM'],
      preferredPairs: ['EUR/USD', 'XAU/USD'],
      executionNotes: 'Wait for candle closure.',
      targetNotes: 'Scale 50% at 2R',
      rules: [{ id: 'r1', label: 'HTF Bias', isRequired: true }],
      createdAt: 1700000000000,
    };

    const row = strategyToDbRecord(strat, 'user-1');
    const decoded = dbRecordToStrategy(row);
    expect(decoded.defaultRiskPercent).toBe(0.75);
    expect(decoded.maxDailyTrades).toBe(3);
    expect(decoded.preferredSessions).toEqual(['London Kill Zone', 'New York AM']);
    expect(decoded.preferredPairs).toEqual(['EUR/USD', 'XAU/USD']);
    expect(decoded.executionNotes).toBe('Wait for candle closure.');
    expect(decoded.targetNotes).toBe('Scale 50% at 2R');
  });

  it('covers strategy/trade/account migration helpers and microsecond formatting edge cases', () => {
    const hydrated = hydrateSettingsWithDefaults({
      ...DEFAULT_USER_SETTINGS,
      tradingViewStudies: ['EMA', 42 as unknown as string],
      strategyIndicators: { 'strat-1': ['ema_20', 99 as unknown as string] },
      autoApplyScoutStudies: false,
      activeScoutStrategyId: '  strat-1  ',
      newsFeeds: undefined as unknown as [],
      allowedAiHosts: undefined as unknown as [],
    });
    expect(hydrated.tradingViewStudies).toEqual(['EMA']);
    expect(hydrated.strategyIndicators).toEqual({ 'strat-1': ['ema_20'] });
    expect(hydrated.autoApplyScoutStudies).toBe(false);
    expect(hydrated.activeScoutStrategyId).toBe('strat-1');

    const cleanedTrades = normalizeStoredTrades([
      { id: 't1', source: 'MANUAL' },
      { id: '  ', source: 'MANUAL' },
      { id: 't2', source: 'AI_HYPOTHETICAL' },
      null,
    ]);
    expect(cleanedTrades.map((t) => t.id)).toEqual(['t1']);
    expect(normalizeStoredTrades('invalid')).toEqual([]);

    const sOld: CustomStrategy & { updatedAt?: number } = {
      id: 's1',
      name: 'Old',
      category: 'ICT / SMC',
      description: '',
      preferredTimeframes: ['15m'],
      minTargetRR: 2,
      rules: [],
      createdAt: 100,
      updatedAt: 100,
    };
    const sNew = { ...sOld, name: 'New', updatedAt: 200 };
    const sDeleted = { ...sOld, id: 's-del', updatedAt: 50 };
    const mergedStrats = mergeStrategiesByTimestamp([sOld, sDeleted], [sNew, { ...sOld, id: 's-remote', updatedAt: 150 }], {
      's-del': 100,
    });
    expect(mergedStrats.map((s) => `${s.id}:${s.name}`).sort()).toEqual(['s-remote:Old', 's1:New']);

    const surviving = filterOutDeleted(
      [
        { id: 'a', updatedAt: 100 },
        { id: 'b', updatedAt: 300 },
        { id: 'c', createdAt: 50 },
      ],
      { a: 200, b: 200 }
    );
    expect(surviving.map((i) => i.id)).toEqual(['b', 'c']);
    expect(filterOutDeleted([{ id: 'x' }], {})).toEqual([{ id: 'x' }]);

    expect(
      sanitizeAccountsForStorage([
        { id: 'acc-1', name: 'Live', type: 'LIVE', initialBalance: 1000, currentBalance: 1000, createdAt: 1 } as never,
        { id: '   ', name: 'Bad', type: 'DEMO', initialBalance: 0, currentBalance: 0, createdAt: 1 } as never,
      ]).map((a) => a.id)
    ).toEqual(['acc-1']);

    expect(formatMicrosIso('2026-12-31T10:20:30.123456+02:00')).toMatch(/Z$/);
    expect(formatMicrosIso(new Date('2026-12-31T10:20:30.123Z'))).toBe('2026-12-31T10:20:30.123000Z');
    expect(formatMicrosIso(Number.NaN)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect(formatMicrosIso('not-a-date', '2026-01-01T00:00:00.000000Z')).toBe('2026-01-01T00:00:00.000000Z');
    expect(formatMicrosTimeUTC('2026-12-31T10:20:30.123456Z')).toBe('10:20:30.123456');
    expect(formatMicrosDateUTC('2026-12-31T10:20:30.123456Z')).toBe('2026-12-31');

    // Tutorial completion persistence
    expect(getTutorialStorageKey('user-42')).toBe('odin_onboarding_tour_v1:user-42');
    expect(getTutorialStorageKey(null)).toBe('odin_onboarding_tour_v1:anonymous');
    expect(readTutorialCompletion('user-42')).toBeNull();
    const written = writeTutorialCompletion('user-42', { skipped: true, now: 1700000000000 });
    expect(readTutorialCompletion('user-42')).toEqual({ version: written.version, completedAt: 1700000000000, skipped: true });
    expect(shouldAutoShowTutorial(null)).toBe(true);
    expect(shouldAutoShowTutorial(written, written.version)).toBe(false);
    expect(shouldAutoShowTutorial({ ...written, version: 0 }, 1)).toBe(true);
    window.localStorage.setItem(getTutorialStorageKey('bad'), '{not-json');
    expect(readTutorialCompletion('bad')).toBeNull();

    // Backtest formatters
    expect(formatUtcDateTime(null)).toBe('—');
    expect(formatUtcDateTime('bad-date')).toBe('—');
    expect(formatUtcDateTime('2026-12-31T10:20:30Z', true)).toBe('2026-12-31 10:20:30 UTC');
    expect(formatUtcDateTime(Date.UTC(2026, 11, 31, 10, 20), false)).toBe('2026-12-31 10:20 UTC');
    expect(formatUtcAxisTick(0)).toBe('—');
    expect(formatUtcAxisTick(Date.UTC(2026, 11, 31, 10, 20))).toBe('12-31 10:20');
    expect(formatLocalDateTime(null)).toBe('—');
    expect(formatLocalDateTime(Date.UTC(2026, 11, 31, 10, 20))).not.toBe('—');

    // Data quality report edge cases (empty, duplicates, out-of-order, gap, zero volume)
    expect(generateDataQualityReport('EUR/USD', '1h', []).isAcceptable).toBe(false);
    const t0 = Date.UTC(2026, 0, 5, 10, 0); // Monday
    const report = generateDataQualityReport('EUR/USD', '1h', [
      { timestamp: t0, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 0 },
      { timestamp: t0, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 10 },
      { timestamp: t0 + 3 * 3600_000, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 10 },
      { timestamp: t0 + 2 * 3600_000, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 10 },
    ]);
    expect(report.duplicateBarsCount).toBe(1);
    expect(report.outOfOrderBarsCount).toBe(1);
    expect(report.zeroVolumeBarsCount).toBe(1);
    expect(report.largestGapMinutes).toBe(120);
    expect(report.summary).toContain('Max gap: 120 mins.');
    expect(report.summary).toContain('Zero-volume bars: 1.');
  });
});

describe('InlineStrategiesEditor', () => {
  const sampleStrategies: CustomStrategy[] = [
    {
      id: 'strat-a',
      name: 'ICT / SMC Precision Playbook',
      category: 'ICT / SMC',
      description: 'Liquidity sweep and FVG entry.',
      preferredTimeframes: ['15m', '5m'],
      minTargetRR: 2,
      defaultRiskPercent: 1.0,
      maxDailyTrades: 4,
      rules: [
        { id: 'r1', label: 'HTF Bias Aligned', isRequired: true },
        { id: 'r1b', label: 'Liquidity Sweep', isRequired: false },
      ],
      attachments: [],
      isDefault: true,
      createdAt: 1700000000000,
    },
    {
      id: 'strat-b',
      name: 'EMA Pullback',
      category: 'Trend Following',
      description: 'Pullback to 20 EMA.',
      preferredTimeframes: ['1h'],
      minTargetRR: 2.5,
      rules: [{ id: 'r2', label: 'Trend Alignment', isRequired: true }],
      attachments: [],
      createdAt: 1700000000000,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('expands a strategy card inline, edits all sections, reorders rules, toggles indicators, reverts, and saves', () => {
    const onUpdateStrategy = vi.fn();
    const onCreateStrategy = vi.fn((data) => ({ ...data, id: 'strat-copy', createdAt: Date.now() }));
    const onDeleteStrategy = vi.fn();
    const onUpdateSettings = vi.fn();
    const onOpenStrategyBuilder = vi.fn();

    render(
      <InlineStrategiesEditor
        strategies={sampleStrategies}
        settings={{ ...DEFAULT_USER_SETTINGS, strategyIndicators: { 'strat-a': ['ema_20'] } }}
        availablePairs={['EUR/USD', 'GBP/USD', 'XAU/USD']}
        onUpdateStrategy={onUpdateStrategy}
        onCreateStrategy={onCreateStrategy}
        onDeleteStrategy={onDeleteStrategy}
        onUpdateSettings={onUpdateSettings}
        onOpenStrategyBuilder={onOpenStrategyBuilder}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Auto-load Indicators/i }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ autoApplyScoutStudies: false });

    fireEvent.click(screen.getByRole('button', { name: 'Customize ICT / SMC Precision Playbook' }));

    // Edit identity & risk/notes
    fireEvent.change(screen.getByDisplayValue('ICT / SMC Precision Playbook'), {
      target: { value: 'ICT Precision V2' },
    });
    fireEvent.change(screen.getByLabelText(/Description \/ Edge Summary/i), {
      target: { value: 'Updated edge description' },
    });
    fireEvent.change(screen.getByLabelText(/Execution Notes/i), {
      target: { value: 'Execute only on closed 5m MSS.' },
    });
    fireEvent.change(screen.getByLabelText(/Min Target R:R/i), {
      target: { value: '3.2' },
    });
    fireEvent.change(screen.getByLabelText(/Default Risk %/i), {
      target: { value: '0.5' },
    });
    fireEvent.change(screen.getByLabelText(/Max Daily Trades/i), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText(/Take-Profit \/ Partial Scaling Notes/i), {
      target: { value: '50% at 2R' },
    });

    // Test revert resets unsaved changes
    fireEvent.click(screen.getByRole('button', { name: /Revert/i }));
    expect(screen.getByDisplayValue('ICT / SMC Precision Playbook')).toBeTruthy();

    // Apply edits again for save
    fireEvent.change(screen.getByDisplayValue('ICT / SMC Precision Playbook'), {
      target: { value: 'ICT Precision V2' },
    });
    fireEvent.change(screen.getByLabelText(/Default Risk %/i), { target: { value: '0.5' } });
    fireEvent.change(screen.getByLabelText(/Max Daily Trades/i), { target: { value: '2' } });

    // Timeframe, session, pair chips + custom inputs
    fireEvent.click(screen.getByRole('button', { name: 'London Kill Zone' }));
    fireEvent.click(screen.getByRole('button', { name: '1h' }));
    fireEvent.click(screen.getByRole('button', { name: 'EUR/USD' }));
    const customTf = screen.getByPlaceholderText('Custom TF');
    fireEvent.change(customTf, { target: { value: '45m' } });
    const addButtons = screen.getAllByRole('button', { name: 'Add' });
    fireEvent.click(addButtons[0]);

    const customPair = screen.getByPlaceholderText('e.g. NAS100');
    fireEvent.change(customPair, { target: { value: 'nas100' } });
    fireEvent.click(addButtons[1]);

    // Rules: add, edit description, toggle required, reorder, remove
    fireEvent.click(screen.getByRole('button', { name: /Add Rule/i }));
    const ruleInputs = screen.getAllByPlaceholderText('Rule checklist label...');
    fireEvent.change(ruleInputs[ruleInputs.length - 1], { target: { value: 'FVG Displacement' } });
    const ruleDescs = screen.getAllByPlaceholderText('Optional rule notes or validation criteria...');
    fireEvent.change(ruleDescs[0], { target: { value: 'Check H4 structure' } });
    fireEvent.click(screen.getByRole('button', { name: 'Optional' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Move rule up' })[1]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Move rule down' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove rule' })[1]);

    // Indicators: toggle & clear all
    fireEvent.click(screen.getByRole('button', { name: /Clear All/i }));
    expect(onUpdateSettings).toHaveBeenCalledWith({
      strategyIndicators: { 'strat-a': [] },
    });
    fireEvent.click(screen.getByRole('button', { name: /RSI \(14\)/i }));

    // Save
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    expect(onUpdateStrategy).toHaveBeenCalledTimes(1);
    const [savedId, savedPatch] = onUpdateStrategy.mock.calls[0];
    expect(savedId).toBe('strat-a');
    expect(savedPatch.name).toBe('ICT Precision V2');
    expect(savedPatch.defaultRiskPercent).toBe(0.5);
    expect(savedPatch.maxDailyTrades).toBe(2);
    expect(savedPatch.preferredSessions).toContain('London Kill Zone');
    expect(savedPatch.preferredTimeframes).toContain('45m');
    expect(savedPatch.preferredPairs).toContain('NAS100');
    expect(savedPatch.rules.some((r: { label: string }) => r.label === 'FVG Displacement')).toBe(true);
  });

  it('supports duplicating, setting active, and deleting strategies inline', () => {
    const onUpdateStrategy = vi.fn();
    const onCreateStrategy = vi.fn((data) => ({ ...data, id: 'strat-copy', createdAt: Date.now() }));
    const onDeleteStrategy = vi.fn();
    const onUpdateSettings = vi.fn();

    render(
      <InlineStrategiesEditor
        strategies={sampleStrategies}
        settings={{ ...DEFAULT_USER_SETTINGS, strategyIndicators: { 'strat-b': ['ema_20'] } }}
        availablePairs={['EUR/USD']}
        onUpdateStrategy={onUpdateStrategy}
        onCreateStrategy={onCreateStrategy}
        onDeleteStrategy={onDeleteStrategy}
        onUpdateSettings={onUpdateSettings}
        onOpenStrategyBuilder={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate EMA Pullback' }));
    expect(onCreateStrategy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Set Active' }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ activeScoutStrategyId: 'strat-b' });

    fireEvent.click(screen.getByRole('button', { name: 'Delete EMA Pullback' }));
    expect(onDeleteStrategy).toHaveBeenCalledWith('strat-b');
  });

  it('handles attachment removal, invalid uploads, max-indicator guard, and status dismiss', () => {
    const withAtt: CustomStrategy = {
      ...sampleStrategies[0],
      attachments: [
        {
          id: 'att-1',
          name: 'ict-playbook.pdf',
          type: 'pdf',
          url: 'https://example.com/ict.pdf',
          size: '1.2 MB',
          uploadedAt: 1700000000000,
        },
      ],
    };

    const fullKeys = STRATEGY_INDICATOR_CATALOG.slice(0, MAX_TRADINGVIEW_STUDIES).map((i) => i.key);
    const extraIndicator = STRATEGY_INDICATOR_CATALOG[MAX_TRADINGVIEW_STUDIES];
    const onUpdateSettings = vi.fn();
    render(
      <InlineStrategiesEditor
        strategies={[withAtt]}
        settings={{
          ...DEFAULT_USER_SETTINGS,
          strategyIndicators: {
            'strat-a': fullKeys,
          },
        }}
        availablePairs={['EUR/USD']}
        onUpdateStrategy={vi.fn()}
        onCreateStrategy={vi.fn((d) => ({ ...d, id: 'c', createdAt: 1 }))}
        onDeleteStrategy={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onOpenStrategyBuilder={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Customize ICT / SMC Precision Playbook' }));

    // Max-indicator limit notice
    if (extraIndicator) {
      const expectedName = `${extraIndicator.label}${!extraIndicator.nativeTradingView ? ' · Pine/Scout' : ''}`;
      fireEvent.click(screen.getByRole('button', { name: expectedName }));
      expect(screen.getByText(/Select up to/i)).toBeTruthy();
    }

    // Remove attachment
    fireEvent.click(screen.getByRole('button', { name: 'Remove ict-playbook.pdf' }));
    expect(screen.queryByText('ict-playbook.pdf')).toBeNull();

    // Invalid file upload notice
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByText(/Please upload a PDF document/i)).toBeTruthy();

    // Close editor toggle
    fireEvent.click(screen.getByRole('button', { name: 'Customize ICT / SMC Precision Playbook' }));
    expect(screen.queryByText(/Playbook PDFs/i)).toBeNull();
  });
});
