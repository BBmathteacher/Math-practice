# Firestore Rules を Firebase Console から更新する手順（PR #43：5min Review 既存教材の再利用）

対象：PR #43（`claude/5min-review-reuse`）の `firestore.math-practice.rules`。**管理者の本番確認の後に実施**します。手順の詳細（控え・貼り付け・戻し方）は [12月16日の手順](rules-console-update-2026-12-16.md) と同じです。

現在の本番は main 0b4e5f9（PR #31 統合版）の Rules です（その後の main の変更 #44・#45 は Rules を変えていません）。PR #43 との差分は **`mpClasses/{classId}/reviews` の作成条件だけ**です：

- 既存の手入力配信の条件を `common()`（題名・分数・問題数・作成者・期間）と `teacherItems()`（正答なしの問題・承認ハッシュの照合・答えの文書）に分けただけで、内容は同じ。
- 新しく `bankRefs()`（参照だけの配信：`source:"bank"`、`refs` は `{s, m, q}` の文字列3項目、件数＝問題数1〜10、本文・答えを持てない）を **OR** で追加。
- 他のコレクション・既存の規則・索引（`firestore.indexes.json`）は変更なし。緩めた規則はありません。

## 手順
1. Console → `pc-challenge-7245a` → Firestore Database → 「ルール」で現行の全文を控える。
2. GitHub の PR #43 → Files changed → `firestore.math-practice.rules` → Raw の全文をコピー。差分が上記の `reviews` の部分だけであることを確認（比較：`0b4e5f9...claude/5min-review-reuse`）。
3. エディタの内容を置き換えて「公開」。
4. 公開したことを開発担当に伝える → PR #43 をマージ（GitHub Pages に反映）。順序は Rules → アプリ。Rules だけ先に公開しても現行アプリはそのまま動きます。
5. テストクラスで確認：教員「教材から作成」→ 2問・5分で配信 → テスト生徒で解答・提出・結果 → 教員の結果画面。「写真から作成」で候補が出ること。

## 戻す方法
- 「ルール」タブの履歴から直前の版を復元。参照配信の作成だけが止まり、既存機能・データは影響を受けません。
- アプリは PR #43 の revert。
