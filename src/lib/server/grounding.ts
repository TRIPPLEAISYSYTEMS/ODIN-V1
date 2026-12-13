import { safeFetch } from './safeFetch.js';

export interface GroundingSourceChunk {
  uri: string;
  title?: string;
  domain?: string;
}

export interface RedirectResolverDeps {
  fetchFn?: typeof fetch;
  lookupFn?: (hostname: string) => Promise<string[]>;
  maxHops?: number;
}

export interface RedirectResolutionResult {
  resolvedUri: string | null;
  blockedReason?: string;
  hops: number;
}

const KNOWN_REDIRECTOR_HOSTS = new Set(['vertexaisearch.cloud.google.com']);

export function stripWww(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

export function extractDomainCandidates(text?: string): string[] {
  if (!text) return [];
  const matches = text.toLowerCase().match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/g) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    const cleaned = stripWww(m);
    if (!KNOWN_REDIRECTOR_HOSTS.has(cleaned) && cleaned.includes('.')) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique);
}

export function isHostMatch(itemHost: string, candidateHost: string): boolean {
  const cleanItem = stripWww(itemHost);
  const cleanCand = stripWww(candidateHost);
  if (!cleanItem || !cleanCand || !cleanCand.includes('.')) return false;
  return cleanItem === cleanCand || cleanItem.endsWith(`.${cleanCand}`);
}

export async function resolveRedirectSafely(
  startUri: string,
  deps: RedirectResolverDeps = {}
): Promise<RedirectResolutionResult> {
  const maxHops = Math.min(3, Math.max(0, deps.maxHops ?? 3));

  try {
    const response = await safeFetch(
      startUri,
      { method: 'HEAD' },
      {
        timeoutMs: 3000,
        maxBytes: 256 * 1024,
        maxRedirects: maxHops,
        allowedPorts: [443],
        allowHttpLoopback: false,
        lookupFn: deps.lookupFn,
        fetchImpl: deps.fetchFn,
      }
    );

    const resolvedUri = response.url || startUri;
    return { resolvedUri, hops: 0 };
  } catch (err: any) {
    return {
      resolvedUri: null,
      blockedReason: err?.message || 'Safe redirect resolution failed',
      hops: 0,
    };
  }
}

export async function verifyNewsItemAgainstGrounding(
  itemUrl: string,
  groundingSources: GroundingSourceChunk[],
  deps: RedirectResolverDeps = {},
  resolvedUriCache: Map<string, string | null> = new Map()
): Promise<{ verified: boolean; matchedUri?: string }> {
  if (!itemUrl || groundingSources.length === 0) {
    return { verified: false };
  }

  let parsedItem: URL;
  try {
    parsedItem = new URL(itemUrl);
  } catch {
    return { verified: false };
  }
  if (parsedItem.protocol !== 'https:' && parsedItem.protocol !== 'http:') {
    return { verified: false };
  }
  const itemHost = stripWww(parsedItem.hostname);
  if (!itemHost) return { verified: false };

  for (const chunk of groundingSources) {
    // 1. Direct chunk domain or domain extracted from chunk title (e.g., "reuters.com")
    const candidates = [
      ...extractDomainCandidates(chunk.domain),
      ...extractDomainCandidates(chunk.title),
    ];
    for (const candidate of candidates) {
      if (isHostMatch(itemHost, candidate)) {
        return { verified: true, matchedUri: chunk.uri };
      }
    }

    // 2. Direct chunk URI host (when not a known redirector)
    try {
      const chunkUrl = new URL(chunk.uri);
      const chunkHost = stripWww(chunkUrl.hostname);
      if (!KNOWN_REDIRECTOR_HOSTS.has(chunkHost) && isHostMatch(itemHost, chunkHost)) {
        return { verified: true, matchedUri: chunk.uri };
      }
    } catch {
      continue;
    }

    // 3. Safe HEAD redirect resolution (HTTPS only, <= 3 hops, private-address & DNS rebinding guarded)
    if (!resolvedUriCache.has(chunk.uri)) {
      const resolved = await resolveRedirectSafely(chunk.uri, deps);
      resolvedUriCache.set(chunk.uri, resolved.resolvedUri);
    }
    const finalUri = resolvedUriCache.get(chunk.uri);
    if (finalUri) {
      try {
        const finalHost = stripWww(new URL(finalUri).hostname);
        if (isHostMatch(itemHost, finalHost)) {
          return { verified: true, matchedUri: finalUri };
        }
      } catch {}
    }
  }

  return { verified: false };
}
