// ゲキチュウマイ統合データ取得スクリプト（3機種共通・ブックマーク1個用）
// このファイルは自動生成。編集は bookmarklets/<機種>.js に行い、
// bin/build-unified.py で再生成すること。
// 使い方: 各NETサイト上でコンソールに貼り付けて実行（サイトを自動判別）。
//  - maimai / オンゲキ: レーティング対象曲ページで実行
//  - チュウニズム: ログイン済みならどのページでも可
//  - maimaiのFC/APマーク（任意）: ジャンル別スコアページで実行すると収集される

(async () => {
  console.log('[grc] 取得スクリプト v0.3.0');
  // ローダー（script src注入）経由なら、読み込み元＝ツールのオリジンを特定し、
  // 完了時に画面へオーバーレイを出して「タップでツールを開いて送る」（ファイルレス）。
  // 開始時にwindow.openしない理由: ブックマークレット由来のopenはスマホSafariで
  // 毎回ポップアップブロックされる。タップは本物のユーザー操作なので許可される。
  // コンソール貼り付け時は currentScript が無いので従来のダウンロードになる。
  const TOOL_ORIGIN = document.currentScript?.src ? new URL(document.currentScript.src).origin : null;
  window.__grcDownload = (out) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
    const d = new Date();
    const ts = d.toISOString().slice(0, 10).replace(/-/g, "") + "-" +
      String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0");
    a.download = `${out.game}-${ts}.json`;
    a.click();
  };
  // 進捗オーバーレイ（取得中の各段階を表示。完了時は送信ボタンに切り替わる）
  let ovBox = null;
  let ovMsg = null;
  const ensureOverlay = () => {
    if (ovBox) return;
    ovBox = document.createElement("div");
    ovBox.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(10,12,30,.9);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-family:sans-serif;";
    ovMsg = document.createElement("div");
    ovMsg.style.cssText = "color:#fff;font-size:16px;padding:0 20px;text-align:center;line-height:1.8;";
    ovBox.appendChild(ovMsg);
    document.body.appendChild(ovBox);
  };
  window.__grcProgress = (text) => {
    ensureOverlay();
    ovMsg.textContent = text;
  };
  // 取得前の選択（オーバーレイ上のボタン）。選ばれた値で解決する。
  // 前回の選択をこのサイトのlocalStorageに覚えておき、強調表示する
  window.__grcAsk = (key, text, options) => new Promise((ok) => {
    ensureOverlay();
    ovMsg.textContent = text;
    const LS = "grc-ask:" + key;
    let last = null;
    try { last = localStorage.getItem(LS); } catch {}
    const btns = options.map(([value, label]) => {
      const b = document.createElement("button");
      b.textContent = label;
      const on = value === last || (last === null && value === options[0][0]);
      b.style.cssText = "font-size:16px;padding:12px 24px;border-radius:10px;min-width:260px;" +
        (on ? "border:0;background:#5b6cff;color:#fff;" : "border:1px solid #778;background:transparent;color:#ccd;");
      b.onclick = () => {
        try { localStorage.setItem(LS, value); } catch {}
        btns.forEach((x) => x.remove());
        ok(value);
      };
      return b;
    });
    ovBox.append(...btns);
  });
  // 前の実行（同じページで別の範囲を取った等）の取り直し関数を残さない
  window.__grcRefetchJackets = null;
  window.__grcJacketSent = {
    key: (game) => "grc-jackets-sent:" + game,
    load(game) {
      try {
        const o = JSON.parse(localStorage.getItem(this.key(game)) ?? "null");
        return new Set(o?.ids ?? []);
      } catch { return new Set(); }
    },
    storeId(game) {
      try { return JSON.parse(localStorage.getItem(this.key(game)) ?? "null")?.store ?? null; } catch { return null; }
    },
    save(game, store, ids) {
      try { localStorage.setItem(this.key(game), JSON.stringify({ store, ids: [...ids] })); } catch {}
    },
  };
  window.__grcSend = (out) => {
    if (!TOOL_ORIGIN || TOOL_ORIGIN.includes(location.host)) return false;
    ensureOverlay();
    ovBox.textContent = "";
    const msg = document.createElement("div");
    msg.textContent = `${out.game} のデータ取得が完了しました`;
    msg.style.cssText = "color:#fff;font-size:16px;padding:0 20px;text-align:center;";
    const btn = document.createElement("button");
    btn.textContent = "カードを開いて送る";
    btn.style.cssText = "font-size:18px;padding:14px 30px;border-radius:10px;border:0;background:#5b6cff;color:#fff;";
    const alt = document.createElement("button");
    alt.textContent = "JSONで保存する";
    alt.style.cssText = "font-size:13px;padding:8px 18px;border-radius:8px;border:1px solid #778;background:transparent;color:#ccd;";
    const closeB = document.createElement("button");
    closeB.textContent = "閉じる";
    closeB.style.cssText = "font-size:13px;padding:8px 18px;border-radius:8px;border:1px solid #556;background:transparent;color:#99a;";
    closeB.onclick = () => ovBox.remove();
    const ov = ovBox;
    // 全曲取得が一部しか取れなかった等の注記。進捗表示はジャケット取得の表示にすぐ
    // 上書きされて読めないので、完了の画面に残す
    const note = document.createElement("div");
    note.textContent = window.__grcNote ?? "";
    window.__grcNote = null;
    note.style.cssText = "color:#ffd27a;font-size:13px;line-height:1.6;padding:0 24px;text-align:center;";
    ov.append(msg, ...(note.textContent ? [note] : []), btn, alt, closeB);
    // 送信の状態は開いたタブをまたいで1つ（自動送信の後にボタンを押しても二重に進めない）
    let saved = false;
    let refetchP = null;
    // 送信の実体。auto=1で開いたタブは保存後に自分で閉じる（タブが残らない）
    const startSend = (auto) => {
      const w = window.open(`${TOOL_ORIGIN}/?receive=1${auto ? "&auto=1" : ""}`, "grc-tool");
      if (!w) return false;
      let toolStore = null;
      const onMsg = (e) => {
        if (e.origin !== TOOL_ORIGIN) return;
        // ツールのジャケット保管庫ID（受信準備の合図の前と、保存の直前に届く）
        if (e.data?.type === "grc-store") toolStore = e.data.storeId ?? null;
        if (e.data === "grc-ready" && !saved) {
          // 取り直しの最中に開かれたタブには、取り直しが済んでから送る
          if (refetchP) { refetchP.then(() => { if (!saved) w.postMessage({ type: "grc-data", payload: out }, TOOL_ORIGIN); }); return; }
          const S = window.__grcJacketSent;
          const refetch = window.__grcRefetchJackets;
          // 送信済みの記録が別の保管庫のものなら、その記録を信じて飛ばした分がツールに無い。
          // ツールのタブを閉じてこのページを表に戻し、取り直してから送り直す
          // （裏に回ったタブはスマホだと止められ、取り直しが終わらない）
          if (refetch && S && toolStore && S.load(out.game).size && S.storeId(out.game) !== toolStore) {
            window.__grcRefetchJackets = null;
            window.removeEventListener("message", onMsg);
            try { w.close(); } catch {}
            refetchP = refetch((d, n) => { msg.textContent = `ジャケットを取り直し中… ${d}/${n}（このページを開いたままにしてください）`; })
              .then((j) => { if (Object.keys(j).length) out.jackets = j; })
              .catch(() => {})
              .then(() => {
                refetchP = null;
                if (saved || startSend(true)) return;
                msg.textContent = "ジャケットを取り直しました。「カードを開いて送る」を押してください";
              });
            return;
          }
          w.postMessage({ type: "grc-data", payload: out }, TOOL_ORIGIN);
        }
        if (e.data === "grc-saved" && !saved) {
          saved = true;
          window.removeEventListener("message", onMsg);
          if (toolStore && window.__grcJacketSent) {
            const S = window.__grcJacketSent;
            const ids = S.storeId(out.game) === toolStore ? S.load(out.game) : new Set();
            Object.keys(out.jackets ?? {}).forEach((id) => ids.add(id));
            S.save(out.game, toolStore, ids);
          }
          msg.textContent = "カードに反映されました";
          btn.textContent = "カードを見る";
          btn.onclick = () => window.open(TOOL_ORIGIN, "grc-tool");
          alt.remove();
        }
      };
      window.addEventListener("message", onMsg);
      msg.textContent = "送信中…";
      return true;
    };
    btn.onclick = () => {
      if (!startSend(false)) msg.textContent = "ポップアップがブロックされました。「JSONで保存する」を使ってください";
    };
    alt.onclick = () => { ov.remove(); window.__grcDownload(out); };
    // まず自動送信を試す（許可されていればタップ不要・タブは保存後に自動で閉じる）。
    // ブロックされたらボタン表示のまま＝従来のワンタップ。
    if (startSend(true)) {
      msg.textContent = "自動送信中…（ブラウザがポップアップを許可している場合）";
    } else {
      msg.textContent = `${out.game} のデータ取得が完了しました（毎回自動にしたい場合は、このサイトのポップアップを許可してください）`;
    }
    return true;
  };
  const host = location.host;
  if (host.includes('maimaidx.jp')) return run_maimai();
  if (host.includes('chunithm-net')) return run_chunithm();
  if (host.includes('ongeki-net.com')) return run_ongeki();
  alert('ゲキチュウマイのNETサイト（maimaidx.jp / chunithm-net / ongeki-net.com）で実行してください');

  async function run_maimai() {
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
  }

  async function run_chunithm() {
  const VERSION = '0.3.0';
  const BASE = `${location.origin}/chuni-mobile/html/mobile`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 全曲取得（任意）: 難易度ごとの楽曲別レコード（5ページ）も読む
  const wantAll = (await window.__grcAsk?.('chunithm-all', '取得する範囲を選んでください', [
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
  const fetchDoc = async (url) => {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`fetch失敗 ${res.status}: ${url}`);
    return new DOMParser().parseFromString(await res.text(), 'text/html');
  };

  // ---- ホーム: 名前と画像数字レーティング ----
  console.log('[chunithm] プレイヤーデータ取得中…');
  window.__grcProgress?.('プレイヤーデータ取得中…');
  const home = await fetchDoc(`${BASE}/home/`);
  const playerName = home.querySelector('.player_name_in')?.textContent.trim() ?? '(取得失敗)';
  let rating = 0;
  {
    // rating_<color>_<n>.png の並び。comma が小数点
    const imgs = home.querySelectorAll('.player_rating_num_block img');
    let s = '';
    for (const img of imgs) {
      const m = img.src.match(/rating_[a-z]+_(comma|\d+)\.png/);
      if (!m) continue;
      s += m[1] === 'comma' ? '.' : String(parseInt(m[1], 10));
    }
    rating = parseFloat(s) || 0;
  }
  await sleep(1500);

  // ---- ベスト枠30・新曲枠20 ----
  const DIFF_BY_INPUT = { 0: 'BASIC', 1: 'ADVANCED', 2: 'EXPERT', 3: 'MASTER', 4: 'ULTIMA' };
  // 対象曲の欄の後ろに「レーティング候補曲」（枠に入っていない次点10曲）の欄が続く。
  // 候補まで読むと対象曲が40曲になり、レートの検算もカードの枠も狂う。
  // 候補は別の囲みに入っているので、最初の譜面と同じ囲みのものだけ読む
  const frameBoxes = (doc) => {
    const all = [...doc.querySelectorAll('.musiclist_box')];
    const frame = all[0]?.closest('form')?.parentElement;
    return frame ? all.filter((b) => b.closest('form')?.parentElement === frame) : all;
  };
  const parseList = (doc) =>
    frameBoxes(doc).map((b) => ({
      title: b.querySelector('.music_title')?.textContent.trim() ?? '',
      difficulty:
        DIFF_BY_INPUT[b.querySelector('input[name="diff"]')?.value] ??
        (/bg_ultima/.test(b.className) ? 'ULTIMA' : /bg_master/.test(b.className) ? 'MASTER' : 'EXPERT'),
      level: 0,
      isConstant: false,
      score: parseInt(
        b.querySelector('.play_musicdata_highscore .text_b')?.textContent.replace(/,/g, '') ?? '0', 10) || 0,
      ratingValue: null,
      jacketUrl: null,
      _idx: b.querySelector('input[name="idx"]')?.value ?? null,
      _diff: b.querySelector('input[name="diff"]')?.value ?? null,
      _genre: b.querySelector('input[name="genre"]')?.value ?? '99',
      _token: b.querySelector('input[name="token"]')?.value ?? null,
    }));

  console.log('[chunithm] ベスト枠取得中…');
  window.__grcProgress?.('ベスト枠を取得中…');
  const best = parseList(await fetchDoc(`${BASE}/home/playerData/ratingDetailBest/`));
  if (best.length === 0) {
    alert('ベスト枠を取得できませんでした。\nCHUNITHM-NETのスタンダードコース（有料）未加入か、ログインが切れている可能性があります');
    return;
  }
  await sleep(1500);
  console.log('[chunithm] 新曲枠取得中…');
  window.__grcProgress?.('新曲枠を取得中…');
  let recent = [];
  try {
    recent = parseList(await fetchDoc(`${BASE}/home/playerData/ratingDetailRecent/`));
  } catch (e) {
    console.warn('[chunithm] 新曲枠取得失敗:', e.message);
  }

  // ---- 定数DB補完＋単曲レート計算 ----
  // 単曲レート式: SSS+(1,009,000)=定数+2.15 / SSS=+2.00 / SS+=+1.50 / SS=+1.00 /
  // S+=+0.60 / S=+0.00、境界間は線形補間（→ docs/specs.md）
  const singleRating = (c, s) => {
    if (s >= 1009000) return c + 2.15;
    if (s >= 1007500) return c + 2.0 + (s - 1007500) * 0.0001;
    if (s >= 1005000) return c + 1.5 + (s - 1005000) * 0.0002;
    if (s >= 1000000) return c + 1.0 + (s - 1000000) * 0.0001;
    if (s >= 990000) return c + 0.6 + (s - 990000) * 0.00004;
    if (s >= 975000) return c + (s - 975000) * 0.00004;
    // S未満にも正のレート値がある（AkashiSN/CHUNITHM-Rate-Calculator準拠の帯。
    // この帯＋「各曲2位切り捨て→合計/50→2位切り捨て」でNET表示と一致する。
    // 注: chunirecのS未満表示とは0.01ズレる例あり（原因未特定））
    if (s >= 950000) return c - 1.5 + ((s - 950000) * 3.0) / 50000;
    if (s >= 925000) return c - 3.0 + ((s - 925000) * 3.0) / 50000;
    if (s >= 900000) return c - 5.0 + ((s - 900000) * 4.0) / 50000;
    if (s >= 800000) return Math.max(0, c - 7.5 + ((s - 800000) * 1.25) / 50000);
    return 0;
  };
  const d3 = (d) => d.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  // 全曲取得でも引くので try の外に置く（DBが取れなければ null のまま）
  let dbByIdx = null;
  let dbByTitle = null;
  try {
    console.log('[chunithm] 譜面定数DB取得中…');
    window.__grcProgress?.('譜面定数DBを取得中…');
    const db = await dbFetch('https://reiwa.f5.si/chunithm_record.json');
    const byIdx = new Map();
    const byTitle = new Map();
    for (const r of db) {
      if (r.idx != null) byIdx.set(`${r.idx}|${d3(r.diff)}`, r);
      byTitle.set(`${r.title}|${d3(r.diff)}`, r);
    }
    dbByIdx = byIdx;
    dbByTitle = byTitle;
    for (const s of [...best, ...recent]) {
      const r = byIdx.get(`${s._idx}|${d3(s.difficulty)}`) ?? byTitle.get(`${s.title}|${d3(s.difficulty)}`);
      if (!r || typeof r.const !== 'number') continue;
      s.level = r.const;
      s.isConstant = true;
        s.constUnknown = !!(r.is_unknown ?? r.unknown);
      s.version = r.version ?? null; // バージョン別の表で使う（maimaiと同じ）
      s._img = r.img;
      // 端数は四捨五入ではなく切り捨て（実データ検算でNET表示と完全一致。
      // 四捨五入だと0.01ズレる）
      s.ratingValue = Math.floor(singleRating(r.const, s.score) * 100) / 100;
    }
    best.sort((a, b) => (b.ratingValue ?? -1) - (a.ratingValue ?? -1));
    recent.sort((a, b) => (b.ratingValue ?? -1) - (a.ratingValue ?? -1));
  } catch (e) {
    console.warn('[chunithm] 定数DB取得失敗（定数なしで続行）:', e.message);
  }

  // ---- ジャケット ----
  // chunirecのimgハッシュはNET側のジャケットファイル名とは別物のため使えない。
  // 各曲の詳細ページ（sendMusicDetail、token付きPOST）から本物のジャケットURLを
  // 取り出し、<img>→同一オリジンcanvasでdata URL化する。
  console.log('[chunithm] ジャケット取得中…（曲詳細ページ経由、少し時間がかかります）');
  const imgToDataUrl = (src) =>
    new Promise((res) => {
      const img = new Image();
      const t = setTimeout(() => res(null), 8000);
      img.onload = () => {
        clearTimeout(t);
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          res(c.toDataURL('image/jpeg', 0.9));
        } catch (e) {
          console.warn('[chunithm] canvas変換失敗:', src, e.message);
          res(null);
        }
      };
      img.onerror = () => {
        clearTimeout(t);
        res(null);
      };
      img.src = src;
    });
  let loggedSample = false;
  // ランプのアイコン名はNET側の変更で変わりうるので、実際に出た名前を控えて出す
  const lampIcons = new Set();
  let lampBlockMiss = 0; // 対象難易度のブロックが詳細ページ内に見つからなかった曲数
  const __jList = [...best, ...recent].filter((s) => s._idx && s._token);
  let __ji = 0;
  for (const s of [...best, ...recent]) {
    if (!s._idx || !s._token) continue;
    window.__grcProgress?.(`ジャケット取得中… ${++__ji}/${__jList.length}`);
    try {
      const res = await fetch(`${BASE}/record/musicGenre/sendMusicDetail/`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          diff: s._diff ?? '3', genre: s._genre, idx: s._idx, token: s._token,
        }).toString(),
      });
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      // 同じ詳細ページからクリアランプ（AJ/FC）も拾う。追加のリクエストは要らない。
      // 詳細ページには全難易度のブロックが並ぶため、対象難易度のブロック
      // （bg_master 等のクラス）内の画像だけを見る。ブロックが見つからない場合は
      // ページ全体へフォールバックしない（別難易度のマークを拾う誤判定になるため、
      // マーク無し扱いにして最後に警告を出す）。
      {
        [...doc.querySelectorAll('img')].forEach((i) => {
          const m = (i.getAttribute('src') ?? '').match(/icon_[a-z0-9_]+/);
          if (m) lampIcons.add(m[0]);
        });
        const blocks = [...doc.querySelectorAll(`[class*="bg_${s.difficulty.toLowerCase()}"]`)];
        if (blocks.length > 0) {
          const srcs = blocks.flatMap((b) =>
            [...b.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? ''));
          const hit = (re) => srcs.some((u) => re.test(u));
          s.comboMark = hit(/alljustice(critical)?/i) ? 'AJ'
            : hit(/fullcombo|full_combo/i) ? 'FC' : null;
          s.chainMark = hit(/fullchain2|fullchain_gold/i) ? 'FC2'
            : hit(/fullchain/i) ? 'FC1' : null;
        } else {
          s.comboMark = null;
          s.chainMark = null;
          lampBlockMiss++;
        }
      }
      // 詳細ページ内のジャケット: /mobile/img/ 配下でUI部品でない最初の画像
      const imgEl = [...doc.querySelectorAll('img')].find((i) => {
        const src = i.getAttribute('src') ?? '';
        return /\/mobile\/img\//.test(src) && !/icon|btn|bg_|rank|lamp/.test(src);
      });
      if (imgEl) {
        const url = new URL(imgEl.getAttribute('src'), location.origin).href;
        if (!loggedSample) {
          console.log('[chunithm] ジャケットURL例:', url);
          loggedSample = true;
        }
        s.jacketUrl = await imgToDataUrl(url);
      }
      if (!s.jacketUrl) console.warn('[chunithm] ジャケット失敗:', s.title);
    } catch (e) {
      console.warn('[chunithm] 詳細ページ取得失敗:', s.title, e.message);
    }
    await sleep(400);
  }

  // ---- 全曲取得: 難易度ごとの楽曲別レコードを読む ----
  // 一覧は token 付きの POST（send<難易度>）で切り替わり、結果のページに全曲が並ぶ。
  // 1難易度1リクエストで済むので、曲ごとの詳細ページは開かない（NET への負荷を増やさない）。
  // そのためジャケットは付かない（一覧にジャケットが無く、定数DBの img は NET のファイル名と別物）
  const extra = [];
  let extraComplete = false;
  let extraBuilt = false;
  if (wantAll) {
    const ORDER = [['Basic', 'BASIC'], ['Advanced', 'ADVANCED'], ['Expert', 'EXPERT'], ['Master', 'MASTER'], ['Ultima', 'ULTIMA']];
    const okDiffs = new Set();
    const rows = [];
    let token = null;
    try {
      token = (await fetchDoc(`${BASE}/record/musicGenre/`)).querySelector('input[name="token"]')?.value ?? null;
    } catch (e) {
      console.warn('[chunithm] 楽曲別レコードを開けませんでした:', e.message);
    }
    const readDiff = async ([send, difficulty]) => {
      if (!token) return;
      try {
        const res = await fetch(`${BASE}/record/musicGenre/send${send}`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ genre: '99', token }).toString(),
        });
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        // 次の切り替えには、返ってきたページの token を使う
        token = doc.querySelector('input[name="token"]')?.value ?? token;
        const boxes = [...doc.querySelectorAll('.musiclist_box')];
        // 一覧は未プレイ曲も並ぶので、1件も無ければ別ページ（エラー等）とみなす
        if (!new URL(res.url).pathname.includes(`/record/musicGenre/${send.toLowerCase()}`) || boxes.length === 0) return;
        okDiffs.add(difficulty);
        for (const b of boxes) {
          const score = parseInt(b.querySelector('.play_musicdata_highscore .text_b')?.textContent.replace(/,/g, '') ?? '', 10);
          if (!Number.isFinite(score) || score <= 0) continue; // 未プレイ
          const srcs = [...b.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '');
          const hit = (re) => srcs.some((u) => re.test(u));
          rows.push({
            idx: b.querySelector('input[name="idx"]')?.value ?? null,
            title: b.querySelector('.music_title')?.textContent.trim() ?? '',
            difficulty,
            score,
            comboMark: hit(/alljustice(critical)?/i) ? 'AJ' : hit(/fullcombo|full_combo/i) ? 'FC' : null,
            chainMark: hit(/fullchain2|fullchain_gold/i) ? 'FC2' : hit(/fullchain/i) ? 'FC1' : null,
          });
        }
      } catch (e) {
        console.warn('[chunithm] 一覧の読み取り失敗:', difficulty, e.message);
      }
    };
    for (let i = 0; i < ORDER.length; i++) {
      window.__grcProgress?.(`スコア一覧を読み込み中… ${i + 1}/${ORDER.length}`);
      await sleep(1500);
      await readDiff(ORDER[i]);
    }
    // 読めなかった難易度は1回だけ読み直す（1つ欠けただけで全ページを取り直させないため）
    for (const o of ORDER.filter(([, d]) => !okDiffs.has(d))) {
      window.__grcProgress?.(`スコア一覧を読み直し中… ${o[1]}`);
      await sleep(1500);
      await readDiff(o);
    }
    // 読めた難易度ぶんだけでも extra として送る。全難易度が揃ったかは extraComplete で持つ
    extraBuilt = !!dbByIdx && rows.length > 0;
    extraComplete = extraBuilt && ORDER.every(([, d]) => okDiffs.has(d));
    if (extraBuilt) {
      // 対象曲（ベスト・新曲枠）と重なる譜面は除く
      const inTarget = new Set([...best, ...recent].map((s) => `${s._idx}|${s.difficulty}`));
      let noConst = 0;
      for (const r of rows) {
        if (inTarget.has(`${r.idx}|${r.difficulty}`)) continue;
        const d = dbByIdx.get(`${r.idx}|${d3(r.difficulty)}`) ?? dbByTitle.get(`${r.title}|${d3(r.difficulty)}`);
        if (!d || typeof d.const !== 'number' || !(d.const > 0)) {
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
          ratingValue: Math.floor(singleRating(d.const, r.score) * 100) / 100,
          jacketUrl: null,
          idx: r.idx,
          version: d.version ?? null,
          comboMark: r.comboMark,
          chainMark: r.chainMark,
        });
      }
      console.log(`[chunithm] 全曲: 一覧${rows.length}譜面 / 対象外${extra.length}譜面 / 定数DBに無い${noConst}` +
        (extraComplete ? '' : ' / ⚠一部の難易度が未取得'));
    }
    if (!extraComplete) {
      const missing = ORDER.filter(([, d]) => !okDiffs.has(d)).map(([, d]) => d);
      console.warn('[chunithm] 全曲取得は一部のみ。読めなかった難易度:', missing.join(', ') || '(定数DB取得失敗)');
      const note = extraBuilt
        ? `全曲取得は一部のみ（${missing.join('/') || '定数DB'}が未取得）。定数表・バージョン別には使えます`
        : '全曲取得に失敗しました。対象曲のみ送ります';
      window.__grcProgress?.(note);
      window.__grcNote = note; // 完了の画面にも残す（進捗表示はすぐ上書きされる）
    }
  }

  console.log('[chunithm] 詳細ページのアイコン:', [...lampIcons].sort().join(', ') || '(なし)');
  if (lampBlockMiss > 0) {
    console.warn(`[chunithm] ${lampBlockMiss}曲で対象難易度のブロックが見つからず、マークを付けませんでした（NET側の構造変更の可能性）`);
  }
  // idx は残す: NET と定数DBで曲名の表記が違う曲を、ツール側が未プレイと取り違えないため
  const strip = (l) => l.map(({ _idx, _img, _diff, _genre, _token, ...s }) => ({ ...s, idx: _idx ?? null }));
  const out = {
    game: 'chunithm',
    playerName,
    rating,
    fetchedAt: new Date().toISOString(),
    toolVersion: VERSION,
    best: strip(best),
    recent: strip(recent),
  };
  // 全曲取得を選んで一覧とDBが読めたときだけ付ける（空でも「取得した」ことが伝わる）
  if (extraBuilt) {
    out.extra = extra;
    out.extraComplete = extraComplete;
  }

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
  a.download = `chunithm-${d0.getFullYear()}${p2(d0.getMonth() + 1)}${p2(d0.getDate())}-${p2(d0.getHours())}${p2(d0.getMinutes())}.json`;
  a.click();
  console.log('[chunithm] 完了:', out);
  }

  async function run_ongeki() {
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
  }
})();
