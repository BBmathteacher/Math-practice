# UI刷新（Issue #92）：AI Studio のデザインの移植

見た目は AI Studio の版（`BBmathteacher/Math-practice-ui-renewal`、コミット `8fbf84c` の `ui-kit/ui/` と `renewal/src/`）を正本とし、数値・判定・保存・権限は本番のものをそのまま使う。AI Studio の公開ページ、UI Kit の ZIP、GitHub の `ui-kit` は、2027-01-02 の時点で同じ中身だった。

## 原本と移植先
| 対象 | AI Studio の原本 | 移植先 | 移植の仕方 |
|---|---|---|---|
| 進化図形（21段階・色・素材） | `evolution-data.js`、`evolution-meshes-ext.js`、`evolution-renderer.js` | `growth/` の同名 | 無変更 |
| 王冠・マスター証 | `crown.js` | `growth/crown.js` | 無変更。Lv30・50・70・100 の条件は今までどおり |
| レベルアップ演出 | `evolution-fx.js` | `growth/evolution-fx.js` | 演出は無変更。見本の数値を本番の値に替え、閉じた後の後始末と操作位置の戻しを追加 |
| 図形と本番のつなぎ | （なし） | `growth/orb.js` | 新規。本番のレベルから段階・色・王冠・演出の種類を決める |
| レベル状況・経験値バー・成長の画面 | `shell-view.js`、`edition3.js`、`components.css`、`shell.css`、`theme.css`、`edition3.css` | `shell/shell-view.js`、`shell/shell-hub.js`、`shell/student.css`、`growth/growth.css` | 見本の切り替えボタンと固定値を除き、本番の経験値・課題・解放条件につないだ |
| 学習カードの絵 | `art.js` | `shell/art.js` | 無変更。「学ぶ」を開いた時だけ読む |
| Math Detective | `renewal/src/student/MathDetectiveView.tsx` | `training/detective.js`、`training/training.css` | 配色・2列の構成・STEP 1／2 を移した。見本の問題は使わない |
| Math Lens | `renewal/src/student/MathLensView.tsx` | `training/lens.js`、`training/training.css` | 配色・カードを移した。章ごとの見出しと「図を大きく見る」は、原本にないため共通の配色で追加 |
| 表紙 | （原本なし。下の「未完了」） | `cover/` | 新しく描いた SVG。文字と操作は HTML |

## 変えていないこと
経験値の計算、レベル曲線、解放条件、教員が配信した教材の例外、判定と採点、問題の番号、学習記録、認証、権限、Rules、Firestore の読み書き、機能のスイッチ、GitHub Actions の構成。10分チャレンジは復活させていない。

## 動き方
- 演出は、ログインした後に自分の学習で本当にレベルが上がった時に1回だけ出る。演習中と、ほかの窓を開いている間は待つ。複数の条件が重なった時は、Lv100 → 王冠 → 進化 → レベルアップの順で1つだけ選ぶ。
- 「動きを減らす」の設定の端末では、止まった絵で知らせる。描画部品を読めない時は「Lv21」の文字に替わり、学習は続けられる。
- CSS の `animation`・`@keyframes` は使わない（Safari の安定のため。`tests/style-motion.test.cjs` の検査を `shell/`・`growth/`・`training/`・`cover/` へ広げた）。

## 確かめ方
```
node --test tests/orb.test.cjs tests/style-motion.test.cjs
node tests/student-ui-browser.cjs     # ホーム・学ぶ・課題・成長・記録・演出（幅 360・390・768・1280）
node tests/training-ui-browser.cjs    # Detective・Lens（同じ4つの幅）
```
どちらも合成データだけで動く。`E2E_OUT=<フォルダ>` で画像を保存する。CI の時間を増やさないため、画面の2本は CI に入れていない。

## 画面（合成データ。変更前は `e96d31c`）
画面の全体を1枚に写しているため、スマートフォンの下のボタンは途中に写る。実際は画面の下に止まる。

| | |
|---|---|
| 生徒・スマートフォン | ![生徒の画面 390px](student-390.jpg) |
| 生徒・PC | ![生徒の画面 1280px](student-1280.jpg) |
| Detective・Lens・スマートフォン | ![Detective と Lens 390px](training-390.jpg) |
| Detective・Lens・PC | ![Detective と Lens 1280px](training-1280.jpg) |
| レベルの境目と演出 | ![レベル](levels.jpg) |
| 表紙（変更前・変更後） | ![表紙](cover.jpg) |

## 公開後の調整（2027-01-02）
管理者が実機で確認し、「表紙は絵を大きく・華やかに」「図形は大きく見せる」を選んだ。
- 表紙：`cover/` の4つの SVG を描き直し、カードの端まで広げた。人物は引き続き汎用の絵。
- 進化図形の枠：ホーム PC 112→172px・スマホ 96→142px、成長 PC 176→220px・スマホ 148→190px、詳細 最大280px。形・色・解放条件は変えていない。

左から、表紙の前・後、生徒ホームの前・後：
![調整の前後](tuning.jpg)

## 未完了
- 表紙の承認済みモックは ChatGPT Library にあり、取り出せなかった。今の表紙は Issue #92 の条件（汎用的な人物、青・緑・紫）に合わせて描いたもので、モックとの見比べはしていない。
- Evolution Design Studio の中で選んだ設定は、そのブラウザの中だけに残る。取り出せないため、図形は公開版の既定の形、色は生徒が選べる4色に合わせた。
- 図形の21段階と、本番の6段階（SEED〜INFINITY）は区切りが違う。図形は「単結晶正八面体」のような形の名前で示し、段階の名前は本番のものを残した。
- PR #94 の版は管理者が実機で確認した。調整後の版の実機は未確認。
- PR #93（今日のおすすめ演習・つまずきの分析）は、この変更に統合した。スイッチは切のまま。入れた時は「学ぶ」の画面に出る。新しいホームの「次にやること」には、まだ並べていない。
- Math Lens のスイッチ（`lens`）は切のまま。

## 戻し方
取り込みのコミットを `git revert` する。保存したデータと Rules は変えていないため、ほかの作業はいらない。
