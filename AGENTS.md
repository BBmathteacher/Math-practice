# AGENTS.md — Math Practice 開発ルール（Claude / Codex 共通）

このファイルが共通仕様です。`CLAUDE.md` などの AI 固有ファイルはこのファイルを参照するだけにします。
AI 間で会話は共有されません。引き継ぎは `HANDOVER.md`、進捗は `devcore.json` に書きます。

## 必須
1. 生徒の個人情報（氏名・答案画像・成績・メールアドレス）をコード、ログ、テストデータ、コミットに含めない。
2. 秘密鍵・トークンをリポジトリに置かない（GitHub Actions Secrets や Functions のシークレットを使う）。
3. 不明な数値を作らない。未取得は null とし、0 と区別する。
4. 実装済み・検証済み・公開済みを区別する（`devcore.json` の features）。検証はテストまたは受け入れ基準の確認、公開は本番デプロイの確認を根拠にする。検証記録がないまま公開されている機能は `verified: false, released: true` と正直に書く。
5. 課金が発生する変更、破壊的変更、本番データの削除、権限拡大は管理者の事前承認。
6. 既存の正常な機能を壊さない。変更前に復旧手段（git revert など）を確認する。
7. BB Education 以外の個人プロジェクトと連携・混在させない。

## このアプリ固有
- Firebase プロジェクト：`bb-education-cf310`。ルールや本番データの変更は管理者の確認後
- このリポジトリは公開されています。管理者専用の情報・未公開の計画を書かない
- テスト：node --test tests/unit.test.js（Dev Core 側で実行）。エミュレータ E2E は docs/e2e-2026-12-07（58/58）

## 作業終了時
- `devcore.json`（version・stage・features・tasks・tests・deploy・updatedAt）を更新する
- `HANDOVER.md`（現在地・未完了・次の作業・注意）を更新する
- `CHANGELOG.md` に変更を追記する
- 利用制限で中断する場合も、中断前に `HANDOVER.md` を更新する

Dev Core が毎時 `devcore.json` と各ファイルの更新日時を読み取ります。形式は Dev Core リポジトリの `scripts/devcore_schema.py` で確認できます（30KB 以下）。
