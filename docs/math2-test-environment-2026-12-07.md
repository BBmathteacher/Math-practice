# 数学Ⅱ（式と証明・複素数と方程式）試験環境での動作確認 2026-12-07

本番 Firebase（bb-education-cf310）には一切接続していない。ローカルの Firebase Emulator（Auth・Firestore、
プロジェクト `demo-mathpractice`、本リポジトリの `firestore.rules`）で確認した。

## 使用データ

- BB QUANTUM `release_math2.py --test-environment` が出力した `math-practice-package.TEST-ONLY.json`
  （schemaVersion 2、教材2件、408問、mathFormat texlite1）。
- 408問はすべて BB QUANTUM の独立数学検証に合格した「演習」（原題なし）。
  この試験環境用パッケージ内の承認は **試験環境用の仮承認であり、本番の教員承認ではない**。
  本番用パッケージ（教員承認済みのみ）は現時点で 0 問。
- 原題・類題（数学Ⅱ第一章A問題クリアー）は PDF 原本と抽出ファイルが開発環境に無いため未登録。

## 手順（再現方法）

```
npx firebase emulators:start --project demo-mathpractice --only auth,firestore   # firebase.json の rules に firestore.rules を指定
python3 -m http.server 5173 --bind 127.0.0.1
FIREBASE_SDK_DIR=<node_modules/firebase> PACKAGE=<package.json> OUT=<dir> node tests/e2e/math2-emulator.e2e.js
node --test tests/unit.test.js
```

エミュレータ接続は `localhost`/`127.0.0.1` かつ `?emulator=1` のときだけ有効（`firebase-auth.js`）。

## 結果：58 / 58 チェック合格（`docs/e2e-2026-12-07/results.json`）

| 工程 | 結果 |
|---|---|
| 教員ログイン | 合格 |
| JSON一括登録（408問、非公開で登録、教材2件を非公開で作成） | 合格（登録完了: 408問） |
| 再取込（既存IDは上書きしない） | 合格（0問登録／408問スキップ） |
| 単元の一括公開 数学Ⅱ／式と証明（7小単元 172問）・複素数と方程式（5小単元 236問） | 合格 |
| 生徒の新規登録・ログイン（スマートフォン iPhone 13／iPad／PC 1366px） | 合格 |
| 数学Ⅱ → 章 → 小単元の選択（フリー演習） | 合格 |
| 数式表示（分数・累乗・根号・±・不等号、生の TeX 記号が残らない） | 合格 |
| 解答・採点（誤答・正答）、解説表示（数式付き） | 合格 |
| 演習履歴の保存（subject 数学Ⅱ・chapter・section・subunit・kind・selected・practiceMode） | 合格 |
| 今日の解き直し（当日の誤答が再出題、practiceMode retry） | 合格 |
| 今日の苦手克服（誤答の小単元から出題、practiceMode weak） | 合格 |
| 横スクロールなし・JSエラーなし（3端末） | 合格 |
| 既存の数学A教材・問題・学習履歴が変化しない／数学A生徒のフリー演習範囲・苦手克服が従来どおり | 合格 |

スクリーンショット：`docs/e2e-2026-12-07/`（teacher-pc, student-{phone,ipad,pc}-{free,question,explanation,dashboard}）。

## 演習モードの対応状況

| モード | 状況 |
|---|---|
| フリー演習 | 数学Ⅱ対応・確認済み |
| 今日の苦手克服 | 数学Ⅱ対応・確認済み |
| 今日の解き直し | 数学Ⅱ対応・確認済み |
| 間隔反復・単元確認テスト・授業前5分チャレンジ | 教材単位の既存機能。数学Ⅱ教材も選択肢に出るが今回の E2E では未操作 |
| 10分チャレンジ・ウィークリーチャレンジ | Math Practice に未実装（今回も未実装） |
| 5min Review（写真・リアルタイム） | 未実装（docs/5min-review-*.md は設計のみ） |

## 本番反映に必要な操作

1. 数学Ⅱ第一章A問題クリアーの PDF 原本と抽出ファイルの提供 → 原題登録・原本照合。
2. BB QUANTUM で教員が問題を確認・承認（承認済みのみ本番パッケージに入る）。
3. 本 PR のマージと Math Practice の本番デプロイ（import-check.js・math-render.js を含む）。
4. 教員画面から本番パッケージを一括登録 → 単元の一括公開。
