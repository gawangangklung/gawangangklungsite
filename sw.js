const CACHE_NAME = 'abimantra-v36';
const ASSETS = [
  './',
  './index.html',
  './notasiangka.html',
  './midi-import.js',
  './vendor/midi-parser.js',
  './manifest.json',
  './icon.jpg',
  './vendor/tailwind.css',
  './vendor/fonts.css',
  './vendor/fonts/CormorantGaramond.ttf',
  './vendor/fonts/Inter.ttf',
  './vendor/fonts/JetBrainsMono.ttf',
  './vendor/Tone.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith('abimantra-v') && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(event.request).then((response) => response || fetch(event.request));
    })
  );
});
