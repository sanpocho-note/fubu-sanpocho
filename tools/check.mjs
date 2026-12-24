// 公開前の点検。使い方: node tools/check.mjs (問題があれば一覧を出して終了コード1)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { filterSpots, sortSpots, mergeRows, distanceKm, periodOf, safeUrl } from '../js/util.js';
const root = fileURLToPath(new URL('../', import.meta.url)), read = p => readFileSync(root + p, 'utf8'), bad = [];
const ok = (c, m) => { if (!c) bad.push(m); };

const cfg = JSON.parse(read('data/config.json')), cats = new Set(cfg.categories.map(c => c.id)), ids = new Set(), spots = [];
for (const f of cfg.spotFiles) for (const s of JSON.parse(read('data/' + f)).spots) {
  const at = `${f} ${s.id}: `; spots.push(s);
  ok(/^[a-z0-9-]+$/.test(s.id || ''), at + 'idは半角小文字・数字・ハイフン'); ok(!ids.has(s.id), at + 'idが重複'); ids.add(s.id);
  ok(s.name && s.city, at + '名称と市町村は必須'); ok(cats.has(s.category), at + '未定義のカテゴリー'); ok(cfg.countries[s.country], at + '未定義の国');
  ok((s.lat == null) === (s.lng == null), at + '緯度と経度は両方必要');
  if (s.lat != null && s.country === 'JP') ok(s.lat > 20 && s.lat < 46 && s.lng > 122 && s.lng < 154, at + '座標が日本の外');
  ok(['fact', 'legend', 'estimate', 'inference', 'unknown'].includes(s.era?.certainty), at + '年代の確かさが不正');
  ok((s.history || []).every(h => ['fact', 'legend', 'inference', 'unknown'].includes(h.type) && h.text), at + '歴史の種別が不正');
  ok(s.sources?.length && s.sources.every(x => x.title && safeUrl(x.url)), at + '出典がない、またはURLが不正');
  if (s.station) ok(s.station.name && s.station.minutes >= 1 && s.station.minutes <= 50 && s.station.lat && s.station.lng, at + '最寄り駅の情報が不正(徒歩50分以内だけを載せる)');
  ok([undefined, null, 'free', 'paid'].includes(s.visit?.feeType), at + '料金の区分が不正');
  if (s.photo) ok(s.photo.author && s.photo.license && safeUrl(s.photo.page) && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(s.photo.src), at + '写真の出典・ライセンスが不足');
  if (s.visit?.hours || s.visit?.fee) ok(/^\d{4}-\d\d-\d\d$/.test(s.visit.checkedAt || ''), at + '時間・料金には確認日が必要');
}

const none = () => null, one = spots[0];
ok(filterSpots(spots, { q: one.name }, none).includes(one), '名前で検索できない');
ok(filterSpots(spots, { q: '碧南駅' }, none).length >= 20, '駅名で検索できない');
ok(filterSpots(spots, { scope: 'world' }, none).every(s => s.country !== 'JP'), '海外の絞り込みが不正');
ok(filterSpots(spots, { status: 'visited' }, id => id === one.id ? { status: 'visited' } : null).length === 1, '訪問済みの絞り込みが不正');
const near = sortSpots(spots, 'near', one).filter(s => s.lat != null).map(s => distanceKm(one, s)); ok(near.every((d, i) => !i || d >= near[i - 1]), '近い順が不正');
ok(filterSpots(spots, { walk: '10' }, none).every(s => s.station.minutes <= 10), '徒歩時間の絞り込みが不正');
ok(filterSpots(spots, { fee: 'free' }, none).every(s => s.visit.feeType === 'free'), '料金の絞り込みが不正');
ok(periodOf(1603) === '江戸時代' && periodOf(null) === '年代不詳', '時代区分が不正');
ok(mergeRows([{ id: 'a', updatedAt: '2' }], [{ id: 'a', updatedAt: '1' }, { id: 'b', updatedAt: '1' }], 'id').map(r => r.id).join() === 'b', '併合で手元の新しい記録が上書きされる');

const listed = [...read('sw.js').match(/const FILES = \[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
for (const f of listed) ok(f === './' || existsSync(root + f), `sw.js: ${f} がない`);
for (const f of cfg.spotFiles) ok(listed.includes('data/' + f), `sw.js: data/${f} がオフライン用の一覧にない`);

// このリポジトリは誰でも見られるため、個人の記録やメールアドレスを入れない
ok(!existsSync(root + 'data/personal'), 'data/personal を公開リポジトリに入れない');
const walk = d => readdirSync(root + d, { withFileTypes: true }).flatMap(e => e.name === '.git' || e.name === 'node_modules' ? [] : e.isDirectory() ? walk(d + e.name + '/') : [d + e.name]);
for (const f of walk('')) {
  if (/\.(png|jpe?g)$/.test(f)) continue; const t = read(f);
  ok(!/[\w.+-]+@(gmail|icloud|yahoo|outlook|hotmail)\.[a-z.]+/i.test(t), `${f}: メールアドレスらしき文字列`);
  ok(!/"format"\s*:\s*"fubu-sanpocho-backup"/.test(t), `${f}: 個人のバックアップファイル`);
}
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`OK: ${spots.length}か所`);
