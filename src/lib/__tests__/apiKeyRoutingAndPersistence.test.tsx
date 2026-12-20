// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { DEFAULT_USER_SETTINGS, UserSettings } from '../../types/trade';

const { mockDbState, authCallbacks } = vi.hoisted(() => ({
  mockDbState: {
    session: null as any,
    userClientVaultRows: new Map<string, any>(),
    userSettingsRows: new Map<string, any>(),
    simulateMissingUserClientVaultTable: false,
  },
  authCallbacks: new Set<(event: string, session: any) => void>(),
}));

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: mockDbState.session } })),
      onAuthStateChange: vi.fn((cb: (event: string, session: any) => void) => {
        authCallbacks.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: vi.fn(() => {
                authCallbacks.delete(cb);
              }),
            },
          },
        };
      }),
      signOut: vi.fn(async () => {
        mockDbState.session = null;
      }),
    },
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn((_col: string, val: string) => ({
          order: vi.fn(async () => ({ data: [], error: null })),
          single: vi.fn(async () => {
            if (table === 'user_client_vault') {
              if (mockDbState.simulateMissingUserClientVaultTable) {
                return { data: null, error: { code: '42P01', message: 'relation "user_client_vault" does not exist' } };
              }
              const row = mockDbState.userClientVaultRows.get(val);
              return row ? { data: row, error: null } : { data: null, error: { code: 'PGRST116' } };
            }
            if (table === 'user_settings') {
              const row = mockDbState.userSettingsRows.get(val);
              return row ? { data: row, error: null } : { data: null, error: { code: 'PGRST116' } };
            }
            return { data: null, error: { code: 'PGRST116' } };
          }),
        })),
      })),
      upsert: vi.fn(async (payload: any) => {
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const r of rows) {
          if (table === 'user_client_vault') {
            if (mockDbState.simulateMissingUserClientVaultTable) {
              return { error: { code: '42P01', message: 'relation "user_client_vault" does not exist' } };
            }
            mockDbState.userClientVaultRows.set(r.user_id, r);
          } else if (table === 'user_settings') {
            const existing = mockDbState.userSettingsRows.get(r.user_id) || {};
            mockDbState.userSettingsRows.set(r.user_id, { ...existing, ...r });
          }
        }
        return { error: null };
      }),
      delete: vi.fn(() => ({
        eq: vi.fn((_col: string, val: string) => {
          if (table === 'user_client_vault') {
            mockDbState.userClientVaultRows.delete(val);
          }
          return {
            eq: vi.fn(async () => ({ error: null })),
            then: (resolve: any) => resolve({ error: null }),
          };
        }),
      })),
    })),
  },
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({ configured: true, url: 'https://proj.supabase.co' })),
  subscribeSupabaseConfig: vi.fn(() => () => {}),
}));

vi.mock('../db', () => ({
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
import { IntegrationsSection } from '../../components/settings/IntegrationsSection';
import {
  clearLocalVault,
  getLocalSecrets,
  setLocalSecretsInMemory,
} from '../localVault';
import {
  getAiHeadersAsync,
  getMarketHeadersAsync,
  registerServerVaultProbe,
  setServerVaultEnabled,
} from '../aiClient';
import { decryptUserSecretBundleFromDb, encryptUserSecretBundleForDb } from '../userSecretDb';

describe('API Key Routing, Provider Isolation & Per-User Encrypted DB Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLocalVault();
    setServerVaultEnabled(false);
    registerServerVaultProbe(null);
    mockDbState.session = null;
    mockDbState.userClientVaultRows.clear();
    mockDbState.userSettingsRows.clear();
    mockDbState.simulateMissingUserClientVaultTable = false;
    authCallbacks.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('retains x-ai-api-key and x-market-api-key headers before/after healthz resolves when serverVaultEnabled is false', async () => {
    mockDbState.session = {
      access_token: 'sb-jwt-alice',
      user: { id: 'user-alice-1', email: 'alice@example.com' },
    };

    let resolveHealthz!: () => void;
    const delayedHealthz = new Promise<void>((resolve) => {
      resolveHealthz = resolve;
    });
    registerServerVaultProbe(delayedHealthz);

    setLocalSecretsInMemory({
      aiApiKey: 'gsk_alice_groq_9999',
      aiApiKeysByProvider: { GROQ: 'gsk_alice_groq_9999' },
      marketApiKey: 'td_alice_key_8888',
      marketApiKeysByProvider: { TWELVEDATA: 'td_alice_key_8888' },
    });

    const testSettings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'GROQ',
        apiKey: '',
        model: 'llama-3.3-70b-versatile',
        baseUrl: 'https://api.groq.com/openai/v1',
      },
      marketDataConfig: {
        provider: 'TWELVEDATA',
        apiKey: '',
        oandaAccountId: '',
        oandaEnv: 'practice',
      },
    };

    setTimeout(() => {
      setServerVaultEnabled(false);
      resolveHealthz();
    }, 10);

    const [aiHeaders, marketHeaders] = await Promise.all([
      getAiHeadersAsync(testSettings),
      getMarketHeadersAsync(testSettings),
    ]);

    expect(aiHeaders['x-ai-provider']).toBe('GROQ');
    expect(aiHeaders['x-ai-api-key']).toBe('gsk_alice_groq_9999');
    expect(aiHeaders['Authorization']).toBe('Bearer sb-jwt-alice');
    expect(marketHeaders['x-market-provider']).toBe('TWELVEDATA');
    expect(marketHeaders['x-market-api-key']).toBe('td_alice_key_8888');
  });

  it('keeps Groq selection sticky across unrelated updateSettings calls, isolates provider keys, and preserves saved provider keys', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url === '/api/healthz') {
          return new Response(JSON.stringify({ ok: true, cloudAuthEnabled: false, serverVaultEnabled: false }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return null;
    };

    render(
      <TradingProvider>
        <Probe />
        <IntegrationsSection />
      </TradingProvider>
    );

    // Save a Gemini key first
    fireEvent.change(screen.getByLabelText(/GEMINI API Key/i), {
      target: { value: 'AIzaGeminiKey1111' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save AI Settings/i }));

    await waitFor(() => {
      expect(screen.getByText(/Configured ••••1111/i)).toBeDefined();
    });

    // Switch provider preset to Groq
    fireEvent.click(screen.getByRole('button', { name: /Groq.*LPU inference/i }));

    // Groq should show Not set (must NOT show Gemini's ••••1111)
    expect(screen.getByLabelText(/GROQ API Key/i)).toBeDefined();
    expect(screen.queryByText(/Configured ••••1111/i)).toBeNull();

    // Unrelated updateSettings call must NOT reset Groq back to Gemini
    act(() => {
      ctx.updateSettings({ maxDailyTrades: 9 });
    });

    expect(screen.getByLabelText(/GROQ API Key/i)).toBeDefined();
    expect((screen.getByLabelText(/Model ID/i) as HTMLInputElement).value).toBe('llama-3.3-70b-versatile');

    // Save a Groq key
    fireEvent.change(screen.getByLabelText(/GROQ API Key/i), {
      target: { value: 'gsk_groq_saved_2222' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save AI Settings/i }));

    await waitFor(() => {
      expect(screen.getByText(/Configured ••••2222/i)).toBeDefined();
      expect(ctx.settings.aiConfig.provider).toBe('GROQ');
      expect(ctx.settings.aiConfig.apiKey).toBe('gsk_groq_saved_2222');
      expect(getLocalSecrets().aiApiKeysByProvider).toEqual({
        GEMINI: 'AIzaGeminiKey1111',
        GROQ: 'gsk_groq_saved_2222',
      });
    });
  });

  it('persists Groq and TwelveData keys encrypted per user in Supabase across logout/login and isolates User A from User B', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url === '/api/healthz') {
          return new Response(JSON.stringify({ ok: true, cloudAuthEnabled: true, serverVaultEnabled: false }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    mockDbState.session = {
      access_token: 'sb-jwt-alice',
      user: { id: 'user-alice-persist', email: 'alice@example.com' },
    };

    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return null;
    };

    const view1 = render(
      <TradingProvider>
        <Probe />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx.user?.id).toBe('user-alice-persist');
    });

    await act(async () => {
      const r1 = await ctx.saveIntegrationSecret('ai', {
        provider: 'GROQ',
        apiKey: 'gsk_alice_secret_7777',
        model: 'llama-3.3-70b-versatile',
        baseUrl: 'https://api.groq.com/openai/v1',
      });
      expect(r1.ok).toBe(true);

      const r2 = await ctx.saveIntegrationSecret('marketdata', {
        provider: 'TWELVEDATA',
        apiKey: 'td_alice_secret_6666',
      });
      expect(r2.ok).toBe(true);
    });

    // Stored DB row is encrypted ciphertext (never plaintext)
    const vaultRow = mockDbState.userClientVaultRows.get('user-alice-persist');
    expect(vaultRow).toBeDefined();
    const serializedDbRow = JSON.stringify(vaultRow);
    expect(serializedDbRow).not.toContain('gsk_alice_secret_7777');
    expect(serializedDbRow).not.toContain('td_alice_secret_6666');

    // Verify User B cannot decrypt User A's encrypted envelope
    const foreignDecrypt = await decryptUserSecretBundleFromDb('user-bob-other', vaultRow.encrypted_payload);
    expect(foreignDecrypt).toBeNull();

    // Sign out User A (wipes in-memory & local vault)
    await act(async () => {
      await ctx.signOutUser();
    });
    expect(getLocalSecrets().aiApiKey).toBeUndefined();
    expect(getLocalSecrets().marketApiKey).toBeUndefined();

    // Simulate User A signing back in cleanly on a fresh render/session
    view1.unmount();
    clearLocalVault();
    localStorage.clear();

    mockDbState.session = {
      access_token: 'sb-jwt-alice-2',
      user: { id: 'user-alice-persist', email: 'alice@example.com' },
    };

    render(
      <TradingProvider>
        <Probe />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx.settings.aiConfig.provider).toBe('GROQ');
      expect(ctx.settings.aiConfig.apiKey).toBe('gsk_alice_secret_7777');
      expect(ctx.settings.marketDataConfig?.provider).toBe('TWELVEDATA');
      expect(ctx.settings.marketDataConfig?.apiKey).toBe('td_alice_secret_6666');
      expect(ctx.hasMarketDataConfigured).toBe(true);
    });

    // Sign in as User B (must start clean with ZERO keys leaked from User A)
    cleanup();
    mockDbState.session = {
      access_token: 'sb-jwt-bob',
      user: { id: 'user-bob-other', email: 'bob@example.com' },
    };

    render(
      <TradingProvider>
        <Probe />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx.user?.id).toBe('user-bob-other');
      expect(ctx.settings.aiConfig.apiKey).toBe('');
      expect(ctx.settings.marketDataConfig?.apiKey).toBe('');
      expect(ctx.hasMarketDataConfigured).toBe(false);
    });
  });

  it('falls back seamlessly to encrypted preferences_meta when user_client_vault table is not yet migrated', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (input.toString() === '/api/healthz') {
          return new Response(JSON.stringify({ ok: true, cloudAuthEnabled: true, serverVaultEnabled: false }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    mockDbState.simulateMissingUserClientVaultTable = true;
    const preEncrypted = await encryptUserSecretBundleForDb('user-fallback-1', {
      aiApiKey: 'gsk_fallback_groq_4444',
      aiApiKeysByProvider: { GROQ: 'gsk_fallback_groq_4444' },
      marketApiKey: 'td_fallback_td_5555',
      marketApiKeysByProvider: { TWELVEDATA: 'td_fallback_td_5555' },
    });

    mockDbState.userSettingsRows.set('user-fallback-1', {
      user_id: 'user-fallback-1',
      preferences_meta: {
        encryptedVault: preEncrypted,
        encryptedVaultMeta: {
          aiProvider: 'GROQ',
          aiModel: 'llama-3.3-70b-versatile',
          aiBaseUrl: 'https://api.groq.com/openai/v1',
          marketProvider: 'TWELVEDATA',
        },
      },
      updated_at: new Date().toISOString(),
    });

    mockDbState.session = {
      access_token: 'sb-jwt-fb',
      user: { id: 'user-fallback-1', email: 'fb@example.com' },
    };

    let ctx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      ctx = useTrading();
      return null;
    };

    render(
      <TradingProvider>
        <Probe />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx.settings.aiConfig.provider).toBe('GROQ');
      expect(ctx.settings.aiConfig.apiKey).toBe('gsk_fallback_groq_4444');
      expect(ctx.settings.marketDataConfig?.provider).toBe('TWELVEDATA');
      expect(ctx.settings.marketDataConfig?.apiKey).toBe('td_fallback_td_5555');
    });

    // Ordinary settings update must preserve fallback encryptedVault inside preferences_meta
    act(() => {
      ctx.updateSettings({ maxDailyTrades: 7 });
    });

    await waitFor(() => {
      const savedRow = mockDbState.userSettingsRows.get('user-fallback-1');
      expect(savedRow?.preferences_meta?.encryptedVault?.ciphertext).toBe(preEncrypted.ciphertext);
    });
  });
});
