// アプリのファイルを端末に置き、オフラインでも開けるようにする。
// ファイルを変えて公開するときは、CACHEの番号を上げる。
const PREFIX = 'memo-app-';
const CACHE = `${PREFIX}0edfff40`;
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/auth.js',
  './js/backup.js',
  './js/drive.js',
  './js/memo.js',
  './js/merge.js',
  './js/rescue.js',
  './js/saver.js',
  './js/store.js',
  './js/sync.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  const requests = FILES.map(file => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE)
    .then(cache => cache.match(request, { ignoreSearch: true }))
    .then(hit => hit ?? fetch(request)));
});
