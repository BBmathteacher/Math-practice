# Math Practice

BB Education の数学演習プラットフォーム。

## Prototype 0.2

- 生徒・教員の入口を分離
- Firebase Authentication（メールアドレス・パスワード）
- 生徒アカウントの新規登録
- 教員アカウントは管理者が事前に権限付与
- Firestoreで教材・問題・演習履歴を同期
- 生徒は公開教材・公開問題のみを取得
- 教員は教材・問題の登録と公開設定を管理
- ローカル保存はオフライン・試作時の補助として維持

## Firebase

Math Practice は専用Firebaseプロジェクト（pc-challenge-7245a）を使用します。`firebase-target.js` が接続先を照合し、他のプロジェクトには接続しません。

- [専用Firestore Rules](firestore.math-practice.rules)・[索引](firestore.indexes.json)・[全面遮断（戻し用）](firestore.lockdown.rules)
- [アクセス判定とデータ構造](docs/math-practice-access.md)
- [運用手順（Rules適用・管理者初期設定・旧アカウント整理・移行）](docs/dedicated-firebase-runbook.md)
- [負荷試験と容量推計](docs/load-test-2026-12-14.md)

## Files

- `index.html` — screen structure
- `styles.css` — UI design
- `app.js` — practice flow and Firestore data sync
- `firebase-config.js` — Math Practice Firebase web configuration
- `firebase-auth.js` — authentication and role checks
- `firestore.math-practice.rules` — 専用Firestore用Rules
- `account-admin.js` — 生徒の利用申請、名簿・承認・クラス変更、クラス学習状況、クラス設定、緊急停止
- `history-cache.js` — 本人の学習記録の端末キャッシュ（差分取得）
- `scripts/` — 管理環境用（管理者・教員の登録、旧アカウント整理）

## Current limitations

PDF import and the question-generation/verification engine are not yet connected. The demo question remains only for interface testing. Teacher profiles must be provisioned by an administrator; there is no self-service teacher registration.

## Next milestones

1. Deploy Firestore rules and verify student/teacher access.
2. Import the verified Math A "場合の数と確率" question data from the question-generation engine.
3. Add original-question / generated-variant modes.
4. Add weak-area review and spaced repetition.
5. Add class-level learning analytics after access boundaries are approved.

## 複数教材・数学Ⅱ（開発版 1.0.0）

- 一括登録は schemaVersion 1（数学A、従来どおり）と 2（複数教材・科目、種別 原題／類題／演習、数式形式 texlite1）を受け付ける（`import-check.js`）。
- 数式は `math-render.js` で HTML に変換して表示（文字はすべてエスケープ）。
- テスト：`node --test tests/unit.test.js`、エミュレータ E2E は `docs/math2-test-environment-2026-12-07.md`。
