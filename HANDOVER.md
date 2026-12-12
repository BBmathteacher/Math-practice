# HANDOVER — Math Practice

最終更新：2026-12-09　担当：Claude（Dev Core からの共通ファイル整備）

## 現在地
- 開発版 1.0.0。GitHub Pages で公開中
- Firebase プロジェクト bb-education-cf310（BB Education と共用）
- 単体テスト 7件、エミュレータ E2E 58件（2026-12-07）

## 未完了・既知の問題
- firestore.rules の本番反映状況が未確認（README に手順あり）
- E2E 記録は 2026-12-07 時点の版。それ以降の画面変更は未検証

## 次の作業
1. 本番ルールの反映確認
2. E2E を現行版で再実行
3. 苦手分野の復習機能

## 注意（壊してはいけないもの・承認待ち）
- 既存の問題 ID を上書きしない（取込はスキップ方式）
- 生徒の演習記録・メールアドレスをログやテストデータに出さない

## 状態の根拠
`devcore.json` の各機能の `evidence` を参照。確認できなかったことは「未確認」と書いています。

- 取込試験は `node --test tests/unit.test.js learning-migration.test.cjs tests/import-transaction.test.cjs` で実行。既存IDの保持と部分失敗後の再試行を確認できます。
