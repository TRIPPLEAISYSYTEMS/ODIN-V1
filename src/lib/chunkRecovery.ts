const CHUNK_RELOAD_GUARD_KEY = 'odin_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /loading chunk [\w-]+ failed/i,
  /chunkloaderror/i,
  /failed to load module script/i,
];

/**
 * Returns true when an error was caused by a stale/missing code-split JS chunk
 * (typically right after a new deploy replaces hashed asset filenames).
 */
export function isDynamicImportError(error: unknown): boolean {
  if (!error) return false;
  const name = typeof (error as any)?.name === 'string' ? (error as any).name : '';
  const message =
    typeof error === 'string'
      ? error
      : typeof (error as any)?.message === 'string'
        ? (error as any).message
        : '';
  const combined = `${name} ${message}`;
  return CHUNK_ERROR_PATTERNS.some((re) => re.test(combined));
}

export function clearChunkReloadGuard(): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(CHUNK_RELOAD_GUARD_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted iframes/private browsing
  }
}

async function refreshServiceWorkers(clearPrecache = false): Promise<void> {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      if (clearPrecache) {
        await Promise.all(regs.map((r) => r.unregister().catch(() => undefined)));
      }
    } catch {
      // Non-fatal
    }
  }
  if (clearPrecache && typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('workbox-precache') || k.startsWith('workbox-runtime'))
          .map((k) => caches.delete(k).catch(() => false))
      );
    } catch {
      // Non-fatal
    }
  }
}

/**
 * Performs a single guarded reload to fetch the latest app bundle when a stale
 * lazy chunk fails to load. Returns true if a reload was initiated.
 */
export function triggerChunkReloadOnce(options?: {
  force?: boolean;
  reloadFn?: () => void;
}): boolean {
  if (typeof window === 'undefined') return false;

  const force = Boolean(options?.force);
  const doReload = options?.reloadFn ?? (() => window.location.reload());

  if (!force) {
    try {
      const lastRaw = window.sessionStorage?.getItem(CHUNK_RELOAD_GUARD_KEY);
      const lastMs = lastRaw ? Number(lastRaw) : 0;
      if (Number.isFinite(lastMs) && lastMs > 0 && Date.now() - lastMs < CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
      window.sessionStorage?.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
    } catch {
      // If sessionStorage is blocked, avoid automatic infinite reload loops
      return false;
    }
  } else {
    clearChunkReloadGuard();
  }

  void refreshServiceWorkers(force).finally(() => {
    doReload();
  });
  return true;
}

/**
 * Wraps a dynamic import factory so stale-chunk errors trigger a clean one-shot
 * refresh into the latest deployed bundle before surfacing to the ErrorBoundary.
 */
export function retryLazyImport<T>(factory: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      return await factory();
    } catch (err) {
      if (isDynamicImportError(err)) {
        const reloaded = triggerChunkReloadOnce();
        if (reloaded) {
          // Wait briefly while the browser navigates to the fresh bundle
          await new Promise<void>((resolve) => setTimeout(resolve, 2500));
        }
      }
      throw err;
    }
  };
}
