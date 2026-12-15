# 専用Firebase運用手順（pc-challenge-7245a）

最終更新：2026-12-14。この文書の手順は**未実施**です。本番Rulesの適用、管理者権限の付与、旧アカウントの削除は、管理者が内容を確認・承認してから行います。

## 1. 接続先

| 項目 | 値 | 確認 |
|---|---|---|
| プロジェクトID | pc-challenge-7245a（表示名 math-practice） | 指示書・`firebase-target.js` |
| プロジェクト番号 | 934399403639 | 公開API `getProjectConfig` の応答で一致（2026-12-14） |
| Webアプリ | appId 1:934399403639:web:244676621ff6c0da72c872 | `firebase-config.js`・`firebase-target.js` で固定 |
| apiKey | `firebase-config.js` の値 | 同上のAPIで同プロジェクトの鍵と確認。Console画面との目視照合は未実施 |
| 承認済みドメイン | localhost / pc-challenge-7245a.firebaseapp.com / pc-challenge-7245a.web.app / bbmathteacher.github.io | 同上のAPI応答で一致 |
| Analytics | 使わない（measurementId を設定しない） | `firebase-config.js` |
| Hosting | GitHub Pages を継続 | — |

- アプリは `firebase-target.js` が projectId・appId・authDomain を照合し、一致しない設定では接続しません。共有プロジェクト（bb-education-cf310）へ戻る経路はありません。
- エミュレータ接続は `localhost` かつ `?emulator=1` かつ `demo-*` プロジェクトの場合に限ります。
- `firebase.json` と `.firebaserc` はこの専用プロジェクトだけを指します。共有プロジェクト用の `firestore.rules` は変更していません（参照用に残置）。

### 管理者に確認していただくこと（Consoleでのみ確認できます）

1. Authentication → ログイン方法：**匿名が無効**、Google が有効。メール/パスワードは本番では使いません（無効のままで可）。
2. Firestore → ルール：全面遮断（`firestore.lockdown.rules` と同じ内容）が公開されていること。
   - 2026-12-14 時点、未認証のREST読み取りは拒否されました。ただし旧Rulesでも未認証は拒否されるため、全面遮断かどうかはこの方法では判別できません。
3. Firestore → データ：rankings 以外のコレクションの有無（下記 4. の `audit` でも数えます）。
4. 料金プラン：Spark のままであること。

## 2. Rules・索引の適用（管理者承認後）

Firebase Console 右上の Cloud Shell（ブラウザー上の管理環境）で実行します。秘密鍵ファイルは使いません。

```bash
git clone https://github.com/BBmathteacher/Math-practice.git && cd Math-practice
git checkout <承認されたコミット>
npx -y firebase-tools@15 deploy --only firestore:indexes --project pc-challenge-7245a
# 索引の作成完了を Console → Firestore → インデックス で確認してから
npx -y firebase-tools@15 deploy --only firestore:rules --project pc-challenge-7245a
```

- 適用されるRules：`firestore.math-practice.rules`（全文はこのファイル）。索引と除外設定：`firestore.indexes.json`。
- 2026-12-14 版で追加：索引 `mathPracticeAttempts (classId ↑, createdAt ↑)`（教員画面の差分取得）と、まとめ記録の `v`・`n`・`ids`・`answers` を索引から外す設定。**必ず 索引 → Rules → アプリ の順に適用します。** 新しいアプリは5問まとめの記録（v:2）を書くため、先に Rules が必要です。旧アプリの1問1文書の記録も、新しい Rules で引き続き保存できます。
- 2026-12-15 版で追加：クラスコード（`mpClassCodes`）。生徒の申請には、同じクラスの有効なコードが必要です（コードだけでは利用できず、教員の承認が必要なことは変わりません）。生徒はクラス一覧を読めなくなりました。索引の追加はありません。**この版も Rules → アプリ の順に適用します。**
- 同じ版から、問題の目次（`mpCatalog`・`mpCatalogPages`）を読めるのは、承認済みの生徒と教職員だけです（停止中・緊急停止中は読めません。緊急停止中も管理者は読めます）。
- 戻す場合（全面遮断へ）：`npx -y firebase-tools@15 deploy --only firestore:rules --config firebase.lockdown.json --project pc-challenge-7245a`
- Console の「ルール」画面の履歴からも直前の版に戻せます。

## 3. 管理者の初期設定

管理者権限はアプリ画面からは付与できません（自己昇格・公開された管理者登録・メールアドレスの自己申告では管理者になれません）。Rulesは `mpAccess/{uid}` の role・status を本人や教員が変更することを拒否します。

1. 2. のRules適用後、管理者本人が Math Practice を開き「管理者」を選んで **Googleでログイン** します。
   「教員・管理者の権限は管理者が登録します」と表示されれば、Authentication にアカウントが作られた状態です（この時点では何も使えません）。
2. Cloud Shell で（2. と同じフォルダー）：
   ```bash
   npm install --no-save firebase-admin@13
   gcloud config set project pc-challenge-7245a
   node scripts/provision-staff.cjs --project pc-challenge-7245a --email <管理者のGoogleアカウント> --role admin
   # 表示内容（uid・変更前後）を確認してから
   node scripts/provision-staff.cjs --project pc-challenge-7245a --email <管理者のGoogleアカウント> --role admin --apply
   ```
   - 「quota project」を求めるエラーが出た場合は `gcloud auth application-default set-quota-project pc-challenge-7245a` を実行してから再実行します（本番環境では未検証）。
   - スクリプトは pc-challenge-7245a 以外（特に bb-education-cf310）と、秘密鍵ファイル（GOOGLE_APPLICATION_CREDENTIALS）での実行を拒否します。
   - 対象は有効・確認済みの Google アカウントに限ります。生徒として申請済みのアカウントは職員にできません。
3. アプリを再読み込みし「管理者」→ 管理ダッシュボード →「学習状況」タブ →「生徒アカウント管理」で
   - クラス設定（管理者）：年度・ID・表示名でクラスを追加（例：2026 / 2-3 / 2年3組）。追加と同時にクラスコードが発行され、画面上部に表示されます
   - 緊急停止（管理者）：通常運用中と表示されること
4. 教員を追加する場合（クラス作成後）：`--role teacher --classes 2026-2-3,2026-2-4`。外す場合：`--role none --apply`（利用停止）。

## 4. テスト生徒による確認（実在の生徒情報は使わない）

1. 生徒用ではない検証用 Google アカウントで「生徒」→ ログイン → 申請画面にクラスコード・氏名（仮名）・出席番号を入力。
2. 「申請を受け付けました…先生が承認すると自動で始まります」と表示され、演習画面に入れないこと。
3. 管理者画面の「生徒アカウント管理」で該当クラスを表示 → 承認（「承認待ちをすべて選択」→「選択した N人を承認」でも可）。
4. 生徒側の画面が自動で演習画面に切り替わること → 演習 → 回答保存。
5. 管理者画面「クラスの学習状況」で記録が見えること。利用停止 → 生徒画面が閉じること → 利用再開。
6. 終わったら、検証用アカウントを「卒業・年度終了」にするか、管理者に削除を依頼。

## 5. 旧PC-challengeアカウント・データの整理（削除は承認後）

Authentication のユーザー削除と Firestore のデータ削除は別の工程です。Google 連携アカウントは対象外です。出力は `legacy-audit/`（Git管理外、UIDのみ）に保存されます。

```bash
node scripts/legacy-audit.cjs audit --project pc-challenge-7245a
```
- 種類別アカウント数（anonymous / google / other:*）、作成日・最終ログイン日の範囲、rankings ほか旧コレクションと Math Practice 用コレクションの件数、トップレベルのコレクション一覧、rankings が匿名アカウントに紐付く件数（フィールド名のみ表示、値は表示しない）を出力し、削除対象一覧（plan）を作成します。
- 他アプリからの依存：このプロジェクトを使う他アプリは確認されていません（Dev Core の台帳・各リポジトリの設定を確認。旧PC-challengeのWebアプリが残っていれば Console → プロジェクトの設定 → マイアプリで確認）。

管理者が plan の件数を確認・承認したら：
```bash
node scripts/legacy-audit.cjs delete-anonymous --project pc-challenge-7245a --plan legacy-audit/plan-*.json --confirm <planのsha256>
# 予定件数・現在も匿名の件数・除外件数を確認（dry-run）後
node scripts/legacy-audit.cjs delete-anonymous --project pc-challenge-7245a --plan legacy-audit/plan-*.json --confirm <planのsha256> --apply
node scripts/legacy-audit.cjs verify --project pc-challenge-7245a --plan legacy-audit/plan-*.json
```
- plan 作成後に Google 連携された・メールが付いたアカウントは自動的に除外されます。
- rankings は別工程：`backup-rankings`（ローカルにJSON保存）→ `delete-rankings --backup <file> --confirm <件数>`（dry-run）→ `--apply`。バックアップ後に増えた文書があれば中止します。
- いずれもエミュレータの合成データで検証済み（tests/admin-scripts.e2e.cjs、26件）。本番では未実行。

## 6. 共有Firebaseからのデータ移行（準備段階・未実施）

共有プロジェクト（bb-education-cf310）の既存データは削除しません。移行は管理者承認後、読み取り専用で行います。

| データ | 方針 | 理由 |
|---|---|---|
| アカウント（mpAccess・users） | 移行しない | プロジェクトが違うとUIDが変わる。生徒は専用プロジェクトで再申請し、教員が本人確認して承認する |
| クラス | 移行しない（新規作成） | 新しいクラスID形式（年度-クラス）で作り直す |
| 学習履歴（mathPracticeAttempts） | 必要なら移行 | 新UIDとの対応が確定した生徒だけ。`classId` を付与し、元の文書IDを保持して重複を防ぐ |
| 苦手克服・間隔反復 | 学習履歴から再計算 | アプリは履歴から算出しており、専用の保存データはない |
| 週次チャレンジ成績 | 該当データなし（生徒側の受信は準備中） | mpTrialClasses（お試しクラス）は終了済み |
| 教材（mathPracticeMaterials・Questions） | 承認済み問題は 8 節の公開手順で mpUnits に配信 | 公開設定の教材文書を再作成。非公開の問題は教材管理用として登録 |
| 教員設定（5min Review・単元確認テスト設定） | 教材文書の設定として再設定 | 件数が少ない |

UIDの対応付け：生徒が専用プロジェクトで申請・承認された後、①Googleアカウントのメールアドレス（認証済み）が共有側の記録と一致し、②担当教員が氏名・クラス・出席番号を確認した組だけを対応表に載せます。対応表と移行ログは非公開領域に置き、リポジトリには入れません。

手順案：対応表作成 → dry-run（移行件数・重複・欠損の照合）→ 管理者承認 → 移行（元IDで作成、既存IDはスキップ）→ 件数照合 → 問題があれば移行した文書IDの一覧で削除（ロールバック）。移行スクリプトは未作成です（残タスク）。

## 7. 監視（Dev Core）

- Dev Core の Resource Monitor は、このプロジェクトの読み取り・書き込み・容量を Cloud Monitoring から読む想定です（Firestoreの文書を読まないため、監視自体はFirestore読み取りを発生させません）。設定値は Dev Core 側の台帳に記録します。
- 無料枠の目安と推計は `docs/load-test-2026-12-14.md`。

## 8. 問題の公開（承認済み問題だけ。管理者が実施）

仕組みと要件は `docs/question-delivery-2026-12-14.md` にあります。作業は Cloud Shell などの管理環境で行います。出力フォルダには問題本文が入るため、リポジトリの外（例：`~/mp-release/`）に作り、コミットしないでください。

1. 非公開の問題一覧（`mathPracticeQuestions` の書き出し）と、検証・承認台帳（BB QUANTUM の検証結果と教員承認。各問題の snapshotHash と品質7項目）を用意する。
2. 公開する単元を `[科目, 教材ID, 章, 節, 単元]` の一覧として JSON に書く。
3. 版を作る：`node question-bank-build.cjs --release 問題一覧.json 台帳.json 単元一覧.json 2026.12.20-1 ~/mp-release/2026.12.20-1`
4. `~/mp-release/2026.12.20-1.report.json` で単元ごとの件数を確認する（合格・不合格・未検証・内容不一致・承認済み・公開数・重複保留数）。台帳の件数と一致しない場合は公開しない。
5. dry-run：`node scripts/publish-bank.cjs --project pc-challenge-7245a --dir ~/mp-release/2026.12.20-1 --report ~/mp-release/2026.12.20-1.report.json`
6. 公開：同じコマンドに `--apply`。書き込み後に全件を読み戻して照合し、最後に公開中の版を切り替える。
7. 確認：`node scripts/publish-bank.cjs --project pc-challenge-7245a --status`（公開中の版と件数）
8. 戻す：`--rollback 2026.12.20-1`（dry-run）→ `--rollback 2026.12.20-1 --apply`。公開済みのファイルは削除されない。

9. 公開した教材を生徒に見せるには、`mathPracticeMaterials/{教材ID}` の文書（`published: true`）が必要です。dry-run の `materialsNotRegistered` に出た教材は、公開時に `--create-materials` を付けると**非公開で**作成されます（既存の教材文書は変更しません）。その後、教員画面の教材一覧で「公開」にチェックします。

授業での使い方（クラスコード・5min Review・数学Ⅱフリー演習）は `docs/first-lesson-2026-12-15.md` にあります。

1単元だけで試験運用する手順は `docs/unit-trial-release-2026-12-14.md` にあります（BB QUANTUM の単元別エクスポートを `--from-unit-bank` で取り込みます）。

**正式運用開始時の順序**

1. 索引を適用する。
2. Rules を適用する。
3. 管理者を登録する（3節）。
4. 問題を公開し、`--status` で件数が0でないことを確認する。
5. テスト生徒で確認する（4節）。
6. main にマージする。

公開前に main をマージすると、生徒の画面には「公開中の問題がまだありません」と表示されます。
