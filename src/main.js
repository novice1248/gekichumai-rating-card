import { renderCard } from './render.js';
import { validateGameData, verifySignature } from './schema.js';
import { MOCK_DATA } from './mock.js';
import { GAME_META, recalcRating } from './tiers.js';
import { constTableSongs, CT_MAX_SONGS, plateAt, versionChoices } from './render.js';
import { PLATES, GLOBAL_EXCLUDE as PLATE_EXCLUDED_TITLES, allPlateProgress, plateLabel, plateChartStatus, playedIndex, versionIndex } from './plates.js';
import { honorProgress } from './honor.js';

const state = { maimai: null, chunithm: null, ongeki: null };
const sigStates = { maimai: null, chunithm: null, ongeki: null };

// ---- IndexedDBへの自動保存（JSONファイルを取っておかなくて済むように） ----
const DB_NAME = 'gekichumai-rating-card';
// v2: 全曲取得の譜面のジャケットを jacketId → data URL で貯める jackets ストアを追加。
// 接続は1本を使い回し、別タブが新しい版を開こうとしたら閉じて道を譲る
// （譲らないと、更新前から開いていたタブがv2への更新を止め続ける）
let dbPromise = null;
function idbOpen() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((ok, ng) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('games')) db.createObjectStore('games');
      if (!db.objectStoreNames.contains('jackets')) db.createObjectStore('jackets');
    };
    req.onblocked = () => {
      ctl('status').textContent =
        'データ保存の更新待ちです。このツールを開いている他のタブを閉じてください';
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      ok(db);
    };
    req.onerror = () => {
      dbPromise = null;
      ng(req.error);
    };
  });
  return dbPromise;
}
async function idbSave(game, data) {
  try {
    const db = await idbOpen();
    await new Promise((ok, ng) => {
      const tx = db.transaction('games', 'readwrite');
      tx.objectStore('games').put(data, game);
      tx.oncomplete = ok;
      tx.onerror = () => ng(tx.error);
    });
  } catch (e) {
    console.warn('保存失敗（動作には影響なし）:', e);
  }
}
async function idbLoadAll() {
  try {
    const db = await idbOpen();
    const out = {};
    for (const g of ['maimai', 'chunithm', 'ongeki']) {
      out[g] = await new Promise((ok) => {
        const req = db.transaction('games').objectStore('games').get(g);
        req.onsuccess = () => ok(req.result ?? null);
        req.onerror = () => ok(null);
      });
    }
    return out;
  } catch {
    return {};
  }
}
const jackets = new Map();
// ジャケット保管庫のID。NET側は「このIDの保管庫に送信済み」を記録して重複送信を省くので、
// 保管庫を空にしたらIDも作り直す（作り直さないと、消した分が二度と送られてこない）
const STORE_ID_KEY = 'grc-jacket-store-id';
function jacketStoreId(reset = false) {
  try {
    let id = reset ? null : localStorage.getItem(STORE_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(STORE_ID_KEY, id);
    }
    return id;
  } catch {
    // 覚えておけないなら送信済みの記録を使わせない（毎回送ってもらう）。
    // ここで投げると起動時のデータ復元・描画まで止まる
    return null;
  }
}
let jacketsLoaded = null;
let storeIdSettled = false;
async function idbLoadJackets() {
  try {
    const db = await idbOpen();
    await new Promise((ok) => {
      const req = db.transaction('jackets').objectStore('jackets').openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return ok();
        jackets.set(cur.key, cur.value);
        cur.continue();
      };
      req.onerror = () => ok();
    });
  } catch { /* 読めなければ仮ジャケットで描くだけ */ }
}
/** 受信データ同梱のジャケット（{id: dataURL}）を検証して取り出す。
 *  data:image のみ受け付ける（外部URLの注入で描画時に外へリクエストが飛ぶのを防ぐ） */
function takeJackets(payload) {
  const raw = payload?.jackets;
  if (payload) delete payload.jackets; // 曲データ側には残さない（ストアを分ける）
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw).filter(([id, du]) =>
    /^[0-9a-f]{6,40}$/i.test(id) && typeof du === 'string' && du.startsWith('data:image/'));
}
async function idbSaveJackets(items) {
  try {
    const db = await idbOpen();
    await new Promise((ok, ng) => {
      const tx = db.transaction('jackets', 'readwrite');
      for (const [id, du] of items) tx.objectStore('jackets').put(du, id);
      tx.oncomplete = ok;
      tx.onerror = () => ng(tx.error);
    });
  } catch (e) {
    console.warn('ジャケット保存失敗:', e);
    // 呼び出し側が「保存した」とNETへ返さないよう、失敗は伝える
    throw e;
  }
}

// 定数表の範囲。端末に覚えておく。未設定なら、データが来た時点で対象曲から初期値を決める
// 配信の切り替わり目には、古い index.html と新しいスクリプトが組み合わさることがある。
// 新しく足した操作部品が無いだけで全体が止まらないよう、無い部品は何もしない代役にし、
// HTML を取り直すために一度だけ読み込み直す
function ctl(id) {
  const SKEW_KEY = 'grc-skew-reload';
  const el = document.getElementById(id);
  if (el) return el;
  // 読み込み直しはタブにつき1回だけ（古い HTML が配られ続けても繰り返さない）
  if (!sessionStorage.getItem(SKEW_KEY)) {
    sessionStorage.setItem(SKEW_KEY, '1');
    setTimeout(() => location.reload(), 1500);
  }
  return document.createElement('input');
}

const pressedDiffs = () => [...document.querySelectorAll('#diff-chips [aria-pressed="true"]')].map((b) => Number(b.dataset.diff));
const RANGE_KEY = 'grc-const-range';
function loadRange() {
  try {
    const r = JSON.parse(localStorage.getItem(RANGE_KEY) ?? 'null');
    if (r && (Number.isFinite(r.min) || Number.isFinite(r.max))) return r;
  } catch { /* 未設定として扱う */ }
  return null;
}
// 最初の版（無印）は定数DBで空文字なので、「すべて」は空文字と別の値にする
const VERSION_ALL = '__all';
function currentRange() {
  const min = parseFloat(ctl('range-min').value);
  const max = parseFloat(ctl('range-max').value);
  // 難易度の絞り込みは DIFF_ORDER の段の番号の並び（何も選んでいなければ全部）
  const ds = pressedDiffs();
  return { min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null, diff: ds.length ? ds : null,
    sort: ctl('version-sort').value || 'const',
    cond: ctl('score-filter').value || null,
    // 版の絞り込みはバージョン別のときだけ効かせる（定数表には選択が出ていない）
    version: effectiveLayout() === 'version' && ctl('version-filter').value !== VERSION_ALL ? ctl('version-filter').value : null };
}
/** 範囲が未設定なら、表示する譜面の定数（最低の整数部〜最高）を初期値にする。
 *  全曲取得分（extra）も含める。含めないと、対象曲は高定数帯に偏るため初期範囲が
 *  その帯だけになり、全曲取得した低定数の譜面が定数表の初期表示から漏れる */
function initRangeFromData() {
  if (loadRange()) return;
  const consts = Object.values(state).filter(Boolean)
    .flatMap((d) => [...(d.best ?? []), ...(d.recent ?? []), ...(d.extra ?? [])])
    .filter((s) => s.isConstant && typeof s.level === 'number').map((s) => s.level);
  if (!consts.length) return;
  // 全曲取得した人は譜面が1枚の上限を超えるので、上限に収まる定数までを初期の下限にする
  // （最低の定数から出すと、開いた時点で大半が「上限を超えたため省略」になる）
  // 定数表は1機種ずつ出すので機種ごとに数え、どの機種を選んでも収まる下限にする
  const floors = Object.values(state).filter(Boolean).map((d) => {
    const own = [...(d.best ?? []), ...(d.recent ?? []), ...(d.extra ?? [])]
      .filter((s) => s.isConstant && typeof s.level === 'number').map((s) => s.level).sort((a, b) => b - a);
    return own.length > CT_MAX_SONGS ? Math.floor(own[CT_MAX_SONGS - 1]) + 1 : 0;
  });
  const floor = Math.max(...floors) || Math.floor(Math.min(...consts));
  ctl('range-min').value = floor.toFixed(1);
  ctl('range-max').value = Math.max(...consts).toFixed(1);
}

// プレートの母数に使う定数DB（全譜面・収録バージョン付き）。24時間キャッシュ
const SONG_DB_URLS = {
  maimai: 'https://reiwa.f5.si/maimai_record.json',
  ongeki: 'https://reiwa.f5.si/ongeki_record.json',
  chunithm: 'https://reiwa.f5.si/chunithm_record.json',
};
const songDbs = {};
const songDbLoading = {};
async function loadSongDb(game = 'maimai') {
  if (songDbs[game]) return songDbs[game];
  if (songDbLoading[game]) return songDbLoading[game];
  songDbLoading[game] = (async () => {
    const KEY = 'grc-db-cache:' + SONG_DB_URLS[game];
    try {
      const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (c && Date.now() - c.t < 24 * 3600 * 1000) return (songDbs[game] = c.d);
    } catch { /* 取り直す */ }
    const d = await (await fetch(SONG_DB_URLS[game])).json();
    try {
      localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d }));
    } catch { /* 容量超過なら都度取得 */ }
    return (songDbs[game] = d);
  })();
  try {
    return await songDbLoading[game];
  } finally {
    songDbLoading[game] = null;
  }
}

// ---- 未プレイの譜面（定数表・バージョン別の「未プレイも出す」） ----
const UNPLAYED_DIFF = {
  BAS: 'BASIC', ADV: 'ADVANCED', EXP: 'EXPERT', MAS: 'MASTER', REMAS: 'Re:MASTER', LUN: 'LUNATIC', ULT: 'ULTIMA',
};
const normKey = (t) => (t ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/** 定数DBにあって手元のデータに無い譜面。maimai は STD/DX を別譜面として数える */
function unplayedSongs(game, data, db) {
  const keyOf = (title, difficulty, dx) => `${normKey(title)}|${difficulty}|${game === 'maimai' && dx ? 1 : 0}`;
  const mine = [...(data.best ?? []), ...(data.recent ?? []), ...(data.platinum ?? []), ...(data.extra ?? [])];
  const played = new Set(mine.map((s) => keyOf(s.title, s.difficulty, s.dx)));
  // チュウニズムは曲IDでも照合する（NET と定数DBで曲名の表記が違う曲がある）
  const playedIdx = new Set(mine.filter((s) => s.idx != null).map((s) => `${s.idx}|${s.difficulty}`));
  const out = [];
  for (const r of db) {
    const difficulty = UNPLAYED_DIFF[r.diff];
    if (!difficulty || typeof r.const !== 'number' || !(r.const > 0)) continue;
    if (game === 'maimai' && PLATE_EXCLUDED_TITLES.has(r.title)) continue;
    if (played.has(keyOf(r.title, difficulty, r.is_dx))) continue;
    if (r.idx != null && playedIdx.has(`${r.idx}|${difficulty}`)) continue;
    out.push({
      title: r.title, difficulty, level: r.const, isConstant: true, constUnknown: !!(r.is_unknown ?? r.unknown),
      score: -1, ratingValue: 0, jacketUrl: null,
      // チュウニズムの定数DBの img は NET のジャケットのファイル名と別物で、引けない
      jacketId: game === 'chunithm' ? null : r.img ?? null, dx: !!r.is_dx,
      version: r.version ?? null, unplayed: true,
    });
  }
  return out;
}
/** 未プレイを足せない理由（足せるなら null） */
function unplayedBlocker(game, data) {
  if (!SONG_DB_URLS[game]) return 'この機種の未プレイ表示は未対応です';
  // 全曲取得が欠けたデータで数えると、プレイ済みの譜面を未プレイと出してしまう
  if (!data?.extra || data.extraComplete === false) return '未プレイの表示には、全難易度がそろった全曲取得が必要です';
  if (sigStates[game] === 'invalid' || sigStates[game] === 'missing') return 'データの検証に失敗したため、未プレイは表示できません';
  return null;
}

/** チュウニズムの称号と OVER POWER の進捗。出せないときは理由を message に入れる */
async function buildHonorView(mockOn) {
  const data = mockOn ? MOCK_DATA.chunithm : state.chunithm;
  if (!data) return { message: 'チュウニズムのデータがありません' };
  // プレイ済みの譜面が欠けたデータで数えると、達成済みを未達成と出してしまう
  if (!data.extra) return { message: '称号と OVER POWER には全曲取得が必要です（ブックマーク実行時に「全曲も取得する」を選んでください）' };
  if (!mockOn && data.extraComplete === false) {
    return { message: '全曲取得が一部の難易度しか取れていません。もう一度「全曲も取得する」で取得し直すと出ます' };
  }
  if (!mockOn && (sigStates.chunithm === 'invalid' || sigStates.chunithm === 'missing')) {
    return { message: 'データの検証に失敗したため、称号と OVER POWER は表示できません' };
  }
  try {
    return honorProgress(await loadSongDb('chunithm'), data, versionChoices('chunithm').map((c) => c.value));
  } catch {
    return { message: '楽曲DBの取得に失敗しました。時間をおいて再度お試しください' };
  }
}

async function buildPlateView(mockOn) {
  const data = mockOn ? MOCK_DATA.maimai : state.maimai;
  if (!data) return { rows: [], message: 'maimaiのデータがありません' };
  if (!data.extra) {
    return { rows: [], message: 'プレート進捗には全曲取得が必要です（ブックマーク実行時に「全曲も取得する」を選んでください）' };
  }
  // 全曲取得が一部の難易度しか取れていないデータは、欠けた難易度の達成済み譜面を
  // 「未プレイ」に誤カウントするため、プレート進捗は出さない（定数表・バージョン別には使える）
  if (!mockOn && data.extraComplete === false) {
    return { rows: [], message: '全曲取得が一部の難易度しか取れていません（通信が途中で切れた等）。もう一度「全曲も取得する」で取得し直すとプレート進捗が出ます' };
  }
  if (!mockOn && (sigStates.maimai === 'invalid' || sigStates.maimai === 'missing')) {
    return { rows: [], message: 'データの検証に失敗したため、プレート進捗は表示できません' };
  }
  let db;
  try {
    db = await loadSongDb();
  } catch {
    return { rows: [], message: '楽曲DBの取得に失敗しました。時間をおいて再度お試しください' };
  }
  const rows = allPlateProgress(db, data);
  const leftOf = (r, kind) => r.kinds[kind].total - r.kinds[kind].done;
  let row = rows.find((r) => r.plate.name === ctl('plate-select').value) ?? null;
  if (!row) {
    // 何も選んでいなければ、未達成の種類がいちばん近いプレートの中身を出す
    row = rows.flatMap((r) => r.plate.kinds.map((kind) => ({ r, left: leftOf(r, kind) })))
      .filter((e) => e.left > 0).sort((a, b) => a.left - b.left)[0]?.r ?? null;
  }
  let selected = null;
  if (row) {
    const { plate } = row;
    const kf = ctl('plate-kind').value;
    const kindFilter = plate.kinds.includes(kf) ? kf : null;
    // 真将のように存在しない種類を選んだら、まとめの一覧にすり替えず「無い」と出す
    const kindMissing = kf && !kindFilter ? kf : null;
    // 4種類を1つの一覧にまとめる: どれかの種類が残っている譜面を1枚ずつ出す
    const remaining = plateChartStatus(db, playedIndex(data), plate, versionIndex(data.versionCharts))
      .filter((c) => !kindMissing && (kindFilter ? !c.ok[kindFilter] : plate.kinds.some((k) => !c.ok[k])))
      .sort((a, b) => (b.level ?? 0) - (a.level ?? 0));
    selected = {
      plate,
      kindFilter,
      kindMissing,
      kinds: plate.kinds.map((kind) => ({ kind, label: plateLabel(plate, kind), ...row.kinds[kind] })),
      // 上の難易度から
      diffs: [...plate.diffs].reverse(),
      remaining,
    };
  }
  // 版ごとの一覧を持たない古いデータは、後から足された DX 譜面を数えられない
  const note = mockOn || versionIndex(data.versionCharts) ? null
    : '旧筐体の曲に後から追加されたでらっくす譜面を数えていません。もう一度「全曲も取得する」で取得すると正しい数になります';
  return { rows, selected, showRest: ctl('plate-show-rest').checked, note };
}

async function idbClear() {
  const db = await idbOpen();
  await new Promise((ok) => {
    const tx = db.transaction('games', 'readwrite');
    tx.objectStore('games').clear();
    tx.oncomplete = ok;
  });
}

const canvas = ctl('card');
const statusEl = ctl('status');
const diffEl = ctl('rating-diff');

// 同一オリジンのタブ間同期: どこかのタブが新データを保存したら、
// 開きっぱなしの他のタブも自動で最新表示になる
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('grc-sync') : null;
async function notifyAndReloadPeers(game) {
  bc?.postMessage({ type: 'updated', game });
}
bc?.addEventListener('message', async (e) => {
  if (e.data?.type !== 'updated') return;
  await idbLoadJackets();
  const saved = await idbLoadAll();
  for (const [g, d] of Object.entries(saved)) {
    if (!d) continue;
    state[g] = d;
    sigStates[g] = d.sig ? verifySignature(d) : 'missing';
  }
  rerender();
});

let rendering = false;
let pending = false;
// 直近の描画に渡したデータ（未プレイを足した写し）と、未プレイを出せなかった理由
let viewState = state;
let unplayedNote = '';

// 画面はタブで2つに分ける。カードの操作欄に定数表・プレートの設定を混ぜないため。
// 描画するレイアウトは、今のタブのセレクトから決まる
const VIEW_KEY = 'grc-view';
let currentView = 'card';
try {
  if (localStorage.getItem(VIEW_KEY) === 'tools') currentView = 'tools';
} catch { /* 覚えていなければカードから始める */ }
// 定数表などで選ぶ機種。覚えた機種にデータが無ければ、データのある機種に寄せる
// （maimai を持たない人が開くと空の表になるため）
const TOOL_GAME_KEY = 'grc-tool-game';
function syncToolGame() {
  const sel = ctl('tool-game');
  // この画面で選び直した後は、データの無い機種でもそのまま（勝手に戻さない）
  if (sel.dataset.touched) return;
  let want = null;
  try {
    want = localStorage.getItem(TOOL_GAME_KEY);
  } catch { /* 覚えていなければ既定のまま */ }
  if (want && state[want]) sel.value = want;
  else if (!state[sel.value]) sel.value = Object.keys(state).find((g) => state[g]) ?? sel.value;
}
ctl('tool-game').addEventListener('change', (e) => {
  e.target.dataset.touched = '1';
  // 版の名前は機種をまたいで同じもの（PLUS など）があるので、前の機種の絞り込みを持ち越さない
  ctl('version-filter').value = VERSION_ALL;
  try {
    localStorage.setItem(TOOL_GAME_KEY, e.target.value);
  } catch { /* 覚えられなくても切り替えはできる */ }
});
function effectiveLayout() {
  return ctl(currentView === 'tools' ? 'tool-layout' : 'layout').value;
}

/** 定数表・バージョン別・プレートは1機種ずつ出す（プレートは maimai だけ）。カードのタブでは null */
function toolGames() {
  if (currentView !== 'tools') return null;
  const l = effectiveLayout();
  const g = l === 'plate' ? 'maimai' : l === 'honor' ? 'chunithm' : ctl('tool-game').value;
  return { maimai: g === 'maimai', chunithm: g === 'chunithm', ongeki: g === 'ongeki' };
}

function currentOpts() {
  return {
    constRange: currentRange(),
    jackets,
    layout: effectiveLayout(),
    showBest: ctl('show-best').checked,
    bestCount: (() => {
      const v = ctl('best-count').value;
      return v === 'all' ? 'all' : Number(v);
    })(),
    showScore: ctl('show-score').checked,
    nameOverride: ctl('name-override').value,
    games: toolGames() ?? {
      maimai: ctl('game-maimai').checked,
      chunithm: ctl('game-chunithm').checked,
      ongeki: ctl('game-ongeki').checked,
    },
    sigStates,
  };
}

async function rerender() {
  // ジャケット読み込みで非同期になるので、多重実行を潰す
  if (rendering) {
    pending = true;
    return;
  }
  rendering = true;
  // モック表示中は実データに触れず、表示だけ差し替える（保存データは常に無傷）
  const mockOn = ctl('mock-toggle')?.checked;
  if (!mockOn) syncToolGame();
  const layout = effectiveLayout();
  syncLayoutControls(layout);
  try {
    const plateView = layout === 'plate' && currentOpts().games.maimai
      ? await buildPlateView(mockOn) : null;
    const honorView = layout === 'honor' ? await buildHonorView(mockOn) : null;
    if (mockOn) {
      await renderCard(canvas, structuredClone(MOCK_DATA), {
        ...currentOpts(),
        plateView,
        honorView,
        sigStates: { maimai: 'valid', chunithm: 'valid', ongeki: 'valid' },
      });
    } else {
      viewState = state;
      unplayedNote = '';
      const isTable = layout === 'const' || layout === 'version';
      if (isTable && ctl('show-unplayed').checked) {
        const g = ctl('tool-game').value;
        unplayedNote = state[g] ? unplayedBlocker(g, state[g]) ?? '' : '';
        if (state[g] && !unplayedNote) {
          try {
            const unplayed = unplayedSongs(g, state[g], await loadSongDb(g));
            // 保存データには混ぜず、描画に渡す写しにだけ足す
            viewState = { ...state, [g]: { ...state[g], unplayed } };
          } catch {
            unplayedNote = '楽曲DBの取得に失敗しました。時間をおいて再度お試しください';
          }
        }
      }
      await renderCard(canvas, viewState, { ...currentOpts(), plateView, honorView });
    }
  } finally {
    rendering = false;
    if (pending) {
      pending = false;
      rerender();
    }
  }
  const loaded = Object.entries(state)
    .filter(([, v]) => v)
    .map(([k]) => k);
  // 全曲取得（extra）が届いているかを機種ごとに可視化する。プレートや全曲定数表が
  // 「全曲取得されてません」になる原因（extra不在・一部のみ）をその場で切り分けられる
  const extraInfo = Object.entries(state)
    .filter(([, v]) => v?.extra?.length)
    .map(([k, v]) => `${GAME_META[k].short} ${v.extra.length}譜面${v.extraComplete === false ? '(一部のみ)' : ''}`);
  statusEl.textContent = mockOn
    ? 'モックデータ表示中（チェックを外すと自分のデータに戻ります）'
    : loaded.length
      ? `読み込み済み: ${loaded.join(', ')}` + (extraInfo.length ? `　｜　全曲取得: ${extraInfo.join(' / ')}` : '')
      : 'データ未読み込み（下の「初回セットアップ」からブックマークレットを登録して、各NETサイトで実行してください）';
  showRatingDiff(mockOn);
  if (layout === 'const' || layout === 'version') {
    const shown = currentOpts().games;
    const cut = Object.entries(mockOn ? {} : viewState).filter(([g, d]) => d && shown[g])
      .reduce((n, [, d]) => n + constTableSongs(d, currentRange()).truncated, 0);
    if (cut) statusEl.textContent += `（範囲内の${cut}譜面は上限を超えたため省略。範囲を狭めると全部出ます）`;
  }
  if (!mockOn && (layout === 'const' || layout === 'version')) {
    const shown = currentOpts().games;
    const miss = Object.entries(state).filter(([g, d]) => d && shown[g])
      .reduce((n, [, d]) => n + missingJacketIds(d).length, 0);
    if (unplayedNote) statusEl.textContent += `（${unplayedNote}）`;
    if (miss) statusEl.textContent += `（表示中のジャケット${miss}枚は未取得。次に全曲取得したときに埋まります）`;
  }
}

// 枠から再計算したレーティングとNET表示の差を出す。差があるときは譜面定数DBが
// ゲームのバージョンに未追従などの可能性があるので、その旨も添える
function showRatingDiff(mockOn) {
  diffEl.textContent = '';
  if (mockOn) return;
  const msgs = [];
  for (const [game, data] of Object.entries(state)) {
    if (!data) continue;
    const r = recalcRating(game, data);
    if (!r || Math.abs(r.diff) <= r.tolerance) continue;
    const fmt = GAME_META[game].formatRating;
    msgs.push(`${GAME_META[game].short}: 計算 ${fmt(r.calc)} / NET表示 ${fmt(data.rating)}`);
  }
  if (msgs.length === 0) return;
  diffEl.textContent =
    `⚠ 単曲レートの合計がNET表示と一致しません（${msgs.join('、')}）。` +
    '譜面定数DBがゲームの最新バージョンに追いついていない可能性があります。' +
    '画像にはNET表示の値を使っているため、カード自体は正しく出ています。';
}

ctl('mock-toggle').addEventListener('change', rerender);

// 操作欄は今のタブのものだけ出す。定数の範囲・プレートの選択は、その表示のときだけ出す
function syncLayoutControls(layout) {
  for (const el of document.querySelectorAll('.card-only')) el.hidden = currentView !== 'card';
  for (const el of document.querySelectorAll('.tool-only')) el.hidden = currentView !== 'tools';
  for (const b of document.querySelectorAll('#view-tabs button')) {
    b.setAttribute('aria-selected', String(b.dataset.tab === (currentView === 'card' ? 'card' : layout)));
  }
  syncPickers(layout);
  ctl('range-controls').hidden = layout !== 'const' && layout !== 'version';
  ctl('score-filter-controls').hidden = layout !== 'const' && layout !== 'version';
  ctl('unplayed-controls').hidden = layout !== 'const' && layout !== 'version';
  ctl('diff-controls').hidden = layout !== 'const' && layout !== 'version';
  ctl('version-sort-controls').hidden = layout !== 'version';
  ctl('version-filter-controls').hidden = layout !== 'version';
  // 版の選択肢は機種ごとに違うので、機種が変わったら作り直す
  const vf = ctl('version-filter');
  const vg = ctl('tool-game').value;
  if (vf.dataset.game !== vg) {
    vf.dataset.game = vg;
    vf.replaceChildren(...[{ value: VERSION_ALL, label: 'すべて' }, ...versionChoices(vg)].map((c) => {
      const o = document.createElement('option');
      o.value = c.value;
      o.textContent = c.label;
      return o;
    }));
    // 覚えていた版は、選択肢を作った後でないと戻せない
    const want = vf.dataset.want;
    delete vf.dataset.want;
    if (want != null && [...vf.options].some((o) => o.value === want)) vf.value = want;
  }
  ctl('plate-controls').hidden = layout !== 'plate';
  // プレートは maimai だけなので、機種の選択は意味を持たない
  ctl('tool-game').disabled = layout === 'plate' || layout === 'honor';
}
for (const b of document.querySelectorAll('#view-tabs button')) {
  b.addEventListener('click', () => {
    // 配信の切り替わり目で古いHTMLと組み合わさると、タブは data-view（card / tools）しか持たない
    const tab = b.dataset.tab ?? b.dataset.view;
    currentView = tab === 'card' ? 'card' : 'tools';
    if (b.dataset.tab && currentView === 'tools') ctl('tool-layout').value = tab;
    try {
      localStorage.setItem(VIEW_KEY, currentView);
    } catch { /* 覚えられなくても切り替えはできる */ }
    saveUi();
    rerender();
  });
}

// ---- 機種のボタン・難易度の札・定数のワンタップ ----
// 「13+」の境目は機種で違う（maimai は .6 から、チュウニズムは .5 から、オンゲキは .7 から）
const PLUS_FROM = { maimai: 6, chunithm: 5, ongeki: 7 };
const DIFF0_LABEL = { maimai: 'Re:M', chunithm: 'ULT', ongeki: 'LUN' };
function quickRanges(game) {
  const p = PLUS_FROM[game] ?? 5;
  const out = [];
  for (const n of [12, 13, 14]) {
    out.push({ label: String(n), min: n, max: n + (p - 1) / 10 }, { label: `${n}+`, min: n + p / 10, max: n + 0.9 });
  }
  out.push({ label: '15', min: 15, max: 15.9 });
  return out;
}
function syncPickers(layout) {
  const games = toolGames();
  const game = games ? Object.keys(games).find((g) => games[g]) : ctl('tool-game').value;
  for (const b of document.querySelectorAll('#game-seg button')) {
    b.setAttribute('aria-pressed', String(b.dataset.game === game));
    // プレートは maimai、称号はチュウニズムだけ。選べない機種を並べると紛らわしいので、その機種だけ出す
    const fixed = layout === 'plate' || layout === 'honor';
    b.disabled = fixed;
    b.hidden = fixed && b.dataset.game !== game;
  }
  const chips = document.getElementById('diff-chips');
  if (chips) {
    chips.classList.toggle('any', pressedDiffs().length > 0);
    const top = chips.querySelector('[data-diff="0"]');
    if (top) top.textContent = DIFF0_LABEL[game] ?? 'Re:M';
  }
  const quick = document.getElementById('range-quick');
  if (quick) {
    if (quick.dataset.game !== game) {
      quick.dataset.game = game;
      quick.replaceChildren(...quickRanges(game).map((q) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = q.label;
        b.dataset.min = q.min.toFixed(1);
        b.dataset.max = q.max.toFixed(1);
        return b;
      }));
    }
    const r = currentRange();
    for (const b of quick.children) {
      b.setAttribute('aria-pressed', String(r.min?.toFixed(1) === b.dataset.min && r.max?.toFixed(1) === b.dataset.max));
    }
  }
}
for (const b of document.querySelectorAll('#game-seg button')) {
  b.addEventListener('click', () => {
    const sel = ctl('tool-game');
    sel.value = b.dataset.game;
    sel.dispatchEvent(new Event('change'));
  });
}
for (const b of document.querySelectorAll('#diff-chips button')) {
  b.addEventListener('click', () => {
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    saveUi();
    rerender();
  });
}
document.getElementById('range-quick')?.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  ctl('range-min').value = b.dataset.min;
  ctl('range-max').value = b.dataset.max;
  ctl('range-min').dispatchEvent(new Event('change'));
});
{
  const r = loadRange();
  if (r) {
    // 定数は必ず小数1桁で見せる（14 でなく 14.0）
    ctl('range-min').value = Number.isFinite(r.min) ? r.min.toFixed(1) : '';
    ctl('range-max').value = Number.isFinite(r.max) ? r.max.toFixed(1) : '';
  }
  for (const id of ['range-min', 'range-max']) {
    ctl(id).addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v)) e.target.value = v.toFixed(1);
      localStorage.setItem(RANGE_KEY, JSON.stringify(currentRange()));
      rerender();
    });
  }
  const ps = ctl('plate-select');
  for (const p of PLATES) {
    const o = document.createElement('option');
    o.value = p.name;
    o.textContent = p.name;
    ps.appendChild(o);
  }
  ps.addEventListener('change', rerender);
  // 画像の上のプレートを押すと、そのプレートの残り譜面に切り替える
  const plateUnder = (e) => {
    if (effectiveLayout() !== 'plate') return null;
    const r = canvas.getBoundingClientRect();
    return plateAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width);
  };
  canvas.addEventListener('click', (e) => {
    const name = plateUnder(e);
    if (!name || ps.value === name) return;
    ps.value = name;
    saveUi();
    rerender();
  });
  canvas.addEventListener('mousemove', (e) => {
    canvas.style.cursor = plateUnder(e) ? 'pointer' : '';
  });
}

/** 今の定数の範囲で表示する全曲取得譜面のうち、ジャケットをまだ持っていないID */
function missingJacketIds(data) {
  if (!data?.extra || sigStates[data.game] === 'invalid' || sigStates[data.game] === 'missing') return [];
  const { songs } = constTableSongs(data, currentRange());
  const ids = new Set();
  for (const s of songs) if (s.jacketId && !s.jacketUrl && !jackets.has(s.jacketId)) ids.add(s.jacketId);
  return [...ids];
}

ctl('file-input').addEventListener('change', async (e) => {
  for (const file of e.target.files) {
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = takeJackets(parsed);
      const result = validateGameData(parsed);
      if (!result.ok) {
        alert(`${file.name}: ${result.error}`);
        continue;
      }
      state[result.data.game] = result.data;
      sigStates[result.data.game] = verifySignature(result.data);
      for (const [id, du] of incoming) jackets.set(id, du);
      Promise.all([
        idbSave(result.data.game, result.data),
        incoming.length ? idbSaveJackets(incoming) : null,
      ]).then(() => notifyAndReloadPeers(result.data.game)) // 保存後はJSONファイルを消してOK
        .catch((err) => { statusEl.textContent = `保存に失敗しました: ${err?.message ?? err}`; });
    } catch (err) {
      alert(`${file.name}: JSONの読み込みに失敗しました (${err.message})`);
    }
  }
  e.target.value = '';
  initRangeFromData();
  rerender();
});

// 軽量=JPEG・0.75倍縮小（Discordの上限対策）。巨大data URLはiOSで
// 扱えないため、toBlob＋objectURL方式にする
async function renderBlob() {
  const lite = ctl('img-quality').value === 'lite';
  let src = canvas;
  if (lite) {
    const t = document.createElement('canvas');
    t.width = Math.round(canvas.width * 0.75);
    t.height = Math.round(canvas.height * 0.75);
    const g = t.getContext('2d');
    g.fillStyle = '#0e1220'; // JPEGは透過が使えないので背景色を敷く
    g.fillRect(0, 0, t.width, t.height);
    g.drawImage(canvas, 0, 0, t.width, t.height);
    src = t;
  }
  const blob = await new Promise((r) => src.toBlob(r, lite ? 'image/jpeg' : 'image/png', 0.82));
  if (!blob) {
    alert('画像の生成に失敗しました。表示曲数を減らして試してください');
    return null;
  }
  return { blob, ext: lite ? 'jpg' : 'png' };
}

// 画像を大きく表示する。新しいタブ（blob URL）だとiOSで「写真に追加」が
// 出ないことがあるため、通常の<img>としてこのページ上に出す
ctl('open-image').addEventListener('click', async () => {
  const made = await renderBlob();
  if (!made) return;
  // iOSはdata URLの方が長押し保存の互換性が高い。大きすぎる場合のみblob URLにする
  let url;
  if (made.blob.size < 8 * 1024 * 1024) {
    url = await new Promise((r) => {
      const fr = new FileReader();
      fr.onload = () => r(fr.result);
      fr.readAsDataURL(made.blob);
    });
  } else {
    url = URL.createObjectURL(made.blob);
    setTimeout(() => URL.revokeObjectURL(url), 300000);
  }
  showImageInline(url);
});

function showImageInline(url) {
  document.querySelectorAll('.grc-image-overlay').forEach((d) => d.remove());
  const ov = document.createElement('div');
  ov.className = 'grc-image-overlay';
  ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#0e1220;overflow:auto;' +
    '-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;align-items:center;' +
    'gap:12px;padding:16px;';
  const note = document.createElement('p');
  note.textContent = '画像を長押し →「写真に追加」で保存できます';
  note.style.cssText = 'color:#aab1c6;font-size:14px;margin:0;text-align:center;';
  const img = document.createElement('img');
  img.src = url;
  img.style.cssText = 'max-width:100%;height:auto;border-radius:8px;';
  const close = document.createElement('button');
  close.textContent = '閉じる';
  close.style.cssText = 'background:#2b3350;color:#e8ebf2;border:1px solid #3d4670;' +
    'border-radius:8px;padding:10px 24px;font-size:14px;';
  close.onclick = () => ov.remove();
  ov.append(note, img, close);
  document.body.appendChild(ov);
}

ctl('download').addEventListener('click', async () => {
  const made = await renderBlob();
  if (!made) return;
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.download = `rating-card-${date}.${made.ext}`;
  a.href = URL.createObjectURL(made.blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
});

// 選んだ内容は覚えておき、開き直しても同じ表示に戻す（表示名は人に見せる画像ごとに変えるので覚えない）
const UI_KEY = 'grc-ui';
const UI_IDS = ['layout', 'tool-layout', 'show-unplayed', 'score-filter', 'version-sort', 'version-filter',
  'plate-select', 'plate-kind', 'plate-show-rest', 'show-best', 'best-count', 'show-score', 'img-quality'];
const uiValue = (el) => (el.type === 'checkbox' ? el.checked : el.value);
function saveUi() {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({
      ...Object.fromEntries(UI_IDS.map((id) => [id, uiValue(ctl(id))])), diffs: pressedDiffs(),
    }));
  } catch { /* 保存できなければ覚えないだけ */ }
}
{
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') ?? {};
  } catch { /* 壊れていたら既定のまま */ }
  for (const id of UI_IDS) {
    const el = ctl(id);
    const v = saved[id];
    if (v == null) continue;
    if (el.type === 'checkbox') el.checked = !!v;
    else if (id === 'version-filter') el.dataset.want = String(v); // 選択肢は機種が決まってから作る
    else if ([...(el.options ?? [])].some((o) => o.value === String(v))) el.value = String(v);
  }
  if (Array.isArray(saved.diffs)) {
    for (const b of document.querySelectorAll('#diff-chips button')) {
      b.setAttribute('aria-pressed', String(saved.diffs.includes(Number(b.dataset.diff))));
    }
  }
}
ctl('img-quality').addEventListener('change', saveUi);
ctl('plate-select').addEventListener('change', saveUi);

for (const id of ['layout', 'tool-layout', 'tool-game', 'show-unplayed', 'score-filter', 'version-sort', 'version-filter', 'plate-show-rest', 'plate-kind', 'show-best', 'best-count', 'show-score', 'name-override',
  'game-maimai', 'game-chunithm', 'game-ongeki']) {
  ctl(id).addEventListener('change', () => {
    saveUi();
    rerender();
  });
}

// デバッグ用フック: コンソールやテストからデータ差し替え・PNG取得ができる
window.__card = {
  async setData(dataByGame) {
    for (const g of ['maimai', 'chunithm', 'ongeki']) {
      state[g] = dataByGame[g] ?? null;
      sigStates[g] = state[g] ? (state[g].sig ? verifySignature(state[g]) : 'valid') : null;
    }
    await renderCard(canvas, state, currentOpts());
  },
  async setOpts(opts) {
    for (const [k, v] of Object.entries(opts)) {
      // layout は表示の種類でタブとセレクトが分かれるので、合う方へ振り分ける
      const tool = k === 'layout' && ['const', 'version', 'plate', 'honor'].includes(v);
      if (k === 'layout') currentView = tool ? 'tools' : 'card';
      // 部品に対応しないキーは無視する（ctl だと代役を返して読み込み直しまで走る）
      const el = document.getElementById(tool ? 'tool-layout' : k);
      if (el) el.type === 'checkbox' ? (el.checked = v) : (el.value = v);
    }
    await renderCard(canvas, state, currentOpts());
  },
  toDataURL: () => canvas.toDataURL('image/png'),
};

// ブックマークレット登録UI（配布先ではこのページのオリジンからスクリプトを読み込む）
{
  // デプロイごとのURL（<8桁hex>.<project>.pages.dev）からコピーすると、そのデプロイに
  // 固定されて古い版を読み込み続けるため本番を指す。ブランチ別のプレビューURLは
  // 検証用なので、そのURL自身のスクリプトを読む
  const PROD_ORIGIN = 'https://gekichumai-card-3e325b.pages.dev';
  const isPerDeployUrl = /^[0-9a-f]{8}\.gekichumai-card-3e325b\.pages\.dev$/.test(location.hostname);
  const origin = isPerDeployUrl ? PROD_ORIGIN : location.origin;
  const loader =
    `javascript:(()=>{const s=document.createElement('script');` +
    `s.src='${origin}/bookmarklets/gekichumai.js?t='+Date.now();` +
    `document.head.appendChild(s);})();`;
  // ドラッグ登録は最近のChromeで壊れる（JSがタイトルに入る）ため、コピー登録のみ提供
  ctl('copy-bookmarklet').addEventListener('click', async () => {
    await navigator.clipboard.writeText(loader);
    alert('ブックマークレットのURLをコピーしました。\nブックマークマネージャの「新しいブックマークを追加」でURL欄に貼り付けてください\n（アドレスバーに貼っても実行されません）');
  });
}

ctl('clear-saved').addEventListener('click', async () => {
  if (!confirm('ブラウザ内に保存されたデータを消しますか？')) return;
  await idbClear();
  state.maimai = state.chunithm = state.ongeki = null;
  sigStates.maimai = sigStates.chunithm = sigStates.ongeki = null;
  rerender();
});

// ブックマークレットからのpostMessage受信（ファイルレス受け渡し）
// 送信元はNETサイトに限定。ペイロードは通常のJSON読み込みと同じ検証を通す。
const ALLOWED_SENDERS = ['maimaidx.jp', 'chunithm-net.com', 'ongeki-net.com'];
// 接尾辞比較（endsWith）だと evilmaimaidx.jp のような別ドメインが通るため、
// ホスト名の完全一致またはサブドメイン一致で判定する
const NET_ORIGINS = ['https://maimaidx.jp', 'https://new.chunithm-net.com', 'https://ongeki-net.com'];
const isAllowedOrigin = (origin) => {
  try {
    const { hostname } = new URL(origin);
    return ALLOWED_SENDERS.some((h) => hostname === h || hostname.endsWith('.' + h));
  } catch {
    return false;
  }
};
// NET側は受信準備の合図（grc-ready）に毎回データを送り返してくるので、同じ取得の
// 2回目以降は保存済みとして扱う（同じ送信の再送で二重に保存しない）
// 受信済みの送信 → その保存処理。同じ送信の再送には、保存が終わってから同じ応答を返す
// （保存中に先に grc-saved を返すと、NET側が grc-store を受け取る前に聞くのをやめる）
const handled = new Map();
function replySaved(source, origin) {
  try {
    source?.postMessage({ type: 'grc-store', storeId: jacketStoreId() }, origin);
    source?.postMessage('grc-saved', origin);
  } catch { /* 返せなくても保存は済んでいる */ }
}
const isAutoTab = () => location.search.includes('auto=1') && window.opener;
function closeIfAuto() {
  if (!isAutoTab()) return;
  statusEl.textContent = '保存しました。このタブは自動で閉じます';
  setTimeout(() => window.close(), 700);
}
window.addEventListener('message', async (e) => {
  if (!isAllowedOrigin(e.origin)) return;
  if (e.data?.type !== 'grc-data') return;
  const hkey = `${e.data.payload?.game}|${e.data.payload?.fetchedAt}`;
  if (handled.has(hkey)) {
    handled.get(hkey).then((ok) => ok && replySaved(e.source, e.origin));
    return;
  }
  let settle;
  handled.set(hkey, new Promise((r) => { settle = r; }));
  const incomingJackets = takeJackets(e.data.payload);
  const result = validateGameData(e.data.payload);
  if (!result.ok) {
    statusEl.textContent = `受信データが不正です: ${result.error}`;
    settle(false);
    handled.delete(hkey);
    return;
  }
  state[result.data.game] = result.data;
  sigStates[result.data.game] = verifySignature(result.data);
  initRangeFromData();
  for (const [id, du] of incomingJackets) jackets.set(id, du);
  // ジャケットの保存まで済んでから「保存した」と返す。NET側はこれを見て
  // 送信済みとして記録するので、先に返すと保存に失敗した分が二度と届かない
  Promise.all([
    idbSave(result.data.game, result.data),
    jacketsLoaded,
    incomingJackets.length ? idbSaveJackets(incomingJackets) : null,
  ]).then(() => {
    settle(true);
    notifyAndReloadPeers(result.data.game);
    replySaved(e.source, e.origin);
    // 自動送信で開かれたタブは、保存を終えたら自分で閉じてタブを残さない
    closeIfAuto();
  }).catch((err) => {
    settle(false);
    // 失敗した送信は記録から外し、再送で保存をやり直せるようにする
    handled.delete(hkey);
    statusEl.textContent = `保存に失敗しました: ${err?.message ?? err}`;
  });
  rerender();
});
if (location.search.includes('receive=1')) {
  statusEl.textContent = 'NETサイトからのデータを受信しています…';
  // 開いた側（NETページ）に受信準備完了を伝える。相手のオリジンは機種により
  // 異なるため合図は '*' で送る（合図の文字列のみでデータは含まない）
  if (window.opener) {
    let tries = 0;
    const timer = setInterval(() => {
      // 保管庫IDが決まる（空なら作り直す）まで合図を出さない。NET側は合図の前に届いた
      // 保管庫IDを見て、送信済みの記録が今の保管庫のものかを確かめる
      if (!storeIdSettled) return;
      try {
        // 保管庫IDはブラウザごとに固定の値なので、NETサイトにだけ届くよう宛先を絞る
        for (const o of NET_ORIGINS) window.opener.postMessage({ type: 'grc-store', storeId: jacketStoreId() }, o);
        window.opener.postMessage('grc-ready', '*');
      } catch { /* openerが閉じられたら止まるだけ */ }
      if (++tries > 20) clearInterval(timer);
    }, 250);
  }
}

// 起動時: 前回読み込んだデータを自動復元（JSONファイルを取っておく必要はない）
(async () => {
  jacketsLoaded = idbLoadJackets();
  await jacketsLoaded;
  // 保管庫が空なら（ブラウザに消された等）IDを作り直し、NET側に全部送り直させる
  if (jackets.size === 0) jacketStoreId(true);
  storeIdSettled = true;
  const saved = await idbLoadAll();
  let restored = false;
  for (const [g, d] of Object.entries(saved)) {
    if (!d) continue;
    state[g] = d;
    sigStates[g] = verifySignature(d);
    restored = true;
  }
  if (restored) console.log('前回のデータを復元しました');
  initRangeFromData();
  rerender();
})();
