import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export const SECRET_KINDS = [
  'ai',
  'marketdata',
  'calendar',
  'webhook',
  'supabase_override',
] as const;

export type SecretKind = (typeof SECRET_KINDS)[number];

export interface SecretRow {
  user_id: string;
  kind: SecretKind;
  ciphertext: Buffer | string;
  iv: Buffer | string;
  auth_tag: Buffer | string;
  last4: string;
  meta: Record<string, any>;
  updated_at: string;
}

export interface SecretMetadata {
  kind: SecretKind;
  configured: boolean;
  last4: string;
  meta: Record<string, any>;
  updatedAt: string;
}

export interface MasterKeyring {
  primaryKid: string;
  primaryKey: Buffer;
  keysById: Map<string, Buffer>;
  fallbackKeys: Buffer[];
}

export interface SecretStore {
  getRow(userId: string, kind: SecretKind): Promise<SecretRow | null>;
  listRows(userId: string): Promise<SecretRow[]>;
  upsertRow(row: SecretRow): Promise<void>;
  deleteRow(userId: string, kind: SecretKind): Promise<void>;
}

export class VaultConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultConfigError';
  }
}

export function computeKeyId(key: Buffer): string {
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  return `k-${hash.slice(0, 8)}`;
}

export function parseBase64Key32(raw: string, label: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new VaultConfigError(`${label} must not be empty.`);
  }
  const buf = Buffer.from(trimmed, 'base64');
  if (buf.length !== 32) {
    buf.fill(0);
    throw new VaultConfigError(`${label} must decode to exactly 32 bytes (256 bits).`);
  }
  return buf;
}

export function loadMasterKeyring(env: NodeJS.ProcessEnv = process.env): MasterKeyring {
  const primaryRaw = env.ODIN_MASTER_KEY;
  if (!primaryRaw) {
    throw new VaultConfigError('ODIN_MASTER_KEY is required in cloud mode (32-byte base64 key).');
  }
  const primaryKey = parseBase64Key32(primaryRaw, 'ODIN_MASTER_KEY');
  const primaryKid = computeKeyId(primaryKey);
  const keysById = new Map<string, Buffer>([[primaryKid, primaryKey]]);
  const fallbackKeys: Buffer[] = [primaryKey];

  const prevRaw = env.ODIN_MASTER_KEY_PREV;
  if (prevRaw) {
    for (const part of prevRaw.split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const prevKey = parseBase64Key32(cleaned, 'ODIN_MASTER_KEY_PREV');
      const prevKid = computeKeyId(prevKey);
      if (!keysById.has(prevKid)) {
        keysById.set(prevKid, prevKey);
        fallbackKeys.push(prevKey);
      } else {
        prevKey.fill(0);
      }
    }
  }

  return { primaryKid, primaryKey, keysById, fallbackKeys };
}

export function zeroKeyring(keyring: MasterKeyring): void {
  keyring.primaryKey.fill(0);
  for (const buf of keyring.keysById.values()) {
    buf.fill(0);
  }
}

export function computeLast4(secret: string): string {
  const s = secret.trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return s.slice(-4);
}

export function sanitizeSecretMeta(meta: Record<string, any> | undefined | null): Record<string, any> {
  if (!meta || typeof meta !== 'object') return {};
  const blocked = new Set(['apiKey', 'secretToken', 'anonKey', 'secret', 'password', 'token']);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (blocked.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function encodeBytea(buf: Buffer): string {
  return `\\x${buf.toString('hex')}`;
}

function decodeBytea(val: Buffer | string): Buffer {
  if (Buffer.isBuffer(val)) return Buffer.from(val);
  if (typeof val === 'string') {
    if (val.startsWith('\\x') || val.startsWith('\\X')) {
      return Buffer.from(val.slice(2), 'hex');
    }
    return Buffer.from(val, 'base64');
  }
  throw new Error('Invalid encrypted byte payload');
}

export function encryptSecretPayload(
  plaintextObj: Record<string, any>,
  userId: string,
  kind: SecretKind,
  keyring: MasterKeyring
): { ciphertext: Buffer; iv: Buffer; authTag: Buffer; kid: string } {
  const iv = crypto.randomBytes(12);
  const plainBuf = Buffer.from(JSON.stringify(plaintextObj), 'utf8');
  const aad = Buffer.from(`${userId}:${kind}`, 'utf8');
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', keyring.primaryKey, iv);
    cipher.setAAD(aad);
    const enc1 = cipher.update(plainBuf);
    const enc2 = cipher.final();
    const ciphertext = Buffer.concat([enc1, enc2]);
    const authTag = cipher.getAuthTag();
    return { ciphertext, iv, authTag, kid: keyring.primaryKid };
  } finally {
    plainBuf.fill(0);
    aad.fill(0);
  }
}

function decryptWithKey(
  ciphertext: Buffer,
  iv: Buffer,
  authTag: Buffer,
  aad: Buffer,
  key: Buffer
): Record<string, any> {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);
  const d1 = decipher.update(ciphertext);
  const d2 = decipher.final();
  const plainBuf = Buffer.concat([d1, d2]);
  try {
    return JSON.parse(plainBuf.toString('utf8'));
  } finally {
    plainBuf.fill(0);
    d1.fill(0);
    d2.fill(0);
  }
}

export function decryptSecretPayload(
  row: SecretRow,
  userId: string,
  kind: SecretKind,
  keyring: MasterKeyring
): Record<string, any> {
  if (row.user_id !== userId || row.kind !== kind) {
    throw new Error('Secret ownership or kind mismatch');
  }
  const ciphertext = decodeBytea(row.ciphertext);
  const iv = decodeBytea(row.iv);
  const authTag = decodeBytea(row.auth_tag);
  const aad = Buffer.from(`${userId}:${kind}`, 'utf8');

  try {
    const rowKid = typeof row.meta?.kid === 'string' ? row.meta.kid : '';
    const candidateKeys: Buffer[] = [];
    if (rowKid && keyring.keysById.has(rowKid)) {
      candidateKeys.push(keyring.keysById.get(rowKid)!);
    }
    for (const k of keyring.fallbackKeys) {
      if (!candidateKeys.includes(k)) {
        candidateKeys.push(k);
      }
    }

    for (const key of candidateKeys) {
      try {
        return decryptWithKey(ciphertext, iv, authTag, aad, key);
      } catch {
        // try next key in keyring
      }
    }
    throw new Error('Unable to decrypt secret with configured master key(s)');
  } finally {
    ciphertext.fill(0);
    iv.fill(0);
    authTag.fill(0);
    aad.fill(0);
  }
}

export class InMemorySecretStore implements SecretStore {
  private rows = new Map<string, SecretRow>();

  private key(userId: string, kind: SecretKind): string {
    return `${userId}:${kind}`;
  }

  async getRow(userId: string, kind: SecretKind): Promise<SecretRow | null> {
    return this.rows.get(this.key(userId, kind)) ?? null;
  }

  async listRows(userId: string): Promise<SecretRow[]> {
    const out: SecretRow[] = [];
    for (const row of this.rows.values()) {
      if (row.user_id === userId) out.push(row);
    }
    return out;
  }

  async upsertRow(row: SecretRow): Promise<void> {
    this.rows.set(this.key(row.user_id, row.kind), { ...row });
  }

  async deleteRow(userId: string, kind: SecretKind): Promise<void> {
    this.rows.delete(this.key(userId, kind));
  }

  /** Test inspection helper returning raw stored row (ciphertext remains encrypted). */
  inspectRawRow(userId: string, kind: SecretKind): SecretRow | null {
    return this.rows.get(this.key(userId, kind)) ?? null;
  }
}

export class SupabaseSecretStore implements SecretStore {
  private client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async getRow(userId: string, kind: SecretKind): Promise<SecretRow | null> {
    const { data, error } = await this.client
      .from('user_secrets')
      .select('user_id, kind, ciphertext, iv, auth_tag, last4, meta, updated_at')
      .eq('user_id', userId)
      .eq('kind', kind)
      .maybeSingle();
    if (error) {
      throw new Error(`Vault read failed (${error.message})`);
    }
    return (data as SecretRow | null) ?? null;
  }

  async listRows(userId: string): Promise<SecretRow[]> {
    const { data, error } = await this.client
      .from('user_secrets')
      .select('user_id, kind, last4, meta, updated_at')
      .eq('user_id', userId);
    if (error) {
      throw new Error(`Vault list failed (${error.message})`);
    }
    return ((data as any[]) || []).map((r) => ({
      ...r,
      ciphertext: '',
      iv: '',
      auth_tag: '',
    }));
  }

  async upsertRow(row: SecretRow): Promise<void> {
    const payload = {
      user_id: row.user_id,
      kind: row.kind,
      ciphertext: Buffer.isBuffer(row.ciphertext) ? encodeBytea(row.ciphertext) : row.ciphertext,
      iv: Buffer.isBuffer(row.iv) ? encodeBytea(row.iv) : row.iv,
      auth_tag: Buffer.isBuffer(row.auth_tag) ? encodeBytea(row.auth_tag) : row.auth_tag,
      last4: row.last4,
      meta: row.meta,
      updated_at: row.updated_at,
    };
    const { error } = await this.client
      .from('user_secrets')
      .upsert(payload, { onConflict: 'user_id,kind' });
    if (error) {
      throw new Error(`Vault write failed (${error.message})`);
    }
  }

  async deleteRow(userId: string, kind: SecretKind): Promise<void> {
    const { error } = await this.client
      .from('user_secrets')
      .delete()
      .eq('user_id', userId)
      .eq('kind', kind);
    if (error) {
      throw new Error(`Vault delete failed (${error.message})`);
    }
  }
}

export class SecretsVault {
  constructor(
    private store: SecretStore,
    private keyring: MasterKeyring
  ) {}

  async saveSecret(params: {
    userId: string;
    kind: SecretKind;
    secretPayload: Record<string, any>;
    primarySecretForLast4: string;
    meta?: Record<string, any>;
  }): Promise<SecretMetadata> {
    const encrypted = encryptSecretPayload(
      params.secretPayload,
      params.userId,
      params.kind,
      this.keyring
    );
    const updatedAt = new Date().toISOString();
    const safeMeta = {
      ...sanitizeSecretMeta(params.meta),
      kid: encrypted.kid,
    };
    const last4 = computeLast4(params.primarySecretForLast4);

    await this.store.upsertRow({
      user_id: params.userId,
      kind: params.kind,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      last4,
      meta: safeMeta,
      updated_at: updatedAt,
    });

    const { kid: _kid, ...publicMeta } = safeMeta;
    return {
      kind: params.kind,
      configured: true,
      last4,
      meta: publicMeta,
      updatedAt,
    };
  }

  async getSecret(
    userId: string,
    kind: SecretKind
  ): Promise<{ payload: Record<string, any>; metadata: SecretMetadata } | null> {
    const row = await this.store.getRow(userId, kind);
    if (!row) return null;
    const payload = decryptSecretPayload(row, userId, kind, this.keyring);
    const { kid: _kid, ...publicMeta } = sanitizeSecretMeta(row.meta);
    return {
      payload,
      metadata: {
        kind,
        configured: true,
        last4: row.last4,
        meta: publicMeta,
        updatedAt: row.updated_at,
      },
    };
  }

  async listMetadata(userId: string): Promise<SecretMetadata[]> {
    const rows = await this.store.listRows(userId);
    const byKind = new Map(rows.map((r) => [r.kind, r]));
    return SECRET_KINDS.map((kind) => {
      const row = byKind.get(kind);
      if (!row) {
        return {
          kind,
          configured: false,
          last4: '',
          meta: {},
          updatedAt: '',
        };
      }
      const { kid: _kid, ...publicMeta } = sanitizeSecretMeta(row.meta);
      return {
        kind,
        configured: true,
        last4: row.last4,
        meta: publicMeta,
        updatedAt: row.updated_at,
      };
    });
  }

  async updateTestStatus(
    userId: string,
    kind: SecretKind,
    status: 'PASSED' | 'FAILED',
    message: string
  ): Promise<void> {
    const row = await this.store.getRow(userId, kind);
    if (!row) return;
    await this.store.upsertRow({
      ...row,
      meta: {
        ...row.meta,
        lastTestStatus: status,
        lastTestMessage: message,
        lastTestAt: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    });
  }

  async deleteSecret(userId: string, kind: SecretKind): Promise<void> {
    await this.store.deleteRow(userId, kind);
  }

  /**
   * Re-encrypts a secret under the current primary master key with a fresh random IV.
   */
  async rotateMasterKeyForRecord(userId: string, kind: SecretKind): Promise<boolean> {
    const row = await this.store.getRow(userId, kind);
    if (!row) return false;
    const payload = decryptSecretPayload(row, userId, kind, this.keyring);
    const encrypted = encryptSecretPayload(payload, userId, kind, this.keyring);
    await this.store.upsertRow({
      ...row,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      meta: {
        ...row.meta,
        kid: encrypted.kid,
      },
      updated_at: new Date().toISOString(),
    });
    return true;
  }
}
