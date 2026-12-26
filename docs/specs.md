# レーティング仕様と出典

実装（`src/tiers.js` / `src/rank.js` / `bookmarklets/`）に埋めた数値の根拠。
ゲームのバージョンアップで表示や計算がズレたら、ここの出典を再確認して直す。

## maimai でらっくす

- 枠構成: 新曲枠15譜面＋ベスト枠35譜面（計50譜面の合計）
- 単曲レート = 譜面定数 × 達成率 × Rank係数（切り捨て）。達成率は100.5%が上限
- 出典: https://gamerch.com/maimai/533647 （レーティング・段位色・Rank係数）
  / https://gamerch.com/maimai/533359 （スコアランク）
  / https://sgimera.github.io/mai_RatingAnalyzer/maidx_rating.html （係数表）
- 対象曲ページ: `/maimai-mobile/home/ratingTargetMusic/`（要スタンダードコース）

## CHUNITHM

- 枠構成: ベスト枠30譜面＋新曲枠20譜面（計50譜面の平均）
- 単曲レート: 定数＋スコア帯ごとの加算（S以上は+0.0〜+2.15、S未満は減算帯）を
  線形補間。端数は各曲・平均とも小数第2位切り捨て
- 出典: https://wikiwiki.jp/chunithmwiki/レーティング・OVER%20POWER
  / https://wikiwiki.jp/chunithmwiki/ゲームシステム1 （スコアランク）
  / https://github.com/AkashiSN/CHUNITHM-Rate-Calculator-PHP （S未満の帯）
- ベスト枠ページ: `/chuni-mobile/html/mobile/home/playerData/ratingDetailBest/`

## オンゲキ（Re:Fresh新体系）

- 枠構成: 新曲枠10譜面＋ベスト枠50譜面＋プラチナスコア枠50譜面（合計÷50）
- 曲別TSレート: 基準点（1,010,000=+2.000 / 1,007,500=+1.750 / 1,000,000=+1.250 /
  990,000=+0.750 / 970,000=±0 / 900,000=−4.000 / 800,000=−6.000）の線形補間
  ＋スコアマーク（SS/SSS/SSS+ = +0.1/0.2/0.3）＋FULL BELL（+0.05）
  ＋クリアマーク（FC/AB/AB+ = +0.1/0.3/0.35）
- 曲別PSレート = ☆数 × 定数² ÷ 1000（☆は達成率94%から1%刻みで★1〜5）。
  達成率99%以上は虹色の★5になるが、PSレートは通常の★5と同じなので区別しない
- 出典: https://wikiwiki.jp/gameongeki/レーティングシステム
  / https://info-ongeki.sega.jp/9070/
- スコアランク: SSS+ 1,007,500 / SSS 1,000,000 / SS 990,000 / S 970,000。
  **AAA以下のしきい値は未確認**（`src/rank.js` で仮置き。表示にのみ影響）
- 対象曲ページ: `/ongeki-mobile/home/ratingTargetMusic/`（要プレミアムコース）

## maimai プレート（制覇系）

- 出典: https://gamerch.com/maimai/533650 （コレクション一覧(でらっくす) 制覇系）
- 対象: 真＝maimai〜PLUS、超＝GreeN … 輝＝FiNALE、熊＝でらっくす、華＝でらっくす PLUS、
  爽/煌＝Splash/PLUS、宙/星＝UNiVERSE/PLUS、祭/祝＝FESTiVAL/PLUS、双/宴＝BUDDiES/PLUS、
  鏡/彩＝PRiSM/PLUS、丸/廻＝CiRCLE/PLUS（各1バージョンずつ）。BASIC〜MASTER（Re:MASTERは不要）
- 舞系: FiNALEまでのスタンダード譜面全曲・BASIC〜Re:MASTER
- 条件: 極=FULL COMBO / 将=SSS / 神=ALL PERFECT / 舞舞=FULL SYNC DX
- 例外: 真将は存在しない。ジングルベル（STD）は真の対象外（舞系では対象で、STD の Re:MASTER も要る）。
  前前前世は制覇系の対象外
- **対象譜面は NET の「バージョン別」の一覧で決める**（`data.versionCharts`、取得スクリプト 0.4.0〜）。
  定数DBは曲の初出の版しか持たないが、プレートは譜面が足された版で数えるため:
  - 旧筐体の曲に後から足された DX 譜面は、足された版のプレートの対象（例: ジングルベル DX は祭）
  - でらっくす以降の曲に後から足されたスタンダード譜面も同じ（例: Technicians High の STD は宙）
  - 全曲取得のとき `record/musicVersion/` の選択肢（0 = maimai … 27 = MAGiCAL）を読み、版ごとに
    MASTER の一覧を1ページずつ読む（28ページ、1.2秒間隔）。DX/STD のアイコンはスコア枠の中にある
  - 2026-12-26 の実測: 旧筐体の13版は定数DBの版で数えた曲数と完全に一致。でらっくす以降は
    NET のほうが多い（FESTiVAL は 76 曲、定数DBの版だと 68 曲）。同名の別曲は Link だけ（PLUS と ORANGE）
  - maiツール（maiplate.vercel.app）の実績プレート表とも、祭（MASTER 13+ 以上）で一致
- 一覧を持たない古いデータは定数DBの版で数える（真〜輝はスタンダード譜面だけ）。このときは
  後から足された譜面を数えられないので、プレートの画面に取り直しの案内を出す
- 2026-12-26 に gamerch のコレクション一覧・曲ページと DXRating の実装で再確認。真の対象は88曲
- **未確認**（`src/plates.js` の仮定）: 上位マーク（FC+/AP+/SSS+/FDX+）も満たす扱い。
  STD/DXの両譜面が対象かは未確認で、定数DBの各譜面行の version で数えている。
  削除曲が定数DBに残っていると母数に入る。MAGiCALのプレートは出典に無い

## CHUNITHM OVER POWER・称号（`src/honor.js`）

- 1譜面の OVER POWER（c = 譜面定数）。S 以上は wiki の式と一致。**S 未満の式と丸めは
  reiwa.f5.si OVERGRAPH の実装に合わせたもので、公式・wiki の裏付けは無い**
  - 1,007,500 以上: (c+2)×5 + (score−1,007,500)/2500×3.75
  - 1,005,000 以上: (c+1.5)×5 + (score−1,005,000)/2500×2.5
  - 1,000,000 以上: (c+1)×5 + (score−1,000,000)/5000×2.5
  - 975,000 以上: c×5 + (score−975,000)/25000×5
  - 900,000 以上: (c−5)×5 + (score−900,000)/75000×25
  - 800,000 以上: (c−5)/2×5 + (score−800,000)/100000×(c−5)×2.5
  - 500,000 以上: (score−500,000)/300000×(c−5)×2.5、それ未満は 0
  - 丸め: 975,000 以上は 0.005 単位、未満は 0.05 単位で切り捨て
  - ランプ: FC +0.5、AJ +1.0、理論値（1,010,000）はさらに +0.25。理論値は (c+3)×5
- 曲ごとに、全難易度（WORLD'S END を除く）のうち OVER POWER が最大の1譜面を採る。
  母数は曲ごとの理論値の最大の合計。**未解禁の曲も母数に入れている**ので、ゲーム内の % より低く出ることがある
- 称号（版ごと、MASTER 以下の全譜面が条件、ULTIMA は不問）: SPIRIT = S（975,000）、
  TRIBUTE = SSS（1,007,500）、LEGEND = ALL JUSTICE。定数DBで定数の無い譜面は、取得側が
  持ってこないので母数から外している
- 出典: wikiwiki.jp/chunithmwiki（レーティング・OVER POWER、楽曲プレイ称号一覧）、
  reiwa.f5.si の overgraph / honor-progress の実装（2026-12-26 確認）

## ゲキチュ“ウマイ”度

- 合算値 = maimai×1 ＋ CHUNITHM×1000 ＋ オンゲキ×1000
- ランク: 虹（極）55,000〜 / 虹 50,000〜 / 鉑 47,750〜 / 金 45,500〜 / 銀 41,250〜
  （銀未満は未公表）
- 出典: 「CHUNITHM X-VERSE稼働直前＆10周年記念！ゲキ！チュウマイ公式生放送」
  https://www.youtube.com/watch?v=8crvpPjYIew （ランク表と例示
  「maimai 15,000 + CHUNITHM 16.00 + オンゲキ 19.000 → 50,000で虹」で係数を確定）

## 楽曲情報API（reiwa.f5.si）

- https://reiwa.f5.si/api.html — 3機種の譜面定数DB（`*_record.json`、chunirec互換）。
  非営利利用のみ・過度なリクエスト禁止。CORS許可あり
- 取得結果はlocalStorageに24時間キャッシュする

## 設計上の制約

- **定数×リザルトの紐付けデータは課金コース加入者にしか作らせない**。データの入口を
  レーティング対象曲ページ（課金限定）に限定し、非会員向けの取得経路は作らない。
  全曲スコア＋定数の表示（定数表の全曲取得・任意）も、対象曲ページから
  始めた実行の中でスコア一覧を読む形に限る（maimai・オンゲキは隠しiframe、チュウニズムは
  対象曲ページを fetch で読めた後にだけ楽曲別レコードを読む）。対象曲ページを開けたこと自体が
  課金コース加入の確認になるため。楽曲一覧ページは無料会員でも開けるので入口にしない。
  チェックサムが無い／合わないデータは整数Lv表示に格下げする
- ジャケットは取得スクリプトがNETサイト上（同一オリジン）で取得してdata URLで
  データに同梱する。ツール・リポジトリには著作物を含めない
- maimai・オンゲキのNETはページfetchが`/error/`へリダイレクトされるため、
  開いているページのDOMを直接解析する（チュウニズムのみfetch可）
