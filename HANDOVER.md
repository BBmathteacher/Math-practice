# HANDOVER — Math Practice

最終更新：2026-12-14　担当：Claude（Ver.2.0 専用Firebase独立運用）

## 現在地
- 公開中（GitHub Pages・main）は従来版で、共有Firebase（bb-education-cf310）に接続したまま。専用プロジェクト版は未デプロイ。
- 専用プロジェクト版はブランチの積み重ね：main → PR #13 → #14 → #15 → #16 → #17 → #18 → codex/math-practice-integration-ready（PRなし）→ claude/intelligent-hypatia-wgx47z（今回のPR）。上から順にマージが必要。
- 接続先 pc-challenge-7245a。apiKey・プロジェクト番号・承認済みドメインは公開APIの応答で一致を確認（2026-12-14）。
- 今回追加：氏名・クラス・出席番号での利用申請、出席番号の重複防止、担当クラス単位の承認・停止・再開・却下・クラス変更、管理者の卒業処理・クラス設定・緊急停止、教員のクラス学習状況、本人履歴の端末キャッシュ、学習記録の索引除外、管理者登録と旧アカウント整理のスクリプト。

## 検証（すべてエミュレータ。本番では未実施）
- Rules：final-access（役割×操作の行列）合格、account-access 81/81
- ブラウザ（Chromium、PC・タブレット・スマホ）：tests/e2e/accounts-browser.e2e.cjs 73/73（docs/e2e-2026-12-14/results.json）。フリー演習・苦手克服・間隔反復・今日の解き直し・5min Review（授業前5分チャレンジ）・単元確認テスト・学習カルテ・ウィークリー（生徒・教員の画面）・問題報告・教員画面・管理者画面
- 管理スクリプト：tests/admin-scripts.e2e.cjs 26/26
- 単体：node --test 31件（既存24＋履歴キャッシュ7）
- 負荷：生徒100人 9,000回答で欠損・重複0、緊急停止で100セッションすべて拒否（docs/load-test-2026-12-14.md）

## 未完了・既知の問題
- 本番Rules・索引の適用、管理者の権限付与、テスト生徒での確認（docs/dedicated-firebase-runbook.md の 2〜4、管理者承認待ち）
- Console での確認：匿名認証が無効か、全面遮断Rulesが公開中か
- 旧匿名アカウント・rankings の整理（audit → 承認 → 削除。未実行）
- 共有Firebaseからの学習履歴移行：方針のみ。移行スクリプト未作成
- 容量：索引除外ありでも30問/日・100人で約1年で1 GiB（推計）。アーカイブ設計かBlaze判断が必要
- 1回答あたり読み取り約5件のうち3件は保存確認の読み取り。削減は仕様変更になるため判断待ち
- 教員の「生徒別学習カルテ」（従来機能）は管理者の全体集計を使うため、教員は新しい「クラスの学習状況」を使う
- ウィークリーチャレンジの生徒側配信は従来どおり準備中。教員の設定保存先（mpTrialClasses）は終了済みのお試しクラス用
- codex/ver2-approved-unit-bank（品質証跡付き単元出力の監査、PRなし）は今回の積み重ねに未統合

## 次の作業
1. PR #13〜#18、integration-ready、今回のPRの順にレビュー・マージ（管理者）
2. runbook 2〜4：索引→Rules適用、管理者登録、テスト生徒で一連の確認
3. runbook 5：旧アカウントの audit 結果を管理者が確認
4. 承認済み単元JSONを question-bank/ に配置して少人数試験運用
5. 本番の使用量を Dev Core の Resource Monitor で確認し、100人規模への拡大を判断

## 注意（壊してはいけないもの・承認待ち）
- 共有Firebase（bb-education-cf310）・BB Education本体・他アプリのRulesとデータは変更しない
- 本番Rules・本番データ・デプロイ・削除・Blaze変更は管理者承認後
- 既存の問題IDを上書きしない（取込はスキップ方式）
- 生徒の氏名・メールアドレス・演習記録をログ・テストデータ・コミットに入れない（テストは example.invalid の合成アカウント）
- このリポジトリは公開。管理者のメールアドレスや audit の出力（legacy-audit/）をコミットしない

## 状態の根拠
`devcore.json` の各機能の `evidence` を参照。
