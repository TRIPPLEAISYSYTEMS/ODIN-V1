/* ODIN PWA Widget Service Worker Extension (Windows 11 & Edge Widgets + Snapshot Cache) */

const ODIN_WIDGET_CACHE = 'odin-widget-data-v1';
const ODIN_WIDGET_CACHE_KEY = '/odin-widget-snapshot';
const ODIN_WIDGET_TAG = 'odin-live-desk';

async function readCachedWidgetSnapshot() {
  try {
    const cache = await caches.open(ODIN_WIDGET_CACHE);
    const match = await cache.match(ODIN_WIDGET_CACHE_KEY);
    if (!match) return null;
    return await match.json();
  } catch {
    return null;
  }
}

async function renderOdinWidgetByTag(tag) {
  if (!self.widgets) return;
  try {
    const widget = await self.widgets.getByTag(tag);
    if (!widget) return;

    let templateText = '';
    try {
      const tplUrl = new URL('widgets/odin-card-template.json', self.registration.scope).href;
      const tplRes = await fetch(tplUrl);
      if (tplRes.ok) templateText = await tplRes.text();
    } catch {}

    const cachedData = (await readCachedWidgetSnapshot()) || {
      accountName: 'ODIN Terminal',
      updatedAtLabel: 'Waiting for sync',
      activeKillZone: 'Open ODIN to sync widget',
      killZoneWindow: 'Settings → Widgets',
    };

    const payload = {
      ...(templateText ? { template: templateText } : {}),
      data: JSON.stringify(cachedData),
    };

    await self.widgets.updateByTag(tag, payload);
  } catch {
    // Widget API unavailable or not yet installed
  }
}

self.addEventListener('widgetinstall', (event) => {
  event.waitUntil(
    (async () => {
      const tag = event?.widget?.definition?.tag || ODIN_WIDGET_TAG;
      await renderOdinWidgetByTag(tag);
    })()
  );
});

self.addEventListener('widgetuninstall', (event) => {
  event.waitUntil(Promise.resolve());
});

self.addEventListener('widgetclick', (event) => {
  const action = event?.action || '';
  if (action === 'odin_refresh') {
    event.waitUntil(renderOdinWidgetByTag(ODIN_WIDGET_TAG));
    return;
  }
  const targetUrl = new URL(
    action === 'quick_log' ? '?action=new-trade' : '?mode=widget',
    self.registration.scope
  ).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener('message', (event) => {
  const msg = event?.data;
  if (!msg || msg.type !== 'ODIN_WIDGET_UPDATE') return;
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(ODIN_WIDGET_CACHE);
        const body = JSON.stringify(msg.payload || {});
        await cache.put(
          ODIN_WIDGET_CACHE_KEY,
          new Response(body, { headers: { 'Content-Type': 'application/json' } })
        );
      } catch {}
      await renderOdinWidgetByTag(ODIN_WIDGET_TAG);
    })()
  );
});
