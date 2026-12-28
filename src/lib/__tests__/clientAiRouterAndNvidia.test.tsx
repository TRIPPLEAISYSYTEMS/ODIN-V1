// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../types/trade';
import {
  postAiEndpointWithFallback,
  discoverAiModelsWithFallback,
  resolveClientAiCredentials,
  extractJsonFromAiTextClient,
} from '../clientAiRouter';
import { isMissingBackendResponse } from '../marketData/clientMarketRouter';
import { setServerVaultEnabled } from '../aiClient';
import { clearLocalVault, saveLocalSecrets } from '../localVault';
import { subscribeKeyFailover, type KeyFailoverEvent } from '../keyFailover';

describe('Client AI Router, Non-JSON Gateway Errors & Static Host Fallback', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLocalVault();
    setServerVaultEnabled(false);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    setServerVaultEnabled(false);
    vi.unstubAllGlobals();
  });

  it('detects 404, 405, and text/html SPA fallback responses without misclassifying JSON errors or plain 200s', () => {
    expect(isMissingBackendResponse(new Response('ok', { status: 200 }), {})).toBe(false);
    expect(
      isMissingBackendResponse(
        new Response('<html><body>405 Not Allowed</body></html>', {
          status: 405,
          headers: { 'Content-Type': 'text/html' },
        }),
        null
      )
    ).toBe(true);
    expect(
      isMissingBackendResponse(
        new Response('<!doctype html><html><div id="root"></div></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
        null
      )
    ).toBe(true);
    expect(
      isMissingBackendResponse(
        new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
        { error: 'Not found' }
      )
    ).toBe(false);
    expect(
      isMissingBackendResponse(
        new Response('<html><title>504 Gateway Timeout</title></html>', {
          status: 504,
          headers: { 'Content-Type': 'text/html' },
        }),
        null
      )
    ).toBe(false);
  });

  it('resolves credentials from local vault maps and deduplicates matching backup keys', () => {
    saveLocalSecrets({
      aiApiKeysByProvider: { NVIDIA: 'nvapi-vault-1' },
      aiBackupApiKeysByProvider: { NVIDIA: 'nvapi-vault-1' },
    });
    const deduped = resolveClientAiCredentials({
      ...DEFAULT_USER_SETTINGS,
      aiConfig: { provider: 'NVIDIA', apiKey: '', model: '', baseUrl: '' },
    });
    expect(deduped.apiKey).toBe('nvapi-vault-1');
    expect(deduped.backupApiKey).toBe('');
    expect(deduped.model.length).toBeGreaterThan(0);

    clearLocalVault();
    saveLocalSecrets({ aiApiKey: 'legacy-key', aiBackupApiKey: 'legacy-backup' });
    const legacy = resolveClientAiCredentials({
      ...DEFAULT_USER_SETTINGS,
      aiConfig: { provider: 'OPENAI', apiKey: '', model: 'gpt-4o-mini', baseUrl: '' },
    });
    expect(legacy.apiKey).toBe('legacy-key');
    expect(legacy.backupApiKey).toBe('legacy-backup');
  });

  it('extracts JSON cleanly across <think> tags, markdown fences, and surrounded prose', () => {
    expect(extractJsonFromAiTextClient('')).toBeNull();
    expect(extractJsonFromAiTextClient('<think>thinking</think>{"ok":true}')).toEqual({ ok: true });
    expect(
      extractJsonFromAiTextClient('<think>unclosed reasoning')
    ).toBeNull();
    expect(
      extractJsonFromAiTextClient('Here is the output:\n```json\n{"bias":"BULLISH"}\n```')
    ).toEqual({ bias: 'BULLISH' });
    expect(
      extractJsonFromAiTextClient('Summary before {"confidence":82,"notes":"clean"} trailing text')
    ).toEqual({ confidence: 82, notes: 'clean' });
  });

  it('reports HTTP 504 HTML gateway responses explicitly instead of blaming API key or model', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (input.toString().includes('/api/ai/chat')) {
          return new Response('<html><title>504 Gateway Timeout</title></html>', {
            status: 504,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        throw new Error(`Unexpected direct fetch to ${input.toString()}`);
      })
    );

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'NVIDIA',
        apiKey: 'nvapi-test-1234',
        model: 'nvidia/nemotron-3.5-decision-8b',
        baseUrl: '',
      },
    };

    const res = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'Reply with OK.', testConnection: true },
      settings,
      directFallback: {
        params: { prompt: 'Reply with OK.', temperature: 0, maxTokens: 1024 },
        buildResponseData: (text) => ({ reply: text }),
      },
    });

    expect(res.ok).toBe(false);
    expect(res.status).toBe(504);
    expect(res.error).toContain('HTTP 504');
    expect(res.error).not.toContain('Check API Key and model');
  });

  it('returns backend JSON successes and explicit non-JSON or unreachable backend errors cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ reply: 'Backend OK' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    const okRes = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'hi' },
      settings: DEFAULT_USER_SETTINGS,
    });
    expect(okRes).toEqual({
      ok: true,
      status: 200,
      data: { reply: 'Backend OK' },
      source: 'backend',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('Bad Gateway Upstream Text', {
          status: 502,
          headers: { 'Content-Type': 'text/plain' },
        })
      )
    );
    const txtErr = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'hi' },
      settings: DEFAULT_USER_SETTINGS,
    });
    expect(txtErr.ok).toBe(false);
    expect(txtErr.status).toBe(502);
    expect(txtErr.error).toContain('Bad Gateway Upstream Text');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Socket hang up');
      })
    );
    const netErr = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'hi' },
      settings: DEFAULT_USER_SETTINGS,
    });
    expect(netErr.ok).toBe(false);
    expect(netErr.error).toContain('Socket hang up');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('missing', { status: 404 }))
    );
    const noFallback = await postAiEndpointWithFallback({
      endpoint: '/api/ai/custom',
      body: {},
      settings: DEFAULT_USER_SETTINGS,
    });
    expect(noFallback.ok).toBe(false);
    expect(noFallback.status).toBe(404);
    expect(noFallback.error).toContain('unavailable on this static host');
  });

  it('routes GEMINI and ANTHROPIC direct static fallbacks with inlineData, systemInstruction, and error reporting', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.includes('/api/ai/')) {
          return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
        }
        if (url.includes('generativelanguage.googleapis.com')) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: 'Gemini ' }, { text: 'Live OK' }] } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('api.anthropic.com')) {
          return new Response(
            JSON.stringify({ content: [{ text: '{"summary":"Anthropic OK"}' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('bad', { status: 500 });
      })
    );

    const gemRes = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'GEMINI', apiKey: 'gm-key', model: 'gemini-2.5-flash', baseUrl: '' },
      },
      directFallback: {
        params: {
          prompt: 'Analyze',
          systemInstruction: 'Be concise',
          temperature: 0.1,
          maxTokens: 256,
          responseMimeType: 'application/json',
          inlineData: { mimeType: 'image/png', data: 'AAAA' },
        },
        buildResponseData: (text) => ({ reply: text }),
      },
    });
    expect(gemRes.ok).toBe(true);
    expect(gemRes.data?.reply).toBe('Gemini Live OK');

    const claudeRes = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/coach',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: {
          provider: 'ANTHROPIC',
          apiKey: 'sk-ant-test',
          model: 'claude-sonnet-4-5',
          baseUrl: 'https://api.anthropic.com/v1',
        },
      },
      directFallback: {
        params: {
          prompt: 'Review PDF',
          systemInstruction: 'JSON only',
          temperature: 0,
          inlineData: { mimeType: 'application/pdf', data: 'JVBERi0x' },
        },
        buildResponseData: (text) => ({ reply: text }),
      },
    });
    expect(claudeRes.ok).toBe(true);
    expect(claudeRes.data?.reply).toContain('Anthropic OK');
  });

  it('handles OpenRouter endpoint normalization, reasoning fallback, HTTP-200 wrapped 429 failover, and missing credential errors', async () => {
    const calledUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        calledUrls.push(url);
        if (url.includes('/api/ai/chat')) {
          return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
        }
        if (url === 'https://openrouter.ai/api/v1/chat/completions') {
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth === 'Bearer or-primary') {
            return new Response(
              JSON.stringify({ error: { message: 'quota exceeded', code: 429 } }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: '<think>step 1</think>Final Answer',
                    reasoning_content: 'hidden reasoning',
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ choices: [{ text: 'Fallback text choice' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const orRes = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: {
          provider: 'OPENROUTER',
          apiKey: 'or-primary',
          backupApiKey: 'or-backup',
          model: 'openai/gpt-4o-mini',
          baseUrl: 'https://openrouter.ai',
        },
      },
      directFallback: {
        params: {
          prompt: 'Test',
          systemInstruction: 'System',
          inlineData: { mimeType: 'image/png', data: 'BBBB' },
        },
        buildResponseData: (text) => ({ reply: text }),
      },
    });
    expect(orRes.ok).toBe(true);
    expect(orRes.usedBackupKey).toBe(true);
    expect(orRes.data?.reply).toBe('Final Answer');
    expect(calledUrls).toContain('https://openrouter.ai/api/v1/chat/completions');

    // Missing API key -> 401
    const missingKey = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'GROQ', apiKey: '', model: 'llama-3.3-70b-versatile', baseUrl: '' },
      },
      directFallback: {
        params: { prompt: 'Test' },
        buildResponseData: (t) => ({ reply: t }),
      },
    });
    expect(missingKey.ok).toBe(false);
    expect(missingKey.status).toBe(401);

    // Custom defaults to http://localhost:11434/v1/chat/completions
    const customLocal = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'CUSTOM', apiKey: '', model: 'local-model', baseUrl: '' },
      },
      directFallback: {
        params: { prompt: 'Test' },
        buildResponseData: (t) => ({ reply: t }),
      },
    });
    expect(customLocal.ok).toBe(true);
    expect(customLocal.data?.reply).toBe('Fallback text choice');
    expect(calledUrls).toContain('http://localhost:11434/v1/chat/completions');

    // Unknown provider without baseUrl -> 400 Custom Base URL required
    const missingBaseUrl = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'OTHER_LLM' as any, apiKey: 'k-1', model: 'm-1', baseUrl: '' },
      },
      directFallback: {
        params: { prompt: 'Test' },
        buildResponseData: (t) => ({ reply: t }),
      },
    });
    expect(missingBaseUrl.ok).toBe(false);
    expect(missingBaseUrl.status).toBe(400);
    expect(missingBaseUrl.error).toContain('Custom Base URL');
  });

  it('falls back to direct CORS AI call with primary->backup failover when static host returns 405 HTML', async () => {
    const events: KeyFailoverEvent[] = [];
    const unsubscribe = subscribeKeyFailover((ev) => events.push(ev));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/api/ai/chat')) {
          return new Response('<html>405 Not Allowed</html>', {
            status: 405,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (url === 'https://api.groq.com/openai/v1/chat/completions') {
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth === 'Bearer gsk_primary_1') {
            return new Response(
              JSON.stringify({ error: { message: 'Rate limit reached for RPM', code: 429 } }),
              { status: 429, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (auth === 'Bearer gsk_backup_2') {
            return new Response(
              JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        return new Response('not found', { status: 404 });
      })
    );

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'GROQ',
        apiKey: 'gsk_primary_1',
        backupApiKey: 'gsk_backup_2',
        model: 'llama-3.3-70b-versatile',
        baseUrl: '',
      },
    };

    const res = await postAiEndpointWithFallback<{ reply?: string }>({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'Reply with OK.', testConnection: true },
      settings,
      directFallback: {
        params: { prompt: 'Reply with OK.', temperature: 0, maxTokens: 1024 },
        buildResponseData: (text) => ({ reply: text || 'OK' }),
      },
    });

    expect(res.ok).toBe(true);
    expect(res.source).toBe('direct');
    expect(res.usedBackupKey).toBe(true);
    expect(res.data?.reply).toBe('OK');
    expect(events.some((e) => e.kind === 'AI' && e.provider === 'GROQ')).toBe(true);

    unsubscribe();
  });

  it('explains NVIDIA NIM CORS limitation clearly if run on a static host without Express backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.includes('/api/ai/chat')) {
          return new Response('<html>404 Not Found</html>', {
            status: 404,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        throw new TypeError('Failed to fetch');
      })
    );

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'NVIDIA',
        apiKey: 'nvapi-valid-key-MAA0',
        backupApiKey: 'nvapi-backup-key-4bRi',
        model: 'nvidia/nemotron-3.5-decision-8b',
        baseUrl: '',
      },
    };

    const res = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'Reply with OK.', testConnection: true },
      settings,
      directFallback: {
        params: { prompt: 'Reply with OK.', temperature: 0, maxTokens: 1024 },
        buildResponseData: (text) => ({ reply: text || 'OK' }),
      },
    });

    expect(res.ok).toBe(false);
    expect(res.error).toContain('CORS');
    expect(res.error).toContain('NVIDIA NIM');
  });

  it('discovers Gemini/Groq models via direct fallback on static hosts and retries OpenAI max_completion_tokens', async () => {
    let oaiTries = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/api/ai/')) {
          return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
        }
        if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models')) {
          return new Response(
            JSON.stringify({
              models: [
                { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === 'https://api.groq.com/openai/v1/models') {
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth === 'Bearer gsk_p') {
            return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 });
          }
          return new Response(
            JSON.stringify({ data: [{ id: 'llama-3.3-70b-versatile' }, { id: 'whisper-large-v3' }] }),
            { status: 200 }
          );
        }
        if (url === 'https://api.openai.com/v1/chat/completions') {
          oaiTries += 1;
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          if (oaiTries === 1) {
            return new Response(
              JSON.stringify({
                error: { message: "Use 'max_completion_tokens' instead and default temperature" },
              }),
              { status: 400 }
            );
          }
          expect(body.max_completion_tokens).toBe(512);
          expect(body.temperature).toBeUndefined();
          return new Response(JSON.stringify({ choices: [{ message: { content: 'OAI OK' } }] }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      })
    );

    const gemDisc = await discoverAiModelsWithFallback({
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'GEMINI', apiKey: 'gm-1', model: '', baseUrl: '' },
      },
    });
    expect(gemDisc.ok).toBe(true);
    expect(gemDisc.source).toBe('direct');
    expect(gemDisc.models).toEqual([{ id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' }]);

    const groqDisc = await discoverAiModelsWithFallback({
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'GROQ', apiKey: 'gsk_p', backupApiKey: 'gsk_b', model: '', baseUrl: '' },
      },
    });
    expect(groqDisc.ok).toBe(true);
    expect(groqDisc.usedBackupKey).toBe(true);
    expect(groqDisc.models.map((m) => m.id)).toEqual(['llama-3.3-70b-versatile']);

    const oaiChat = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'OPENAI', apiKey: 'sk-1', model: 'o3-mini', baseUrl: '' },
      },
      directFallback: {
        params: { prompt: 'OK', temperature: 0, maxTokens: 512 },
        buildResponseData: (t) => ({ reply: t }),
      },
    });
    expect(oaiChat.ok).toBe(true);
    expect(oaiChat.data?.reply).toBe('OAI OK');
  });

  it('retries NVIDIA NIM HTTP 400 temperature/system-role rejections via direct OpenAI-compatible router', async () => {
    let nvAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/api/ai/')) {
          return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
        }
        if (url === 'https://proxy.example.com/v1/chat/completions') {
          nvAttempts += 1;
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          if (nvAttempts === 1) {
            return new Response(
              JSON.stringify({
                error: { message: 'Unsupported temperature parameter and system role rejected' },
              }),
              { status: 400 }
            );
          }
          expect(body.temperature).toBeUndefined();
          expect(body.messages.every((m: any) => m.role !== 'system')).toBe(true);
          return new Response(JSON.stringify({ choices: [{ message: { content: 'NV OK' } }] }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      })
    );

    const nvRes = await postAiEndpointWithFallback<{ reply: string }>({
      endpoint: '/api/ai/chat',
      body: {},
      settings: {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: {
          provider: 'NVIDIA',
          apiKey: 'nvapi-test-key',
          model: 'meta/llama-3.3-70b-instruct',
          baseUrl: 'https://proxy.example.com/v1',
        },
      },
      directFallback: {
        params: {
          prompt: 'Verify setup',
          systemInstruction: 'Be concise.',
          temperature: 0.2,
          maxTokens: 512,
        },
        buildResponseData: (t) => ({ reply: t }),
      },
    });
    expect(nvRes.ok).toBe(true);
    expect(nvRes.data?.reply).toBe('NV OK');
    expect(nvAttempts).toBe(2);
  });
});
