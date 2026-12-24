// 共通の小道具。DOMに依存しない関数はtests/から検証する。
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
// crypto.randomUUID はLANのhttpでは使えないため自前で生成する
export const uid = () => { const a = crypto.getRandomValues(new Uint8Array(12)); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };
const p2 = n => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const jpDate = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? `${+m[1]}年${+m[2]}月${+m[3]}日` : '日付なし'; };
export const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, ' ').trim();

export function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export const fmtKm = k => k == null ? '' : k < 1 ? `約${Math.max(10, Math.round(k * 100) * 10)}m` : k < 100 ? `約${k.toFixed(1)}km` : `約${Math.round(k).toLocaleString()}km`;

const PERIODS = [[592, '古代以前'], [710, '飛鳥時代'], [794, '奈良時代'], [1185, '平安時代'], [1333, '鎌倉時代'], [1573, '室町・戦国時代'], [1603, '安土桃山時代'], [1868, '江戸時代'], [1912, '明治時代'], [1926, '大正時代'], [1989, '昭和時代'], [2019, '平成'], [Infinity, '令和']];
export function periodOf(year, country = 'JP') {
  if (year == null) return '年代不詳';
  if (country !== 'JP') return year < 0 ? '紀元前' : `${Math.floor((year - 1) / 100) + 1}世紀`;
  return PERIODS.find(p => year < p[0])[1];
}

export function filterSpots(spots, f, recordOf) {
  const words = norm(f.q).split(' ').filter(Boolean);
  return spots.filter(s => {
    if (f.scope === 'jp' && s.country !== 'JP') return false;
    if (f.scope === 'world' && s.country === 'JP') return false;
    if (f.pref && (s.country === 'JP' ? s.pref : s.country) !== f.pref) return false;
    if (f.city && s.city !== f.city) return false;
    if (f.cats?.length && !f.cats.includes(s.category)) return false;
    if (f.fee && (s.visit?.feeType || 'unknown') !== f.fee) return false;
    if (f.walk && !(s.station?.minutes <= +f.walk)) return false;
    if (f.status) {
      const st = recordOf(s.id)?.status || 'none';
      if (f.status === 'visited' ? st !== 'visited' : f.status === 'unvisited' ? st === 'visited' : !['wish', 'planned', 'booked'].includes(st)) return false;
    }
    if (!words.length) return true;
    s._hay ??= norm([s.name, s.kana, s.pref, s.city, s.address, s.access, s.station?.name, s.summary, s.catName, s.era?.label, ...(s.people || []), ...(s.highlights || []), ...(s.history || []).map(h => h.text)].join(' '));
    const r = recordOf(s.id), hay = s._hay + ' ' + norm([r?.note, r?.learned].join(' '));
    return words.every(w => hay.includes(w));
  });
}
export function sortSpots(list, sort, origin, cityOrder = []) {
  const a = [...list], ci = c => { const i = cityOrder.indexOf(c); return i < 0 ? 999 : i; };
  if (sort === 'near' && origin) return a.sort((x, y) => (distanceKm(origin, x) ?? 1e9) - (distanceKm(origin, y) ?? 1e9));
  if (sort === 'old' || sort === 'new') {
    const d = sort === 'old' ? 1 : -1;
    return a.sort((x, y) => { const p = x.era?.year, q = y.era?.year; return p == null ? (q == null ? 0 : 1) : q == null ? -1 : (p - q) * d; });
  }
  if (sort === 'walk') return a.sort((x, y) => (x.station?.minutes ?? 1e9) - (y.station?.minutes ?? 1e9));
  if (sort === 'name') return a.sort((x, y) => (x.kana || x.name).localeCompare(y.kana || y.name, 'ja'));
  return a.sort((x, y) => ci(x.city) - ci(y.city) || x.city.localeCompare(y.city, 'ja'));
}
export const mapLinks = s => {
  const ll = `${s.lat},${s.lng}`, has = s.lat != null, text = encodeURIComponent(`${s.name} ${s.address || s.city || ''}`), precise = has && !s.locationApprox, dest = precise ? ll : text;
  return {
    walk: s.station?.lat != null ? `https://www.google.com/maps/dir/?api=1&origin=${s.station.lat},${s.station.lng}&destination=${dest}&travelmode=walking` : '',
    apple: `https://maps.apple.com/?q=${encodeURIComponent(s.name)}${has ? `&ll=${ll}` : ''}`, appleDir: `https://maps.apple.com/?daddr=${dest}`,
    google: `https://www.google.com/maps/search/?api=1&query=${text}`, googleDir: `https://www.google.com/maps/dir/?api=1&destination=${dest}`
  };
};
// 取り込み時の併合。同じキーなら updatedAt が新しい方を残す(手元の記録は消さない)
export function mergeRows(local, incoming, key) {
  const m = new Map(local.map(r => [r[key], r])), put = [];
  for (const r of incoming) { const l = m.get(r[key]); if (!l || (r.updatedAt || '') > (l.updatedAt || '')) put.push(r); }
  return put;
}
