import { DEFAULT_PUBLIC_NEWS_FEEDS, PublicNewsFeedDefault } from './config/defaults';
import { getAuthHeadersAsync } from './aiClient';
import { isMissingBackendResponse, resolveBackendApiUrl } from './marketData/clientMarketRouter';

export interface WireNewsItem {
  id: string;
  title: string;
  summary: string;
  publisher: string;
  url: string;
  publishedAt: string;
  impact: 'HIGH' | 'MEDIUM';
  affectedAssets: string[];
}

export interface FetchNewsWireResult {
  items: WireNewsItem[];
  source: 'backend' | 'rss2json';
  updatedAt: string;
}

const RSS2JSON_ENDPOINT = 'https://api.rss2json.com/v1/api.json?rss_url=';
const FALLBACK_CACHE_TTL_MS = 3 * 60_000;

let fallbackCache: { key: string; fetchedAt: number; items: WireNewsItem[]; updatedAt: string } | null = null;

export function resetNewsWireCacheForTests(): void {
  fallbackCache = null;
}

export function stripHtmlAndDecode(raw: string): string {
  return String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferAssetsFromHeadline(text: string): string[] {
  const lower = text.toLowerCase();
  const assets: string[] = [];
  if (/\bgold\b|xau|bullion/.test(lower)) assets.push('XAU/USD');
  if (/\bsilver\b|xag/.test(lower)) assets.push('XAG/USD');
  if (/eur\/usd|\beuro\b|\becb\b|eurozone/.test(lower)) assets.push('EUR/USD');
  if (/gbp\/usd|\bpound\b|\bsterling\b|\bboe\b|bank of england/.test(lower)) assets.push('GBP/USD');
  if (/usd\/jpy|\byen\b|\bboj\b|bank of japan/.test(lower)) assets.push('USD/JPY');
  if (/usd\/cad|loonie|bank of canada/.test(lower)) assets.push('USD/CAD');
  if (/aud\/usd|aussie|\brba\b/.test(lower)) assets.push('AUD/USD');
  if (
    /\bfed\b|fomc|powell|dollar|\bdxy\b|treasury|nonfarm|payroll|\bcpi\b|u\.s\./.test(lower) &&
    !assets.includes('EUR/USD')
  ) {
    assets.push('EUR/USD');
  }
  return Array.from(new Set(assets));
}

export function inferImpactFromHeadline(text: string): 'HIGH' | 'MEDIUM' {
  const lower = text.toLowerCase();
  if (
    /\bfed\b|fomc|interest rate|rate cut|rate hike|\bcpi\b|inflation|payroll|nonfarm|\bgdp\b|\becb\b|\bboe\b|\bboj\b|recession|tariff|central bank|gold.*record|powell|lagarde/.test(
      lower
    )
  ) {
    return 'HIGH';
  }
  return 'MEDIUM';
}

function normalizeRss2JsonDate(raw?: string): string {
  const value = String(raw || '').trim();
  if (!value) return new Date().toISOString();
  // rss2json returns "YYYY-MM-DD HH:mm:ss" in UTC without timezone suffix
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function normalizeValidFeeds(configuredFeeds?: Array<{ name?: string; url?: string }>): PublicNewsFeedDefault[] {
  if (Array.isArray(configuredFeeds) && configuredFeeds.length > 0) {
    const valid = configuredFeeds
      .filter((f) => typeof f?.url === 'string' && f.url.trim().startsWith('https://'))
      .slice(0, 10)
      .map((f) => ({
        name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : 'Custom RSS Feed',
        url: f.url!.trim(),
      }));
    if (valid.length > 0) return valid;
  }
  return DEFAULT_PUBLIC_NEWS_FEEDS;
}

export async function fetchNewsWireViaRss2Json(
  feeds: PublicNewsFeedDefault[],
  options: { forceRefresh?: boolean } = {}
): Promise<FetchNewsWireResult> {
  const cacheKey = feeds.map((f) => f.url).join('|');
  const now = Date.now();
  if (
    !options.forceRefresh &&
    fallbackCache &&
    fallbackCache.key === cacheKey &&
    now - fallbackCache.fetchedAt < FALLBACK_CACHE_TTL_MS
  ) {
    return {
      items: fallbackCache.items,
      source: 'rss2json',
      updatedAt: fallbackCache.updatedAt,
    };
  }

  const results = await Promise.allSettled(
    feeds.map(async (feed) => {
      const targetUrl = `${RSS2JSON_ENDPOINT}${encodeURIComponent(feed.url)}`;
      const resp = await fetch(targetUrl);
      if (!resp.ok) {
        throw new Error(`RSS proxy HTTP ${resp.status}`);
      }
      const json = await resp.json();
      if (json?.status !== 'ok' || !Array.isArray(json?.items)) {
        throw new Error(json?.message || 'RSS proxy returned invalid feed payload.');
      }

      return json.items.slice(0, 15).map((entry: any) => {
        let rawTitle = stripHtmlAndDecode(entry?.title || '');
        let publisher = stripHtmlAndDecode(json?.feed?.title || '') || feed.name;

        // Google News RSS titles append " - Publisher"
        if (rawTitle.includes(' - ')) {
          const lastDash = rawTitle.lastIndexOf(' - ');
          if (lastDash > 10) {
            publisher = rawTitle.slice(lastDash + 3).trim() || feed.name;
            rawTitle = rawTitle.slice(0, lastDash).trim();
          }
        }
        // Prefer configured feed label when feed title is generic/long
        if (!rawTitle || publisher.includes(' - Google News')) {
          publisher = feed.name;
        }

        const rawLink = typeof entry?.link === 'string' ? entry.link.trim() : '';
        const url = /^https?:\/\//i.test(rawLink) ? rawLink : '';
        const rawDesc = stripHtmlAndDecode(entry?.description || entry?.content || '');
        const summary = rawDesc && rawDesc !== rawTitle ? rawDesc : '';
        const combinedText = `${rawTitle} ${summary}`;

        return {
          title: rawTitle,
          summary,
          publisher,
          url,
          publishedAt: normalizeRss2JsonDate(entry?.pubDate),
          impact: inferImpactFromHeadline(combinedText),
          affectedAssets: inferAssetsFromHeadline(combinedText),
        };
      });
    })
  );

  const seenTitles = new Set<string>();
  const collected: WireNewsItem[] = [];

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      if (!item.title) continue;
      const normKey = item.title.toLowerCase();
      if (seenTitles.has(normKey)) continue;
      seenTitles.add(normKey);
      const idSlug = normKey.replace(/[^a-z0-9]+/g, '-').slice(0, 18);
      collected.push({
        id: `wire-rss-${collected.length + 1}-${idSlug}`,
        ...item,
      });
    }
  }

  if (collected.length === 0) {
    throw new Error('Unable to load live headlines from public RSS feeds right now. Please try again shortly.');
  }

  collected.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const capped = collected.slice(0, 40);
  const updatedAt = new Date().toISOString();

  fallbackCache = {
    key: cacheKey,
    fetchedAt: now,
    items: capped,
    updatedAt,
  };

  return {
    items: capped,
    source: 'rss2json',
    updatedAt,
  };
}

/**
 * Fetches live financial news headlines from the Express backend `/api/news/wire`
 * when available (subpath-safe), and automatically falls back to public
 * RSS-to-JSON conversion on static hosts (such as GitHub Pages) that return a
 * non-JSON 404 for `/api/*`.
 */
export async function fetchNewsWire(
  configuredFeeds?: Array<{ name?: string; url?: string }>,
  options: { forceRefresh?: boolean } = {}
): Promise<FetchNewsWireResult> {
  const authHeaders = await getAuthHeadersAsync();
  const headers: Record<string, string> = { ...authHeaders };
  const validCustomFeeds =
    Array.isArray(configuredFeeds) && configuredFeeds.length > 0
      ? configuredFeeds
          .filter((f) => typeof f?.url === 'string' && f.url.trim().startsWith('https://'))
          .slice(0, 10)
          .map((f) => ({
            name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : 'Custom RSS Feed',
            url: f.url!.trim(),
          }))
      : [];

  if (validCustomFeeds.length > 0) {
    headers['x-news-feeds'] = JSON.stringify(validCustomFeeds);
  }

  const res = await fetch(resolveBackendApiUrl('/api/news/wire'), { headers });
  const data = await res.json().catch(() => ({}));

  if (isMissingBackendResponse(res, data)) {
    const feeds = normalizeValidFeeds(configuredFeeds);
    return fetchNewsWireViaRss2Json(feeds, options);
  }

  if (!res.ok) {
    throw new Error(data?.error || `News stream error (HTTP ${res.status})`);
  }

  return {
    items: Array.isArray(data?.items) ? (data.items as WireNewsItem[]) : [],
    source: 'backend',
    updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
  };
}
