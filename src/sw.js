// Service Worker (T-16, AC-15.1): sve datoteke aplikacije se keširaju pri instalaciji, pa aplikacija
// radi offline posle prvog učitavanja. Podaci nisu ovde: oni su u IndexedDB-u i SW ih ne dira.
// Spisak i verziju piše `npm run sw:update`; unit test proverava da su ažurni.

// <precache>
const CACHE_VERSION = '6b0aa9f1375f';
const PRECACHE = [
  './',
  'core/app.js',
  'core/backup.js',
  'core/calc.js',
  'core/calendar.js',
  'core/dashboard.js',
  'core/date.js',
  'core/entries.js',
  'core/export.js',
  'core/importCsv.js',
  'core/leave.js',
  'core/money.js',
  'core/monthCalendar.js',
  'core/rules.js',
  'core/time.js',
  'core/xlsx.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'index.html',
  'main.js',
  'manifest.webmanifest',
  'storage/db.js',
  'storage/repo.js',
  'styles.css',
  'ui/app.js',
  'ui/calendarView.js',
  'ui/clock.js',
  'ui/components.js',
  'ui/data.js',
  'ui/dom.js',
  'ui/entryForm.js',
  'ui/files.js',
  'ui/home.js',
  'ui/messages.js',
  'ui/overview.js',
  'ui/pwa.js',
  'ui/settings.js',
];
// </precache>

const CACHE = `mrv-${CACHE_VERSION}`;

self.addEventListener('install', (event) => {
  // Nova verzija čeka dok korisnik ne potvrdi „Osveži“ (bez prekida unosa u toku)
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('mrv-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// Samo GET sa istog sajta: prvo keš, pa mreža. Navigacija (i #/… adrese) vraća index.html.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const index = await cache.match('./');
      if (index) return index;
    }
    return fetch(req);
  })());
});
