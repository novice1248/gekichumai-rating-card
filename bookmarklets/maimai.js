// maimai でらっくすNET 用データ取得スクリプト v0.3
// 使い方: https://maimaidx.jp/maimai-mobile/home/ratingTargetMusic/
// （レコード→レーティング対象曲）を開いた状態で、DevToolsコンソールに全文貼り付けて実行。
// ※ fetchで他ページを取りに行くと /error/ に飛ばされるため、開いているページのDOMを
//   直接解析する方式を取る。
// 譜面定数・ジャケットは楽曲情報API（reiwa.f5.si、非営利可）で補完する。

(async () => {
  const VERSION = '0.4.0';
  if (!location.pathname.includes('ratingTargetMusic')) {
    alert('レーティング対象曲ページ（レコード→RATING対象曲）で実行してください\n※このページの閲覧にはmaimaiでらっくすNETのスタンダードコース（有料）加入が必要です');
    return;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

  // ---- プレイヤー情報（ページ上部） ----
  const playerName = document.querySelector('.name_block')?.textContent.trim() ?? '(取得失敗)';
  const rating = parseInt(
    document.querySelector('.rating_block')?.textContent.replace(/\D/g, '') ?? '0', 10) || 0;

  // ---- セクション（screw_block見出し）ごとに曲ブロックを回収 ----
  const buckets = { new: [], best: [], candNew: [], candBest: [] };
  let section = null;
  const nodes = document.querySelectorAll('.screw_block, [class*="_score_back"]');
  for (const el of nodes) {
    if (el.classList.contains('screw_block')) {
      const t = el.textContent;
      section = t.includes('候補')
        ? (t.includes('新曲') ? 'candNew' : 'candBest')
        : (t.includes('新曲') ? 'new' : 'best');
      continue;
    }
    if (!section) continue;
    const cls = el.className;
    const difficulty = /remaster/.test(cls) ? 'Re:MASTER'
      : /master/.test(cls) ? 'MASTER'
      : /expert/.test(cls) ? 'EXPERT'
      : /advanced/.test(cls) ? 'ADVANCED' : 'BASIC';
    const lvText = el.querySelector('.music_lv_block')?.textContent.trim() ?? '0';
    buckets[section].push({
      title: el.querySelector('.music_name_block')?.textContent.trim() ?? '',
      difficulty,
      level: lvText.includes('+') ? parseInt(lvText, 10) + 0.7 : parseFloat(lvText) || 0,
      isConstant: false,
      score: parseFloat(el.querySelector('.music_score_block')?.textContent.replace(/[^\d.]/g, '')) || 0,
      ratingValue: null,
      jacketUrl: null,
      _dx: !!el.querySelector('img[src*="music_dx"]'),
      _idx: el.querySelector('input[name="idx"]')?.value ?? null,
    });
  }
  window.__grcProgress?.(`曲データ回収完了（ベスト${buckets.best.length}・新曲${buckets.new.length}）`);
  console.log('[maimai] 回収:', Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])));

  // 全曲取得（定数表用）は任意。ジャケットが増えて時間がかかるので標準はオフ。
  // 対象曲ページ（スタンダードコース限定）から始めた実行でしか取らないことで、
  // 定数×スコアを非会員に渡さない方針を保つ（→ docs/specs.md）
  const wantAll = window.__grcAsk
    ? (await window.__grcAsk('maimai-all', '取得する範囲を選んでください', [
      ['rating', 'レーティング対象曲のみ（速い）'],
      ['all', '全曲も取得する（定数表・バージョン別・プレート用）'],
    ])) === 'all'
    : false;

  // ---- 譜面定数DBで補完（title+難易度+DX/STDで突合） ----
  const RANK_FACTORS = [
    [100.5, 22.4], [100.0, 21.6], [99.5, 21.1], [99.0, 20.8], [98.0, 20.3], [97.0, 20.0],
    [94.0, 16.8], [90.0, 15.2], [80.0, 13.6], [75.0, 12.0], [70.0, 11.2], [60.0, 9.6], [50.0, 8.0],
  ];
  const d3 = (d) => d.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3); // MAS/REM/EXP/ADV/BAS
  const rateOf = (c, score) => {
    const ach = Math.min(score, 100.5);
    const factor = (RANK_FACTORS.find(([min]) => ach >= min) ?? [0, 0])[1];
    return Math.floor(c * (ach / 100) * factor);
  };
  let constMap = null;
  let constMapNorm = null;
  const normTitleDb = (s) => (s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  try {
    console.log('[maimai] 譜面定数DB取得中…');
    window.__grcProgress?.('譜面定数DBを取得中…');
    const db = await dbFetch('https://reiwa.f5.si/maimai_record.json');
    const map = new Map();
    for (const r of db) map.set(`${r.title}|${d3(r.diff)}|${r.is_dx ? 1 : 0}`, r);
    constMap = map;
    // 一覧側とDB側で全角半角・大小だけ違う曲名を拾うための引き先
    constMapNorm = new Map();
    for (const r of db) constMapNorm.set(`${normTitleDb(r.title)}|${d3(r.diff)}|${r.is_dx ? 1 : 0}`, r);
    for (const list of Object.values(buckets)) {
      for (const s of list) {
        const r = map.get(`${s.title}|${d3(s.difficulty)}|${s._dx ? 1 : 0}`);
        if (!r) continue;
        s.level = r.const;
        s.isConstant = true;
        s.constUnknown = !!(r.is_unknown ?? r.unknown);
        s._img = r.img;
        s.version = r.version ?? null;
        s._base = rateOf(r.const, s.score);
        s.ratingValue = s._base;
      }
      list.sort((a, b) => (b.ratingValue ?? -1) - (a.ratingValue ?? -1));
    }
  } catch (e) {
    console.warn('[maimai] 定数DB取得失敗（レベル・単曲レートなしで続行）:', e.message);
  }

  // 曲名は一覧とレーティング対象曲ページで表記が微妙に違うことがあるため正規化する
  const normTitle = (s) =>
    (s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

  // ---- FC/AP・SYNCマーク ----
  // マークは対象曲ページに無く、fetchは全経路/error/へリダイレクトされる。
  // ただし同一オリジンの隠しiframeはページ遷移として扱われて読めるため、
  // 難易度別スコア一覧をこのページに居たまま読み込んで拾う。
  const DIFF_NO = { BASIC: 0, ADVANCED: 1, EXPERT: 2, MASTER: 3, 'Re:MASTER': 4 };
  const allRows = []; // 全曲取得用: スコア一覧の各行
  const okDiffs = new Set(); // 一覧を読めた難易度（エラーページ・時間切れは含めない）
  {
    const need = new Set([...buckets.new, ...buckets.best].map((s) => DIFF_NO[s.difficulty]));
    // プレート判定にBASICから要るので、全曲取得では全難易度を読む
    if (wantAll) [0, 1, 2, 3, 4].forEach((d) => need.add(d));
    const marks = new Map();
    const listed = new Set(); // 一覧に載っていた曲（マークの有無を問わず）
    const seenIcons = new Set();
    const readFrame = (url, pageDiff) =>
      new Promise((res) => {
        const f = document.createElement('iframe');
        f.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
        // 全曲の一覧は1500行超で、実機ではHTMLが届くまで30秒以上かかる
        const timer = setTimeout(() => {
          f.remove();
          res(0);
        }, 90000);
        f.onload = () => {
          clearTimeout(timer);
          let n = 0;
          try {
            const doc = f.contentDocument;
            // 一覧は未プレイ曲も含めて全曲並ぶので、曲名が1件も無ければ別のページ
            // （エラー・ログイン切れ等）に飛ばされたとみなす
            const isList = f.contentWindow.location.pathname.includes('/record/musicGenre/search') &&
              doc.querySelector('.music_name_block');
            for (const nameEl of doc.querySelectorAll('.music_name_block')) {
              // DX/STDのアイコン（img.music_kind_icon）はformの外、スコア枠
              // （div.music_*_score_back）と並んで行のコンテナ直下にあるので、その親まで広げる
              const row = nameEl.closest('[class*="_score_back"]')?.parentElement ??
                nameEl.closest('form') ?? nameEl.parentElement;
              if (!row) continue;
              const icons = [...row.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '');
              icons.forEach((s) => {
                const m = s.match(/music_icon_[a-z0-9_]+/);
                if (m) seenIcons.add(m[0]);
              });
              const has = (x) => icons.some((u) => u.includes(`music_icon_${x}.`));
              const dx = icons.some((u) => u.includes('music_dx')) ? 1 : 0;
              const comboMark = has('app') ? 'AP+' : has('ap') ? 'AP'
                : has('fcp') ? 'FC+' : has('fc') ? 'FC' : null;
              // 実機のアイコン名は fdx / fdxp（旧想定の fsd / fsdp も念のため受ける）
              const syncMark = has('fdxp') || has('fsdp') ? 'FDX+' : has('fdx') || has('fsd') ? 'FDX'
                : has('fsp') ? 'FS+' : has('fs') ? 'FS' : null;
              const listKey = `${normTitle(nameEl.textContent)}|${pageDiff}`;
              listed.add(listKey);
              if (wantAll) {
                // 達成率は「%」付きのブロック（DXスコアのブロックと区別する）
                const ach = [...row.querySelectorAll('.music_score_block')]
                  .map((e) => e.textContent).find((t) => t.includes('%'));
                const score = ach ? parseFloat(ach.replace(/[^\d.]/g, '')) : NaN;
                if (!Number.isNaN(score)) {
                  allRows.push({ title: nameEl.textContent.trim(), diffNo: pageDiff, dx, score, comboMark, syncMark });
                }
              }
              if (comboMark || syncMark) {
                // 難易度は取得元ページのものが確実。曲名は表記ゆれを避けて正規化する
                const key = listKey;
                marks.set(`${key}|${dx}`, { comboMark, syncMark });
                if (!marks.has(key)) marks.set(key, { comboMark, syncMark });
                n++;
              }
            }
            if (isList) okDiffs.add(pageDiff);
          } catch (e) {
            console.warn('[maimai] iframe読み取り失敗:', e.message);
          }
          f.remove();
          res(n);
        };
        f.src = url;
        document.body.appendChild(f);
      });

    for (const dno of [...need].sort()) {
      window.__grcProgress?.(`スコア一覧を読み込み中… 難易度${dno + 1}/5（1ページ30秒ほどかかります）`);
      const n = await readFrame(
        `${location.origin}/maimai-mobile/record/musicGenre/search/?genre=99&diff=${dno}`, dno);
      console.log(`[maimai] 難易度${dno}: マーク${n}件`);
      await sleep(1200);
    }
    // 全曲取得で読めなかった難易度は1回だけ読み直す。1つでも欠けるとプレート進捗を
    // 出せず、利用者が全ページ（数分）を最初から取り直すことになるため
    if (wantAll) {
      for (const dno of [0, 1, 2, 3, 4].filter((d) => !okDiffs.has(d))) {
        window.__grcProgress?.(`スコア一覧を読み直し中… 難易度${dno + 1}/5`);
        await readFrame(
          `${location.origin}/maimai-mobile/record/musicGenre/search/?genre=99&diff=${dno}`, dno);
        await sleep(1200);
      }
    }
    console.log('[maimai] スコア一覧のアイコン:', [...seenIcons].sort().join(', ') || '(なし)');

    let hit = 0;
    let noMark = 0;
    const missed = [];
    for (const s of [...buckets.new, ...buckets.best]) {
      const base = `${normTitle(s.title)}|${DIFF_NO[s.difficulty]}`;
      // DX/STDの区別が一覧側に無いこともあるので、無印キーへフォールバックする
      const m = marks.get(`${base}|${s._dx ? 1 : 0}`) ?? marks.get(base);
      if (m) {
        s.comboMark = m.comboMark;
        s.syncMark = m.syncMark;
        hit++;
      } else if (!listed.has(base)) {
        missed.push(base); // 一覧自体に見つからない＝照合の問題
      } else {
        noMark++; // 一覧にはあるがマークが無い＝正常
      }
    }
    console.log(`[maimai] マーク無し: ${noMark}曲 / 一覧に無い: ${missed.length}曲`);
    if (missed.length) console.log('[maimai] 一覧に見つからない曲:', missed.slice(0, 10));
    // CiRCLEでAP以上に+1のボーナスが入るため、マークが取れた曲だけ反映する
    for (const s of [...buckets.new, ...buckets.best]) {
      if (s._base != null && (s.comboMark === 'AP' || s.comboMark === 'AP+')) {
        s.ratingValue = s._base + 1;
      }
    }
    console.log(`[maimai] マーク適用: ${hit}曲 / 収集${marks.size}件`);
  }

  // ---- 全曲取得: 対象曲以外のプレイ済み譜面 ----
  // 範囲は絞らず全部送る（文字データだけなので軽い）。表示範囲はツール側で選ぶ。
  // ジャケットは各譜面に同梱せず jacketId だけ付け、画像は out.jackets にまとめる
  // （ツールへ送信済みの分は送らない → 統合版の __grcJacketSent）
  const extra = [];
  const DIFF_NAME = ['BASIC', 'ADVANCED', 'EXPERT', 'MASTER', 'Re:MASTER'];
  // 読めた難易度ぶんだけでも extra として送る（定数表・バージョン別に使える）。
  // 全難易度が揃ったかは extraComplete で持たせ、プレート進捗はそれが true のときだけ出す。
  // プレートは一覧に無い譜面を「未プレイ」と数えるので、1難易度でも欠けたデータで
  // 数えると達成済み譜面を未プレイに誤カウントしてしまう。だから揃い具合を別に持つ。
  // 一覧が1行も読めない／定数DBが無いときは extra 自体を送らない（空の extra を送ると
  // 「全曲取得したが対象曲以外は未プレイ」と区別できない）
  const extraBuilt = wantAll && !!constMap && allRows.length > 0;
  const extraComplete = extraBuilt && [0, 1, 2, 3, 4].every((d) => okDiffs.has(d));
  if (extraBuilt) {
    const targets = [...buckets.new, ...buckets.best];
    const inTarget = new Set(targets.map((s) => `${normTitle(s.title)}|${DIFF_NO[s.difficulty]}|${s._dx ? 1 : 0}`));
    const seen = new Set();
    let noConst = 0;
    for (const r of allRows) {
      const k = `${normTitle(r.title)}|${r.diffNo}|${r.dx}`;
      if (inTarget.has(k) || seen.has(k)) continue;
      seen.add(k);
      const d = constMap.get(`${r.title}|${d3(DIFF_NAME[r.diffNo])}|${r.dx}`) ??
        constMapNorm.get(`${normTitle(r.title)}|${d3(DIFF_NAME[r.diffNo])}|${r.dx}`);
      if (!d || typeof d.const !== 'number') {
        noConst++;
        continue;
      }
      const base = rateOf(d.const, r.score);
      extra.push({
        title: r.title,
        difficulty: DIFF_NAME[r.diffNo],
        level: d.const,
        isConstant: true,
        constUnknown: !!(d.is_unknown ?? d.unknown),
        score: r.score,
        ratingValue: r.comboMark === 'AP' || r.comboMark === 'AP+' ? base + 1 : base,
        jacketUrl: null,
        jacketId: d.img ?? null,
        dx: !!r.dx,
        version: d.version ?? null,
        comboMark: r.comboMark,
        syncMark: r.syncMark,
      });
    }
    extra.sort((a, b) => b.level - a.level || b.score - a.score);
    console.log(`[maimai] 全曲: 一覧${allRows.length}行（DX${allRows.filter((r) => r.dx).length}）` +
      ` / 対象外${extra.length}譜面 / 定数DBに無い${noConst}` +
      (extraComplete ? '' : ' / ⚠一部の難易度が未取得（定数表には使えるがプレートは不可）'));
  }
  if (wantAll && !extraComplete) {
    const missing = [0, 1, 2, 3, 4].filter((d) => !okDiffs.has(d)).map((d) => DIFF_NAME[d]);
    console.warn('[maimai] 全曲取得は一部のみ。読めなかった難易度:', missing.join(', ') || '(定数DB取得失敗)');
    const note = extraBuilt
      ? `全曲取得は一部のみ（${missing.join('/') || '定数DB'}が未取得）。定数表・バージョン別には使えますが、プレートはもう一度取得が必要です`
      : '全曲取得に失敗しました。対象曲のみ送ります';
    window.__grcProgress?.(note);
    window.__grcNote = note; // 完了の画面にも残す（進捗表示はすぐ上書きされる）
  }

  // ---- 版ごとの譜面の一覧（プレートの対象を決める） ----
  // 定数DBは曲の初出の版しか持たず、旧筐体の曲に後から足された DX 譜面がどの版の
  // プレートの対象か分からない。NET の「バージョン別」は譜面を足された版に並べているので、
  // 版ごとに MASTER の一覧を1ページずつ読む（どの難易度でも並ぶ譜面は同じ）
  let versionCharts = null;
  if (extraComplete) {
    try {
      const parse = async (path) => {
        const res = await fetch(`${location.origin}/maimai-mobile/record/musicVersion/${path}`);
        return new DOMParser().parseFromString(await res.text(), 'text/html');
      };
      // この一覧は fetch で読める（2026-12-26 に実機で全28版を確認。ジャンル別の一覧と違い iframe は要らない）
      const top = await parse('');
      const versions = [...(top.querySelector('select[name="version"]')?.options ?? [])]
        .map((o) => ({ v: Number(o.value), name: o.textContent.trim() })).filter((o) => Number.isInteger(o.v));
      if (!versions.length) throw new Error('版の選択肢が読めない');
      const lists = [];
      for (const [i, ver] of versions.entries()) {
        window.__grcProgress?.(`プレートの対象曲を読み込み中… ${i + 1}/${versions.length}`);
        await sleep(1200);
        let doc = await parse(`search/?version=${ver.v}&diff=3`);
        // 1ページ落ちただけで全部を捨てないよう、空なら1回だけ読み直す
        if (!doc.querySelector('.music_name_block')) {
          await sleep(2500);
          doc = await parse(`search/?version=${ver.v}&diff=3`);
        }
        const charts = [...doc.querySelectorAll('.music_name_block')].map((nameEl) => {
          // この一覧では DX/STD のアイコンがスコア枠の中にある（ジャンル別の一覧と違い、枠の親は
          // ページ全体なので、親まで広げると他の曲のアイコンを拾う）
          const src = nameEl.closest('[class*="_score_back"]')?.querySelector('img.music_kind_icon')?.getAttribute('src') ?? '';
          return [nameEl.textContent.trim(), src.includes('music_dx') ? 1 : src.includes('music_standard') ? 0 : -1];
        });
        // 1つでも読めない版があると、その版のプレートが「対象なし」になる。半端な一覧は送らない
        if (!charts.length) throw new Error(`${ver.name} の一覧が空`);
        // DX/STD が読めない行があるならページの作りが変わっている。誤った対象で数えるより使わない
        if (charts.some((c) => c[1] < 0)) throw new Error(`${ver.name} の一覧で譜面の種類が読めない`);
        lists.push({ ...ver, charts });
      }
      if (lists.length) versionCharts = lists;
    } catch (e) {
      console.warn('[maimai] 版ごとの一覧を読めませんでした（プレートは定数DBの版で数えます）:', e.message);
      // 黙って落とすと、ツールが「取り直して」と出し続ける理由が利用者に分からない
      window.__grcNote = 'プレートの対象曲の一覧を読めませんでした。プレートは一部の譜面を数えずに出ます（もう一度取得すると直ることがあります）';
    }
  }

  // ---- ジャケット（同一オリジンの公式画像→data URL） ----
  // 取得はこのページが前面にいるうちに済ませる。ツールを開いた後はこのページが
  // 背景に回り、スマホではタイマーごと止まるため、後から取りに行く方式は使えない
  console.log('[maimai] ジャケット取得中…');
  // 全曲取得分のジャケットは縮小してJPEGにする。原寸PNG（190px・約58KB）のまま
  // 全曲分（1000枚超）を送ると1回の送信が約90MBになりスマホで落ちるが、定数表の
  // タイルは約160pxなので160pxのJPEG（約13KB）で見た目は変わらない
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
  // jacketId ごとに1枚。ツールへ送信済みのものは送らず、未送信分は1回で全部取る。
  // 同時3本（通常のページ表示よりも少ない）で取りに行く
  const jackets = {};
  if (extra.length) {
    const sent = window.__grcJacketSent?.load('maimai') ?? new Set();
    const allIds = [...new Set(extra.map((s) => s.jacketId).filter(Boolean))];
    const ids = allIds.filter((id) => !sent.has(id));
    const fetchJackets = async (list, onProgress) => {
      let done = 0;
      let next = 0;
      const worker = async () => {
        while (next < list.length) {
          const id = list[next++];
          try {
            const du = await toSmallJpeg(`${location.origin}/maimai-mobile/img/Music/${id}.png`);
            if (du) jackets[id] = du;
          } catch (e) {
            console.warn('[maimai] ジャケット失敗:', id, e.message);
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
    console.log(`[maimai] 全曲分ジャケット: ${Object.keys(jackets).length}枚 / 未送信${ids.length}枚`);
  }
  {
    const jList = [...buckets.new, ...buckets.best].filter((s) => s._img);
    let ji = 0;
  for (const s of jList) {
    window.__grcProgress?.(`ジャケット取得中… ${++ji}/${jList.length}`);
    try {
      const res = await fetch(`${location.origin}/maimai-mobile/img/Music/${s._img}.png`);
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
      console.warn('[maimai] ジャケット失敗:', s.title, e.message);
    }
  }
  }

  // dx はプレート判定（STD/DX別譜面）に使うので名前を変えて残す
  const strip = (l) => l.map(({ _dx, _img, _idx, _base, ...s }) => (_dx === undefined ? s : { ...s, dx: !!_dx }));
  const out = {
    game: 'maimai',
    playerName,
    rating,
    fetchedAt: new Date().toISOString(),
    toolVersion: VERSION,
    best: strip(buckets.best),
    recent: strip(buckets.new),
  };
  if (extraBuilt) {
    out.extra = strip(extra);
    out.extraComplete = extraComplete; // プレート進捗は true のときだけ出す
  }
  if (versionCharts) out.versionCharts = versionCharts;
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
  a.download = `maimai-${d0.getFullYear()}${p2(d0.getMonth() + 1)}${p2(d0.getDate())}-${p2(d0.getHours())}${p2(d0.getMinutes())}.json`;
  a.click();
  console.log('[maimai] 完了:', out);
})();
