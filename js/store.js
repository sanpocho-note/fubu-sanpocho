// 個人データの保存層(IndexedDB)。画面側はこのモジュールだけを通して読み書きする。
import { uid, mergeRows, isoDate } from './util.js';
export const STORES = { records: 'spotId', visits: 'id', photos: 'id', customSpots: 'id', albums: 'id', settings: 'key' };
export const FORMAT = 'fubu-sanpocho-backup', VERSION = 1;
const DB = 'fubu-sanpocho'; let db;
const wait = r => new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
const done = t => new Promise((ok, ng) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => ng(t.error || new Error('保存できませんでした')); });
export const now = () => new Date().toISOString();

export async function open(name = DB) {
  const q = indexedDB.open(name, 1);
  q.onupgradeneeded = () => { for (const [n, k] of Object.entries(STORES)) q.result.createObjectStore(n, { keyPath: k }); q.result.createObjectStore('snapshots', { keyPath: 'id' }); };
  db = await wait(q);
  db.onversionchange = () => db.close();
  navigator.storage?.persist?.().catch(() => {});
}
export const all = s => wait(db.transaction(s).objectStore(s).getAll());
export const get = (s, k) => wait(db.transaction(s).objectStore(s).get(k));
export async function put(s, v) { const t = db.transaction(s, 'readwrite'); t.objectStore(s).put(v); await done(t); return v; }
export async function del(s, k) { const t = db.transaction(s, 'readwrite'); t.objectStore(s).delete(k); await done(t); }
export const setting = async (k, d = null) => (await get('settings', k))?.value ?? d;
export const setSetting = (key, value) => put('settings', { key, value, updatedAt: now() });

// 訪問の削除は写真・状態にも影響するため、一つの処理単位で行う
export async function deleteVisit(id) {
  const [visits, photos] = [await all('visits'), await all('photos')], v = visits.find(x => x.id === id); if (!v) return;
  const albums = (await all('albums')).filter(a => a.visitIds.includes(id)), rec = await get('records', v.spotId);
  const t = db.transaction(['visits', 'photos', 'albums', 'records'], 'readwrite');
  t.objectStore('visits').delete(id);
  photos.filter(p => p.visitId === id).forEach(p => t.objectStore('photos').put({ ...p, visitId: null, updatedAt: now() })); // 写真は残す
  albums.forEach(a => t.objectStore('albums').put({ ...a, visitIds: a.visitIds.filter(x => x !== id), updatedAt: now() }));
  if (rec?.status === 'visited' && !visits.some(x => x.spotId === v.spotId && x.id !== id)) t.objectStore('records').put({ ...rec, status: 'none', updatedAt: now() });
  await done(t);
}

const toB64 = blob => new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ng(r.error); r.readAsDataURL(blob); });
function fromDataUrl(u) {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]*)$/.exec(u || ''); if (!m) throw new Error('写真データの形式が正しくありません');
  const b = atob(m[2]), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: m[1] });
}
export async function exportBlob({ photos = true } = {}) {
  const parts = [`{"format":"${FORMAT}","version":${VERSION},"exportedAt":"${now()}","includesPhotos":${photos}`];
  for (const s of Object.keys(STORES)) {
    if (s === 'photos' && !photos) continue;
    parts.push(`,\n"${s}":[`); let first = true;
    for (const r of await all(s)) {
      const row = s === 'photos' ? { ...r, blob: undefined, data: await toB64(r.blob) } : r;
      parts.push((first ? '' : ',\n') + JSON.stringify(row)); first = false;
    }
    parts.push(']');
  }
  parts.push('}'); return new Blob(parts, { type: 'application/json' });
}
export function parseBackup(text) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('JSONとして読み取れません'); }
  if (d?.format !== FORMAT) throw new Error('FUBU散歩帖のバックアップではありません');
  if (d.version > VERSION) throw new Error('新しい版で作られたバックアップです。アプリを更新してください');
  const out = {};
  for (const [s, k] of Object.entries(STORES)) {
    if (d[s] === undefined) { out[s] = null; continue; }
    if (!Array.isArray(d[s]) || d[s].some(r => !r || typeof r[k] !== 'string')) throw new Error(`${s} の内容が壊れています`);
    out[s] = s === 'photos' ? d[s].map(({ data, ...r }) => ({ ...r, blob: fromDataUrl(data) })) : d[s];
  }
  for (const v of out.visits || []) if (typeof v.spotId !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v.date || '')) throw new Error('訪問記録の日付が正しくありません');
  for (const a of out.albums || []) if (!Array.isArray(a.visitIds)) throw new Error('アルバムの内容が壊れています');
  return out;
}
export async function snapshot(reason) {
  await put('snapshots', { id: now() + '-' + uid().slice(0, 4), reason, blob: await exportBlob() });
  const s = (await all('snapshots')).sort((a, b) => b.id.localeCompare(a.id)); for (const x of s.slice(3)) await del('snapshots', x.id);
}
// mode: 'merge'=併合 / 'replace'=復元。どちらも実行前に自動で控えを取り、一括処理なので途中失敗時は元のまま
export async function importBackup(text, mode) {
  const d = parseBackup(text); await snapshot(mode === 'merge' ? '併合の直前' : '復元の直前');
  const rows = {}; for (const [s, k] of Object.entries(STORES)) if (d[s]) rows[s] = mode === 'merge' ? mergeRows(await all(s), d[s], k) : d[s];
  const names = Object.keys(rows), t = db.transaction(names, 'readwrite'); let n = 0;
  for (const s of names) { const o = t.objectStore(s); if (mode === 'replace') o.clear(); for (const r of rows[s]) { o.put(r); if (s !== 'settings') n++; } }
  await done(t); return n;
}

// 撮影写真は長辺1800pxのJPEGにして保存(原本は写真アプリ側に残る)
export async function shrinkImage(file, max = 1800) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, ng) => { img.onload = ok; img.onerror = () => ng(new Error('この画像形式は読み込めません')); img.src = url; }); // decode()は画面が背面だと完了しないことがある
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .85)); if (!b) throw new Error('写真を変換できませんでした'); return b;
  } finally { URL.revokeObjectURL(url); }
}
export const newPhoto = (o, blob) => ({ id: uid(), kind: 'photo', visitId: null, caption: '', takenOn: isoDate(), ...o, blob, updatedAt: now() });
