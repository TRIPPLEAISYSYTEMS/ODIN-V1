/**
 * Shared smart API key failover helpers for rate-limit / quota detection,
 * response header signaling, and client-side Notification Center pub/sub.
 * Never carries or logs raw API key values.
 */

export const KEY_FAILOVER_HEADER = 'x-odin-key-failover';

export type KeyFailoverKind = 'MARKET' | 'AI';

export interface KeyFailoverEvent {
  kind: KeyFailoverKind;
  provider: string;
  reason: string;
  endpoint?: string;
  timestamp: number;
}

const RATE_LIMIT_MESSAGE_REGEX =
  /\b(429|rate[\s_-]?limit(?:ed)?|too many requests|quota(?:\s+exceeded)?|api credits?|credits?\s*(?:exhausted|exceeded|used)|run out of(?:\s+api)?\s+credits?|limit(?:\s+has\s+been)?\s+reached|exceeded\s+(?:your|the)\s+(?:current\s+)?(?:quota|limit|rate)|insufficient_quota|tokens?\s+per\s+minute|requests?\s+per\s+minute|requests?\s+per\s+day|resource_exhausted|overloaded_error)\b/i;

/**
 * Determines whether an HTTP status code or provider error message indicates
 * a rate limit, credit exhaustion, or quota error that warrants automatic
 * failover to the configured backup API key.
 */
export function isRateLimitOrQuotaError(status?: number | null, message?: string): boolean {
  if (status === 429) return true;
  if (!message || typeof message !== 'string') return false;
  return RATE_LIMIT_MESSAGE_REGEX.test(message);
}

/**
 * Builds a concise, secret-free failover header value for backend responses.
 */
export function encodeKeyFailoverHeader(event: {
  kind: KeyFailoverKind;
  provider: string;
  reason: string;
}): string {
  const safeKind = event.kind === 'AI' ? 'AI' : 'MARKET';
  const safeProvider = String(event.provider || 'UNKNOWN')
    .replace(/[:\r\n]/g, ' ')
    .trim()
    .slice(0, 40);
  const safeReason = String(event.reason || 'Rate limit reached')
    .replace(/[\r\n]/g, ' ')
    .trim()
    .slice(0, 120);
  return encodeURIComponent(
    JSON.stringify({ kind: safeKind, provider: safeProvider, reason: safeReason })
  );
}

/**
 * Parses a backend `x-odin-key-failover` response header safely.
 */
export function parseKeyFailoverHeader(
  raw: string | null | undefined
): { kind: KeyFailoverKind; provider: string; reason: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw));
    if (!parsed || typeof parsed !== 'object') return null;
    const kind: KeyFailoverKind = parsed.kind === 'AI' ? 'AI' : 'MARKET';
    const provider = String(parsed.provider || '').trim().slice(0, 40);
    const reason = String(parsed.reason || 'Rate limit reached').trim().slice(0, 160);
    if (!provider) return null;
    return { kind, provider, reason };
  } catch {
    return null;
  }
}

type KeyFailoverListener = (event: KeyFailoverEvent) => void;

const listeners = new Set<KeyFailoverListener>();

export function subscribeKeyFailover(listener: KeyFailoverListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitKeyFailoverEvent(
  input: Omit<KeyFailoverEvent, 'timestamp'> & { timestamp?: number }
): void {
  const event: KeyFailoverEvent = {
    kind: input.kind,
    provider: String(input.provider || 'PROVIDER').trim().toUpperCase(),
    reason: String(input.reason || 'Rate limit reached on primary key').trim().slice(0, 180),
    ...(input.endpoint ? { endpoint: input.endpoint } : {}),
    timestamp: input.timestamp ?? Date.now(),
  };
  for (const fn of listeners) {
    try {
      fn(event);
    } catch {
      // Listener errors must never break request failover flow
    }
  }
}

/**
 * Inspects a fetch Response for `x-odin-key-failover` (or optional JSON `keyFailover`)
 * and emits a client notification event if the backend switched to a backup key.
 */
export function notifyFailoverFromResponse(
  res: Response | undefined | null,
  fallbackKind: KeyFailoverKind,
  fallbackProvider?: string,
  endpoint?: string
): boolean {
  if (!res || !res.headers || typeof res.headers.get !== 'function') return false;
  const raw = res.headers.get(KEY_FAILOVER_HEADER);
  if (!raw) return false;
  const parsed = parseKeyFailoverHeader(raw);
  if (!parsed) return false;
  emitKeyFailoverEvent({
    kind: parsed.kind || fallbackKind,
    provider: parsed.provider || fallbackProvider || 'PROVIDER',
    reason: parsed.reason,
    endpoint,
  });
  return true;
}

/**
 * Helper to fetch a backend AI or market endpoint and automatically surface any
 * server-side backup key failover header into the Notification Center.
 */
export async function checkJsonFailoverField(
  data: any,
  fallbackKind: KeyFailoverKind,
  fallbackProvider?: string,
  endpoint?: string
): Promise<boolean> {
  const kf = data?.keyFailover;
  if (!kf || typeof kf !== 'object' || !kf.usedBackupKey) return false;
  emitKeyFailoverEvent({
    kind: kf.kind === 'AI' ? 'AI' : kf.kind === 'MARKET' ? 'MARKET' : fallbackKind,
    provider: String(kf.provider || fallbackProvider || 'PROVIDER'),
    reason: String(kf.reason || 'Rate limit reached on primary key'),
    endpoint,
  });
  return true;
}
