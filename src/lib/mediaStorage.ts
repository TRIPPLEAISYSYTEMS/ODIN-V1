import { getBlobFromIDB, saveBlobToIDB, deleteBlobFromIDB } from './db';
import * as supabaseMod from './supabase';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CustomStrategy, StrategyAttachment, Trade, TradeScreenshot } from '../types/trade';

export const IDB_MEDIA_PREFIX = 'idb://media/';
export const SUPABASE_MEDIA_BUCKET = 'odin-media';
const INLINE_DATA_URL_THRESHOLD = 256;

export function isIdbMediaUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.startsWith(IDB_MEDIA_PREFIX);
}

export function extractIdbMediaId(url: string): string {
  return url.slice(IDB_MEDIA_PREFIX.length);
}

export function isLargeDataUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.startsWith('data:') && url.length > INLINE_DATA_URL_THRESHOLD;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64 = ''] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+)/i.exec(header || '');
  const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const isBase64 = /;base64/i.test(header || '');

  if (typeof atob === 'function' && isBase64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }
  return new Blob([decodeURIComponent(base64)], { type: mimeType });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export interface StoreMediaOptions {
  prefix?: string;
  fileName?: string;
  userId?: string | null;
  storageClient?: SupabaseClient | null;
}

/**
 * Stores a media File/Blob in IndexedDB (offline-first, no localStorage quota risk)
 * and uploads to Supabase Storage when authenticated, returning a durable URL/reference.
 */
export async function storeMediaFile(file: File | Blob, options: StoreMediaOptions = {}): Promise<string> {
  const prefix = options.prefix || 'media';
  const fileName = options.fileName || (file instanceof File ? file.name : `${prefix}-${Date.now()}`);
  const id = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Always cache locally in IndexedDB first so offline preview works without hitting localStorage
  await saveBlobToIDB(id, file, fileName);

  const client =
    options.storageClient !== undefined
      ? options.storageClient
      : supabaseMod.isSupabaseConfigured
        ? supabaseMod.supabase
        : null;
  if (options.userId && client?.storage) {
    try {
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objectPath = `${options.userId}/${id}-${safeName}`;
      const { error } = await client.storage.from(SUPABASE_MEDIA_BUCKET).upload(objectPath, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: true,
      });
      if (!error) {
        const { data } = client.storage.from(SUPABASE_MEDIA_BUCKET).getPublicUrl(objectPath);
        if (data?.publicUrl) {
          return data.publicUrl;
        }
      }
    } catch {
      // Bucket unavailable or offline; IndexedDB reference remains valid
    }
  }

  return `${IDB_MEDIA_PREFIX}${id}`;
}

export async function removeMediaUrl(url: string): Promise<void> {
  if (!isIdbMediaUrl(url)) return;
  await deleteBlobFromIDB(extractIdbMediaId(url));
}

/**
 * Resolves `idb://media/<id>` URLs into an Object URL (or data URL fallback) for UI rendering.
 */
export async function resolveMediaUrl(url: string): Promise<{ resolvedUrl: string; revoke: () => void }> {
  if (!isIdbMediaUrl(url)) {
    return { resolvedUrl: url, revoke: () => {} };
  }
  const id = extractIdbMediaId(url);
  const record = await getBlobFromIDB(id);
  if (!record?.blob) {
    return { resolvedUrl: '', revoke: () => {} };
  }
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(record.blob);
    return {
      resolvedUrl: objectUrl,
      revoke: () => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
      },
    };
  }
  const dataUrl = await blobToDataUrl(record.blob);
  return { resolvedUrl: dataUrl, revoke: () => {} };
}

/**
 * Resolves a stored media reference into a base64 Data URL for document parsing APIs.
 */
export async function resolveMediaDataUrl(url: string): Promise<string> {
  if (!isIdbMediaUrl(url)) return url;
  const record = await getBlobFromIDB(extractIdbMediaId(url));
  if (!record?.blob) {
    throw new Error('Media attachment not found in IndexedDB.');
  }
  return blobToDataUrl(record.blob);
}

/**
 * Strips large inline base64 data URLs before writing JSON indexes to localStorage
 * so screenshots/PDFs can never exhaust the ~5MB localStorage quota and drop trades.
 */
export function sanitizeTradesForLocalStorage(trades: Trade[]): Trade[] {
  return trades.map((trade) => {
    if (!Array.isArray(trade.screenshots) || trade.screenshots.length === 0) return trade;
    const hasInlineData = trade.screenshots.some((sc) => isLargeDataUrl(sc?.url));
    if (!hasInlineData) return trade;
    return {
      ...trade,
      screenshots: trade.screenshots.map((sc: TradeScreenshot) =>
        isLargeDataUrl(sc.url) ? { ...sc, url: `${IDB_MEDIA_PREFIX}${sc.id}` } : sc
      ),
    };
  });
}

export function sanitizeStrategiesForLocalStorage(strategies: CustomStrategy[]): CustomStrategy[] {
  return strategies.map((strategy) => {
    if (!Array.isArray(strategy.attachments) || strategy.attachments.length === 0) return strategy;
    const hasInlineData = strategy.attachments.some((att) => isLargeDataUrl(att?.url));
    if (!hasInlineData) return strategy;
    return {
      ...strategy,
      attachments: strategy.attachments.map((att: StrategyAttachment) =>
        isLargeDataUrl(att.url) ? { ...att, url: `${IDB_MEDIA_PREFIX}${att.id}` } : att
      ),
    };
  });
}

/**
 * Migrates any legacy inline `data:` screenshot/attachment payloads into IndexedDB blobs
 * so IndexedDB holds binary data and references remain compact `idb://media/...` pointers.
 */
export async function offloadLegacyTradeMediaToIDB(trades: Trade[]): Promise<{ updated: Trade[]; migratedCount: number }> {
  let migratedCount = 0;
  const updated: Trade[] = [];

  for (const trade of trades) {
    if (!Array.isArray(trade.screenshots) || trade.screenshots.length === 0) {
      updated.push(trade);
      continue;
    }
    let changed = false;
    const nextScreenshots: TradeScreenshot[] = [];
    for (const sc of trade.screenshots) {
      if (isLargeDataUrl(sc.url)) {
        const blob = dataUrlToBlob(sc.url);
        await saveBlobToIDB(sc.id, blob, sc.fileName || `${sc.id}.png`);
        nextScreenshots.push({ ...sc, url: `${IDB_MEDIA_PREFIX}${sc.id}` });
        changed = true;
        migratedCount++;
      } else {
        nextScreenshots.push(sc);
      }
    }
    updated.push(changed ? { ...trade, screenshots: nextScreenshots } : trade);
  }

  return { updated, migratedCount };
}
