// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  fetchNewsWire,
  resetNewsWireCacheForTests,
  stripHtmlAndDecode,
} from '../newsWireClient';

describe('newsWireClient static hosting fallback', () => {
  beforeEach(() => {
    resetNewsWireCacheForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sanitizes HTML tags and decodes XML/hex entities cleanly', () => {
    expect(stripHtmlAndDecode('<![CDATA[<b>Fed &amp; ECB</b> hold rates &#x2014; steady]]>')).toBe(
      'Fed & ECB hold rates — steady'
    );
  });

  it('falls back to api.rss2json.com when /api/news/wire returns a static-host HTML 404', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes('/api/news/wire')) {
        return new Response('<!doctype html><html><body>404 Not Found</body></html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (url.startsWith('https://api.rss2json.com/v1/api.json?rss_url=')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            feed: { title: 'Macro Wire' },
            items: [
              {
                title: 'Gold hits record high ahead of Fed CPI decision - Reuters',
                pubDate: '2026-12-18 16:00:00',
                link: 'https://example.com/gold-cpi',
                description: '<p>Bullion rallied on lower Treasury yields.</p>',
              },
              {
                title: 'Unsafe javascript link test',
                pubDate: '2026-12-18 15:00:00',
                link: 'javascript:alert(1)',
                description: 'Ignored unsafe URL.',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchNewsWire([{ name: 'FX Desk', url: 'https://feeds.example.com/fx.xml' }]);
    expect(first.source).toBe('rss2json');
    expect(first.items).toHaveLength(2);
    expect(first.items[0].title).toBe('Gold hits record high ahead of Fed CPI decision');
    expect(first.items[0].publisher).toBe('Reuters');
    expect(first.items[0].impact).toBe('HIGH');
    expect(first.items[0].affectedAssets).toContain('XAU/USD');
    expect(first.items[0].url).toBe('https://example.com/gold-cpi');
    expect(first.items[0].publishedAt).toBe('2026-12-18T16:00:00.000Z');
    expect(first.items[1].url).toBe('');

    // Cached on repeat non-forced call
    const callsBefore = fetchMock.mock.calls.filter((c) => String(c[0]).includes('rss2json.com')).length;
    const second = await fetchNewsWire([{ name: 'FX Desk', url: 'https://feeds.example.com/fx.xml' }]);
    const callsAfter = fetchMock.mock.calls.filter((c) => String(c[0]).includes('rss2json.com')).length;
    expect(second.source).toBe('rss2json');
    expect(callsAfter).toBe(callsBefore);

    // Forced refresh bypasses cache
    await fetchNewsWire([{ name: 'FX Desk', url: 'https://feeds.example.com/fx.xml' }], { forceRefresh: true });
    const callsAfterForce = fetchMock.mock.calls.filter((c) => String(c[0]).includes('rss2json.com')).length;
    expect(callsAfterForce).toBe(callsBefore + 1);
  });

  it('propagates real JSON backend errors without falling back to rss2json', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes('/api/news/wire')) {
        return new Response(JSON.stringify({ error: 'Public RSS wire temporarily unreachable.' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error('Should not hit rss2json on real backend 502');
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchNewsWire()).rejects.toThrow('Public RSS wire temporarily unreachable.');
  });
});
