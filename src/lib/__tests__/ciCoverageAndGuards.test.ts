// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  SessionPolicyTracker,
  resolveUserRole,
  validateUploadedDocument,
  sanitizeForLog,
  logOperationalWarning,
} from '../server/governance';
import {
  isDynamicImportError,
  clearChunkReloadGuard,
  triggerChunkReloadOnce,
  retryLazyImport,
} from '../chunkRecovery';
import {
  KEY_FAILOVER_HEADER,
  isRateLimitOrQuotaError,
  encodeKeyFailoverHeader,
  parseKeyFailoverHeader,
  subscribeKeyFailover,
  emitKeyFailoverEvent,
  notifyFailoverFromResponse,
  checkJsonFailoverField,
} from '../keyFailover';
import { WidgetRegistry } from '../server/widgetRegistry';

describe('Governance, Chunk Recovery, Key Failover & Widget Registry edge guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('covers governance SessionPolicyTracker pruning, session/user clearing, role env lookup, and log sanitization', () => {
    const tracker = new SessionPolicyTracker({
      maxAgeMs: 1000,
      idleTimeoutMs: 500,
      maxEntries: 100,
    });
    for (let i = 0; i < 95; i += 1) {
      tracker.evaluateAndTouch(`k-${i}`, `u-${i % 3}`, { nowMs: 1000 + i });
    }
    expect(tracker.size()).toBe(95);
    // Trigger automatic prune above 90% capacity after idle expiration
    tracker.evaluateAndTouch('fresh', 'u-fresh', { nowMs: 5000 });
    expect(tracker.size()).toBe(1);

    // Refill active sessions above maxEntries (100) to exercise LRU eviction branch
    for (let i = 0; i < 105; i += 1) {
      tracker.evaluateAndTouch(`a-${i}`, `u-${i % 2}`, { nowMs: 5100 + i });
    }
    expect(tracker.size()).toBeLessThanOrEqual(101);
    expect(tracker.clearSession('a-104')).toBe(true);
    expect(tracker.clearSession('missing')).toBe(false);
    expect(tracker.clearUser('u-1')).toBeGreaterThan(0);
    tracker.clearAll();
    expect(tracker.size()).toBe(0);

    // Role resolution: app_metadata wins, ODIN_OWNER_EMAILS fallback works, null user -> trader
    expect(resolveUserRole(null)).toBe('trader');
    expect(resolveUserRole({ id: 'a1', app_metadata: { role: 'owner_admin' } })).toBe('owner_admin');
    const prevEnv = process.env.ODIN_OWNER_EMAILS;
    process.env.ODIN_OWNER_EMAILS = 'boss@example.com, ops@example.com';
    try {
      expect(resolveUserRole({ id: 'e1', email: 'boss@example.com' })).toBe('owner_admin');
      expect(resolveUserRole({ id: 'e2', email: 'user@example.com' })).toBe('trader');
    } finally {
      process.env.ODIN_OWNER_EMAILS = prevEnv;
    }

    // Document magic bytes for JPEG, GIF, WebP and malformed cases
    expect(
      validateUploadedDocument(
        `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]).toString('base64')}`,
        'image/jpg'
      ).valid
    ).toBe(true);
    expect(
      validateUploadedDocument(
        `data:image/gif;base64,${Buffer.from('GIF89a012345').toString('base64')}`
      ).valid
    ).toBe(true);
    expect(
      validateUploadedDocument(
        `data:image/webp;base64,${Buffer.from('RIFF\x00\x00\x00\x00WEBP').toString('base64')}`
      ).valid
    ).toBe(true);
    expect(validateUploadedDocument('not-a-data-url').valid).toBe(false);
    expect(validateUploadedDocument('data:application/pdf;base64,').valid).toBe(false);
    expect(
      validateUploadedDocument(
        `data:application/pdf;base64,${Buffer.from('ab').toString('base64')}`
      ).valid
    ).toBe(false);

    // Log sanitization redacts tokens and secrets
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cleaned = sanitizeForLog(
      new Error('Failed with Bearer abc.def.ghi and api_key=sk-secret123&token=xyz')
    );
    expect(cleaned).not.toContain('abc.def.ghi');
    expect(cleaned).not.toContain('sk-secret123');
    expect(cleaned).toContain('Bearer [REDACTED]');
    logOperationalWarning('test-scope', 'ok warning');
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('covers chunkRecovery error detection, cooldown guard, forced SW/cache refresh, and retryLazyImport', async () => {
    expect(isDynamicImportError(null)).toBe(false);
    expect(isDynamicImportError(new Error('Failed to fetch dynamically imported module: x.js'))).toBe(true);
    expect(isDynamicImportError('ChunkLoadError: Loading chunk 42 failed')).toBe(true);
    expect(isDynamicImportError(new Error('Unrelated syntax error'))).toBe(false);

    const update = vi.fn().mockResolvedValue(undefined);
    const unregister = vi.fn().mockResolvedValue(true);
    const getRegistrations = vi.fn().mockResolvedValue([{ update, unregister }]);
    const cacheDelete = vi.fn().mockResolvedValue(true);
    const cacheKeys = vi.fn().mockResolvedValue(['workbox-precache-v2', 'other-cache']);
    const origSW = (navigator as any).serviceWorker;
    const origCaches = (globalThis as any).caches;
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistrations },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'caches', {
      value: { keys: cacheKeys, delete: cacheDelete },
      configurable: true,
    });

    try {
      const reloadFn = vi.fn();
      expect(triggerChunkReloadOnce({ reloadFn })).toBe(true);
      // Second call inside cooldown is suppressed
      expect(triggerChunkReloadOnce({ reloadFn })).toBe(false);
      // Forced call bypasses cooldown, clears workbox precache, and unregisters SW
      expect(triggerChunkReloadOnce({ force: true, reloadFn })).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      expect(update).toHaveBeenCalled();
      expect(unregister).toHaveBeenCalled();
      expect(cacheDelete).toHaveBeenCalledWith('workbox-precache-v2');
      expect(cacheDelete).not.toHaveBeenCalledWith('other-cache');
      clearChunkReloadGuard();

      // Blocked sessionStorage returns false safely (prevents infinite reload loops)
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('storage blocked');
      });
      expect(triggerChunkReloadOnce({ reloadFn })).toBe(false);
      getItemSpy.mockRestore();

      const okImport = await retryLazyImport(async () => ({ default: 'ok' }))();
      expect(okImport.default).toBe('ok');

      await expect(
        retryLazyImport(async () => {
          throw new Error('plain runtime error');
        })()
      ).rejects.toThrow('plain runtime error');

      // Dynamic import error triggers guarded reload path before rethrowing
      vi.useFakeTimers();
      const chunkErrPromise = retryLazyImport(async () => {
        throw new Error('Failed to fetch dynamically imported module: lazy.js');
      })().catch((e) => e);
      await vi.advanceTimersByTimeAsync(2600);
      const caught = await chunkErrPromise;
      vi.useRealTimers();
      expect(caught).toBeInstanceOf(Error);
    } finally {
      Object.defineProperty(navigator, 'serviceWorker', { value: origSW, configurable: true });
      Object.defineProperty(globalThis, 'caches', { value: origCaches, configurable: true });
    }
  });

  it('covers keyFailover header encoding/decoding, JSON field checks, and listener isolation', async () => {
    expect(isRateLimitOrQuotaError(429, '')).toBe(true);
    expect(isRateLimitOrQuotaError(400, 'API credits exhausted')).toBe(true);
    expect(isRateLimitOrQuotaError(401, 'Invalid key')).toBe(false);

    const header = encodeKeyFailoverHeader({
      kind: 'AI',
      provider: 'GROQ:PROD',
      reason: 'Rate limit\nhit',
    });
    expect(parseKeyFailoverHeader(header)).toEqual({
      kind: 'AI',
      provider: 'GROQ PROD',
      reason: 'Rate limit hit',
    });
    expect(parseKeyFailoverHeader(null)).toBeNull();
    expect(parseKeyFailoverHeader('%E0%A4%A')).toBeNull();
    expect(parseKeyFailoverHeader(encodeURIComponent(JSON.stringify({ kind: 'AI' })))).toBeNull();

    const received: string[] = [];
    const unsubBad = subscribeKeyFailover(() => {
      throw new Error('listener boom');
    });
    const unsubOk = subscribeKeyFailover((ev) => received.push(`${ev.kind}:${ev.provider}`));

    const res = new Response('{}', {
      headers: { [KEY_FAILOVER_HEADER]: header },
    });
    expect(notifyFailoverFromResponse(res, 'MARKET', 'TWELVEDATA', '/api/ai/chat')).toBe(true);
    expect(notifyFailoverFromResponse(new Response('{}'), 'AI')).toBe(false);
    expect(await checkJsonFailoverField({ keyFailover: { usedBackupKey: false } }, 'AI')).toBe(false);
    expect(
      await checkJsonFailoverField(
        { keyFailover: { usedBackupKey: true, kind: 'MARKET', provider: 'TWELVEDATA' } },
        'AI',
        'GEMINI',
        '/api/market/quotes'
      )
    ).toBe(true);

    emitKeyFailoverEvent({ kind: 'AI', provider: 'nvidia', reason: '429' });
    expect(received).toContain('AI:GROQ PROD');
    expect(received).toContain('MARKET:TWELVEDATA');
    expect(received).toContain('AI:NVIDIA');
    unsubBad();
    unsubOk();
  });

  it('covers WidgetRegistry config lookup, short/invalid token rejection, and clearUser cleanup', () => {
    const reg = new WidgetRegistry();
    expect(reg.getConfig('missing')).toBeNull();
    expect(reg.resolveUserIdByToken('short')).toBeNull();
    const issued = reg.issueToken('u1');
    expect(reg.resolveUserIdByToken(issued.token)).toBe('u1');
    expect(reg.resolveUserIdByToken('0'.repeat(issued.token.length))).toBeNull();
    reg.clearUser('u1');
    expect(reg.resolveUserIdByToken(issued.token)).toBeNull();
  });
});
