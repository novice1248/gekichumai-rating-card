// チュウニズムの OVER POWER と、バージョンごとの称号（SPIRIT / TRIBUTE / LEGEND）の進捗。
// ⚠️ S 未満の式と丸めは reiwa.f5.si の OVERGRAPH の実装に合わせたもので、公式の裏付けは無い。
// 母数は定数DBの全曲（未解禁曲も含む）なので、ゲーム内の % とは少しずれることがある。

const DIFFS = { BAS: 'BASIC', ADV: 'ADVANCED', EXP: 'EXPERT', MAS: 'MASTER', ULT: 'ULTIMA' };
// 称号は MASTER 以下の全譜面が条件（ULTIMA は不問）
const HONOR_DIFFS = new Set(['BAS', 'ADV', 'EXP', 'MAS']);
const versionLabel = (v) => (v == null ? '版不明' : v === '' ? 'ORIGIN' : v === 'PLUS' ? 'ORIGIN PLUS' : v);
const norm = (t) => (t ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const AJ_MARKS = new Set(['AJ', 'AJC']);

/** 1譜面の OVER POWER */
export function chartOp(c, score, comboMark) {
  if (!(c > 0) || !(score >= 500000)) return 0;
  let base;
  if (score >= 1007500) base = (c + 2) * 5 + ((Math.min(score, 1010000) - 1007500) / 2500) * 3.75;
  else if (score >= 1005000) base = (c + 1.5) * 5 + ((score - 1005000) / 2500) * 2.5;
  else if (score >= 1000000) base = (c + 1) * 5 + ((score - 1000000) / 5000) * 2.5;
  else if (score >= 975000) base = c * 5 + ((score - 975000) / 25000) * 5;
  else if (score >= 900000) base = (c - 5) * 5 + ((score - 900000) / 75000) * 25;
  else if (score >= 800000) base = ((c - 5) / 2) * 5 + ((score - 800000) / 100000) * (c - 5) * 2.5;
  else base = ((score - 500000) / 300000) * (c - 5) * 2.5;
  // 浮動小数の誤差で境界の値が1段下に落ちないよう、切り捨ての前に丸める
  base = score >= 975000 ? Math.floor(Math.round(base * 200 * 100) / 100) / 200
    : Math.floor(Math.round(base * 20 * 1000) / 1000) / 20;
  base = Math.max(0, base);
  const aj = AJ_MARKS.has(comboMark) || score >= 1010000;
  const lamp = (aj ? 1 : comboMark === 'FC' ? 0.5 : 0) + (score >= 1010000 ? 0.25 : 0);
  return base + lamp;
}

/**
 * @param {object[]} db 定数DB（chunithm_record.json）
 * @param {object} data チュウニズムのデータ（best / recent / extra）
 * @param {string[]} order 版の並び（新しい版が先）
 */
export function honorProgress(db, data, order = []) {
  // 同じ譜面が best と extra の両方にあるので、スコアの高い方を採る
  const played = new Map();
  for (const s of [...(data.best ?? []), ...(data.recent ?? []), ...(data.extra ?? [])]) {
    const keys = [`t:${norm(s.title)}|${s.difficulty}`];
    if (s.idx != null) keys.push(`i:${s.idx}|${s.difficulty}`);
    for (const k of keys) {
      const cur = played.get(k);
      if (!cur || s.score > cur.score || (s.score === cur.score && s.comboMark && !cur.comboMark)) played.set(k, s);
    }
  }
  const find = (r) => (r.idx != null ? played.get(`i:${r.idx}|${DIFFS[r.diff]}`) : null)
    ?? played.get(`t:${norm(r.title)}|${DIFFS[r.diff]}`) ?? null;

  const byVersion = new Map();
  const groupOf = (key) => {
    if (!byVersion.has(key)) {
      byVersion.set(key, { version: key, label: versionLabel(key), total: 0, spirit: 0, tribute: 0, legend: 0, op: 0, opMax: 0 });
    }
    return byVersion.get(key);
  };
  const songs = new Map();
  for (const r of db) {
    if (!DIFFS[r.diff]) continue; // WORLD'S END は対象外
    // 取得側は定数の無い譜面を持ってこないので、数えると達成済みでも残りが 0 にならない
    if (!(typeof r.const === 'number' && r.const > 0)) continue;
    // 一覧に無い版（新しい版など）も落とさず、その名前のまま1行にする
    const v = groupOf(typeof r.version === 'string' ? r.version.trim() : null);
    const p = find(r);
    if (HONOR_DIFFS.has(r.diff)) {
      v.total += 1;
      if (p && p.score >= 975000) v.spirit += 1;
      if (p && p.score >= 1007500) v.tribute += 1;
      if (p && (AJ_MARKS.has(p.comboMark) || p.score >= 1010000)) v.legend += 1;
    }
    {
      // 曲ごとに、OP がいちばん高い譜面と、理論値がいちばん高い譜面をそれぞれ採る
      const id = r.idx != null ? `i:${r.idx}` : `t:${norm(r.title)}`;
      const s = songs.get(id) ?? { v, op: 0, max: 0 };
      s.op = Math.max(s.op, p ? chartOp(r.const, p.score, p.comboMark) : 0);
      s.max = Math.max(s.max, (r.const + 3) * 5);
      songs.set(id, s);
    }
  }
  let op = 0;
  let opMax = 0;
  for (const s of songs.values()) {
    op += s.op;
    opMax += s.max;
    s.v.op += s.op;
    s.v.opMax += s.max;
  }
  // 新しい版が先。一覧に無い版は新しい版とみなして先頭、版の分からない譜面は末尾
  const rank = (v) => (v.version == null ? Infinity : order.indexOf(v.version));
  const versions = [...byVersion.values()].filter((v) => v.total > 0 || v.opMax > 0).sort((a, b) => rank(a) - rank(b));
  return { op, opMax, versions };
}
