// FUBU-OS(Google Drive)連携。直接は書き込まず、既存原本へ「追記」できる文章を作る。
import { jpDate } from './util.js';
export const STATUS = { none: '未登録', wish: '候補', planned: '計画中', booked: '予約済み', visited: '訪問済み', cancelled: '中止' };
export function buildMarkdown({ spots, records, visits, since = '', at = new Date() }) {
  const jst = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short' }).format(at);
  const by = new Map(spots.map(s => [s.id, s])), where = s => [s.pref, s.city].filter(Boolean).join('');
  const line = t => String(t || '').replace(/\s*\n\s*/g, ' / ').trim();
  const rs = records.filter(r => r.status !== 'none' && r.status !== 'visited' && r.updatedAt > since && by.has(r.spotId));
  const vs = visits.filter(v => v.updatedAt > since && by.has(v.spotId)).sort((a, b) => a.date.localeCompare(b.date));
  const memo = records.filter(r => r.status === 'visited' && (r.note || r.learned) && r.updatedAt > since && by.has(r.spotId));
  if (!rs.length && !vs.length && !memo.length) return '';
  const o = [`${jst} JST 追記|出典:FUBU散歩帖(本人の記録)|本人入力`, ''];
  if (vs.length) { o.push('【訪問済み】'); for (const v of vs) { const s = by.get(v.spotId); o.push(`- ${jpDate(v.date)} ${s.name}(${where(s)})`); if (v.impression) o.push(`  - 感想:${line(v.impression)}`); if (v.learned) o.push(`  - 学んだこと(本人メモ・史実未検証):${line(v.learned)}`); } o.push(''); }
  if (rs.length) { o.push('【行きたい場所】'); for (const r of rs) { const s = by.get(r.spotId); o.push(`- ${s.name}(${where(s)})|状態:${STATUS[r.status]}${r.note ? `|${line(r.note)}` : ''}`); } o.push(''); }
  if (memo.length) { o.push('【個人メモ】'); for (const r of memo) { const s = by.get(r.spotId); o.push(`- ${s.name}:${[r.note, r.learned].filter(Boolean).map(line).join(' / ')}`); } o.push(''); }
  return o.join('\n').trim() + '\n';
}
