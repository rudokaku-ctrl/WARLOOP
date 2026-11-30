'use strict';

const cachePrefix = 'warloop-training-';
const version = '30';
const scope = self.registration.scope;
const shell = [
  'index.html', 'manifest.webmanifest', 'icons/warloop-192.png', 'icons/warloop-512.png', 'src/style.css',
  ...['config', 'field', 'progression', 'enemies', 'combat', 'cpu', 'terrain', 'world', 'renderer', 'character', 'enemy-models', 'scene', 'magic', 'enemy-combat', 'enemy-effects', 'magic-effects', 'input', 'desktop', 'layout', 'display', 'main'].map(name => `src/${name}.js`),
];
const entry = new URL('index.html', scope).href;
const assets = new Set(shell.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cachePrefix + version).then(cache =>
    cache.addAll([...assets].map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(cachePrefix) && key !== cachePrefix + version)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  url.search = '';
  const page = request.mode === 'navigate' && (url.href === scope || url.href === entry);
  if (request.method !== 'GET' || (!page && !assets.has(url.href))) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request, page ? { cache: 'no-cache' } : undefined);
      if (response.ok || response.status < 500) return response;
    } catch {
      // The installed game can load from the saved files without a connection.
    }
    const cache = await caches.open(cachePrefix + version);
    return await cache.match(page ? entry : url.href) || Response.error();
  })());
});
