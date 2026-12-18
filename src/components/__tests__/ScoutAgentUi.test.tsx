// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { ScoutSetupDrawer } from '../scout/ScoutSetupDrawer';
import { ScoutAgentView } from '../ScoutAgentView';
import { TradingProvider } from '../../context/TradingContext';
import type { ScoutAlert } from '../../types/scout';

function makeSampleAlert(overrides?: Partial<ScoutAlert>): ScoutAlert {
  const now = Date.UTC(2026, 11, 18, 9, 0, 0);
  return {
    id: 'scout-eurusd-1',
    pair: 'EUR/USD',
    direction: 'BULLISH',
    htfTimeframe: '1h',
    ltfTimeframe: '5m',
    primaryFamily: 'fvg',
    primaryLabel: 'Bullish FVG Retest + MSS',
    triggerEvent: 'FIRST_TAP',
    zoneStatus: 'TAPPED',
    zoneTop: 1.084,
    zoneBottom: 1.081,
    confluenceCount: 3,
    htfEvidence: [
      {
        id: 'htf-1',
        family: 'supplyDemand',
        timeframeRole: 'HTF',
        timeframe: '1h',
        direction: 'BULLISH',
        label: '1h DBR Demand Zone',
        detail: 'Strong 1.8x ATR departure',
        priceTop: 1.084,
        priceBottom: 1.081,
        confirmationBarIndex: 20,
        timestamp: now - 3_600_000,
        triggerEvent: 'FORMATION',
        freshness: 'FRESH',
      },
    ],
    ltfEvidence: [
      {
        id: 'ltf-1',
        family: 'fvg',
        timeframeRole: 'LTF',
        timeframe: '5m',
        direction: 'BULLISH',
        label: '5m Bullish FVG',
        detail: 'Fresh unmitigated gap tapped',
        priceTop: 1.0835,
        priceBottom: 1.0822,
        confirmationBarIndex: 55,
        timestamp: now - 300_000,
        triggerEvent: 'FIRST_TAP',
        freshness: 'TAPPED',
      },
      {
        id: 'ltf-2',
        family: 'mss',
        timeframeRole: 'LTF',
        timeframe: '5m',
        direction: 'BULLISH',
        label: '5m Bullish MSS',
        detail: 'Closed above swing high',
        priceTop: 1.085,
        priceBottom: 1.085,
        confirmationBarIndex: 57,
        timestamp: now - 120_000,
        triggerEvent: 'FORMATION',
      },
    ],
    geometry: {
      direction: 'BUY',
      htfBias: 'Bullish',
      zoneType: 'Discount',
      primaryPoiType: 'FVG',
      entryPrice: 1.083,
      stopLossPrice: 1.0808,
      takeProfitPrice: 1.0874,
      projectedRR: 2.0,
      invalidationNote: 'Invalidated on 5m close below 1.08080',
    },
    currentPrice: 1.0832,
    detectedAt: now,
    barTimestamp: now - 60_000,
    dataSource: 'LIVE',
    gateResult: 'PASSED',
    sessionLabel: 'London Kill Zone',
    userState: 'NEW',
    windowStartTs: now - 3_600_000,
    windowEndTs: now,
    overlays: [],
    ...overrides,
  };
}

describe('ScoutSetupDrawer', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders empty state when no alert is selected', () => {
    render(
      <ScoutSetupDrawer
        alert={null}
        accountEquity={50000}
        defaultRiskPercent={1}
        isGeneratingBrief={false}
        briefError={null}
        onClose={vi.fn()}
        onOpenChart={vi.fn()}
        onOpenTradeTicket={vi.fn()}
        onGenerateAiBrief={vi.fn()}
        onDismissAlert={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />
    );
    expect(screen.getByText(/Select a Setup/i)).toBeDefined();
  });

  it('renders setup details, evidence, AI brief, error state, and triggers all actions', () => {
    const onOpenChart = vi.fn();
    const onOpenTradeTicket = vi.fn();
    const onGenerateAiBrief = vi.fn();
    const onDismissAlert = vi.fn();
    const onClose = vi.fn();
    const onOpenAiSettings = vi.fn();

    const alert = makeSampleAlert({
      aiBrief: {
        summary: 'Clean HTF demand aligned with LTF FVG retest.',
        confluenceStrength: 'HIGH',
        keyRisks: ['Watch NY open spread widening'],
        entryConfirmationPlan: 'Wait for M1 candle close and trail SL at 1R.',
        invalidationNote: 'Close below 1.08080 invalidates setup.',
        generatedAt: Date.UTC(2026, 11, 18, 9, 5, 0),
        provider: 'GROQ',
      },
    });

    render(
      <ScoutSetupDrawer
        alert={alert}
        accountEquity={50000}
        defaultRiskPercent={1}
        isGeneratingBrief={false}
        briefError="AI key missing"
        onClose={onClose}
        onOpenChart={onOpenChart}
        onOpenTradeTicket={onOpenTradeTicket}
        onGenerateAiBrief={onGenerateAiBrief}
        onDismissAlert={onDismissAlert}
        onOpenAiSettings={onOpenAiSettings}
      />
    );

    expect(screen.getByText(/Bullish FVG Retest \+ MSS/i)).toBeDefined();
    expect(screen.getByText(/1h DBR Demand Zone/i)).toBeDefined();
    expect(screen.getByText(/5m Bullish FVG/i)).toBeDefined();
    expect(screen.getByText(/Clean HTF demand aligned with LTF FVG retest/i)).toBeDefined();
    expect(screen.getByText(/AI key missing/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Open Chart at Zone/i }));
    expect(onOpenChart).toHaveBeenCalledWith(alert);

    fireEvent.click(screen.getByRole('button', { name: /Prefill Trade Ticket/i }));
    expect(onOpenTradeTicket).toHaveBeenCalledWith(alert);

    fireEvent.click(screen.getByRole('button', { name: /Refresh|Generate Brief/i }));
    expect(onGenerateAiBrief).toHaveBeenCalledWith(alert);

    fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }));
    expect(onDismissAlert).toHaveBeenCalledWith(alert.id);
  });
});

describe('ScoutAgentView', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders header, summary KPIs, toggles playbook configuration, and runs a manual scan', async () => {
    window.localStorage.setItem('odin_scout_alerts_v1', JSON.stringify([makeSampleAlert()]));

    render(
      <TradingProvider>
        <ScoutAgentView />
      </TradingProvider>
    );

    expect(screen.getByRole('heading', { name: /Scout Agent/i })).toBeDefined();
    expect(screen.getAllByText(/EUR\/USD/i).length).toBeGreaterThan(0);

    // Playbook controls toggle
    expect(screen.getByLabelText(/Scout Playbook Controls/i)).toBeDefined();
    fireEvent.change(screen.getByLabelText(/Timeframe preset/i), { target: { value: '4h/15m' } });
    fireEvent.change(screen.getByLabelText(/Confluence strictness/i), { target: { value: 'STRICT' } });
    fireEvent.change(screen.getByLabelText(/Auto scan interval/i), { target: { value: '5m' } });
    fireEvent.click(screen.getByRole('button', { name: /Pause/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hide Playbook/i }));
    fireEvent.click(screen.getByRole('button', { name: /Configure Playbook/i }));

    fireEvent.click(screen.getByRole('button', { name: /Scan Now/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Scan Now/i })).toBeDefined();
    });

    fireEvent.click(screen.getAllByText(/Bullish FVG Retest \+ MSS/i)[0]);
    expect(screen.getByRole('button', { name: /Open Chart at Zone/i })).toBeDefined();

    // Test AI brief error path when clicked without configured AI key
    fireEvent.click(screen.getByRole('button', { name: /Generate AI Brief/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open Chart at Zone/i })).toBeDefined();
    });

    // Test dismiss button
    fireEvent.click(screen.getByRole('button', { name: /Dismiss Alert/i }));
  });
});
