// オフライン対応。アプリ本体は通信優先・圏外なら控え、写真と地図は一度見たものを控えから出す。
// 個人の記録はIndexedDBにあり、このファイルは触れない。
const SHELL = 'sanpocho-shell-v2', MEDIA = 'sanpocho-media-v1', MAX = 700;
const FILES = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/store.js', 'js/util.js', 'js/map.js', 'js/fubuos.js', 'manifest.webmanifest', 'icons/icon.svg', 'data/config.json', 'data/spots/aichi.json', 'data/spots/japan.json', 'data/spots/world.json'];
const HOSTS = /(^|\.)wikimedia\.org$|^cyberjapandata\.gsi\.go\.jp$|^unpkg\.com$/;
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => (x.startsWith('sanpocho-') || /^(shell|media)-v1$/.test(x)) && x !== SHELL && x !== MEDIA).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// MacBookがスリープ中だと接続が切れずに待たされるため、2.5秒で控えに切り替える。
// 一度待たされたら30秒間は控えを即座に返し、届いた新しい版は次回のために保存する。
const WAIT = 2500, PAUSE = 30000; let slowUntil = 0;
async function shell(e) {
  const net = fetch(e.request).then(async r => { slowUntil = 0; if (r.ok) { const k = r.clone(); await (await caches.open(SHELL)).put(e.request, k); } return r; });
  e.waitUntil(net.catch(() => {}));
  const hit = await caches.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? await caches.match('index.html') : null);
  if (!hit) return net;
  if (Date.now() < slowUntil) return hit;
  let timer; const late = new Promise(ok => { timer = setTimeout(() => { slowUntil = Date.now() + PAUSE; ok(hit); }, WAIT); });
  return Promise.race([net.catch(() => hit), late]).finally(() => clearTimeout(timer));
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) e.respondWith(shell(e));
  else if (HOSTS.test(u.hostname)) e.respondWith(caches.open(MEDIA).then(async c => { const h = await c.match(e.request.url); if (h) return h; const r = await fetch(e.request); if (r.ok && r.type === 'cors') { const k = r.clone(); e.waitUntil(c.put(e.request.url, k).then(async () => { const keys = await c.keys(); for (const x of keys.slice(0, Math.max(0, keys.length - MAX))) await c.delete(x); })); } return r; }));
});
