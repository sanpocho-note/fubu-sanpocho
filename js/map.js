// 地図(Leaflet)。地図を開いた時だけ読み込む。日本は国土地理院、海外はOpenStreetMap。どちらもAPIキー不要。
import { esc } from './util.js';
const V = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet'; let loading;
function load() {
  return loading ??= new Promise((ok, ng) => {
    const c = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: V + '.css', integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=', crossOrigin: '' });
    const s = Object.assign(document.createElement('script'), { src: V + '.js', integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=', crossOrigin: '' });
    s.onload = () => ok(window.L); s.onerror = () => { loading = null; ng(new Error('地図を読み込めませんでした。通信環境を確認してください')); }; document.head.append(c, s);
  });
}
export async function drawMap(el, spots, { origin, recordOf, markOf, world = false, focus = null } = {}) {
  let L; try { L = await load(); } catch (e) { el.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
  if (!el.isConnected) return;
  const map = L.map(el, { zoomControl: false }); L.control.zoom({ position: 'topright' }).addTo(map);
  if (world) L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  else L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>' }).addTo(map);
  const pts = [];
  for (const s of spots) {
    if (s.lat == null) continue; const st = recordOf(s.id)?.status || 'none', ll = [s.lat, s.lng]; pts.push(ll);
    L.marker(ll, { title: s.name, alt: s.name, icon: L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17], html: `<span class="pin ${st === 'visited' ? 'v' : ['wish', 'planned', 'booked'].includes(st) ? 'w' : ''}">${esc(markOf(s))}</span>` }) })
      .bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.city)}${s.locationApprox ? '(位置は概算)' : ''}<br><a href="#/spot/${encodeURIComponent(s.id)}">詳しく見る</a>`).addTo(map);
  }
  if (origin) L.circleMarker([origin.lat, origin.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#1f5fbf', fillOpacity: 1 }).bindTooltip(esc(origin.name)).addTo(map);
  const near = (focus || []).filter(s => s.lat != null).map(s => [s.lat, s.lng]);
  if (pts.length) map.fitBounds(near.length ? near : pts, { padding: [36, 36], maxZoom: 15 }); else map.setView([34.95, 137.08], 10);
  return map;
}
