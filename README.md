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

Uses the BB Education Firebase project `bb-education-cf310` and the Math Practice web app configuration.

### Firestore collections

- `users/{uid}` — account profile; role is `student` or `teacher`
- `mathPracticeMaterials/{materialId}` — learning materials
- `mathPracticeQuestions/{questionId}` — question bank
- `mathPracticeAttempts/{attemptId}` — student attempts

### Required console setup

1. Confirm Email/Password is enabled in Firebase Authentication.
2. Publish the repository's `firestore.rules` to the project's default Firestore database.
3. Create teacher accounts in Authentication.
4. For each teacher account, create `users/{uid}` with `role: "teacher"` in Firestore. Students self-register and receive `role: "student"`.

The app cannot publish Firestore rules to the Firebase project automatically. Until the rules are published, cloud reads/writes may be denied.

## Files

- `index.html` — screen structure
- `styles.css` — UI design
- `app.js` — practice flow and Firestore data sync
- `firebase-config.js` — Math Practice Firebase web configuration
- `firebase-auth.js` — authentication and role checks
- `firestore.rules` — initial Firestore security rules

## Current limitations

PDF import and the question-generation/verification engine are not yet connected. The demo question remains only for interface testing. Teacher profiles must be provisioned by an administrator; there is no self-service teacher registration.

## Next milestones

1. Deploy Firestore rules and verify student/teacher access.
2. Import the verified Math A "場合の数と確率" question data from the question-generation engine.
3. Add original-question / generated-variant modes.
4. Add weak-area review and spaced repetition.
5. Add class-level learning analytics and BB Education roster integration.

## 複数教材・数学Ⅱ（開発版 1.0.0）

- 一括登録は schemaVersion 1（数学A、従来どおり）と 2（複数教材・科目、種別 原題／類題／演習、数式形式 texlite1）を受け付ける（`import-check.js`）。
- 数式は `math-render.js` で HTML に変換して表示（文字はすべてエスケープ）。
- テスト：`node --test tests/unit.test.js`、エミュレータ E2E は `docs/math2-test-environment-2026-12-07.md`。
