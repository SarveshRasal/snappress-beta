/* SnapPress offline editor shell. No image data or user projects are cached. */
'use strict';
const SCOPE = self.registration.scope;
const CACHE_PREFIX = 'snappress-shell:' + SCOPE + ':';
const CACHE = CACHE_PREFIX + 'v2.2.1-beta.1';
const ASSETS = [
  './','./index.html','./manifest.webmanifest','./assets/favicon.svg','./assets/icon-192.png','./assets/icon-512.png',
  './styles/tokens.css','./styles/layout.css','./styles/components.css','./styles/extras.css','./styles/composition.css','./styles/creative-assets.css',
  './vendor/jszip-loader.js','./js/presets.js','./js/state.js','./js/renderer.js',
  './js/optimizer.js','./js/batch.js','./js/ui.js','./js/annotations.js','./js/composition.js','./js/creative-assets.js','./js/composition-ui.js','./js/projects.js','./js/app.js'
];
const SHELL_URLS = ASSETS.map(path => new URL(path, SCOPE).href);
const EDITOR_PATHS = [new URL('./',SCOPE).pathname, new URL('./index.html',SCOPE).pathname];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // Cache Storage is origin-wide: don't delete another Pages project's caches.
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if(url.origin !== new URL(SCOPE).origin) return;
  if(e.request.mode === 'navigate' && EDITOR_PATHS.includes(url.pathname)){
    e.respondWith(caches.open(CACHE).then(cache => cache.match(new URL('./index.html',SCOPE).href).then(hit => hit || fetch(e.request))));
  } else if(SHELL_URLS.includes(url.href)){
    e.respondWith(caches.open(CACHE).then(cache => cache.match(e.request).then(hit => hit || fetch(e.request))));
  }
});
