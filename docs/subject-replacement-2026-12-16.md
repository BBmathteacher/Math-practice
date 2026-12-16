# 1科目の教材を差し替える公開手順（2026-12-16）

この文書には問題本文・個人情報を載せません。

数学Aの教材を新しい版に差し替え、数学Ⅱなど他科目は公開中のまま引き継ぐための手順です。
リリースは「公開する問題の全体」なので、差し替えでも他科目を含めた版を作ります。

## 仕組み（`scripts/replace-subject-release.cjs`）
1. 公開中の版（`mpCatalog/current`）を読み、検証する（Firestore は読み取りのみ）。
2. 指定科目以外の単元ファイルを**そのまま**（同じバイト列）引き継ぐ。content-addressed なので、公開時に書き込みは発生しない。
3. 指定科目の単元は、単元別エクスポート（`--from-unit-bank` と同じ形式・同じ検証）で置き換える。他科目との問題IDの重複は拒否。
4. 新しい版と報告（`*.report.json`）を出力し、`publish-bank.cjs` で公開する（予行 → `--apply --create-materials`）。
5. `--switch-materials --apply`：新しい版の教材を公開、同じ科目の他の教材を非公開にする。変更前の値を `*.materials-before.json` に保存。

旧教材の単元ファイルは削除しません（`mpUnits` に残る）。学習記録は問題IDのまま残ります。

## 戻し方
```bash
node scripts/publish-bank.cjs --project pc-challenge-7245a --rollback 以前の版 --apply
node scripts/replace-subject-release.cjs --project pc-challenge-7245a --restore-materials 版.materials-before.json --apply
```

## アプリの変更
数学Aの章を「場合の数」「確率」に分けた（`app.js` の curriculum）。旧章「場合の数と確率」は、その章の教材が公開されている場合だけ表示される。

## 確認（エミュレータ・2026-12-15）
- 合成の数学Ⅱ 401問＋旧数学A の公開中の版から差し替え → 公開 → 教材切替 → ロールバック → 再公開：合格。数学Ⅱの単元ファイルは同一、旧数学Aの単元ファイルと学習記録は残存。
- ブラウザー（PC・スマートフォン、生徒・教員）15/15：数学Aの章が「場合の数」「確率」に分かれて表示、問題数の表示、数学Ⅱの問題数が不変、旧章の非表示、解答・採点・記録の保存、数式の表示、ページエラーなし。
- 単体：`tests/question-release.test.cjs` に差し替えの試験を1件追加（他科目の単元ファイルが同一、旧科目の除外、ID重複・別科目の拒否）。
- 本番では未確認。

## 科目への追加（数学Ⅱ、配信中の問題は残す）
```bash
node scripts/replace-subject-release.cjs --project pc-challenge-7245a --dump-subject 数学Ⅱ --out ~/mp-release/math2-live.json
# 生成側（BB QUANTUM）がこのファイルで既存と同値の問題を除き、1原題小問あたり既存と合わせて最大10問まで作る
node scripts/replace-subject-release.cjs --project pc-challenge-7245a --subject 数学Ⅱ --append \
  --unit-bank UNIT_BANK --expect N --release 版 --out 版のフォルダ
node scripts/publish-bank.cjs --project pc-challenge-7245a --dir 版のフォルダ --report 版のフォルダ.report.json [--apply]
```
- 配信中の数学Ⅱの問題はすべて残り、同じ単元キーの単元に合流する（新しい単元ファイルになる）。他科目の単元ファイルは同一。
- 教材は公開済みのままなので `--switch-materials` は不要（追加の報告書では実行を拒否する）。
- `--dump-subject` の出力は問題本文を含む。Cloud Shell 内に置き、コミットしない。

## 旧教材の削除（切替後、出題・採点・解説表示を確認してから）
```bash
node scripts/prune-old-materials.cjs --project pc-challenge-7245a --subject 数学A --backup ~/mp-release/prune-数学A.json
node scripts/prune-old-materials.cjs --project pc-challenge-7245a --subject 数学A --backup ~/mp-release/prune-数学A.json --apply --confirm 件数
```
- 対象：公開中の版が使わない `mpUnits`・`mpCatalogPages`、公開中以外の `mpReleases`（これより前の版へのロールバックはできなくなる）、
  以前の版で配信され今は非公開の教材（`mathPracticeMaterials`）とその旧問題（`mathPracticeQuestions`）。
  以前の版で配信していない非公開教材（教員の下書きなど）は消さずに一覧表示する。消す場合は `--materials id,id` で明示する。
- 対象外：利用者・クラス（`users` など）、学習記録（`mathPracticeAttempts`）。学習記録は件数だけ表示する。
  アプリは配信されていない問題を参照する記録を飛ばすので、苦手克服・復習・集計は動き続ける。
- 予行（dry-run）で件数・依存（その問題を参照する学習記録の件数）を表示し、`--confirm` に同じ件数を入れたときだけ削除する。
  削除前に対象の文書をすべて `--backup` に保存し、削除後に公開中の版を再検証する。
- 戻し方：`node scripts/prune-old-materials.cjs --project pc-challenge-7245a --restore バックアップ --apply`
- 数学Ⅱも同じ手順で、追加前の単元ファイル・古い版を削除できる（`--subject 数学Ⅱ`。公開中の教材は消えない）。

## 確認（エミュレータ・2026-12-15、追加と削除）
- 公開中（数学Ⅱ 169＋232、生成器と同じ形式・旧数学A 60）→ 数学A差し替え → 数学Ⅱ追加（予行・公開）→ 旧教材削除（件数不一致の拒否、削除、再検証）→ 復元：合格。
  数学Ⅱ 401 → 1,720（1原題あたり最大10、既存問題はID・本文とも同一で残存、本文の重複なし）。削除 39 文書、学習記録 5件・利用者・教員の下書き教材は残存。
- ブラウザー（PC・スマートフォン、生徒・教員）15/15：場合の数 615・確率 513・式と証明 670・複素数と方程式 1,050、新しい数学Ⅱの解答・採点・保存・数式表示、ページエラーなし。
- 単体：追加（既存の保持・単元の合流・ID重複と別科目の拒否）と削除計画（公開中の版が使う文書と下書き教材は残す）の試験を追加。
