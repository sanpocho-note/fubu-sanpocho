import * as db from './store.js';
import { esc, safeUrl, uid, isoDate, jpDate, distanceKm, fmtKm, periodOf, filterSpots, sortSpots, mapLinks } from './util.js';
import { drawMap } from './map.js';
import { STATUS, buildMarkdown } from './fubuos.js';

const $ = (s, r = document) => r.querySelector(s), main = $('#main'), dlg = $('#dlg');
const CERT = { fact: '史実', legend: '伝承', estimate: '推定', inference: '推測', unknown: '不詳' };
const S = { cfg: null, base: [], spots: [], byId: new Map(), records: new Map(), visits: [], photos: [], albums: [], origin: null, personal: null };
const F0 = { scope: 'jp', q: '', pref: '', city: '', cats: [], status: '', fee: '', walk: '', sort: 'area', view: 'card' };
let F = { ...F0 }; try { F = { ...F0, ...JSON.parse(sessionStorage.getItem('filter') || '{}') }; } catch { }
let urls = [], map = null, calMonth = isoDate().slice(0, 7), scrollY0 = 0;

const cat = id => S.cfg.categories.find(c => c.id === id) || S.cfg.categories.at(-1);
const rec = id => S.records.get(id), isV = id => rec(id)?.status === 'visited';
const isWish = id => ['wish', 'planned', 'booked'].includes(rec(id)?.status);
const country = c => S.cfg.countries[c] || c;
const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200); };
const blobUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
const photosOf = (id, kind) => S.photos.filter(p => p.spotId === id && (!kind || p.kind === kind));
const visitsOf = id => S.visits.filter(v => v.spotId === id).sort((a, b) => b.date.localeCompare(a.date));

async function reload() {
  const [r, v, p, a, c] = await Promise.all(['records', 'visits', 'photos', 'albums', 'customSpots'].map(db.all));
  S.records = new Map(r.map(x => [x.spotId, x])); S.visits = v; S.photos = p.sort((x, y) => (y.takenOn || '').localeCompare(x.takenOn || '')); S.albums = a;
  S.spots = [...S.base, ...c.map(x => ({ ...x, custom: true, history: x.history || [], highlights: x.highlights || [], people: x.people || [], sources: x.sources || [], visit: x.visit || {}, era: x.era || {} }))].map(x => ({ ...x, catName: cat(x.category).name }));
  S.byId = new Map(S.spots.map(x => [x.id, x]));
}
async function saveRecord(id, patch) {
  const { seeded, ...old } = rec(id) || { spotId: id, status: 'none', note: '', learned: '' };
  const r = { ...old, ...patch, updatedAt: db.now() }; await db.put('records', r); S.records.set(id, r); return r;
}
// FUBU-OSから読み取った候補を、まだ記録のない場所にだけ一度だけ反映する
async function seedPersonal() {
  try { const r = await fetch('data/personal/fubu-os.json'); if (r.ok) S.personal = await r.json(); } catch { }
  if (!S.personal) return;
  const seen = new Set(await db.setting('seededSpotIds', []));
  for (const w of S.personal.wishes || []) {
    if (seen.has(w.spotId)) continue; seen.add(w.spotId);
    if (!(await db.get('records', w.spotId))) await db.put('records', { spotId: w.spotId, status: w.status, note: w.note || '', learned: '', seeded: true, updatedAt: (w.registeredOn || '2026-01-01') + 'T00:00:00.000Z' });
  }
  await db.setSetting('seededSpotIds', [...seen]);
}

// ---------- 部品 ----------
const nav = [['explore', '探す', 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4.5 4.5'], ['wish', '行きたい', 'M6 4h12v16l-6-4-6 4Z'], ['book', '図鑑', 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1Zm8 1v14'], ['settings', '設定', 'M4 7h9m5 0h2M4 17h2m5 0h9M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM6 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Z']];
const drawNav = cur => { $('#nav').innerHTML = `<a class="brand" href="#/explore">FUBU<br>散歩帖</a>` + nav.map(([k, n, d]) => `<a href="#/${k}" ${cur === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg><span>${n}</span></a>`).join(''); };
const img = (s, cls = '') => {
  const own = photosOf(s.id, 'photo')[0];
  if (s.photo?.src) return `<img class="${cls}" src="${esc(s.photo.src)}" alt="${esc(s.name)}" loading="lazy" decoding="async" crossorigin="anonymous" data-fallback="${esc(cat(s.category).mark)}">`;
  if (own) return `<img class="${cls}" src="${blobUrl(own.blob)}" alt="${esc(s.name)}">`;
  return `<span class="noimg ${cls}" role="img" aria-label="写真なし">${esc(cat(s.category).mark)}</span>`;
};
const cert = c => c && c !== 'fact' ? `<i class="cert ${c}">${CERT[c]}</i>` : '';
const ago = s => { const y = s.era?.year, n = new Date().getFullYear() - y; return y == null || n < 1 ? '' : `約${n.toLocaleString()}年前`; };
const walkText = s => s.station ? `${s.station.name}から徒歩約${s.station.minutes}分` : s.access || '';
const FEE = { free: '無料', paid: '有料' };
const feeText = v => v.fee || FEE[v.feeType] || '';
const summary = s => s.summary || s.history?.[0]?.text || '';
const stamp = (id, big) => { const v = visitsOf(id)[0]; return `<span class="stamp ${big ? 'big' : ''}" aria-label="訪問済み"><b>訪</b>${big && v ? `<small>${v.date.replaceAll('-', '.')}</small>` : ''}</span>`; };
const card = s => { const d = distanceKm(S.origin, s); return `<a class="card" href="#/spot/${encodeURIComponent(s.id)}"><figure>${img(s)}${isV(s.id) ? stamp(s.id) : ''}</figure><div><p class="meta">${esc(s.city)}<span>${esc(s.catName)}</span></p><h3>${esc(s.name)}</h3><p class="sub">${esc(s.era.label || '年代不詳')}${cert(/不詳|未確認/.test(s.era.label || '不詳') ? '' : s.era.certainty)}${ago(s) ? `<b class="ago">${ago(s)}</b>` : ''}</p>${summary(s) ? `<p class="about">${esc(summary(s))}</p>` : ''}${walkText(s) ? `<p class="sub">駅から:${esc(walkText(s))}</p>` : ''}${s.country === 'JP' && !s.custom ? `<p class="sub two">料金:${esc(feeText(s.visit) || '未確認')} / 時間:${esc(s.visit.hours || '未確認')}${s.visit.closed ? ` / 休み:${esc(s.visit.closed)}` : ''}</p>` : ''}${d != null || isWish(s.id) ? `<p class="sub">${d != null ? (s.locationApprox ? '概算 ' : '') + fmtKm(d) : ''}${isWish(s.id) ? `<em class="wish">${STATUS[rec(s.id).status]}</em>` : ''}</p>` : ''}</div></a>`; };
const opts = (a, v) => a.map(([k, n]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
const photoGrid = (ps, link) => `<div class="photos">${ps.map(p => `<button data-act="photo" data-id="${p.id}"><img src="${blobUrl(p.blob)}" alt="${esc(p.caption || S.byId.get(p.spotId)?.name || '写真')}" loading="lazy">${link ? `<span>${esc(S.byId.get(p.spotId)?.name || '')}<br>${esc(p.takenOn || '')}</span>` : ''}</button>`).join('')}</div>`;
const mapInto = async (el, spots, o = {}) => { map = await drawMap(el, spots, { origin: S.origin, recordOf: rec, markOf: s => cat(s.category).mark, ...o }); };

// ---------- 探す ----------
function explore() {
  const inScope = S.spots.filter(s => (s.country === 'JP') === (F.scope === 'jp')), prefs = [...new Set(inScope.map(s => F.scope === 'jp' ? s.pref : s.country))].filter(Boolean);
  const cities = [...new Set(sortSpots(inScope.filter(s => !F.pref || (F.scope === 'jp' ? s.pref : s.country) === F.pref), 'area', null, S.cfg.cityOrder).map(s => s.city))].filter(Boolean);
  const counts = {}, countBase = filterSpots(S.spots, { ...F, cats: [] }, rec); countBase.forEach(s => counts[s.category] = (counts[s.category] || 0) + 1);
  main.innerHTML = `<header class="top"><h1>探す</h1><div class="seg" role="group" aria-label="範囲"><button data-act="scope" data-v="jp" aria-pressed="${F.scope === 'jp'}">日本</button><button data-act="scope" data-v="world" aria-pressed="${F.scope === 'world'}">海外</button></div></header>
  <div class="filters"><input id="q" type="search" placeholder="名前・人物・歴史から探す" aria-label="キーワード検索" value="${esc(F.q)}" enterkeyhint="search">
  <div class="row"><select data-f="pref" aria-label="${F.scope === 'jp' ? '都道府県' : '国'}">${opts([['', F.scope === 'jp' ? 'すべての都道府県' : 'すべての国'], ...prefs.map(p => [p, F.scope === 'jp' ? p : country(p)])], F.pref)}</select><select data-f="city" aria-label="市町村">${opts([['', F.scope === 'jp' ? 'すべての市町村' : 'すべての都市'], ...cities.map(c => [c, c])], F.city)}</select>
  <select data-f="sort" aria-label="並び順">${opts([['area', '地域順'], ['near', '近い順'], ['walk', '駅から近い順'], ['old', '年代の古い順'], ['new', '年代の新しい順'], ['name', '五十音順']], F.sort)}</select><select data-f="status" aria-label="訪問状況">${opts([['', '訪問状況すべて'], ['wish', '行きたい'], ['visited', '訪問済み'], ['unvisited', '未訪問']], F.status)}</select><select data-f="walk" aria-label="駅からの徒歩">${opts([['', '徒歩の時間すべて'], ['10', '駅から10分以内'], ['20', '駅から20分以内'], ['30', '駅から30分以内'], ['50', '駅から50分以内']], F.walk)}</select><select data-f="fee" aria-label="料金">${opts([['', '料金すべて'], ['free', '無料'], ['paid', '有料'], ['unknown', '料金未確認']], F.fee)}</select></div>
  <div class="chips" role="group" aria-label="カテゴリー"><button data-act="cat" data-v="" aria-pressed="${!F.cats.length}">すべて <small>${countBase.length}</small></button>${S.cfg.categories.map(c => `<button data-act="cat" data-v="${c.id}" aria-pressed="${F.cats.includes(c.id)}">${c.name} <small>${counts[c.id] || 0}</small></button>`).join('')}</div></div>
  <section id="results"></section>
  <div class="viewswitch seg" role="group" aria-label="表示"><button data-act="view" data-v="card" aria-pressed="${F.view === 'card'}">カード</button><button data-act="view" data-v="map" aria-pressed="${F.view === 'map'}">地図</button></div>`;
  results();
}
function results() {
  sessionStorage.setItem('filter', JSON.stringify(F)); map?.remove(); map = null;
  const list = sortSpots(filterSpots(S.spots, F, rec), F.sort, S.origin, S.cfg.cityOrder), el = $('#results');
  const head = `<p class="count"><b>${list.length}</b>件${F.sort === 'near' ? S.origin ? `|${esc(S.origin.name)}から <button class="link" data-act="origin">起点を変える</button>` : '|<button class="link" data-act="origin">起点を決める</button>' : ''}${F.q || F.pref || F.city || F.cats.length || F.status || F.fee || F.walk ? ' <button class="link" data-act="clear">条件を消す</button>' : ''}</p>`;
  if (!list.length) { el.innerHTML = head + `<p class="empty">条件に合う場所がありません。条件をゆるめるか、設定から自分で場所を追加できます。</p>`; return; }
  if (F.view === 'map') { el.innerHTML = head + '<div class="map" id="map"></div>'; const n = {}; list.forEach(s => n[s.pref] = (n[s.pref] || 0) + 1); const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; // 最も件数の多い県に寄せて表示する
    mapInto($('#map'), list, { world: F.scope === 'world', focus: F.scope === 'jp' && list.length > 20 ? list.filter(s => s.pref === top) : null }); return; }
  if (F.sort === 'old' || F.sort === 'new') {
    const g = new Map(); for (const s of list) { const k = periodOf(s.era.year, s.country); g.has(k) ? g.get(k).push(s) : g.set(k, [s]); }
    el.innerHTML = head + '<p class="hint">「伝承」「推定」の年代も含めて並べています。</p>' + [...g].map(([k, v]) => `<h2 class="period">${k}<small>${v.length}</small></h2><div class="grid">${v.map(card).join('')}</div>`).join('');
  } else el.innerHTML = head + `<div class="grid">${list.map(card).join('')}</div>`;
}
function askOrigin() {
  openDlg('距離の起点', `<button class="btn" data-act="geo">現在地を使う</button><p class="hint">${window.isSecureContext ? '位置情報は距離の計算にだけ使い、保存も送信もしません。' : 'この接続方法(http)では、ブラウザの制限で現在地を取得できません。下の市役所を起点にするか、READMEのHTTPS接続をご利用ください。'}</p><label>または市役所を起点にする<select id="org">${opts([['', '選んでください'], ...S.cfg.origins.map(o => [o.id, o.name])], S.origin?.id || '')}</select></label>`);
  $('#org').onchange = async e => { const o = S.cfg.origins.find(x => x.id === e.target.value); if (!o) return; S.origin = o; await db.setSetting('originId', o.id); dlg.close(); route(); };
}
function locate() {
  if (!navigator.geolocation || !window.isSecureContext) return toast('この接続では現在地を使えません。市役所を選んでください');
  toast('現在地を確認しています…');
  navigator.geolocation.getCurrentPosition(p => { S.origin = { id: '', name: '現在地', lat: p.coords.latitude, lng: p.coords.longitude }; if (dlg.open) dlg.close(); route(); toast('現在地を起点にしました'); },
    e => toast(e.code === 1 ? '位置情報が許可されていません。市役所を起点に選べます' : '現在地を取得できませんでした'), { timeout: 12000, maximumAge: 60000 });
}

// ---------- 詳細 ----------
function detail(id) {
  const s = S.byId.get(id); if (!s) { main.innerHTML = '<p class="empty">この場所は見つかりませんでした。<br><a href="#/explore">探すへ戻る</a></p>'; return; }
  const r = rec(id) || { status: 'none' }, vs = visitsOf(id), L = mapLinks(s), d = distanceKm(S.origin, s), web = safeUrl(s.official), v = s.visit || {}, un = '<span class="muted">未確認' + (web ? '(公式サイトで確認)' : '') + '</span>';
  main.innerHTML = `<article class="detail"><div class="hero">${img(s)}<button class="back" data-act="back" aria-label="戻る">‹</button>${isV(id) ? stamp(id, true) : ''}</div>
  ${s.photo ? `<p class="credit">写真:<a href="${esc(s.photo.page)}" target="_blank" rel="noopener">${esc(s.photo.author || 'Wikimedia Commons')}</a> / ${s.photo.licenseUrl ? `<a href="${esc(s.photo.licenseUrl)}" target="_blank" rel="noopener">${esc(s.photo.license)}</a>` : esc(s.photo.license)}(縮小表示)</p>` : ''}
  <header><p class="meta">${esc([s.country === 'JP' ? s.pref : country(s.country), s.city].join(' '))}<span>${esc(s.catName)}</span></p><h1>${esc(s.name)}</h1><p class="kana">${esc(s.kana || '')}</p></header>
  <div class="actions"><button class="btn" data-act="visit" data-spot="${esc(id)}">${vs.length ? '再訪を記録する' : '訪問スタンプを押す'}</button><label class="status">状態<select data-status="${esc(id)}">${opts(Object.entries(STATUS), r.status)}</select></label></div>
  <div class="cols"><div>
  ${s.summary && s.summary !== s.history[0]?.text ? `<p class="lead">${esc(s.summary)}</p>` : ''}<section><h2>歴史と由来</h2>${s.history.length ? `<ul class="hist">${s.history.map(h => `<li><i class="cert ${h.type}">${CERT[h.type] || ''}</i><p>${esc(h.text)}</p></li>`).join('')}</ul>` : '<p class="muted">まだ記載がありません。</p>'}${s.textFrom === 'wikipedia' ? `<p class="credit">解説は<a href="${esc(s.sources[0].url)}" target="_blank" rel="noopener">Wikipediaの記事</a>からの抜粋です(<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noopener">CC BY-SA 4.0</a>、一部省略)。</p>` : ''}</section>
  ${s.highlights.length ? `<section><h2>見どころ</h2><ul class="dots">${s.highlights.map(h => `<li>${esc(h)}</li>`).join('')}</ul></section>` : ''}
  ${s.people.length ? `<section><h2>関連する人物</h2><p class="people">${s.people.map(p => `<button data-act="person" data-v="${esc(p)}">${esc(p)}</button>`).join('')}</p></section>` : ''}
  <section><h2>わたしの記録</h2><form data-form="memo" data-id="${esc(id)}"><label>個人メモ<textarea name="note" rows="3">${esc(r.note || '')}</textarea></label><label>学んだこと<textarea name="learned" rows="3">${esc(r.learned || '')}</textarea></label><button class="btn sub">メモを保存</button></form>
  ${vs.map(x => `<div class="visit"><p><b>${jpDate(x.date)}</b><button class="link" data-act="visit" data-spot="${esc(id)}" data-id="${x.id}">編集</button><button class="link" data-act="delvisit" data-id="${x.id}">削除</button></p>${x.impression ? `<p>${esc(x.impression)}</p>` : ''}${x.learned ? `<p class="learn">${esc(x.learned)}</p>` : ''}</div>`).join('')}
  <h3>写真・御朱印</h3>${photosOf(id).length ? photoGrid(photosOf(id)) : '<p class="muted">まだありません。</p>'}<div class="row"><label class="btn sub file">写真を追加<input type="file" accept="image/*" multiple data-up="photo" data-spot="${esc(id)}"></label><label class="btn sub file">御朱印を追加<input type="file" accept="image/*" multiple data-up="goshuin" data-spot="${esc(id)}"></label></div></section>
  </div><aside>
  <section><h2>基本情報</h2><dl><dt>創建・成立</dt><dd>${esc(s.era.label || '不詳')}${cert(/不詳|未確認/.test(s.era.label || '不詳') ? '' : s.era.certainty)}${s.era.year != null ? `<br><span class="muted">${ago(s) ? ago(s) + '・' : ''}${periodOf(s.era.year, s.country)}</span>` : ''}</dd><dt>所在地</dt><dd>${esc(s.address || s.city)}</dd>${s.station || s.access ? `<dt>最寄り駅</dt><dd>${esc(walkText(s))}${s.station && !s.station.exact ? '<br><span class="muted">直線距離から計算した目安</span>' : ''}</dd>` : ''}<dt>距離</dt><dd>${d != null ? `${esc(S.origin.name)}から直線で${fmtKm(d)}${s.locationApprox ? '(位置は概算)' : ''}` : s.lat == null ? '位置が未登録です' : ''} <button class="link" data-act="origin">${S.origin ? '起点を変える' : '起点を決める'}</button></dd><dt>営業・拝観時間</dt><dd>${v.hours ? esc(v.hours) : un}</dd><dt>休み</dt><dd>${v.closed ? esc(v.closed) : un}</dd><dt>料金</dt><dd>${feeText(v) ? esc(feeText(v)) : un}</dd>${v.checkedAt ? `<dt>確認日</dt><dd>${jpDate(v.checkedAt)}<br><span class="muted">訪問前に公式情報をご確認ください</span></dd>` : ''}</dl></section>
  <section><h2>地図で開く</h2><div class="maps"><a href="${esc(L.apple)}" target="_blank" rel="noopener">Appleマップ</a><a href="${esc(L.appleDir)}" target="_blank" rel="noopener">経路(Apple)</a><a href="${esc(L.google)}" target="_blank" rel="noopener">Googleマップ</a><a href="${esc(L.googleDir)}" target="_blank" rel="noopener">経路(Google)</a>${L.walk ? `<a class="wide" href="${esc(L.walk)}" target="_blank" rel="noopener">${esc(s.station.name)}から歩く</a>` : ''}</div>${s.lat != null ? '<div class="map small" id="map"></div>' : ''}</section>
  <section><h2>公式・参考資料</h2><ul class="dots">${web ? `<li><a href="${esc(web)}" target="_blank" rel="noopener">公式サイト</a></li>` : ''}${s.sources.map(x => safeUrl(x.url) ? `<li><a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.title)}</a></li>` : '').join('')}${!web && !s.sources.length ? '<li class="muted">未登録</li>' : ''}</ul>${s.custom ? `<p><button class="link" data-act="editspot" data-id="${esc(id)}">この場所を編集</button> <button class="link" data-act="delspot" data-id="${esc(id)}">削除</button></p>` : ''}</section>
  </aside></div></article>`;
  if (s.lat != null) mapInto($('#map'), [s], { world: s.country !== 'JP' });
}
function visitDlg(spotId, id) {
  const v = S.visits.find(x => x.id === id);
  openDlg(v ? '訪問記録を編集' : '訪問スタンプ', `<form data-form="visit" data-spot="${esc(spotId)}" data-id="${esc(id || '')}"><p><b>${esc(S.byId.get(spotId)?.name)}</b></p><label>訪問日<input type="date" name="date" required max="${isoDate()}" value="${v?.date || isoDate()}"></label><label>感想<textarea name="impression" rows="3">${esc(v?.impression || '')}</textarea></label><label>学んだこと<textarea name="learned" rows="3">${esc(v?.learned || '')}</textarea></label>${v ? '' : '<label>写真<input type="file" name="photos" accept="image/*" multiple></label><label>御朱印の写真<input type="file" name="goshuin" accept="image/*" multiple></label>'}<button class="btn">${v ? '保存する' : 'スタンプを押す'}</button></form>`);
}
async function addPhotos(files, o) { let n = 0; for (const f of files) { try { await db.put('photos', db.newPhoto(o, await db.shrinkImage(f))); n++; } catch (e) { toast(`${f.name}:${e.message}`); } } return n; }

// ---------- 行きたい ----------
function wish() {
  const g = ['booked', 'planned', 'wish'].map(st => [st, sortSpots(S.spots.filter(s => rec(s.id)?.status === st), S.origin ? 'near' : 'area', S.origin, S.cfg.cityOrder)]).filter(x => x[1].length);
  main.innerHTML = `<header class="top"><h1>行きたい</h1><button class="link" data-act="origin">${S.origin ? esc(S.origin.name) + 'から近い順' : '起点を決める'}</button></header>${g.length ? g.map(([st, l]) => `<h2 class="period">${STATUS[st]}<small>${l.length}</small></h2><div class="grid">${l.map(card).join('')}</div>`).join('') : '<p class="empty">行きたい場所はまだありません。<br>気になる場所の「状態」を「候補」にすると、ここに並びます。<br><a href="#/explore">場所を探す</a></p>'}`;
}

// ---------- 図鑑 ----------
const TABS = [['sum', '集計'], ['cal', '暦'], ['map', '地図'], ['goshuin', '御朱印'], ['album', 'アルバム']];
function book(tab = 'sum', arg) {
  const vis = S.spots.filter(s => isV(s.id));
  main.innerHTML = `<header class="top"><h1>図鑑</h1></header><nav class="tabs" aria-label="図鑑">${TABS.map(([k, n]) => `<a href="#/book/${k}" ${k === tab ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav><div id="tab"></div>`; const el = $('#tab');
  const bar = (n, a, b) => `<li><span>${esc(n)}</span><i><b style="width:${b ? a / b * 100 : 0}%"></b></i><em>${a}<small>/${b}</small></em></li>`;
  const tally = (key, order) => { const m = new Map(); for (const s of S.spots) { const k = key(s), x = m.get(k) || [0, 0]; x[1]++; if (isV(s.id)) x[0]++; m.set(k, x); } return [...m].sort((a, b) => order(a[0]) - order(b[0])).map(([k, [a, b]]) => bar(k, a, b)).join(''); };
  if (tab === 'sum') {
    const o = c => { const i = S.cfg.cityOrder.indexOf(c); return i < 0 ? 99 : i; };
    el.innerHTML = `<div class="stats"><p><b>${vis.length}</b>訪れた場所</p><p><b>${S.visits.length}</b>訪問回数</p><p><b>${new Set(vis.map(s => s.pref + s.city)).size}</b>市町村</p><p><b>${S.photos.filter(p => p.kind === 'goshuin').length}</b>御朱印</p></div><div class="cols even"><section><h2>地域別</h2><ul class="bars">${tally(s => s.city, o)}</ul></section><section><h2>カテゴリー別</h2><ul class="bars">${tally(s => s.catName, n => S.cfg.categories.findIndex(c => c.name === n))}</ul></section></div>
    <h2 class="period">訪れた場所</h2>${vis.length ? `<div class="grid">${vis.sort((a, b) => (visitsOf(b.id)[0]?.date || '').localeCompare(visitsOf(a.id)[0]?.date || '')).map(card).join('')}</div>` : '<p class="empty">最初のスタンプを押すと、ここから図鑑が始まります。</p>'}`;
  } else if (tab === 'cal') {
    const [y, m] = calMonth.split('-').map(Number), first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate(), vs = S.visits.filter(v => v.date.startsWith(calMonth)).sort((a, b) => a.date.localeCompare(b.date));
    el.innerHTML = `<div class="calhead"><button data-act="month" data-v="-1" aria-label="前の月">‹</button><h2>${y}年${m}月</h2><button data-act="month" data-v="1" aria-label="次の月">›</button></div><div class="cal">${[...'日月火水木金土'].map(d => `<b>${d}</b>`).join('')}${'<span></span>'.repeat(first)}${Array.from({ length: days }, (_, i) => { const n = vs.filter(v => +v.date.slice(8) === i + 1).length; return `<span class="${n ? 'on' : ''}">${i + 1}${n ? `<small>${n}件</small>` : ''}</span>`; }).join('')}</div><ul class="log">${vs.map(v => `<li><a href="#/spot/${encodeURIComponent(v.spotId)}"><b>${jpDate(v.date)}</b>${esc(S.byId.get(v.spotId)?.name || '(削除された場所)')}</a>${v.impression ? `<p>${esc(v.impression)}</p>` : ''}</li>`).join('') || '<li class="muted">この月の訪問記録はありません。</li>'}</ul>`;
  } else if (tab === 'map') { el.innerHTML = vis.length ? '<div class="map" id="map"></div>' : '<p class="empty">訪問済みの場所が、ここに地図で並びます。</p>'; if (vis.length) mapInto($('#map'), vis, { world: vis.some(s => s.country !== 'JP') }); }
  else if (tab === 'goshuin') { const p = S.photos.filter(x => x.kind === 'goshuin'); el.innerHTML = p.length ? photoGrid(p, true) : '<p class="empty">御朱印の写真はまだありません。<br>神社やお寺の詳細画面から追加できます。</p>'; }
  else if (tab === 'album') {
    const a = S.albums.find(x => x.id === arg);
    if (a) { const vs = S.visits.filter(v => a.visitIds.includes(v.id)).sort((x, y) => x.date.localeCompare(y.date)); el.innerHTML = `<p><a href="#/book/album">‹ アルバム一覧</a></p><h2 class="albumtitle">${esc(a.title)}</h2>${a.note ? `<p>${esc(a.note)}</p>` : ''}<p><button class="link" data-act="album" data-id="${a.id}">編集</button> <button class="link" data-act="delalbum" data-id="${a.id}">削除</button></p>${vs.map(v => { const s = S.byId.get(v.spotId), ps = S.photos.filter(p => p.visitId === v.id); return `<section class="leaf"><p class="meta">${jpDate(v.date)}</p><h3><a href="#/spot/${encodeURIComponent(v.spotId)}">${esc(s?.name || '(削除された場所)')}</a></h3>${ps.length ? photoGrid(ps) : ''}${v.impression ? `<p>${esc(v.impression)}</p>` : ''}${v.learned ? `<p class="learn">${esc(v.learned)}</p>` : ''}</section>`; }).join('') || '<p class="muted">訪問記録が選ばれていません。</p>'}`; }
    else el.innerHTML = `<button class="btn" data-act="album">アルバムを作る</button><div class="grid albums">${S.albums.map(x => { const p = S.photos.find(q => x.visitIds.includes(q.visitId)), v = S.visits.find(q => x.visitIds.includes(q.id)), s = v && S.byId.get(v.spotId); return `<a class="card" href="#/book/album/${x.id}"><figure>${p ? `<img src="${blobUrl(p.blob)}" alt="">` : s ? img(s) : '<span class="noimg">旅</span>'}</figure><div><h3>${esc(x.title)}</h3><p class="sub">${x.visitIds.length}か所の記録</p></div></a>`; }).join('')}</div>${S.albums.length ? '' : '<p class="empty">訪問記録を選んで、旅ごとに一冊にまとめられます。</p>'}`;
  }
}
function albumDlg(id) {
  if (!S.visits.length) return toast('先に訪問記録を付けると、アルバムを作れます');
  const a = S.albums.find(x => x.id === id);
  openDlg(a ? 'アルバムを編集' : 'アルバムを作る', `<form data-form="album" data-id="${esc(id || '')}"><label>題名<input name="title" required maxlength="60" value="${esc(a?.title || '')}" placeholder="例:冬の三河 寺めぐり"></label><label>ひとこと<textarea name="note" rows="2">${esc(a?.note || '')}</textarea></label><fieldset><legend>まとめる訪問</legend>${[...S.visits].sort((x, y) => y.date.localeCompare(x.date)).map(v => `<label class="check"><input type="checkbox" name="v" value="${v.id}" ${a?.visitIds.includes(v.id) ? 'checked' : ''}>${v.date} ${esc(S.byId.get(v.spotId)?.name || '')}</label>`).join('')}</fieldset><button class="btn">保存する</button></form>`);
}

// ---------- 設定 ----------
async function settings() {
  const last = await db.setting('lastBackupAt'), snaps = (await db.all('snapshots')).sort((a, b) => b.id.localeCompare(a.id)), th = localStorage.getItem('theme') || '', L = S.personal?.links || {};
  const est = await navigator.storage?.estimate?.().catch(() => null), kept = await navigator.storage?.persisted?.().catch(() => false);
  main.innerHTML = `<header class="top"><h1>設定</h1></header><div class="cols even set"><div>
  <section><h2>表示</h2><div class="seg" role="group" aria-label="テーマ">${[['', '端末に合わせる'], ['light', '明るい'], ['dark', '暗い']].map(([k, n]) => `<button data-act="theme" data-v="${k}" aria-pressed="${th === k}">${n}</button>`).join('')}</div><p>距離の起点:${S.origin ? esc(S.origin.name) : '未設定'} <button class="link" data-act="origin">変える</button></p></section>
  <section><h2>場所を追加する</h2><p>掲載されていない場所や海外の行き先を、自分で登録できます。</p><button class="btn sub" data-act="editspot">場所を追加</button></section>
  <section><h2>バックアップ</h2><p>記録はこの端末のブラウザ内だけに保存されています。端末の故障や履歴の消去に備え、ときどき書き出してください。</p><p class="muted">最後の書き出し:${last ? new Date(last).toLocaleString('ja-JP') : 'まだありません'}${est ? `|使用量 約${(est.usage / 1048576).toFixed(1)}MB` : ''}${kept ? '|自動消去から保護中' : ''}</p>
  <div class="row"><button class="btn" data-act="export" data-v="1">写真も含めて書き出す</button><button class="btn sub" data-act="export" data-v="0">記録だけ書き出す</button></div></section>
  <section><h2>取り込み・復元</h2><p><b>併合</b>は、別の端末の記録を今の記録に足します。同じ項目は新しい方を残します。<br><b>復元</b>は、今の記録をバックアップの内容に置き換えます。</p><div class="row"><label class="btn sub file">併合する<input type="file" accept=".json,application/json" data-import="merge"></label><label class="btn sub file">復元する<input type="file" accept=".json,application/json" data-import="replace"></label></div>
  ${snaps.length ? `<p class="muted">自動の控え(取り込み直前の状態・最新3件)</p><ul class="dots">${snaps.map(s => `<li>${new Date(s.id.slice(0, 24)).toLocaleString('ja-JP')}(${esc(s.reason)}) <button class="link" data-act="snap" data-id="${esc(s.id)}">この時点に戻す</button></li>`).join('')}</ul>` : ''}</section>
  </div><div><section><h2>FUBU-OS 連携</h2><p>訪問記録とメモを、Googleドライブの「18 行きたい場所・やりたいこと」へ追記できる文章にします。アプリがドライブを直接書き換えることはありません。</p><div class="row"><button class="btn sub" data-act="md" data-v="new">前回以降の分を作る</button><button class="btn sub" data-act="md" data-v="all">すべて作る</button></div>
  ${L.index ? `<ul class="dots">${[['wishlist', '18 行きたい場所・やりたいこと'], ['hobby', '16 趣味・嗜好'], ['history', '03 神社・仏教・地域史'], ['index', '00 索引・運用ルール']].filter(([k]) => safeUrl(L[k])).map(([k, n]) => `<li><a href="${esc(safeUrl(L[k]))}" target="_blank" rel="noopener">${n}</a></li>`).join('')}</ul>` : '<p class="muted">FUBU-OSの読み取り済みデータはありません(アプリは単体で使えます)。</p>'}</section>
  <section><h2>この図鑑について</h2><p>掲載 ${S.base.length}か所、自分で追加 ${S.spots.length - S.base.length}か所。</p><p><i class="cert fact">史実</i> 資料で確認できる事柄<br><i class="cert legend">伝承</i> 寺社の由緒や言い伝え<br><i class="cert inference">推測</i> 学説・推定<br>確認できない項目は「不詳」「未確認」と記しています。</p><p class="muted">解説は主にWikipedia日本語版と公式サイトをもとに要約・抜粋し、写真はWikimedia Commonsの各作者のものです。地図は国土地理院とOpenStreetMapを使っています。</p></section></div></div>`;
}
function spotDlg(id) {
  const s = S.byId.get(id) || { country: F.scope === 'world' ? 'ES' : 'JP', pref: F.scope === 'world' ? '' : '愛知県', category: 'other', era: {}, history: [], visit: {} };
  const inp = (n, l, v, x = '') => `<label>${l}<input name="${n}" value="${esc(v ?? '')}" ${x}></label>`;
  openDlg(id ? '場所を編集' : '場所を追加', `<form data-form="spot" data-id="${esc(id || '')}">${inp('name', '名称(必須)', s.name, 'required maxlength="80"')}${inp('kana', 'よみがな', s.kana)}<label>カテゴリー<select name="category">${opts(S.cfg.categories.map(c => [c.id, c.name]), s.category)}</select></label><label>国<select name="country">${opts([...Object.entries(S.cfg.countries), ...(S.cfg.countries[s.country] ? [] : [[s.country, s.country]])], s.country)}</select></label>${inp('pref', '都道府県・州', s.pref)}${inp('city', '市町村・都市(必須)', s.city, 'required')}${inp('address', '住所', s.address)}
  <div class="row">${inp('lat', '緯度', s.lat, 'inputmode="text" placeholder="34.8848"')}${inp('lng', '経度', s.lng, 'inputmode="text" placeholder="136.9935"')}</div><button type="button" class="link" data-act="herell">現在地の緯度・経度を入れる</button>
  <div class="row">${inp('year', '創建年(西暦・紀元前は負の数)', s.era.year, 'inputmode="text" pattern="-?[0-9]{1,5}"')}<label>年代の確かさ<select name="certainty">${opts([['unknown', '不詳'], ['fact', '史実'], ['legend', '伝承'], ['estimate', '推定']], s.era.certainty || 'unknown')}</select></label></div>${inp('label', '年代の表記', s.era.label, 'placeholder="例:伝・養老2年(718)創建"')}
  <label>歴史と由来<textarea name="history" rows="4" placeholder="1行に1つ。先頭に「史実:」「伝承:」「推測:」を付けて区別します">${esc(s.history.map(h => `${CERT[h.type]}:${h.text}`).join('\n'))}</textarea></label>${inp('hours', '営業・拝観時間', s.visit.hours)}${inp('fee', '料金', s.visit.fee)}${inp('official', '公式サイトのURL', s.official, 'type="url"')}<button class="btn">保存する</button></form>`);
}
async function makeMd(mode) {
  const since = mode === 'new' ? await db.setting('fubuosExportedAt', '') : '', at = db.now(), text = buildMarkdown({ spots: S.spots, records: [...S.records.values()].filter(r => !r.seeded), visits: S.visits, since });
  if (!text) return toast(mode === 'new' ? '前回以降の新しい記録はありません' : 'まだ書き出す記録がありません');
  openDlg('FUBU-OS 追記文', `<p>内容を確かめてから、18の原本の末尾へ追記してください。ClaudeやChatGPTに渡して追記を頼むこともできます。</p><textarea id="md" rows="12" readonly>${esc(text)}</textarea><div class="row"><button class="btn" data-act="copymd" data-at="${at}">コピーする</button><button class="btn sub" data-act="savemd" data-at="${at}">ファイルに保存</button></div>`);
}

// ---------- 操作 ----------
function openDlg(t, body) { dlg.innerHTML = `<header><h2>${esc(t)}</h2><button data-act="close" aria-label="閉じる">×</button></header>${body}`; if (!dlg.open) dlg.showModal(); }
const refresh = async m => { await reload(); if (dlg.open) dlg.close(); route(true); if (m) toast(m); };
const A = {
  close: () => dlg.close(), back: () => history.length > 1 ? history.back() : location.hash = '#/explore', origin: askOrigin, geo: locate,
  scope: b => { F = { ...F, scope: b.dataset.v, pref: '', city: '' }; explore(); }, view: b => { F.view = b.dataset.v; explore(); },
  cat: b => { const v = b.dataset.v; F.cats = !v ? [] : F.cats.includes(v) ? F.cats.filter(x => x !== v) : [...F.cats, v]; const x = $('.chips').scrollLeft; explore(); $('.chips').scrollLeft = x; },
  clear: () => { F = { ...F0, scope: F.scope, sort: F.sort, view: F.view }; explore(); },
  person: b => { F = { ...F0, scope: S.byId.get(decodeURIComponent(location.hash.split('/')[2]))?.country === 'JP' ? 'jp' : 'world', q: b.dataset.v.replace(/[((].*/, '') }; location.hash = '#/explore'; },
  visit: b => visitDlg(b.dataset.spot, b.dataset.id),
  delvisit: async b => { if (confirm('この訪問記録を削除しますか?写真は残ります。')) { await db.deleteVisit(b.dataset.id); await refresh('訪問記録を削除しました'); } },
  photo: b => { const p = S.photos.find(x => x.id === b.dataset.id); openDlg(S.byId.get(p.spotId)?.name || '写真', `<img class="full" src="${blobUrl(p.blob)}" alt=""><form data-form="photo" data-id="${p.id}"><label>ひとこと<input name="caption" value="${esc(p.caption)}"></label><label>日付<input type="date" name="takenOn" value="${esc(p.takenOn)}"></label><label>種類<select name="kind">${opts([['photo', '写真'], ['goshuin', '御朱印']], p.kind)}</select></label><label>結びつける訪問<select name="visitId">${opts([['', 'なし'], ...visitsOf(p.spotId).map(v => [v.id, v.date])], p.visitId || '')}</select></label><div class="row"><button class="btn">保存する</button><button type="button" class="btn sub" data-act="delphoto" data-id="${p.id}">削除</button></div></form>`); },
  delphoto: async b => { if (confirm('この写真を散歩帖から削除しますか?')) { await db.del('photos', b.dataset.id); await refresh('写真を削除しました'); } },
  month: b => { const [y, m] = calMonth.split('-').map(Number), d = new Date(y, m - 1 + +b.dataset.v, 1); calMonth = isoDate(d).slice(0, 7); book('cal'); },
  album: b => albumDlg(b.dataset.id), delalbum: async b => { if (confirm('このアルバムを削除しますか?訪問記録と写真は残ります。')) { await db.del('albums', b.dataset.id); location.hash = '#/book/album'; await refresh('アルバムを削除しました'); } },
  theme: b => { const v = b.dataset.v; v ? localStorage.setItem('theme', v) : localStorage.removeItem('theme'); v ? document.documentElement.dataset.theme = v : delete document.documentElement.dataset.theme; settings(); },
  editspot: b => spotDlg(b.dataset.id),
  delspot: async b => { const id = b.dataset.id; if (visitsOf(id).length || photosOf(id).length) return toast('訪問記録や写真があるため削除できません。先にそちらを削除してください'); if (confirm('自分で追加したこの場所を削除しますか?')) { await db.del('customSpots', id); await db.del('records', id); location.hash = '#/explore'; await refresh('場所を削除しました'); } },
  herell: () => { if (!window.isSecureContext) return toast('この接続では現在地を使えません'); navigator.geolocation.getCurrentPosition(p => { const f = $('form', dlg); if (!f?.lat) return; f.lat.value = p.coords.latitude.toFixed(6); f.lng.value = p.coords.longitude.toFixed(6); }, () => toast('現在地を取得できませんでした')); },
  export: async b => { const ph = b.dataset.v === '1'; toast('書き出しています…'); const blob = await db.exportBlob({ photos: ph }); download(blob, `fubu-sanpocho-${isoDate()}${ph ? '' : '-no-photos'}.json`); await db.setSetting('lastBackupAt', db.now()); settings(); toast('バックアップを書き出しました'); },
  snap: async b => { const s = await db.get('snapshots', b.dataset.id); if (s && confirm('この時点の状態に戻しますか?今の状態も控えを取ってから戻します。')) { await db.importBackup(await s.blob.text(), 'replace'); await refresh('控えの状態に戻しました'); } },
  md: b => makeMd(b.dataset.v),
  copymd: async b => { const t = $('#md'); try { await navigator.clipboard.writeText(t.value); } catch { t.select(); if (!document.execCommand('copy')) return toast('コピーできませんでした。文章を選択してコピーしてください'); } await db.setSetting('fubuosExportedAt', b.dataset.at); toast('コピーしました'); },
  savemd: async b => { download(new Blob([$('#md').value], { type: 'text/markdown' }), `fubu-os-追記-${isoDate()}.md`); await db.setSetting('fubuosExportedAt', b.dataset.at); toast('保存しました'); }
};
const FORMS = {
  memo: async (f, d) => { await saveRecord(d.id, { note: f.note.value.trim(), learned: f.learned.value.trim() }); toast('メモを保存しました'); },
  visit: async (f, d) => {
    const id = d.id || uid(), old = S.visits.find(v => v.id === id);
    await db.put('visits', { ...old, id, spotId: d.spot, date: f.date.value, impression: f.impression.value.trim(), learned: f.learned.value.trim(), updatedAt: db.now() });
    if (!old) { await saveRecord(d.spot, { status: 'visited' }); const o = { spotId: d.spot, visitId: id, takenOn: f.date.value }; await addPhotos(f.photos.files, o); await addPhotos(f.goshuin.files, { ...o, kind: 'goshuin' }); }
    await refresh(old ? '訪問記録を保存しました' : '訪問スタンプを押しました');
  },
  photo: async (f, d) => { const p = S.photos.find(x => x.id === d.id); await db.put('photos', { ...p, caption: f.caption.value.trim(), takenOn: f.takenOn.value, kind: f.kind.value, visitId: f.visitId.value || null, updatedAt: db.now() }); await refresh('写真の情報を保存しました'); },
  album: async (f, d) => { const visitIds = [...f.querySelectorAll('[name=v]:checked')].map(x => x.value); if (!visitIds.length) return toast('まとめる訪問を1つ以上選んでください'); const id = d.id || uid(); await db.put('albums', { id, title: f.title.value.trim(), note: f.note.value.trim(), visitIds, updatedAt: db.now() }); location.hash = '#/book/album/' + id; await refresh('アルバムを保存しました'); },
  spot: async (f, d) => {
    const g = n => f.elements[n].value.trim(), num = n => g(n) === '' ? null : Number(g(n)), lat = num('lat'), lng = num('lng');
    if ((lat == null) !== (lng == null) || Number.isNaN(lat) || Number.isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return toast('緯度・経度は、両方とも正しい数値で入れるか、両方空欄にしてください');
    const T = { 史実: 'fact', 伝承: 'legend', 推測: 'inference' }, history = g('history').split('\n').map(x => x.trim()).filter(Boolean).map(x => { const m = /^(史実|伝承|推測)\s*[::]\s*(.+)$/.exec(x); return m ? { type: T[m[1]], text: m[2] } : { type: 'unknown', text: x }; });
    const old = await db.get('customSpots', d.id || ''), id = d.id || 'my-' + uid();
    await db.put('customSpots', { ...old, id, name: g('name'), kana: g('kana'), category: g('category'), country: g('country'), pref: g('pref'), city: g('city'), address: g('address'), lat, lng, era: { year: num('year'), label: g('label') || (num('year') == null ? '' : num('year') < 0 ? `紀元前${-num('year')}年` : `${num('year')}年`), certainty: g('certainty') }, history, visit: { hours: g('hours'), fee: g('fee') }, official: safeUrl(g('official')), updatedAt: db.now() });
    location.hash = '#/spot/' + id; await refresh('場所を保存しました');
  }
};
const guard = async fn => { try { await fn(); } catch (e) { console.error(e); toast(e?.name === 'QuotaExceededError' ? '保存容量が足りません。写真を減らすか書き出してください' : e?.message || 'うまくいきませんでした'); } };
document.addEventListener('click', e => { if (e.target === dlg) return dlg.close(); const b = e.target.closest('[data-act]'); if (b) guard(() => A[b.dataset.act]?.(b)); });
document.addEventListener('submit', e => { const f = e.target; if (!f.dataset.form) return; e.preventDefault(); const b = f.querySelector('.btn:not([type=button])'); if (b.disabled) return; b.disabled = true; guard(() => FORMS[f.dataset.form](f, f.dataset)).finally(() => b.disabled = false); });
document.addEventListener('input', e => { if (e.target.id === 'q') { F.q = e.target.value; clearTimeout(S.t); S.t = setTimeout(() => $('#results') && results(), 180); } });
document.addEventListener('change', e => guard(async () => {
  const t = e.target, d = t.dataset;
  if (d.f) { F[d.f] = t.value; if (d.f === 'pref') F.city = ''; if (d.f === 'sort' && t.value === 'near' && !S.origin) askOrigin(); explore(); }
  else if (d.status) {
    if (t.value === 'visited' && !visitsOf(d.status).length) { t.value = rec(d.status)?.status || 'none'; return visitDlg(d.status); }
    await saveRecord(d.status, { status: t.value }); route(true); toast(`状態を「${STATUS[t.value]}」にしました`);
  }
  else if (d.up) { const n = await addPhotos(t.files, { spotId: d.spot, kind: d.up, visitId: visitsOf(d.spot)[0]?.id || null }); if (n) await refresh(`${n}枚を追加しました`); }
  else if (d.import && t.files[0]) {
    const text = await t.files[0].text(); t.value = ''; db.parseBackup(text);
    if (confirm(d.import === 'merge' ? 'このバックアップを今の記録に併合しますか?' : '今の記録をこのバックアップの内容に置き換えますか?直前の状態は自動で控えを取ります。')) { const n = await db.importBackup(text, d.import); await refresh(`${n}件を取り込みました`); }
  }
}));
// 写真が読めない時(圏外など)は、カテゴリーの一文字に差し替える
document.addEventListener('error', e => { const i = e.target; if (i.dataset?.fallback) { const x = document.createElement('span'); x.className = 'noimg ' + i.className; x.textContent = i.dataset.fallback; i.replaceWith(x); } }, true);

let prev = '';
function route(keep = false) {
  const h = location.hash.slice(2) || 'explore', [p, a, b] = h.split('/').map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  if (prev === 'explore' && p !== 'explore') scrollY0 = scrollY; const y = scrollY;
  map?.remove(); map = null; urls.forEach(URL.revokeObjectURL); urls = [];
  drawNav(p === 'spot' ? '' : p); document.body.dataset.page = p; document.title = (p === 'spot' && S.byId.get(a)?.name ? S.byId.get(a).name + '|' : '') + 'FUBU散歩帖';
  ({ spot: () => detail(a), wish, book: () => book(a, b), settings: () => guard(settings) }[p] || explore)();
  scrollTo(0, keep === true ? y : p === 'explore' ? scrollY0 : 0); prev = p;
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); route(); });

async function start() {
  const j = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} を読み込めません`); return r.json(); };
  S.cfg = await j('data/config.json'); S.base = (await Promise.all(S.cfg.spotFiles.map(f => j('data/' + f)))).flatMap(x => x.spots);
  await db.open(); await seedPersonal(); await reload();
  const oid = await db.setting('originId'); if (oid) S.origin = S.cfg.origins.find(o => o.id === oid) || null;
  route(); if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.warn);
}
start().catch(e => { console.error(e); main.innerHTML = `<p class="empty">散歩帖を開けませんでした。<br>${esc(e.message)}</p>`; });
