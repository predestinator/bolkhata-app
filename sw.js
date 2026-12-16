// Offline cache. The app shell is cache-first (it must open with no network at a shop counter); a new version
// ships by bumping C. Navigations fall back to the cached home screen. API calls always go to the network.
const C = 'bolkhata-v6-3';
const SHELL = ['./', 'khata', 'home.html', 'home.css', 'studio.html', 'studio.css', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'src/home.js', 'src/studio.js', 'src/screen.js', 'src/blocks.js', 'src/render.js',
  'src/app.js', 'src/board.js', 'src/session.js', 'src/priors.js', 'src/commands.js', 'src/parser.js', 'src/lexicon.js', 'src/numbers.js', 'src/translit.js', 'src/ledger.js', 'src/categories.js',
  'src/calendar.js', 'src/i18n.js', 'src/icons.js', 'src/stt.js', 'src/deal.js', 'src/cash.js', 'src/ondevice.js', 'src/ai.js', 'src/store.js',
  'src/photos.js', 'src/ui.js', 'src/stage.js', 'src/views.js', 'src/voice.js', 'src/sound.js', 'src/morph.js', 'src/onboard.js', 'src/langs.js',
  'src/live.js', 'src/orders.js', 'src/menu.js', 'src/suggest.js', 'src/langpolicy.js', 'src/demo.js', 'src/understand.js', 'src/whatsapp.js', 'src/upi.js',
  'src/split.js', 'src/ask.js', 'src/context.js', 'src/parse.js'];
// The customers' pay page, which reminders link to as /pay. Not part of the shop's app, so it is cached on a
// best-effort basis: a server that does not serve it must not stop the app shell from installing.
const PAY = ['pay.html', 'src/pay.js', 'src/qr.js'];
const PAY_PATH = new URL('pay', location).pathname;
// The competition deck is not part of the app: always from the network, so an updated deck shows at once.
const DECK_PATH = new URL('deck', location).pathname;
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL).then(() => Promise.allSettled(PAY.map((p) => c.add(p))))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || u.pathname.endsWith('/healthz') || u.pathname.startsWith(DECK_PATH) || u.pathname === '/') return; // '/' is the home screen, always from the network
  const pay = u.pathname === PAY_PATH; // /pay?pa=… is pay.html with the payment in its query
  e.respondWith((async () => {
    const hit = await caches.match(pay ? 'pay.html' : e.request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(C).then((c) => c.put(pay ? 'pay.html' : e.request, copy)); }
      return res;
    } catch (err) {
      if (e.request.mode === 'navigate' && !pay) return (await caches.match('home.html')) || Response.error();
      throw err;
    }
  })());
});
