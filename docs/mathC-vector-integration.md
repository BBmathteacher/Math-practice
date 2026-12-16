# 数学C「ベクトル」の受け入れ（図形つき問題）

2026-12-16。ブランチ `claude/mathC-vector-figures`。本番の登録・公開・デプロイは行っていない（管理者承認待ち）。

## 何が増えたか

- **texlite1 のベクトル記法**：`\vec{a}`、`\overrightarrow{AB}`（文字の上に矢印、CSS のみ）、立体の関数名 `\sin \cos \tan`、`\theta`。一覧・履歴用の 1 行表示（plain）は `a⃗`・`AB⃗`。
- **問題の図**（任意項目 `figure: {svg, alt}`）：BB QUANTUM が問題文・正答と同じ数学データから生成した SVG。
  - 検査（`math-figure.js`）：4,096 バイト以下、要素は `svg g path text` のみ、属性は座標・色・字体の許可リストのみ、値は英数字と `# . , -` のみ（`url(`・`javascript:` などは通らない）、`xmlns` は SVG のみ、ルート1つ、入れ子の対応、alt 必須（200字以内）。
  - 表示：`<img src="data:image/svg+xml,...">` で問題文の下に表示（幅最大 340px、スマホでは全幅）。画像として描くため、検査をすり抜けた場合でもスクリプトや外部読み込みは起きない。
  - 検査は 取込（import-check.js）・配信版の作成（question-bank-build.cjs）・端末での単元ファイル読込（question-bank.js）の3か所。不合格の図を持つ問題は取り込まれない。
  - 承認の対象：図がある問題は snapshotHash に図も含める。**図のない既存問題のハッシュは変わらない**（数学A・Ⅱの承認台帳はそのまま有効）。
- 教材階層：科目 数学C ／ 章 ベクトル ／ 節 平面上のベクトル・空間のベクトル ／ 小単元12（教材 ID `mathC-vector-A`）。アプリの数学C の章一覧（ベクトル）は既存。

## 容量・通信量

| 項目 | 値 |
|---|---|
| 問題数（類題） | 1,368（図つき 454） |
| SVG 1枚 | 平均 806 B、最大 1,426 B |
| 単元ファイル（12） | 合計 約1.5 MB、最大 約229 KiB（上限 900 KiB） |

単元ファイルは内容ハッシュで端末に保存されるため、2回目以降は通信しない。図は問題データに含まれ、別の画像取得は発生しない。

## 確認（エミュレータ、合成アカウント）

`tests/e2e/mathC-vector-emulator.e2e.cjs` — **44/44 合格**（`docs/e2e-mathC-vector/results.json`、問題本文なし）。

- 教員：JSON 一括登録で 1,368問を非公開登録、図454件を保存、再取込は全件スキップ、教員一覧に生の TeX なし。
- 配信：合成の承認台帳（エミュレータ専用）で 数学C＋数学A の版を作成し、`scripts/publish-bank.cjs` で公開。
- 生徒（スマホ 390px・タブレット 820px・PC 1366px）：数学C ／ ベクトル の小単元を選んで出題、図の表示（読み込み完了・alt・画面内）、図のない問題で図が残らない、誤答・正答の採点と解説、生の TeX なし、横スクロールなし、学習記録（科目・章・小単元）。
- 数学A：同じ版で従来どおり出題・採点。数学A・Ⅱの教材・問題・学習履歴は不変。

画面写真は問題本文を含むため、リポジトリ外（一時ディレクトリ）にのみ出力し、目視で確認した。

実行方法：

```
FIREBASE_COMPAT_DIR=<node_modules/firebase@10.14.1> PACKAGE=<リポジトリ外の数学C パッケージ> \
  firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/e2e/mathC-vector-emulator.e2e.cjs"
```

## 本番までに必要なこと（管理者）

1. BB QUANTUM 側で 7項目の品質確認と教員承認（現在 承認 0問）。
2. 承認済みの単元別エクスポートから `question-bank-build.cjs --from-unit-bank` で版を作成し、`publish-bank.cjs`（dry-run → `--apply`）。
3. 教材 `mathC-vector-A` の公開チェック。
