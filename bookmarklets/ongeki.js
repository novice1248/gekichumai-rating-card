// オンゲキNET 用データ取得スクリプト v0.3
// 使い方: https://ongeki-net.com/ongeki-mobile/home/ratingTargetMusic/
// （ホーム→レーティング対象曲）を開いた状態で、DevToolsコンソールに全文貼り付けて実行。
// ※ maimaiと同じくfetchは /error/ に飛ばされるため、開いているページのDOMを直接解析。
// セクションは見出し画像（title_ratingmusic_*.png）で判別する。

(async () => {
  const VERSION = '0.3.0';
  if (!location.pathname.includes('ratingTargetMusic')) {
    alert('レーティング対象曲ページ（ホーム→レーティング対象曲）を開いてから実行してください\n※このページの閲覧にはオンゲキNETのプレミアムコース（有料）加入が必要です');
    return;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 全曲取得（任意）: 対象曲ページから始めた実行でだけ、スコア一覧も読む
  // （入口を対象曲ページに限ることで有料コース加入の確認を兼ねる → docs/specs.md）
  const wantAll = (await window.__grcAsk?.('ongeki-all', '取得する範囲を選んでください', [
    ['rating', 'レーティング対象曲のみ（速い）'],
    ['all', '全曲も取得する（定数表・バージョン別用）'],
  ])) === 'all';
  // 定数DBは24時間localStorageキャッシュ（reiwa.f5.si の「過度なリクエスト禁止」への配慮）
  const dbFetch = async (url) => {
    const KEY = 'grc-db-cache:' + url;
    try {
      const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (c && Date.now() - c.t < 24 * 3600 * 1000) {
        console.log('[grc] 定数DBは24hキャッシュを使用');
        return c.d;
      }
    } catch { /* 壊れたキャッシュは無視 */ }
    const d = await (await fetch(url)).json();
    try {
      localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d }));
    } catch { /* 容量超過なら都度取得のまま */ }
    return d;
  };

  // ---- プレイヤー情報 ----
  const playerName = document.querySelector('.name_block span')?.textContent.trim() ?? '(取得失敗)';
  const rating = parseFloat(
    document.querySelector('.rating_field span')?.textContent.replace(/[^\d.]/g, '') ?? '0') || 0;

  // ---- セクション（見出し画像）ごとに曲ブロックを回収 ----
  // bestnew=新曲枠 / best=ベスト枠 / new_platinum=プラチナ枠 / new_next_*=候補（スキップ）
  const buckets = { recent: [], best: [], platinum: [] };
  // NET側のアイコン名が変わるとマークが取れなくなるため、実際に出た名前を控えて出す
  const seenIcons = new Set();
  let section = null;
  const nodes = document.querySelectorAll('img[src*="title_ratingmusic"], [class*="_score_back"]');
  for (const el of nodes) {
    if (el.tagName === 'IMG') {
      const src = el.src;
      section = src.includes('new_next') ? null
        : src.includes('bestnew') ? 'recent'
        : src.includes('platinum') ? 'platinum'
        : src.includes('ratingmusic_best') ? 'best' : null;
      continue;
    }
    if (!section) continue;
    const cls = el.className;
    const difficulty = /lunatic/.test(cls) ? 'LUNATIC'
      : /remaster/.test(cls) ? 'Re:MASTER'
      : /master/.test(cls) ? 'MASTER'
      : /expert/.test(cls) ? 'EXPERT'
      : /advanced/.test(cls) ? 'ADVANCED' : 'BASIC';
    const lvText = el.querySelector('.score_level')?.textContent.trim() ?? '0';
    // マークアイコン（FB・クリアマーク）。拡張子直前まで見て AB と AB+ を区別する。
    // 「+」の綴りはサイト内で揺れがある（スコアランクは sssplus）ため複数形を許容する
    const icons = [...el.querySelectorAll('img[src*="music_icon"]')].map((i) => i.src);
    icons.forEach((s) => seenIcons.add((s.match(/music_icon_[a-z0-9_]+/) ?? [''])[0]));
    const hasIcon = (re) => icons.some((s) => re.test(s));
    const has = (name) => hasIcon(new RegExp(`music_icon_${name}\\.`));
    const song = {
      title: el.querySelector('.music_label')?.textContent.trim() ?? '',
      difficulty,
      level: lvText.includes('+') ? parseInt(lvText, 10) + 0.7 : parseFloat(lvText) || 0,
      isConstant: false,
      score: 0,
      ratingValue: null,
      jacketUrl: null,
      fullBell: has('fb'),
      clearMark: hasIcon(/music_icon_ab(?:p|plus|_plus)\./) ? 'AB+'
        : has('ab') ? 'AB' : has('fc') ? 'FC' : null,
    };
    if (section === 'platinum') {
      // PLATINUM HIGH SCORE: ☆数と「2,919 / 2,998」形式のスコア
      song.stars = parseInt(
        el.querySelector('.platinum_high_score_star_block .f_b')?.textContent ?? '0', 10) || 0;
      const ps = (el.querySelector('.platinum_score_text_block')?.textContent ?? '').split('/');
      song.score = parseInt(ps[0]?.replace(/[^\d]/g, '') ?? '0', 10) || 0;
      song.scoreMax = parseInt(ps[1]?.replace(/[^\d]/g, '') ?? '0', 10) || 0;
    } else {
      song.score = parseInt(
        el.querySelector('.score_value')?.textContent.replace(/[^\d]/g, '') ?? '0', 10) || 0;
    }
    buckets[section].push(song);
  }
  window.__grcProgress?.(`曲データ回収完了（ベスト${buckets.best.length}・新曲${buckets.recent.length}・プラチナ${buckets.platinum.length}）`);
  console.log('[ongeki] マークアイコン:', [...seenIcons].sort().join(', '));
  console.log('[ongeki] 回収:', Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])));

  // ---- 定数DB補完＋曲別TSレート計算 ----
  // 式の出典: wikiwiki「レーティングシステム」（docs/specs.md）
  // 基準点: 1,010,000=+2.000 / 1,007,500=+1.750 / 1,000,000=+1.250 / 990,000=+0.750 /
  //         970,000=±0 / 900,000=-4.000 / 800,000=-6.000（区間は線形補間）
  const tsBase = (c, s) => {
    if (s >= 1010000) return c + 2.0;
    if (s >= 1007500) return c + 1.75 + (s - 1007500) * 0.0001;
    if (s >= 1000000) return c + 1.25 + ((s - 1000000) / 7500) * 0.5;
    if (s >= 990000) return c + 0.75 + (s - 990000) * 0.00005;
    if (s >= 970000) return c + ((s - 970000) / 20000) * 0.75;
    if (s >= 900000) return c - 4.0 + ((s - 900000) / 70000) * 4.0;
    if (s >= 800000) return c - 6.0 + (s - 800000) * 0.00002;
    return 0;
  };
  const tsRate = (c, s, fb, clear) => {
    const scoreMark = s >= 1007500 ? 0.3 : s >= 1000000 ? 0.2 : s >= 990000 ? 0.1 : 0;
    const clearBonus = clear === 'AB+' ? 0.35 : clear === 'AB' ? 0.3 : clear === 'FC' ? 0.1 : 0;
    return Math.max(0, tsBase(c, s) + scoreMark + (fb ? 0.05 : 0) + clearBonus);
  };
  const d3 = (d) => d.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const normTitle = (s) => (s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  let dbMap = null;
  let dbMapNorm = null;
  try {
    console.log('[ongeki] 譜面定数DB取得中…');
    window.__grcProgress?.('譜面定数DBを取得中…');
    const db = await dbFetch('https://reiwa.f5.si/ongeki_record.json');
    const map = new Map();
    for (const r of db) map.set(`${r.title}|${d3(r.diff)}`, r);
    dbMap = map;
    // 一覧とDBで全角半角・大小だけ違う曲名を拾うための引き先
    dbMapNorm = new Map();
    for (const r of db) dbMapNorm.set(`${normTitle(r.title)}|${d3(r.diff)}`, r);
    for (const [sec, list] of Object.entries(buckets)) {
      for (const s of list) {
        const r = map.get(`${s.title}|${d3(s.difficulty)}`);
        if (!r || typeof r.const !== 'number') continue;
        s.level = r.const;
        s.isConstant = true;
        s.constUnknown = !!(r.is_unknown ?? r.unknown);
        s._img = r.img;
        s.version = r.version ?? null; // バージョン別の表で使う（maimaiと同じ）
        if (sec === 'platinum') {
          // 曲別PSレート = ☆数 × 定数² ÷ 1000
          s.ratingValue = Math.round((s.stars ?? 0) * r.const * r.const) / 1000;
        } else {
          s.ratingValue = Math.round(tsRate(r.const, s.score, s.fullBell, s.clearMark) * 1000) / 1000;
        }
      }
      if (sec !== 'platinum') list.sort((a, b) => (b.ratingValue ?? -1) - (a.ratingValue ?? -1));
    }
  } catch (e) {
    console.warn('[ongeki] 定数DB取得失敗（定数なしで続行）:', e.message);
  }

  // ---- 全曲取得: 難易度ごとのスコア一覧を同一オリジンの隠しiframeで読む ----
  // fetchは /error/ に飛ばされるがiframeのページ遷移なら読める（maimaiと同じ）
  const extra = [];
  let extraComplete = false;
  // 一覧もDBも読めて extra を組み立てたか（空でも「全曲取得した」ことを伝えるために送る）
  let extraBuilt = false;
  if (wantAll) {
    const DIFF_BY_NO = { 0: 'BASIC', 1: 'ADVANCED', 2: 'EXPERT', 3: 'MASTER', 10: 'LUNATIC' };
    const okDiffs = new Set();
    const rows = [];
    const readFrame = (dno) => new Promise((res) => {
      const f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
      const timer = setTimeout(() => {
        f.remove();
        res();
      }, 90000);
      f.onload = () => {
        clearTimeout(timer);
        try {
          const doc = f.contentDocument;
          // 一覧は未プレイ曲も並ぶので、曲名が1件も無ければ別ページ（エラー等）とみなす
          if (f.contentWindow.location.pathname.includes('/record/musicGenre/search') &&
            doc.querySelector('.music_label')) okDiffs.add(dno);
          for (const box of doc.querySelectorAll('[class*="_score_back"]')) {
            const title = box.querySelector('.music_label')?.textContent.trim();
            const table = box.querySelector('.score_table');
            if (!title || !table) continue; // 未プレイはスコア表が無い
            // 列の並びに依存しないよう、見出しが TECHNICAL の列を読む
            const ths = [...table.querySelectorAll('th')].map((t) => t.textContent);
            const col = ths.findIndex((t) => t.includes('TECHNICAL'));
            const td = col >= 0 ? table.querySelectorAll('td')[col] : null;
            const score = parseInt(td?.textContent.replace(/[^\d]/g, '') ?? '', 10);
            if (!Number.isFinite(score) || score <= 0) continue;
            const icons = [...box.querySelectorAll('img[src*="music_icon"]')].map((i) => i.getAttribute('src') ?? '');
            const has = (name) => icons.some((u) => new RegExp(`music_icon_${name}\\.`).test(u));
            const clearMark = icons.some((u) => /music_icon_ab(?:p|plus|_plus)\./.test(u)) ? 'AB+'
              : has('ab') ? 'AB' : has('fc') ? 'FC' : null;
            rows.push({ title, difficulty: DIFF_BY_NO[dno], score, fullBell: has('fb'), clearMark });
          }
        } catch (e) {
          console.warn('[ongeki] 一覧の読み取り失敗:', e.message);
        }
        f.remove();
        res();
      };
      f.src = `${location.origin}/ongeki-mobile/record/musicGenre/search/?genre=99&diff=${dno}`;
      document.body.appendChild(f);
    });
    const order = [0, 1, 2, 3, 10];
    for (let i = 0; i < order.length; i++) {
      window.__grcProgress?.(`スコア一覧を読み込み中… ${i + 1}/${order.length}`);
      await readFrame(order[i]);
      await sleep(1200);
    }
    // 読めなかった難易度は1回だけ読み直す（1つ欠けただけで全ページを取り直させないため）
    for (const dno of order.filter((d) => !okDiffs.has(d))) {
      window.__grcProgress?.(`スコア一覧を読み直し中… ${DIFF_BY_NO[dno]}`);
      await readFrame(dno);
      await sleep(1200);
    }
    // 読めた難易度ぶんだけでも extra として送る（定数表・バージョン別に使える）。
    // 全難易度が揃ったかは extraComplete で持ち、「未プレイ」を数える用途はそれが
    // true のときだけに限る（欠けた難易度の達成済み譜面を未プレイに誤カウントしないため）
    extraBuilt = !!dbMap && rows.length > 0;
    extraComplete = extraBuilt && order.every((d) => okDiffs.has(d));
    if (extraBuilt) {
      // 対象曲（ベスト・新曲枠）と重なる譜面は除く。プラチナ枠はTSの枠ではないので残す
      const inTarget = new Set([...buckets.best, ...buckets.recent].map((s) => `${normTitle(s.title)}|${d3(s.difficulty)}`));
      let noConst = 0;
      for (const r of rows) {
        if (inTarget.has(`${normTitle(r.title)}|${d3(r.difficulty)}`)) continue;
        const d = dbMap.get(`${r.title}|${d3(r.difficulty)}`) ?? dbMapNorm.get(`${normTitle(r.title)}|${d3(r.difficulty)}`);
        if (!d || typeof d.const !== 'number') {
          noConst++;
          continue;
        }
        extra.push({
          title: r.title,
          difficulty: r.difficulty,
          level: d.const,
          isConstant: true,
          constUnknown: !!(d.is_unknown ?? d.unknown),
          score: r.score,
          ratingValue: Math.round(tsRate(d.const, r.score, r.fullBell, r.clearMark) * 1000) / 1000,
          jacketUrl: null,
          jacketId: d.img ?? null,
          version: d.version ?? null,
          fullBell: r.fullBell,
          clearMark: r.clearMark,
        });
      }
      console.log(`[ongeki] 全曲: 一覧${rows.length}譜面 / 対象外${extra.length}譜面 / 定数DBに無い${noConst}` +
        (extraComplete ? '' : ' / ⚠一部の難易度が未取得'));
    }
    if (!extraComplete) {
      const missing = order.filter((d) => !okDiffs.has(d)).map((d) => DIFF_BY_NO[d]);
      console.warn('[ongeki] 全曲取得は一部のみ。読めなかった難易度:', missing.join(', ') || '(定数DB取得失敗)');
      const note = extraBuilt
        ? `全曲取得は一部のみ（${missing.join('/') || '定数DB'}が未取得）。定数表・バージョン別には使えます`
        : '全曲取得に失敗しました。対象曲のみ送ります';
      window.__grcProgress?.(note);
      window.__grcNote = note; // 完了の画面にも残す（進捗表示はすぐ上書きされる）
    }
  }

  // 全曲取得分のジャケットは160pxのJPEGに縮小して同梱する（原寸のまま全曲分を送ると
  // 1回の送信が巨大になりスマホで落ちるため → maimaiと同じ）。送信済みの分は送らない
  const jackets = {};
  if (extra.length) {
    const toSmallJpeg = async (url) => {
      const res = await fetch(url);
      if (!res.ok) return null;
      const bmp = await createImageBitmap(await res.blob());
      const cv = document.createElement('canvas');
      cv.width = cv.height = 160;
      cv.getContext('2d').drawImage(bmp, 0, 0, 160, 160);
      bmp.close?.();
      return cv.toDataURL('image/jpeg', 0.85);
    };
    const sent = window.__grcJacketSent?.load('ongeki') ?? new Set();
    const allIds = [...new Set(extra.map((s) => s.jacketId).filter(Boolean))];
    const ids = allIds.filter((id) => !sent.has(id));
    const fetchJackets = async (list, onProgress) => {
      let done = 0;
      let next = 0;
      const worker = async () => {
        while (next < list.length) {
          const id = list[next++];
          try {
            const du = await toSmallJpeg(`${location.origin}/ongeki-mobile/img/music/${id}.png`);
            if (du) jackets[id] = du;
          } catch (e) {
            console.warn('[ongeki] ジャケット失敗:', id, e.message);
          }
          onProgress(++done, list.length);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    };
    await fetchJackets(ids, (d, n) => window.__grcProgress?.(`ジャケット取得中（全曲分）… ${d}/${n}`));
    // 送信済みの記録が今のツールの保管庫のものかは、送る直前まで分からない。食い違って
    // いたら（ツール側の保存が消えた等）、送信側がこれを呼んで飛ばした分を取り直す
    window.__grcRefetchJackets = async (onProgress) => {
      await fetchJackets(allIds.filter((id) => !jackets[id]), onProgress);
      return jackets;
    };
    console.log(`[ongeki] 全曲分ジャケット: ${Object.keys(jackets).length}枚 / 未送信${ids.length}枚`);
  }

  // ---- ジャケット: URLパターンが未確定なので、最初の1曲で候補を試して当たったものを使う ----
  const candidates = [
    (img) => `${location.origin}/ongeki-mobile/img/music/${img}.png`,
    (img) => `${location.origin}/ongeki-mobile/img/jacket/${img}.png`,
    (img) => `${location.origin}/ongeki-mobile/img/${img}.png`,
  ];
  let urlOf = null;
  const probe = [...buckets.recent, ...buckets.best, ...buckets.platinum].find((s) => s._img);
  if (probe) {
    for (const cand of candidates) {
      try {
        const res = await fetch(cand(probe._img));
        if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image')) {
          urlOf = cand;
          break;
        }
      } catch { /* 次の候補へ */ }
      await sleep(300);
    }
    console.log('[ongeki] ジャケットURLパターン:', urlOf ? urlOf('<img>') : '未発見（ジャケットなしで続行）');
  }
  if (urlOf) {
    console.log('[ongeki] ジャケット取得中…');
    const __jList = [...buckets.recent, ...buckets.best, ...buckets.platinum].filter((s) => s._img);
    let __ji = 0;
    for (const s of [...buckets.recent, ...buckets.best, ...buckets.platinum]) {
      if (!s._img) continue;
      window.__grcProgress?.(`ジャケット取得中… ${++__ji}/${__jList.length}`);
      try {
        const res = await fetch(urlOf(s._img));
        if (res.ok) {
          const blob = await res.blob();
          s.jacketUrl = await new Promise((ok, ng) => {
            const fr = new FileReader();
            fr.onload = () => ok(fr.result);
            fr.onerror = ng;
            fr.readAsDataURL(blob);
          });
        }
        await sleep(150);
      } catch (e) {
        console.warn('[ongeki] ジャケット失敗:', s.title, e.message);
      }
    }
  }

  const strip = (l) => l.map(({ _img, ...s }) => s);
  const out = {
    game: 'ongeki',
    playerName,
    rating,
    fetchedAt: new Date().toISOString(),
    toolVersion: VERSION,
    best: strip(buckets.best),
    recent: strip(buckets.recent),
    platinum: strip(buckets.platinum),
  };
  if (extraBuilt) {
    out.extra = extra;
    out.extraComplete = extraComplete;
  }
  if (Object.keys(jackets).length) out.jackets = jackets;

  // 簡易チェックサム（気休めの抑止。コードを読める人には偽造可能 → docs/specs.md）
  const sigOf = (o) => {
    const src = JSON.stringify([o.game, o.playerName, o.rating, o.fetchedAt,
      ...['best', 'recent', ...(o.extra ? ['extra'] : [])]
        .map((k) => (o[k] || []).map((s) => [s.title, s.difficulty, s.score, s.ratingValue]))
    ]) + ':gekichumai-rating-card:v1';
    let h = 5381;
    for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0;
    return h.toString(16).padStart(8, '0');
  };
  out.sig = sigOf(out);
  // ブックマークレット経由（統合版）ならツールのタブへ直接送信（ファイルレス）。
  // コンソール貼り付け等で送信手段が無い場合は従来どおりJSONをダウンロード。
  if (window.__grcSend && window.__grcSend(out)) {
    console.log('[%s] ツールへ直接送信しました（ファイル保存なし）', out.game);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  const d0 = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  a.download = `ongeki-${d0.getFullYear()}${p2(d0.getMonth() + 1)}${p2(d0.getDate())}-${p2(d0.getHours())}${p2(d0.getMinutes())}.json`;
  a.click();
  console.log('[ongeki] 完了:', out);
})();
