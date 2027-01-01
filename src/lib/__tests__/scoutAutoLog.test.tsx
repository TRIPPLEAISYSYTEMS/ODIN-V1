// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  SCOUT_TEST_DEMO_ACCOUNT_BASE_ID,
  SCOUT_TEST_DEMO_ACCOUNT_NAME,
  SCOUT_TEST_DEMO_INITIAL_BALANCE,
  SCOUT_TRADE_SOURCE_ACTUAL,
  SCOUT_TRADE_SOURCE_TEST,
  buildScoutAlertTag,
  buildScoutAutoLogTradePayload,
  computeScoutExpectancySeries,
  computeScoutTestDemoSummary,
  createScoutTestDemoAccount,
  findScoutLoggedTradesForAlert,
  findScoutTestDemoAccount,
  hasValidScoutGeometry,
  isScoutTestDemoAccount,
  isScoutTestTrade,
} from '../scout/scoutAutoLog';
import {
  advanceScoutLabBatch,
  createDefaultScoutLabBatch,
  loadScoutLabBatch,
  saveScoutLabBatch,
} from '../scout/scoutStorage';
import { ScoutAutoLogButton } from '../../components/scout/ScoutAutoLogButton';
import { ScoutSetupDrawer } from '../../components/scout/ScoutSetupDrawer';
import { ScoutResearchLabPanel } from '../../components/scout/ScoutResearchLabPanel';
import { ScoutExpectancyChart } from '../../components/scout/ScoutExpectancyChart';
import { ScoutJournalTab } from '../../components/scout/ScoutJournalTab';
import { ScoutAgentView } from '../../components/ScoutAgentView';
import { DashboardView } from '../../components/DashboardView';
import { AnalyticsView } from '../../components/AnalyticsView';
import { Header } from '../../components/Header';
import { JournalView } from '../../components/JournalView';
import { TradingProvider } from '../../context/TradingContext';
import type { ScoutAlert } from '../../types/scout';
import type { CustomStrategy, Trade, TradingAccount } from '../../types/trade';

function makeAlert(overrides?: Partial<ScoutAlert>): ScoutAlert {
  return {
    id: 'scout-eurusd-1',
    pair: 'EUR/USD',
    direction: 'BULLISH',
    htfTimeframe: '4h',
    ltfTimeframe: '15m',
    triggerEvent: 'FIRST_TAP',
    primaryLabel: 'Bullish Order Block',
    primaryFamily: 'orderBlock',
    zoneStatus: 'TAPPED',
    zoneTop: 1.1025,
    zoneBottom: 1.1005,
    currentPrice: 1.1015,
    htfEvidence: [],
    ltfEvidence: [],
    confluenceCount: 3,
    geometry: {
      direction: 'BUY',
      htfBias: 'Bullish',
      zoneType: 'Discount',
      primaryPoiType: 'Order Block',
      entryPrice: 1.1015,
      stopLossPrice: 1.0995,
      takeProfitPrice: 1.1065,
      projectedRR: 2.5,
      invalidationNote: 'Close below OB low invalidates setup',
    },
    sessionLabel: 'London',
    gateResult: 'PASSED',
    dataSource: 'LIVE',
    detectedAt: 1_700_000_000_000,
    barTimestamp: 1_700_000_000_000,
    windowStartTs: 1_699_990_000_000,
    windowEndTs: 1_700_010_000_000,
    userState: 'NEW',
    overlays: [],
    ...overrides,
  };
}

function makeTrade(overrides: Partial<Trade>): Trade {
  return {
    id: 'tr-1',
    isBacktest: false,
    accountId: SCOUT_TEST_DEMO_ACCOUNT_BASE_ID,
    pair: 'EUR/USD',
    direction: 'BUY',
    date: '2026-12-30',
    timeUTC: '08:00',
    session: 'London',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.1015,
    stopLossPrice: 1.0995,
    takeProfitPrice: 1.1065,
    riskPercentage: 1,
    accountEquity: 10_000,
    riskAmountUSD: 100,
    projectedRR: 2.5,
    status: 'OPEN',
    ruleComplianceScore: 80,
    rules: {
      notRangingAlignedHTF: true,
      validPOI: true,
      volumeAndZoneConfirmation: false,
      liquiditySweep: false,
      mssConfirmed: false,
      inKillZone: true,
      noNewsBlackout: true,
      minRRMet: true,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    notes: '',
    tags: [],
    screenshots: [],
    mindset: 'Calm & Objective',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('Scout Auto-Log Trade (Test Demo & Actual)', () => {
  afterEach(() => {
    cleanup();
  });

  it('creates, identifies, and finds the dedicated Scout Test Demo account with user scoping', () => {
    const anonAcc = createScoutTestDemoAccount({ nowMs: 1234 });
    expect(anonAcc.id).toBe(SCOUT_TEST_DEMO_ACCOUNT_BASE_ID);
    expect(anonAcc.name).toBe(SCOUT_TEST_DEMO_ACCOUNT_NAME);
    expect(anonAcc.type).toBe('DEMO');
    expect(anonAcc.initialBalance).toBe(SCOUT_TEST_DEMO_INITIAL_BALANCE);
    expect(anonAcc.currentBalance).toBe(SCOUT_TEST_DEMO_INITIAL_BALANCE);
    expect(isScoutTestDemoAccount(anonAcc)).toBe(true);

    const scopedAcc = createScoutTestDemoAccount({ userId: 'user-abc-123', nowMs: 5678, initialBalance: 25_000 });
    expect(scopedAcc.id.startsWith(`${SCOUT_TEST_DEMO_ACCOUNT_BASE_ID}--`)).toBe(true);
    expect(scopedAcc.initialBalance).toBe(25_000);
    expect(isScoutTestDemoAccount(scopedAcc)).toBe(true);

    const liveAcc: TradingAccount = {
      id: 'acc-live-main',
      name: 'Live Main',
      type: 'LIVE',
      initialBalance: 5_000,
      currentBalance: 5_200,
      currency: 'USD',
      transactions: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const fakeDemoWithSameName: TradingAccount = {
      ...liveAcc,
      id: 'acc-other-demo',
      name: SCOUT_TEST_DEMO_ACCOUNT_NAME,
      type: 'DEMO',
    };
    expect(isScoutTestDemoAccount(liveAcc)).toBe(false);
    expect(isScoutTestDemoAccount(fakeDemoWithSameName)).toBe(false);
    expect(findScoutTestDemoAccount([liveAcc, scopedAcc])).toEqual(scopedAcc);
  });

  it('builds valid TEST and ACTUAL trade payloads and rejects invalid setup prices', () => {
    const alert = makeAlert();
    const demoAcc = createScoutTestDemoAccount({ nowMs: 100 });
    const liveAcc: TradingAccount = {
      id: 'acc-live-1',
      name: 'Primary Funded',
      type: 'PROP_FIRM',
      initialBalance: 50_000,
      currentBalance: 50_000,
      currency: 'USD',
      transactions: [],
      createdAt: 1,
      updatedAt: 1,
    };

    const testPayload = buildScoutAutoLogTradePayload({
      alert,
      mode: 'TEST',
      account: demoAcc,
      accountBalance: 10_000,
      riskPercent: 1,
      strategyId: 'strat-ict-smc',
    });
    expect(testPayload.source).toBe(SCOUT_TRADE_SOURCE_TEST);
    expect(testPayload.isBacktest).toBe(false);
    expect(testPayload.status).toBe('OPEN');
    expect(testPayload.accountId).toBe(demoAcc.id);
    expect(testPayload.riskAmountUSD).toBe(100);
    expect(testPayload.tags).toEqual(
      expect.arrayContaining(['scout-auto-log', 'scout-test-demo', buildScoutAlertTag(alert.id)])
    );
    expect(testPayload.notes).toContain('Outcome Auto-Logged by System');

    const actualPayload = buildScoutAutoLogTradePayload({
      alert,
      mode: 'ACTUAL',
      account: liveAcc,
      accountBalance: 50_000,
      riskPercent: 0.5,
    });
    expect(actualPayload.source).toBe(SCOUT_TRADE_SOURCE_ACTUAL);
    expect(actualPayload.isBacktest).toBe(false);
    expect(actualPayload.status).toBe('OPEN');
    expect(actualPayload.accountId).toBe(liveAcc.id);
    expect(actualPayload.riskAmountUSD).toBe(250);
    expect(actualPayload.tags).toEqual(
      expect.arrayContaining(['scout-auto-log', 'scout-actual', buildScoutAlertTag(alert.id)])
    );

    const invalidAlert = makeAlert({
      geometry: {
        ...alert.geometry,
        entryPrice: 0,
      },
    });
    expect(() =>
      buildScoutAutoLogTradePayload({
        alert: invalidAlert,
        mode: 'TEST',
        account: demoAcc,
        accountBalance: 10_000,
        riskPercent: 1,
      })
    ).toThrow(/valid entry, stop-loss, or take-profit/i);
  });

  it('finds logged trades for deduplication and aggregates Scout Test Demo summary', () => {
    const alert = makeAlert({ id: 'alert-42' });
    const alertTag = buildScoutAlertTag(alert.id);
    const demoAcc: TradingAccount = {
      ...createScoutTestDemoAccount({ nowMs: 1 }),
      currentBalance: 10_150,
    };

    const trades: Trade[] = [
      makeTrade({
        id: 't-open',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'OPEN',
        tags: [alertTag, 'scout-test-demo'],
      }),
      makeTrade({
        id: 't-actual',
        accountId: 'acc-live',
        source: SCOUT_TRADE_SOURCE_ACTUAL,
        status: 'WIN',
        realizedR: 2.5,
        pnlUSD: 250,
        tags: [alertTag, 'scout-actual'],
      }),
      makeTrade({
        id: 't-win',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 2.5,
        pnlUSD: 250,
      }),
      makeTrade({
        id: 't-loss',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'LOSS',
        realizedR: -1,
        pnlUSD: -100,
      }),
      makeTrade({
        id: 't-be',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'BREAKEVEN',
        realizedR: 0,
        pnlUSD: 0,
      }),
      makeTrade({
        id: 't-bt',
        isBacktest: true,
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 5,
        pnlUSD: 500,
        tags: [alertTag, 'scout-test-demo'],
      }),
    ];

    const found = findScoutLoggedTradesForAlert(trades, alert.id);
    expect(found.testTrade?.id).toBe('t-open');
    expect(found.actualTrade?.id).toBe('t-actual');

    const summary = computeScoutTestDemoSummary(trades, [demoAcc], [
      { id: 'strat-ict', name: 'ICT Precision' },
    ]);
    expect(summary.account?.id).toBe(demoAcc.id);
    expect(summary.balance).toBe(10_150);
    expect(summary.total).toBe(4);
    expect(summary.open).toBe(1);
    expect(summary.closed).toBe(3);
    expect(summary.wins).toBe(1);
    expect(summary.losses).toBe(1);
    expect(summary.breakevens).toBe(1);
    expect(summary.winRatePct).toBe(50);
    expect(summary.avgR).toBe(0.5);
    expect(summary.expectancyR).toBe(0.75);
    expect(summary.profitFactor).toBe(2.5);
    expect(summary.netR).toBe(1.5);
    expect(summary.netPnlUSD).toBe(150);
    expect(summary.byPair).toHaveLength(1);
    expect(summary.byPair[0].label).toBe('EUR/USD');
    expect(summary.bySession[0].label).toBe('London');
    expect(summary.byPoi[0].label).toBe('Order Block');
    expect(summary.byStrategy[0].label).toBe('General / Unassigned');

    expect(hasValidScoutGeometry(alert)).toBe(true);
    expect(hasValidScoutGeometry(makeAlert({ geometry: { ...alert.geometry, stopLossPrice: 0 } }))).toBe(false);
    expect(isScoutTestTrade(trades[0], demoAcc.id)).toBe(true);
    expect(isScoutTestTrade(trades[1], demoAcc.id)).toBe(false);
    expect(isScoutTestTrade(trades[5], demoAcc.id)).toBe(false);
  });

  it('renders ScoutResearchLabPanel metrics, Auto-Log All toggle, breakdown tabs, and journal button', () => {
    const demoAcc: TradingAccount = {
      ...createScoutTestDemoAccount({ nowMs: 1 }),
      currentBalance: 10_250,
    };
    const trades: Trade[] = [
      makeTrade({
        id: 'lab-1',
        pair: 'EUR/USD',
        strategyId: 'strat-ict',
        session: 'London',
        poiType: 'FVG',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 2.5,
        pnlUSD: 250,
      }),
      makeTrade({
        id: 'lab-2',
        pair: 'GBP/USD',
        strategyId: 'strat-trend',
        session: 'New York',
        poiType: 'Order Block',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'LOSS',
        realizedR: -1,
        pnlUSD: -100,
      }),
      makeTrade({
        id: 'lab-3',
        pair: 'XAU/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'OPEN',
      }),
    ];
    const summary = computeScoutTestDemoSummary(trades, [demoAcc], [
      { id: 'strat-ict', name: 'ICT Precision' },
      { id: 'strat-trend', name: 'Trend Pullback' },
    ]);
    const onToggle = vi.fn();
    const onOpenJournal = vi.fn();

    render(
      <ScoutResearchLabPanel
        summary={summary}
        autoLogAllEnabled={true}
        onToggleAutoLogAll={onToggle}
        onViewLabInJournal={onOpenJournal}
        trackerFeedStatus="READY"
      />
    );

    expect(screen.getByText(/Scout Research & Refinement Lab/i)).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByText('+1.5R')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Auto-Log All: ON/i }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Effectiveness/i }));
    expect(screen.getByText('EUR/USD')).toBeTruthy();
    expect(screen.getByText('GBP/USD')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'By Strategy' }));
    expect(screen.getByText('ICT Precision')).toBeTruthy();
    expect(screen.getByText('Trend Pullback')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'By Session' }));
    expect(screen.getByText('London')).toBeTruthy();
    expect(screen.getByText('New York')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'By Setup' }));
    expect(screen.getByText('FVG')).toBeTruthy();
    expect(screen.getByText('Order Block')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Scout Lab/i }));
    expect(onOpenJournal).toHaveBeenCalledTimes(1);
  });

  it('omits the Scout Lab shortcut button when onViewLabInJournal is omitted', () => {
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const summary = computeScoutTestDemoSummary([], [demoAcc], []);
    render(
      <ScoutResearchLabPanel
        summary={summary}
        autoLogAllEnabled={false}
        onToggleAutoLogAll={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: /Scout Lab/i })).toBeNull();
  });

  it('renders ScoutJournalTab with only Scout Lab trades, filters, outcome actions, and empty state', () => {
    window.localStorage.clear();
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const strategies: CustomStrategy[] = [
      {
        id: 'strat-ict',
        name: 'ICT Precision',
        category: 'ICT / SMC',
        description: 'FVG + OB setups',
        preferredTimeframes: ['15m', '5m'],
        minTargetRR: 2,
        rules: [],
        createdAt: 1,
      },
      {
        id: 'strat-trend',
        name: 'Trend Pullback',
        category: 'Trend Following',
        description: 'Continuation setups',
        preferredTimeframes: ['1h', '15m'],
        minTargetRR: 2,
        rules: [],
        createdAt: 2,
      },
    ];
    const labOpen = makeTrade({
      id: 'lab-open',
      pair: 'EUR/USD',
      strategyId: 'strat-ict',
      poiType: 'Order Block',
      accountId: demoAcc.id,
      source: SCOUT_TRADE_SOURCE_TEST,
      status: 'OPEN',
    });
    const labWin = makeTrade({
      id: 'lab-win',
      pair: 'GBP/USD',
      strategyId: 'strat-trend',
      poiType: 'FVG',
      accountId: demoAcc.id,
      source: SCOUT_TRADE_SOURCE_TEST,
      status: 'WIN',
      realizedR: 2,
      pnlUSD: 200,
    });
    const regularTrade = makeTrade({
      id: 'reg-1',
      pair: 'USD/JPY',
      accountId: 'acc-live-main',
      source: SCOUT_TRADE_SOURCE_ACTUAL,
      status: 'WIN',
      realizedR: 3,
      pnlUSD: 300,
    });
    const summary = computeScoutTestDemoSummary([labOpen, labWin, regularTrade], [demoAcc], strategies);
    const onAutoLogOutcome = vi.fn();
    const onEditTrade = vi.fn();
    const onDeleteTrade = vi.fn();

    const { rerender } = render(
      <TradingProvider>
        <ScoutJournalTab
          trades={[labOpen, labWin, regularTrade]}
          strategies={strategies}
          labAccountId={demoAcc.id}
          summary={summary}
          autoLogAllEnabled={true}
          onToggleAutoLogAll={vi.fn()}
          onEditTrade={onEditTrade}
          onDeleteTrade={onDeleteTrade}
          onAutoLogOutcome={onAutoLogOutcome}
        />
      </TradingProvider>
    );

    const initialTable = within(screen.getByRole('table'));
    expect(initialTable.getByText('EUR/USD')).toBeTruthy();
    expect(initialTable.getByText('GBP/USD')).toBeTruthy();
    expect(initialTable.queryByText('USD/JPY')).toBeNull();
    expect(within(screen.getByTestId('scout-research-lab-panel')).queryByRole('button', { name: /^Scout Lab$/i })).toBeNull();

    // Quick outcome resolution
    fireEvent.click(screen.getByRole('button', { name: '+TP' }));
    expect(onAutoLogOutcome).toHaveBeenCalledWith('lab-open', 'WIN');

    fireEvent.click(screen.getByRole('button', { name: '-SL' }));
    expect(onAutoLogOutcome).toHaveBeenCalledWith('lab-open', 'LOSS');

    fireEvent.click(screen.getByRole('button', { name: 'BE' }));
    expect(onAutoLogOutcome).toHaveBeenCalledWith('lab-open', 'BREAKEVEN');

    // Status filter
    fireEvent.change(screen.getByLabelText('Scout Journal status filter'), { target: { value: 'WIN' } });
    const winTable = within(screen.getByRole('table'));
    expect(winTable.queryByText('EUR/USD')).toBeNull();
    expect(winTable.getByText('GBP/USD')).toBeTruthy();
    expect(within(screen.getByTestId('scout-expectancy-chart')).getByText('Filtered')).toBeTruthy();

    // Reset status filter, test search filter
    fireEvent.change(screen.getByLabelText('Scout Journal status filter'), { target: { value: 'ALL' } });
    fireEvent.change(screen.getByLabelText('Search Scout Journal'), { target: { value: 'Order Block' } });
    const searchTable = within(screen.getByRole('table'));
    expect(searchTable.getByText('EUR/USD')).toBeTruthy();
    expect(searchTable.queryByText('GBP/USD')).toBeNull();

    // Strategy & pair filter empty match
    fireEvent.change(screen.getByLabelText('Search Scout Journal'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Scout Journal strategy filter'), { target: { value: 'strat-trend' } });
    fireEvent.change(screen.getByLabelText('Scout Journal pair filter'), { target: { value: 'EUR/USD' } });
    expect(screen.getByText(/No Scout Lab trades match these filters/i)).toBeTruthy();

    // True empty state when only non-lab trades exist
    rerender(
      <TradingProvider>
        <ScoutJournalTab
          trades={[regularTrade]}
          strategies={strategies}
          labAccountId={demoAcc.id}
          summary={computeScoutTestDemoSummary([regularTrade], [demoAcc], strategies)}
          autoLogAllEnabled={true}
          onToggleAutoLogAll={vi.fn()}
          onEditTrade={onEditTrade}
          onDeleteTrade={onDeleteTrade}
          onAutoLogOutcome={onAutoLogOutcome}
        />
      </TradingProvider>
    );
    expect(screen.getByText(/No Scout Lab trades logged yet/i)).toBeTruthy();
  });

  it('keeps Regular Journal separated from Scout Research Lab trades', () => {
    window.localStorage.clear();
    const scoutOnlyTrade = makeTrade({
      id: 'scout-only-1',
      pair: 'XAG/USD',
      accountId: SCOUT_TEST_DEMO_ACCOUNT_BASE_ID,
      source: SCOUT_TRADE_SOURCE_TEST,
      status: 'OPEN',
    });
    window.localStorage.setItem('odin_trading_system_trades_v10', JSON.stringify([scoutOnlyTrade]));

    render(
      <TradingProvider>
        <JournalView />
      </TradingProvider>
    );

    expect(screen.queryByText('XAG/USD')).toBeNull();
    expect(screen.getByText('No trades logged yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Scout Lab/i })).toBeTruthy();
    expect(screen.queryByText(/Research Lab Only/i)).toBeNull();
    window.localStorage.clear();
  });

  it('strictly sandboxes Scout Lab trades and account away from DashboardView, AnalyticsView, Header, and main Scout Radar tab', () => {
    window.localStorage.clear();
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const liveAcc: TradingAccount = {
      id: 'acc-live-main',
      name: 'Live Main',
      type: 'LIVE',
      initialBalance: 25_000,
      currentBalance: 25_000,
      currency: 'USD',
      transactions: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const scoutLabTrade = makeTrade({
      id: 'scout-leak-1',
      pair: 'XAG/USD',
      accountId: demoAcc.id,
      source: SCOUT_TRADE_SOURCE_TEST,
      status: 'WIN',
      realizedR: 4,
      pnlUSD: 400,
    });
    // Even if localStorage previously had the Scout Lab account selected, main Dashboard stays on Live Main.
    window.localStorage.setItem('odin_trading_accounts_v2', JSON.stringify([liveAcc, demoAcc]));
    window.localStorage.setItem('odin_trading_active_account_id_v2', demoAcc.id);
    window.localStorage.setItem('odin_trading_system_trades_v10', JSON.stringify([scoutLabTrade]));

    const { unmount } = render(
      <TradingProvider>
        <DashboardView />
      </TradingProvider>
    );
    expect(screen.getByText('Live Main')).toBeTruthy();
    expect(screen.queryByText('Scout Research Lab (Test Demo)')).toBeNull();
    expect(screen.getByText('Recent Setups (0)')).toBeTruthy();
    expect(within(screen.getByLabelText('Equity Curve Growth')).queryByText('XAG/USD')).toBeNull();
    expect(screen.queryByText('+4R')).toBeNull();
    expect(screen.queryByText('+$400')).toBeNull();
    unmount();

    const analyticsRender = render(
      <TradingProvider>
        <AnalyticsView />
      </TradingProvider>
    );
    expect(screen.getByText('All Pairs (0)')).toBeTruthy();
    expect(screen.getByText('0 Closed Trades Indexed')).toBeTruthy();
    expect(screen.queryByText('+4R')).toBeNull();
    expect(screen.queryByText('+$400')).toBeNull();
    analyticsRender.unmount();

    const headerRender = render(
      <TradingProvider>
        <Header />
      </TradingProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Active Trading Account' }));
    expect(screen.getByRole('option', { name: /Live Main/i })).toBeTruthy();
    expect(screen.queryByText(/Research Lab \(Separate Demo\)/i)).toBeNull();
    expect(screen.queryByText('Scout Research Lab (Test Demo)')).toBeNull();
    headerRender.unmount();

    // Main Scout tab (Radar & Setups) excludes ScoutResearchLabPanel until user opens Scout Lab wing tab
    const scoutRender = render(
      <TradingProvider>
        <ScoutAgentView />
      </TradingProvider>
    );
    expect(screen.queryByTestId('scout-research-lab-panel')).toBeNull();
    expect(screen.queryByTestId('scout-expectancy-chart')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /Scout Lab/i }));
    expect(screen.getByTestId('scout-research-lab-panel')).toBeTruthy();
    expect(screen.getByTestId('scout-expectancy-chart')).toBeTruthy();
    scoutRender.unmount();

    window.localStorage.clear();
  });

  it('computes chronological Scout expectancy series matching summary metrics', () => {
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const trades: Trade[] = [
      // Out-of-order timestamps on purpose
      makeTrade({
        id: 't-2',
        date: '2026-12-28',
        timeUTC: '14:00',
        pair: 'GBP/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'LOSS',
        realizedR: -1,
        pnlUSD: -100,
      }),
      makeTrade({
        id: 't-1',
        date: '2026-12-27',
        timeUTC: '09:00',
        pair: 'EUR/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 2,
        pnlUSD: 200,
      }),
      makeTrade({
        id: 't-3',
        date: '2026-12-29',
        timeUTC: '10:00',
        pair: 'XAU/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'BREAKEVEN',
        realizedR: 0,
        pnlUSD: 0,
      }),
      makeTrade({
        id: 't-4',
        date: '2026-12-30',
        timeUTC: '08:00',
        pair: 'EUR/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 3,
        pnlUSD: 300,
      }),
      // Excluded: OPEN, backtest, non-lab actual
      makeTrade({
        id: 't-open',
        date: '2026-12-30',
        timeUTC: '12:00',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'OPEN',
      }),
      makeTrade({
        id: 't-bt',
        isBacktest: true,
        date: '2026-12-26',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 5,
      }),
      makeTrade({
        id: 't-actual',
        date: '2026-12-26',
        accountId: 'acc-live',
        source: SCOUT_TRADE_SOURCE_ACTUAL,
        status: 'WIN',
        realizedR: 4,
      }),
    ];

    const series = computeScoutExpectancySeries(trades, demoAcc.id);
    const summary = computeScoutTestDemoSummary(trades, [demoAcc]);

    expect(series.map((p) => p.tradeId)).toEqual(['t-1', 't-2', 't-3', 't-4']);
    expect(series[0].winRatePct).toBe(100);
    expect(series[0].lossRatePct).toBe(0);
    expect(series[0].expectancyR).toBe(2);
    expect(series[0].cumulativeR).toBe(2);

    expect(series[1].winRatePct).toBe(50);
    expect(series[1].lossRatePct).toBe(50);
    expect(series[1].expectancyR).toBe(0.5);
    expect(series[1].cumulativeR).toBe(1);

    // Breakeven does not alter decided W/L rates or expectancy
    expect(series[2].breakevens).toBe(1);
    expect(series[2].winRatePct).toBe(50);
    expect(series[2].expectancyR).toBe(0.5);

    // Latest point matches summary metrics 1:1
    const last = series[series.length - 1];
    expect(last.winRatePct).toBe(summary.winRatePct);
    expect(last.expectancyR).toBe(summary.expectancyR);
    expect(last.cumulativeR).toBe(summary.netR);
    expect(last.cumulativePnlUSD).toBe(summary.netPnlUSD);
  });

  it('renders ScoutExpectancyChart empty state, toggles view modes, and shows tooltip on hover/focus', () => {
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const { rerender } = render(
      <ScoutExpectancyChart
        trades={[makeTrade({ id: 'open-only', accountId: demoAcc.id, source: SCOUT_TRADE_SOURCE_TEST, status: 'OPEN' })]}
        labAccountId={demoAcc.id}
      />
    );
    expect(screen.getByText(/No closed Scout Lab trades to plot yet/i)).toBeTruthy();

    const closedTrades: Trade[] = [
      makeTrade({
        id: 'c-1',
        date: '2026-12-27',
        timeUTC: '09:00',
        pair: 'EUR/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'WIN',
        realizedR: 2,
        pnlUSD: 200,
      }),
      makeTrade({
        id: 'c-2',
        date: '2026-12-28',
        timeUTC: '11:00',
        pair: 'GBP/USD',
        accountId: demoAcc.id,
        source: SCOUT_TRADE_SOURCE_TEST,
        status: 'LOSS',
        realizedR: -1,
        pnlUSD: -100,
      }),
    ];

    rerender(<ScoutExpectancyChart trades={closedTrades} labAccountId={demoAcc.id} />);

    const chart = within(screen.getByTestId('scout-expectancy-chart'));
    expect(chart.getByRole('img', { name: /Scout expectancy curve across 2 closed trades/i })).toBeTruthy();
    expect(chart.getAllByText('+0.5R').length).toBeGreaterThanOrEqual(1);
    expect(chart.getAllByText('50%').length).toBeGreaterThanOrEqual(2);

    // Hover/focus dot reveals tooltip
    const pointBtn = chart.getByRole('button', { name: /Trade 2: GBP\/USD LOSS -1R/i });
    fireEvent.focus(pointBtn);
    const tooltip = screen.getByRole('tooltip');
    expect(within(tooltip).getByText('#2 · GBP/USD')).toBeTruthy();
    expect(within(tooltip).getByText('1W-1L-0BE')).toBeTruthy();

    fireEvent.blur(pointBtn);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Toggle to Cumulative R mode
    fireEvent.click(chart.getByRole('tab', { name: 'Cumulative R' }));
    expect(chart.getByRole('img', { name: /Scout cumulative R curve across 2 closed trades/i })).toBeTruthy();
  });

  it('renders both Auto-Log options, shows outcome badges, and closes on Escape', () => {
    const alert = makeAlert();
    const onAutoLog = vi.fn();
    const testTrade = makeTrade({ status: 'WIN', realizedR: 2.5, source: SCOUT_TRADE_SOURCE_TEST });
    const actualTrade = makeTrade({ id: 't-2', status: 'OPEN', source: SCOUT_TRADE_SOURCE_ACTUAL });

    render(
      <ScoutAutoLogButton
        alert={alert}
        activeAccountName="Main Funded"
        loggedTestTrade={testTrade}
        loggedActualTrade={actualTrade}
        onAutoLog={onAutoLog}
      />
    );

    const trigger = screen.getByRole('button', { name: /Auto-Log Trade/i });
    fireEvent.click(trigger);

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getByText('WIN +2.5R')).toBeTruthy();
    expect(screen.getByText('OPEN')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /Test Trade \(Demo Account\)/i }));
    expect(onAutoLog).toHaveBeenCalledWith(alert, 'TEST');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /Actual Trade \(Main Funded\)/i }));
    expect(onAutoLog).toHaveBeenCalledWith(alert, 'ACTUAL');
  });

  it('renders Auto-Log Trade and live Test Demo status pill inside ScoutSetupDrawer', () => {
    const alert = makeAlert();
    const onAutoLogTrade = vi.fn();
    const openTestTrade = makeTrade({ status: 'OPEN', source: SCOUT_TRADE_SOURCE_TEST });

    render(
      <ScoutSetupDrawer
        alert={alert}
        accountEquity={10_000}
        defaultRiskPercent={1}
        isGeneratingBrief={false}
        briefError={null}
        onClose={vi.fn()}
        onOpenChart={vi.fn()}
        onOpenTradeTicket={vi.fn()}
        onGenerateAiBrief={vi.fn()}
        onDismissAlert={vi.fn()}
        onOpenAiSettings={vi.fn()}
        onAutoLogTrade={onAutoLogTrade}
        activeAccountName="Live Account"
        loggedTestTrade={openTestTrade}
      />
    );

    expect(screen.getByRole('button', { name: /Auto-Log Trade/i })).toBeTruthy();
    expect(screen.getByText(/Test Demo: OPEN \(auto-tracking\)/i)).toBeTruthy();
  });

  it('renders Reset Lab button in ScoutResearchLabPanel and disables it when already fresh', () => {
    const freshAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const freshSummary = computeScoutTestDemoSummary([], [freshAcc], []);
    const onReset = vi.fn();

    const { rerender } = render(
      <ScoutResearchLabPanel
        summary={freshSummary}
        autoLogAllEnabled={true}
        onToggleAutoLogAll={vi.fn()}
        onResetLab={onReset}
      />
    );

    const resetBtn = screen.getByRole('button', { name: /Reset Lab/i });
    expect((resetBtn as HTMLButtonElement).disabled).toBe(true);

    const modifiedAcc: TradingAccount = { ...freshAcc, currentBalance: 10_400 };
    const populatedSummary = computeScoutTestDemoSummary(
      [makeTrade({ id: 'rl-1', accountId: freshAcc.id, source: SCOUT_TRADE_SOURCE_TEST, status: 'WIN', realizedR: 2, pnlUSD: 200 })],
      [modifiedAcc],
      []
    );
    rerender(
      <ScoutResearchLabPanel
        summary={populatedSummary}
        autoLogAllEnabled={true}
        onToggleAutoLogAll={vi.fn()}
        onResetLab={onReset}
      />
    );

    const enabledBtn = screen.getByRole('button', { name: /Reset Lab/i });
    expect((enabledBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(enabledBtn);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('confirms Reset Lab in ScoutJournalTab, preserves data on cancel, clears filters, and supports optional radar clear', () => {
    window.localStorage.clear();
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const labTrade = makeTrade({
      id: 'lab-reset-1',
      pair: 'EUR/USD',
      accountId: demoAcc.id,
      source: SCOUT_TRADE_SOURCE_TEST,
      status: 'WIN',
      realizedR: 2,
      pnlUSD: 200,
    });
    const summary = computeScoutTestDemoSummary([labTrade], [demoAcc], []);
    const onResetLab = vi.fn(() => ({ removedTradeCount: 1 }));
    const onClearScoutRadar = vi.fn();

    render(
      <TradingProvider>
        <ScoutJournalTab
          trades={[labTrade]}
          strategies={[]}
          labAccountId={demoAcc.id}
          summary={summary}
          autoLogAllEnabled={true}
          onToggleAutoLogAll={vi.fn()}
          onEditTrade={vi.fn()}
          onDeleteTrade={vi.fn()}
          onAutoLogOutcome={vi.fn()}
          onResetLab={onResetLab}
          onClearScoutRadar={onClearScoutRadar}
          scoutAlertCount={3}
        />
      </TradingProvider>
    );

    // Apply a filter first to verify reset clears it
    fireEvent.change(screen.getByLabelText('Search Scout Journal'), { target: { value: 'EUR' } });

    // Open confirm dialog and cancel safely
    fireEvent.click(screen.getByRole('button', { name: /Reset Lab/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Reset Scout Lab Data/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Cancel/i }));
    expect(onResetLab).not.toHaveBeenCalled();
    expect(onClearScoutRadar).not.toHaveBeenCalled();

    // Open again, confirm WITHOUT radar clear
    fireEvent.click(screen.getByRole('button', { name: /Reset Lab/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Reset Lab Data/i }));
    expect(onResetLab).toHaveBeenCalledTimes(1);
    expect(onClearScoutRadar).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Search Scout Journal') as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/Scout Lab reset: cleared 1 trade, restored balance to \$10,000\./i)).toBeTruthy();

    // Open again, check optional radar clear checkbox, and confirm
    fireEvent.click(screen.getByRole('button', { name: /Reset Lab/i }));
    const radarDialog = screen.getByRole('dialog');
    fireEvent.click(within(radarDialog).getByRole('checkbox'));
    fireEvent.click(within(radarDialog).getByRole('button', { name: /Reset Lab Data/i }));
    expect(onResetLab).toHaveBeenCalledTimes(2);
    expect(onClearScoutRadar).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/cleared Radar alerts & cooldowns/i)).toBeTruthy();
  });

  it('tracks Scout Lab test batches across resets, captures previous batch snapshot, and passes optional batch label', () => {
    window.localStorage.clear();

    // Corrupt localStorage safely falls back to Batch #1
    window.localStorage.setItem('odin_scout_lab_batch_v1', '{bad-json');
    expect(loadScoutLabBatch().batchNumber).toBe(1);

    const b1 = createDefaultScoutLabBatch(1_700_000_000_000);
    const b2 = advanceScoutLabBatch(
      b1,
      { total: 4, wins: 3, losses: 1, breakevens: 0, netR: 5.5, netPnlUSD: 550 },
      '  London Strict  ',
      1_700_003_600_000
    );
    expect(b2.batchNumber).toBe(2);
    expect(b2.label).toBe('London Strict');
    expect(b2.previousBatchSummary).toEqual({
      batchNumber: 1,
      label: undefined,
      total: 4,
      wins: 3,
      losses: 1,
      breakevens: 0,
      netR: 5.5,
      netPnlUSD: 550,
      endedAt: 1_700_003_600_000,
    });

    saveScoutLabBatch(b2);
    expect(loadScoutLabBatch()).toEqual(b2);

    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const labTrade = makeTrade({
      id: 'lab-batch-1',
      pair: 'GBP/USD',
      accountId: demoAcc.id,
      source: SCOUT_TRADE_SOURCE_TEST,
      status: 'WIN',
      realizedR: 2,
      pnlUSD: 200,
    });
    const summary = computeScoutTestDemoSummary([labTrade], [demoAcc], []);
    const onResetLab = vi.fn((opts?: { batchLabel?: string }) => ({
      removedTradeCount: 1,
      batch: advanceScoutLabBatch(b2, summary, opts?.batchLabel, 1_700_007_200_000),
    }));

    render(
      <TradingProvider>
        <ScoutJournalTab
          trades={[labTrade]}
          strategies={[]}
          labAccountId={demoAcc.id}
          summary={summary}
          batchInfo={b2}
          autoLogAllEnabled={true}
          onToggleAutoLogAll={vi.fn()}
          onEditTrade={vi.fn()}
          onDeleteTrade={vi.fn()}
          onAutoLogOutcome={vi.fn()}
          onResetLab={onResetLab}
        />
      </TradingProvider>
    );

    expect(screen.getByTestId('scout-lab-batch-badge').textContent).toContain('Batch #2 · London Strict');
    expect(screen.getByTestId('scout-lab-prev-batch').textContent).toContain('Prev: #1 · 4T · 3W/1L · +5.5R');

    fireEvent.click(screen.getByRole('button', { name: /Reset Lab & New Batch/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Batch #3/i)).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('New test batch name'), {
      target: { value: 'NY OB Only' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Reset Lab Data/i }));

    expect(onResetLab).toHaveBeenCalledWith({ batchLabel: 'NY OB Only' });
    expect(screen.getByText(/Started Batch #3 \(NY OB Only\)\./i)).toBeTruthy();
  });
});
