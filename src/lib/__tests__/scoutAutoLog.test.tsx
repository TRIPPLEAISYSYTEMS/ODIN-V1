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
  computeScoutTestDemoSummary,
  createScoutTestDemoAccount,
  findScoutLoggedTradesForAlert,
  findScoutTestDemoAccount,
  hasValidScoutGeometry,
  isScoutTestDemoAccount,
  isScoutTestTrade,
} from '../scout/scoutAutoLog';
import { ScoutAutoLogButton } from '../../components/scout/ScoutAutoLogButton';
import { ScoutSetupDrawer } from '../../components/scout/ScoutSetupDrawer';
import { ScoutResearchLabPanel } from '../../components/scout/ScoutResearchLabPanel';
import { ScoutJournalTab } from '../../components/scout/ScoutJournalTab';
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

    fireEvent.click(screen.getByRole('button', { name: /Scout Journal/i }));
    expect(onOpenJournal).toHaveBeenCalledTimes(1);
  });

  it('omits the Scout Journal shortcut button when onViewLabInJournal is omitted', () => {
    const demoAcc = createScoutTestDemoAccount({ nowMs: 1 });
    const summary = computeScoutTestDemoSummary([], [demoAcc], []);
    render(
      <ScoutResearchLabPanel
        summary={summary}
        autoLogAllEnabled={false}
        onToggleAutoLogAll={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: /Scout Journal/i })).toBeNull();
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
    expect(screen.queryByRole('button', { name: /Scout Journal/i })).toBeNull();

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
    expect(screen.getByRole('button', { name: /Scout Journal/i })).toBeTruthy();
    expect(screen.queryByText(/Research Lab Only/i)).toBeNull();
    window.localStorage.clear();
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
});
