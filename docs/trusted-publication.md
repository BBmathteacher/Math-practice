# 署名済み教材の公開経路

公開は同一オリジンの `POST /api/publication` で行います。Firebase IDトークンをサーバーで検証し、現在の教員ロール、サーバー専用の信頼鍵、承認台帳、保存版の一致を公開時に確認します。Firestore Rulesの役割はブラウザーの直接公開・信頼情報への書き込みを拒否することです。既存の公開教材は閲覧でき、教員は非公開化できます。既存IDの内容は公開処理で上書きしません。通常のJSON取込は引き続き非公開です。

## 鍵と承認

- 秘密鍵は教員端末やGitHubに置かず、QUANTUMの署名ホストへ秘密管理から供給します。初期フォーマットはQUANTUM #14と同じRS256で、2048ビット以上のRSA公開鍵を使用します。
- 別の運用者が公開鍵のSPKI SHA-256を署名担当と照合し、管理者専用の `publicationTrust/{keyId}` に `publicKey`（PEM）・`status: "active"` を登録します。鍵IDは運用上の固定識別子で、ファイル内の鍵や検証フラグは使用しません。同じ鍵の重複登録は拒否されます。
- 更新では新旧それぞれに異なる鍵IDを割り当てます。新鍵で試験を通してから署名先を切り替え、旧鍵の状態を `revoked` にします。漏えい時は旧鍵を直ちに失効させ、関連公開物を監査・必要に応じて非公開化します。失効で既刊教材が自動非公開になる運用は、この版に含めていません。
- QUANTUM側の署名手順は、既存エクスポートIDに紐付く最新の承認・独立検証を検査し、署名ファイルと別の運用者向け承認マニフェストを生成します。マニフェストは利用者のアップロードに含めず、信頼済みの経路で発行15分以内に取り込みます。サーバー専用台帳は署名対象の正確なバイト列のSHA-256、問題ID、承認ID、内容ハッシュと有効期限を保持します。
- 承認を撤回する場合は公開サービスの管理者が `publicationCurrent/{questionId}` を、撤回時点のサーバー時刻を `issuedAt` として `revoked: true` に更新します。新しい承認版を登録すると旧版での公開は拒否されます。QUANTUMとFirestoreの承認撤回の自動同期は未導入です。同期間の上限は15分で、正式運用では短期承認と撤回手順を組み合わせます。

## ローカル再現と切替条件

Node 22、Java 21、Firebase CLI 14.27.0、Admin SDK 13.6.0。ローカルテストの秘密鍵は毎回メモリ上で生成します。

```sh
npm install --prefix /tmp/mp-publication firebase-tools@14.27.0 firebase-admin@13.6.0
export NODE_PATH=/tmp/mp-publication/node_modules
"$NODE_PATH/.bin/firebase" emulators:exec --config firebase.publication-emulator.json \
  --project demo-bb-publication --only auth,firestore 'node --test tests/publication-emulator.test.cjs'
```

サーバーモジュール `server/http.cjs` を信頼済みホストのルートに割り当てます。直接起動用ランチャーと承認取込CLIはループバックEmulator専用です。正式運用では、別IAMの鍵・承認登録担当と公開サービスの資格情報、ルーティング、監査ログ、撤回手順を用意し、Rulesと公開サーバーを同じ切替計画で承認します。GitHub Pagesなどの静的経路だけでは公開APIを提供できません。署名と公開入口を含めたステージング検証の後に切り替えてください。
