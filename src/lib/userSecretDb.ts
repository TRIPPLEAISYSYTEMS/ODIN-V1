import { LocalSecretsBundle, maskSecretValue } from './localVault';
import { UserSettings } from '../types/trade';

export interface EncryptedUserVaultEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  kdf: 'HKDF-SHA256';
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface UserVaultNonSecretMetadata {
  aiProvider?: string;
  aiModel?: string;
  aiBaseUrl?: string;
  aiKeysLast4ByProvider?: Record<string, string>;
  aiBackupKeysLast4ByProvider?: Record<string, string>;
  marketProvider?: string;
  oandaAccountId?: string;
  oandaEnv?: 'practice' | 'live';
  marketKeysLast4ByProvider?: Record<string, string>;
  marketBackupKeysLast4ByProvider?: Record<string, string>;
  calendarProvider?: string;
  calendarUrl?: string;
  webhookUrl?: string;
  webhookRetryCount?: number;
  webhookEnabled?: boolean;
  supabaseUrl?: string;
  updatedAt?: number;
}

export interface LoadedUserVaultRecord {
  secrets: LocalSecretsBundle;
  metadata: UserVaultNonSecretMetadata;
  fallbackEnvelope?: EncryptedUserVaultEnvelope;
  updatedAt: number;
}

const VAULT_DOMAIN_CONTEXT = 'odin-trading-user-vault-v1';

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API is unavailable.');
  }
  return subtle;
}

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('WebCrypto getRandomValues is unavailable.');
  }
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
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
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveUserVaultAesKey(userId: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getSubtle();
  const encoder = new TextEncoder();
  const ikmDigest = await subtle.digest(
    'SHA-256',
    encoder.encode(`${VAULT_DOMAIN_CONTEXT}:${userId}`)
  );
  const baseKey = await subtle.importKey('raw', ikmDigest, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      info: encoder.encode(`user:${userId}`) as BufferSource,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptUserSecretBundleForDb(
  userId: string,
  secrets: LocalSecretsBundle
): Promise<EncryptedUserVaultEnvelope> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) {
    throw new Error('Authenticated userId is required to encrypt database secrets.');
  }
  const subtle = getSubtle();
  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const key = await deriveUserVaultAesKey(cleanUserId, salt);
  const encoder = new TextEncoder();
  const plaintextBytes = encoder.encode(JSON.stringify(secrets));
  const aad = encoder.encode(cleanUserId);

  const encrypted = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: aad as BufferSource,
    },
    key,
    plaintextBytes as BufferSource
  );

  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'HKDF-SHA256',
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptUserSecretBundleFromDb(
  userId: string,
  rawEnvelope: unknown
): Promise<LocalSecretsBundle | null> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId || !rawEnvelope || typeof rawEnvelope !== 'object') {
    return null;
  }
  const env = rawEnvelope as Partial<EncryptedUserVaultEnvelope>;
  if (env.v !== 1 || !env.salt || !env.iv || !env.ciphertext) {
    return null;
  }
  try {
    const subtle = getSubtle();
    const salt = fromBase64(env.salt);
    const iv = fromBase64(env.iv);
    const ciphertext = fromBase64(env.ciphertext);
    const key = await deriveUserVaultAesKey(cleanUserId, salt);
    const aad = new TextEncoder().encode(cleanUserId);
    const decrypted = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: aad as BufferSource,
      },
      key,
      ciphertext as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as LocalSecretsBundle;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildUserVaultKeyMetadata(
  secrets: LocalSecretsBundle,
  settings?: UserSettings
): UserVaultNonSecretMetadata {
  const aiLast4Map: Record<string, string> = {};
  if (secrets.aiApiKeysByProvider) {
    for (const [provider, val] of Object.entries(secrets.aiApiKeysByProvider)) {
      const m = maskSecretValue(val);
      if (m.configured) {
        aiLast4Map[provider.toUpperCase()] = m.last4 || '••••';
      }
    }
  }
  if (secrets.aiApiKey && settings?.aiConfig?.provider) {
    const p = settings.aiConfig.provider.toUpperCase();
    const m = maskSecretValue(secrets.aiApiKey);
    if (m.configured && !aiLast4Map[p]) {
      aiLast4Map[p] = m.last4 || '••••';
    }
  }

  const aiBackupLast4Map: Record<string, string> = {};
  if (secrets.aiBackupApiKeysByProvider) {
    for (const [provider, val] of Object.entries(secrets.aiBackupApiKeysByProvider)) {
      const m = maskSecretValue(val);
      if (m.configured) {
        aiBackupLast4Map[provider.toUpperCase()] = m.last4 || '••••';
      }
    }
  }
  if (secrets.aiBackupApiKey && settings?.aiConfig?.provider) {
    const p = settings.aiConfig.provider.toUpperCase();
    const m = maskSecretValue(secrets.aiBackupApiKey);
    if (m.configured && !aiBackupLast4Map[p]) {
      aiBackupLast4Map[p] = m.last4 || '••••';
    }
  }

  const marketLast4Map: Record<string, string> = {};
  if (secrets.marketApiKeysByProvider) {
    for (const [provider, val] of Object.entries(secrets.marketApiKeysByProvider)) {
      const m = maskSecretValue(val);
      if (m.configured) {
        marketLast4Map[provider.toUpperCase()] = m.last4 || '••••';
      }
    }
  }
  if (secrets.marketApiKey && settings?.marketDataConfig?.provider && settings.marketDataConfig.provider !== 'NONE') {
    const p = settings.marketDataConfig.provider.toUpperCase();
    const m = maskSecretValue(secrets.marketApiKey);
    if (m.configured && !marketLast4Map[p]) {
      marketLast4Map[p] = m.last4 || '••••';
    }
  }

  const marketBackupLast4Map: Record<string, string> = {};
  if (secrets.marketBackupApiKeysByProvider) {
    for (const [provider, val] of Object.entries(secrets.marketBackupApiKeysByProvider)) {
      const m = maskSecretValue(val);
      if (m.configured) {
        marketBackupLast4Map[provider.toUpperCase()] = m.last4 || '••••';
      }
    }
  }
  if (secrets.marketBackupApiKey && settings?.marketDataConfig?.provider && settings.marketDataConfig.provider !== 'NONE') {
    const p = settings.marketDataConfig.provider.toUpperCase();
    const m = maskSecretValue(secrets.marketBackupApiKey);
    if (m.configured && !marketBackupLast4Map[p]) {
      marketBackupLast4Map[p] = m.last4 || '••••';
    }
  }

  return {
    ...(settings?.aiConfig
      ? {
          aiProvider: settings.aiConfig.provider,
          aiModel: settings.aiConfig.model,
          aiBaseUrl: settings.aiConfig.baseUrl || '',
        }
      : {}),
    ...(Object.keys(aiLast4Map).length > 0 ? { aiKeysLast4ByProvider: aiLast4Map } : {}),
    ...(Object.keys(aiBackupLast4Map).length > 0 ? { aiBackupKeysLast4ByProvider: aiBackupLast4Map } : {}),
    ...(settings?.marketDataConfig
      ? {
          marketProvider: settings.marketDataConfig.provider,
          oandaAccountId: settings.marketDataConfig.oandaAccountId || '',
          oandaEnv: settings.marketDataConfig.oandaEnv || 'practice',
        }
      : {}),
    ...(Object.keys(marketLast4Map).length > 0 ? { marketKeysLast4ByProvider: marketLast4Map } : {}),
    ...(Object.keys(marketBackupLast4Map).length > 0 ? { marketBackupKeysLast4ByProvider: marketBackupLast4Map } : {}),
    ...(settings?.calendarConfig
      ? {
          calendarProvider: settings.calendarConfig.providerName || '',
          calendarUrl: settings.calendarConfig.feedUrl || '',
        }
      : {}),
    ...(settings?.webhookConfig
      ? {
          webhookUrl: settings.webhookConfig.defaultWebhookUrl || '',
          webhookRetryCount: settings.webhookConfig.retryCount ?? 3,
          webhookEnabled: Boolean(settings.webhookConfig.isEnabled ?? true),
        }
      : {}),
    ...(settings?.supabaseOverride?.url ? { supabaseUrl: settings.supabaseOverride.url } : {}),
    updatedAt: Date.now(),
  };
}

function isMissingTableOrSchemaError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('user_client_vault') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export async function syncUserSecretsToCloudDb(
  client: any,
  userId: string,
  secrets: LocalSecretsBundle,
  settings?: UserSettings
): Promise<{ ok: boolean; error?: string; fallbackEnvelope?: EncryptedUserVaultEnvelope }> {
  if (!client || typeof client.from !== 'function' || !userId) {
    return { ok: false, error: 'Database client unavailable.' };
  }

  try {
    const envelope = await encryptUserSecretBundleForDb(userId, secrets);
    const metadata = buildUserVaultKeyMetadata(secrets, settings);
    const updatedIso = new Date(metadata.updatedAt || Date.now()).toISOString();

    const primaryRes = await client.from('user_client_vault').upsert(
      {
        user_id: userId,
        version: 1,
        encrypted_payload: envelope,
        key_metadata: metadata,
        updated_at: updatedIso,
      },
      { onConflict: 'user_id' }
    );

    if (!primaryRes?.error) {
      return { ok: true };
    }

    if (!isMissingTableOrSchemaError(primaryRes.error)) {
      return { ok: false, error: primaryRes.error.message || 'Failed to save encrypted vault row.' };
    }

    // Fallback when user_client_vault migration has not yet been executed on remote DB:
    // store the encrypted AES-256-GCM envelope (zero plaintext) in user_settings.preferences_meta
    let existingMeta: Record<string, any> = {};
    try {
      const existingRowRes = await client
        .from('user_settings')
        .select('preferences_meta')
        .eq('user_id', userId)
        .single();
      if (existingRowRes?.data?.preferences_meta && typeof existingRowRes.data.preferences_meta === 'object') {
        existingMeta = existingRowRes.data.preferences_meta;
      }
    } catch {}

    const nextMeta = {
      ...existingMeta,
      encryptedVault: envelope,
      encryptedVaultMeta: metadata,
    };

    const fallbackRes = await client.from('user_settings').upsert(
      {
        user_id: userId,
        preferences_meta: nextMeta,
        updated_at: updatedIso,
      },
      { onConflict: 'user_id' }
    );

    if (fallbackRes?.error) {
      return {
        ok: false,
        error: fallbackRes.error.message || 'Failed to store encrypted credentials in database.',
      };
    }

    return { ok: true, fallbackEnvelope: envelope };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to encrypt/store user API keys.' };
  }
}

export async function loadUserSecretsFromCloudDb(
  client: any,
  userId: string
): Promise<LoadedUserVaultRecord | null> {
  if (!client || typeof client.from !== 'function' || !userId) {
    return null;
  }

  try {
    const primaryRes = await client
      .from('user_client_vault')
      .select('encrypted_payload, key_metadata, updated_at')
      .eq('user_id', userId)
      .single();

    if (!primaryRes?.error && primaryRes?.data?.encrypted_payload) {
      const secrets = await decryptUserSecretBundleFromDb(userId, primaryRes.data.encrypted_payload);
      if (secrets) {
        const ts = primaryRes.data.updated_at ? Date.parse(primaryRes.data.updated_at) : 0;
        const meta =
          primaryRes.data.key_metadata && typeof primaryRes.data.key_metadata === 'object'
            ? (primaryRes.data.key_metadata as UserVaultNonSecretMetadata)
            : {};
        return {
          secrets,
          metadata: meta,
          updatedAt: Number.isFinite(ts) ? ts : 0,
        };
      }
    }

    if (primaryRes?.error && primaryRes.error.code !== 'PGRST116' && !isMissingTableOrSchemaError(primaryRes.error)) {
      return null;
    }

    // Check fallback storage in user_settings.preferences_meta
    const settingsRes = await client
      .from('user_settings')
      .select('preferences_meta, updated_at')
      .eq('user_id', userId)
      .single();

    if (settingsRes?.error || !settingsRes?.data?.preferences_meta) {
      return null;
    }

    const prefsMeta = settingsRes.data.preferences_meta;
    if (prefsMeta && typeof prefsMeta === 'object' && prefsMeta.encryptedVault) {
      const secrets = await decryptUserSecretBundleFromDb(userId, prefsMeta.encryptedVault);
      if (secrets) {
        const ts = settingsRes.data.updated_at ? Date.parse(settingsRes.data.updated_at) : 0;
        const meta =
          prefsMeta.encryptedVaultMeta && typeof prefsMeta.encryptedVaultMeta === 'object'
            ? (prefsMeta.encryptedVaultMeta as UserVaultNonSecretMetadata)
            : {};
        return {
          secrets,
          metadata: meta,
          fallbackEnvelope: prefsMeta.encryptedVault as EncryptedUserVaultEnvelope,
          updatedAt: Number.isFinite(ts) ? ts : 0,
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}

export async function deleteUserSecretsFromCloudDb(client: any, userId: string): Promise<void> {
  if (!client || typeof client.from !== 'function' || !userId) return;
  try {
    await client.from('user_client_vault').delete().eq('user_id', userId);
  } catch {}
  try {
    const existingRowRes = await client
      .from('user_settings')
      .select('preferences_meta')
      .eq('user_id', userId)
      .single();
    const meta = existingRowRes?.data?.preferences_meta;
    if (meta && typeof meta === 'object' && ('encryptedVault' in meta || 'encryptedVaultMeta' in meta)) {
      const { encryptedVault: _v, encryptedVaultMeta: _m, ...restMeta } = meta;
      await client.from('user_settings').upsert(
        {
          user_id: userId,
          preferences_meta: restMeta,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    }
  } catch {}
}
