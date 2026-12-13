import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  isPrivateIp,
  validateAiBaseUrl,
  getAiConfigFromReq,
} from '../security';

describe('Phase 1 Security: SSRF, Base URL Validation & Key Leak Prevention', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.GEMINI_API_KEY = 'SERVER_SECRET_GEMINI_KEY';
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('detects private and loopback IP addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('localhost')).toBe(true);
    expect(isPrivateIp('10.0.0.5')).toBe(true);
    expect(isPrivateIp('172.16.0.1')).toBe(true);
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
  });

  it('blocks unallowed hosts or insecure protocols for base URLs', () => {
    expect(() => validateAiBaseUrl('http://malicious-site.com/v1', 'OPENAI')).toThrow();
    expect(() => validateAiBaseUrl('https://evil-attacker.com/v1', 'OPENAI')).toThrow();
  });

  it('allows allow-listed provider base URLs', () => {
    expect(validateAiBaseUrl('https://api.openai.com/v1', 'OPENAI')).toBe('https://api.openai.com/v1');
    expect(validateAiBaseUrl('https://openrouter.ai/api/v1', 'OPENROUTER')).toBe('https://openrouter.ai/api/v1');
    expect(validateAiBaseUrl('https://api.deepseek.com/v1', 'DEEPSEEK')).toBe('https://api.deepseek.com/v1');
  });

  it('allows local CUSTOM loopback URL without env flag in local mode, blocks it in cloud mode or for other providers', () => {
    process.env.ALLOW_CUSTOM_AI_BASE_URL = 'true'; // ignored
    expect(() => validateAiBaseUrl('http://localhost:11434/v1', 'OPENAI')).toThrow();
    expect(() => validateAiBaseUrl('http://localhost:11434/v1', 'CUSTOM', { isCloudMode: true })).toThrow();

    delete process.env.ALLOW_CUSTOM_AI_BASE_URL;
    expect(validateAiBaseUrl('http://localhost:11434/v1', 'CUSTOM', { isCloudMode: false })).toBe(
      'http://localhost:11434/v1'
    );
  });

  it('allows user Settings allowedAiHosts over HTTPS and rejects private IPs or bad host entries', () => {
    expect(() => validateAiBaseUrl('https://llm.my-corp.example/v1', 'OPENAI')).toThrow();
    expect(
      validateAiBaseUrl('https://llm.my-corp.example/v1', 'OPENAI', {
        userAllowedHosts: ['llm.my-corp.example'],
      })
    ).toBe('https://llm.my-corp.example/v1');

    // Non-HTTPS or embedded credentials rejected
    expect(() =>
      validateAiBaseUrl('http://llm.my-corp.example/v1', 'OPENAI', {
        userAllowedHosts: ['llm.my-corp.example'],
      })
    ).toThrow();
    expect(() =>
      validateAiBaseUrl('https://user:pass@llm.my-corp.example/v1', 'OPENAI', {
        userAllowedHosts: ['llm.my-corp.example'],
      })
    ).toThrow();
  });

  it('NEVER leaks server GEMINI_API_KEY for a request specifying another provider or custom URL', () => {
    const fakeReq: any = {
      headers: {
        'x-ai-provider': 'OPENAI',
      },
      body: {},
    };

    const config = getAiConfigFromReq(fakeReq);
    expect(config.provider).toBe('OPENAI');
    expect(config.apiKey).toBe(''); // Must NOT fall back to process.env.GEMINI_API_KEY!
  });

  it('NEVER falls back to process.env.GEMINI_API_KEY even when GEMINI is requested without client key', () => {
    const fakeReq: any = {
      headers: {},
      body: {},
    };

    const config = getAiConfigFromReq(fakeReq);
    expect(config.provider).toBe('GEMINI');
    expect(config.apiKey).toBe('');

    const byoReq: any = {
      headers: { 'x-ai-api-key': 'client-byo-key-123' },
      body: {},
    };
    const byoConfig = getAiConfigFromReq(byoReq);
    expect(byoConfig.apiKey).toBe('client-byo-key-123');
  });
});
