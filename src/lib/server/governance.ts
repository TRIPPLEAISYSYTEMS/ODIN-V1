export const MAX_SESSION_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours max session lifetime
export const IDLE_SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour idle timeout
export const LOG_RETENTION_DAYS = 30;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MiB decoded binary cap

export type UserRole = 'trader' | 'owner_admin';

export interface SessionRecord {
  userId: string;
  issuedAt: number;
  lastActivityAt: number;
}

export interface SessionCheckResult {
  allowed: boolean;
  reason?: 'max_age_exceeded' | 'idle_timeout';
  record?: SessionRecord;
}

/**
 * Tracks authenticated session lifetime (24h max) and idle window (1h) on the server.
 * Automatically prunes expired entries so memory remains bounded.
 */
export class SessionPolicyTracker {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly maxAgeMs: number;
  private readonly idleTimeoutMs: number;
  private readonly maxEntries: number;

  constructor(options?: {
    maxAgeMs?: number;
    idleTimeoutMs?: number;
    maxEntries?: number;
  }) {
    this.maxAgeMs = options?.maxAgeMs ?? MAX_SESSION_AGE_MS;
    this.idleTimeoutMs = options?.idleTimeoutMs ?? IDLE_SESSION_TIMEOUT_MS;
    this.maxEntries = Math.max(100, options?.maxEntries ?? 10_000);
  }

  private prune(nowMs: number): void {
    for (const [key, rec] of this.sessions.entries()) {
      if (
        nowMs - rec.issuedAt > this.maxAgeMs ||
        nowMs - rec.lastActivityAt > this.idleTimeoutMs
      ) {
        this.sessions.delete(key);
      }
    }
    if (this.sessions.size > this.maxEntries) {
      const sorted = Array.from(this.sessions.entries()).sort(
        (a, b) => a[1].lastActivityAt - b[1].lastActivityAt
      );
      const dropCount = this.sessions.size - this.maxEntries;
      for (let i = 0; i < dropCount; i++) {
        this.sessions.delete(sorted[i][0]);
      }
    }
  }

  evaluateAndTouch(
    sessionKey: string,
    userId: string,
    options?: { tokenIssuedAtMs?: number; nowMs?: number }
  ): SessionCheckResult {
    const nowMs = options?.nowMs ?? Date.now();
    if (this.sessions.size > this.maxEntries * 0.9) {
      this.prune(nowMs);
    }

    const existing = this.sessions.get(sessionKey);
    const issuedAt =
      existing?.issuedAt ??
      (typeof options?.tokenIssuedAtMs === 'number' && Number.isFinite(options.tokenIssuedAtMs)
        ? options.tokenIssuedAtMs
        : nowMs);

    if (nowMs - issuedAt > this.maxAgeMs) {
      this.sessions.delete(sessionKey);
      return { allowed: false, reason: 'max_age_exceeded' };
    }

    if (existing && nowMs - existing.lastActivityAt > this.idleTimeoutMs) {
      this.sessions.delete(sessionKey);
      return { allowed: false, reason: 'idle_timeout' };
    }

    const updated: SessionRecord = {
      userId,
      issuedAt,
      lastActivityAt: nowMs,
    };
    this.sessions.set(sessionKey, updated);
    return { allowed: true, record: updated };
  }

  clearSession(sessionKey: string): boolean {
    return this.sessions.delete(sessionKey);
  }

  clearUser(userId: string): number {
    let removed = 0;
    for (const [key, rec] of this.sessions.entries()) {
      if (rec.userId === userId) {
        this.sessions.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clearAll(): void {
    this.sessions.clear();
  }

  size(): number {
    return this.sessions.size;
  }
}

export function resolveUserRole(
  user: { id?: string; email?: string; app_metadata?: Record<string, unknown> } | null | undefined,
  ownerAdminEmails?: string[]
): UserRole {
  if (!user) return 'trader';

  // Only trust server-controlled app_metadata (never user-editable user_metadata)
  const appRole = String(user.app_metadata?.role || '').trim().toLowerCase();
  if (appRole === 'owner_admin' || appRole === 'admin') {
    return 'owner_admin';
  }

  const configuredEmails = (
    ownerAdminEmails ??
    (process.env.ODIN_OWNER_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  ).map((s) => s.trim().toLowerCase());

  const userEmail = String(user.email || '').trim().toLowerCase();
  if (userEmail && configuredEmails.includes(userEmail)) {
    return 'owner_admin';
  }

  return 'trader';
}

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export interface DocumentValidationResult {
  valid: boolean;
  mimeType?: string;
  base64Data?: string;
  byteLength?: number;
  error?: string;
}

function matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 4) return false;
  switch (mimeType) {
    case 'application/pdf':
      return buf.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/png':
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/gif': {
      const sig = buf.subarray(0, 6).toString('ascii');
      return sig === 'GIF87a' || sig === 'GIF89a';
    }
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

export function validateUploadedDocument(
  fileDataUrl: string,
  declaredMimeType?: string,
  maxBytes: number = MAX_UPLOAD_BYTES
): DocumentValidationResult {
  const match = String(fileDataUrl || '').match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { valid: false, error: 'Invalid base64 data URL format.' };
  }

  const normalizedMime = String(declaredMimeType || match[1] || '')
    .trim()
    .toLowerCase()
    .replace('image/jpg', 'image/jpeg');

  if (!ALLOWED_UPLOAD_MIME_TYPES.has(normalizedMime)) {
    return {
      valid: false,
      error: `Unsupported file type "${normalizedMime}". Allowed types: PDF, PNG, JPEG, WebP, GIF.`,
    };
  }

  const cleanedBase64 = match[2].replace(/\s+/g, '');
  let decoded: Buffer;
  try {
    decoded = Buffer.from(cleanedBase64, 'base64');
  } catch {
    return { valid: false, error: 'Malformed base64 file content.' };
  }

  if (decoded.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }

  if (decoded.length > maxBytes) {
    return {
      valid: false,
      error: `Uploaded file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`,
    };
  }

  if (!matchesMagicBytes(decoded, normalizedMime)) {
    return {
      valid: false,
      error: 'File content signature does not match the declared file type.',
    };
  }

  return {
    valid: true,
    mimeType: normalizedMime,
    base64Data: cleanedBase64,
    byteLength: decoded.length,
  };
}

export function sanitizeForLog(value: unknown, fallback = 'error'): string {
  const raw = value instanceof Error ? value.message : String(value ?? fallback);
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/(?:api[_-]?key|token|secret)=([^&\s]+)/gi, '[REDACTED]')
    .slice(0, 180);
}

export function logOperationalWarning(scope: string, error: unknown): void {
  console.warn(`[ODIN:${scope}] ${sanitizeForLog(error)}`);
}
