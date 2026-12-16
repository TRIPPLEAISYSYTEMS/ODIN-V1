// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { DEFAULT_AI_MODELS } from '../../lib/config/defaults';

const { authState } = vi.hoisted(() => ({
  authState: {
    session: null as any,
  },
}));

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: authState.session } })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signInWithOAuth: vi.fn(),
      exchangeCodeForSession: vi.fn(),
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signInWithOtp: vi.fn(),
      verifyOtp: vi.fn(),
      signOut: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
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
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({ configured: true, url: 'https://proj.supabase.co' })),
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
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { IntegrationsSection } from '../settings/IntegrationsSection';
import { LoginPageView } from '../LoginPageView';
import { Header } from '../Header';
import { KillZoneBar } from '../KillZoneBar';
import { SettingsView } from '../SettingsView';
import App from '../../App';

describe('Dedicated LoginPageView & IntegrationsSection Routing/Draft Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    authState.session = null;
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('uses verified default NVIDIA model, clears stale aiBaseUrl when switching providers, and sends unsaved drafts to Cloud Vault test endpoints', async () => {
    expect(DEFAULT_AI_MODELS.NVIDIA).toBe('meta/llama-3.3-70b-instruct');

    authState.session = {
      access_token: 'sb-jwt-token',
      user: { id: 'user-cloud-1', email: 'trader@example.com' },
    };

    const recordedRequests: Array<{ url: string; method: string; body: any }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        const method = (init?.method || 'GET').toUpperCase();
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        recordedRequests.push({ url, method, body });

        if (url === '/api/healthz') {
          return new Response(
            JSON.stringify({ ok: true, cloudAuthEnabled: true, serverVaultEnabled: true }),
            { status: 200 }
          );
        }
        if (url === '/api/secrets') {
          return new Response(JSON.stringify({ secrets: [] }), { status: 200 });
        }
        if (url === '/api/secrets/ai/test') {
          return new Response(JSON.stringify({ ok: true, status: 'PASSED', message: 'AI provider verified.' }), { status: 200 });
        }
        if (url === '/api/secrets/marketdata/test') {
          return new Response(JSON.stringify({ ok: true, status: 'PASSED', message: 'Received 5 candle(s) from TwelveData.' }), { status: 200 });
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    render(
      <TradingProvider>
        <IntegrationsSection />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Encrypted Server Vault Active/i)).toBeDefined();
    });

    // Switch to Custom OpenAI API first (sets defaultBaseUrl), then switch to NVIDIA NIM (must clear stale aiBaseUrl!)
    fireEvent.click(screen.getByRole('button', { name: /Custom \/ Local OpenAI API/i }));
    const baseUrlInput = screen.getByLabelText(/Custom Base URL/i) as HTMLInputElement;
    expect(baseUrlInput.value).toBe('http://localhost:11434/v1');

    fireEvent.click(screen.getByRole('button', { name: /NVIDIA NIM/i }));
    expect(baseUrlInput.value).toBe('');
    expect((screen.getByLabelText(/Model ID/i) as HTMLInputElement).value).toBe('meta/llama-3.3-70b-instruct');

    // Enter unsaved NVIDIA API key and test WITHOUT saving first
    fireEvent.change(screen.getByLabelText(/NVIDIA API Key/i), {
      target: { value: 'nv-unsaved-draft-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Test Connection/i }));

    await waitFor(() => {
      expect(screen.getByText(/AI provider verified\./i)).toBeDefined();
    });

    const aiTestCall = recordedRequests.find((r) => r.url === '/api/secrets/ai/test');
    expect(aiTestCall).toBeTruthy();
    expect(aiTestCall!.body).toEqual({
      provider: 'NVIDIA',
      model: 'meta/llama-3.3-70b-instruct',
      baseUrl: '',
      apiKey: 'nv-unsaved-draft-key',
    });

    // Select TwelveData, enter unsaved API key, and click Test Market Feed
    fireEvent.change(screen.getByLabelText(/Market Data Provider/i), {
      target: { value: 'TWELVEDATA' },
    });
    fireEvent.change(screen.getByLabelText(/TWELVEDATA API Key/i), {
      target: { value: 'td-unsaved-draft-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Test Market Feed/i }));

    await waitFor(() => {
      expect(screen.getByText(/Received 5 candle\(s\) from TwelveData\./i)).toBeDefined();
    });

    const tdTestCall = recordedRequests.find((r) => r.url === '/api/secrets/marketdata/test');
    expect(tdTestCall).toBeTruthy();
    expect(tdTestCall!.body).toEqual({
      provider: 'TWELVEDATA',
      apiKey: 'td-unsaved-draft-key',
      accountId: '',
      oandaEnvironment: 'practice',
    });
  });

  it('renders dedicated LoginPageView with Google + Email authentication and Return to Terminal navigation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );

    let capturedTab = '';
    const TabObserver: React.FC = () => {
      const ctx = useTrading();
      capturedTab = ctx.activeTab;
      React.useEffect(() => {
        ctx.setActiveTab('login');
      }, []);
      return ctx.activeTab === 'login' ? <LoginPageView /> : <div data-testid="terminal-home">Dashboard</div>;
    };

    render(
      <TradingProvider>
        <TabObserver />
      </TradingProvider>
    );

    expect(await screen.findByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Sign In with Email/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Email Code/i })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Return to Terminal/i }));

    await waitFor(() => {
      expect(screen.getByTestId('terminal-home')).toBeDefined();
      expect(capturedTab).toBe('dashboard');
    });
  });

  it('enforces UI declutter checklist: no logo or Database icon in Header, flaming up/down nav arrow, Database inside Settings, and ACTIVE/INACTIVE KillZoneBar without killzone name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );

    const { container } = render(
      <TradingProvider>
        <Header />
        <KillZoneBar />
        <SettingsView />
      </TradingProvider>
    );

    const header = container.querySelector('header')!;
    expect(header).toBeTruthy();

    // 1. Logo removed from Header
    expect(header.querySelector('img[alt="ODIN Sigil"]')).toBeNull();

    // 2. Database icon removed from Header and placed inside Settings
    expect(header.querySelector('svg.lucide-database')).toBeNull();
    const settingsHeading = screen.getByRole('heading', { name: /System Settings/i });
    const settingsRoot = settingsHeading.closest('.space-y-6')!;
    expect(settingsRoot.querySelector('svg.lucide-database')).not.toBeNull();

    // 3. Flaming iconic arrow replaces Nav text button and flips down -> up
    expect(header.textContent).not.toMatch(/\bNav\b/);
    const navToggle = screen.getByRole('button', { name: /Expand all navigation pages/i });
    const arrowSvg = navToggle.querySelector('[data-testid="nav-flaming-arrow"]');
    expect(arrowSvg).not.toBeNull();
    expect(arrowSvg?.getAttribute('data-direction')).toBe('down');
    expect(navToggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(navToggle);
    expect(navToggle.getAttribute('aria-expanded')).toBe('true');
    expect(arrowSvg?.getAttribute('data-direction')).toBe('up');

    // 4. KillZoneBar omits killzone name and displays strictly ACTIVE or INACTIVE
    const statusBadge = screen.getByLabelText(/Session status:/i);
    expect(statusBadge.textContent).toMatch(/^(ACTIVE|INACTIVE)$/);
    expect(container.textContent).not.toMatch(/London Kill Zone/i);
  });

  it('renders /login as a standalone page outside the trading app shell and uses an ODIN-themed account selection popup', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );

    const { container } = render(<App />);

    // Header uses themed custom listbox popup instead of native <select>
    const header = container.querySelector('header')!;
    expect(header.querySelector('select')).toBeNull();

    const accountTrigger = screen.getByRole('button', { name: /Active Trading Account/i });
    expect(accountTrigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(accountTrigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(accountTrigger);
    expect(accountTrigger.getAttribute('aria-expanded')).toBe('true');
    const listbox = screen.getByRole('listbox', { name: /Trading Accounts/i });
    expect(listbox).toBeDefined();
    expect(screen.getAllByRole('option').length).toBeGreaterThanOrEqual(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: /Trading Accounts/i })).toBeNull();

    // Navigating to Sign In opens standalone /login page with no Header, KillZoneBar, or footer
    fireEvent.click(screen.getByRole('button', { name: /Sign in with Google or Email/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
      expect(screen.getByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
    });
    expect(container.querySelector('header')).toBeNull();
    expect(container.querySelector('footer')).toBeNull();
    expect(screen.queryByLabelText(/Session status:/i)).toBeNull();

    // Return to Terminal restores app shell and / URL
    fireEvent.click(screen.getByRole('button', { name: /Return to Terminal/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
      expect(container.querySelector('header')).not.toBeNull();
    });
  });
});
