// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const { mockSupabaseSignUp, mockAuthUser } = vi.hoisted(() => ({
  mockSupabaseSignUp: vi.fn().mockResolvedValue({
    data: { user: { id: 'u1', email: 'trader@example.com' }, session: null },
    error: null,
  }),
  mockAuthUser: { current: null as any },
}));

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      signUp: mockSupabaseSignUp,
      getSession: vi.fn(async () => ({
        data: { session: mockAuthUser.current ? { user: mockAuthUser.current } : null },
      })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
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
  },
  getProductionAppUrl: () => 'https://example.com',
}));

import { ConsentProvider, CONSENT_STORAGE_KEY } from '../../context/ConsentContext';
import { TradingProvider, useTrading } from '../../context/TradingContext';
import { ConsentBanner } from '../../components/ConsentBanner';
import { TradingViewWidget } from '../../components/TradingViewWidget';
import { LegalDocumentView, LegalDocTab } from '../../components/LegalDocumentView';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SupabaseAuthForm } from '../../components/SupabaseAuthForm';
import { DashboardView } from '../../components/DashboardView';
import {
  LEGAL_PLACEHOLDERS,
  MINIMUM_USER_AGE,
  SDK_DISCLOSURE_INVENTORY,
  STORAGE_DISCLOSURE_INVENTORY,
} from '../compliance/legalConfig';
import { createApp } from '../server/app';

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

async function withServer(
  app: ReturnType<typeof createApp>,
  fn: (baseUrl: string) => Promise<void>
) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Compliance, Privacy, Anti-Dark-Pattern & Accessibility Audit', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockAuthUser.current = null;
    mockSupabaseSignUp.mockClear();
    vi.stubGlobal('indexedDB', makeIndexedDBStub());
    document.querySelectorAll('script[src*="tradingview.com"]').forEach((s) => s.remove());
  });

  afterEach(() => {
    cleanup();
  });

  it('exposes business placeholders without fake legal entities and complete SDK/storage inventories', () => {
    expect(LEGAL_PLACEHOLDERS.businessName).toBe('[YOUR BUSINESS NAME]');
    expect(LEGAL_PLACEHOLDERS.supportEmail).toBe('[SUPPORT EMAIL]');
    expect(LEGAL_PLACEHOLDERS.businessAddress).toBe('[BUSINESS ADDRESS]');
    expect(LEGAL_PLACEHOLDERS.jurisdiction).toBe('[JURISDICTION]');
    expect(MINIMUM_USER_AGE).toBeGreaterThanOrEqual(18);
    expect(SDK_DISCLOSURE_INVENTORY.some((s) => s.name.includes('TradingView'))).toBe(true);
    expect(STORAGE_DISCLOSURE_INVENTORY.some((s) => s.keyOrStore === CONSENT_STORAGE_KEY)).toBe(true);
  });

  it('renders all 6 legal/compliance pages (privacy, terms, refund, cookies, legal, unsubscribe)', () => {
    const docs: LegalDocTab[] = ['privacy', 'terms', 'refund', 'cookies', 'legal', 'unsubscribe'];
    for (const doc of docs) {
      const { unmount } = render(
        <ConsentProvider>
          <TradingProvider>
            <LegalDocumentView activeDoc={doc} />
          </TradingProvider>
        </ConsentProvider>
      );
      if (doc === 'privacy') {
        expect(screen.getByText(/1\. Data We Process/i)).toBeTruthy();
        expect(screen.getByText(/\[PRIVACY EMAIL\]/)).toBeTruthy();
      } else if (doc === 'terms') {
        expect(screen.getByText(/2\. Minimum Age Requirement/i)).toBeTruthy();
        expect(screen.getByText(/No Financial Advice/i)).toBeTruthy();
      } else if (doc === 'refund') {
        expect(screen.getByText(/Current Billing Status \(\$0\.00\)/i)).toBeTruthy();
      } else if (doc === 'cookies') {
        expect(screen.getByText(/Cookie & Browser Storage Policy/i)).toBeTruthy();
      } else if (doc === 'legal') {
        expect(screen.getByText(/\[YOUR BUSINESS NAME\]/)).toBeTruthy();
        expect(screen.getByText(/\[JURISDICTION\]/)).toBeTruthy();
        expect(screen.getByText(/\[BUSINESS ADDRESS\]/)).toBeTruthy();
      } else if (doc === 'unsubscribe') {
        expect(screen.getByText(/Email Communication Preferences & Unsubscribe/i)).toBeTruthy();
        expect(screen.getByRole('button', { name: /Unsubscribe from Marketing Emails/i })).toBeTruthy();
      }
      unmount();
    }
  });

  it('blocks third-party TradingView script injection until user grants opt-in consent', async () => {
    const { container } = render(
      <ConsentProvider>
        <TradingProvider>
          <TradingViewWidget showQuickLog={false} />
          <ConsentBanner />
        </TradingProvider>
      </ConsentProvider>
    );

    expect(screen.getByRole('region', { name: /Cookie and Storage Consent/i })).toBeTruthy();
    expect(screen.getByText(/TradingView External Embed Paused/i)).toBeTruthy();
    expect(document.querySelector('script[src*="s3.tradingview.com/tv.js"]')).toBeNull();
    expect(container.querySelector('footer')).toBeNull();

    // Reject non-essential keeps script blocked and hides banner
    fireEvent.click(screen.getByRole('button', { name: /^Reject Non-Essential$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Cookie and Storage Consent/i })).toBeNull();
    });
    expect(document.querySelector('script[src*="s3.tradingview.com/tv.js"]')).toBeNull();
    const savedReject = JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY) || '{}');
    expect(savedReject.status).toBe('saved');
    expect(savedReject.thirdPartyEmbeds).toBe(false);

    // Explicitly opting into TradingView embeds injects s3.tradingview.com/tv.js
    fireEvent.click(screen.getByRole('button', { name: /^Enable TradingView Charts$/i }));
    await waitFor(() => {
      expect(document.querySelector('script[src*="s3.tradingview.com/tv.js"]')).not.toBeNull();
    });
    const savedAccept = JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY) || '{}');
    expect(savedAccept.thirdPartyEmbeds).toBe(true);
  });

  it('keeps sign-up consent & marketing checkboxes unchecked by default and requires 18+ age/legal opt-in', async () => {
    render(
      <ConsentProvider>
        <TradingProvider>
          <SupabaseAuthForm variant="page" />
        </TradingProvider>
      </ConsentProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /^Sign Up$/i }));

    const ageCheckbox = screen.getByRole('checkbox', {
      name: new RegExp(`I confirm that I am at least ${MINIMUM_USER_AGE} years old`, 'i'),
    }) as HTMLInputElement;
    const marketingCheckbox = screen.getByRole('checkbox', {
      name: /Send me product updates and release notifications/i,
    }) as HTMLInputElement;

    expect(ageCheckbox.checked).toBe(false);
    expect(marketingCheckbox.checked).toBe(false);

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'trader@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'Password123!' },
    });

    const submitBtn = document.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn).not.toBeNull();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/at least 18 years old/i);
    });
    expect(mockSupabaseSignUp).not.toHaveBeenCalled();

    fireEvent.click(ageCheckbox);
    fireEvent.click(marketingCheckbox);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockSupabaseSignUp).toHaveBeenCalledTimes(1);
    });
    const callArgs = mockSupabaseSignUp.mock.calls[0][0];
    expect(callArgs.options.data.age_confirmed).toBe(true);
    expect(callArgs.options.data.marketing_opt_in).toBe(true);
    expect(typeof callArgs.options.data.age_confirmed_at).toBe('string');
  });

  it('traps keyboard focus in ConfirmDialog, closes on Escape, and restores focus to trigger', async () => {
    const FocusHost: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Confirm Trigger
          </button>
          <ConfirmDialog
            isOpen={open}
            title="Confirm Action"
            message="Delete sample item?"
            onConfirm={() => setOpen(false)}
            onCancel={() => setOpen(false)}
          />
        </div>
      );
    };

    render(<FocusHost />);
    const trigger = screen.getByRole('button', { name: /Open Confirm Trigger/i });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog');
    const cancelBtn = screen.getByRole('button', { name: /^Cancel$/i });
    const confirmBtn = screen.getByRole('button', { name: /^Confirm$/i });
    const closeBtn = screen.getByRole('button', { name: /Close confirmation dialog/i });

    await waitFor(() => {
      expect(document.activeElement).toBe(cancelBtn);
    });

    confirmBtn.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('handles POST /api/account/preferences and DELETE /api/account cleanly in cloud mode', async () => {
    const deleteUserSpy = vi.fn().mockResolvedValue({ error: null });
    const updateUserByIdSpy = vi.fn().mockResolvedValue({ error: null });
    const deletedTables: string[] = [];

    const mockSupabaseUserClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-del-1', email: 'del@example.com' } },
          error: null,
        }),
      },
    };

    const mockSupabaseAdmin = {
      from: vi.fn((table: string) => ({
        update: vi.fn(() => ({
          eq: vi.fn(async () => ({ error: null })),
        })),
        delete: vi.fn(() => ({
          eq: vi.fn(async () => {
            deletedTables.push(table);
            return { error: null };
          }),
        })),
      })),
      auth: {
        admin: {
          updateUserById: updateUserByIdSpy,
          deleteUser: deleteUserSpy,
        },
      },
    };

    const deleteRowSpy = vi.fn(async () => {});
    const mockSecretStore = {
      getRow: vi.fn(async () => null),
      listRows: vi.fn(async () => []),
      upsertRow: vi.fn(async () => {}),
      deleteRow: deleteRowSpy,
    };

    const app = createApp({
      supabaseClient: mockSupabaseUserClient,
      supabaseAdminClient: mockSupabaseAdmin,
      vaultMasterKey: Buffer.alloc(32, 7).toString('base64'),
      secretStore: mockSecretStore,
    });

    await withServer(app, async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/account`, { method: 'DELETE' });
      expect(unauth.status).toBe(401);

      const badPref = await fetch(`${baseUrl}/api/account/preferences`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      expect(badPref.status).toBe(400);

      const prefResp = await fetch(`${baseUrl}/api/account/preferences`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ marketingOptIn: false }),
      });
      expect(prefResp.status).toBe(200);
      const prefJson = await prefResp.json();
      expect(prefJson.ok).toBe(true);
      expect(prefJson.marketingOptIn).toBe(false);
      expect(updateUserByIdSpy).toHaveBeenCalledWith('user-del-1', {
        user_metadata: { marketing_opt_in: false },
      });

      const delResp = await fetch(`${baseUrl}/api/account`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test-jwt' },
      });
      expect(delResp.status).toBe(200);
      const delJson = await delResp.json();
      expect(delJson.ok).toBe(true);
      expect(deleteRowSpy).toHaveBeenCalled();
      expect(deletedTables).toContain('trades');
      expect(deletedTables).toContain('profiles');
      expect(deleteUserSpy).toHaveBeenCalledWith('user-del-1');
    });
  });

  it('wipes local browser data and sets completion notice on requestAccountAndDataDeletion', async () => {
    localStorage.setItem('odin_trading_trades_v1', JSON.stringify([]));
    localStorage.setItem('odin_vault_notice_v1', 'seen');

    const Probe: React.FC = () => {
      const { requestAccountAndDataDeletion, accountDeletionNotice } = useTrading();
      return (
        <div>
          <button type="button" onClick={() => requestAccountAndDataDeletion(true)}>
            Wipe Data
          </button>
          {accountDeletionNotice && <div role="status">{accountDeletionNotice.message}</div>}
        </div>
      );
    };

    render(
      <ConsentProvider>
        <TradingProvider>
          <Probe />
        </TradingProvider>
      </ConsentProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /^Wipe Data$/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/deleted/i);
    });
    expect(localStorage.getItem('odin_vault_notice_v1')).toBeNull();
  });

  it('renders restored EquityCurveChart and BreakdownCharts inside DashboardView and filters by viewMode', async () => {
    const DashboardProbe: React.FC = () => {
      const { loadSampleTrades, trades } = useTrading();
      return (
        <div>
          {trades.length === 0 && (
            <button type="button" onClick={() => loadSampleTrades()}>
              Seed Trades
            </button>
          )}
          <DashboardView />
        </div>
      );
    };

    render(
      <ConsentProvider>
        <TradingProvider>
          <DashboardProbe />
        </TradingProvider>
      </ConsentProvider>
    );

    const seedBtn = screen.queryByRole('button', { name: /^Seed Trades$/i });
    if (seedBtn) {
      fireEvent.click(seedBtn);
    }

    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Equity Curve Growth/i })).toBeTruthy();
      expect(screen.getByText(/Edge Distribution & Asset Breakdown/i)).toBeTruthy();
      expect(screen.getByText(/Macro News Blackout/i)).toBeTruthy();
      expect(screen.getByText(/Recent Setups/i)).toBeTruthy();
    });

    const viewSelect = screen.getByLabelText(/Dashboard View Filter/i) as HTMLSelectElement;
    fireEvent.change(viewSelect, { target: { value: 'JOURNAL' } });
    expect(screen.queryByRole('region', { name: /Equity Curve Growth/i })).toBeNull();
    expect(screen.queryByText(/Macro News Blackout/i)).toBeNull();
    expect(screen.getByText(/Recent Setups/i)).toBeTruthy();

    fireEvent.change(viewSelect, { target: { value: 'PERFORMANCE' } });
    expect(screen.getByRole('region', { name: /Equity Curve Growth/i })).toBeTruthy();
    expect(screen.getByText(/Edge Distribution & Asset Breakdown/i)).toBeTruthy();
    expect(screen.queryByText(/Recent Setups/i)).toBeNull();

    fireEvent.change(viewSelect, { target: { value: 'NEWS' } });
    expect(screen.getByText(/Macro News Blackout/i)).toBeTruthy();
    expect(screen.queryByText(/Edge Distribution & Asset Breakdown/i)).toBeNull();
  });
});
