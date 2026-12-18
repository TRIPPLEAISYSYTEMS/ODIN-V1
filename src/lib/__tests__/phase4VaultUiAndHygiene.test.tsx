// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import {
  LOCAL_VAULT_STORAGE_KEY,
  enableEncryptedLocalVault,
  unlockLocalVault,
  lockLocalVault,
  clearLocalVault,
  getLocalSecrets,
  setLocalSecretsInMemory,
  maskSecretValue,
  resetLocalVaultForTests,
} from '../localVault';
import { settingsToDbRecord, dbRecordToSettings, stripSecretsFromSettings } from '../tradeMappers';
import { buildSafeExportPayload, validateAndParseImportData } from '../importExport';
import { DEFAULT_USER_SETTINGS, Trade, TradingAccount, CustomStrategy } from '../../types/trade';
import { TradingProvider, useTrading, readLegacyPlaintextData } from '../../context/TradingContext';
import { SettingsPanel } from '../../components/SettingsPanel';
import { AlertAndWebhookCenter } from '../../components/AlertAndWebhookCenter';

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

describe('Phase 4: Settings Single Source of Truth, Local WebCrypto Vault & Browser Hygiene', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLocalVaultForTests();
    vi.restoreAllMocks();
    vi.stubGlobal('indexedDB', makeIndexedDBStub());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(async () => {
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('encrypts local secrets with PBKDF2 + AES-GCM, locks/unlocks cleanly, and rejects wrong passphrases', async () => {
    setLocalSecretsInMemory({
      aiApiKey: 'sk-local-secret-9876',
      marketApiKey: 'td-local-secret-5432',
    });

    // By default, volatile memory ONLY — nothing written to localStorage
    expect(localStorage.getItem(LOCAL_VAULT_STORAGE_KEY)).toBeNull();
    expect(getLocalSecrets().aiApiKey).toBe('sk-local-secret-9876');

    await enableEncryptedLocalVault('strong-passphrase-123');
    const rawEnvelope = localStorage.getItem(LOCAL_VAULT_STORAGE_KEY);
    expect(rawEnvelope).toBeTruthy();
    expect(rawEnvelope).not.toContain('sk-local-secret-9876');
    expect(rawEnvelope).not.toContain('td-local-secret-5432');

    const parsed = JSON.parse(rawEnvelope!);
    expect(parsed.kdf).toBe('PBKDF2-SHA256');
    expect(parsed.iterations).toBeGreaterThanOrEqual(120_000);
    expect(typeof parsed.salt).toBe('string');
    expect(typeof parsed.iv).toBe('string');
    expect(typeof parsed.ciphertext).toBe('string');

    lockLocalVault();
    expect(getLocalSecrets().aiApiKey).toBeUndefined();
    expect(getLocalSecrets().marketApiKey).toBeUndefined();
    expect(localStorage.getItem(LOCAL_VAULT_STORAGE_KEY)).toBeTruthy();

    await expect(unlockLocalVault('wrong-passphrase')).rejects.toThrow(/Incorrect passphrase/i);

    const restored = await unlockLocalVault('strong-passphrase-123');
    expect(restored.aiApiKey).toBe('sk-local-secret-9876');
    expect(restored.marketApiKey).toBe('td-local-secret-5432');

    clearLocalVault();
    expect(getLocalSecrets()).toEqual({});
    expect(localStorage.getItem(LOCAL_VAULT_STORAGE_KEY)).toBeNull();
  });

  it('persists device secrets encrypted in IndexedDB across simulated reloads and clears them explicitly', async () => {
    const storeMap = new Map<string, any>();
    const fullIdbStub = {
      open: () => {
        const req: any = {
          result: {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => ({}),
            close: () => {},
            transaction: () => ({
              objectStore: () => ({
                get: (key: string) => {
                  const r: any = { result: storeMap.get(key), onsuccess: null, onerror: null };
                  setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                  return r;
                },
                put: (val: any, key: string) => {
                  storeMap.set(key, val);
                  const r: any = { onsuccess: null, onerror: null };
                  setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                  return r;
                },
                delete: (key: string) => {
                  storeMap.delete(key);
                  const r: any = { onsuccess: null, onerror: null };
                  setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                  return r;
                },
                getAll: () => {
                  const r: any = { result: [], onsuccess: null, onerror: null };
                  setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                  return r;
                },
                clear: () => ({}),
              }),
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
    vi.stubGlobal('indexedDB', fullIdbStub);

    const { persistDeviceSecrets, hydrateDeviceSecrets, clearDeviceSecretsStore } = await import('../localVault');
    await persistDeviceSecrets({
      aiApiKey: 'gsk-groq-persist-test-9999',
      marketApiKey: 'td-persist-test-8888',
    });
    expect(storeMap.has('aes_key')).toBe(true);
    expect(storeMap.has('payload')).toBe(true);
    expect(JSON.stringify(storeMap.get('payload'))).not.toContain('gsk-groq-persist-test-9999');

    // Simulate reload / logout wiping in-memory JS state
    lockLocalVault();
    expect(getLocalSecrets().aiApiKey).toBeUndefined();

    const restored = await hydrateDeviceSecrets();
    expect(restored?.aiApiKey).toBe('gsk-groq-persist-test-9999');
    expect(restored?.marketApiKey).toBe('td-persist-test-8888');

    await clearDeviceSecretsStore();
    expect(storeMap.has('payload')).toBe(false);
  });

  it('masks secret tails without leaking full values', () => {
    expect(maskSecretValue('')).toEqual({ configured: false, last4: null, label: 'Not set' });
    expect(maskSecretValue('abc')).toEqual({ configured: true, last4: null, label: 'Configured ••••' });
    expect(maskSecretValue('sk-live-secret-9012')).toEqual({
      configured: true,
      last4: '9012',
      label: 'Configured ••••9012',
    });
  });

  it('migrates legacy localStorage plaintext keys into volatile session memory and scrubs localStorage', async () => {
    localStorage.setItem(
      'odin_trading_settings_v1',
      JSON.stringify({
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'OPENAI', apiKey: 'sk-legacy-openai-1111', model: 'gpt-4o', baseUrl: '' },
        marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'td-legacy-2222', oandaAccountId: '', oandaEnv: 'practice' },
        calendarConfig: { providerName: 'EconWire', feedUrl: 'https://feeds.example.com/cal.json', apiKey: 'cal-legacy-3333' },
      })
    );
    localStorage.setItem(
      'odin_webhook_config_v1',
      JSON.stringify({
        defaultWebhookUrl: 'https://hooks.example.com/odin',
        secretToken: 'whsec-legacy-4444',
        retryCount: 2,
        isEnabled: true,
        history: [{ id: 'log-1', symbol: 'EUR/USD', price: 1.08, timestamp: 1000, url: 'https://hooks.example.com/odin', payload: {}, status: 'SUCCESS', statusCode: 200 }],
      })
    );

    const previewLegacy = readLegacyPlaintextData();
    expect(previewLegacy.hasAnyLegacySecrets).toBe(true);
    expect(previewLegacy.legacySecrets.ai?.apiKey).toBe('sk-legacy-openai-1111');
    expect(previewLegacy.legacySecrets.webhook?.secretToken).toBe('whsec-legacy-4444');

    let ctx!: ReturnType<typeof useTrading>;
    const Observer: React.FC = () => {
      ctx = useTrading();
      return null;
    };

    render(
      <TradingProvider>
        <Observer />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx.settings.aiConfig.apiKey).toBe('sk-legacy-openai-1111');
      expect(ctx.settings.marketDataConfig?.apiKey).toBe('td-legacy-2222');
      expect(ctx.settings.webhookConfig?.secretToken).toBe('whsec-legacy-4444');
    });

    // Legacy localStorage keys MUST be scrubbed / deleted, while non-secret logs are preserved
    const storedSettings = localStorage.getItem('odin_trading_settings_v1') || '';
    expect(storedSettings).not.toContain('sk-legacy-openai-1111');
    expect(storedSettings).not.toContain('td-legacy-2222');
    expect(storedSettings).not.toContain('cal-legacy-3333');
    expect(storedSettings).not.toContain('whsec-legacy-4444');
    expect(localStorage.getItem('odin_webhook_config_v1')).toBeNull();
    expect(localStorage.getItem('odin_webhook_logs_v1') || '').toContain('log-1');
    expect(ctx.migrationNotice).toMatch(/moved into session memory/i);
  });

  it('never writes plaintext secrets into Supabase user_settings mapper or JSON backup exports', () => {
    const dirtySettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: { provider: 'ANTHROPIC' as const, apiKey: 'sk-ant-secret-9999', model: 'claude-3-5-sonnet-20241022', baseUrl: '' },
      marketDataConfig: { provider: 'TWELVEDATA' as const, apiKey: 'td-secret-8888', oandaAccountId: '', oandaEnv: 'practice' as const },
      webhookConfig: { defaultWebhookUrl: 'https://hooks.example.com', secretToken: 'wh-secret-7777', retryCount: 2, isEnabled: true },
    };

    const dbRow = settingsToDbRecord(dirtySettings, 'user-1', 1700000000000);
    expect(dbRow.ai_config).toEqual({
      provider: 'ANTHROPIC',
      model: 'claude-3-5-sonnet-20241022',
      baseUrl: '',
    });
    expect(JSON.stringify(dbRow)).not.toContain('sk-ant-secret-9999');
    expect(JSON.stringify(dbRow)).not.toContain('td-secret-8888');
    expect(JSON.stringify(dbRow)).not.toContain('wh-secret-7777');

    const restored = dbRecordToSettings({
      ...dbRow,
      ai_config: { provider: 'ANTHROPIC', apiKey: 'injected-legacy-key', model: 'claude-3-5-sonnet-20241022' },
    });
    expect(restored.aiConfig.apiKey).toBe('');

    const stripped = stripSecretsFromSettings(dirtySettings);
    expect(stripped.aiConfig.apiKey).toBe('');
    expect(stripped.marketDataConfig?.apiKey).toBe('');
    expect(stripped.webhookConfig?.secretToken).toBe('');

    const sampleTrade = {
      id: 'tr-user-1',
      isBacktest: false,
      date: '2026-11-20',
      timeUTC: '08:00',
      pair: 'EUR/USD',
      direction: 'BUY',
      htfBias: 'Bullish',
      zone: 'Discount',
      poiType: 'Order Block',
      timeframeLTF: '5m',
      timeframeMTF: '15m',
      timeframeHTF: '4h',
      entryPrice: 1.08,
      stopLossPrice: 1.078,
      takeProfitPrice: 1.084,
      riskPercentage: 1,
      accountEquity: 50000,
      riskAmountUSD: 500,
      projectedRR: 2,
      status: 'OPEN',
      rules: {},
      ruleComplianceScore: 8,
      screenshots: [{ id: 's1', url: 'idb://s1', apiKey: 'leak-in-screenshot' }],
      mindset: 'Calm & Objective',
      notes: 'Clean setup',
      createdAt: 1,
      updatedAt: 1,
      apiKey: 'stray-trade-apikey',
    } as unknown as Trade;

    const payload = buildSafeExportPayload({
      trades: [sampleTrade],
      accounts: [{ id: 'acc-1', name: 'Main', type: 'DEMO', initialBalance: 50000, currentBalance: 50000, currency: 'USD', transactions: [], createdAt: 1, updatedAt: 1, secretToken: 'stray-secret' } as unknown as TradingAccount],
      strategies: [{ id: 'st-1', name: 'ICT', category: 'ICT / SMC', description: '', preferredTimeframes: ['15m'], minTargetRR: 2, rules: [], createdAt: 1 } as CustomStrategy],
    });

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('stray-trade-apikey');
    expect(serialized).not.toContain('leak-in-screenshot');
    expect(serialized).not.toContain('stray-secret');
    expect((payload as any).settings).toBeUndefined();

    const parsedImport = validateAndParseImportData(
      JSON.stringify({
        trades: [sampleTrade],
        settings: dirtySettings,
        accounts: payload.accounts,
        strategies: payload.strategies,
      })
    );
    expect(parsedImport.validTrades).toHaveLength(1);
    expect(JSON.stringify(parsedImport.validTrades[0])).not.toContain('leak-in-screenshot');
  });

  it('never prefills password fields, shows masked status, validates URLs/hosts, and removes password input from AlertAndWebhookCenter', async () => {
    setLocalSecretsInMemory({
      aiApiKey: 'sk-prefill-check-5678',
      webhookSecretToken: 'whsec-mask-4321',
    });

    const { unmount } = render(
      <TradingProvider>
        <SettingsPanel mode="page" />
      </TradingProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Integrations & Secrets/i }));

    // AI key field MUST start blank and show masked status
    const aiInput = screen.getByLabelText(/GEMINI API Key/i) as HTMLInputElement;
    expect(aiInput.value).toBe('');
    expect(screen.getByText(/Configured ••••5678/i)).toBeDefined();
    expect(screen.getByText(/Configured ••••4321/i)).toBeDefined();

    // Auto-generate webhook secret reveals one-time copyable secret
    fireEvent.change(screen.getByLabelText(/Destination Webhook HTTPS URL/i), {
      target: { value: 'https://hooks.example.com/odin' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Auto-generate/i }));
    await waitFor(() => {
      expect(screen.getByText(/Copy this signing secret now/i)).toBeDefined();
    });

    // Rejects non-HTTPS news feed and private host in Allowed AI Hosts
    fireEvent.change(screen.getByLabelText(/New news feed label/i), { target: { value: 'BadFeed' } });
    fireEvent.change(screen.getByLabelText(/New news feed HTTPS URL/i), { target: { value: 'http://insecure.example.com/rss' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Feed/i }));
    expect(screen.getByText(/valid https:\/\/ RSS URL/i)).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Allowed AI hostname/i), { target: { value: '127.0.0.1' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Host/i }));
    expect(screen.getByText(/Private or loopback hosts cannot be added/i)).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Allowed AI hostname/i), { target: { value: 'api.together.xyz' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Host/i }));
    expect(screen.getByText('api.together.xyz')).toBeDefined();

    unmount();

    // AlertAndWebhookCenter should never render a secret password field or write odin_webhook_config_v1
    render(
      <TradingProvider>
        <AlertAndWebhookCenter
          isOpen={true}
          onClose={vi.fn()}
          currentSymbol="EUR/USD"
          currentPrice={1.085}
          livePriceFeedAvailable={true}
        />
      </TradingProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Webhook Settings/i }));
    expect(screen.getByText(/HMAC Signing Secret \(X-ODIN-Signature\)/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Open Settings → Integrations & Secrets/i })).toBeDefined();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(localStorage.getItem('odin_webhook_config_v1')).toBeNull();
  });
});
