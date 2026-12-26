// 一枚絵のCanvasレンダラ。
// レイアウト:
//   - summary: 3機種横並びのカード型（機種モチーフ背景）
//   - grid:    ジャケット主体のタイルグリッド型（縦長・機種ごとのセクション）
//   - const / version: 譜面を定数ごと／収録バージョンごとにまとめた表
//   - plate:   maimaiのプレート進捗
// ジャケットURLが無い曲は曲名から生成する疑似ジャケットで埋める。

import { GAME_META, tierOf, gekichumaiPower, formatSongRating, frameStats, isRainbowStar } from './tiers.js';
import { rankOf, rankColor, formatScore, meetsCond } from './rank.js';
import { KIND_RULES, plateLabel } from './plates.js';
const plateLabelOf = (e) => plateLabel(e.plate, e.kind);

export const CARD_W = 1200;

const GAMES_ORDER = ['maimai', 'chunithm', 'ongeki'];
const FONT = '"Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';
const NUM_FONT = '"Helvetica Neue", "Arial", sans-serif';
// 飾り（枠・バッジ）用の彩度高めの虹
const RAINBOW = ['#ff4d6d', '#ffa94d', '#ffe14d', '#4dff88', '#4dc4ff', '#8d6bff', '#ff6bd6'];
// 数字用のパステル虹（彩度を落として可読性を優先。縁取りとセットで使う）
// 虹★5の見せ方: subtle=★と縁だけ / bold=タイル枠も虹 / max=枠＋外周の光＋きらめき
let STAR_STYLE = 'max';
// 全曲取得の譜面はジャケットを同梱せず jacketId だけ持つ。ツール側に貯めたものをここで引く
let JACKETS = null;
const jacketSrc = (s) => s.jacketUrl ?? (s.jacketId ? JACKETS?.get(s.jacketId) ?? null : null);
const RAINBOW_SOFT = ['#ffb3c1', '#ffd9a8', '#fff3b0', '#c0f0cf', '#b8e2ff', '#d4c8ff', '#ffc2ea'];

// ---------------------------------------------------------------- 共通素材

function rainbowGradient(ctx, x, y, w, colors = RAINBOW) {
  const g = ctx.createLinearGradient(x, y, x + w, y + 24);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  return g;
}

/**
 * レーティング数字の共通描画。虹はパステル虹＋暗色縁取りで可読性を確保する。
 * @param {string|null} color - 段位色。null なら虹
 */
function drawRatingText(ctx, text, x, y, sizePx, color) {
  const isRainbow = color === null;
  ctx.save();
  ctx.font = `italic 800 ${sizePx}px ${NUM_FONT}`;
  const w = ctx.measureText(text).width;
  // 縁取り（グローより先に、文字の輪郭を締める）
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, sizePx * 0.07);
  ctx.strokeStyle = 'rgba(8,10,22,0.85)';
  ctx.strokeText(text, x, y);
  // グロー: 単色の下敷きテキストにshadowを付けて落とす。
  // グラデ塗り＋shadowはSafari(WebKit)で二重・ズレて描画されるバグがあるため、
  // グラデ本体は最後にshadowなしで重ねる
  ctx.save();
  ctx.shadowColor = isRainbow ? 'rgba(255,255,255,0.55)' : hexA(color, 0.8);
  ctx.shadowBlur = sizePx * 0.22;
  ctx.fillStyle = isRainbow ? '#eef1ff' : color;
  ctx.fillText(text, x, y);
  ctx.restore();
  // 本体（shadowなしのグラデ）
  ctx.fillStyle = isRainbow
    ? rainbowGradient(ctx, x, y, w, RAINBOW_SOFT)
    : ratingFill(ctx, color, x, y, sizePx);
  ctx.fillText(text, x, y);
  ctx.restore();
  return w;
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt))));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function drawTracked(ctx, text, x, y, tracking) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + tracking;
  }
}

/** drawTracked＋描画幅を返す版 */
function drawTrackedW(ctx, text, x, y, tracking) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + tracking;
  }
  return cx - x;
}

function truncate(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function paraPath(ctx, x, y, w, h, skew) {
  ctx.beginPath();
  ctx.moveTo(x + skew, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - skew, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function panelPath(ctx, x, y, w, h, cut) {
  // 右上と左下を斜めにカットした形（対角のカットで疾走感を出す）
  const cut2 = Math.min(cut * 0.7, 16);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + cut2, y + h);
  ctx.lineTo(x, y + h - cut2);
  ctx.closePath();
}

/** 機種ロゴ画像（assets/logos/<game>.png があれば使う）。renderCardで事前ロード */
const logoImages = {};

async function preloadLogos() {
  await Promise.all(
    GAMES_ORDER.map(async (g) => {
      logoImages[g] = await loadImage(`./assets/logos/${g}.png`);
    })
  );
}

/** 機種名タグ。ロゴ画像があればそれを、なければテーマ色の平行四辺形タグを描く。
 *  公式ロゴは著作物のためリポジトリに同梱しない（利用者が手元に置いた場合のみ表示）。 */
function drawGameTag(ctx, x, y, game, meta, h = 28) {
  const logo = logoImages[game];
  if (logo) {
    const w = (logo.width / logo.height) * h * 1.35;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10;
    ctx.drawImage(logo, x, y - h * 0.2, w, h * 1.35);
    ctx.restore();
    return w;
  }
  return drawLogotype(ctx, game, x, y, h);
}

/** ロゴ画像なしのデフォルト: 機種の雰囲気に寄せた自作ロゴタイプ。
 *  公式ロゴの複製ではなく「書体の空気」だけ再現する（配布しても問題ない）。 */
function drawLogotype(ctx, game, x, y, h) {
  const size = h * 0.82;
  ctx.save();
  ctx.textBaseline = 'top';
  let w = 0;
  if (game === 'maimai') {
    // 丸ゴシック・ポップ。ピンク→水色の2トーン＋白縁取り
    const font = `900 ${size}px "Hiragino Maru Gothic ProN", "Hiragino Kaku Gothic ProN", sans-serif`;
    ctx.font = font;
    const t1 = 'maimai';
    const t2 = ' でらっくす';
    const w1 = ctx.measureText(t1).width;
    ctx.font = `800 ${size * 0.62}px "Hiragino Maru Gothic ProN", sans-serif`;
    const w2 = ctx.measureText(t2).width;
    w = w1 + w2;
    ctx.font = font;
    ctx.lineJoin = 'round';
    // 暗背景で沈まないよう、暗色の外縁→白の内縁→明るめグラデの三層
    ctx.lineWidth = size * 0.34;
    ctx.strokeStyle = 'rgba(10,12,30,0.95)';
    ctx.strokeText(t1, x, y);
    ctx.lineWidth = size * 0.18;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText(t1, x, y);
    const g = ctx.createLinearGradient(x, y, x + w1, y + size);
    g.addColorStop(0, '#ff77b1');
    g.addColorStop(1, '#2fd6f5');
    ctx.fillStyle = g;
    ctx.fillText(t1, x, y);
    ctx.font = `800 ${size * 0.62}px "Hiragino Maru Gothic ProN", sans-serif`;
    ctx.lineWidth = size * 0.24;
    ctx.strokeStyle = 'rgba(10,12,30,0.95)';
    ctx.strokeText(t2, x + w1, y + size * 0.3);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(t2, x + w1, y + size * 0.3);
  } else if (game === 'chunithm') {
    // 鋭い斜体・大文字。黄→橙グラデ＋下のスラッシュ
    ctx.font = `italic 900 ${size}px "Helvetica Neue", sans-serif`;
    const t = 'CHUNITHM';
    w = ctx.measureText(t).width + 8;
    ctx.lineJoin = 'miter';
    ctx.lineWidth = size * 0.14;
    ctx.strokeStyle = 'rgba(10,12,30,0.9)';
    ctx.strokeText(t, x, y);
    const g = ctx.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, '#ffe14d');
    g.addColorStop(1, '#ff9a3d');
    ctx.fillStyle = g;
    ctx.fillText(t, x, y);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      paraPath(ctx, x + w + 6 + i * 8, y + size * 0.55, 5, size * 0.45, 4);
      ctx.fill();
    }
    w += 34;
  } else {
    // オンゲキ: 太斜体・ほぼ白の本体＋暗色縁取り＋ピンクの下線
    // （ピンク系グラデはピンク地のセクションに溶けるため橙寄りにしている）
    ctx.font = `italic 900 ${size}px "Hiragino Kaku Gothic ProN", sans-serif`;
    const t = 'オンゲキ';
    w = ctx.measureText(t).width + 6;
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.32;
    ctx.strokeStyle = 'rgba(10,12,30,0.95)';
    ctx.strokeText(t, x, y);
    const g = ctx.createLinearGradient(x, y, x, y + size);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#ffd9ea');
    ctx.fillStyle = g;
    ctx.fillText(t, x, y);
    ctx.fillStyle = '#ff5fa2';
    paraPath(ctx, x + 2, y + size + 4, w - 8, 4, 4);
    ctx.fill();
  }
  ctx.restore();
  return w;
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------- 機種モチーフ

/** 機種ごとの背景モチーフ。clip済みの領域内にうっすら描く前提。 */
function drawMotif(ctx, game, x, y, w, h, color) {
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  if (game === 'maimai') {
    // 筐体の円形ボタン配置をイメージした同心円＋外周ドット
    const cx = x + w * 0.78;
    const cy = y + h * 0.3;
    for (const r of [40, 70, 100, 130]) {
      ctx.lineWidth = r === 100 ? 6 : 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 100, cy + Math.sin(a) * 100, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (game === 'chunithm') {
    // 判定ラインに降るノーツをイメージした縦バー
    for (let i = 0; i < 7; i++) {
      const bx = x + w * 0.55 + i * 26;
      const bh = 60 + ((i * 53) % 90);
      roundRectPath(ctx, bx, y + 24 + ((i * 37) % 60), 14, bh, 7);
      ctx.fill();
    }
  } else {
    // 弾幕＋レーンをイメージした斜めビームと小円
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.translate(x + w * 0.5 + i * 60, y);
      ctx.rotate(Math.PI / 8);
      ctx.fillRect(0, -20, 10, h + 60);
      ctx.restore();
    }
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(x + w * 0.6 + ((i * 83) % 160), y + 30 + ((i * 61) % (h - 60)), 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- ジャケット

const imageCache = new Map();

function loadImage(url) {
  if (imageCache.has(url)) return imageCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
  imageCache.set(url, p);
  return p;
}

/** 対象データのジャケットを事前ロードしておく（失敗はnullでプレースホルダーに落ちる） */
async function preloadJackets(dataByGame, bestCount, songsByGame = null) {
  const urls = [];
  for (const g of GAMES_ORDER) {
    const d = dataByGame[g];
    if (!d) continue;
    const nBest = bestCount === 'all' ? d.best.length : bestCount;
    if (songsByGame) {
      (songsByGame[g] ?? []).forEach((s) => jacketSrc(s) && urls.push(jacketSrc(s)));
      continue;
    }
    d.best.slice(0, nBest).forEach((s) => s.jacketUrl && urls.push(s.jacketUrl));
    if (bestCount === 'all') {
      (d.recent ?? []).forEach((s) => s.jacketUrl && urls.push(s.jacketUrl));
      (d.platinum ?? []).forEach((s) => s.jacketUrl && urls.push(s.jacketUrl));
    }
  }
  return Promise.all(urls.map(loadImage));
}

/** 曲名ハッシュから色相を決めた疑似ジャケット */
function drawPlaceholderJacket(ctx, x, y, size, title, themeColor) {
  let hash = 0;
  for (const ch of title) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  const hue = hash % 360;
  const g = ctx.createLinearGradient(x, y, x + size, y + size);
  g.addColorStop(0, `hsl(${hue}, 55%, 34%)`);
  g.addColorStop(1, `hsl(${(hue + 60) % 360}, 60%, 20%)`);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, size, size);
  // 斜めの光
  const sg = ctx.createLinearGradient(x, y, x + size, y + size * 0.6);
  sg.addColorStop(0, 'rgba(255,255,255,0.14)');
  sg.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(x, y, size, size);
  // 頭文字
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `800 ${Math.round(size * 0.42)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText([...title][0] ?? '?', x + size / 2, y + size / 2 + 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  // 機種色の縁
  ctx.strokeStyle = hexA(themeColor, 0.5);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.75, y + 0.75, size - 1.5, size - 1.5);
}

async function drawJacket(ctx, x, y, size, song, themeColor) {
  const src = jacketSrc(song);
  const img = src ? await loadImage(src) : null;
  if (img) {
    ctx.save();
    roundRectPath(ctx, x, y, size, size, 6);
    ctx.clip();
    ctx.drawImage(img, x, y, size, size);
    ctx.restore();
  } else {
    ctx.save();
    roundRectPath(ctx, x, y, size, size, 6);
    ctx.clip();
    drawPlaceholderJacket(ctx, x, y, size, song.title, themeColor);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- 背景・ヘッダー

function drawBaseBackground(ctx, W, H) {
  // 深い藍→菫→マゼンタ寄りのグラデーション（Arcaea系の色温度）
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a0c1e');
  bg.addColorStop(0.45, '#141a38');
  bg.addColorStop(0.8, '#241542');
  bg.addColorStop(1, '#2c1240');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 六角形メッシュ（右上と左下に偏らせて視線の抜けを作る）
  hexMesh(ctx, W * 0.62, -40, W * 0.5, 300, 34, 'rgba(160,180,255,0.05)');
  hexMesh(ctx, -60, H - 260, W * 0.42, 300, 34, 'rgba(255,140,220,0.04)');

  // 光条: 左上から差し込むビーム
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const [x0, w0, a] of [[W * 0.06, 130, 0.05], [W * 0.16, 60, 0.035], [W * 0.30, 90, 0.028]]) {
    ctx.save();
    ctx.translate(x0, -40);
    ctx.rotate(Math.PI / 7);
    const g = ctx.createLinearGradient(0, 0, 0, H * 1.4);
    g.addColorStop(0, `rgba(180,210,255,${a})`);
    g.addColorStop(1, 'rgba(180,210,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w0, H * 1.5);
    ctx.restore();
  }
  ctx.restore();

  // ハーフトーンドット（右下、対角に減衰）
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let iy = 0; iy < 10; iy++) {
    for (let ix = 0; ix < 16; ix++) {
      const r = 3.2 - (ix + iy) * 0.12;
      if (r <= 0.4) continue;
      ctx.beginPath();
      ctx.arc(W - 40 - ix * 16, H - 36 - iy * 16, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 微細な斜線テクスチャ
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.018)';
  ctx.lineWidth = 1;
  for (let x = -H; x < W + H; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();
  }
  ctx.restore();

  // 四隅を締めるビネット
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,10,0.35)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

/** 六角形メッシュを1領域に描く */
function hexMesh(ctx, x, y, w, h, r, stroke) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  const dy = r * Math.sqrt(3) / 2;
  for (let row = 0; row * dy < h; row++) {
    for (let col = 0; col * (r * 1.5) < w; col++) {
      const cx = x + col * r * 1.5;
      const cy = y + row * dy * 2 + (col % 2 ? dy : 0);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        const px = cx + Math.cos(a) * r * 0.92;
        const py = cy + Math.sin(a) * r * 0.92;
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** 斜めストライプで塗る（clip済みパスに対して使う） */
function fillStripes(ctx, x, y, w, h, color, gap = 8, lw = 3) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  for (let sx = x - h; sx < x + w + h; sx += gap) {
    ctx.beginPath();
    ctx.moveTo(sx, y + h);
    ctx.lineTo(sx + h, y);
    ctx.stroke();
  }
  ctx.restore();
}

function allRainbow(dataByGame) {
  const games = GAMES_ORDER.filter((g) => dataByGame[g]);
  return (
    games.length === 3 &&
    games.every((g) => tierOf(GAME_META[g].tiers, dataByGame[g].rating).color === null)
  );
}

function drawRainbowFrame(ctx, W, H) {
  ctx.save();
  ctx.strokeStyle = rainbowGradient(ctx, 0, 0, W);
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, W - 5, H - 5);
  ctx.restore();
}

function drawHeader(ctx, W, dataByGame, nameOverride) {
  const anyGame = GAMES_ORDER.find((g) => dataByGame[g]);
  const anyData = anyGame ? dataByGame[anyGame] : null;
  // 機種間で名前が違う場合に備え、上書き名 > 最初に見つかったデータの名前 の優先順。
  // 機種間で名義が異なる場合があるため、自動採用時はどの機種の名義かを添える
  const overridden = !!(nameOverride || '').trim();
  const playerName = overridden ? nameOverride.trim() : (anyData ? anyData.playerName : 'NO DATA');
  const nameSource = !overridden && anyGame ? `${GAME_META[anyGame].short}名義` : null;
  const dateStr = anyData ? anyData.fetchedAt.slice(0, 10) : '';

  // 名前の背後に機種3色の斜めバナー（奥行きのレイヤー）
  ctx.save();
  const bannerColors = ['#00bcd4', '#f9a825', '#ec407a'];
  bannerColors.forEach((c, i) => {
    ctx.save();
    paraPath(ctx, 24 + i * 8, 30 + i * 10, 400 - i * 60, 12, 14);
    ctx.fillStyle = hexA(c, 0.32 - i * 0.07);
    ctx.fill();
    ctx.restore();
  });
  ctx.restore();

  // 名前: 斜体ヘビー＋ズレ影の二重レイヤー
  ctx.textBaseline = 'top';
  ctx.save();
  ctx.font = `italic 900 44px ${FONT}`;
  ctx.fillStyle = 'rgba(90,120,255,0.5)';
  drawTracked(ctx, playerName, 40, 37, 6);
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(140,160,255,0.5)';
  ctx.shadowBlur = 20;
  const nameEnd = 36 + drawTrackedW(ctx, playerName, 36, 33, 6);
  ctx.restore();
  if (nameSource) {
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(`（${nameSource}）`, nameEnd + 10, 58);
  }

  // 罫線: グラデーション＋先端に斜めストライプのアクセント
  const line = ctx.createLinearGradient(36, 0, 640, 0);
  line.addColorStop(0, 'rgba(255,255,255,0.85)');
  line.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = line;
  ctx.fillRect(36, 94, 604, 2);
  ctx.save();
  paraPath(ctx, 648, 88, 56, 12, 8);
  ctx.clip();
  fillStripes(ctx, 648, 88, 56, 12, 'rgba(255,255,255,0.5)', 7, 2);
  ctx.restore();

  // ゲキチュウマイ度: このツールの看板なのでヒーロー扱いの専用パネル（右上）。
  // 機種を絞った単体カードでは3機種合算の意味がないためパネルごと出さない
  const slots = GAMES_ORDER.filter((g) => g in dataByGame);
  if (slots.length < 3) {
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = `600 13px ${NUM_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(dateStr, CARD_W - 44, 40);
    ctx.textAlign = 'left';
    return;
  }
  const power = gekichumaiPower(dataByGame);
  const panelW = 372;
  const panelX = W - 36 - panelW;
  const panelY = 10;
  const panelH = 100;

  // 斜めパネル（虹の縁光り）
  ctx.save();
  paraPath(ctx, panelX, panelY, panelW, panelH, 20);
  const pg = ctx.createLinearGradient(panelX, panelY, panelX, panelY + panelH);
  pg.addColorStop(0, 'rgba(255,255,255,0.10)');
  pg.addColorStop(1, 'rgba(255,255,255,0.035)');
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.shadowColor = 'rgba(180,160,255,0.5)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = rainbowGradient(ctx, panelX, panelY, panelW);
  ctx.lineWidth = 1.6;
  paraPath(ctx, panelX, panelY, panelW, panelH, 20);
  ctx.stroke();
  ctx.restore();

  // ラベル行: 和文＋欧文の二段構え
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText('ゲキチュ“ウマイ”度', panelX + 30, panelY + 10);
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.font = `700 9px ${FONT}`;
  drawTracked(ctx, 'GEKICHUMAI POWER', panelX + 31, panelY + 30, 2.2);

  if (power) {
    // 本体数字: ヘッダーで最大の要素にする。ランク到達時はランク色（虹/鉑/金/銀）
    const numColor = power.rank ? (power.rankColor ?? null) : '#f0f2ff';
    ctx.font = `italic 800 40px ${NUM_FONT}`;
    const vw = ctx.measureText(String(power.value)).width;
    drawRatingText(ctx, String(power.value), panelX + panelW - vw - 26, panelY + 16, 40, numColor);
    drawPowerBreakdown(ctx, panelX + 26, panelY + 62, panelW - 52, power);
    if (power.rank) {
      // ランク名は箱なしでダイヤ＋テキスト（虹バッジ廃止方針に合わせる）
      const isRainbow = power.rankColor === null;
      ctx.save();
      ctx.translate(panelX + 36, panelY + 46);
      ctx.rotate(Math.PI / 4);
      ctx.shadowColor = isRainbow ? '#ffffff' : power.rankColor;
      ctx.shadowBlur = 8;
      ctx.fillStyle = isRainbow ? rainbowGradient(ctx, -5, -5, 10) : power.rankColor;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = `800 15px ${FONT}`;
      ctx.fillText(power.rank, panelX + 48, panelY + 38);
    }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = `600 14px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText('3機種そろうと表示', panelX + panelW - 26, panelY + 40);
    ctx.textAlign = 'left';
  }

  // 日付はパネル下に小さく
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = `600 13px ${NUM_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(dateStr, panelX - 24, panelY + 72);
  ctx.textAlign = 'left';
}

// ---------------------------------------------------------------- summary

const SUMMARY_H = 675;

function drawSummary(ctx, dataByGame, { showBest, bestCount, nameOverride, sigStates }) {
  drawBaseBackground(ctx, CARD_W, SUMMARY_H);
  drawHeader(ctx, CARD_W, dataByGame, nameOverride);

  const top = 118;
  const colGap = 20;
  const sideM = 36;
  // 選択された機種だけを等分レイアウト（1機種なら全幅の単体カードになる）
  const games = GAMES_ORDER.filter((g) => g in dataByGame);
  const colW = (CARD_W - sideM * 2 - colGap * (games.length - 1)) / Math.max(1, games.length);
  games.forEach((game, i) => {
    const x = sideM + i * (colW + colGap);
    drawSummaryColumn(ctx, x, top, colW, SUMMARY_H - top - 44, game, dataByGame[game], {
      showBest,
      bestCount: bestCount === 'all' ? 10 : Math.min(bestCount, 10),
      sigState: sigStates?.[game],
    });
  });

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('GEKICHUMAI RATING CARD', CARD_W - 36, SUMMARY_H - 24);
  ctx.textAlign = 'left';

  if (allRainbow(dataByGame)) drawRainbowFrame(ctx, CARD_W, SUMMARY_H);
}

/**
 * 枠ごとの平均レートと目安の定数。空いている領域に小さく置く。
 * @param {'left'|'right'} align 右揃えなら x を右端として扱う
 */
function drawFrameStats(ctx, x, y, game, data, align = 'left') {
  const stats = frameStats(game, data);
  if (stats.length === 0) return;
  const digits = game === 'ongeki' ? 3 : game === 'chunithm' ? 2 : 0;
  const LABEL_FONT = `700 11px ${FONT}`;
  const NUM = `700 14px ${NUM_FONT}`;
  const NOTE_FONT = `600 11px ${FONT}`;
  // 平均値であることが一目で分かるようラベルに「平均」を入れ、
  // 定数の目安も「相当」と書く。列幅は実測して3行を揃える
  const rows = stats.map((s) => ({
    label: `${s.label} 平均`,
    avg: s.key === 'platinum' ? s.avg.toFixed(3) : s.avg.toFixed(digits),
    note: s.reqConst > 0 ? `${s.basis}で定数${s.reqConst.toFixed(1)}` : '',
  }));
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = LABEL_FONT;
  const labelW = Math.max(...rows.map((r) => ctx.measureText(r.label).width));
  ctx.font = NOTE_FONT;
  const noteW = Math.max(...rows.map((r) => ctx.measureText(r.note).width));
  ctx.font = NUM;
  const avgW = Math.max(...rows.map((r) => ctx.measureText(r.avg).width));
  const GAP = 10;
  const totalW = labelW + GAP + avgW + GAP + noteW;
  const left = align === 'right' ? x - totalW : x;
  rows.forEach((r, i) => {
    const ly = y + i * 18;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = LABEL_FONT;
    ctx.fillText(r.label, left, ly + 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = NUM;
    ctx.fillText(r.avg, left + labelW + GAP + avgW, ly);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.font = NOTE_FONT;
    ctx.fillText(r.note, left + labelW + GAP + avgW + GAP, ly + 2);
  });
  ctx.textAlign = 'left';
  ctx.restore();
}

/** ゲキチュウマイ度の内訳。機種色の積み上げバーと式で、どの機種がどれだけ
 *  寄与しているかを見せる */
function drawPowerBreakdown(ctx, x, y, w, power) {
  const total = power.parts.reduce((a, p) => a + p.value, 0);
  if (total <= 0) return;
  ctx.save();
  ctx.textBaseline = 'top';
  let bx = x;
  power.parts.forEach((p, i) => {
    const pw = (w * p.value) / total;
    ctx.fillStyle = GAME_META[p.game].themeColor;
    ctx.fillRect(bx, y, i === power.parts.length - 1 ? x + w - bx : pw - 2, 5);
    bx += pw;
  });
  let tx = x;
  power.parts.forEach((p, i) => {
    ctx.font = `700 11px ${FONT}`;
    if (i > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillText('＋', tx, y + 13);
      tx += ctx.measureText('＋').width + 1;
    }
    ctx.fillStyle = hexA(GAME_META[p.game].themeColor, 0.95);
    const label = `${GAME_META[p.game].short} `;
    ctx.fillText(label, tx, y + 13);
    tx += ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `700 12px ${NUM_FONT}`;
    const num = p.value.toLocaleString('en-US');
    ctx.fillText(num, tx, y + 12);
    tx += ctx.measureText(num).width + 3;
  });
  ctx.restore();
}

/** チェックサム未検証マーク（気休めの抑止。→ schema.js verifySignature） */
function drawSigWarning(ctx, x, y, sigState) {
  if (sigState !== 'invalid' && sigState !== 'missing') return;
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = sigState === 'invalid' ? 'rgba(255,150,70,0.9)' : 'rgba(255,255,255,0.35)';
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText(sigState === 'invalid' ? '⚠ 検証NG' : '未検証', x, y);
  ctx.restore();
}

function drawSummaryColumn(ctx, x, y, w, h, game, data, { showBest, bestCount, sigState }) {
  const meta = GAME_META[game];
  const cut = 22;

  ctx.save();
  panelPath(ctx, x, y, w, h, cut);
  const glass = ctx.createLinearGradient(x, y, x, y + h);
  glass.addColorStop(0, 'rgba(255,255,255,0.085)');
  glass.addColorStop(1, 'rgba(255,255,255,0.03)');
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // モチーフはパネル内にclipして描く
  panelPath(ctx, x, y, w, h, cut);
  ctx.clip();
  drawMotif(ctx, game, x, y, w, h, meta.themeColor);
  ctx.restore();

  ctx.save();
  ctx.shadowColor = meta.themeColor;
  ctx.shadowBlur = 12;
  ctx.fillStyle = meta.themeColor;
  ctx.fillRect(x, y + 8, 4, h - 16);
  ctx.restore();

  // パネル上辺に沿うテーマ色のアクセントライン
  ctx.fillStyle = hexA(meta.themeColor, 0.55);
  ctx.fillRect(x + 10, y, w - 46, 2);

  drawGameTag(ctx, x + 16, y + 16, game, meta);
  drawSigWarning(ctx, x + w - 26, y + 14, sigState);

  if (!data) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText('NO DATA', x + 22, y + 84);
    return;
  }

  const tier = tierOf(meta.tiers, data.rating);
  const ratingText = meta.formatRating(data.rating);
  const isRainbow = tier.color === null;

  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = `700 12px ${FONT}`;
  drawTracked(ctx, 'RATING', x + 22, y + 58, 3);

  drawRatingText(ctx, ratingText, x + 22, y + 78, 62, isRainbow ? null : tier.color);

  // 段位はレーティング数字の色で示すので、文字のバッジは出さない。
  // 空いた行に枠ごとの平均と目安の定数を置く
  const badgeY = y + 158;
  drawFrameStats(ctx, x + w - 22, y + 152, game, data, 'right');

  if (showBest && (data.best?.length ?? 0) + (data.recent?.length ?? 0) > 0) {
    let ry = badgeY + 54;
    // パネル下端からはみ出さない行数に自動クランプ
    const maxRows = Math.max(1, Math.floor((y + h - (ry + 22) - 14) / 30));
    const songs = mergedTop(data);
    const count = Math.min(bestCount, maxRows, songs.length);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = `700 12px ${FONT}`;
    drawTracked(ctx, `BEST ${count}`, x + 22, ry, 3);
    ry += 22;
    songs.slice(0, count).forEach((s, i) => {
      const rowH = 30;
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        paraPath(ctx, x + 16, ry - 5, w - 34, rowH - 4, 5);
        ctx.fill();
      }
      ctx.fillStyle = hexA(meta.themeColor, 0.9);
      ctx.font = `italic 800 15px ${NUM_FONT}`;
      ctx.fillText(String(i + 1).padStart(2, '0'), x + 24, ry);
      // 難易度色のバー
      ctx.fillStyle = diffStyleOf(s.difficulty).color;
      ctx.fillRect(x + 48, ry + 1, 4, 13);
      // チェックサムが合わないデータは整数Lv・レート値なしに格下げ（課金機能の
      // 「定数×リザルト」を検証できないデータに与えないため → docs/specs.md）
      const degraded = sigState === 'missing' || sigState === 'invalid';
      const rvText = !degraded && s.ratingValue != null
        ? formatSongRating(game, s.ratingValue) + (s.constUnknown ? '?' : '')
        : '-';
      const constText = !s.level ? '' : degraded
        ? String(Math.floor(s.level))
        : (s.level.toFixed ? s.level.toFixed(1) : String(s.level)) + (s.constUnknown ? '?' : '');
      // 右側（定数・レート値）の実寸を先に測り、残り全部を曲名に使う。
      // 固定幅で見積もると、入るはずの曲名まで省略されてしまう
      ctx.font = `700 14px ${NUM_FONT}`;
      const rvW = ctx.measureText(rvText).width;
      ctx.font = `700 12px ${NUM_FONT}`;
      const constW = constText ? ctx.measureText(constText).width + 12 : 0;
      const titleMaxW = w - 22 - rvW - constW - 12 - 60;

      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(truncate(ctx, s.title, titleMaxW), x + 60, ry + 1);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = `700 14px ${NUM_FONT}`;
      ctx.fillText(rvText, x + w - 22, ry + 1);
      if (constText) {
        ctx.fillStyle = hexA(diffStyleOf(s.difficulty).color, 0.85);
        ctx.font = `700 12px ${NUM_FONT}`;
        ctx.fillText(constText, x + w - 22 - rvW - 12, ry + 3);
      }
      ctx.textAlign = 'left';
      ry += rowH;
    });
  }
}

function ratingFill(ctx, color, x, y, sizePx = 62) {
  const g = ctx.createLinearGradient(x, y, x, y + sizePx);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, color);
  g.addColorStop(1, shade(color, -0.25));
  return g;
}

// ---------------------------------------------------------------- grid

const GRID_COLS = 6;
const GRID_SIDE = 36;
const GRID_GAP = 14;
const TILE_TEXT_H = 58;

// 全枠モードはタイル総数から列数を自動選択し、縦横比が約1:1.8
// （スマホ全画面比に近く、Xタイムラインでも破綻しにくい）に寄せる
function gridLayoutOf(bestCount, dataByGame) {
  if (bestCount !== 'all') return { W: CARD_W, cols: GRID_COLS };
  const TILE = 150; // タイルの目標サイズを固定し、列数で幅を決める
  let pick = { W: 1680, cols: 10, d: Infinity };
  for (let cols = 8; cols <= 14; cols++) {
    const W = GRID_SIDE * 2 + cols * TILE + (cols - 1) * GRID_GAP;
    const H = gridTotalHeight(dataByGame ?? {}, 'all', W, cols);
    const d = Math.abs(H / W - 1.8);
    if (d < pick.d) pick = { W, cols, d };
  }
  return pick;
}

function tileWidth(W, cols) {
  return (W - GRID_SIDE * 2 - GRID_GAP * (cols - 1)) / cols;
}

/** 表示する曲数。bestCount='all' なら機種の枠の定義どおり
 *  （ベスト全曲＋新曲枠＋プラチナ枠(オンゲキ)も表示） */
function frameCounts(d, bestCount) {
  const nBest = bestCount === 'all' ? d.best.length : Math.min(bestCount, mergedTop(d).length);
  const nRec = bestCount === 'all' ? (d.recent?.length ?? 0) : 0;
  const nPlat = bestCount === 'all' ? (d.platinum?.length ?? 0) : 0;
  return { nBest, nRec, nPlat };
}

/** 曲数を絞って出すときは枠を分けず、旧曲＋新曲の単曲レート上位を並べる
 *  （枠ごとに見たいときは「全枠」を使う） */
function mergedTop(d) {
  return [...(d.best ?? []), ...(d.recent ?? [])]
    .slice()
    .sort((a, b) => (b.ratingValue ?? -1) - (a.ratingValue ?? -1));
}

function rowsHeight(n, W, cols) {
  return Math.ceil(n / cols) * (tileWidth(W, cols) + TILE_TEXT_H + GRID_GAP);
}

function gridSectionHeight(d, bestCount, W, cols) {
  const { nBest, nRec, nPlat } = frameCounts(d, bestCount);
  const groups = [Math.max(1, nBest)];
  if (nRec) groups.push(nRec);
  if (nPlat) groups.push(nPlat);
  const labeled = groups.length > 1;
  let h = 86;
  groups.forEach((n, i) => {
    h += (labeled ? 26 : 0) + rowsHeight(n, W, cols) + (i < groups.length - 1 ? 14 : 0);
  });
  return h;
}

function gridTotalHeight(dataByGame, bestCount, W, cols) {
  let h = 118; // ヘッダー
  for (const g of GAMES_ORDER) {
    const d = dataByGame[g];
    if (!d) continue;
    h += gridSectionHeight(d, bestCount, W, cols) + 18;
  }
  return h + 30;
}

async function drawGrid(ctx, W, H, dataByGame, { bestCount, cols, showScore, nameOverride, sigStates }) {
  drawBaseBackground(ctx, W, H);
  drawHeader(ctx, W, dataByGame, nameOverride);

  let y = 118;
  for (const game of GAMES_ORDER) {
    const data = dataByGame[game];
    if (!data) continue;
    y = await drawGridSection(ctx, W, cols, y, game, data, {
      bestCount, showScore, sigState: sigStates?.[game],
    });
    y += 18;
  }

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('GEKICHUMAI RATING CARD', W - 36, H - 24);
  ctx.textAlign = 'left';

  if (allRainbow(dataByGame)) drawRainbowFrame(ctx, W, H);
}

/** 機種セクションの背景・見出し・レーティング（グリッドと定数表で共通） */
function drawSectionChrome(ctx, W, y, secH, game, data, sigState, showStats = true) {
  const meta = GAME_META[game];
  const x = GRID_SIDE;
  const w = W - GRID_SIDE * 2;

  // セクション背景（機種色のティント＋モチーフ）
  ctx.save();
  panelPath(ctx, x - 10, y, w + 20, secH, 26);
  const tint = ctx.createLinearGradient(x, y, x, y + secH);
  tint.addColorStop(0, hexA(meta.themeColor, 0.10));
  tint.addColorStop(0.25, 'rgba(255,255,255,0.045)');
  tint.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.strokeStyle = hexA(meta.themeColor, 0.35);
  ctx.lineWidth = 1;
  ctx.stroke();
  panelPath(ctx, x - 10, y, w + 20, secH, 26);
  ctx.clip();
  drawMotif(ctx, game, x, y, w, Math.min(secH, 240), meta.themeColor);
  ctx.restore();

  // セクションヘッダー
  ctx.save();
  ctx.shadowColor = meta.themeColor;
  ctx.shadowBlur = 12;
  ctx.fillStyle = meta.themeColor;
  ctx.fillRect(x - 10, y + 10, 4, 46);
  ctx.restore();

  drawGameTag(ctx, x + 14, y + 18, game, meta, 30);

  // 枠の平均はレーティングカードの情報。定数表・バージョン別・プレートでは出さない
  if (showStats) drawFrameStats(ctx, x + 250, y + 22, game, data, 'left');

  const tier = tierOf(meta.tiers, data.rating);
  const isRainbow = tier.color === null;
  const ratingText = meta.formatRating(data.rating);
  ctx.font = `italic 800 38px ${NUM_FONT}`;
  const rw = ctx.measureText(ratingText).width;
  const rx = W - GRID_SIDE - rw - 16;
  drawRatingText(ctx, ratingText, rx, y + 14, 38, isRainbow ? null : tier.color);
  drawSigWarning(ctx, rx - 20, y + 26, sigState);
}

async function drawGridSection(ctx, W, cols, y, game, data, { bestCount, showScore, sigState }) {
  const meta = GAME_META[game];
  const { nBest, nRec, nPlat } = frameCounts(data, bestCount);
  const secH = gridSectionHeight(data, bestCount, W, cols);
  const x = GRID_SIDE;
  drawSectionChrome(ctx, W, y, secH, game, data, sigState);

  // タイル（全枠モードでは BEST / NEW / P-SCORE をサブ見出し（定員つき）で描く）
  const tileW = tileWidth(W, cols);
  // チェックサムが合わないデータは整数Lv・レート値なしに格下げ（→ docs/specs.md）
  const degraded = sigState === 'missing' || sigState === 'invalid';
  const drawGroup = async (list, count, startY, label, cap, mode) => {
    let ty = startY;
    if (label) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = `800 13px ${FONT}`;
      drawTracked(ctx, cap ? `${label} ${count}/${cap}` : `${label} ${count}`, x + 4, ty, 3);
      ty += 26;
    }
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const tx = x + col * (tileW + GRID_GAP);
      await drawTile(ctx, tx, ty, tileW, game, meta, list[i], i, showScore, mode, degraded);
      if (col === cols - 1) ty += tileW + TILE_TEXT_H + GRID_GAP;
    }
    if (count % cols !== 0) ty += tileW + TILE_TEXT_H + GRID_GAP;
    return ty;
  };

  let ty = y + 86;
  const caps = meta.frames ?? {};
  if (nRec > 0 || nPlat > 0) {
    ty = await drawGroup(data.best, nBest, ty, 'BEST', caps.best);
    if (nRec > 0) {
      ty += 14;
      ty = await drawGroup(data.recent, nRec, ty, 'NEW', caps.recent);
    }
    if (nPlat > 0) {
      ty += 14;
      await drawGroup(data.platinum, nPlat, ty, 'P-SCORE', caps.platinum, 'platinum');
    }
  } else {
    await drawGroup(mergedTop(data), nBest, ty, null);
  }

  return y + secH;
}

/** 難易度の表示スタイル（各機種おおむね共通の色文法） */
const DIFF_STYLE = {
  BASIC: { label: 'BAS', color: '#66bb6a' },
  ADVANCED: { label: 'ADV', color: '#ffa726' },
  EXPERT: { label: 'EXP', color: '#ff7b7b' },
  MASTER: { label: 'MAS', color: '#ab7ee0' },
  'Re:MASTER': { label: 'Re:M', color: '#e6c9ff' },
  // ULTIMAは黒地に濃い赤の公式配色。EXPERTを明るい赤に寄せ、こちらは
  // 彩度の高い深紅にして、暗い背景でも沈まずに区別できるようにする
  ULTIMA: { label: 'ULT', color: '#e01235' },
  // オンゲキのLUNATICはmaimaiのRe:MASTERと同じ位置づけなので淡い紫に寄せる
  LUNATIC: { label: 'LUN', color: '#e6c9ff' },
};

function diffStyleOf(difficulty) {
  return DIFF_STYLE[difficulty] ?? { label: difficulty?.slice(0, 4) ?? '?', color: '#9aa3b8' };
}

/** マーク（FB/FC/AB・FC/AP/FS等）のチップ。左上が (x, y) */
function drawMarkChips(ctx, x, y, song, fontPx = 11) {
  if (!(song.fullBell || song.clearMark || song.comboMark || song.syncMark)) return;
  const parts = [];
  if (song.fullBell) parts.push(['FB', '#5fd4e8']);
  if (song.clearMark) parts.push([song.clearMark, '#ffd97a']);
  if (song.comboMark) parts.push([song.comboMark, song.comboMark.startsWith('AP') ? '#ffb84d' : '#7ee08a']);
  if (song.syncMark) parts.push([song.syncMark, '#7fb8ff']);
  ctx.font = `800 ${fontPx}px ${NUM_FONT}`;
  const tw = parts.reduce((a, [t]) => a + ctx.measureText(t).width + 6, 10);
  ctx.save();
  paraPath(ctx, x, y, tw, fontPx + 7, 5);
  ctx.fillStyle = 'rgba(11,14,29,0.85)';
  ctx.fill();
  ctx.restore();
  let mx = x + 8;
  for (const [t, c] of parts) {
    ctx.fillStyle = c;
    ctx.fillText(t, mx, y + 3);
    mx += ctx.measureText(t).width + 6;
  }
}

async function drawTile(ctx, x, y, w, game, meta, song, index, showScore, mode, degraded = false) {
  const diff = diffStyleOf(song.difficulty);
  const isPlatinum = mode === 'platinum';

  // ジャケット＋難易度色の縁。虹★5は枠自体を虹にして特別扱いする
  const rainbowTile = mode === 'platinum' && isRainbowStar(song) && STAR_STYLE !== 'subtle';
  if (rainbowTile && STAR_STYLE === 'max') {
    // 外周にうっすら虹の光を回す
    ctx.save();
    ctx.shadowColor = 'rgba(255,255,255,0.85)';
    ctx.shadowBlur = 16;
    roundRectPath(ctx, x - 2, y - 2, w + 4, w + 4, 7);
    ctx.strokeStyle = rainbowGradient(ctx, x, y, w);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }
  await drawJacket(ctx, x, y, w, song, meta.themeColor);
  ctx.save();
  roundRectPath(ctx, x + 1, y + 1, w - 2, w - 2, 5);
  if (rainbowTile) {
    ctx.strokeStyle = rainbowGradient(ctx, x, y, w);
    ctx.lineWidth = 3.5;
    ctx.shadowColor = 'rgba(255,255,255,0.6)';
    ctx.shadowBlur = STAR_STYLE === 'max' ? 10 : 6;
  } else {
    ctx.strokeStyle = diff.color;
    ctx.lineWidth = 2.5;
  }
  ctx.stroke();
  ctx.restore();
  if (rainbowTile && STAR_STYLE === 'max') {
    // 四隅のきらめき
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 8;
    for (const [cx, cy, r] of [[x + 6, y + 6, 3.5], [x + w - 6, y + w - 6, 3], [x + w - 10, y + 10, 2]]) {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a2 = (Math.PI / 4) * i;
        const rr = i % 2 === 0 ? r : r * 0.35;
        const px = cx + Math.cos(a2) * rr;
        const py = cy + Math.sin(a2) * rr;
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 順位チップ（ジャケット左上）
  ctx.save();
  paraPath(ctx, x - 3, y + 6, 40, 22, 6);
  ctx.fillStyle = 'rgba(11,14,29,0.85)';
  ctx.fill();
  ctx.fillStyle = hexA(meta.themeColor, 1);
  ctx.font = `italic 800 14px ${NUM_FONT}`;
  ctx.fillText(`#${index + 1}`, x + 6, y + 10);
  ctx.restore();

  // ランクチップ（ジャケット右上）。プラチナ枠は☆数を出す
  {
    const rainbowStar = isPlatinum && isRainbowStar(song);
    const label = isPlatinum ? `★${song.stars ?? 0}` : rankOf(game, song.score);
    const rc = isPlatinum
      ? (rainbowStar ? null : song.stars >= 5 ? '#ffd54f' : '#ffe9a3')
      : rankColor(rankOf(game, song.score));
    ctx.font = `italic 800 13px ${NUM_FONT}`;
    const tw = ctx.measureText(label).width + 16;
    ctx.save();
    paraPath(ctx, x + w - tw + 2, y + 6, tw, 20, 5);
    ctx.fillStyle = 'rgba(11,14,29,0.85)';
    ctx.fill();
    if (rainbowStar) {
      if (STAR_STYLE !== 'subtle') {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = rainbowGradient(ctx, x + w - tw, y + 6, tw);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = rainbowGradient(ctx, x + w - tw, y + 6, tw);
      ctx.lineWidth = STAR_STYLE === 'max' ? 2.2 : 1.6;
      ctx.shadowColor = 'rgba(255,255,255,0.75)';
      ctx.shadowBlur = STAR_STYLE === 'max' ? 12 : 8;
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = rc === null ? rainbowGradient(ctx, x + w - tw, y + 6, tw, RAINBOW_SOFT) : rc;
    ctx.font = `italic 800 13px ${NUM_FONT}`;
    ctx.fillText(label, x + w - tw + 10, y + 9);
  }

  // レート値（ジャケット右下に重ねる）。格下げ時は出さない。定数未確定は「?」付き
  if (!degraded && song.ratingValue != null) {
    const t = formatSongRating(game, song.ratingValue) + (song.constUnknown ? '?' : '');
    ctx.font = `italic 800 16px ${NUM_FONT}`;
    const tw = ctx.measureText(t).width + 18;
    ctx.save();
    paraPath(ctx, x + w - tw - 2, y + w - 26, tw, 22, 6);
    ctx.fillStyle = 'rgba(11,14,29,0.85)';
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(t, x + w - tw + 8, y + w - 22);
  }

  // 曲名
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(truncate(ctx, song.title, w), x, y + w + 8);

  // マーク（オンゲキ: FB/FC/AB、maimai: FC/AP/FS等）はジャケット左下のチップに
  drawMarkChips(ctx, x - 3, y + w - 24, song);

  // 難易度＋定数（左・難易度色）／スコア（右）
  ctx.font = `800 13px ${NUM_FONT}`;
  ctx.fillStyle = diff.color;
  // 定数未確定（DB側is_unknown）は「12.7?」のように表示
  const diffText = song.level
    ? (degraded
      ? `${diff.label} ${Math.floor(song.level)}`
      : `${diff.label} ${song.level.toFixed ? song.level.toFixed(1) : song.level}${song.constUnknown ? '?' : ''}`)
    : diff.label;
  ctx.fillText(diffText, x, y + w + 27);
  if (showScore) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = `600 12px ${NUM_FONT}`;
    ctx.textAlign = 'right';
    // プラチナは素点より達成率のほうが意味を読み取りやすい
    const scoreText = isPlatinum && song.scoreMax
      ? `${((song.score / song.scoreMax) * 100).toFixed(2)}%`
      : formatScore(game, song.score);
    ctx.fillText(scoreText, x + w, y + w + 29);
    ctx.textAlign = 'left';
  }
}

// ---------------------------------------------------------------- 定数表

// 対象曲を譜面定数ごとにまとめ、定数ラベル→ジャケット（スコアを重ねる）の順に流し込む。
// データの入口はレーティング対象曲ページのみ。全曲取得（任意）もそこから始めた実行に限る（→ docs/specs.md）。
// プラチナ枠はスコアの意味が違う（PS）ので混ぜない
const CT_LABEL_W = 70;
const CT_GAP = 8;
const CT_TITLE_H = 20;
const CT_ROW_GAP = 8;
// タイルはレーティングカード（全枠）のタイルと同じ大きさにする。画像の幅も全枠の
// 標準（10列）に合わせるので、画面でもカードと同じ大きさに見える
const CT_TILE = 150;
export const TABLE_W = GRID_SIDE * 2 + 10 * CT_TILE + 9 * 14;
// 1行が高くなったぶん、縦に伸びすぎて画像全体が縮小されないよう行数の上限は低めにする
const CT_MAX_ROWS = 100;

function ctTileW() {
  return CT_TILE;
}

/** ラベル（定数 or バージョン）とタイルの配置（セクション内容の左上を原点とする） */
function ctLayout(data, W, degraded, range, groupBy = 'const') {
  const labelW = ctLabelW(groupBy);
  const tileW = ctTileW(W, groupBy);
  const right = W - GRID_SIDE * 2;
  const pitch = tileW + CT_TITLE_H + CT_ROW_GAP;
  const items = [];
  let cx = 0;
  let cy = 0;
  const newline = () => {
    cx = 0;
    cy += pitch;
  };
  let cutRows = 0;
  for (const g of groupsOf(data, degraded, range, groupBy)) {
    // 行数にも上限を置く。グループごとに行を改めるので、広い範囲を選ぶと譜面数の
    // 上限より先に縦が伸びきり、画像全体が縮小されて読めなくなる
    if (cy / pitch >= CT_MAX_ROWS) {
      cutRows += g.songs.length;
      continue;
    }
    // グループ（定数・版）ごとに行を改める。前のグループの続きから次が始まると、
    // どのタイルがどのラベルのものか追いにくい。難易度はタイルの枠の色で見分ける
    if (cx > 0) newline();
    items.push({ kind: 'label', x: cx, y: cy, label: g.label });
    cx += labelW;
    for (const song of g.songs) {
      if (cx + CT_GAP + tileW > right + 0.5) {
        newline();
        cx = labelW; // 折り返しはラベル列の右から続ける
      }
      items.push({ kind: 'tile', x: cx + CT_GAP, y: cy, song });
      cx += CT_GAP + tileW;
    }
  }

  return { items, tileW, labelW, height: items.length ? cy + pitch : 0, cutRows };
}

// 1枚に描く譜面の上限（キャンバスの最大サイズを超えないため。定数の高い順に残す）
export const CT_MAX_SONGS = 1000;

/**
 * 定数表に載せる譜面。対象曲（ベスト枠・新曲枠）と全曲取得の対象外譜面（extra）を合わせ、
 * 定数の範囲 range で絞る（min/max が無い側は無制限）。
 * チェックサム不一致のデータは対象曲だけにする（extraは署名の外に置けないため）
 * @param {{ min?: number|null, max?: number|null, diff?: number|null }} [range] diff は DIFF_ORDER の段
 * @returns {{ songs: object[], truncated: number }}
 */
export function constTableSongs(data, range = {}, degraded = false) {
  const targets = [...(data.best ?? []), ...(data.recent ?? [])];
  // unplayed は「未プレイも出す」のときにツールが定数DBから足す譜面（score は -1）
  const extra = degraded ? [] : [...(data.extra ?? []), ...(data.unplayed ?? [])];
  const lv = (s) => (typeof s.level === 'number' ? s.level : 0);
  // 検証NGのデータは定数を整数Lvに落として見せる方針なので、小数の定数で絞ると
  // 範囲を動かして定数を逆算できてしまう。範囲は無視して対象曲を全部出す
  const lo = !degraded && Number.isFinite(range?.min) ? range.min : -Infinity;
  const hi = !degraded && Number.isFinite(range?.max) ? range.max : Infinity;
  // 難易度は1つでも複数でも受ける
  const diffOk = (s) => range?.diff == null || [].concat(range.diff).includes(DIFF_ORDER[s.difficulty] ?? 9);
  // 版の絞り込みは上限で切る前に効かせる（後で絞ると、定数の低い版が上限に押し出されて消える）
  const verOk = (s) => range?.version == null || (typeof s.version === 'string' && s.version.trim() === range.version);
  const picked = [...targets, ...extra].filter((s) => lv(s) >= lo - 1e-9 && lv(s) <= hi + 1e-9 && diffOk(s) && verOk(s));
  // 同じ譜面（曲名・難易度・STD/DX）が重なったらスコアの高い方を残す
  const seen = new Map();
  for (const s of picked) {
    const k = `${s.title}|${s.difficulty}|${s.dx ? 1 : 0}`;
    const prev = seen.get(k);
    if (!prev || s.score > prev.score) seen.set(k, s);
  }
  // 達成の条件は、同じ譜面を1つにまとめた後で見る（低い方のスコアで未達と判定しないため）
  const songs = [...seen.values()].filter((s) => meetsCond(data.game, s, range?.cond))
    .sort((a, b) => lv(b) - lv(a) || b.score - a.score);
  const truncated = Math.max(0, songs.length - CT_MAX_SONGS);
  return { songs: songs.slice(0, CT_MAX_SONGS), truncated };
}

/** 定数表の譜面を譜面定数の降順にまとめる。
 *  チェックサム不一致のデータは定数を出さず整数Lvでまとめる（→ docs/specs.md） */
// 難易度の並び（上の難易度が先）。機種ごとの最上位（Re:MASTER / ULTIMA / LUNATIC）は同じ段に置く
const DIFF_ORDER = { 'Re:MASTER': 0, ULTIMA: 0, LUNATIC: 0, MASTER: 1, EXPERT: 2, ADVANCED: 3, BASIC: 4 };
/** 譜面を難易度ごとに分ける（グループ内の並び順は保つ） */
function splitByDifficulty(songs) {
  const m = new Map();
  for (const s of songs) {
    if (!m.has(s.difficulty)) m.set(s.difficulty, []);
    m.get(s.difficulty).push(s);
  }
  return [...m.entries()].sort((a, b) => (DIFF_ORDER[a[0]] ?? 9) - (DIFF_ORDER[b[0]] ?? 9)).map(([, v]) => v);
}

export function constGroups(data, degraded = false, range = {}) {
  const groups = new Map();
  for (const s of constTableSongs(data, range, degraded).songs) {
    const lv = typeof s.level === 'number' && s.level > 0 ? s.level : null;
    let key;
    let label;
    let sortKey;
    if (lv === null) {
      key = '?';
      label = '?';
      sortKey = -1;
    } else if (degraded || !s.isConstant) {
      const n = Math.floor(lv);
      key = `lv${n}`;
      label = String(n);
      sortKey = n + 0.95;
    } else {
      const unknown = !!s.constUnknown;
      key = `${lv.toFixed(1)}${unknown ? '?' : ''}`;
      label = key;
      // 同じ定数なら確定値の行を先に置く
      sortKey = Math.round(lv * 10) / 10 - (unknown ? 0.001 : 0);
    }
    if (!groups.has(key)) groups.set(key, { key, label, sortKey, songs: [] });
    groups.get(key).songs.push(s);
  }
  const out = [...groups.values()].sort((a, b) => b.sortKey - a.sortKey);
  for (const g of out) g.songs.sort((a, b) => b.score - a.score);
  return out;
}

// ---- バージョン別（譜面を収録バージョンごとにまとめる） ----
// 版の並びは reiwa.f5.si の定数DBの version 表記に合わせる（新しい版が先）。
// 版は取得スクリプトが定数DBから付ける。版が付いていない譜面（定数DBに無い曲や、
// 版を付ける前の版のスクリプトで取った対象曲）は、置き場が無いので出さない。
const VERSION_ORDER = {
  maimai: [
    'でらっくす CiRCLE PLUS', 'でらっくす CiRCLE', 'でらっくす PRiSM PLUS', 'でらっくす PRiSM',
    'でらっくす BUDDiES PLUS', 'でらっくす BUDDiES', 'でらっくす FESTiVAL PLUS', 'でらっくす FESTiVAL',
    'でらっくす UNiVERSE PLUS', 'でらっくす UNiVERSE', 'でらっくす Splash PLUS', 'でらっくす Splash',
    'でらっくす MAGiCAL', 'でらっくす PLUS', 'でらっくす',
    'FiNALE', 'MiLK PLUS', 'MiLK', 'MURASAKi PLUS', 'MURASAKi',
    'PiNK PLUS', 'PiNK', 'ORANGE PLUS', 'ORANGE', 'GreeN PLUS', 'GreeN', 'PLUS', '',
  ],
  ongeki: [
    'Re:Fresh Act.2', 'Re:Fresh', 'bright MEMORY Act.3', 'bright MEMORY Act.2', 'bright MEMORY Act.1',
    'bright', 'R.E.D. PLUS', 'R.E.D.', 'SUMMER PLUS', 'SUMMER', 'PLUS', '',
  ],
  chunithm: [
    'Mate PLUS', 'Mate', 'X-VERSE-X', 'X-VERSE', 'VERSE', 'LUMINOUS PLUS', 'LUMINOUS', 'SUN PLUS', 'SUN', 'NEW PLUS', 'NEW',
    'PARADISE LOST', 'PARADISE', 'CRYSTAL PLUS', 'CRYSTAL', 'AMAZON PLUS', 'AMAZON',
    'STAR PLUS', 'STAR', 'AIR PLUS', 'AIR', 'PLUS', '',
  ],
};
/** 版の選択肢（新しい版が先）。value は定数DBの表記、label は表に出す短い名前 */
export function versionChoices(game) {
  return (VERSION_ORDER[game] ?? []).map((v) => ({ value: v, label: shortVersion(game, v) }));
}
function versionIndex(game, v) {
  const order = VERSION_ORDER[game] ?? [];
  const i = order.indexOf(v);
  return i >= 0 ? i : order.length + 1; // 並びに無い版は末尾へ
}
function shortVersion(game, v) {
  // 定数DBは最初の版（無印）を空文字で持つ
  if (v === '') return '無印';
  if (game === 'maimai') {
    // 「でらっくす」は長いので省く。省くと旧筐体の「PLUS」と同じ表記になる版はそのまま出す
    const s = v.replace(/^でらっくす\s*/, '');
    return s && s !== 'PLUS' ? s : v;
  }
  return v;
}
/** 譜面（対象曲＋全曲取得分）を収録バージョンごとにまとめる。版を持たない譜面は除く。
 *  チェックサム不一致のデータは全曲取得分を使わず、対象曲だけでまとめる */
export function versionGroups(data, degraded = false, range = {}) {
  const groups = new Map();
  for (const s of constTableSongs(data, range, degraded).songs) {
    // 空文字は最初の版（無印）なので捨てない。版が分からない譜面（null等）だけ除く
    if (typeof s.version !== 'string') continue;
    const v = s.version.trim();
    if (!groups.has(v)) groups.set(v, { key: v, label: shortVersion(data.game, v), version: v, songs: [] });
    groups.get(v).songs.push(s);
  }
  const lv = (s) => (typeof s.level === 'number' ? s.level : 0);
  const out = [...groups.values()].sort((a, b) =>
    versionIndex(data.game, a.version) - versionIndex(data.game, b.version) || a.version.localeCompare(b.version));
  // 検証NGのデータは定数を見せない方針なので、定数順に並べず（並びから定数の大小が読める）スコア順にする
  const byDiff = range?.sort === 'diff';
  const byScore = range?.sort === 'score' ? -1 : range?.sort === 'scoreAsc' ? 1 : 0;
  for (const g of out) {
    g.songs.sort((a, b) => (byScore ? byScore * (a.score - b.score) : 0)
      || (byDiff ? (DIFF_ORDER[a.difficulty] ?? 9) - (DIFF_ORDER[b.difficulty] ?? 9) : 0)
      || (degraded ? 0 : lv(b) - lv(a)) || b.score - a.score);
  }
  return out;
}

/** 定数別／バージョン別で共通に使うグループ化の振り分け */
function groupsOf(data, degraded, range, groupBy) {
  return groupBy === 'version' ? versionGroups(data, degraded, range) : constGroups(data, degraded, range);
}
/** ラベル列の幅。バージョン名は長いので広めにとる */
function ctLabelW(groupBy) {
  return groupBy === 'version' ? 128 : CT_LABEL_W;
}

// 上限で切った譜面があるときの注記の高さ（表が範囲を網羅していると誤解させない）
const CT_NOTE_H = 30;
function ctSectionHeight(d, W, degraded, range, groupBy = 'const') {
  const { height: h, cutRows } = ctLayout(d, W, degraded, range, groupBy);
  const cut = constTableSongs(d, range, degraded).truncated + cutRows;
  // バージョン別で中身が空のとき（全曲取得していない等）は注記の分の高さを確保する
  const emptyNote = groupBy === 'version' && h === 0 ? CT_NOTE_H : 0;
  return 86 + h + 4 + (cut ? CT_NOTE_H : 0) + emptyNote;
}

function isDegraded(sigState) {
  return sigState === 'missing' || sigState === 'invalid';
}

function ctTotalHeight(dataByGame, W, sigStates, range, groupBy = 'const') {
  let h = 118;
  for (const g of GAMES_ORDER) {
    const d = dataByGame[g];
    if (!d) continue;
    h += ctSectionHeight(d, W, isDegraded(sigStates?.[g]), range, groupBy) + 18;
  }
  return h + 30;
}

/** ジャケット上に重ねるスコア。1,000,000以上は下4桁を「'2688」と縮めて詰める
 *  （定数表で桁が揃い、上位帯の差が読み取りやすい） */
export function compactScore(game, score) {
  if (game === 'maimai') return score.toFixed(4);
  if (score >= 1000000) return `'${String(score % 10000).padStart(4, '0')}`;
  return String(score);
}

async function drawConstTable(ctx, W, H, dataByGame, { nameOverride, sigStates, range, groupBy = 'const' }) {
  drawBaseBackground(ctx, W, H);
  drawHeader(ctx, W, dataByGame, nameOverride);
  let y = 118;
  for (const game of GAMES_ORDER) {
    const data = dataByGame[game];
    if (!data) continue;
    y = await drawConstSection(ctx, W, y, game, data, sigStates?.[game], range, groupBy);
    y += 18;
  }
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('GEKICHUMAI RATING CARD', W - 36, H - 24);
  ctx.textAlign = 'left';
  if (allRainbow(dataByGame)) drawRainbowFrame(ctx, W, H);
}

async function drawConstSection(ctx, W, y, game, data, sigState, range, groupBy = 'const') {
  const meta = GAME_META[game];
  const degraded = isDegraded(sigState);
  const secH = ctSectionHeight(data, W, degraded, range, groupBy);
  drawSectionChrome(ctx, W, y, secH, game, data, sigState, false);

  const { items, tileW, labelW, cutRows } = ctLayout(data, W, degraded, range, groupBy);
  const ox = GRID_SIDE;
  const oy = y + 86;
  for (const it of items) {
    if (it.kind === 'label') drawConstLabel(ctx, ox + it.x, oy + it.y, labelW, tileW, it.label, meta.themeColor);
    else {
      await drawConstTile(ctx, ox + it.x, oy + it.y, tileW, game, meta, it.song);
      // 同じ曲の別譜面を見分けられるよう、STD/DX（maimai）と定数を札で出す。定数表は行の
      // ラベルが定数なので定数は省く。検証NGのデータは定数を見せない方針なので出さない
      drawTileTag(ctx, ox + it.x, oy + it.y, tileW, it.song, {
        showDx: game === 'maimai', showLevel: groupBy === 'version' && !degraded && it.song.isConstant !== false,
      });
    }
  }
  if (groupBy === 'version' && items.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = `600 14px ${FONT}`;
    ctx.textAlign = 'left';
    // 絞り込みで0件になっただけのときに「取り直して」と言うと、取り直しても変わらず混乱させる
    const narrowed = range?.diff != null || range?.version != null || !!range?.cond || Number.isFinite(range?.min) || Number.isFinite(range?.max);
    const any = narrowed && versionGroups(data, degraded, {}).length > 0;
    ctx.fillText(any
      ? 'この絞り込み（定数の範囲・難易度・バージョン・達成）に合う譜面がありません'
      : 'バージョン別に出せる譜面がありません。ブックマークレットで取得し直してください（「全曲も取得する」を選ぶと全曲が出ます）', ox, oy);
  }
  const cut = constTableSongs(data, range, degraded).truncated + cutRows;
  if (cut) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = `600 14px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`ほか${cut}譜面は省略（範囲を狭めると表示されます）`, ox, y + secH - 14);
  }
  return y + secH;
}

function drawConstLabel(ctx, x, y, w, h, label, themeColor) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fillStyle = 'rgba(245,247,255,0.94)';
  ctx.shadowColor = hexA(themeColor, 0.6);
  ctx.shadowBlur = 10;
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRectPath(ctx, x + 4, y + 4, w - 8, h - 8, 5);
  ctx.strokeStyle = '#1a1f36';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  let size = 28;
  ctx.font = `italic 900 ${size}px ${NUM_FONT}`;
  while (ctx.measureText(label).width > w - 14 && size > 12) {
    size -= 2;
    ctx.font = `italic 900 ${size}px ${NUM_FONT}`;
  }
  ctx.fillStyle = '#12162a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

async function drawConstTile(ctx, x, y, w, game, meta, song) {
  const diff = diffStyleOf(song.difficulty);
  await drawJacket(ctx, x, y, w, song, meta.themeColor);

  // スコアを読めるよう、下半分を暗くする
  ctx.save();
  roundRectPath(ctx, x, y, w, w, 6);
  ctx.clip();
  const shadeG = ctx.createLinearGradient(x, y + w * 0.3, x, y + w);
  shadeG.addColorStop(0, 'rgba(8,10,22,0)');
  shadeG.addColorStop(1, 'rgba(8,10,22,0.72)');
  ctx.fillStyle = shadeG;
  ctx.fillRect(x, y, w, w);
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x + 1, y + 1, w - 2, w - 2, 5);
  ctx.strokeStyle = diff.color;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  if (song.unplayed) {
    // 未プレイはプレイ済みと一目で区別できるよう、全体を暗くしてスコアの代わりに印を出す
    ctx.save();
    roundRectPath(ctx, x, y, w, w, 6);
    ctx.fillStyle = 'rgba(8,10,22,0.62)';
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `700 ${Math.round(w * 0.17)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('未プレイ', x + w / 2, y + w - Math.round(w * 0.17) - 10);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(truncate(ctx, song.title, w), x, y + w + 4);
    return;
  }
  if (!song.hideMarks) drawMarkChips(ctx, x - 3, y + 5, song, 10);

  // スコア（ランク色。SSS+は虹）
  const text = compactScore(game, song.score);
  let size = Math.round(w * 0.27);
  ctx.font = `italic 900 ${size}px ${NUM_FONT}`;
  while (ctx.measureText(text).width > w - 10 && size > 10) {
    size -= 1;
    ctx.font = `italic 900 ${size}px ${NUM_FONT}`;
  }
  const tw = ctx.measureText(text).width;
  const sx = x + (w - tw) / 2;
  const sy = y + w - size - 10;
  const rc = rankColor(rankOf(game, song.score));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(8,10,22,0.9)';
  ctx.strokeText(text, sx, sy);
  ctx.fillStyle = rc === null ? rainbowGradient(ctx, sx, sy, tw, RAINBOW_SOFT) : rc;
  ctx.fillText(text, sx, sy);
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(truncate(ctx, song.title, w), x, y + w + 4);
}

// ---------------------------------------------------------------- プレート進捗（maimai）

// 近いプレートを大きく、遠いものは小さくまとめ、選んだプレートは難易度ごとの進み具合と
// 残り譜面のタイルで見せる（全プレートを同じ大きさで並べると、近い遠いが読み取れない）。
// 達成状況の計算は src/plates.js。対象譜面の母数は定数DB（ツール側で取得）から取る
const PL_TOP_N = 6;
const PL_CARD_H = 104;
const PL_CARD_GAP = 10;
const PL_CHIP_COLS = 3;
const PL_CHIP_H = 44;
const PL_DONE_COLS = 12;
const PL_DONE_H = 30;
const PL_BAR_H = 28;
const PL_TILE_MAX = 360;
const PL_HEAD_H = 34;

/** 残り譜面をタイル用の曲データにする（未プレイは定数表の未プレイと同じ見た目になる） */
function plateTileSong(c) {
  // マークの札は種類ごとの札（drawPlateTilePips）と場所が重なり、内容も同じなので出さない
  const extra = { dx: c.dx, level: c.level, levelUnknown: c.levelUnknown, plateOk: c.ok, hideMarks: true };
  return c.played
    ? { ...c.played, ...extra }
    : { title: c.title, difficulty: c.difficulty, score: -1, jacketUrl: null, jacketId: c.jacketId ?? null,
        unplayed: true, ...extra };
}

// 同じ曲に STD と DX の両方があり、行は難易度でしか分かれないので、
// どちらの譜面が残っているのかと定数をタイルの右上に出す
function drawPlateTileTag(ctx, x, y, w, song) {
  drawTileTag(ctx, x, y, w, song, { showDx: true, showLevel: true, top: 20 });
}
function drawTileTag(ctx, x, y, w, song, { showDx, showLevel, top = 3 }) {
  const lv = showLevel && Number.isFinite(song.level) && song.level > 0
    ? `${song.level.toFixed(1)}${song.levelUnknown || song.constUnknown ? '?' : ''}` : '';
  const text = [showDx ? (song.dx ? 'DX' : 'ST') : '', lv].filter(Boolean).join(' ');
  if (!text) return;
  ctx.save();
  ctx.font = `700 10px ${FONT}`;
  const tw = ctx.measureText(text).width + 8;
  // 1段目は種類の札（drawPlateTilePips）が使うので、その下の段に置く
  roundRectPath(ctx, x + w - tw - 3, y + top, tw, 15, 4);
  ctx.fillStyle = 'rgba(8,10,22,0.82)';
  ctx.fill();
  ctx.fillStyle = showDx && song.dx ? '#ffd166' : '#8fd3ff';
  ctx.fillText(text, x + w - tw + 1, y + top + 2);
  ctx.restore();
}

// 1枚のタイルで4種類（極・将・神・舞舞）のどれが済んでいるかを見せる。
// 種類ごとに別の一覧を出すと、同じ譜面が4回並んで量だけが増える
function drawPlateTilePips(ctx, x, y, song) {
  ctx.save();
  ctx.font = `800 10px ${FONT}`;
  ctx.textAlign = 'center';
  Object.entries(song.plateOk ?? {}).forEach(([kind, ok], i) => {
    const px = x + 3 + i * 17;
    roundRectPath(ctx, px, y + 3, 15, 15, 3);
    ctx.fillStyle = ok ? '#ffd54f' : 'rgba(8,10,22,0.82)';
    ctx.fill();
    ctx.fillStyle = ok ? '#1a1400' : 'rgba(255,255,255,0.45)';
    ctx.fillText(kind[0], px + 7.5, y + 5.5);
  });
  ctx.restore();
}

export function plateTileSongs(view) {
  return (view?.selected?.remaining ?? []).slice(0, PL_TILE_MAX).map(plateTileSong);
}

/** 表示する中身と各ブロックの高さ（高さの計算と描画で同じものを使う） */
function plateSections(view, W) {
  // 版（プレート名）ごとに4種類をまとめる。定数DBに対象譜面が1つも無いプレートは、
  // 達成とも未達成とも言えないので出さない
  const plates = view.rows.map((row) => {
    const kinds = row.plate.kinds.map((kind) => {
      const pr = row.kinds[kind];
      return { plate: row.plate, kind, pr, left: pr.total - pr.done };
    }).filter((e) => e.pr.total > 0);
    const open = kinds.filter((e) => e.left > 0);
    return { plate: row.plate, kinds, minLeft: open.length ? Math.min(...open.map((e) => e.left)) : 0 };
  }).filter((p) => p.kinds.length);
  const done = plates.flatMap((p) => p.kinds.filter((e) => e.left === 0));
  const open = plates.filter((p) => p.minLeft > 0).sort((a, b) => a.minLeft - b.minLeft);
  const top = open.slice(0, PL_TOP_N);
  const rest = open.slice(PL_TOP_N);
  const hDone = done.length ? PL_HEAD_H + Math.ceil(done.length / PL_DONE_COLS) * PL_DONE_H + 14 : 0;
  const hTop = top.length ? PL_HEAD_H + Math.ceil(top.length / 2) * (PL_CARD_H + PL_CARD_GAP) + 10 : 0;
  // 未達成が多いと一覧だけで画面を占めるので、既定では件数だけの1行に畳む
  const hRest = !rest.length ? 0
    : view.showRest ? PL_HEAD_H + Math.ceil(rest.length / PL_CHIP_COLS) * PL_CHIP_H + 14
    : PL_HEAD_H + 6;

  // 選んだプレートの残り譜面。難易度ごとに行を改める
  const tiles = [];
  let hSel = 0;
  let tilesH = 0;
  const tileW = ctTileW(W);
  if (view.selected) {
    const right = W - GRID_SIDE * 2;
    const pitch = tileW + CT_TITLE_H + CT_ROW_GAP;
    let cy = 0;
    splitByDifficulty(plateTileSongs(view)).forEach((songs, i) => {
      if (i > 0) cy += pitch;
      let cx = CT_LABEL_W;
      tiles.push({ kind: 'label', x: 0, y: cy, difficulty: songs[0].difficulty });
      for (const song of songs) {
        if (cx + CT_GAP + tileW > right + 0.5) {
          cy += pitch;
          cx = CT_LABEL_W;
        }
        tiles.push({ kind: 'tile', x: cx + CT_GAP, y: cy, song });
        cx += CT_GAP + tileW;
      }
    });
    tilesH = tiles.length ? cy + pitch : 0;
    const cut = view.selected.remaining.length > PL_TILE_MAX ? 26 : 0;
    hSel = 16 + 44 + (2 + view.selected.diffs.length) * PL_BAR_H + 18 + tilesH + cut;
  }
  return { done, top, rest, hDone, hTop, hRest, tiles, tileW, tilesH, hSel };
}

// ---- チュウニズムの称号・OVER POWER ----
const HN_ROW_H = 38;
const HN_TOP_H = 132;
function honorViewHeight(view) {
  if (view.message) return 118 + 86 + 80 + 48;
  return 118 + 86 + HN_TOP_H + 34 + view.versions.length * HN_ROW_H + 40 + 48;
}
// OP は表示の慣例に合わせて % を小数4桁で切り捨てる
const opPct = (op, max) => (max > 0 ? Math.floor((op / max) * 1e6) / 1e4 : 0);
function drawHonorView(ctx, W, H, dataByGame, view, { nameOverride, sigStates }) {
  drawBaseBackground(ctx, W, H);
  drawHeader(ctx, W, dataByGame, nameOverride);
  const data = dataByGame.chunithm;
  const y = 118;
  if (data) drawSectionChrome(ctx, W, y, H - y - 48, 'chunithm', data, sigStates?.chunithm, false);
  const x = GRID_SIDE + 8;
  const w = W - GRID_SIDE * 2 - 16;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  if (view.message) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText(view.message, x, y + 96);
    return;
  }
  let ty = y + 86;
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = `700 14px ${NUM_FONT}`;
  ctx.fillText('OVER POWER', x, ty);
  ctx.fillStyle = '#fff';
  ctx.font = `italic 800 52px ${NUM_FONT}`;
  const pct = `${opPct(view.op, view.opMax).toFixed(4)}%`;
  ctx.fillText(pct, x, ty + 22);
  const pw = ctx.measureText(pct).width;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = `italic 700 20px ${NUM_FONT}`;
  ctx.fillText(`${view.op.toFixed(2)} / ${view.opMax.toFixed(2)}`, x + pw + 18, ty + 50);
  drawPlateBar(ctx, x, ty + 88, w, 8, view.opMax > 0 ? view.op / view.opMax : 0, '#7ee8fa');
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = `500 12px ${FONT}`;
  ctx.fillText('母数は定数DBの全曲（未解禁の曲も含む）なので、ゲーム内の表示と少しずれることがあります', x, ty + 104);
  ty += HN_TOP_H;

  // 列: 版名 / 称号3つ（残り数と棒）/ その版の OP
  const nameW = 210;
  const opW = 250;
  const colW = (w - nameW - opW) / 3;
  const cols = [
    ['SPIRIT', 'MASTER 以下すべて S', 'spirit', '#8fd3ff'],
    ['TRIBUTE', 'MASTER 以下すべて SSS', 'tribute', '#ffd54f'],
    ['LEGEND', 'MASTER 以下すべて AJ', 'legend', '#ff9ecb'],
  ];
  cols.forEach(([name, cond, , color], i) => {
    const cx = x + nameW + i * colW;
    ctx.fillStyle = color;
    ctx.font = `800 14px ${NUM_FONT}`;
    ctx.fillText(name, cx, ty);
    const nw = ctx.measureText(name).width;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(cond, cx + nw + 10, ty + 2);
  });
  ctx.fillStyle = '#7ee8fa';
  ctx.font = `800 14px ${NUM_FONT}`;
  ctx.fillText('OVER POWER', x + nameW + 3 * colW, ty);
  ty += 34;
  view.versions.forEach((v, i) => {
    const ry = ty + i * HN_ROW_H;
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fillRect(x - 8, ry, w + 16, HN_ROW_H);
    }
    ctx.fillStyle = '#fff';
    ctx.font = `800 15px ${NUM_FONT}`;
    ctx.fillText(v.label, x, ry + 11);
    cols.forEach(([, , key, color], c) => {
      const cx = x + nameW + c * colW;
      const left = v.total - v[key];
      ctx.font = `italic 800 16px ${NUM_FONT}`;
      if (left === 0) {
        ctx.fillStyle = color;
        ctx.fillText('達成', cx, ry + 10);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = `500 11px ${FONT}`;
        ctx.fillText('残り', cx, ry + 14);
        ctx.fillStyle = '#fff';
        ctx.font = `italic 800 16px ${NUM_FONT}`;
        ctx.fillText(String(left), cx + 28, ry + 10);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.font = `600 11px ${NUM_FONT}`;
      ctx.fillText(`${v[key]}/${v.total}`, cx + 84, ry + 14);
      drawPlateBar(ctx, cx + 150, ry + 16, colW - 180, 6, v.total ? v[key] / v.total : 0, color);
    });
    const ox = x + nameW + 3 * colW;
    ctx.fillStyle = '#fff';
    ctx.font = `italic 800 16px ${NUM_FONT}`;
    ctx.fillText(`${opPct(v.op, v.opMax).toFixed(2)}%`, ox, ry + 10);
    drawPlateBar(ctx, ox + 84, ry + 16, opW - 92, 6, v.opMax > 0 ? v.op / v.opMax : 0, '#7ee8fa');
  });
}

function plateViewHeight(view, W) {
  if (view.message) return 118 + 86 + 80 + 48;
  const s = plateSections(view, W);
  return 118 + 86 + s.hDone + s.hTop + s.hRest + s.hSel + 48;
}

function drawPlateBar(ctx, x, y, w, h, ratio, color) {
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), h);
}

function drawPlateHead(ctx, x, y, text, sub = '') {
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = `800 14px ${FONT}`;
  ctx.fillText(text, x + 8, y + 8);
  if (sub) {
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(sub, x + 8 + tw + 10, y + 10);
  }
}

// 画像の上のプレートを押して選べるよう、描いた場所を覚えておく（画像の論理座標）
let PLATE_HITS = { W: 0, areas: [] };
/** 画像の中の割合（0〜1。どちらも幅に対する割合）から、そこに描いてあるプレート名を返す */
export function plateAt(fx, fy) {
  const px = fx * PLATE_HITS.W;
  const py = fy * PLATE_HITS.W;
  return PLATE_HITS.areas.find((a) => px >= a.x && px < a.x + a.w && py >= a.y && py < a.y + a.h)?.name ?? null;
}

async function drawPlateView(ctx, W, H, dataByGame, view, { nameOverride, sigStates }) {
  PLATE_HITS = { W, areas: [] };
  const hit = (hx, hy, hw, hh, name) => PLATE_HITS.areas.push({ x: hx, y: hy, w: hw, h: hh, name });
  drawBaseBackground(ctx, W, H);
  drawHeader(ctx, W, dataByGame, nameOverride);
  const data = dataByGame.maimai;
  const y = 118;
  const secH = H - y - 48;
  if (data) drawSectionChrome(ctx, W, y, secH, 'maimai', data, sigStates?.maimai, false);
  const x = GRID_SIDE;
  const w = W - GRID_SIDE * 2;
  ctx.textBaseline = 'top';

  if (view.message) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText(view.message, x + 8, y + 96);
    return;
  }

  const s = plateSections(view, W);
  const isSel = (p) => view.selected && view.selected.plate === p.plate;
  let ty = y + 86;

  if (s.done.length) {
    drawPlateHead(ctx, x, ty, `達成済み ${s.done.length}`);
    ty += PL_HEAD_H;
    const cw = w / PL_DONE_COLS;
    s.done.forEach((e, i) => {
      const cx = x + (i % PL_DONE_COLS) * cw;
      const cy = ty + Math.floor(i / PL_DONE_COLS) * PL_DONE_H;
      ctx.fillStyle = 'rgba(255,213,79,0.14)';
      ctx.fillRect(cx + 2, cy + 2, cw - 4, PL_DONE_H - 4);
      hit(cx, cy, cw, PL_DONE_H, e.plate.name);
      ctx.fillStyle = '#ffd54f';
      ctx.font = `800 15px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(plateLabelOf(e), cx + cw / 2, cy + 7);
      ctx.textAlign = 'left';
    });
    ty += Math.ceil(s.done.length / PL_DONE_COLS) * PL_DONE_H + 14;
  }

  if (s.top.length) {
    drawPlateHead(ctx, x, ty, '近いプレート', view.note ? `⚠ ${view.note}` : 'いちばん残りの少ない種類で並べています。押すと下の残り譜面が切り替わります');
    ty += PL_HEAD_H;
    const cw = (w - PL_CARD_GAP) / 2;
    const nameW = 96;
    s.top.forEach((p, i) => {
      const cx = x + (i % 2) * (cw + PL_CARD_GAP);
      const cy = ty + Math.floor(i / 2) * (PL_CARD_H + PL_CARD_GAP);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(cx, cy, cw, PL_CARD_H);
      hit(cx, cy, cw, PL_CARD_H, p.plate.name);
      if (isSel(p)) {
        ctx.strokeStyle = '#7ee8fa';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx + 1, cy + 1, cw - 2, PL_CARD_H - 2);
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 44px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(p.plate.name, cx + nameW / 2 + 6, cy + 28);
      ctx.textAlign = 'left';
      // 種類ごとの列（極・将・神・舞舞）
      const colW = (cw - nameW - 20) / 4;
      p.kinds.forEach((e, k) => {
        const kx = cx + nameW + 12 + k * colW;
        const isDone = e.left === 0;
        ctx.fillStyle = isDone ? '#ffd54f' : '#ffffff';
        ctx.font = `800 18px ${FONT}`;
        ctx.fillText(e.kind === '舞舞' && p.plate.name === '舞' ? '舞舞' : e.kind, kx, cy + 12);
        const kw = ctx.measureText(e.kind).width;
        ctx.font = `600 10px ${FONT}`;
        // 列に収まらない条件名は出さない（隣の列やカードの外にはみ出すため）
        if (kw + 6 + ctx.measureText(KIND_RULES[e.kind].label).width <= colW - 6) {
          ctx.fillStyle = 'rgba(255,255,255,0.42)';
          ctx.fillText(KIND_RULES[e.kind].label, kx + kw + 6, cy + 19);
        }
        if (isDone) {
          ctx.fillStyle = '#ffd54f';
          ctx.font = `800 20px ${FONT}`;
          ctx.fillText('達成', kx, cy + 44);
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.6)';
          ctx.font = `700 12px ${FONT}`;
          ctx.fillText('残り', kx, cy + 52);
          ctx.fillStyle = e.left === p.minLeft ? '#7ee8fa' : '#ffffff';
          ctx.font = `italic 900 28px ${NUM_FONT}`;
          ctx.fillText(String(e.left), kx + 30, cy + 38);
        }
        drawPlateBar(ctx, kx, cy + 80, colW - 16, 6, e.pr.total ? e.pr.done / e.pr.total : 0, isDone ? '#ffd54f' : '#00bcd4');
      });
    });
    ty += Math.ceil(s.top.length / 2) * (PL_CARD_H + PL_CARD_GAP) + 10;
  }

  if (s.rest.length && !view.showRest) {
    drawPlateHead(ctx, x, ty, 'そのほか', `${s.rest.length}種（いちばん近いもので残り ${s.rest[0].minLeft} 譜面）`);
    ty += PL_HEAD_H + 6;
  } else if (s.rest.length) {
    drawPlateHead(ctx, x, ty, 'そのほか');
    ty += PL_HEAD_H;
    const cw = w / PL_CHIP_COLS;
    s.rest.forEach((p, i) => {
      const cx = x + (i % PL_CHIP_COLS) * cw;
      const cy = ty + Math.floor(i / PL_CHIP_COLS) * PL_CHIP_H;
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(cx + 2, cy + 2, cw - 4, PL_CHIP_H - 4);
      hit(cx, cy, cw, PL_CHIP_H, p.plate.name);
      if (isSel(p)) {
        ctx.strokeStyle = '#7ee8fa';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx + 2, cy + 2, cw - 4, PL_CHIP_H - 4);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `800 20px ${FONT}`;
      ctx.fillText(p.plate.name, cx + 14, cy + 11);
      const colW = (cw - 60) / 4;
      p.kinds.forEach((e, k) => {
        const kx = cx + 52 + k * colW;
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = `700 12px ${FONT}`;
        ctx.fillText(e.kind[0], kx, cy + 15);
        ctx.fillStyle = e.left ? 'rgba(255,255,255,0.85)' : '#ffd54f';
        ctx.font = `700 14px ${NUM_FONT}`;
        ctx.fillText(e.left ? String(e.left) : '済', kx + 17, cy + 14);
      });
    });
    ty += Math.ceil(s.rest.length / PL_CHIP_COLS) * PL_CHIP_H + 14;
  }

  if (!view.selected) return;
  const sel = view.selected;
  ty += 16;
  const headText = sel.kindMissing
    ? `${sel.plate.name}${sel.kindMissing} というプレートはありません`
    : `${sel.plate.name}${sel.kindFilter ?? ''} の残り ${sel.remaining.length} 譜面`;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText(headText, x + 8, ty);
  const headW = ctx.measureText(headText).width;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText('タイル左上の札は済んだ種類が光ります　暗いタイルは未プレイ', x + 8 + headW + 14, ty + 8);
  ty += 44;

  // 種類×難易度の残り数の表（4種類を別々の棒にせず1つにまとめる）
  const labW = 110;
  const colW = (w - labW - 16) / 4;
  sel.kinds.forEach((k, i) => {
    const kx = x + labW + i * colW;
    ctx.fillStyle = sel.kindFilter && sel.kindFilter !== k.kind ? 'rgba(255,255,255,0.4)' : '#ffffff';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText(k.label, kx, ty + 4);
    const lw = ctx.measureText(k.label).width;
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = `600 11px ${FONT}`;
    ctx.fillText(KIND_RULES[k.kind].label, kx + lw + 8, ty + 8);
  });
  ty += PL_BAR_H;
  const rows = [{ label: '合計', color: 'rgba(255,255,255,0.8)', cell: (k) => k }, ...sel.diffs.map((d) => {
    const st = diffStyleOf(d);
    return { label: st.label, color: st.color, cell: (k) => k.byDiff.find((b) => b.difficulty === d) ?? { total: 0, done: 0 } };
  })];
  for (const r of rows) {
    ctx.fillStyle = r.color;
    ctx.font = `800 14px ${NUM_FONT}`;
    ctx.fillText(r.label, x + 8, ty + 5);
    sel.kinds.forEach((k, i) => {
      const c = r.cell(k);
      const kx = x + labW + i * colW;
      const left = c.total - c.done;
      ctx.fillStyle = !c.total ? 'rgba(255,255,255,0.3)' : left ? '#ffffff' : '#ffd54f';
      ctx.font = `800 14px ${NUM_FONT}`;
      const t = !c.total ? '—' : left ? `残り${left}` : '達成';
      ctx.fillText(t, kx, ty + 4);
      if (c.total) drawPlateBar(ctx, kx + 78, ty + 9, colW - 78 - 24, 6, c.done / c.total, left ? '#00bcd4' : '#ffd54f');
    });
    ty += PL_BAR_H;
  }
  ty += 18;

  const meta = GAME_META.maimai;
  for (const it of s.tiles) {
    if (it.kind === 'label') {
      const st = diffStyleOf(it.difficulty);
      drawConstLabel(ctx, x + it.x, ty + it.y, CT_LABEL_W, s.tileW, st.label, st.color);
    } else {
      await drawConstTile(ctx, x + it.x, ty + it.y, s.tileW, 'maimai', meta, it.song);
      drawPlateTileTag(ctx, x + it.x, ty + it.y, s.tileW, it.song);
      drawPlateTilePips(ctx, x + it.x, ty + it.y, it.song);
    }
  }
  if (sel.remaining.length > PL_TILE_MAX) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(`ほか ${sel.remaining.length - PL_TILE_MAX} 譜面（定数の低い順に省略）`, x + 8, ty + s.tilesH + 4);
  }
}

// ---------------------------------------------------------------- エントリポイント

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{maimai?: object, chunithm?: object, ongeki?: object}} dataByGame
 * @param {{ layout?: 'summary'|'grid'|'const'|'version'|'plate', showBest?: boolean, bestCount?: number,
 *           showScore?: boolean }} [opts]
 */
export async function renderCard(canvas, dataByGame, opts = {}) {
  STAR_STYLE = opts.starStyle ?? 'max';
  JACKETS = opts.jackets ?? null;
  const range = opts.constRange ?? {};
  const layout = opts.layout ?? 'summary';
  const showBest = opts.showBest ?? true;
  const bestCount = opts.bestCount ?? 5;
  const showScore = opts.showScore ?? true;
  const nameOverride = opts.nameOverride ?? '';

  // 機種の選択（opts.games で false の機種は完全に除外 = 機種単体カード）
  const enabled = GAMES_ORDER.filter((g) => opts.games?.[g] !== false);
  const filtered = {};
  for (const g of enabled) filtered[g] = dataByGame[g] ?? null;
  dataByGame = filtered;

  // 定数表は枠の全曲を出すので、表示曲数の設定に関係なく全ジャケットを読む
  // 定数別とバージョン別は同じ表の描画を使い、まとめ方（groupBy）だけ変える。
  // 定数の範囲はどちらにも効かせる。1枚に描ける譜面数に上限があるので、範囲で絞れないと
  // 全曲取得した人のバージョン別は定数の高い譜面しか見られなくなる
  const isTable = layout === 'const' || layout === 'version';
  const groupBy = layout === 'version' ? 'version' : 'const';
  const tableRange = range;
  let songsByGame = null;
  if (isTable) {
    songsByGame = {};
    for (const g of GAMES_ORDER) {
      if (dataByGame[g]) songsByGame[g] = constTableSongs(dataByGame[g], tableRange, isDegraded(opts.sigStates?.[g])).songs;
    }
  }
  // プレートは選んだプレートの残り譜面のジャケットだけ読む
  if (layout === 'plate') songsByGame = { maimai: plateTileSongs(opts.plateView) };
  await Promise.all([preloadJackets(dataByGame, bestCount, songsByGame), preloadLogos()]);

  const { W: gridW, cols } = gridLayoutOf(bestCount, dataByGame);
  const W = layout === 'grid' ? gridW : isTable || layout === 'plate' || layout === 'honor' ? TABLE_W : CARD_W;
  const H = layout === 'grid' ? gridTotalHeight(dataByGame, bestCount, W, cols)
    : isTable ? ctTotalHeight(dataByGame, W, opts.sigStates, tableRange, groupBy)
      : layout === 'plate' ? plateViewHeight(opts.plateView ?? { rows: [], message: 'データがありません' }, W)
        : layout === 'honor' ? honorViewHeight(opts.honorView ?? { message: 'データがありません' })
        : SUMMARY_H;
  // キャンバスの1辺の上限（約32,000px）を超えないよう、縦に長いときは解像度を下げる
  // iOS Safari のcanvasは面積（約16.7M px）が上限で、超えると何も描かれない
  const dpr = Math.min(H > 2200 ? 1.5 : 2, 30000 / H, Math.sqrt(16_000_000 / (W * H)));
  canvas.width = W * dpr;
  canvas.height = Math.round(H * dpr);
  canvas.style.width = '100%';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.textBaseline = 'top';

  if (layout === 'honor') {
    drawHonorView(ctx, W, H, dataByGame, opts.honorView ?? { message: 'データがありません' },
      { nameOverride, sigStates: opts.sigStates });
  } else if (layout === 'plate') {
    await drawPlateView(ctx, W, H, dataByGame, opts.plateView ?? { rows: [], message: 'データがありません' },
      { nameOverride, sigStates: opts.sigStates });
  } else if (isTable) {
    await drawConstTable(ctx, W, H, dataByGame, { nameOverride, sigStates: opts.sigStates, range: tableRange, groupBy });
  } else if (layout === 'grid') {
    await drawGrid(ctx, W, H, dataByGame, { bestCount, cols, showScore, nameOverride, sigStates: opts.sigStates });
  } else {
    drawSummary(ctx, dataByGame, { showBest, bestCount, nameOverride, sigStates: opts.sigStates });
  }
}
