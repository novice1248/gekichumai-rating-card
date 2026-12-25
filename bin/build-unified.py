#!/usr/bin/env python3
"""bookmarklets/{maimai,chunithm,ongeki}.js から統合版 gekichumai.js を生成する。

各ファイルは `(async () => { ... })();` のIIFE。中身を関数化してホスト判別で振り分ける。
個別ファイルが正典。編集したらこのスクリプトを再実行すること:
    /usr/bin/python3 bin/build-unified.py
"""
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent / 'bookmarklets'

# 全曲取得のジャケットの送信済み記録（NETサイト側のlocalStorage）。ツールが保存を
# 確認したIDだけ記録し、次回からは送らない。ツール側の保管庫IDが変わったら
# （保存データを消した等）記録を捨てて送り直す
JACKET_JS = r'''  // 前の実行（同じページで別の範囲を取った等）の取り直し関数を残さない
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
'''
parts = []
for game in ['maimai', 'chunithm', 'ongeki']:
    src = (root / f'{game}.js').read_text(encoding='utf-8')
    m = re.search(r'\(async \(\) => \{\n(.*)\n\}\)\(\);\n?$', src, re.S)
    assert m, game
    body = m.group(1)
    parts.append(f'  async function run_{game}() {{\n{body}\n  }}\n')

out = (
    '// ゲキチュウマイ統合データ取得スクリプト（3機種共通・ブックマーク1個用）\n'
    '// このファイルは自動生成。編集は bookmarklets/<機種>.js に行い、\n'
    '// bin/build-unified.py で再生成すること。\n'
    '// 使い方: 各NETサイト上でコンソールに貼り付けて実行（サイトを自動判別）。\n'
    '//  - maimai / オンゲキ: レーティング対象曲ページで実行\n'
    '//  - チュウニズム: ログイン済みならどのページでも可\n'
    '//  - maimaiのFC/APマーク（任意）: ジャンル別スコアページで実行すると収集される\n\n'
    '(async () => {\n'
    "  console.log('[grc] 取得スクリプト v0.3.0');\n"

    '  // ローダー（script src注入）経由なら、読み込み元＝ツールのオリジンを特定し、\n'
    '  // 完了時に画面へオーバーレイを出して「タップでツールを開いて送る」（ファイルレス）。\n'
    '  // 開始時にwindow.openしない理由: ブックマークレット由来のopenはスマホSafariで\n'
    '  // 毎回ポップアップブロックされる。タップは本物のユーザー操作なので許可される。\n'
    '  // コンソール貼り付け時は currentScript が無いので従来のダウンロードになる。\n'
    '  const TOOL_ORIGIN = document.currentScript?.src ? new URL(document.currentScript.src).origin : null;\n'
    '  window.__grcDownload = (out) => {\n'
    '    const a = document.createElement("a");\n'
    '    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));\n'
    '    const d = new Date();\n'
    '    const ts = d.toISOString().slice(0, 10).replace(/-/g, "") + "-" +\n'
    '      String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0");\n'
    '    a.download = `${out.game}-${ts}.json`;\n'
    '    a.click();\n'
    '  };\n'
    '  // 進捗オーバーレイ（取得中の各段階を表示。完了時は送信ボタンに切り替わる）\n'
    '  let ovBox = null;\n'
    '  let ovMsg = null;\n'
    '  const ensureOverlay = () => {\n'
    '    if (ovBox) return;\n'
    '    ovBox = document.createElement("div");\n'
    '    ovBox.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(10,12,30,.9);' \
    'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-family:sans-serif;";\n'
    '    ovMsg = document.createElement("div");\n'
    '    ovMsg.style.cssText = "color:#fff;font-size:16px;padding:0 20px;text-align:center;line-height:1.8;";\n'
    '    ovBox.appendChild(ovMsg);\n'
    '    document.body.appendChild(ovBox);\n'
    '  };\n'
    '  window.__grcProgress = (text) => {\n'
    '    ensureOverlay();\n'
    '    ovMsg.textContent = text;\n'
    '  };\n'
    '  // 取得前の選択（オーバーレイ上のボタン）。選ばれた値で解決する。\n'
    '  // 前回の選択をこのサイトのlocalStorageに覚えておき、強調表示する\n'
    '  window.__grcAsk = (key, text, options) => new Promise((ok) => {\n'
    '    ensureOverlay();\n'
    '    ovMsg.textContent = text;\n'
    '    const LS = "grc-ask:" + key;\n'
    '    let last = null;\n'
    '    try { last = localStorage.getItem(LS); } catch {}\n'
    '    const btns = options.map(([value, label]) => {\n'
    '      const b = document.createElement("button");\n'
    '      b.textContent = label;\n'
    '      const on = value === last || (last === null && value === options[0][0]);\n'
    '      b.style.cssText = "font-size:16px;padding:12px 24px;border-radius:10px;min-width:260px;" +\n'
    '        (on ? "border:0;background:#5b6cff;color:#fff;" : "border:1px solid #778;background:transparent;color:#ccd;");\n'
    '      b.onclick = () => {\n'
    '        try { localStorage.setItem(LS, value); } catch {}\n'
    '        btns.forEach((x) => x.remove());\n'
    '        ok(value);\n'
    '      };\n'
    '      return b;\n'
    '    });\n'
    '    ovBox.append(...btns);\n'
    '  });\n'
    + JACKET_JS +
    '  window.__grcSend = (out) => {\n'
    '    if (!TOOL_ORIGIN || TOOL_ORIGIN.includes(location.host)) return false;\n'
    '    ensureOverlay();\n'
    '    ovBox.textContent = "";\n'
    '    const msg = document.createElement("div");\n'
    '    msg.textContent = `${out.game} のデータ取得が完了しました`;\n'
    '    msg.style.cssText = "color:#fff;font-size:16px;padding:0 20px;text-align:center;";\n'
    '    const btn = document.createElement("button");\n'
    '    btn.textContent = "カードを開いて送る";\n'
    '    btn.style.cssText = "font-size:18px;padding:14px 30px;border-radius:10px;border:0;background:#5b6cff;color:#fff;";\n'
    '    const alt = document.createElement("button");\n'
    '    alt.textContent = "JSONで保存する";\n'
    '    alt.style.cssText = "font-size:13px;padding:8px 18px;border-radius:8px;border:1px solid #778;background:transparent;color:#ccd;";\n'
    '    const closeB = document.createElement("button");\n'
    '    closeB.textContent = "閉じる";\n'
    '    closeB.style.cssText = "font-size:13px;padding:8px 18px;border-radius:8px;border:1px solid #556;background:transparent;color:#99a;";\n'
    '    closeB.onclick = () => ovBox.remove();\n'
    '    const ov = ovBox;\n'
    '    // 全曲取得が一部しか取れなかった等の注記。進捗表示はジャケット取得の表示にすぐ\n'
    '    // 上書きされて読めないので、完了の画面に残す\n'
    '    const note = document.createElement("div");\n'
    '    note.textContent = window.__grcNote ?? "";\n'
    '    window.__grcNote = null;\n'
    '    note.style.cssText = "color:#ffd27a;font-size:13px;line-height:1.6;padding:0 24px;text-align:center;";\n'
    '    ov.append(msg, ...(note.textContent ? [note] : []), btn, alt, closeB);\n'
    '    // 送信の状態は開いたタブをまたいで1つ（自動送信の後にボタンを押しても二重に進めない）\n'
    '    let saved = false;\n'
    '    let refetchP = null;\n'
    '    // 送信の実体。auto=1で開いたタブは保存後に自分で閉じる（タブが残らない）\n'
    '    const startSend = (auto) => {\n'
    '      const w = window.open(`${TOOL_ORIGIN}/?receive=1${auto ? "&auto=1" : ""}`, "grc-tool");\n'
    '      if (!w) return false;\n'
    '      let toolStore = null;\n'
    '      const onMsg = (e) => {\n'
    '        if (e.origin !== TOOL_ORIGIN) return;\n'
    '        // ツールのジャケット保管庫ID（受信準備の合図の前と、保存の直前に届く）\n'
    '        if (e.data?.type === "grc-store") toolStore = e.data.storeId ?? null;\n'
    '        if (e.data === "grc-ready" && !saved) {\n'
    '          // 取り直しの最中に開かれたタブには、取り直しが済んでから送る\n'
    '          if (refetchP) { refetchP.then(() => { if (!saved) w.postMessage({ type: "grc-data", payload: out }, TOOL_ORIGIN); }); return; }\n'
    '          const S = window.__grcJacketSent;\n'
    '          const refetch = window.__grcRefetchJackets;\n'
    '          // 送信済みの記録が別の保管庫のものなら、その記録を信じて飛ばした分がツールに無い。\n'
    '          // ツールのタブを閉じてこのページを表に戻し、取り直してから送り直す\n'
    '          // （裏に回ったタブはスマホだと止められ、取り直しが終わらない）\n'
    '          if (refetch && S && toolStore && S.load(out.game).size && S.storeId(out.game) !== toolStore) {\n'
    '            window.__grcRefetchJackets = null;\n'
    '            window.removeEventListener("message", onMsg);\n'
    '            try { w.close(); } catch {}\n'
    '            refetchP = refetch((d, n) => { msg.textContent = `ジャケットを取り直し中… ${d}/${n}（このページを開いたままにしてください）`; })\n'
    '              .then((j) => { if (Object.keys(j).length) out.jackets = j; })\n'
    '              .catch(() => {})\n'
    '              .then(() => {\n'
    '                refetchP = null;\n'
    '                if (saved || startSend(true)) return;\n'
    '                msg.textContent = "ジャケットを取り直しました。「カードを開いて送る」を押してください";\n'
    '              });\n'
    '            return;\n'
    '          }\n'
    '          w.postMessage({ type: "grc-data", payload: out }, TOOL_ORIGIN);\n'
    '        }\n'
    '        if (e.data === "grc-saved" && !saved) {\n'
    '          saved = true;\n'
    '          window.removeEventListener("message", onMsg);\n'
    '          if (toolStore && window.__grcJacketSent) {\n'
    '            const S = window.__grcJacketSent;\n'
    '            const ids = S.storeId(out.game) === toolStore ? S.load(out.game) : new Set();\n'
    '            Object.keys(out.jackets ?? {}).forEach((id) => ids.add(id));\n'
    '            S.save(out.game, toolStore, ids);\n'
    '          }\n'
    '          msg.textContent = "カードに反映されました";\n'
    '          btn.textContent = "カードを見る";\n'
    '          btn.onclick = () => window.open(TOOL_ORIGIN, "grc-tool");\n'
    '          alt.remove();\n'
    '        }\n'
    '      };\n'
    '      window.addEventListener("message", onMsg);\n'
    '      msg.textContent = "送信中…";\n'
    '      return true;\n'
    '    };\n'
    '    btn.onclick = () => {\n'
    '      if (!startSend(false)) msg.textContent = "ポップアップがブロックされました。「JSONで保存する」を使ってください";\n'
    '    };\n'
    '    alt.onclick = () => { ov.remove(); window.__grcDownload(out); };\n'
    '    // まず自動送信を試す（許可されていればタップ不要・タブは保存後に自動で閉じる）。\n'
    '    // ブロックされたらボタン表示のまま＝従来のワンタップ。\n'
    '    if (startSend(true)) {\n'
    '      msg.textContent = "自動送信中…（ブラウザがポップアップを許可している場合）";\n'
    '    } else {\n'
    '      msg.textContent = `${out.game} のデータ取得が完了しました（毎回自動にしたい場合は、このサイトのポップアップを許可してください）`;\n'
    '    }\n'
    '    return true;\n'
    '  };\n'
    '  const host = location.host;\n'
    "  if (host.includes('maimaidx.jp')) return run_maimai();\n"
    "  if (host.includes('chunithm-net')) return run_chunithm();\n"
    "  if (host.includes('ongeki-net.com')) return run_ongeki();\n"
    "  alert('ゲキチュウマイのNETサイト（maimaidx.jp / chunithm-net / ongeki-net.com）で実行してください');\n\n"
    + '\n'.join(parts)
    + '})();\n'
)
(root / 'gekichumai.js').write_text(out, encoding='utf-8')
print('generated bookmarklets/gekichumai.js', len(out), 'bytes')
