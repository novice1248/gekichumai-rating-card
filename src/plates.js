// maimai のバージョンプレート（制覇系）の達成状況。
// 出典: https://gamerch.com/maimai/533650 （コレクション一覧(でらっくす) 制覇系）→ docs/specs.md
// ⚠️ 未確認の仮定（実機で食い違ったらここだけ直す）:
//   - 上位マークも満たす扱い（FC+/AP/AP+ は極、SSS+ は将、AP+ は神、FDX+ は舞舞）
//   - でらっくす以降の版でSTD譜面とDX譜面のどちらも対象かは未確認。定数DBの各譜面行が持つ
//     version で数えている（行ごとに収録版が付くので、版に属する譜面だけが数に入る）
//   - 削除曲は定数DB側に残っていると数に入ってしまう（判別手段が無い）
//   - 旧筐体の曲に後から足された DX 譜面（65曲）は、足された版のプレートの対象。定数DBは
//     曲の初出の版しか持たないので、NET の「バージョン別」の一覧（data.versionCharts）が
//     あればそれで対象を決める。無い古いデータは定数DBの版で数え、この譜面を数えない
//   - でらっくす MAGiCAL のプレートは名前が未確認で、定義していない

const DIFFS_BM = ['BASIC', 'ADVANCED', 'EXPERT', 'MASTER'];
const DIFFS_BR = [...DIFFS_BM, 'Re:MASTER'];

const OLD_VERSIONS = ['', 'PLUS', 'GreeN', 'GreeN PLUS', 'ORANGE', 'ORANGE PLUS', 'PiNK', 'PiNK PLUS',
  'MURASAKi', 'MURASAKi PLUS', 'MiLK', 'MiLK PLUS', 'FiNALE'];

const ALL_KINDS = ['極', '将', '神', '舞舞'];

// NET の「バージョン別」の選択肢の番号（0 = maimai … 27 = MAGiCAL）と、定数DBの版の表記の対応
export const NET_VERSIONS = [...OLD_VERSIONS, 'でらっくす', 'でらっくす PLUS', 'でらっくす Splash', 'でらっくす Splash PLUS',
  'でらっくす UNiVERSE', 'でらっくす UNiVERSE PLUS', 'でらっくす FESTiVAL', 'でらっくす FESTiVAL PLUS',
  'でらっくす BUDDiES', 'でらっくす BUDDiES PLUS', 'でらっくす PRiSM', 'でらっくす PRiSM PLUS',
  'でらっくす CiRCLE', 'でらっくす CiRCLE PLUS', 'でらっくす MAGiCAL'];

/**
 * @typedef {Object} Plate
 * @property {string} name - プレート名（漢字1字、舞は「舞」）
 * @property {string[]} versions - 対象の収録バージョン（定数DBの version 表記）
 * @property {string[]} kinds - 存在する種類
 * @property {string[]} diffs - 対象難易度
 * @property {boolean} [stdOnly] - スタンダード譜面のみ
 * @property {(row: {title: string, dx: boolean}) => boolean} [exclude]
 */

/** @type {Plate[]} */
export const PLATES = [
  {
    name: '真', versions: ['', 'PLUS'], kinds: ['極', '神', '舞舞'], diffs: DIFFS_BM, stdOnly: true,
    // 真将は存在せず、ジングルベル（STD）は対象外
    exclude: (r) => r.title === 'ジングルベル' && !r.dx,
  },
  // 旧筐体の版はスタンダード譜面だけ。定数DBは後から足された DX 譜面にも曲の初出の版を
  // 付けているので、絞らないと DX 譜面（ジングルベルの DX など）まで旧版のプレートに入る
  ...[
    ['超', 'GreeN'], ['檄', 'GreeN PLUS'], ['橙', 'ORANGE'], ['暁', 'ORANGE PLUS'],
    ['桃', 'PiNK'], ['櫻', 'PiNK PLUS'], ['紫', 'MURASAKi'], ['菫', 'MURASAKi PLUS'],
    ['白', 'MiLK'], ['雪', 'MiLK PLUS'], ['輝', 'FiNALE'],
  ].map(([name, v]) => ({ name, versions: [v], kinds: ALL_KINDS, diffs: DIFFS_BM, stdOnly: true })),
  ...[
    ['熊', 'でらっくす'], ['華', 'でらっくす PLUS'], ['爽', 'でらっくす Splash'], ['煌', 'でらっくす Splash PLUS'],
    ['宙', 'でらっくす UNiVERSE'], ['星', 'でらっくす UNiVERSE PLUS'],
    ['祭', 'でらっくす FESTiVAL'], ['祝', 'でらっくす FESTiVAL PLUS'],
    ['双', 'でらっくす BUDDiES'], ['宴', 'でらっくす BUDDiES PLUS'],
    ['鏡', 'でらっくす PRiSM'], ['彩', 'でらっくす PRiSM PLUS'],
    ['丸', 'でらっくす CiRCLE'], ['廻', 'でらっくす CiRCLE PLUS'],
  ].map(([name, v]) => ({ name, versions: [v], kinds: ALL_KINDS, diffs: DIFFS_BM })),
  // 舞系はFiNALEまでのスタンダード譜面全曲・Re:MASTER込み
  { name: '舞', versions: OLD_VERSIONS, kinds: ALL_KINDS, diffs: DIFFS_BR, stdOnly: true },
];

// 復活曲で制覇系の対象外
export const GLOBAL_EXCLUDE = new Set(['前前前世']);

const COMBO_RANK = { 'FC': 1, 'FC+': 2, 'AP': 3, 'AP+': 4 };
const SYNC_RANK = { 'FS': 1, 'FS+': 2, 'FDX': 3, 'FDX+': 4 };

/** 種類ごとの達成判定 */
export const KIND_RULES = {
  極: { label: 'FULL COMBO', ok: (s) => (COMBO_RANK[s.comboMark] ?? 0) >= 1 },
  将: { label: 'SSS', ok: (s) => s.score >= 100.0 },
  神: { label: 'ALL PERFECT', ok: (s) => (COMBO_RANK[s.comboMark] ?? 0) >= 3 },
  舞舞: { label: 'FULL SYNC DX', ok: (s) => (SYNC_RANK[s.syncMark] ?? 0) >= 3 },
};

/** 舞系の「舞舞」は「舞舞舞」と表記する */
export function plateLabel(plate, kind) {
  return plate.name === '舞' && kind === '舞舞' ? '舞舞舞' : `${plate.name}${kind}`;
}

const DB_DIFF = { BAS: 'BASIC', ADV: 'ADVANCED', EXP: 'EXPERT', MAS: 'MASTER', REMAS: 'Re:MASTER' };
const norm = (t) => (t ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const keyOf = (title, difficulty, dx) => `${norm(title)}|${difficulty}|${dx ? 1 : 0}`;

/** プレイ済み譜面（対象曲＋全曲取得分）を 曲名|難易度|DX で引ける形にする */
export function playedIndex(data) {
  const m = new Map();
  for (const s of [...(data.best ?? []), ...(data.recent ?? []), ...(data.extra ?? [])]) {
    const k = keyOf(s.title, s.difficulty, s.dx);
    const prev = m.get(k);
    if (!prev) {
      m.set(k, s);
      continue;
    }
    // 同じ譜面が重なったら、各指標の良い方を合成する
    m.set(k, {
      ...prev,
      score: Math.max(prev.score, s.score),
      comboMark: (COMBO_RANK[s.comboMark] ?? 0) > (COMBO_RANK[prev.comboMark] ?? 0) ? s.comboMark : prev.comboMark,
      syncMark: (SYNC_RANK[s.syncMark] ?? 0) > (SYNC_RANK[prev.syncMark] ?? 0) ? s.syncMark : prev.syncMark,
    });
  }
  return m;
}

/**
 * NET の版ごとの一覧を「曲名|DX → 載っている版の番号」に直す。一覧が無い・欠けているなら null
 * @param {{v: number, charts: [string, number][]}[]} [versionCharts]
 */
export function versionIndex(versionCharts) {
  if (!Array.isArray(versionCharts) || !versionCharts.length) return null;
  const m = new Map();
  for (const e of versionCharts) {
    // 形の崩れた一覧（手で書いたファイル等）は丸ごと使わず、定数DBの版で数える方に倒す
    if (!e || !Number.isInteger(e.v) || !Array.isArray(e.charts)) return null;
    // NET が選択肢の番号を振り直すと全プレートがずれる。番号と版の名前が合わなければ使わない
    const want = NET_VERSIONS[e.v];
    if (want !== undefined && typeof e.name === 'string' && e.name !== netLabel(want)) return null;
    for (const c of e.charts) {
      if (!Array.isArray(c) || typeof c[0] !== 'string') return null;
      const k = `${norm(c[0])}|${c[1] ? 1 : 0}`;
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(e.v);
    }
  }
  return m;
}
// NET の選択肢の表記（定数DBの版の表記から）
const netLabel = (v) => (v === '' ? 'maimai' : v === 'PLUS' ? 'maimai PLUS'
  : v === 'でらっくす' || v === 'でらっくす PLUS' ? v : v.replace(/^でらっくす /, ''));

/** プレートの対象譜面。vidx（versionIndex の結果）があれば NET の一覧で、無ければ定数DBの版で決める */
export function plateCharts(db, plate, vidx = null) {
  const vs = new Set(plate.versions);
  const nets = new Set(plate.versions.map((v) => NET_VERSIONS.indexOf(v)));
  const diffs = new Set(plate.diffs);
  const out = [];
  for (const r of db) {
    const difficulty = DB_DIFF[r.diff];
    if (!difficulty || !diffs.has(difficulty)) continue;
    let at = vidx?.get(`${norm(r.title)}|${r.is_dx ? 1 : 0}`);
    if (at) {
      // 同じ曲名の別の曲が複数の版にあるときは、定数DBの版と合う方だけに入れる
      const own = NET_VERSIONS.indexOf(r.version ?? '');
      if (at.size > 1 && at.has(own)) at = new Set([own]);
      if (![...at].some((v) => nets.has(v))) continue;
      // 一覧に無い譜面（NET と定数DBで曲名の表記が違う等）は、落とさず定数DBの版で数える
    } else if (!vs.has(r.version ?? '')) continue;
    if (plate.stdOnly && r.is_dx) continue;
    if (GLOBAL_EXCLUDE.has(r.title)) continue;
    const row = { title: r.title, difficulty, dx: !!r.is_dx, level: r.const, levelUnknown: !!r.is_unknown, jacketId: r.img ?? null };
    if (plate.exclude?.(row)) continue;
    out.push(row);
  }
  return out;
}

/**
 * @returns {{ total: number, done: number, remaining: object[], byDiff: object[] }}
 *   remaining は未達成の譜面（未プレイは played=null）。byDiff は難易度ごとの total / done
 */
export function plateProgress(db, played, plate, kind, vidx = null) {
  const rule = KIND_RULES[kind];
  let done = 0;
  const remaining = [];
  const charts = plateCharts(db, plate, vidx);
  const byDiff = new Map(plate.diffs.map((d) => [d, { difficulty: d, total: 0, done: 0 }]));
  for (const c of charts) {
    const p = played.get(keyOf(c.title, c.difficulty, c.dx)) ?? null;
    const d = byDiff.get(c.difficulty);
    d.total++;
    if (p && rule.ok(p)) {
      done++;
      d.done++;
    } else remaining.push({ ...c, played: p });
  }
  // 上の難易度から並べる（対象譜面の無い難易度は出さない）
  return { total: charts.length, done, remaining, byDiff: [...byDiff.values()].filter((d) => d.total).reverse() };
}

/** プレートの対象譜面それぞれについて、種類ごとの達成を付けて返す（4種類を1枚のタイルで見せる用） */
export function plateChartStatus(db, played, plate, vidx = null) {
  return plateCharts(db, plate, vidx).map((c) => {
    const p = played.get(keyOf(c.title, c.difficulty, c.dx)) ?? null;
    return { ...c, played: p, ok: Object.fromEntries(plate.kinds.map((k) => [k, !!p && KIND_RULES[k].ok(p)])) };
  });
}

/** 全プレート×種類の一覧 */
export function allPlateProgress(db, data) {
  const played = playedIndex(data);
  const vidx = versionIndex(data.versionCharts);
  return PLATES.map((plate) => ({
    plate,
    kinds: Object.fromEntries(plate.kinds.map((k) => [k, plateProgress(db, played, plate, k, vidx)])),
  }));
}
