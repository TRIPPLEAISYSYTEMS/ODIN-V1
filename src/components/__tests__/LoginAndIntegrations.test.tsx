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
        if (url === '/api/ai/models') {
          return new Response(
            JSON.stringify({
              ok: true,
              provider: 'NVIDIA',
              models: [
                { id: 'nvidia/llama-3.1-nemotron-70b-instruct', label: 'Llama 3.1 Nemotron 70B' },
                { id: 'qwen/qwen2.5-72b-instruct', label: 'Qwen 2.5 72B' },
              ],
            }),
            { status: 200 }
          );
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

    // Click Detect Models and pick a discovered model from dropdown
    fireEvent.click(screen.getByRole('button', { name: /Detect Models/i }));
    const modelDropdown = (await screen.findByLabelText(/Available models on your API key/i)) as HTMLSelectElement;
    fireEvent.change(modelDropdown, { target: { value: 'nvidia/llama-3.1-nemotron-70b-instruct' } });
    expect((screen.getByLabelText(/Model ID/i) as HTMLInputElement).value).toBe(
      'nvidia/llama-3.1-nemotron-70b-instruct'
    );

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

    // App-native Supabase env config means Card 5 URL/Anon inputs are NOT present in Settings -> Integrations
    expect(screen.queryByLabelText(/Supabase Project HTTPS URL/i)).toBeNull();
    expect(screen.queryByLabelText(/Supabase Anon Key/i)).toBeNull();
  });

  it('renders dedicated LoginPageView with Google + Email authentication, hides Return to Terminal when signed out, and shows it when signed in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );

    // 1. Signed-out visitor: Return to Terminal & Integration Settings bypass buttons must NOT render
    const { unmount } = render(
      <TradingProvider>
        <LoginPageView />
      </TradingProvider>
    );

    expect(await screen.findByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Sign In with Email/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Email Code/i })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Return to Terminal/i })).toBeNull();
    expect(screen.queryByLabelText(/Supabase Project URL/i)).toBeNull();
    unmount();

    // 2. Signed-in user: Return to Terminal navigates back to dashboard
    authState.session = {
      access_token: 'sb-jwt-token',
      user: { id: 'user-cloud-1', email: 'trader@example.com' },
    };

    let capturedTab = '';
    const TabObserver: React.FC = () => {
      const ctx = useTrading();
      capturedTab = ctx.activeTab;
      return ctx.activeTab === 'login' ? (
        <LoginPageView />
      ) : (
        <div data-testid="terminal-home">
          Dashboard
          <button type="button" onClick={() => ctx.setActiveTab('login')}>
            Open Account Page
          </button>
        </div>
      );
    };

    render(
      <TradingProvider>
        <TabObserver />
      </TradingProvider>
    );

    // Wait for authenticated session hydration to settle onto Dashboard
    await waitFor(() => {
      expect(capturedTab).toBe('dashboard');
    });

    fireEvent.click(screen.getByRole('button', { name: /Open Account Page/i }));
    expect(await screen.findByRole('button', { name: /Return to Terminal/i })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Return to Terminal/i }));

    await waitFor(() => {
      expect(screen.getByTestId('terminal-home')).toBeDefined();
      expect(capturedTab).toBe('dashboard');
    });
  });

  it('replaces the V nav toggle with the ODIN Logo in Header, keeps Database icon inside Settings, and shows ACTIVE/INACTIVE KillZoneBar without killzone name', async () => {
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

    // 1. ODIN Logo image replaces the old V flaming arrow in Header
    expect(header.querySelector('[data-testid="nav-flaming-arrow"]')).toBeNull();
    expect(header.querySelector('img[src*="odin-sigil.png"]')).not.toBeNull();

    // 2. Database icon remains removed from Header and placed inside Settings
    expect(header.querySelector('svg.lucide-database')).toBeNull();
    const settingsHeading = screen.getByRole('heading', { name: /System Settings/i });
    const settingsRoot = settingsHeading.closest('.space-y-6')!;
    expect(settingsRoot.querySelector('svg.lucide-database')).not.toBeNull();

    // 3. ODIN Logo nav toggle expands and collapses navigation menu cleanly
    expect(header.textContent).not.toMatch(/\bNav\b/);
    const navToggle = screen.getByRole('button', { name: /Expand all navigation pages/i });
    expect(navToggle.querySelector('img[src*="odin-sigil.png"]')).not.toBeNull();
    expect(navToggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(navToggle);
    expect(navToggle.getAttribute('aria-expanded')).toBe('true');

    // 4. KillZoneBar omits killzone name and displays strictly ACTIVE or INACTIVE
    const statusBadge = screen.getByLabelText(/Session status:/i);
    expect(statusBadge.textContent).toMatch(/^(ACTIVE|INACTIVE)$/);
    expect(container.textContent).not.toMatch(/London Kill Zone/i);
  });

  it('shows LoginPageView first when signed out, keeps signed-in users persistent across reloads, and returns to login on Sign Out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );

    // 1. Signed-out visitor sees LoginPageView first with no Header/footer
    const firstRender = render(<App />);
    expect(await screen.findByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
    expect(firstRender.container.querySelector('header')).toBeNull();
    expect(firstRender.container.querySelector('footer')).toBeNull();
    firstRender.unmount();

    // 2. Authenticated user returning/reloading lands directly inside the terminal with custom account listbox
    authState.session = {
      access_token: 'sb-jwt-token',
      user: { id: 'user-cloud-1', email: 'trader@example.com' },
    };

    const { container } = render(<App />);

    await waitFor(() => {
      expect(container.querySelector('header')).not.toBeNull();
    });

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

    // Guide, email account profile, and Sign Out now live inside Settings rather than Header
    expect(container.querySelector('header')?.textContent).not.toMatch(/Sign Out|Guide/i);
    expect(container.querySelector('header button[aria-label^="Account profile"]')).toBeNull();

    // Open Settings to access Account profile and Sign Out
    fireEvent.click(screen.getByRole('button', { name: /System & Playbook Settings/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open Quick Start Tutorial/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /Account profile/i })).toBeDefined();
      expect(screen.getByRole('button', { name: /^Sign Out$/i })).toBeDefined();
    });

    // Navigating to account profile opens standalone /login page with Return to Terminal available
    fireEvent.click(screen.getByRole('button', { name: /Account profile/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
      expect(screen.getByRole('heading', { name: /Cloud Account Active/i })).toBeDefined();
    });
    expect(container.querySelector('header')).toBeNull();

    // Return to Terminal restores app shell and / URL
    fireEvent.click(screen.getByRole('button', { name: /Return to Terminal/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
      expect(container.querySelector('header')).not.toBeNull();
    });

    // Opening Settings and clicking Sign Out returns user to /login and locks terminal access
    fireEvent.click(screen.getByRole('button', { name: /System & Playbook Settings/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Sign Out$/i })).toBeDefined();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign Out$/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
      expect(screen.getByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
    });
    expect(container.querySelector('header')).toBeNull();
  });
});
