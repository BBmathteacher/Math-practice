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
