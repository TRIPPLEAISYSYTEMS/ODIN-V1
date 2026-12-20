/**
 * Client-side Local Vault for ODIN credentials when operating without Supabase Cloud Vault.
 *
 * Security model:
 * - Default: volatile JS memory only (cleared on tab close/refresh). Plaintext secrets are NEVER
 *   written to localStorage.
 * - Opt-in encrypted persistence ("Remember credentials encrypted on this device"): derives a
 *   256-bit AES-GCM key from the user's passphrase via PBKDF2-SHA256 (120,000 iterations, random
 *   16-byte salt) and writes ONLY ciphertext + salt + IV under `odin_local_vault_v1`.
 */

export const LOCAL_VAULT_STORAGE_KEY = 'odin_local_vault_v1';
const DEVICE_VAULT_DB_NAME = 'odin_device_secrets_v1';
const DEVICE_VAULT_STORE_NAME = 'vault';
const DEVICE_KEY_RECORD = 'aes_key';
const DEVICE_PAYLOAD_RECORD = 'payload';
const PBKDF2_ITERATIONS = 120_000;

export interface LocalSecretsBundle {
  aiApiKey?: string;
  aiApiKeysByProvider?: Record<string, string>;
  aiBackupApiKey?: string;
  aiBackupApiKeysByProvider?: Record<string, string>;
  marketApiKey?: string;
  marketApiKeysByProvider?: Record<string, string>;
  marketBackupApiKey?: string;
  marketBackupApiKeysByProvider?: Record<string, string>;
  calendarApiKey?: string;
  webhookSecretToken?: string;
  supabaseAnonKey?: string;
  updatedAt?: number;
}

interface EncryptedVaultEnvelope {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

interface DeviceEncryptedEnvelope {
  v: 1;
  iv: string;
  ciphertext: string;
}

let memorySecrets: LocalSecretsBundle = {};
let cachedCryptoKey: CryptoKey | null = null;
let cachedSaltBytes: Uint8Array | null = null;
let rememberEncrypted = false;

function getWebCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this browser environment.');
  }
  return subtle;
}

function getRandomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('WebCrypto getRandomValues is unavailable in this browser environment.');
  }
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeProviderKeyMap(raw?: Record<string, string>): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = typeof v === 'string' ? v.trim() : '';
    const cleanProv = String(k || '').trim().toUpperCase();
    if (cleanProv && cleanKey) {
      out[cleanProv] = cleanKey;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeBundle(input: Partial<LocalSecretsBundle>): LocalSecretsBundle {
  const next: LocalSecretsBundle = {};
  if (input.aiApiKey?.trim()) next.aiApiKey = input.aiApiKey.trim();
  const normAiMap = normalizeProviderKeyMap(input.aiApiKeysByProvider);
  if (normAiMap) next.aiApiKeysByProvider = normAiMap;
  if (input.aiBackupApiKey?.trim()) next.aiBackupApiKey = input.aiBackupApiKey.trim();
  const normAiBackupMap = normalizeProviderKeyMap(input.aiBackupApiKeysByProvider);
  if (normAiBackupMap) next.aiBackupApiKeysByProvider = normAiBackupMap;
  if (input.marketApiKey?.trim()) next.marketApiKey = input.marketApiKey.trim();
  const normMarketMap = normalizeProviderKeyMap(input.marketApiKeysByProvider);
  if (normMarketMap) next.marketApiKeysByProvider = normMarketMap;
  if (input.marketBackupApiKey?.trim()) next.marketBackupApiKey = input.marketBackupApiKey.trim();
  const normMarketBackupMap = normalizeProviderKeyMap(input.marketBackupApiKeysByProvider);
  if (normMarketBackupMap) next.marketBackupApiKeysByProvider = normMarketBackupMap;
  if (input.calendarApiKey?.trim()) next.calendarApiKey = input.calendarApiKey.trim();
  if (input.webhookSecretToken?.trim()) next.webhookSecretToken = input.webhookSecretToken.trim();
  if (input.supabaseAnonKey?.trim()) next.supabaseAnonKey = input.supabaseAnonKey.trim();
  if (Object.keys(next).length > 0) {
    next.updatedAt = Date.now();
  }
  return next;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const subtle = getWebCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function persistEncryptedEnvelope(bundle: LocalSecretsBundle, key: CryptoKey, salt: Uint8Array): Promise<void> {
  const subtle = getWebCrypto();
  const iv = getRandomBytes(12);
  const encoded = new TextEncoder().encode(JSON.stringify(bundle));
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, encoded);

  const envelope: EncryptedVaultEnvelope = {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(LOCAL_VAULT_STORAGE_KEY, JSON.stringify(envelope));
  }
}

function isIndexedDbSupported(): boolean {
  return typeof globalThis.indexedDB !== 'undefined' && typeof globalThis.indexedDB.open === 'function';
}

function openDeviceVaultDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };
    const timer = setTimeout(() => finish(null), 1500);
    try {
      const req = globalThis.indexedDB.open(DEVICE_VAULT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(DEVICE_VAULT_STORE_NAME)) {
            db.createObjectStore(DEVICE_VAULT_STORE_NAME);
          }
        } catch {}
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        const db = req.result;
        if (!db || !db.objectStoreNames?.contains?.(DEVICE_VAULT_STORE_NAME)) {
          try { db?.close?.(); } catch {}
          finish(null);
          return;
        }
        finish(db);
      };
      req.onerror = () => {
        clearTimeout(timer);
        finish(null);
      };
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: T | undefined) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(undefined), 1000);
    try {
      const tx = db.transaction(DEVICE_VAULT_STORE_NAME, 'readonly');
      const store = tx.objectStore(DEVICE_VAULT_STORE_NAME);
      if (typeof store.get !== 'function') {
        clearTimeout(timer);
        finish(undefined);
        return;
      }
      const req = store.get(key);
      req.onsuccess = () => {
        clearTimeout(timer);
        finish(req.result as T | undefined);
      };
      req.onerror = () => {
        clearTimeout(timer);
        finish(undefined);
      };
    } catch {
      clearTimeout(timer);
      finish(undefined);
    }
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(finish, 1000);
    try {
      const tx = db.transaction(DEVICE_VAULT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DEVICE_VAULT_STORE_NAME);
      if (typeof store.put !== 'function') {
        clearTimeout(timer);
        finish();
        return;
      }
      const req = store.put(value, key);
      if (req && typeof req === 'object') {
        req.onsuccess = () => {
          clearTimeout(timer);
          finish();
        };
        req.onerror = () => {
          clearTimeout(timer);
          finish();
        };
      } else {
        clearTimeout(timer);
        finish();
      }
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

function idbDelete(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(finish, 1000);
    try {
      const tx = db.transaction(DEVICE_VAULT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DEVICE_VAULT_STORE_NAME);
      if (typeof store.delete !== 'function') {
        clearTimeout(timer);
        finish();
        return;
      }
      const req = store.delete(key);
      if (req && typeof req === 'object') {
        req.onsuccess = () => {
          clearTimeout(timer);
          finish();
        };
        req.onerror = () => {
          clearTimeout(timer);
          finish();
        };
      } else {
        clearTimeout(timer);
        finish();
      }
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

async function getOrCreateDeviceKey(db: IDBDatabase): Promise<CryptoKey | null> {
  try {
    const existing = await idbGet<CryptoKey>(db, DEVICE_KEY_RECORD);
    if (existing && typeof existing === 'object' && 'type' in existing) {
      return existing;
    }
    const subtle = getWebCrypto();
    const generated = await subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    await idbPut(db, DEVICE_KEY_RECORD, generated);
    return generated;
  } catch {
    return null;
  }
}

export async function clearDeviceSecretsStore(): Promise<void> {
  const db = await openDeviceVaultDb();
  if (!db) return;
  try {
    await idbDelete(db, DEVICE_PAYLOAD_RECORD);
  } finally {
    try { db.close(); } catch {}
  }
}

function mergeBundle(base: Partial<LocalSecretsBundle>, patch: Partial<LocalSecretsBundle>): LocalSecretsBundle {
  const mergedAiMap =
    patch.aiApiKeysByProvider !== undefined
      ? patch.aiApiKeysByProvider
      : base.aiApiKeysByProvider;
  const mergedAiBackupMap =
    patch.aiBackupApiKeysByProvider !== undefined
      ? patch.aiBackupApiKeysByProvider
      : base.aiBackupApiKeysByProvider;
  const mergedMarketMap =
    patch.marketApiKeysByProvider !== undefined
      ? patch.marketApiKeysByProvider
      : base.marketApiKeysByProvider;
  const mergedMarketBackupMap =
    patch.marketBackupApiKeysByProvider !== undefined
      ? patch.marketBackupApiKeysByProvider
      : base.marketBackupApiKeysByProvider;
  return normalizeBundle({
    ...base,
    ...patch,
    ...(mergedAiMap ? { aiApiKeysByProvider: mergedAiMap } : {}),
    ...(mergedAiBackupMap ? { aiBackupApiKeysByProvider: mergedAiBackupMap } : {}),
    ...(mergedMarketMap ? { marketApiKeysByProvider: mergedMarketMap } : {}),
    ...(mergedMarketBackupMap ? { marketBackupApiKeysByProvider: mergedMarketBackupMap } : {}),
  });
}

export function hasAnySecretInBundle(bundle: LocalSecretsBundle): boolean {
  return Boolean(
    bundle.aiApiKey ||
      (bundle.aiApiKeysByProvider && Object.keys(bundle.aiApiKeysByProvider).length > 0) ||
      bundle.aiBackupApiKey ||
      (bundle.aiBackupApiKeysByProvider && Object.keys(bundle.aiBackupApiKeysByProvider).length > 0) ||
      bundle.marketApiKey ||
      (bundle.marketApiKeysByProvider && Object.keys(bundle.marketApiKeysByProvider).length > 0) ||
      bundle.marketBackupApiKey ||
      (bundle.marketBackupApiKeysByProvider && Object.keys(bundle.marketBackupApiKeysByProvider).length > 0) ||
      bundle.calendarApiKey ||
      bundle.webhookSecretToken ||
      bundle.supabaseAnonKey
  );
}

/**
 * Encrypts and persists saved credentials in IndexedDB using a non-extractable
 * device-bound AES-GCM CryptoKey so keys survive reloads, app updates, and logouts.
 * Skips silently when the user has opted into passphrase-locked storage.
 */
export async function persistDeviceSecrets(bundle: LocalSecretsBundle): Promise<void> {
  if (hasEncryptedLocalVault()) return;
  const normalized = normalizeBundle(bundle);
  if (!hasAnySecretInBundle(normalized)) {
    await clearDeviceSecretsStore();
    return;
  }
  const db = await openDeviceVaultDb();
  if (!db) return;
  try {
    const key = await getOrCreateDeviceKey(db);
    if (!key) return;
    const iv = getRandomBytes(12);
    const encoded = new TextEncoder().encode(JSON.stringify(normalized));
    const encrypted = await getWebCrypto().encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      encoded
    );
    const envelope: DeviceEncryptedEnvelope = {
      v: 1,
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(encrypted)),
    };
    await idbPut(db, DEVICE_PAYLOAD_RECORD, envelope);
  } catch {
    // Graceful no-op when WebCrypto or IndexedDB is restricted
  } finally {
    try { db.close(); } catch {}
  }
}

/**
 * Restores device-persisted credentials into memory on startup when the vault is
 * not locked by a user passphrase. Never overwrites keys already typed into memory.
 */
export async function hydrateDeviceSecrets(): Promise<LocalSecretsBundle | null> {
  if (hasEncryptedLocalVault()) return null;
  const db = await openDeviceVaultDb();
  if (!db) return null;
  try {
    const [key, envelope] = await Promise.all([
      idbGet<CryptoKey>(db, DEVICE_KEY_RECORD),
      idbGet<DeviceEncryptedEnvelope>(db, DEVICE_PAYLOAD_RECORD),
    ]);
    if (!key || !envelope || envelope.v !== 1 || !envelope.iv || !envelope.ciphertext) {
      return null;
    }
    const iv = fromBase64(envelope.iv);
    const ciphertext = fromBase64(envelope.ciphertext);
    const decrypted = await getWebCrypto().decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as LocalSecretsBundle;
    const normalized = normalizeBundle(parsed);
    memorySecrets = mergeBundle(normalized, {
      ...memorySecrets,
      aiApiKeysByProvider: {
        ...(normalized.aiApiKeysByProvider || {}),
        ...(memorySecrets.aiApiKeysByProvider || {}),
      },
      aiBackupApiKeysByProvider: {
        ...(normalized.aiBackupApiKeysByProvider || {}),
        ...(memorySecrets.aiBackupApiKeysByProvider || {}),
      },
      marketApiKeysByProvider: {
        ...(normalized.marketApiKeysByProvider || {}),
        ...(memorySecrets.marketApiKeysByProvider || {}),
      },
      marketBackupApiKeysByProvider: {
        ...(normalized.marketBackupApiKeysByProvider || {}),
        ...(memorySecrets.marketBackupApiKeysByProvider || {}),
      },
    });
    return { ...memorySecrets };
  } catch {
    return null;
  } finally {
    try { db.close(); } catch {}
  }
}

export function maskSecretValue(secret?: string | null): {
  configured: boolean;
  last4: string | null;
  label: string;
} {
  const trimmed = typeof secret === 'string' ? secret.trim() : '';
  if (!trimmed) {
    return { configured: false, last4: null, label: 'Not set' };
  }
  if (trimmed.length > 4) {
    const last4 = trimmed.slice(-4);
    return { configured: true, last4, label: `Configured ••••${last4}` };
  }
  return { configured: true, last4: null, label: 'Configured ••••' };
}

export function generateClientWebhookSecret(): string {
  const bytes = getRandomBytes(32);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hasEncryptedLocalVault(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return Boolean(localStorage.getItem(LOCAL_VAULT_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function isLocalVaultUnlocked(): boolean {
  return Boolean(cachedCryptoKey);
}

export function isLocalVaultRememberEnabled(): boolean {
  return rememberEncrypted || hasEncryptedLocalVault();
}

export function getLocalSecrets(): LocalSecretsBundle {
  return { ...memorySecrets };
}

export function setLocalSecretsInMemory(partial: Partial<LocalSecretsBundle>): LocalSecretsBundle {
  memorySecrets = mergeBundle(memorySecrets, partial);
  if (rememberEncrypted && cachedCryptoKey && cachedSaltBytes) {
    void persistEncryptedEnvelope(memorySecrets, cachedCryptoKey, cachedSaltBytes).catch(() => {});
  }
  return { ...memorySecrets };
}

export async function saveLocalSecrets(
  partial: Partial<LocalSecretsBundle>,
  options?: { passphrase?: string; rememberEncrypted?: boolean }
): Promise<LocalSecretsBundle> {
  const merged = mergeBundle(memorySecrets, partial);
  memorySecrets = merged;

  if (options?.rememberEncrypted === false) {
    rememberEncrypted = false;
    cachedCryptoKey = null;
    cachedSaltBytes = null;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LOCAL_VAULT_STORAGE_KEY);
      }
    } catch {}
    return { ...memorySecrets };
  }

  if (options?.passphrase) {
    if (options.passphrase.length < 6) {
      throw new Error('Passphrase must be at least 6 characters.');
    }
    const salt = getRandomBytes(16);
    const key = await deriveAesKey(options.passphrase, salt, PBKDF2_ITERATIONS);
    await persistEncryptedEnvelope(merged, key, salt);
    cachedCryptoKey = key;
    cachedSaltBytes = salt;
    rememberEncrypted = true;
    return { ...memorySecrets };
  }

  if (rememberEncrypted && cachedCryptoKey && cachedSaltBytes) {
    await persistEncryptedEnvelope(merged, cachedCryptoKey, cachedSaltBytes);
  }

  return { ...memorySecrets };
}

export async function enableEncryptedLocalVault(
  passphrase: string,
  overrideBundle?: LocalSecretsBundle
): Promise<LocalSecretsBundle> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  const bundle = normalizeBundle(overrideBundle ?? memorySecrets);
  const salt = getRandomBytes(16);
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  await persistEncryptedEnvelope(bundle, key, salt);
  await clearDeviceSecretsStore();
  memorySecrets = bundle;
  cachedCryptoKey = key;
  cachedSaltBytes = salt;
  rememberEncrypted = true;
  return { ...memorySecrets };
}

export async function unlockLocalVault(passphrase: string): Promise<LocalSecretsBundle> {
  if (!passphrase) {
    throw new Error('Passphrase is required to unlock local vault.');
  }
  if (typeof localStorage === 'undefined') {
    throw new Error('Local storage is unavailable.');
  }
  const raw = localStorage.getItem(LOCAL_VAULT_STORAGE_KEY);
  if (!raw) {
    throw new Error('No encrypted local vault found.');
  }

  let envelope: EncryptedVaultEnvelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    throw new Error('Corrupted encrypted local vault.');
  }

  if (!envelope || envelope.v !== 1 || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new Error('Unsupported encrypted local vault format.');
  }

  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const iterations = typeof envelope.iterations === 'number' && envelope.iterations >= 10_000
    ? envelope.iterations
    : PBKDF2_ITERATIONS;

  const key = await deriveAesKey(passphrase, salt, iterations);
  try {
    const decrypted = await getWebCrypto().decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const jsonText = new TextDecoder().decode(decrypted);
    const parsed = JSON.parse(jsonText) as LocalSecretsBundle;
    memorySecrets = normalizeBundle(parsed);
    cachedCryptoKey = key;
    cachedSaltBytes = salt;
    rememberEncrypted = true;
    return { ...memorySecrets };
  } catch {
    throw new Error('Incorrect passphrase or corrupted local vault.');
  }
}

export function lockLocalVault(): void {
  memorySecrets = {};
  cachedCryptoKey = null;
  cachedSaltBytes = null;
}

export function clearLocalVault(): void {
  memorySecrets = {};
  cachedCryptoKey = null;
  cachedSaltBytes = null;
  rememberEncrypted = false;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LOCAL_VAULT_STORAGE_KEY);
    }
  } catch {}
  void clearDeviceSecretsStore();
}

export function resetLocalVaultForTests(): void {
  clearLocalVault();
}
