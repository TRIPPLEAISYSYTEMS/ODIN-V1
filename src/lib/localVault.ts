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
const PBKDF2_ITERATIONS = 120_000;

export interface LocalSecretsBundle {
  aiApiKey?: string;
  marketApiKey?: string;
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

function normalizeBundle(input: Partial<LocalSecretsBundle>): LocalSecretsBundle {
  const next: LocalSecretsBundle = {};
  if (input.aiApiKey?.trim()) next.aiApiKey = input.aiApiKey.trim();
  if (input.marketApiKey?.trim()) next.marketApiKey = input.marketApiKey.trim();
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
  memorySecrets = normalizeBundle({ ...memorySecrets, ...partial });
  if (rememberEncrypted && cachedCryptoKey && cachedSaltBytes) {
    void persistEncryptedEnvelope(memorySecrets, cachedCryptoKey, cachedSaltBytes).catch(() => {});
  }
  return { ...memorySecrets };
}

export async function saveLocalSecrets(
  partial: Partial<LocalSecretsBundle>,
  options?: { passphrase?: string; rememberEncrypted?: boolean }
): Promise<LocalSecretsBundle> {
  const merged = normalizeBundle({ ...memorySecrets, ...partial });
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
}

export function resetLocalVaultForTests(): void {
  clearLocalVault();
}
