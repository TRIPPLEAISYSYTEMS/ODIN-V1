// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { TradingAccount, Trade } from '../../types/trade';
import type { BrokerConnectionPublic, BrokerAccountSnapshot } from '../../types/broker';

const mockUpdateAccount = vi.fn();
const mockAddTrade = vi.fn();
let mockActiveAccount: TradingAccount;
let mockAccounts: TradingAccount[];
let mockTrades: Trade[];

const mockStrategies = [
  { id: 'strat-ict', name: 'ICT / SMC Precision Playbook', category: 'ICT / SMC', minTargetRR: 2 },
];

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    activeAccount: mockActiveAccount,
    accounts: mockAccounts,
    updateAccount: mockUpdateAccount,
    strategies: mockStrategies,
    trades: mockTrades,
    addTrade: mockAddTrade,
  }),
}));

import { AccountCustomizerModal } from '../../components/AccountCustomizerModal';
import { UpdateNotesModal } from '../../components/UpdateNotesModal';
import {
  LAST_SEEN_UPDATE_NOTE_KEY,
  UPDATE_NOTES,
  getLatestUpdateNote,
  hasUnreadUpdateNote,
  markUpdateNoteSeen,
  readLastSeenUpdateNoteId,
} from '../../data/updateNotes';

const liveAccount: TradingAccount = {
  id: 'acc-live-1',
  name: 'Live Account',
  type: 'LIVE',
  initialBalance: 25000,
  currentBalance: 25000,
  currency: 'USD',
  strategyId: 'strat-ict',
  transactions: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

const propAccount: TradingAccount = {
  id: 'acc-prop-1',
  name: 'FTMO 100K',
  type: 'PROP_FIRM',
  initialBalance: 100000,
  currentBalance: 100000,
  currency: 'USD',
  strategyId: 'strat-ict',
  transactions: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

const scoutLabAccount: TradingAccount = {
  id: 'acc-scout-test-demo',
  name: 'Scout Research Lab (Test Demo)',
  type: 'DEMO',
  initialBalance: 10000,
  currentBalance: 10000,
  currency: 'USD',
  strategyId: 'strat-ict',
  transactions: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

const liveConnection: BrokerConnectionPublic = {
  id: 'brk-live-1',
  userId: 'u1',
  accountId: 'acc-live-1',
  label: 'IC Markets Live MT5',
  platform: 'MT5_EA',
  accountMode: 'LIVE',
  brokerName: 'IC Markets',
  brokerAccountId: '991122',
  currency: 'USD',
  status: 'CONNECTED',
  executionEnabled: true,
  autoSyncEnabled: true,
  credentialLast4: '8a9b',
  bridgeTokenLast4: '8a9b',
  createdAt: '2026-12-31T00:00:00.000Z',
  updatedAt: '2026-12-31T00:00:00.000Z',
};

const propConnection: BrokerConnectionPublic = {
  id: 'brk-prop-1',
  userId: 'u1',
  accountId: 'acc-prop-1',
  label: 'FTMO 100K MT5',
  platform: 'MT5_EA',
  accountMode: 'PROP_FIRM',
  brokerName: 'FTMO',
  brokerAccountId: '554433',
  currency: 'USD',
  status: 'AWAITING_EA',
  executionEnabled: false,
  autoSyncEnabled: true,
  credentialLast4: '1c2d',
  bridgeTokenLast4: '1c2d',
  createdAt: '2026-12-31T00:00:00.000Z',
  updatedAt: '2026-12-31T00:00:00.000Z',
};

const syncSnapshot: BrokerAccountSnapshot = {
  connectionId: 'brk-live-1',
  balance: 25150,
  equity: 25150,
  currency: 'USD',
  openPositions: [],
  recentDeals: [
    {
      brokerExecutionId: 'exec-deal-001',
      orderId: 'ord-001',
      symbol: 'EUR/USD',
      side: 'BUY',
      quantity: 0.1,
      unit: 'LOTS',
      entryPrice: 1.08,
      exitPrice: 1.0815,
      entryExecutedAt: '2026-12-31T08:00:00.000Z',
      exitExecutedAt: '2026-12-31T09:00:00.000Z',
      grossPnL: 150,
      commission: -0.7,
      swap: 0,
      source: 'MT5_EA',
    },
  ],
  capturedAt: '2026-12-31T09:01:00.000Z',
  source: 'MT5_EA',
};

function makeJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AccountCustomizerModal broker/MT5 section and UpdateNotesModal', () => {
  beforeEach(() => {
    mockActiveAccount = liveAccount;
    mockAccounts = [liveAccount, propAccount, scoutLabAccount];
    mockTrades = [];
    mockUpdateAccount.mockReset();
    mockAddTrade.mockReset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('scopes Broker & MT5 connections to the active account with no nested forms and supports sync + trade ticket', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url === '/api/brokers/connections' && method === 'GET') {
          return makeJsonResponse({ connections: [liveConnection, propConnection], snapshots: {} });
        }
        if (url === '/api/brokers/connections/brk-live-1/sync' && method === 'POST') {
          return makeJsonResponse({
            ok: true,
            status: 'CONNECTED',
            message: 'Synced 1 confirmed deal.',
            snapshot: syncSnapshot,
          });
        }
        return makeJsonResponse({ error: `Unexpected ${method} ${url}` }, 404);
      })
    );

    const onClose = vi.fn();
    render(<AccountCustomizerModal isOpen={true} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('IC Markets Live MT5')).toBeDefined();
    });

    // Only liveAccount's connection appears — propAccount's connection is filtered out
    expect(screen.queryByText('FTMO 100K MT5')).toBeNull();

    // Open the inline Broker/MT5 form and verify NO nested <form> exists
    fireEvent.click(screen.getByRole('button', { name: /Connect Broker \/ MT/i }));
    const dialog = screen.getByRole('dialog', { name: /Account Details and Parameters/i });
    expect(dialog.querySelector('form form')).toBeNull();
    // Locked account readout shown instead of cross-account selector
    expect(screen.getByText('Live Account (LIVE)')).toBeDefined();

    // Sync confirmed deal -> calls addTrade once with broker-confirmed metadata
    fireEvent.click(screen.getByRole('button', { name: /^Sync$/i }));
    await waitFor(() => {
      expect(mockAddTrade).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Synced 1 broker-confirmed deal/i)).toBeDefined();
    });

    // Open NativeExecutionModal from the Trade button inside Account Details modal
    fireEvent.click(screen.getByRole('button', { name: /^Trade$/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Native broker order ticket/i })).toBeDefined();
    });
  });

  it('keeps Scout Research Lab demo account isolated from broker connection controls', () => {
    mockActiveAccount = scoutLabAccount;
    const onClose = vi.fn();
    render(<AccountCustomizerModal isOpen={true} onClose={onClose} />);

    expect(screen.getByText(/sandboxed Scout Research Lab test-demo account/i)).toBeDefined();
    expect(screen.queryByRole('button', { name: /Connect Broker \/ MT/i })).toBeNull();
  });

  it('renders UpdateNotesModal and persists read state for user update notes', () => {
    expect(hasUnreadUpdateNote()).toBe(true);
    expect(readLastSeenUpdateNoteId()).toBeNull();

    const onClose = vi.fn();
    const onMarkSeen = vi.fn();
    render(<UpdateNotesModal isOpen={true} onClose={onClose} onMarkSeen={onMarkSeen} />);

    const latest = getLatestUpdateNote();
    expect(UPDATE_NOTES.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('dialog', { name: /What's New and Update Notes/i })).toBeDefined();
    expect(screen.getByText(latest.title)).toBeDefined();
    expect(onMarkSeen).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(LAST_SEEN_UPDATE_NOTE_KEY)).toBe(latest.id);
    expect(hasUnreadUpdateNote()).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Got It/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    markUpdateNoteSeen('older-note-id');
    expect(hasUnreadUpdateNote()).toBe(true);
  });
});
