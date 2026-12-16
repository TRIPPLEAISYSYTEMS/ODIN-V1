import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  useTrading,
  CloudSecretKind,
  CloudSecretMetadata,
} from '../../context/TradingContext';
import {
  AiProvider,
  MarketDataProviderId,
  DEFAULT_NEWS_FEEDS,
  NewsFeedConfigItem,
  UserSettings,
} from '../../types/trade';
import { maskSecretValue } from '../../lib/localVault';
import { AI_PROVIDER_PRESETS, DEFAULT_AI_MODELS, PROVIDER_BASE_URL_DEFAULTS } from '../../lib/config/defaults';
export { AI_PROVIDER_PRESETS };
import {
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Lock,
  Unlock,
  RotateCw,
  Trash2,
  Copy,
  Check,
  Eye,
  EyeOff,
  Plus,
  Send,
  Globe,
  Rss,
  Database,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';

function isValidHttpsUrl(raw: string, allowLoopbackHttp = false): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      allowLoopbackHttp &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isValidAllowedHostname(raw: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return { valid: false, error: 'Enter a hostname.' };
  if (trimmed.includes('://') || trimmed.includes('/') || trimmed.includes('?') || trimmed.includes('#') || trimmed.includes('@')) {
    return { valid: false, error: 'Enter a bare hostname only (e.g. api.together.xyz), without protocol or path.' };
  }
  if (
    trimmed === 'localhost' ||
    trimmed === '::1' ||
    /^127\./.test(trimmed) ||
    /^10\./.test(trimmed) ||
    /^192\.168\./.test(trimmed) ||
    /^169\.254\./.test(trimmed) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(trimmed)
  ) {
    return { valid: false, error: 'Private or loopback hosts cannot be added to Allowed AI Hosts.' };
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(trimmed)) {
    return { valid: false, error: 'Enter a valid public domain hostname (e.g. api.groq.com).' };
  }
  return { valid: true, normalized: trimmed };
}

interface SecretStatusLineProps {
  metadata?: CloudSecretMetadata;
  fallbackConfigured?: boolean;
  fallbackLast4?: string | null;
}

const SecretStatusLine: React.FC<SecretStatusLineProps> = ({
  metadata,
  fallbackConfigured,
  fallbackLast4,
}) => {
  const configured = metadata ? metadata.configured : Boolean(fallbackConfigured);
  const last4 = metadata ? metadata.last4 : fallbackLast4 ?? null;
  const failed = metadata?.lastTestStatus === 'FAILED';
  const passed = metadata?.lastTestStatus === 'PASSED';

  if (failed) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-rose-300 whitespace-nowrap shrink-0">
        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
        <span>Failed last test{configured && last4 ? ` · ••••${last4}` : ''}</span>
      </span>
    );
  }

  if (configured) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-emerald-300 whitespace-nowrap shrink-0">
        {passed ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : (
          <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        )}
        <span>{last4 ? `Configured ••••${last4}` : 'Configured ••••'}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 whitespace-nowrap shrink-0">
      <AlertCircle aria-hidden="true" className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      <span>Not set</span>
    </span>
  );
};

export interface IntegrationsSectionProps {
  onDirtyChange?: (dirty: boolean) => void;
  registerCommitHandler?: (fn: (() => void) | null) => void;
}

export const IntegrationsSection: React.FC<IntegrationsSectionProps> = ({
  onDirtyChange,
  registerCommitHandler,
}) => {
  const {
    settings,
    updateSettings,
    isCloudVaultMode,
    secretsMetadata,
    saveIntegrationSecret,
    deleteIntegrationSecret,
    testIntegrationSecret,
    migrationNotice,
    dismissMigrationNotice,
    localVaultRemembered,
    localVaultUnlocked,
    unlockLocalVaultWithPassphrase,
    enableLocalVaultEncryption,
    lockLocalVaultNow,
    clearLocalVaultNow,
  } = useTrading();

  // Local vault passphrase UI state
  const [showEncryptForm, setShowEncryptForm] = useState(false);
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultStatusMsg, setVaultStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // 1. AI Provider state (password input ALWAYS initialized empty)
  const [aiProvider, setAiProvider] = useState<AiProvider>(settings.aiConfig?.provider || 'GEMINI');
  const [aiModel, setAiModel] = useState<string>(settings.aiConfig?.model || DEFAULT_AI_MODELS.GEMINI);
  const [aiBaseUrl, setAiBaseUrl] = useState<string>(settings.aiConfig?.baseUrl || '');
  const [aiKeyDraft, setAiKeyDraft] = useState<string>('');
  const [showAiKey, setShowAiKey] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [isSavingAi, setIsSavingAi] = useState(false);
  const aiInputRef = useRef<HTMLInputElement | null>(null);

  // 2. Market Data state
  const [marketProvider, setMarketProvider] = useState<MarketDataProviderId>(
    settings.marketDataConfig?.provider || 'NONE'
  );
  const [marketKeyDraft, setMarketKeyDraft] = useState<string>('');
  const [oandaAccountId, setOandaAccountId] = useState<string>(
    settings.marketDataConfig?.oandaAccountId || ''
  );
  const [oandaEnv, setOandaEnv] = useState<'practice' | 'live'>(
    settings.marketDataConfig?.oandaEnv || 'practice'
  );
  const [showMarketKey, setShowMarketKey] = useState(false);
  const [marketFeedback, setMarketFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTestingMarket, setIsTestingMarket] = useState(false);
  const [isSavingMarket, setIsSavingMarket] = useState(false);
  const marketInputRef = useRef<HTMLInputElement | null>(null);

  // 3. Economic Calendar state
  const [calProviderName, setCalProviderName] = useState<string>(
    settings.calendarConfig?.providerName || ''
  );
  const [calFeedUrl, setCalFeedUrl] = useState<string>(settings.calendarConfig?.feedUrl || '');
  const [calKeyDraft, setCalKeyDraft] = useState<string>('');
  const [showCalKey, setShowCalKey] = useState(false);
  const [calFeedback, setCalFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTestingCal, setIsTestingCal] = useState(false);
  const [isSavingCal, setIsSavingCal] = useState(false);
  const calInputRef = useRef<HTMLInputElement | null>(null);

  // 4. Alerts & Webhooks state
  const [webhookUrl, setWebhookUrl] = useState<string>(
    settings.webhookConfig?.defaultWebhookUrl || ''
  );
  const [webhookSecretDraft, setWebhookSecretDraft] = useState<string>('');
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [webhookRetries, setWebhookRetries] = useState<number>(
    settings.webhookConfig?.retryCount ?? 3
  );
  const [webhookEnabled, setWebhookEnabled] = useState<boolean>(
    settings.webhookConfig?.isEnabled ?? true
  );
  const [generatedWebhookSecret, setGeneratedWebhookSecret] = useState<string | null>(null);
  const [copiedGenerated, setCopiedGenerated] = useState(false);
  const [webhookFeedback, setWebhookFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTestingWebhook, setIsTestingWebhook] = useState(false);
  const [isSavingWebhook, setIsSavingWebhook] = useState(false);
  const webhookInputRef = useRef<HTMLInputElement | null>(null);

  // 5. Supabase Override state
  const [supabaseUrl, setSupabaseUrl] = useState<string>(settings.supabaseOverride?.url || '');
  const [supabaseAnonDraft, setSupabaseAnonDraft] = useState<string>('');
  const [showSupabaseAnon, setShowSupabaseAnon] = useState(false);
  const [supabaseFeedback, setSupabaseFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSavingSupabase, setIsSavingSupabase] = useState(false);
  const supabaseInputRef = useRef<HTMLInputElement | null>(null);

  // 6. News Feeds state
  const [newsFeeds, setNewsFeeds] = useState<NewsFeedConfigItem[]>(
    settings.newsFeeds && settings.newsFeeds.length > 0 ? settings.newsFeeds : DEFAULT_NEWS_FEEDS
  );
  const [newFeedName, setNewFeedName] = useState('');
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [newsFeedFeedback, setNewsFeedFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // 7. Allowed AI Hosts state
  const [allowedHosts, setAllowedHosts] = useState<string[]>(settings.allowedAiHosts || []);
  const [newHostInput, setNewHostInput] = useState('');
  const [hostFeedback, setHostFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Keep non-secret metadata in sync when the specific integration slice loads from cloud/context
  useEffect(() => {
    setAiProvider(settings.aiConfig?.provider || 'GEMINI');
    setAiModel(settings.aiConfig?.model || DEFAULT_AI_MODELS.GEMINI);
    setAiBaseUrl(settings.aiConfig?.baseUrl || '');
  }, [settings.aiConfig]);

  useEffect(() => {
    setMarketProvider(settings.marketDataConfig?.provider || 'NONE');
    setOandaAccountId(settings.marketDataConfig?.oandaAccountId || '');
    setOandaEnv(settings.marketDataConfig?.oandaEnv || 'practice');
  }, [settings.marketDataConfig]);

  useEffect(() => {
    setCalProviderName(settings.calendarConfig?.providerName || '');
    setCalFeedUrl(settings.calendarConfig?.feedUrl || '');
  }, [settings.calendarConfig]);

  useEffect(() => {
    setWebhookUrl(settings.webhookConfig?.defaultWebhookUrl || '');
    setWebhookRetries(settings.webhookConfig?.retryCount ?? 3);
    setWebhookEnabled(settings.webhookConfig?.isEnabled ?? true);
  }, [settings.webhookConfig]);

  useEffect(() => {
    setSupabaseUrl(settings.supabaseOverride?.url || '');
  }, [settings.supabaseOverride]);

  useEffect(() => {
    setNewsFeeds(
      settings.newsFeeds && settings.newsFeeds.length > 0 ? settings.newsFeeds : DEFAULT_NEWS_FEEDS
    );
  }, [settings.newsFeeds]);

  useEffect(() => {
    setAllowedHosts(settings.allowedAiHosts || []);
  }, [settings.allowedAiHosts]);

  const isDirty = Boolean(
    aiKeyDraft.trim() ||
      marketKeyDraft.trim() ||
      calKeyDraft.trim() ||
      webhookSecretDraft.trim() ||
      supabaseAnonDraft.trim() ||
      aiProvider !== (settings.aiConfig?.provider || 'GEMINI') ||
      aiModel !== (settings.aiConfig?.model || DEFAULT_AI_MODELS.GEMINI) ||
      aiBaseUrl !== (settings.aiConfig?.baseUrl || '') ||
      marketProvider !== (settings.marketDataConfig?.provider || 'NONE') ||
      oandaAccountId !== (settings.marketDataConfig?.oandaAccountId || '') ||
      oandaEnv !== (settings.marketDataConfig?.oandaEnv || 'practice') ||
      calProviderName !== (settings.calendarConfig?.providerName || '') ||
      calFeedUrl !== (settings.calendarConfig?.feedUrl || '') ||
      webhookUrl !== (settings.webhookConfig?.defaultWebhookUrl || '') ||
      webhookRetries !== (settings.webhookConfig?.retryCount ?? 3) ||
      webhookEnabled !== (settings.webhookConfig?.isEnabled ?? true) ||
      supabaseUrl !== (settings.supabaseOverride?.url || '')
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Allow outer SettingsPanel "Save & Apply Preferences" form submit to commit drafts safely
  const commitAllDraftsToContext = useCallback(() => {
    if (isCloudVaultMode) {
      // In Cloud mode, password secrets require explicit vault PUT; only commit non-secret config mirrors
      updateSettings({
        aiConfig: {
          provider: aiProvider,
          apiKey: '',
          model: aiModel.trim(),
          baseUrl: aiBaseUrl.trim(),
        },
        marketDataConfig: {
          provider: marketProvider,
          apiKey: '',
          oandaAccountId: oandaAccountId.trim(),
          oandaEnv,
        },
        calendarConfig: {
          providerName: calProviderName.trim(),
          feedUrl: calFeedUrl.trim(),
          apiKey: '',
        },
        webhookConfig: {
          defaultWebhookUrl: webhookUrl.trim(),
          secretToken: '',
          retryCount: Math.min(3, Math.max(0, Number(webhookRetries) || 0)),
          isEnabled: webhookEnabled,
        },
        supabaseOverride: {
          url: supabaseUrl.trim(),
          anonKey: '',
        },
        newsFeeds,
        allowedAiHosts: allowedHosts,
      });
      return;
    }

    updateSettings({
      aiConfig: {
        provider: aiProvider,
        apiKey: aiKeyDraft.trim() || settings.aiConfig?.apiKey || '',
        model: aiModel.trim(),
        baseUrl: aiBaseUrl.trim(),
      },
      marketDataConfig: {
        provider: marketProvider,
        apiKey: marketKeyDraft.trim() || settings.marketDataConfig?.apiKey || '',
        oandaAccountId: oandaAccountId.trim(),
        oandaEnv,
      },
      calendarConfig: {
        providerName: calProviderName.trim(),
        feedUrl: calFeedUrl.trim(),
        apiKey: calKeyDraft.trim() || settings.calendarConfig?.apiKey || '',
      },
      webhookConfig: {
        defaultWebhookUrl: webhookUrl.trim(),
        secretToken: webhookSecretDraft.trim() || settings.webhookConfig?.secretToken || '',
        retryCount: Math.min(3, Math.max(0, Number(webhookRetries) || 0)),
        isEnabled: webhookEnabled,
      },
      supabaseOverride: {
        url: supabaseUrl.trim(),
        anonKey: supabaseAnonDraft.trim() || settings.supabaseOverride?.anonKey || '',
      },
      newsFeeds,
      allowedAiHosts: allowedHosts,
    });
    setAiKeyDraft('');
    setMarketKeyDraft('');
    setCalKeyDraft('');
    setWebhookSecretDraft('');
    setSupabaseAnonDraft('');
  }, [
    isCloudVaultMode,
    updateSettings,
    aiProvider,
    aiModel,
    aiBaseUrl,
    aiKeyDraft,
    marketProvider,
    marketKeyDraft,
    oandaAccountId,
    oandaEnv,
    calProviderName,
    calFeedUrl,
    calKeyDraft,
    webhookUrl,
    webhookSecretDraft,
    webhookRetries,
    webhookEnabled,
    supabaseUrl,
    supabaseAnonDraft,
    newsFeeds,
    allowedHosts,
    settings,
  ]);

  useEffect(() => {
    if (!registerCommitHandler) return;
    registerCommitHandler(commitAllDraftsToContext);
    return () => registerCommitHandler(null);
  }, [registerCommitHandler, commitAllDraftsToContext]);

  const buildLocalDraftOverride = (): Partial<UserSettings> => ({
    aiConfig: {
      provider: aiProvider,
      apiKey: aiKeyDraft.trim() || (isCloudVaultMode ? '' : settings.aiConfig?.apiKey || ''),
      model: aiModel.trim(),
      baseUrl: aiBaseUrl.trim(),
    },
    marketDataConfig: {
      provider: marketProvider,
      apiKey: marketKeyDraft.trim() || (isCloudVaultMode ? '' : settings.marketDataConfig?.apiKey || ''),
      oandaAccountId: oandaAccountId.trim(),
      oandaEnv,
    },
    calendarConfig: {
      providerName: calProviderName.trim(),
      feedUrl: calFeedUrl.trim(),
      apiKey: calKeyDraft.trim() || (isCloudVaultMode ? '' : settings.calendarConfig?.apiKey || ''),
    },
    webhookConfig: {
      defaultWebhookUrl: webhookUrl.trim(),
      secretToken: webhookSecretDraft.trim() || (isCloudVaultMode ? '' : settings.webhookConfig?.secretToken || ''),
      retryCount: Math.min(3, Math.max(0, Number(webhookRetries) || 0)),
      isEnabled: webhookEnabled,
    },
  });

  // Handlers: Local Vault Encryption
  const handleEnableEncryption = async () => {
    setVaultStatusMsg(null);
    try {
      await enableLocalVaultEncryption(vaultPassphrase);
      setVaultPassphrase('');
      setShowEncryptForm(false);
      setVaultStatusMsg({ ok: true, text: 'Local credentials encrypted with PBKDF2 + AES-GCM.' });
    } catch (err: any) {
      setVaultStatusMsg({ ok: false, text: err?.message || 'Failed to encrypt local vault.' });
    }
  };

  const handleUnlockLocalVault = async () => {
    setVaultStatusMsg(null);
    try {
      await unlockLocalVaultWithPassphrase(vaultPassphrase);
      setVaultPassphrase('');
      setVaultStatusMsg({ ok: true, text: 'Local credential vault unlocked for this session.' });
    } catch (err: any) {
      setVaultStatusMsg({ ok: false, text: err?.message || 'Failed to unlock local vault.' });
    }
  };

  // Handlers: AI Card
  const handleSaveAi = async () => {
    setAiFeedback(null);
    if (aiBaseUrl.trim() && !isValidHttpsUrl(aiBaseUrl, aiProvider === 'CUSTOM' && !isCloudVaultMode)) {
      setAiFeedback({
        ok: false,
        text: aiProvider === 'CUSTOM' && !isCloudVaultMode
          ? 'Custom Base URL must use https:// (or http://localhost in local mode).'
          : 'Base URL must use https://.',
      });
      return;
    }
    setIsSavingAi(true);
    const res = await saveIntegrationSecret('ai', {
      provider: aiProvider,
      apiKey: aiKeyDraft.trim() || undefined,
      model: aiModel.trim(),
      baseUrl: aiBaseUrl.trim(),
    });
    setIsSavingAi(false);
    if (res.ok) {
      setAiKeyDraft('');
      setAiFeedback({ ok: true, text: 'AI provider settings saved.' });
    } else {
      setAiFeedback({ ok: false, text: res.error || 'Failed to save AI settings.' });
    }
  };

  const handleTestAi = async () => {
    setIsTestingAi(true);
    setAiFeedback(null);
    const res = await testIntegrationSecret('ai', buildLocalDraftOverride());
    setIsTestingAi(false);
    setAiFeedback({ ok: res.ok, text: res.message });
  };

  // Handlers: Market Data Card
  const handleSaveMarket = async () => {
    setMarketFeedback(null);
    setIsSavingMarket(true);
    const res = await saveIntegrationSecret('marketdata', {
      provider: marketProvider,
      apiKey: marketKeyDraft.trim() || undefined,
      accountId: oandaAccountId.trim(),
      oandaEnvironment: oandaEnv,
    });
    setIsSavingMarket(false);
    if (res.ok) {
      setMarketKeyDraft('');
      setMarketFeedback({ ok: true, text: 'Market data configuration saved.' });
    } else {
      setMarketFeedback({ ok: false, text: res.error || 'Failed to save market data configuration.' });
    }
  };

  const handleTestMarket = async () => {
    if (marketProvider === 'NONE') {
      setMarketFeedback({ ok: false, text: 'Select TwelveData or OANDA before testing.' });
      return;
    }
    setIsTestingMarket(true);
    setMarketFeedback(null);
    const res = await testIntegrationSecret('marketdata', buildLocalDraftOverride());
    setIsTestingMarket(false);
    setMarketFeedback({ ok: res.ok, text: res.message });
  };

  // Handlers: Calendar Card
  const handleSaveCalendar = async () => {
    setCalFeedback(null);
    if (calFeedUrl.trim() && !isValidHttpsUrl(calFeedUrl)) {
      setCalFeedback({ ok: false, text: 'Calendar Feed URL must start with https://.' });
      return;
    }
    setIsSavingCal(true);
    const res = await saveIntegrationSecret('calendar', {
      provider: calProviderName.trim() || 'Custom Calendar Feed',
      url: calFeedUrl.trim(),
      apiKey: calKeyDraft.trim() || undefined,
    });
    setIsSavingCal(false);
    if (res.ok) {
      setCalKeyDraft('');
      setCalFeedback({ ok: true, text: 'Economic calendar feed saved.' });
    } else {
      setCalFeedback({ ok: false, text: res.error || 'Failed to save calendar feed.' });
    }
  };

  const handleTestCalendar = async () => {
    setIsTestingCal(true);
    setCalFeedback(null);
    const res = await testIntegrationSecret('calendar', buildLocalDraftOverride());
    setIsTestingCal(false);
    setCalFeedback({ ok: res.ok, text: res.message });
  };

  // Handlers: Webhook Card
  const handleSaveWebhook = async (generateSecret = false) => {
    setWebhookFeedback(null);
    if (webhookUrl.trim() && !isValidHttpsUrl(webhookUrl)) {
      setWebhookFeedback({ ok: false, text: 'Destination Webhook URL must start with https://.' });
      return;
    }
    setIsSavingWebhook(true);
    const res = await saveIntegrationSecret('webhook', {
      defaultWebhookUrl: webhookUrl.trim(),
      secretToken: generateSecret ? undefined : (webhookSecretDraft.trim() || undefined),
      generateSecret,
      retryCount: Math.min(3, Math.max(0, Number(webhookRetries) || 0)),
      isEnabled: webhookEnabled,
    });
    setIsSavingWebhook(false);
    if (res.ok) {
      setWebhookSecretDraft('');
      if (res.generatedSecret) {
        setGeneratedWebhookSecret(res.generatedSecret);
        setCopiedGenerated(false);
      }
      setWebhookFeedback({
        ok: true,
        text: generateSecret ? 'Webhook saved and new signing secret generated.' : 'Webhook configuration saved.',
      });
    } else {
      setWebhookFeedback({ ok: false, text: res.error || 'Failed to save webhook configuration.' });
    }
  };

  const handleTestWebhook = async () => {
    setIsTestingWebhook(true);
    setWebhookFeedback(null);
    const res = await testIntegrationSecret('webhook', buildLocalDraftOverride());
    setIsTestingWebhook(false);
    setWebhookFeedback({ ok: res.ok, text: res.message });
  };

  // Handlers: Supabase Override Card
  const handleSaveSupabaseOverride = async () => {
    setSupabaseFeedback(null);
    if (supabaseUrl.trim() && !isValidHttpsUrl(supabaseUrl)) {
      setSupabaseFeedback({ ok: false, text: 'Supabase Project URL must start with https://.' });
      return;
    }
    setIsSavingSupabase(true);
    const res = await saveIntegrationSecret('supabase_override', {
      url: supabaseUrl.trim(),
      anonKey: supabaseAnonDraft.trim() || undefined,
    });
    setIsSavingSupabase(false);
    if (res.ok) {
      setSupabaseAnonDraft('');
      setSupabaseFeedback({ ok: true, text: 'Supabase project override saved.' });
    } else {
      setSupabaseFeedback({ ok: false, text: res.error || 'Failed to save Supabase override.' });
    }
  };

  // Handlers: News Feeds Card
  const handleAddNewsFeed = () => {
    setNewsFeedFeedback(null);
    if (newsFeeds.length >= 10) {
      setNewsFeedFeedback({ ok: false, text: 'Maximum of 10 news feeds supported.' });
      return;
    }
    const name = newFeedName.trim();
    const url = newFeedUrl.trim();
    if (!name || !isValidHttpsUrl(url)) {
      setNewsFeedFeedback({ ok: false, text: 'Provide a feed label and a valid https:// RSS URL.' });
      return;
    }
    const next = [...newsFeeds, { name, url }];
    setNewsFeeds(next);
    setNewFeedName('');
    setNewFeedUrl('');
    updateSettings({ newsFeeds: next });
    setNewsFeedFeedback({ ok: true, text: `Added "${name}".` });
  };

  const handleRemoveNewsFeed = (idx: number) => {
    const next = newsFeeds.filter((_, i) => i !== idx);
    setNewsFeeds(next);
    updateSettings({ newsFeeds: next });
  };

  const handleResetNewsFeeds = () => {
    setNewsFeeds(DEFAULT_NEWS_FEEDS);
    updateSettings({ newsFeeds: DEFAULT_NEWS_FEEDS });
    setNewsFeedFeedback({ ok: true, text: 'Reset to default public news feeds.' });
  };

  // Handlers: Allowed AI Hosts Card
  const handleAddAllowedHost = () => {
    setHostFeedback(null);
    const check = isValidAllowedHostname(newHostInput);
    if (!check.valid || !check.normalized) {
      setHostFeedback({ ok: false, text: check.error || 'Invalid hostname.' });
      return;
    }
    if (allowedHosts.includes(check.normalized)) {
      setHostFeedback({ ok: false, text: 'Hostname already in allowlist.' });
      return;
    }
    const next = [...allowedHosts, check.normalized];
    setAllowedHosts(next);
    setNewHostInput('');
    updateSettings({ allowedAiHosts: next });
    setHostFeedback({ ok: true, text: `Added ${check.normalized}.` });
  };

  const handleRemoveAllowedHost = (host: string) => {
    const next = allowedHosts.filter((h) => h !== host);
    setAllowedHosts(next);
    updateSettings({ allowedAiHosts: next });
  };

  const aiMeta = secretsMetadata.ai;
  const marketMeta = secretsMetadata.marketdata;
  const calMeta = secretsMetadata.calendar;
  const webhookMeta = secretsMetadata.webhook;
  const supabaseMeta = secretsMetadata.supabase_override;

  const aiLocalMask = maskSecretValue(settings.aiConfig?.apiKey);
  const marketLocalMask = maskSecretValue(settings.marketDataConfig?.apiKey);
  const calLocalMask = maskSecretValue(settings.calendarConfig?.apiKey);
  const webhookLocalMask = maskSecretValue(settings.webhookConfig?.secretToken);
  const supabaseLocalMask = maskSecretValue(settings.supabaseOverride?.anonKey);

  return (
    <div className="space-y-5">
      {/* Migration Banner */}
      {migrationNotice && (
        <div
          role="status"
          className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-amber-200 text-xs flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{migrationNotice}</span>
          </div>
          <button
            type="button"
            onClick={dismissMigrationNotice}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Storage Mode & Unapplied Drafts Header Bar */}
      <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              {isCloudVaultMode ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span>
                {isCloudVaultMode ? 'Encrypted Server Vault Active' : 'Local Session Credential Vault'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {isCloudVaultMode
                ? 'Secrets are encrypted server-side with AES-256-GCM and never returned to the browser.'
                : 'Secrets stay in volatile session memory by default and are never stored in plaintext.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDirty && (
              <span className="inline-flex items-center gap-1.5 text-xs text-amber-300 font-medium whitespace-nowrap shrink-0">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Unapplied draft changes</span>
              </span>
            )}

            {!isCloudVaultMode && (
              <>
                {!localVaultRemembered && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowEncryptForm((v) => !v);
                      setVaultStatusMsg(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Remember credentials encrypted on this device
                  </button>
                )}
                {localVaultRemembered && !localVaultUnlocked && (
                  <span className="inline-flex items-center gap-1 text-xs font-mono text-amber-300 whitespace-nowrap shrink-0">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Vault Locked</span>
                  </span>
                )}
                {localVaultRemembered && localVaultUnlocked && (
                  <button
                    type="button"
                    onClick={() => {
                      lockLocalVaultNow();
                      setVaultStatusMsg({ ok: true, text: 'Local vault locked and session keys cleared.' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock Vault</span>
                  </button>
                )}
                {localVaultRemembered && (
                  <button
                    type="button"
                    onClick={() => {
                      clearLocalVaultNow();
                      setVaultStatusMsg({ ok: true, text: 'Encrypted device vault cleared.' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Clear Device Vault
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {!isCloudVaultMode && (showEncryptForm || (localVaultRemembered && !localVaultUnlocked)) && (
          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={vaultPassphrase}
              onChange={(e) => setVaultPassphrase(e.target.value)}
              placeholder={
                localVaultRemembered && !localVaultUnlocked
                  ? 'Enter passphrase to unlock saved credentials...'
                  : 'Create passphrase (min 6 characters)...'
              }
              aria-label="Local vault passphrase"
              className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
            />
            {localVaultRemembered && !localVaultUnlocked ? (
              <button
                type="button"
                onClick={handleUnlockLocalVault}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Unlock Vault</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEnableEncryption}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                Encrypt & Save Locally
              </button>
            )}
          </div>
        )}

        {vaultStatusMsg && (
          <p className={`text-xs ${vaultStatusMsg.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
            {vaultStatusMsg.text}
          </p>
        )}
      </div>

      {/* Card 1: AI Provider */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="card-ai-title" className="text-sm font-semibold text-white">
              AI Provider
            </h3>
            <p className="text-[11px] text-slate-400">
              Select your model provider, model ID, and bring-your-own API key.
            </p>
          </div>
          <SecretStatusLine
            metadata={aiMeta}
            fallbackConfigured={aiLocalMask.configured}
            fallbackLast4={aiLocalMask.last4}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {AI_PROVIDER_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                if (p.id !== aiProvider) {
                  setAiProvider(p.id);
                  setAiModel(p.defaultModel);
                  setAiBaseUrl(p.defaultBaseUrl || '');
                } else {
                  setAiModel(p.defaultModel);
                  if (p.defaultBaseUrl && !aiBaseUrl) {
                    setAiBaseUrl(p.defaultBaseUrl);
                  }
                }
              }}
              className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                aiProvider === p.id
                  ? 'bg-amber-500/15 border-amber-400 text-white'
                  : 'bg-black/30 border-white/10 text-slate-300 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs">{p.name}</span>
                {aiProvider === p.id && <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
              </div>
              <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{p.desc}</p>
            </button>
          ))}
        </div>

        <div className="pt-3 border-t border-white/10 space-y-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="settings-ai-apikey" className="text-xs font-medium text-slate-300">
                {aiProvider} API Key
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAiKeyDraft('');
                    aiInputRef.current?.focus();
                  }}
                  className="text-xs text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Rotate</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setAiKeyDraft('');
                    const res = await deleteIntegrationSecret('ai');
                    setAiFeedback({
                      ok: res.ok,
                      text: res.ok ? 'AI API key cleared.' : res.error || 'Failed to clear AI key.',
                    });
                  }}
                  className="text-xs text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
            <div className="relative flex items-center">
              <input
                ref={aiInputRef}
                id="settings-ai-apikey"
                type={showAiKey ? 'text' : 'password'}
                value={aiKeyDraft}
                onChange={(e) => setAiKeyDraft(e.target.value)}
                autoComplete="new-password"
                placeholder={
                  aiMeta?.configured
                    ? `Configured ••••${aiMeta.last4 || '••••'} (enter new key to rotate)`
                    : `Enter ${aiProvider} API key...`
                }
                className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                aria-label={showAiKey ? 'Hide AI API key' : 'Show AI API key'}
                onClick={() => setShowAiKey((v) => !v)}
                className="absolute right-3 text-slate-400 hover:text-white cursor-pointer"
              >
                {showAiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="settings-ai-model" className="text-xs font-medium text-slate-300">
                Model ID
              </label>
              <input
                id="settings-ai-model"
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="e.g. gemini-4-hydrogen or gpt-6.2-sol"
                className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {AI_PROVIDER_PRESETS.find((p) => p.id === aiProvider)?.recommendedModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAiModel(m)}
                    className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[11px] font-mono text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="settings-ai-baseurl" className="text-xs font-medium text-slate-300">
                Custom Base URL (Optional)
              </label>
              <input
                id="settings-ai-baseurl"
                type="url"
                value={aiBaseUrl}
                onChange={(e) => setAiBaseUrl(e.target.value)}
                placeholder={
                  aiProvider === 'CUSTOM'
                    ? 'https://... or http://localhost:11434/v1'
                    : PROVIDER_BASE_URL_DEFAULTS[aiProvider]
                      ? `${PROVIDER_BASE_URL_DEFAULTS[aiProvider]} (default)`
                      : 'https://...'
                }
                className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveAi}
              disabled={isSavingAi}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSavingAi ? 'Saving...' : 'Save AI Settings'}
            </button>
            <button
              type="button"
              onClick={handleTestAi}
              disabled={isTestingAi}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isTestingAi ? 'Testing...' : 'Test Connection'}
            </button>
          </div>
          {aiFeedback && (
            <span className={`text-xs font-mono ${aiFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
              {aiFeedback.text}
            </span>
          )}
        </div>
      </section>

      {/* Card 2: Market Data Provider */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="card-market-title" className="text-sm font-semibold text-white">
              Market Data Provider
            </h3>
            <p className="text-[11px] text-slate-400">
              Connect TwelveData or OANDA v20 REST for live quotes and historical candles.
            </p>
          </div>
          <SecretStatusLine
            metadata={marketMeta}
            fallbackConfigured={marketLocalMask.configured}
            fallbackLast4={marketLocalMask.last4}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="settings-market-provider" className="text-xs font-medium text-slate-300">
              Market Provider
            </label>
            <select
              id="settings-market-provider"
              aria-label="Market Data Provider"
              value={marketProvider}
              onChange={(e) => setMarketProvider(e.target.value as MarketDataProviderId)}
              className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
            >
              <option value="NONE" className="bg-slate-900">Not configured (Use CSV)</option>
              <option value="TWELVEDATA" className="bg-slate-900">TwelveData</option>
              <option value="OANDA" className="bg-slate-900">OANDA v20 REST</option>
            </select>
          </div>

          {marketProvider !== 'NONE' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="settings-market-apikey" className="text-xs font-medium text-slate-300">
                  {marketProvider} API Key
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMarketKeyDraft('');
                      marketInputRef.current?.focus();
                    }}
                    className="text-xs text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Rotate</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setMarketKeyDraft('');
                      const res = await deleteIntegrationSecret('marketdata');
                      setMarketFeedback({
                        ok: res.ok,
                        text: res.ok ? 'Market data key cleared.' : res.error || 'Failed to clear market key.',
                      });
                    }}
                    className="text-xs text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>
              <div className="relative flex items-center">
                <input
                  ref={marketInputRef}
                  id="settings-market-apikey"
                  type={showMarketKey ? 'text' : 'password'}
                  value={marketKeyDraft}
                  onChange={(e) => setMarketKeyDraft(e.target.value)}
                  autoComplete="new-password"
                  placeholder={
                    marketMeta?.configured
                      ? `Configured ••••${marketMeta.last4 || '••••'} (enter new key to rotate)`
                      : `Enter your ${marketProvider} API key...`
                  }
                  className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  aria-label={showMarketKey ? 'Hide market API key' : 'Show market API key'}
                  onClick={() => setShowMarketKey((v) => !v)}
                  className="absolute right-3 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showMarketKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}
        </div>

        {marketProvider === 'OANDA' && (
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="settings-oanda-account" className="text-xs font-medium text-slate-300">
                  OANDA Account ID
                </label>
                <input
                  id="settings-oanda-account"
                  type="text"
                  value={oandaAccountId}
                  onChange={(e) => setOandaAccountId(e.target.value)}
                  placeholder="e.g. 101-001-1234567-001"
                  className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="settings-oanda-env" className="text-xs font-medium text-slate-300">
                  OANDA Environment
                </label>
                <select
                  id="settings-oanda-env"
                  value={oandaEnv}
                  onChange={(e) => setOandaEnv(e.target.value as 'practice' | 'live')}
                  className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                >
                  <option value="practice" className="bg-slate-900">Practice (fxpractice)</option>
                  <option value="live" className="bg-slate-900">Live (fxtrade)</option>
                </select>
              </div>
            </div>

            {oandaEnv === 'live' && (
              <p className="text-xs text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Live fxtrade environment selected. Use read-only market data tokens wherever possible.</span>
              </p>
            )}
          </div>
        )}

        {marketProvider !== 'NONE' && (
          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveMarket}
                disabled={isSavingMarket}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSavingMarket ? 'Saving...' : 'Save Market Feed'}
              </button>
              <button
                type="button"
                onClick={handleTestMarket}
                disabled={isTestingMarket}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isTestingMarket ? 'Testing Feed...' : 'Test Market Feed'}
              </button>
            </div>
            {marketFeedback && (
              <span className={`text-xs font-mono ${marketFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                {marketFeedback.text}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Card 3: Economic Calendar */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="card-calendar-title" className="text-sm font-semibold text-white">
              Economic Calendar
            </h3>
            <p className="text-[11px] text-slate-400">
              Supply an HTTPS JSON calendar feed URL and optional Bearer token for blackout gates.
            </p>
          </div>
          <SecretStatusLine
            metadata={calMeta}
            fallbackConfigured={calLocalMask.configured}
            fallbackLast4={calLocalMask.last4}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="settings-cal-provider" className="text-xs font-medium text-slate-300">
              Calendar Provider Label
            </label>
            <input
              id="settings-cal-provider"
              type="text"
              value={calProviderName}
              onChange={(e) => setCalProviderName(e.target.value)}
              placeholder="e.g. Custom Econ Wire"
              className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="settings-cal-apikey" className="text-xs font-medium text-slate-300">
                Calendar Bearer API Key (Optional)
              </label>
              <button
                type="button"
                onClick={async () => {
                  setCalKeyDraft('');
                  const res = await deleteIntegrationSecret('calendar');
                  setCalFeedback({
                    ok: res.ok,
                    text: res.ok ? 'Calendar credentials cleared.' : res.error || 'Failed to clear calendar.',
                  });
                }}
                className="text-xs text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>
            <div className="relative flex items-center">
              <input
                ref={calInputRef}
                id="settings-cal-apikey"
                type={showCalKey ? 'text' : 'password'}
                value={calKeyDraft}
                onChange={(e) => setCalKeyDraft(e.target.value)}
                autoComplete="new-password"
                placeholder={
                  calMeta?.configured
                    ? `Configured ••••${calMeta.last4 || '••••'} (enter new key to rotate)`
                    : 'Optional Bearer token...'
                }
                className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                aria-label={showCalKey ? 'Hide calendar API key' : 'Show calendar API key'}
                onClick={() => setShowCalKey((v) => !v)}
                className="absolute right-3 text-slate-400 hover:text-white cursor-pointer"
              >
                {showCalKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="settings-cal-url" className="text-xs font-medium text-slate-300">
            Calendar Feed HTTPS URL
          </label>
          <input
            id="settings-cal-url"
            type="url"
            value={calFeedUrl}
            onChange={(e) => setCalFeedUrl(e.target.value)}
            placeholder="https://api.example.com/calendar/events.json"
            className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
          />
        </div>

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveCalendar}
              disabled={isSavingCal}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSavingCal ? 'Saving...' : 'Save Calendar'}
            </button>
            {calFeedUrl.trim() && (
              <button
                type="button"
                onClick={handleTestCalendar}
                disabled={isTestingCal}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isTestingCal ? 'Testing Calendar...' : 'Test Calendar Feed'}
              </button>
            )}
          </div>
          {calFeedback && (
            <span className={`text-xs font-mono ${calFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
              {calFeedback.text}
            </span>
          )}
        </div>
      </section>

      {/* Card 4: Alerts & Webhooks */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="card-webhook-title" className="text-sm font-semibold text-white">
              Alerts & Webhooks
            </h3>
            <p className="text-[11px] text-slate-400">
              HTTPS destination and HMAC-SHA256 signing secret for price alert delivery.
            </p>
          </div>
          <SecretStatusLine
            metadata={webhookMeta}
            fallbackConfigured={webhookLocalMask.configured}
            fallbackLast4={webhookLocalMask.last4}
          />
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="settings-webhook-url" className="text-xs font-medium text-slate-300">
              Destination Webhook HTTPS URL
            </label>
            <input
              id="settings-webhook-url"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.example.com/odin-alerts"
              className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="settings-webhook-secret" className="text-xs font-medium text-slate-300">
                  HMAC Signing Secret
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveWebhook(true)}
                    className="text-xs text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Auto-generate
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWebhookSecretDraft('');
                      webhookInputRef.current?.focus();
                    }}
                    className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Rotate</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setWebhookSecretDraft('');
                      setGeneratedWebhookSecret(null);
                      const res = await deleteIntegrationSecret('webhook');
                      setWebhookFeedback({
                        ok: res.ok,
                        text: res.ok ? 'Webhook secret cleared.' : res.error || 'Failed to clear webhook.',
                      });
                    }}
                    className="text-xs text-rose-300 hover:text-rose-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="relative flex items-center">
                <input
                  ref={webhookInputRef}
                  id="settings-webhook-secret"
                  type={showWebhookSecret ? 'text' : 'password'}
                  value={webhookSecretDraft}
                  onChange={(e) => setWebhookSecretDraft(e.target.value)}
                  autoComplete="new-password"
                  placeholder={
                    webhookMeta?.configured
                      ? `Configured ••••${webhookMeta.last4 || '••••'} (enter secret to rotate)`
                      : 'Enter custom secret or click Auto-generate...'
                  }
                  className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  aria-label={showWebhookSecret ? 'Hide webhook secret' : 'Show webhook secret'}
                  onClick={() => setShowWebhookSecret((v) => !v)}
                  className="absolute right-3 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showWebhookSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="settings-webhook-retries" className="text-xs font-medium text-slate-300">
                  Retries (0–3)
                </label>
                <input
                  id="settings-webhook-retries"
                  type="number"
                  min={0}
                  max={3}
                  value={webhookRetries}
                  onChange={(e) => setWebhookRetries(Math.min(3, Math.max(0, Number(e.target.value) || 0)))}
                  className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono tabular-nums focus:outline-none focus:border-amber-400"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webhookEnabled}
                    onChange={(e) => setWebhookEnabled(e.target.checked)}
                    className="rounded accent-amber-400"
                  />
                  <span>Enabled</span>
                </label>
              </div>
            </div>
          </div>

          {generatedWebhookSecret && (
            <div className="pt-3 border-t border-white/10 space-y-1.5">
              <p className="text-xs text-amber-300 font-medium">
                Copy this signing secret now — it will not be shown in full again.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-xl bg-black/70 border border-amber-400/30 text-xs font-mono text-amber-200 break-all select-all">
                  {generatedWebhookSecret}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard?.writeText(generatedWebhookSecret);
                      setCopiedGenerated(true);
                    } catch {}
                  }}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedGenerated ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedGenerated ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSaveWebhook(false)}
              disabled={isSavingWebhook}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSavingWebhook ? 'Saving...' : 'Save Webhook'}
            </button>
            <button
              type="button"
              onClick={handleTestWebhook}
              disabled={isTestingWebhook}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isTestingWebhook ? 'Sending...' : 'Test Webhook'}</span>
            </button>
          </div>
          {webhookFeedback && (
            <span className={`text-xs font-mono ${webhookFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
              {webhookFeedback.text}
            </span>
          )}
        </div>
      </section>

      {/* Card 5: Platform Connection (Supabase Override) */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h3 id="card-supabase-title" className="text-sm font-semibold text-white">
                Platform Connection (Supabase)
              </h3>
              <p className="text-[11px] text-slate-400">
                Optional custom Supabase project override (HTTPS URL and public anon key).
              </p>
            </div>
          </div>
          <SecretStatusLine
            metadata={supabaseMeta}
            fallbackConfigured={supabaseLocalMask.configured}
            fallbackLast4={supabaseLocalMask.last4}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="settings-supabase-url" className="text-xs font-medium text-slate-300">
              Supabase Project HTTPS URL
            </label>
            <input
              id="settings-supabase-url"
              type="url"
              value={supabaseUrl}
              onChange={(e) => setSupabaseUrl(e.target.value)}
              placeholder="https://your-project.supabase.co"
              className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="settings-supabase-anon" className="text-xs font-medium text-slate-300">
                Supabase Anon Key
              </label>
              <button
                type="button"
                onClick={async () => {
                  setSupabaseAnonDraft('');
                  setSupabaseUrl('');
                  const res = await deleteIntegrationSecret('supabase_override');
                  setSupabaseFeedback({
                    ok: res.ok,
                    text: res.ok ? 'Supabase override cleared.' : res.error || 'Failed to clear override.',
                  });
                }}
                className="text-xs text-rose-300 hover:text-rose-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear
              </button>
            </div>
            <div className="relative flex items-center">
              <input
                ref={supabaseInputRef}
                id="settings-supabase-anon"
                type={showSupabaseAnon ? 'text' : 'password'}
                value={supabaseAnonDraft}
                onChange={(e) => setSupabaseAnonDraft(e.target.value)}
                autoComplete="new-password"
                placeholder={
                  supabaseMeta?.configured
                    ? `Configured ••••${supabaseMeta.last4 || '••••'} (enter new key to rotate)`
                    : 'Enter Supabase anon key...'
                }
                className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                aria-label={showSupabaseAnon ? 'Hide Supabase anon key' : 'Show Supabase anon key'}
                onClick={() => setShowSupabaseAnon((v) => !v)}
                className="absolute right-3 text-slate-400 hover:text-white cursor-pointer"
              >
                {showSupabaseAnon ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleSaveSupabaseOverride}
            disabled={isSavingSupabase}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSavingSupabase ? 'Saving...' : 'Save Supabase Override'}
          </button>
          {supabaseFeedback && (
            <span className={`text-xs font-mono ${supabaseFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
              {supabaseFeedback.text}
            </span>
          )}
        </div>
      </section>

      {/* Card 6: News Feeds */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Rss className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h3 id="card-news-title" className="text-sm font-semibold text-white">
                News Feeds
              </h3>
              <p className="text-[11px] text-slate-400">
                Public HTTPS RSS feeds for the News & AI Wire ({newsFeeds.length}/10 configured).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetNewsFeeds}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>

        <div className="divide-y divide-white/10">
          {newsFeeds.map((feed, idx) => (
            <div key={`${feed.url}-${idx}`} className="py-2 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-white truncate">{feed.name}</div>
                <div className="text-[11px] font-mono text-slate-400 truncate">{feed.url}</div>
              </div>
              <button
                type="button"
                aria-label={`Remove feed ${feed.name}`}
                onClick={() => handleRemoveNewsFeed(idx)}
                className="text-slate-400 hover:text-rose-300 p-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={newFeedName}
            onChange={(e) => setNewFeedName(e.target.value)}
            placeholder="Feed label (e.g. FXStreet Wire)"
            aria-label="New news feed label"
            className="sm:col-span-4 px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs focus:outline-none focus:border-amber-400"
          />
          <input
            type="url"
            value={newFeedUrl}
            onChange={(e) => setNewFeedUrl(e.target.value)}
            placeholder="https://example.com/rss.xml"
            aria-label="New news feed HTTPS URL"
            className="sm:col-span-6 px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
          />
          <button
            type="button"
            onClick={handleAddNewsFeed}
            className="sm:col-span-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Feed</span>
          </button>
        </div>

        {newsFeedFeedback && (
          <p className={`text-xs font-mono ${newsFeedFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
            {newsFeedFeedback.text}
          </p>
        )}
      </section>

      {/* Card 7: Allowed AI Hosts */}
      <section className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-amber-400 shrink-0" />
          <div>
            <h3 id="card-hosts-title" className="text-sm font-semibold text-white">
              Allowed AI Hosts
            </h3>
            <p className="text-[11px] text-slate-400">
              Additional public HTTPS hostnames permitted for Custom AI endpoints (bare hostnames only).
            </p>
          </div>
        </div>

        {allowedHosts.length > 0 && (
          <div className="divide-y divide-white/10">
            {allowedHosts.map((host) => (
              <div key={host} className="py-2 flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-200">{host}</span>
                <button
                  type="button"
                  aria-label={`Remove allowed host ${host}`}
                  onClick={() => handleRemoveAllowedHost(host)}
                  className="text-slate-400 hover:text-rose-300 p-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="pt-3 border-t border-white/10 flex flex-wrap gap-2">
          <input
            type="text"
            value={newHostInput}
            onChange={(e) => setNewHostInput(e.target.value)}
            placeholder="e.g. api.together.xyz"
            aria-label="Allowed AI hostname"
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
          />
          <button
            type="button"
            onClick={handleAddAllowedHost}
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Host</span>
          </button>
        </div>

        {hostFeedback && (
          <p className={`text-xs font-mono ${hostFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
            {hostFeedback.text}
          </p>
        )}
      </section>
    </div>
  );
};
