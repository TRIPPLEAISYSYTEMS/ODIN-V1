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

function normalizeOpenAiEndpoint(provider: string, rawBaseUrl: string): string {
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

  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages,
      ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
      max_tokens: params.maxTokens ?? 4096,
      stream: false,
    }),
  });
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
