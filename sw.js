/* Oflayn ishlash: ilova fayllari telefonda saqlanadi. Yangi versiya chiqsa avtomatik yangilanadi. */
const VERSION = '1b92cd8e9ad1';
const ASSETS = ["./","./apple-touch-icon.png","./assets/big-shoulders-display-latin-800-normal-CI0lhnTM.woff","./assets/big-shoulders-display-latin-800-normal-DDUD9Xuh.woff2","./assets/big-shoulders-display-latin-ext-800-normal-BQnXNQRw.woff","./assets/big-shoulders-display-latin-ext-800-normal-fpv_pHPA.woff2","./assets/big-shoulders-stencil-display-latin-800-normal-COi9-ISJ.woff","./assets/big-shoulders-stencil-display-latin-800-normal-DldhClEd.woff2","./assets/fb-D0DC5n_s.js","./assets/firebase-BHSVZ_wA.js","./assets/golos-text-latin-400-normal-Coi1FYaD.woff2","./assets/golos-text-latin-400-normal-DOuJOmdK.woff","./assets/golos-text-latin-500-normal-BQo4s7Kn.woff","./assets/golos-text-latin-500-normal-BznAvurO.woff2","./assets/golos-text-latin-600-normal-B_o32mE8.woff","./assets/golos-text-latin-600-normal-Bhk8uV1U.woff2","./assets/golos-text-latin-700-normal-CxmN_Nfd.woff2","./assets/golos-text-latin-700-normal-DAuVRgMH.woff","./assets/golos-text-latin-ext-400-normal-BXgyX_iE.woff","./assets/golos-text-latin-ext-400-normal-BjKcJWKY.woff2","./assets/golos-text-latin-ext-600-normal-C6iohuVX.woff","./assets/golos-text-latin-ext-600-normal-DLLCs_GQ.woff2","./assets/index-bNlEXX0-.js","./assets/style-FBP232ec.css","./icon-192.png","./icon-512.png","./icon-maskable.png","./index.html","./manifest.webmanifest"];
const CACHE = 'torets-' + VERSION;
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('torets-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Firebase va boshqa serverlar keshlanmaydi
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html')) {
    // sahifa: avval tarmoq, internet bo‘lmasa keshdan
    e.respondWith(fetch(req).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put('./index.html', cp)); return r; }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok && url.pathname.includes('/assets/')) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } return r; })));
});
