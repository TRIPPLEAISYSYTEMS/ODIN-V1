// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    configured: true,
    session: {
      user: {
        id: 'user-test-1',
        email: 'trader@odin.test',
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
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { SettingsPanel } from '../SettingsPanel';
import { TradeModal } from '../TradeModal';
import { RiskRulesHub } from '../RiskRulesHub';
import { Header } from '../Header';
import { AlertAndWebhookCenter } from '../AlertAndWebhookCenter';

const TradeModalAndSettingsHarness: React.FC = () => {
  const {
    activeTab,
    openCreateTradeModal,
    isTradeModalOpen,
    trades,
  } = useTrading();

  return (
    <div>
      <div data-testid="active-tab">{activeTab}</div>
      <div data-testid="trade-modal-open">{String(isTradeModalOpen)}</div>
      <div data-testid="trades-count">{trades.length}</div>
      <div data-testid="latest-checklist">
        {trades[0]?.preTradingChecklist ? JSON.stringify(trades[0].preTradingChecklist) : ''}
      </div>
      <button type="button" onClick={() => openCreateTradeModal()}>
        Open Log Trade Modal
      </button>
      {activeTab === 'settings' && <SettingsPanel mode="page" />}
      <TradeModal />
    </div>
  );
};

const CrossAppLinksHarness: React.FC<{ alertOpen?: boolean }> = ({ alertOpen = false }) => {
  const { activeTab, setActiveTab } = useTrading();
  return (
    <div>
      <div data-testid="active-tab">{activeTab}</div>
      <Header />
      <RiskRulesHub />
      <AlertAndWebhookCenter isOpen={alertOpen} onClose={vi.fn()} livePriceFeedAvailable={false} />
      {activeTab === 'settings' && <SettingsPanel mode="page" />}
      <button type="button" onClick={() => setActiveTab('risk_rules')}>
        Back to Risk Rules
      </button>
    </div>
  );
};

describe('Pre-Trading Checklist & Clickable Settings Section Links', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('edits pre-trading checklist in Settings, syncs to TradeModal, enforces strict mode when enabled, and saves checked state', async () => {
    render(
      <TradingProvider>
        <SettingsPanel mode="page" />
        <TradeModalAndSettingsHarness />
      </TradingProvider>
    );

    // Wait for initial async auth session check to unlock protected navigation
    await waitFor(() => {
      expect(screen.getByTestId('active-tab').textContent).toBe('dashboard');
    });

    // Switch to Pre-Trading Checklist tab in Settings
    fireEvent.click(screen.getByRole('button', { name: /Pre-Trading Checklist/i }));

    // Enable strict enforcement of required items
    const strictToggle = screen.getByLabelText(/Require mandatory pre-trading checklist items/i) as HTMLInputElement;
    expect(strictToggle.checked).toBe(false);
    fireEvent.click(strictToggle);
    await waitFor(() => {
      expect(strictToggle.checked).toBe(true);
    });

    // Add a custom required checklist item
    fireEvent.change(screen.getByLabelText(/New pre-trading checklist item/i), {
      target: { value: 'Verify DXY SMT divergence before entry' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Checklist Item/i }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Verify DXY SMT divergence before entry')).toBeDefined();
    });

    // Open TradeModal to log a trade
    fireEvent.click(screen.getByRole('button', { name: /Open Log Trade Modal/i }));

    const dialog = await screen.findByRole('dialog', { name: /Log New ODIN Trade/i });
    const modalQueries = within(dialog);

    // Verify new custom item appears and "Check All" does NOT appear (preserves phase7 constraint)
    expect(modalQueries.getByText('Verify DXY SMT divergence before entry')).toBeDefined();
    expect(modalQueries.queryByText('Check All')).toBeNull();
    expect(modalQueries.getByText('0/6 Checked')).toBeDefined();

    // Try submitting while required items are unchecked -> blocked by strict mode
    fireEvent.click(modalQueries.getByRole('button', { name: /Save & Sync Trade/i }));

    await waitFor(() => {
      expect(modalQueries.getByText(/Pre-Trading Checklist incomplete/i)).toBeDefined();
      expect(screen.getByTestId('trades-count').textContent).toBe('0');
    });

    // Check all pre-trading checklist checkboxes inside the Pre-Trading Checklist section
    const checklistSection = modalQueries.getByRole('region', { name: 'Pre-Trading Checklist' });
    const checkboxes = checklistSection.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(6);
    checkboxes.forEach((cb) => {
      if (!(cb as HTMLInputElement).checked) {
        fireEvent.click(cb);
      }
    });

    expect(modalQueries.getByText('6/6 Checked')).toBeDefined();

    // Submit again -> succeeds and persists preTradingChecklist
    fireEvent.click(modalQueries.getByRole('button', { name: /Save & Sync Trade/i }));

    await waitFor(() => {
      expect(screen.getByTestId('trades-count').textContent).toBe('1');
    });

    const savedChecklistJson = screen.getByTestId('latest-checklist').textContent || '{}';
    const savedChecklist = JSON.parse(savedChecklistJson) as Record<string, boolean>;
    expect(Object.values(savedChecklist).filter(Boolean).length).toBe(6);
  });

  it('closes TradeModal and navigates straight to Pre-Trading Checklist or Risk Rules section when clicking Editable in Settings', async () => {
    render(
      <TradingProvider>
        <TradeModalAndSettingsHarness />
      </TradingProvider>
    );

    // Wait for initial async auth session hydration
    await waitFor(() => {
      expect(screen.getByTestId('active-tab').textContent).toBe('dashboard');
    });

    // Open TradeModal
    fireEvent.click(screen.getByRole('button', { name: /Open Log Trade Modal/i }));
    await waitFor(() => {
      expect(screen.getByTestId('trade-modal-open').textContent).toBe('true');
    });

    // Two "Editable in Settings" buttons exist in TradeModal:
    // [0] Pre-Trading Checklist -> 'checklist', [1] System Rules -> 'risk'
    const editableButtons = screen.getAllByRole('button', { name: /Editable in Settings/i });
    expect(editableButtons.length).toBe(2);

    fireEvent.click(editableButtons[0]);

    await waitFor(() => {
      expect(screen.getByTestId('trade-modal-open').textContent).toBe('false');
      expect(screen.getByTestId('active-tab').textContent).toBe('settings');
      expect(screen.getByRole('region', { name: /Pre-Trading Checklist Configuration/i })).toBeDefined();
    });

    // Reopen TradeModal and click the second "Editable in Settings" (System Rules -> 'risk')
    fireEvent.click(screen.getByRole('button', { name: /Open Log Trade Modal/i }));
    await waitFor(() => {
      expect(screen.getByTestId('trade-modal-open').textContent).toBe('true');
    });

    const editableButtons2 = screen.getAllByRole('button', { name: /Editable in Settings/i });
    fireEvent.click(editableButtons2[1]);

    await waitFor(() => {
      expect(screen.getByTestId('trade-modal-open').textContent).toBe('false');
      expect(screen.getByTestId('active-tab').textContent).toBe('settings');
      expect(screen.getByRole('region', { name: /Current Active Trade Plan and Rules/i })).toBeDefined();
    });
  });

  it('routes clickable Settings buttons in RiskRulesHub, Header, and AlertAndWebhookCenter directly to their specified Settings sections', async () => {
    render(
      <TradingProvider>
        <CrossAppLinksHarness alertOpen={true} />
      </TradingProvider>
    );

    // Wait for initial async auth session hydration
    await waitFor(() => {
      expect(screen.getByTestId('active-tab').textContent).toBe('dashboard');
    });

    // RiskRulesHub has 5 clickable "Editable in Settings" buttons:
    // 0 -> Section 2 Hard Risk Gates ('risk')
    // 1 -> Section 6 Entry Confluence ('risk')
    // 2 -> Section 7 Kill Zone Window ('sessions')
    // 3 -> Section 8 News Blackout ('risk')
    // 4 -> Section 10 Active Pairs ('pairs')
    const hubButtons = screen.getAllByRole('button', { name: /Editable in Settings/i });
    expect(hubButtons.length).toBe(5);

    // Click Kill Zone Window "Editable in Settings" -> should open Settings on Sessions & Timezone tab
    fireEvent.click(hubButtons[2]);
    await waitFor(() => {
      expect(screen.getByTestId('active-tab').textContent).toBe('settings');
      expect(screen.getByText(/Primary Execution Window & Trading Day Boundary/i)).toBeDefined();
    });

    // Click Active Pairs Traded "Editable in Settings" -> should open Settings on Active Trading Pairs tab
    fireEvent.click(hubButtons[4]);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Manage Instrument Registry/i })).toBeDefined();
    });

    // Click Header account dropdown -> Manage All -> should open Settings on Trading Accounts tab
    fireEvent.click(screen.getByRole('button', { name: /Active Trading Account/i }));
    fireEvent.click(screen.getByRole('button', { name: /Manage All/i }));
    await waitFor(() => {
      expect(screen.getByText(/Multi-Account & Cash Flow Management/i)).toBeDefined();
    });

    // Click AlertAndWebhookCenter "Open Settings → Integrations & Secrets" -> opens ai_keys tab
    const alertSettingsBtns = screen.getAllByRole('button', { name: /Open Settings → Integrations & Secrets/i });
    fireEvent.click(alertSettingsBtns[0]);
    await waitFor(() => {
      expect(screen.getByTestId('active-tab').textContent).toBe('settings');
      expect(screen.getByText(/Select your model provider, model ID, and bring-your-own API key/i)).toBeDefined();
    });
  });
});
