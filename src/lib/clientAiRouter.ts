import { UserSettings } from '../types/trade';
import {
  DEFAULT_AI_MODELS,
  PROVIDER_BASE_URL_DEFAULTS,
  AiProviderId,
} from './config/defaults';
import { getAiHeadersAsync } from './aiClient';
import { getLocalSecrets } from './localVault';
import {
  emitKeyFailoverEvent,
  isRateLimitOrQuotaError,
  notifyFailoverFromResponse,
} from './keyFailover';
import {
  isMissingBackendResponse,
  resolveBackendApiUrl,
} from './marketData/clientMarketRouter';

export interface ResolvedClientAiCredentials {
  provider: string;
  apiKey: string;
  backupApiKey: string;
  model: string;
  baseUrl: string;
}

export interface DirectAiCallParams {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  maxTokens?: number;
  responseMimeType?: string;
  inlineData?: { mimeType: string; data: string };
}

export interface AiRouterResponse<T = any> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  source: 'backend' | 'direct';
  usedBackupKey?: boolean;
}

export interface DiscoveredAiModel {
  id: string;
  label: string;
}

export interface DiscoverModelsResponse {
  ok: boolean;
  status: number;
  provider: string;
  models: DiscoveredAiModel[];
  error?: string;
  source: 'backend' | 'direct';
  usedBackupKey?: boolean;
}

export function resolveClientAiCredentials(settings?: UserSettings): ResolvedClientAiCredentials {
  const aiCfg = settings?.aiConfig;
  const localSecrets = getLocalSecrets();
  const provider = String(aiCfg?.provider || 'GEMINI').trim().toUpperCase();

  const mappedKey = localSecrets.aiApiKeysByProvider?.[provider];
  const hasMappedKeys = Boolean(
    localSecrets.aiApiKeysByProvider && Object.keys(localSecrets.aiApiKeysByProvider).length > 0
  );
  const apiKey = (
    aiCfg?.apiKey?.trim() ||
    mappedKey ||
    (!hasMappedKeys ? localSecrets.aiApiKey : '') ||
    ''
  ).trim();

  const mappedBackup = localSecrets.aiBackupApiKeysByProvider?.[provider];
  const hasMappedBackups = Boolean(
    localSecrets.aiBackupApiKeysByProvider &&
      Object.keys(localSecrets.aiBackupApiKeysByProvider).length > 0
  );
  const rawBackup = (
    aiCfg?.backupApiKey?.trim() ||
    mappedBackup ||
    (!hasMappedBackups ? localSecrets.aiBackupApiKey : '') ||
    ''
  ).trim();
  const backupApiKey = rawBackup && rawBackup !== apiKey ? rawBackup : '';

  const fallbackModel = DEFAULT_AI_MODELS[provider as AiProviderId] || '';
  const model = (aiCfg?.model?.trim() || fallbackModel).trim();
  const baseUrl = (aiCfg?.baseUrl || '').trim();

  return { provider, apiKey, backupApiKey, model, baseUrl };
}

function normalizeOpenAiBaseUrlClient(provider: string, rawBaseUrl: string): string {
  const defaultBaseUrl = PROVIDER_BASE_URL_DEFAULTS[provider] || '';
  let normalizedBaseUrl = (rawBaseUrl || defaultBaseUrl).trim().replace(/\/+$/, '');
  if (!normalizedBaseUrl) return '';
  try {
    const parsedBase = new URL(normalizedBaseUrl);
    const cleanPath = parsedBase.pathname.replace(/\/+$/, '');
    if (provider === 'OPENROUTER' && parsedBase.hostname.toLowerCase() === 'openrouter.ai') {
      if (cleanPath === '' || cleanPath === '/api') {
        normalizedBaseUrl = `${parsedBase.origin}/api/v1`;
      }
    } else if (provider === 'GROQ' && parsedBase.hostname.toLowerCase() === 'api.groq.com') {
      if (cleanPath === '' || cleanPath === '/openai' || cleanPath === '/v1') {
        normalizedBaseUrl = `${parsedBase.origin}/openai/v1`;
      }
    } else if (cleanPath === '' && !normalizedBaseUrl.endsWith('/v1')) {
      normalizedBaseUrl = `${parsedBase.origin}/v1`;
    }
  } catch {}
  return normalizedBaseUrl;
}

function normalizeOpenAiEndpoint(provider: string, rawBaseUrl: string): string {
  const normalizedBaseUrl = normalizeOpenAiBaseUrlClient(provider, rawBaseUrl);
  if (!normalizedBaseUrl) return '';
  return normalizedBaseUrl.endsWith('/chat/completions')
    ? normalizedBaseUrl
    : `${normalizedBaseUrl}/chat/completions`;
}

function stripReasoningThinkTags(raw: string): string {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
  return cleaned || raw.trim();
}

export function extractJsonFromAiTextClient(rawText: string): any | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  let cleaned = stripReasoningThinkTags(rawText);
  try {
    return JSON.parse(cleaned);
  } catch {}
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {}
  }
  cleaned = cleaned.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {}
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

async function executeDirectAiSingleKey(
  creds: ResolvedClientAiCredentials,
  keyToUse: string,
  params: DirectAiCallParams
): Promise<{ ok: boolean; status: number; text?: string; error?: string }> {
  const { provider, model, baseUrl } = creds;

  if (!keyToUse && provider !== 'CUSTOM') {
    return {
      ok: false,
      status: 401,
      error: `API key required for ${provider}. Configure your credentials in Settings → Integrations & Secrets.`,
    };
  }
  if (!model) {
    return {
      ok: false,
      status: 400,
      error: `Model configuration error for ${provider}: select a model in Settings → Integrations & Secrets.`,
    };
  }

  if (provider === 'GEMINI') {
    const geminiBase = (baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const url = `${geminiBase}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(keyToUse)}`;
    const parts: any[] = [];
    if (params.inlineData) {
      parts.push({ inlineData: params.inlineData });
    }
    if (params.prompt) {
      parts.push({ text: params.prompt });
    }
    const payload: Record<string, any> = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
        ...(typeof params.maxTokens === 'number' ? { maxOutputTokens: params.maxTokens } : {}),
        ...(params.responseMimeType ? { responseMimeType: params.responseMimeType } : {}),
      },
    };
    if (params.systemInstruction) {
      payload.systemInstruction = { parts: [{ text: params.systemInstruction }] };
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const raw = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {}
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || raw.slice(0, 200) || `HTTP ${res.status}`;
      return { ok: false, status: data?.error?.code || res.status || 502, error: `Gemini API Error: ${msg}` };
    }
    const outParts = data?.candidates?.[0]?.content?.parts || [];
    const text = Array.isArray(outParts)
      ? outParts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('')
      : '';
    return { ok: true, status: 200, text };
  }

  if (provider === 'ANTHROPIC') {
    let anthropicUrl = 'https://api.anthropic.com/v1/messages';
    if (baseUrl) {
      const trimmed = baseUrl.replace(/\/+$/, '');
      try {
        const parsed = new URL(trimmed);
        const cleanPath = parsed.pathname.replace(/\/+$/, '');
        anthropicUrl = cleanPath === '' || cleanPath === '/v1' ? `${parsed.origin}/v1/messages` : trimmed;
      } catch {
        anthropicUrl = trimmed;
      }
    }
    const content: any = params.inlineData
      ? [
          params.inlineData.mimeType === 'application/pdf'
            ? {
                type: 'document',
                source: { type: 'base64', media_type: 'application/pdf', data: params.inlineData.data },
              }
            : {
                type: 'image',
                source: { type: 'base64', media_type: params.inlineData.mimeType, data: params.inlineData.data },
              },
          { type: 'text', text: params.prompt },
        ]
      : params.prompt;

    const res = await fetch(anthropicUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': keyToUse,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        ...(params.systemInstruction ? { system: params.systemInstruction } : {}),
        messages: [{ role: 'user', content }],
        max_tokens: params.maxTokens ?? 4096,
        ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
      }),
    });
    const raw = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {}
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || raw.slice(0, 200) || `HTTP ${res.status}`;
      return { ok: false, status: res.status || 502, error: `Anthropic API Error (${res.status}): ${msg}` };
    }
    return { ok: true, status: 200, text: data?.content?.[0]?.text || '' };
  }

  // OpenAI-compatible providers (OPENAI, OPENROUTER, DEEPSEEK, GROQ, NVIDIA, CUSTOM)
  const endpointUrl = normalizeOpenAiEndpoint(provider, baseUrl);
  if (!endpointUrl) {
    return {
      ok: false,
      status: 400,
      error: `Custom Base URL is required for ${provider}.`,
    };
  }

  const messages: any[] = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  const userContent = params.inlineData
    ? [
        { type: 'text', text: params.prompt || 'Analyze the attached image.' },
        { type: 'image_url', image_url: { url: `data:${params.inlineData.mimeType};base64,${params.inlineData.data}` } },
      ]
    : params.prompt;
  messages.push({ role: 'user', content: userContent });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (keyToUse) {
    headers.Authorization = `Bearer ${keyToUse}`;
  }

  const sendCompat = async (
    useMaxCompletionTokens: boolean,
    omitTemp: boolean,
    mergeSystemIntoUser: boolean = false,
    overrideMaxTokens?: number
  ) => {
    const effectiveMessages = mergeSystemIntoUser
      ? (() => {
          const sysParts = messages.filter((m) => m.role === 'system').map((m) => String(m.content || ''));
          const nonSys = messages.filter((m) => m.role !== 'system').map((m) => ({ ...m }));
          if (sysParts.length > 0 && nonSys.length > 0) {
            const prefix = `${sysParts.join('\n\n')}\n\n`;
            if (typeof nonSys[0].content === 'string') {
              nonSys[0].content = `${prefix}${nonSys[0].content}`;
            } else if (Array.isArray(nonSys[0].content)) {
              nonSys[0].content = [{ type: 'text', text: prefix }, ...nonSys[0].content];
            }
          }
          return nonSys;
        })()
      : messages;

    const tokenBudget = overrideMaxTokens ?? params.maxTokens ?? 4096;
    const payload: Record<string, any> = {
      model,
      messages: effectiveMessages,
      stream: false,
    };
    if (!omitTemp && typeof params.temperature === 'number') {
      payload.temperature = params.temperature;
    }
    if (useMaxCompletionTokens) {
      payload.max_completion_tokens = tokenBudget;
    } else {
      payload.max_tokens = tokenBudget;
    }
    const resp = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const rawText = await resp.text().catch(() => '');
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {}
    return { res: resp, raw: rawText, data: parsed };
  };

  let { res, raw, data } = await sendCompat(false, false, false);

  if (!res.ok && (res.status === 400 || res.status === 422)) {
    const errText = String(
      (typeof data?.error === 'string' ? data.error : data?.error?.message) || data?.message || raw
    );
    const needsCompletionTokens = /max_completion_tokens|max_tokens.*unsupported/i.test(errText);
    const needsTokenCap = /max_tokens|max_completion_tokens|context_length|token limit|too large/i.test(errText);
    const needsDefaultTemp = /temperature/i.test(errText);
    const needsMergeSystem = /system role|developer instruction|role\s*[:=]\s*system/i.test(errText);
    if (needsCompletionTokens || needsDefaultTemp || needsMergeSystem || needsTokenCap) {
      const cappedTokens = needsTokenCap && !needsCompletionTokens ? Math.min(params.maxTokens ?? 1024, 1024) : undefined;
      ({ res, raw, data } = await sendCompat(
        needsCompletionTokens,
        needsDefaultTemp,
        needsMergeSystem,
        cappedTokens
      ));
    }
  }

  if (!res.ok || data?.error) {
    const errObj = data?.error;
    const msg =
      (typeof errObj === 'string' ? errObj : errObj?.message) ||
      data?.message ||
      raw.slice(0, 200) ||
      `HTTP ${res.status}`;
    const errStatus = !res.ok ? res.status : Number(errObj?.code) || 502;
    return { ok: false, status: errStatus, error: `${provider} API Error (${errStatus}): ${msg}` };
  }

  const choiceMsg = data?.choices?.[0]?.message;
  let text = '';
  if (typeof choiceMsg?.content === 'string') {
    text = choiceMsg.content;
  } else if (Array.isArray(choiceMsg?.content)) {
    text = choiceMsg.content.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
  }
  const reasoning =
    (typeof choiceMsg?.reasoning_content === 'string' ? choiceMsg.reasoning_content : '') ||
    (typeof choiceMsg?.reasoning === 'string' ? choiceMsg.reasoning : '');
  if (!text.trim() && reasoning.trim()) {
    text = reasoning.trim();
  }
  if (!text.trim() && typeof data?.choices?.[0]?.text === 'string') {
    text = data.choices[0].text;
  }
  text = stripReasoningThinkTags(text);
  return { ok: true, status: 200, text };
}

async function executeDirectAiWithFailover(
  creds: ResolvedClientAiCredentials,
  params: DirectAiCallParams,
  endpoint: string
): Promise<{ ok: boolean; status: number; text?: string; error?: string; usedBackupKey?: boolean }> {
  const primaryKey = creds.apiKey;
  const backupKey = creds.backupApiKey;
  const activeKey = primaryKey || backupKey;

  try {
    const primaryRes = await executeDirectAiSingleKey(creds, activeKey, params);
    if (primaryRes.ok) {
      return { ...primaryRes, usedBackupKey: !primaryKey && Boolean(backupKey) };
    }
    if (primaryKey && backupKey && isRateLimitOrQuotaError(primaryRes.status, primaryRes.error)) {
      emitKeyFailoverEvent({
        kind: 'AI',
        provider: creds.provider,
        reason: primaryRes.error || 'Rate limit reached',
        endpoint,
        timestamp: Date.now(),
      });
      const backupRes = await executeDirectAiSingleKey(creds, backupKey, params);
      return { ...backupRes, usedBackupKey: true };
    }
    return primaryRes;
  } catch (err: any) {
    const msg = String(err?.message || '');
    const isCorsOrNetwork =
      err?.name === 'TypeError' || /failed to fetch|networkerror|cors|load failed/i.test(msg);
    if (isCorsOrNetwork && creds.provider === 'NVIDIA' && !creds.baseUrl) {
      return {
        ok: false,
        status: 0,
        error:
          'NVIDIA NIM (integrate.api.nvidia.com) blocks direct browser CORS requests when running without the ODIN Express backend. Run ODIN with the Node server, supply a CORS proxy in Custom Base URL, or switch AI Provider (e.g. Groq / Gemini / OpenAI / DeepSeek / OpenRouter).',
      };
    }
    return {
      ok: false,
      status: 0,
      error: isCorsOrNetwork
        ? `${creds.provider} direct browser request blocked or unreachable (${msg || 'CORS / network error'}).`
        : msg || 'Direct AI request failed.',
    };
  }
}

export async function postAiEndpointWithFallback<T = any>(options: {
  endpoint: string;
  body: Record<string, any>;
  settings?: UserSettings;
  extraHeaders?: Record<string, string>;
  directFallback?: {
    params: DirectAiCallParams;
    buildResponseData: (text: string) => T;
  };
}): Promise<AiRouterResponse<T>> {
  const { endpoint, body, settings, extraHeaders, directFallback } = options;
  const creds = resolveClientAiCredentials(settings);
  const aiHeaders = await getAiHeadersAsync(settings);
  const headers: Record<string, string> = {
    ...aiHeaders,
    ...(extraHeaders || {}),
  };

  let backendMissing = false;

  try {
    const res = await fetch(resolveBackendApiUrl(endpoint), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const didFailover = notifyFailoverFromResponse(
      res,
      'AI',
      creds.provider || 'AI',
      endpoint
    );
    const rawText = await res.text().catch(() => '');
    let data: any = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
    }

    if (res.ok && data && typeof data === 'object') {
      return {
        ok: true,
        status: res.status,
        data: data as T,
        source: 'backend',
        ...(didFailover ? { usedBackupKey: true } : {}),
      };
    }

    if (!isMissingBackendResponse(res, data)) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const nonJsonHint =
        !data && rawText
          ? contentType.includes('text/html')
            ? `ODIN API gateway returned HTML HTTP ${res.status} (non-JSON). Verify backend server health or retry.`
            : `ODIN API returned non-JSON HTTP ${res.status}: ${rawText.replace(/<[^>]+>/g, ' ').trim().slice(0, 140)}`
          : `ODIN API returned HTTP ${res.status}.`;
      return {
        ok: false,
        status: res.status,
        data: data ?? undefined,
        error: data?.error || nonJsonHint,
        source: 'backend',
        ...(didFailover ? { usedBackupKey: true } : {}),
      };
    }

    backendMissing = true;
  } catch (err: any) {
    if (!directFallback) {
      return {
        ok: false,
        status: 0,
        error: err?.message || 'Unable to reach ODIN AI backend.',
        source: 'backend',
      };
    }
    backendMissing = true;
  }

  if (backendMissing && directFallback) {
    const directRes = await executeDirectAiWithFailover(creds, directFallback.params, endpoint);
    if (directRes.ok) {
      return {
        ok: true,
        status: directRes.status,
        data: directFallback.buildResponseData(directRes.text || ''),
        source: 'direct',
        ...(directRes.usedBackupKey ? { usedBackupKey: true } : {}),
      };
    }
    return {
      ok: false,
      status: directRes.status,
      error: directRes.error || 'Direct AI request failed.',
      source: 'direct',
      ...(directRes.usedBackupKey ? { usedBackupKey: true } : {}),
    };
  }

  return {
    ok: false,
    status: 404,
    error: `ODIN AI endpoint ${endpoint} is unavailable on this static host. Run the ODIN Express server to use server-side AI proxies.`,
    source: 'backend',
  };
}

function filterAndDedupeClientModels(
  rawItems: Array<{ id: string; label?: string }>
): DiscoveredAiModel[] {
  const seen = new Set<string>();
  const cleaned: DiscoveredAiModel[] = [];
  for (const item of rawItems) {
    const id = String(item?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    cleaned.push({ id, label: String(item?.label || id).trim() || id });
  }
  const chatLikely = cleaned.filter(
    (m) =>
      !/\b(whisper|tts|dall-e|embedding|moderation|realtime|transcribe|sora|audio|aqa)\b/i.test(
        m.id
      )
  );
  return (chatLikely.length > 0 ? chatLikely : cleaned).slice(0, 120);
}

async function discoverDirectAiModelsSingleKey(
  creds: ResolvedClientAiCredentials,
  keyToUse: string
): Promise<{ ok: boolean; status: number; models: DiscoveredAiModel[]; error?: string }> {
  const { provider, baseUrl } = creds;

  if (!keyToUse && provider !== 'CUSTOM') {
    return {
      ok: false,
      status: 401,
      models: [],
      error: `API key required to detect models for ${provider}.`,
    };
  }

  if (provider === 'GEMINI') {
    const geminiBase = (baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const res = await fetch(`${geminiBase}/models?pageSize=100`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-goog-api-key': keyToUse,
      },
    });
    const raw = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {}
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || raw.slice(0, 200) || `HTTP ${res.status}`;
      return { ok: false, status: data?.error?.code || res.status || 502, models: [], error: `Gemini API Error: ${msg}` };
    }
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const usable = rawModels.filter(
      (m: any) =>
        !Array.isArray(m?.supportedGenerationMethods) ||
        m.supportedGenerationMethods.includes('generateContent')
    );
    return {
      ok: true,
      status: 200,
      models: filterAndDedupeClientModels(
        usable.map((m: any) => {
          const cleanId = String(m?.name || '').replace(/^models\//, '').trim();
          return { id: cleanId, label: m?.displayName || cleanId };
        })
      ),
    };
  }

  if (provider === 'ANTHROPIC') {
    let modelsUrl = 'https://api.anthropic.com/v1/models';
    if (baseUrl) {
      const trimmed = baseUrl.replace(/\/+$/, '');
      try {
        const parsed = new URL(trimmed);
        const cleanPath = parsed.pathname.replace(/\/+$/, '').replace(/\/messages$/, '');
        modelsUrl =
          cleanPath === '' || cleanPath === '/v1'
            ? `${parsed.origin}/v1/models`
            : `${parsed.origin}${cleanPath}/models`;
      } catch {}
    }
    const res = await fetch(modelsUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-key': keyToUse,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    const raw = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {}
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || raw.slice(0, 200) || `HTTP ${res.status}`;
      return { ok: false, status: res.status || 502, models: [], error: `Anthropic API Error (${res.status}): ${msg}` };
    }
    const rows = Array.isArray(data?.data) ? data.data : [];
    return {
      ok: true,
      status: 200,
      models: filterAndDedupeClientModels(
        rows.map((m: any) => ({ id: String(m?.id || ''), label: m?.display_name || m?.id }))
      ),
    };
  }

  const normalizedBaseUrl = normalizeOpenAiBaseUrlClient(provider, baseUrl);
  if (!normalizedBaseUrl) {
    return {
      ok: false,
      status: 400,
      models: [],
      error: `Custom Base URL is required for ${provider}.`,
    };
  }
  const baseWithoutChat = normalizedBaseUrl.replace(/\/chat\/completions$/, '');
  const modelsUrl = baseWithoutChat.endsWith('/models')
    ? baseWithoutChat
    : `${baseWithoutChat}/models`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (keyToUse) headers.Authorization = `Bearer ${keyToUse}`;
  const res = await fetch(modelsUrl, { method: 'GET', headers });
  const raw = await res.text().catch(() => '');
  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {}
  if (!res.ok || data?.error) {
    const errObj = data?.error;
    const msg =
      (typeof errObj === 'string' ? errObj : errObj?.message) ||
      data?.message ||
      raw.slice(0, 200) ||
      `HTTP ${res.status}`;
    const errStatus = !res.ok ? res.status : Number(errObj?.code) || 502;
    return { ok: false, status: errStatus, models: [], error: `${provider} API Error (${errStatus}): ${msg}` };
  }
  const rows = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  return {
    ok: true,
    status: 200,
    models: filterAndDedupeClientModels(
      rows.map((m: any) => ({
        id: String(m?.id || m?.name || ''),
        label: String(m?.name || m?.id || ''),
      }))
    ),
  };
}

export async function discoverAiModelsWithFallback(options: {
  settings?: UserSettings;
  extraHeaders?: Record<string, string>;
}): Promise<DiscoverModelsResponse> {
  const creds = resolveClientAiCredentials(options.settings);
  const aiHeaders = await getAiHeadersAsync(options.settings);
  const headers: Record<string, string> = {
    ...aiHeaders,
    ...(options.extraHeaders || {}),
  };

  let backendMissing = false;
  try {
    const res = await fetch(resolveBackendApiUrl('/api/ai/models'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        provider: creds.provider,
        ...(creds.apiKey ? { apiKey: creds.apiKey } : {}),
        ...(creds.backupApiKey ? { backupApiKey: creds.backupApiKey } : {}),
        ...(creds.baseUrl !== undefined ? { baseUrl: creds.baseUrl } : {}),
      }),
    });
    const didFailover = notifyFailoverFromResponse(
      res,
      'AI',
      creds.provider || 'AI',
      '/api/ai/models'
    );
    const rawText = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {}

    if (res.ok && data && Array.isArray(data.models)) {
      return {
        ok: true,
        status: res.status,
        provider: creds.provider,
        models: data.models,
        source: 'backend',
        ...(didFailover || data.usedBackupKey ? { usedBackupKey: true } : {}),
      };
    }

    if (!isMissingBackendResponse(res, data)) {
      return {
        ok: false,
        status: res.status,
        provider: creds.provider,
        models: [],
        error: data?.error || `Model discovery returned HTTP ${res.status}.`,
        source: 'backend',
        ...(didFailover ? { usedBackupKey: true } : {}),
      };
    }
    backendMissing = true;
  } catch (err: any) {
    backendMissing = true;
  }

  if (backendMissing) {
    const primaryKey = creds.apiKey;
    const backupKey = creds.backupApiKey;
    const activeKey = primaryKey || backupKey;
    try {
      const directRes = await discoverDirectAiModelsSingleKey(creds, activeKey);
      if (directRes.ok) {
        return {
          ok: true,
          status: directRes.status,
          provider: creds.provider,
          models: directRes.models,
          source: 'direct',
          ...(!primaryKey && backupKey ? { usedBackupKey: true } : {}),
        };
      }
      if (primaryKey && backupKey && isRateLimitOrQuotaError(directRes.status, directRes.error)) {
        emitKeyFailoverEvent({
          kind: 'AI',
          provider: creds.provider,
          reason: directRes.error || 'Rate limit reached',
          endpoint: '/api/ai/models',
          timestamp: Date.now(),
        });
        const backupRes = await discoverDirectAiModelsSingleKey(creds, backupKey);
        return {
          ok: backupRes.ok,
          status: backupRes.status,
          provider: creds.provider,
          models: backupRes.models,
          error: backupRes.error,
          source: 'direct',
          usedBackupKey: true,
        };
      }
      return {
        ok: false,
        status: directRes.status,
        provider: creds.provider,
        models: [],
        error: directRes.error,
        source: 'direct',
      };
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isCorsOrNetwork =
        err?.name === 'TypeError' || /failed to fetch|networkerror|cors|load failed/i.test(msg);
      return {
        ok: false,
        status: 0,
        provider: creds.provider,
        models: [],
        error:
          isCorsOrNetwork && creds.provider === 'NVIDIA' && !creds.baseUrl
            ? 'NVIDIA NIM blocks direct browser CORS requests on static hosts. Run ODIN with the Express server or add a CORS proxy Base URL to auto-detect models.'
            : isCorsOrNetwork
              ? `${creds.provider} /models request blocked or unreachable (${msg || 'CORS / network error'}).`
              : msg || 'Model discovery failed.',
        source: 'direct',
      };
    }
  }

  return {
    ok: false,
    status: 404,
    provider: creds.provider,
    models: [],
    error: 'Unable to detect AI models.',
    source: 'backend',
  };
}
