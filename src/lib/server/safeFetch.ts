import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';

export type SafeFetchErrorCode =
  | 'INVALID_URL'
  | 'PROTOCOL_BLOCKED'
  | 'CREDENTIALS_BLOCKED'
  | 'PORT_BLOCKED'
  | 'SSRF_BLOCKED'
  | 'DNS_FAILED'
  | 'REDIRECT_BLOCKED'
  | 'TIMEOUT'
  | 'BODY_TOO_LARGE'
  | 'NETWORK_ERROR';

export class SafeFetchError extends Error {
  code: SafeFetchErrorCode;
  statusCode: number;

  constructor(code: SafeFetchErrorCode, message: string, statusCode: number = 400) {
    super(message);
    this.name = 'SafeFetchError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  allowedPorts?: number[];
  /** Opt-in ONLY for explicit local-Ollama CUSTOM case when server is NOT in cloud mode. */
  allowHttpLoopback?: boolean;
  /** Cloud mode flag — strictly forbids allowHttpLoopback and private/loopback targets. */
  isCloudMode?: boolean;
  lookupFn?: (hostname: string) => Promise<string[]>;
  fetchImpl?: typeof fetch;
  /** Internal/test hook reporting the single validated pinned IP prior to connection. */
  onPinnedConnect?: (info: {
    hostname: string;
    pinnedIp: string;
    port: number;
    protocol: string;
  }) => void;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_BYTES = 1024 * 1024; // 1 MB
const DEFAULT_MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// Exhaustive private, loopback, link-local, CGNAT, multicast & reserved blocklist
const PRIVATE_BLOCKLIST = new net.BlockList();
PRIVATE_BLOCKLIST.addSubnet('0.0.0.0', 8, 'ipv4'); // "This" network (RFC 1122)
PRIVATE_BLOCKLIST.addSubnet('10.0.0.0', 8, 'ipv4'); // Private (RFC 1918)
PRIVATE_BLOCKLIST.addSubnet('100.64.0.0', 10, 'ipv4'); // CGNAT (RFC 6598)
PRIVATE_BLOCKLIST.addSubnet('127.0.0.0', 8, 'ipv4'); // Loopback (RFC 1122)
PRIVATE_BLOCKLIST.addSubnet('169.254.0.0', 16, 'ipv4'); // Link-local / cloud metadata (RFC 3927)
PRIVATE_BLOCKLIST.addSubnet('172.16.0.0', 12, 'ipv4'); // Private (RFC 1918)
PRIVATE_BLOCKLIST.addSubnet('192.0.0.0', 24, 'ipv4'); // IETF protocol assignments (RFC 6890)
PRIVATE_BLOCKLIST.addSubnet('192.168.0.0', 16, 'ipv4'); // Private (RFC 1918)
PRIVATE_BLOCKLIST.addSubnet('198.18.0.0', 15, 'ipv4'); // Benchmarking (RFC 2544)
PRIVATE_BLOCKLIST.addSubnet('224.0.0.0', 4, 'ipv4'); // Multicast (RFC 5771)
PRIVATE_BLOCKLIST.addSubnet('240.0.0.0', 4, 'ipv4'); // Reserved / Broadcast (RFC 1112)

PRIVATE_BLOCKLIST.addAddress('::', 'ipv6'); // Unspecified
PRIVATE_BLOCKLIST.addAddress('::1', 'ipv6'); // Loopback
PRIVATE_BLOCKLIST.addSubnet('fc00::', 7, 'ipv6'); // Unique Local Addresses (fc00::/7)
PRIVATE_BLOCKLIST.addSubnet('fe80::', 10, 'ipv6'); // Link-local (fe80::/10)
PRIVATE_BLOCKLIST.addSubnet('ff00::', 8, 'ipv6'); // Multicast (ff00::/8)

function parseIpv4Part(part: string): number | null {
  if (!part) return null;
  if (/^0x[0-9a-f]+$/i.test(part)) {
    const val = Number.parseInt(part.slice(2), 16);
    return Number.isSafeInteger(val) && val >= 0 && val <= 0xffffffff ? val : null;
  }
  if (/^0[0-7]+$/.test(part)) {
    const val = Number.parseInt(part, 8);
    return Number.isSafeInteger(val) && val >= 0 && val <= 0xffffffff ? val : null;
  }
  if (/^(0|[1-9][0-9]*)$/.test(part)) {
    const val = Number.parseInt(part, 10);
    return Number.isSafeInteger(val) && val >= 0 && val <= 0xffffffff ? val : null;
  }
  return null;
}

/**
 * Parses canonical or non-canonical (decimal, hex, octal, shorthand) IPv4 literals
 * into canonical dotted-quad form, or returns null if not an IPv4 literal.
 */
function parseNonCanonicalIpv4(input: string): string | null {
  const clean = input.replace(/\.+$/, '');
  if (!clean) return null;
  const parts = clean.split('.');
  if (parts.length < 1 || parts.length > 4) return null;

  const nums: number[] = [];
  for (const part of parts) {
    const val = parseIpv4Part(part);
    if (val === null) return null;
    nums.push(val);
  }

  for (let i = 0; i < nums.length - 1; i++) {
    if (nums[i] > 255) return null;
  }
  const lastMax = Math.pow(256, 5 - nums.length) - 1;
  const last = nums[nums.length - 1];
  if (last > lastMax) return null;

  let ipv4Int = last;
  for (let i = 0; i < nums.length - 1; i++) {
    ipv4Int += nums[i] * Math.pow(256, 3 - i);
  }

  const a = (ipv4Int >>> 24) & 0xff;
  const b = (ipv4Int >>> 16) & 0xff;
  const c = (ipv4Int >>> 8) & 0xff;
  const d = ipv4Int & 0xff;
  return `${a}.${b}.${c}.${d}`;
}

function parseIpv6Groups(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) {
    addr = addr.slice(0, zoneIdx);
  }

  // Handle trailing dotted IPv4 inside IPv6 (e.g. ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4Part = parseNonCanonicalIpv4(addr.slice(lastColon + 1));
    if (!v4Part) return null;
    const octets = v4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = addr.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':').filter(Boolean) : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1]
    ? doubleColonParts[1].split(':').filter(Boolean)
    : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  if (doubleColonParts.length === 2 && left.length + right.length > 7) return null;

  const missing = doubleColonParts.length === 2 ? 8 - (left.length + right.length) : 0;
  const tokens = [...left, ...Array(missing).fill('0'), ...right];
  if (tokens.length !== 8) return null;

  const groups: number[] = [];
  for (const tok of tokens) {
    if (!/^[0-9a-f]{1,4}$/i.test(tok)) return null;
    groups.push(Number.parseInt(tok, 16));
  }
  return groups;
}

function groupsToIpv4(hi: number, lo: number): string {
  return `${(hi >>> 8) & 0xff}.${hi & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
}

export function isPrivateIp(rawIp: string): boolean {
  if (!rawIp || typeof rawIp !== 'string') return true;
  let normalized = rawIp.trim().toLowerCase();
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1);
  }
  const zoneIdx = normalized.indexOf('%');
  if (zoneIdx !== -1) {
    normalized = normalized.slice(0, zoneIdx);
  }
  // Strip trailing DNS dot
  const hostTrimmed = normalized.replace(/\.+$/, '');
  if (!hostTrimmed) return true;

  if (
    hostTrimmed === 'localhost' ||
    hostTrimmed.endsWith('.localhost') ||
    hostTrimmed.endsWith('.local') ||
    hostTrimmed.endsWith('.internal')
  ) {
    return true;
  }

  const ipType = net.isIP(hostTrimmed);
  if (ipType === 4) {
    return PRIVATE_BLOCKLIST.check(hostTrimmed, 'ipv4');
  }

  if (ipType === 6) {
    if (PRIVATE_BLOCKLIST.check(hostTrimmed, 'ipv6')) {
      return true;
    }
    const groups = parseIpv6Groups(hostTrimmed);
    if (!groups) return true;

    // Unspecified :: or loopback ::1
    const allZeroPrefix5 = groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0;
    // IPv4-mapped ::ffff:0:0/96 (both dotted ::ffff:127.0.0.1 and hex ::ffff:7f00:1)
    if (allZeroPrefix5 && groups[5] === 0xffff) {
      return PRIVATE_BLOCKLIST.check(groupsToIpv4(groups[6], groups[7]), 'ipv4');
    }
    // IPv4-compatible ::/96 (excluding :: and ::1 already checked)
    if (allZeroPrefix5 && groups[5] === 0) {
      return PRIVATE_BLOCKLIST.check(groupsToIpv4(groups[6], groups[7]), 'ipv4');
    }
    // NAT64 64:ff9b::/96 & 64:ff9b:1::/48
    if (
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      (groups[2] === 0 || groups[2] === 1) &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0
    ) {
      return PRIVATE_BLOCKLIST.check(groupsToIpv4(groups[6], groups[7]), 'ipv4');
    }
    // 6to4 2002::/16 embedding IPv4 in groups[1] and groups[2]
    if (groups[0] === 0x2002) {
      return PRIVATE_BLOCKLIST.check(groupsToIpv4(groups[1], groups[2]), 'ipv4');
    }
    return false;
  }

  // Handle decimal, hex, octal, or shorthand IPv4 encodings (e.g. 2130706433, 0x7f000001, 0177.0.0.1, 127.1)
  const canonicalV4 = parseNonCanonicalIpv4(hostTrimmed);
  if (canonicalV4) {
    return PRIVATE_BLOCKLIST.check(canonicalV4, 'ipv4');
  }

  return false;
}

function isLoopbackOnlyTarget(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!clean) return false;
  if (clean === 'localhost' || clean.endsWith('.localhost')) return true;
  if (clean === '::1') return true;
  const groups = parseIpv6Groups(clean);
  if (groups) {
    const allZero5 = groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0;
    if (allZero5 && groups[5] === 0 && groups[6] === 0 && groups[7] === 1) return true;
    if (allZero5 && groups[5] === 0xffff) {
      const v4 = groupsToIpv4(groups[6], groups[7]);
      return v4.startsWith('127.');
    }
  }
  const v4 = net.isIP(clean) === 4 ? clean : parseNonCanonicalIpv4(clean);
  if (v4 && v4.startsWith('127.')) return true;
  return false;
}

/**
 * Redacts substrings resembling API keys, JWTs, bearer tokens, sensitive header values,
 * query-string credentials, or raw upstream HTML error pages.
 */
export function redactSecrets(text: string): string {
  if (!text) return '';
  let out = text;

  // Replace full raw HTML error pages before snippet truncation
  if (/^\s*<(?:!doctype|html|head|body)\b/i.test(out) || /<\/(?:html|body|head)>/i.test(out)) {
    return '[HTML error response omitted]';
  }

  out = out
    .replace(/\bAIza[0-9A-Za-z\-_]{8,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-(?:ant-|proj-|live-|test-)?[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
    .replace(/\bnvapi-[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
    .replace(/\bgsk_[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
    .replace(/\bxai-[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g, '[REDACTED_JWT]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{6,}/gi, '$1 [REDACTED]')
    .replace(/([?&](?:apikey|api_key|key|token|secret|access_token)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
    .replace(
      /(["']?(?:api[_-]?key|secret[_-]?token|authorization|x-api-key|x-ai-api-key|x-goog-api-key|x-market-api-key|x-calendar-api-key)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
      '$1[REDACTED]'
    );

  // Strip any leftover HTML tags if upstream returned an inline markup fragment
  out = out.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return out;
}

export function sanitizeSnippet(
  text: string | undefined | null,
  fallback: string,
  maxLen: number = 120
): string {
  const cleaned = redactSecrets(String(text || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim());
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

interface ValidatedHop {
  urlObj: URL;
  hostname: string;
  port: number;
  pinnedIp: string | null;
}

async function defaultDnsLookup(hostname: string): Promise<string[]> {
  const records = await dns.promises.lookup(hostname, { all: true });
  return records.map((r) => r.address);
}

export async function validateSafeUrl(rawUrl: string, opts: SafeFetchOptions = {}): Promise<URL> {
  const hop = await validateHopTarget(rawUrl, opts);
  return hop.urlObj;
}

async function validateHopTarget(rawUrl: string, opts: SafeFetchOptions): Promise<ValidatedHop> {
  let urlObj: URL;
  try {
    urlObj = new URL(rawUrl.trim());
  } catch {
    throw new SafeFetchError('INVALID_URL', 'Invalid URL format.', 400);
  }

  if (urlObj.username || urlObj.password) {
    throw new SafeFetchError('CREDENTIALS_BLOCKED', 'URL must not include embedded credentials.', 400);
  }

  const effectiveAllowLoopback = Boolean(opts.allowHttpLoopback && !opts.isCloudMode);
  const rawHost = urlObj.hostname.toLowerCase();
  const hostname = rawHost.replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new SafeFetchError('INVALID_URL', 'URL hostname is empty.', 400);
  }

  const isLoopbackHost = isLoopbackOnlyTarget(hostname);

  if (urlObj.protocol !== 'https:') {
    if (!(urlObj.protocol === 'http:' && effectiveAllowLoopback && isLoopbackHost)) {
      throw new SafeFetchError('PROTOCOL_BLOCKED', 'Only https:// URLs are allowed.', 400);
    }
  }

  const defaultPort = urlObj.protocol === 'https:' ? 443 : 80;
  const port = urlObj.port ? Number.parseInt(urlObj.port, 10) : defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SafeFetchError('PORT_BLOCKED', 'Invalid URL port.', 400);
  }

  const allowedPorts = opts.allowedPorts ?? [443];
  if (!(effectiveAllowLoopback && isLoopbackHost)) {
    if (!allowedPorts.includes(port)) {
      throw new SafeFetchError('PORT_BLOCKED', `Port ${port} is not permitted.`, 400);
    }
  }

  if (!(effectiveAllowLoopback && isLoopbackHost) && isPrivateIp(hostname)) {
    throw new SafeFetchError('SSRF_BLOCKED', `Blocked private or loopback host: ${hostname}`, 400);
  }

  let ips: string[] = [];
  if (net.isIP(hostname) !== 0) {
    ips = [hostname];
  } else if (opts.lookupFn) {
    ips = await opts.lookupFn(hostname);
  } else if (!opts.fetchImpl) {
    try {
      ips = await defaultDnsLookup(hostname);
    } catch {
      throw new SafeFetchError('DNS_FAILED', `DNS lookup failed for ${hostname}`, 502);
    }
  }

  if (ips.length > 0) {
    for (const ip of ips) {
      if (effectiveAllowLoopback && isLoopbackHost) {
        if (!isLoopbackOnlyTarget(ip)) {
          throw new SafeFetchError('SSRF_BLOCKED', `Loopback host resolved to non-loopback address.`, 400);
        }
      } else if (isPrivateIp(ip)) {
        throw new SafeFetchError('SSRF_BLOCKED', `Blocked private DNS resolution for ${hostname}`, 400);
      }
    }
    const ipv4 = ips.find((ip) => net.isIP(ip) === 4);
    return { urlObj, hostname, port, pinnedIp: ipv4 || ips[0] };
  }

  if (!opts.fetchImpl) {
    throw new SafeFetchError('DNS_FAILED', `DNS lookup returned no addresses for ${hostname}`, 502);
  }

  return { urlObj, hostname, port, pinnedIp: null };
}

function wrapBodyWithByteLimit(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  onLimitAbort?: () => void
): ReadableStream<Uint8Array> | null {
  if (!stream) return null;
  let bytesRead = 0;
  const reader = stream.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        if (value) {
          bytesRead += value.byteLength;
          if (bytesRead > maxBytes) {
            onLimitAbort?.();
            await reader.cancel().catch(() => {});
            controller.error(
              new SafeFetchError('BODY_TOO_LARGE', `Response exceeded maximum size of ${maxBytes} bytes.`, 502)
            );
            return;
          }
          controller.enqueue(value);
        }
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      onLimitAbort?.();
      return reader.cancel(reason).catch(() => {});
    },
  });
}

async function serializeBody(body: BodyInit | null | undefined): Promise<Buffer | undefined> {
  if (body === null || body === undefined) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof URLSearchParams) return Buffer.from(body.toString(), 'utf8');
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    return Buffer.from(await body.arrayBuffer());
  }
  throw new SafeFetchError('INVALID_URL', 'Unsupported request body type for safeFetch.', 400);
}

function nodeHeadersToWebHeaders(rawHeaders: http.IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else {
      headers.set(k, v);
    }
  }
  return headers;
}

async function performPinnedNodeRequest(
  hop: ValidatedHop,
  init: RequestInit,
  signal: AbortSignal,
  maxBytes: number,
  opts: SafeFetchOptions
): Promise<Response> {
  if (!hop.pinnedIp) {
    throw new SafeFetchError('DNS_FAILED', 'No pinned IP address available.', 502);
  }

  const pinnedIp = hop.pinnedIp;
  const family = net.isIP(pinnedIp) === 6 ? 6 : 4;
  const reqHeaders: Record<string, string> = {};
  const initHeaders = new Headers(init.headers);
  initHeaders.forEach((value, key) => {
    reqHeaders[key] = value;
  });
  reqHeaders['host'] = hop.urlObj.host;

  const bodyBuf = await serializeBody(init.body);
  if (bodyBuf && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
    reqHeaders['content-length'] = String(bodyBuf.byteLength);
  }

  opts.onPinnedConnect?.({
    hostname: hop.hostname,
    pinnedIp,
    port: hop.port,
    protocol: hop.urlObj.protocol,
  });

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const isHttps = hop.urlObj.protocol === 'https:';
    const requestFn = isHttps ? https.request : http.request;

    const reqOptions: https.RequestOptions = {
      host: pinnedIp,
      port: hop.port,
      path: `${hop.urlObj.pathname}${hop.urlObj.search}`,
      method: (init.method || 'GET').toUpperCase(),
      headers: reqHeaders,
      lookup: (_hostname, _options, callback: any) => {
        callback(null, pinnedIp, family);
      },
      ...(isHttps && net.isIP(hop.hostname) === 0 ? { servername: hop.hostname } : {}),
    };

    const req = requestFn(reqOptions, (res) => {
      const contentLengthHeader = res.headers['content-length'];
      if (contentLengthHeader) {
        const declared = Number.parseInt(Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader, 10);
        if (Number.isFinite(declared) && declared > maxBytes) {
          res.destroy();
          req.destroy();
          if (!settled) {
            settled = true;
            reject(new SafeFetchError('BODY_TOO_LARGE', `Response exceeded maximum size of ${maxBytes} bytes.`, 502));
          }
          return;
        }
      }

      const status = res.statusCode ?? 502;
      const webHeaders = nodeHeadersToWebHeaders(res.headers);
      const webStream =
        status === 204 || status === 304 || (init.method || 'GET').toUpperCase() === 'HEAD'
          ? null
          : wrapBodyWithByteLimit(Readable.toWeb(res) as ReadableStream<Uint8Array>, maxBytes, () => {
              res.destroy();
              req.destroy();
            });

      if (!settled) {
        settled = true;
        resolve(new Response(webStream, { status, headers: webHeaders }));
      }
    });

    const onAbort = () => {
      req.destroy();
      if (!settled) {
        settled = true;
        const reason = signal.reason;
        if (reason instanceof SafeFetchError) {
          reject(reason);
        } else {
          reject(new SafeFetchError('TIMEOUT', 'Outbound request timed out.', 504));
        }
      }
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    req.on('error', (err: any) => {
      signal.removeEventListener('abort', onAbort);
      if (!settled) {
        settled = true;
        if (err instanceof SafeFetchError) {
          reject(err);
        } else {
          reject(new SafeFetchError('NETWORK_ERROR', sanitizeSnippet(err?.message, 'Outbound network error'), 502));
        }
      }
    });

    req.on('close', () => {
      signal.removeEventListener('abort', onAbort);
    });

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

function stripCrossOriginSensitiveHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  next.delete('authorization');
  next.delete('x-api-key');
  next.delete('cookie');
  return next;
}

/**
 * SSRF-hardened outbound HTTP/HTTPS fetch with exhaustive IP blocklist, DNS pinning,
 * manual redirect validation (<= 3 hops), AbortController timeout, and byte limit.
 */
export async function safeFetch(
  rawUrl: string | URL,
  init: RequestInit = {},
  opts: SafeFetchOptions = {}
): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = Math.max(0, Math.min(3, opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS));

  const controller = new AbortController();
  let timedOut = false;
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort(new SafeFetchError('TIMEOUT', `Request timed out after ${timeoutMs}ms`, 504));
  }, timeoutMs);

  const externalSignal = init.signal;
  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutHandle);
      throw new SafeFetchError('TIMEOUT', 'Request aborted by caller.', 504);
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let currentUrl = rawUrl.toString();
  let currentInit: RequestInit = {
    ...init,
    redirect: 'manual',
    signal: controller.signal,
  };

  try {
    for (let redirects = 0; redirects <= maxRedirects; redirects++) {
      const hop = await validateHopTarget(currentUrl, opts);

      let response: Response;
      if (opts.fetchImpl) {
        response = await opts.fetchImpl(hop.urlObj.toString(), {
          ...currentInit,
          redirect: 'manual',
          signal: controller.signal,
        });
        const declaredLen = response.headers.get('content-length');
        if (declaredLen) {
          const parsedLen = Number.parseInt(declaredLen, 10);
          if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
            await response.body?.cancel().catch(() => {});
            throw new SafeFetchError('BODY_TOO_LARGE', `Response exceeded maximum size of ${maxBytes} bytes.`, 502);
          }
        }
        const limitedBody = wrapBodyWithByteLimit(response.body, maxBytes);
        response = new Response(limitedBody, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      } else {
        response = await performPinnedNodeRequest(hop, currentInit, controller.signal, maxBytes, opts);
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});

        if (!location) {
          throw new SafeFetchError('REDIRECT_BLOCKED', 'Redirect response missing Location header.', 502);
        }
        if (redirects >= maxRedirects) {
          throw new SafeFetchError('REDIRECT_BLOCKED', `Exceeded maximum of ${maxRedirects} redirects.`, 502);
        }

        let nextUrlObj: URL;
        try {
          nextUrlObj = new URL(location, hop.urlObj.toString());
        } catch {
          throw new SafeFetchError('INVALID_URL', 'Invalid redirect Location URL.', 502);
        }

        // Validate target hop eagerly before looping
        await validateHopTarget(nextUrlObj.toString(), opts);

        const prevMethod = (currentInit.method || 'GET').toUpperCase();
        const nextMethod =
          response.status === 303 || ((response.status === 301 || response.status === 302) && prevMethod === 'POST')
            ? 'GET'
            : prevMethod;

        let nextHeaders = new Headers(currentInit.headers);
        if (nextUrlObj.origin !== hop.urlObj.origin) {
          nextHeaders = stripCrossOriginSensitiveHeaders(nextHeaders);
        }
        if (nextMethod === 'GET' && prevMethod !== 'GET') {
          nextHeaders.delete('content-length');
          nextHeaders.delete('content-type');
        }

        currentInit = {
          ...currentInit,
          method: nextMethod,
          headers: nextHeaders,
          body: nextMethod === 'GET' || nextMethod === 'HEAD' ? undefined : currentInit.body,
        };
        currentUrl = nextUrlObj.toString();
        continue;
      }

      try {
        Object.defineProperty(response, 'url', {
          value: hop.urlObj.toString(),
          configurable: true,
        });
      } catch {}
      return response;
    }

    throw new SafeFetchError('REDIRECT_BLOCKED', `Exceeded maximum of ${maxRedirects} redirects.`, 502);
  } catch (err: any) {
    if (err instanceof SafeFetchError) throw err;
    if (timedOut || err?.name === 'AbortError') {
      throw new SafeFetchError('TIMEOUT', `Request timed out after ${timeoutMs}ms`, 504);
    }
    throw new SafeFetchError('NETWORK_ERROR', sanitizeSnippet(err?.message, 'Outbound fetch failed'), 502);
  } finally {
    clearTimeout(timeoutHandle);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
