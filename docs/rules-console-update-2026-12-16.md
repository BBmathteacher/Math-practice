# Firestore Rules を Firebase Console から更新する手順（Cloud Shell 不要）

対象：PR #31（PR #36 の 5min Review を統合済み）の `firestore.math-practice.rules`。**管理者の確認後に実施**します。

現在の本番は PR #31（25e8f93）版です。統合版との差分は **5min Review 用の追加のみ**（`mpClasses/{classId}/reviews`・`reviewKeys`、`mpReviewItems`、`mpReviewSubmissions`）。Weekly 用（`weeklyEvents`・`boards/{period}/scores`・`mpWeeklyClaims`）と既存の規則は 25e8f93 版と同じで、緩めた規則はありません。索引（`firestore.indexes.json`）の変更はありません。**Rules の公開はこの統合版で1回だけ**行えば、Weekly と 5min Review の両方が動きます。

## 手順
1. **現行 Rules を控える**：Firebase Console → プロジェクト `pc-challenge-7245a` → Firestore Database → 「ルール」タブで、表示中の全文をコピーし、手元に保存します（戻すときに使います）。
   「ルール」タブの履歴からも過去版を確認・復元できます。
2. **新しい Rules を用意**：GitHub の PR 画面 → Files changed → `firestore.math-practice.rules` → 「View file」→ Raw を開き、全文をコピーします（マージ後は main の同じファイル）。
3. **差分を確認**：エディタに貼る前に、手順1の控えと比べ、追加部分が 5min Review 用（`reviews` / `reviewKeys` / `mpReviewItems` / `mpReviewSubmissions`）だけであることを確かめます（GitHub の比較画面 `25e8f93...` で `firestore.math-practice.rules` の差分を見ても同じです）。
4. **貼り付けて公開**：「ルール」タブのエディタの内容を全選択して置き換え → 「公開」。構文エラーがあると公開できず、そのまま元の Rules が有効です。
5. **（任意）Rules Playground で確認**：「ルール」タブ → Rules Playground で、未ログインの `get /mpClasses/x/weeklyEvents/y` が拒否されることを確認します。
6. **アプリ側の反映**：PR #31 をマージ（GitHub Pages のデプロイ）します。PR #36 は PR #31 に含まれるので、マージせずに閉じます。順序は Rules → アプリ。Rules を先に公開しても現行アプリはそのまま動きます。

## 戻す方法
- 「ルール」タブの履歴から直前の版を選んで復元、または手順1の控えを貼り付けて公開します。
- 新しいアプリで Weekly を配信した後に Rules を戻すと、新形式の課題は読めなくなります（データは消えません）。

## 注意
- 数学A・Ⅱの公開済み問題、数学C の非公開登録、学習履歴・クラス・課題のデータは Rules の更新では変更されません。
- 課金設定・データ削除の操作は不要です。
