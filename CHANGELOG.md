# CHANGELOG — Math Practice

## Unreleased — 取扱説明書の制作中に見つかった不具合5件の修正（2027-01-02、未マージ）
- 共通テスト型：式の中の四角に、入れた数字が見えるようにした。
- 単元確認テスト：教員の設定画面に単元が出ず、配信できなかったのを直した。
- 計算ドリル：教材の問題を使った作品を、教員が確認・承認できるようにした。公開前・取り下げの問題は今までどおり止める。
- ログイン：使わないメールアドレス・パスワードの欄を出さない。
- 名簿：年度終了者が0人の時に出る「null」をなくした。
- Rules・保存するデータの変更なし。説明：`docs/manual-defects-2027.md`

## Unreleased — 画面の刷新（2027-01-02、Issue #92）
- レベルの表示、経験値バー、進化図形、王冠、レベルアップ演出を AI Studio のデザインに変更。経験値の計算と解放条件は変えていない。
- 生徒ホームに「次にやること」と各機能の入口をまとめた。スマートフォンでは画面の下のボタンで移る。
- Math Detective は、問題・誤りの選択・判定を分けて表示。Math Lens は、章ごとの一覧と「図を大きく見る」を追加。
- 表紙を、汎用的な学習者・教員・管理者と数学の絵に変更。
- 調整：表紙の絵を大きく、色を増やして描き直した。進化図形の枠をホーム・成長・詳細で広げた（図形の形と色は変えていない）。
- ボタンの下の端にマウスを置くと、ボタンが上下に震え続けて押しにくいことがある不具合を修正（乗せた時に1px浮かせる動きをやめた）。

## Unreleased — 今日のおすすめ演習・つまずきの分析（2027-01-02、スイッチは切）
- 生徒「今日のおすすめ演習」：本人の学習記録から、間隔反復と個別の問題を合わせて出す。その日の計画は、画面を読み込み直しても続く。Firestore の読み取りは増えない。
- 教員「出題範囲」：クラスごとに、出す・出さない、難しさ、単元を決める。保存するまで生徒には出ない。
- 教員「つまずきの分析」：ボタンを押した時だけ、30日分の記録から単元と生徒ごとの初回正答率を出す。回答欄の誤答も数える。
- Rules：担当の教員が、クラスの文書の `adaptive` 欄だけを書けるようにした。未反映。
- 教材（Builder）：Level 4 で、同じ意味のカードを使った答案を採点できるようにした。今の教材の採点は変わらない。画面からは出ない形の答案で、採点が終わらなくなる不具合を修正。

## Unreleased — 共通テスト型の回答欄と、出題の優先順（2026-12-26）
- 数を入力して答える「共通テスト型」を追加。4択と切り替えられる。採点は端末の中だけで行う。スイッチは切で、公開後も入れるまで画面は変わらない。
- フリー演習で、重要な問題（CORE）を先に出す・分類で絞る設定を追加。問題の削除・配信停止はない。
- 問題管理に「回答方式・重要度の確認」を追加（読むだけ）。
- Rules：`selected` の上限を 3 から 4 に変更（選択肢にない答え）。未反映。
- 初回正答率から、回答欄で答えた記録を除く。

## 保存先の一覧を試験に追加（2026-12-24）
- 学習記録の二重保存を防ぐため、Firestore の保存先をすべて一覧にし、登録のない保存先を試験で見つけるようにした。画面・Rules・データの変更なし。

## Unreleased — 一括登録で初級・標準・上級を保存（2026-12-24 公開）
- 問題データの一括登録で、教材の難易度を教材に保存するようにした。登録後に難易度を設定し直す必要がない。登録前の確認に、教材名と難易度を表示する。
- 難易度の値が不正、教材名や問題の難易度と食い違うパッケージは登録しない。登録済みの教材、学習記録、Rules は変更なし。

## 数学Cの出題形式を分類マスタに追加（2026-12-24 公開）
- `curriculum.js` の数学Cに出題形式を226行追加し、既存の69行に初級・上級の教材の印を足した。章・節・小単元は増やしていない。
- 既存の出題形式の名前・並び・割り当て、問題データ、学習記録、Rules、Firestore の読み取りは変更なし。

## Unreleased — 承認画面に「公開中の問題の誤記の訂正」を追加（2026-12-24）
- 教材の承認画面で、問題文だけの訂正（`bulk-correct`）を選べるようにした。アプリと Rules の変更はない。

## Unreleased — 「すべての章」と 5min Review の節での絞り込み（2026-12-24、未公開）
- フリー演習・10分チャレンジの「章」に「すべての章」を追加。科目 → 章 → 節 → 小単元 → 出題形式で、章をまたいで選べる。最初は何も選ばれていない。
- 5min Review「教材から作成」の節・小単元の絞り込みを共通カリキュラム分類（`curriculum.js`）にそろえた。単元名の検索と配信の記録は登録済みの単元名のまま。
- 一括公開の範囲、Rules、保存済みのデータ、Firestore の読み取りの仕組みは変更なし。

## 共通カリキュラム分類（2026-12-24 公開）
- 全6科目の章・節・小単元・出題形式を教科書順に持つ静的な分類マスタ `curriculum.js` を追加。文字列順・ID順・登録順に依存しない。
- フリー演習と一括公開の範囲選択を、節 → 小単元 → 出題形式の折りたたみに変更。章・節の一括選択、一部選択の表示、選択済み問題数。レベルを変えても選んだ小単元を保つ。
- 単元一覧・ウィークリー・5分復習・単元確認テスト・学習プラン・5min Review の教材選択も同じ順に統一。教材の一覧は科目・章・レベル順。科目の並びは Ⅰ・A・Ⅱ・B・Ⅲ・C。
- 数学A・数学Ⅱの旧教材を出題形式まで分類。問題ID・正答・解説・学習記録・保存済みの設定・Rules・Firestore の読み取りは変更なし。詳細は `docs/curriculum-2026-12-24.md`。

## Unreleased — 月次集約の通し稽古（2026-12-24）
- 先行運用の手順をエミュレータで通す試験 `tests/load/months-rehearsal.cjs` を追加。アプリと Rules の変更はない。

## Unreleased — 大規模総合負荷試験（2026-12-24）
- 最大10万問・300人同時の試験を追加（`tests/load/matrix.cjs`、`load-matrix.yml`）。教材が200件を超えると一覧から欠ける不具合を修正。
- 5min Review の自作教材（100件超）と生徒の記録（30件超）が一覧から欠ける不具合を修正。生徒の記録は新しい順に30件ずつ表示。

## Unreleased — 低コスト運用（2026-12-23、未公開）
- ログイン時の承認確認と緊急停止の確認を、取得と常時受信の2回から常時受信の1回に変更。教員ログイン時に、開いているクラスの名簿とコードを2回読んでいたのを1回に変更。
- 節約モード：使用量が無料枠に近づいた日だけ、ランキングの自動更新と裏の準備を控える。解答の保存・演習・受験・5min Review は止めない。
- 教職員の端末で機能別の読み書きを数える `?meter=1` を追加（送信しない）。
- Firestore を読む場所の一覧をCIで検査し、上限のない読み取りを拒否する。
- Rules・索引・学習記録は変更なし。詳細と費用の見通し、Blaze への移行手順は `docs/low-cost-operations.md`。

## Unreleased — 学習記録の月次集約（2026-12-23）
- ログイン時に全学習履歴を読まず、集約した状態と直近の記録だけを読む。過去の月はカルテや履歴で開いた時だけ読む。元の記録は変更・削除しない。詳細は `docs/learning-months.md`。
- 管理者画面でクラスごとに有効にするまでは従来の動き。
- 苦手克服の対象を直近30日の誤答に広げる。教員画面に、過去の月のクラス別の初回正答率（単元別・原題別・問題別、長期保存）と Test Craft 用のJSON保存を追加。元の記録から作り、正誤を判定し直す。
- ホーム表示を高速化（日付の計算をまとめた）。記録10,000件・スマホ相当で 14秒 → 6.5秒、同じ端末なら 7秒 → 1秒。

## Unreleased — Firestoreの読み取り削減（2026-12-23 本番反映）
- 生徒のログイン時、公開教材の一覧を教材の数だけ読む代わりに1文書（`mathPracticeMaterials/_index`）で読む。公開版が違う・1日半より古い・無い場合は従来どおり全件を読む。教職員のログイン時と教材設定の保存時に更新する。
- Weeklyのランキングは、定期的な読み直しをやめ、新しい結果だけを受け取る（生徒5分、教員15分、画面を表示している間のみ）。終えた受験の結果は端末に残し、読み直さない。
- ログアウト時に問題本文・解説は従来どおり消す。教材の目録（ID・単元名・件数だけ）は端末に残し、次のログインで読み直さない。権限を失ったときは目録も消す。
- ログアウト時に、担任用の級別集計・Weeklyの成績・5min Reviewの提出内容も端末から消す（以前は残っていた）。未送信の解答と受験途中のものだけは、失われないように残す。
- 学習プランの編集で、続けてDAYを追加すると先のDAYの出題範囲が先頭の単元に戻ることがある問題を修正。
- 実測（エミュレータ、Rulesが参照する文書を含む、教材66・目録72ページ・級40人）：同じ端末のログイン 100 → 35、ログアウト後の再ログイン 370 → 89、Weekly受験と結果2分 152 → 60、教員ランキング4分 196 → 56。費用の計算は `tests/load/day-cost.cjs`。
- Rules・採点・学習記録は変更なし。学習プランの一連の動作と読み取り数の実測をCIに追加。

## Unreleased — 端末内の教材保存の上限（2026-12-22、本番反映 2026-12-23）
- 上限を300件から1,500件へ。最終規模（目録と単元で約840件）では、単元を多く開いた端末から目録が先に消え、ログインごとに目録を読み直していた。Rules・通信・保存する内容は同じ。
- 保存のたびに全件の一覧を読んでいた整理を、まとめて1回に変更。Safari では約350件の読み込みに約30秒かかり、間隔反復がなかなか始まらなかった。
- 大量教材の画面試験をhttpsで実行し、Safariのエンジンでも2回目のログインが目録を読み直さないことを確認する（プライベートブラウズでは端末に残らず、毎回読み直す）。

## Unreleased — 大量教材での画面停止を解消（2026-12-22）
- フリー演習の範囲設定と苦手克服の計算を、問題数×教材数（×問題群数）から1回の走査に変更。表示・出題・記録・Rules・通信は同じ。
- 合成42,903問・スマホ相当（CPU 1/4、4G）で、ログイン後の画面停止が約22秒 → 約0.7秒。

## Unreleased — 数学Ⅲの章名・鍵なし連携（2026-12-20）
- 数学Ⅲのカリキュラムの章名を「関数と極限」に変更（教材の章と一致させ、空の章が並ばないようにする）。管理スクリプトは鍵ファイルを引き続き拒否し、鍵なし連携（external_account）の認証情報だけを受け付ける。単体5/5。本番変更なし。

## Unreleased — 教員画面の操作整理
- 授業操作を2区分のカードへ改修し、Math Detectiveの準備中入口を生徒メニューに追加。Firebaseの変更なし。

## Unreleased — 一括改修（2026-12-18）
- 5min Reviewの形式検索・候補5問・入替、写真/データの状態表示。氏名クリックの個人カルテ、SABC人間版の既存画像、Weekly最高/累積正答数（新規配信・管理者フラグ）、教員配信型の定期テスト対策を追加。対象単体34/34。外部連携・Rules/索引・本番反映は未実施。

## Unreleased — Rules 承認付き反映（2026-12-18）
- Rules の候補ハッシュ・現行版照合・固定対象・エミュレータ試験を追加。ライブ操作は無効。Firestore 文書にアクセスしない。

## Unreleased — 非公開登録窓口（2026-12-18）
- 専用HTTP登録窓口の候補・認証と教材許可リスト・新規作成専用処理を追加。合成13/13、既存パッケージ1,368問の事前検査合格。実クラウド配置・権限変更なし。

## Unreleased — 授業運用・画面刷新（2026-12-18）
- 生徒演習メニュー・学習履歴の再設計、配信課題の直接導線、名簿テーブル修復。フリー演習終了時の模範解答と誤答＋類題再挑戦（freeRetry）。集団別初回正答率の集計・JSON出力、差分作成CLI追加。ローカル単体6/6、ブラウザ・エミュレータCI待ち。本番変更なし。

## Unreleased — 非公開登録の事前検査（2026-12-18）
- 既存登録CLIに Firebase 非接続の形式／SHA-256／件数予算検査と集計出力を追加。ローカル合成12/12、エミュレータの追加試験はCI待ち。本番書き込み・公開・Rules変更なし。

## Unreleased — Firebase 鍵なし接続（2026-12-17）
- メタデータのみの OIDC 接続確認 Workflow とオフラインテストを追加。本番設定未変更。

## Unreleased
- 2026-12-17 教材管理の登録数と配信数を分離。章ごとに必要時のみ登録数を取得し、未取得・通信失敗・上限を0問と誤表示しない。最大3,000文書／章、既存データ・公開処理・Rulesは変更なし。単体5/5、認証付きブラウザCI追加。
- 2026-12-17 5min Review の学習記録連携：登録教材から配信した5min Reviewの解答を通常の学習記録（practiceMode review5）に追加し、苦手克服・間隔反復・学習カルテ・クラスの学習状況で使えるようにした。端末の送信キュー（5問で1書き込み）、配信ごとに1回、Rules 変更なし。試験：単体9・ブラウザ55。
- 2026-12-17 Weekly 誤答ライフ：新規配信で0（無制限）〜出題数、初期値2、プルダウン選択。受験中は正誤・解説・残りライフ非表示、設定回数目の誤答直後に自動終了、再開・ランキング・誤答復習対応。既存配信は無制限。Rules追加あり。
- 2026-12-17 iPad/Safari互換性：静的 Response.json 未対応環境で目録の全教材が取得できない不具合を再現し、Responseコンストラクタへ変更。回帰試験22/22。本番実機要確認。
- 2026-12-17 Weekly新規配信：一部の公開教材目録の取得失敗で全教材が使用不能になる経路を修正。取得可能な教材の表示と再試行、権限拒否・目録未存在の区別。生徒の既存受験は厳密取得。単体21件合格、本番要確認。
- 2026-12-17 KaTeX 0.19.1 による数式の遅延描画を実装。表示に近い数式だけ読み込み・差替え、未対応や障害時は既存方式を保持。データ形式・図・採点は不変（docs/math-katex-rendering.md）。PR #42を本番反映（Pages 49971422840）、公開ホームのスクリプト版確認済み。iPhone/iPad実機は未確認。
- 2026-12-16 5min Review 既存教材の再利用（docs/5min-review-reuse.md、Issue #40）：教員ホームに「写真から作成」「教材から作成」。承認済み問題バンクを章・節・小単元・出題形式（同じ原題の類題）で絞り込み、ランダム（異なる出題形式、最近の配信を後回し）または手動で選んで配信（初期値2問・5分、変更可）。配信は問題の参照だけを保存し、本文・正答・解説は既存の目録から読む（配信1書き込み、生徒の読み取り3以下）。写真から作成は写真を端末に表示するだけで送信せず、入力した文面または SPECTRA の解析結果から、数式の形・解き方・問われ方を重視した規則ベースの照合で類題候補（最大5件）を表示。候補不足の表示と教材から作成への移動、候補がないときの QUANTUM 教材取込用の依頼ファイル（数学A）。AIは使わない。Rules は reviews に参照配信の分岐を追加（既存条件は不変）。試験：単体8・Rules 104・ブラウザ51（エミュレータ）。
- 2026-12-16 緊急一斉改修（docs/urgent-stability-weekly-2026-12-16.md）：通信の再試行と読み込み表示、読み取り上限（本人履歴・管理者集計・旧問題一覧・教材）、公開処理の工程別チェックポイント・ロック・公開後の自動照合、生成結果の再利用。Weekly を1クラス複数配信に（タイトル・教員コメント・個別終了・チャレンジ別の受験制限とランキング）、表彰台・TOP10・自分の順位、更新時刻・手動更新・表示中のみ自動更新、誤答一覧と解き直し（成績不変）、苦手克服連携、教員ランキング（参加・終了・平均正答率・順位表）。結果の端末保存と通信回復時の自動再送。Rules は追加のみ（weeklyEvents・scores・mpWeeklyClaims）。試験：ブラウザ 240、Rules 182、複数Weekly 100人・300人、管理スクリプト 54、単体 80。
- 2026-12-16 5min Review 教材作成・配信（docs/5min-review-studio.md、Issue #34）：教員が問題文・数式・空欄（ア〜ト）・正答（数字入力／選択式）・解説を直接入力し、最終解答のみ／誘導付きの2形式で教材を作成。自動検査、生徒画面プレビュー（保存なし）、下書き→承認（内容を変えると承認解除、Rules で強制）、一覧・検索・複製・保管・削除。承認済み問題だけを担当クラスに配信（問題数・制限時間は教員設定、初期値2問・5分）。生徒は時間内に解答して1回提出（時間切れは自動提出、再読み込みで続きから）、提出直後に〇×・正答・解説。教員は空欄別正答率・多い誤答・生徒別の結果を確認し、受付を早期終了できる。正答は提出後か受付終了2分後まで生徒に非公開。教員ホームの操作1を「5min Review（教材・配信）」に変更（従来の範囲指定配信は同じ画面から開く）。試験：単体11・Rules 83・ブラウザ52（エミュレータ）。
- 2026-12-16 授業運用向け改修（docs/classroom-release-2026-12-16.md）：教員ホームを主要指標・授業集団カード・操作4区分（問題配信→Weekly→学習状況・分析→生徒管理）に再構成し、名簿は作業エリアに表形式で表示。学習状況・分析（推移・単元別正答率・生徒別・個別）を追加。管理者画面を教材管理・問題管理・教員・クラス・生徒アカウント・問題報告・学習データ・システム設定に整理し、5min Review・単元確認テストを教材一覧から教員ホームへ移動。生徒ホームに今日・今週・累計・正答率・連続日数、14日グラフ、配信中の課題を表示し、準備中カードを非表示。
- Weekly Challenge：エミュレータ限定の制限を撤去し、管理者が「システム設定」で有効化（Rules：mpSettings/weeklyRelease を管理者のみ変更可）。教員は現在の配信の確認と配信終了（Rules：担当教員・管理者のみ削除可）。生徒ホームに受験状況。
- 出席番号4桁（1〜9999）を受付（Rules・申請・編集）。既存の番号は変更なし。
- Googleログイン：アカウント選択の明示、アプリ内ブラウザの検出と案内、失敗時の原因別メッセージ。フッターの開発版表記を削除。
- 試験：ブラウザ 199/199、Rules 182/182、Weekly 40人、単体 72。
- 科目への問題追加（replace-subject-release.cjs --append、既存問題は残し同じ単元に合流）と、配信中の問題の読み出し（--dump-subject、重複除外用）。
- 旧教材の削除（scripts/prune-old-materials.cjs）：公開中の版が使わない単元・目録・旧版と、以前に配信した非公開教材・旧問題を、予行・件数確認・バックアップのうえ削除。学習記録・利用者・クラス・教員の下書き教材は対象外。
- 1科目の教材を差し替える公開手順（scripts/replace-subject-release.cjs）。他科目の単元ファイルは公開中の版から同一のまま引き継ぎ、旧教材は削除しない。教材の公開切替と復元。数学Aの章を「場合の数」「確率」に分割。
- 数学C ベクトルの表示対応（ベクトル記法・問題図・公開時の安全装置）を main に反映（2026-12-16、管理者承認）。問題の登録は BB QUANTUM の登録用パッケージで、非公開のまま行う。
- 公開時の安全装置：公開中の教材が抜けた配信版を publish-bank が拒否（意図的な取り下げは `--allow-removal`）。数学Cだけの版で数学A・Ⅱが生徒画面から消える事故を防ぐ。管理スクリプト試験 45/45。
- 図の承認ハッシュを、書き出し時のキーの順序に左右されない形に修正（図のない問題のハッシュは不変）。数学C の確定版パッケージで E2E 44/44 を再確認。
- 数学C「ベクトル」の受け入れ：texlite1 に `\vec`・`\overrightarrow`・`\sin\cos\tan`・`\theta` を追加。問題に任意の図（`figure: {svg, alt}`）を追加し、取込・配信版作成・端末読込の3か所で検査（要素・属性の許可リスト、4 KB 以下）、画像として表示。図のない既存問題の承認ハッシュは不変。エミュレータ E2E 44/44（docs/mathC-vector-integration.md）。
- 10分チャレンジをフリー演習の範囲選択・出題・保存で実装。Weeklyは結果の信頼性確認まで本番UIとFirestoreの既定設定で保留。
- Weeklyを既存の配信・フリー演習・Firestoreで実行する学習イベントへ変更。日付・生徒ごとの抽選、選択肢の並べ替え、Rulesの日次参加制限、教員の参加状況を追加。
- フリー演習の数学Ⅱ初期選択と章別単元表示、本人履歴の折りたたみを追加。
- 教員用のWeekly範囲プレビューと、5min Reviewの数値欄・3分／5分のプレビューを追加。正式配信は準備中。
- 教員・管理者が生徒用画面を試用できる（5min Review・フリー演習）。回答は端末のメモリにだけ置き、送信・保存しない。画面に「教員の試用中」と表示。
- 授業での利用開始（2026-12-15、docs/first-lesson-2026-12-15.md）：クラスコード（6文字、紛らわしい文字なし）で申請。コードは申請先を示すだけで、教員の承認が必須（Rules：同じクラスの有効なコードを申請に要求、生徒はクラス一覧を読めない）。承認待ちの画面は承認で自動的に演習へ切り替わり、2回目以降はコード不要。教員はコードの発行・大きく表示・リンクのコピー・変更、名簿のライブ表示（登録人数・未登録の番号）、複数選択の一括承認（20件ずつ）。管理者のクラス作成で同時にコードを発行。
- 5min Review：教員の範囲設定を配信済みの公開単元（目録のみ、本文なし）から授業順に表示。終了時（全問または5分経過）に結果を表示。前回間違えた問題 → 未出題 → 正解済みの順に出題。教員ダッシュボードの「5min Review」から設定を開ける。
- フリー演習・5min Review の単元を授業順に並べる（数学A「場合の数と確率」、数学Ⅱ「式と証明」「複素数と方程式」）。
- publish-bank：教材文書がない教材を報告し、`--create-materials` で非公開のまま作成（既存の教材文書は変更しない）。
- 試験：Rules 171件、ブラウザ154件、管理スクリプト42件、40人同時の授業開始（docs/load-test-class-start-2026-12-15.json）。100人負荷試験をコード付き申請に更新。
- 学習記録の保存方式を改修：解答を端末の送信待ちキュー（アカウント別・強制終了後も復元）に保存し、解説をすぐ表示。5問ごと・演習終了・ホームへ戻る・画面を離れる・通信回復時に5問を1文書で送信。文書IDの固定と作成のみのRulesで二重保存を防止。保存後の読み戻しを廃止。ログアウト前に未送信を確認。保存状態（保存済み・未送信・通信不可・不許可）を表示。
- Rules：まとめた記録の全解答を検証（ID・項目数・文字数・正誤・選択肢・解答時刻・重複）。1問1文書の旧形式も引き続き保存可。問題目次の閲覧を承認済みの生徒・教職員に限定。
- 教員のクラス学習状況：端末に保存し、2回目以降は作成時刻からの差分だけ取得。索引（classId, createdAt）を追加。
- 月次集約の計算（learning-monthly.js）：途中から再開でき、全件から計算した苦手克服・間隔反復の状態と一致。書き込みなし。
- BB QUANTUM の単元別エクスポートの取り込み（question-bank-build.cjs --from-unit-bank、承認数との照合必須）。旧体験版ファイルと QUANTUM の照合スクリプト（件数とIDのみ出力）。
- 試験：単体63件、Rules 148件、ブラウザ95件、管理スクリプト39件、改修後の100人負荷試験（19,000回答）。
- 問題配信経路：承認済み問題（検証合格・品質7項目合格・同じ版への教員承認）だけを単元ファイルに出力し、件数を承認台帳と照合。重複問題は保留、原題は出力しない、問題IDと原題参照を維持。
- 配信方式を GitHub Pages の静的ファイルから Firestore（mpCatalog・mpCatalogPages・mpUnits）に変更。本文は承認済みの生徒・教員のみ読め、緊急停止で遮断。端末に内容ハッシュで保存し、2回目以降は公開中の版の確認1件だけ読む。ログアウトで消去。
- 公開・ロールバックは管理環境のスクリプト（publish-bank）。dry-run、全件の読み戻し照合、同じ版名での別内容の拒否、削除なし。
- 階層目録を標準化し、生徒画面で目録を先読み。先読み完了時に単元選択が全選択へ戻る不具合と、ボタン表示の切り替え直後の誤タップを修正。
- 配信失敗時に「未公開」「権限なし（停止・緊急停止）」「通信エラー」を区別して表示。
- ウィークリーの配信先を正式クラス（mpClasses/{classId}/weekly/current）に変更。お試しクラス（mpTrialClasses）の Rules を削除。
- 教材・問題の一括取込を、トランザクション内で既存を確認して作成する方式に変更（#11 から移植）。
- 旧体験版の問題ファイル（trial-questions.json・trial-math2.json）を削除。公開リポジトリに問題本文がないことをCIで検査。
- 試験：Rules 108件、ブラウザ79件、管理スクリプト39件、単体40件。配信時間の比較（PC・スマホ・低速回線）、読み取り回数の内訳と削減案の文書。
- Ver.2.0（専用Firebase）：Googleログイン後に氏名・クラス・出席番号で利用申請。出席番号ごとの文書で重複登録を防止。
- 担当教員がクラス単位で承認・利用停止・再開・申請の却下・氏名修正・クラス変更。管理者は卒業・年度終了（一括可）、クラス設定、緊急停止と解除。
- 教員のクラス学習状況（期間指定、1回500件）。学習記録にクラスを付け、Rulesで担当クラスに限定。
- 本人の学習記録を端末に保存し、次回は差分だけ取得。ログアウトで消去。
- 学習記録の索引を検索に使う4項目（昇順）に限定。
- 本番ではGoogleログインのみ表示（メール・パスワードはエミュレータ検証用）。
- 管理環境用スクリプト：管理者・教員の登録（provision-staff）、旧PC-challengeの匿名アカウントとrankingsの調査・dry-run付き削除（legacy-audit）。
- 試験：Rules（81件）、ブラウザ（3画面幅、73件）、管理スクリプト（26件）、履歴キャッシュ単体（7件）、生徒100人の負荷試験。
- 専用Firebaseへの接続先を固定し、Google認証での生徒申請と担当教員による利用状態の更新に対応。
- 利用承認と権限をクライアントと専用候補Rulesで統一し、回答・報告・Weeklyの操作範囲を検証。
- 階層型の教材目録に対応。科目・教材別の目録と単元別の問題本文を必要になった時点で取得する。既定では従来の目録を利用する。
- 教材・単元別の問題照会と生徒別の履歴照会を25件単位で表示。教員用の全体集計は表示を選んだ時点で取得する。
- 共通開発管理ファイル（devcore.json・AGENTS.md・CLAUDE.md・HANDOVER.md・ROADMAP.md・CHANGELOG.md）を追加

## 1.0.0（開発版） まで（コミット履歴から作成、2026-12-09）
コミットの件名をそのまま日付ごとに並べています（英語の件名は原文のまま）。

### 2026-12-09
- Add anonymous guest question reports with separate Firebase auth session
- Add authenticated question reports and administrator review panel
- Add six encouraging score-dependent evaluation stamps to trial results
- Unify full-width illustrated banner across all views
- Unify full-width illustrated banner across all views
- Expand illustrated landing page to available viewport width
- Apply approved illustrated banner and role cards while preserving login buttons
- Separate chapters from units and offer full chapter in unit selector
- Unify Math A and Math II chapter and unit selection
- Expose expansion factorization and binomial theorem directly in chapter selector
- Separate expansion and factorization in guest practice unit filters
- Render TeX math in guest questions choices and explanations
- Clarify entry card labels and refresh slim header
- Make title header full width and slim without distorting artwork
- Link polished trial page and simplify landing screen
- Polish responsive guest practice interface
- Add dynamic Math II chapter and subunit selection
- Refresh stylesheet for compact header
- Remove redundant signed-out status bar
- Load public Math II question bank when uploaded
- Refresh trial page link for Math II selection
- Refresh authentication scripts to enable administrator login
- Use clear Japanese mode titles
- Always show three entry cards and refresh cached assets
- Allow administrator login from landing page with role verification
- ほか 10 件

### 2026-12-08
- e2e: follow the new teacher dashboard and student home layout
- Keep subject/chapter/unit selection after bulk publish
- Style responsive management dashboard
- Organize management dashboard and preserve existing management tabs
- Style responsive teacher dashboard and priority review card
- Build teacher dashboard layout with honest pending states
- Refine five student practice menu cards and responsive hierarchy
- Show student practice totals and daily streak
- Show student practice totals and daily streak
- Show student practice totals and daily streak
- Expand title illustration edge to edge without cropping
- Remove redundant branding and welcome headline below title illustration
- Add shared clickable Math Practice title banner
- Add shared clickable Math Practice title banner
- Add shared clickable Math Practice title banner
- Support admin data loading and management routing during role migration
- Allow administrator profiles through existing staff authentication during migration
- Style compact responsive student learning cards
- Reorganize student home around five learning modes while preserving existing review hooks
- Route teacher login to new dashboard while preserving legacy management access
- Add separate teacher dashboard with clearly marked pending features
- Populate management overview from loaded material and question data
- Add management overview navigation and summary cards
- Refresh Math Practice shared visual foundation and teacher controls
- Add material-scoped bulk publish controls to question bank
- ほか 3 件

### 2026-12-07
- Multi-material import (schemaVersion 2), texlite1 math display, emulator E2E for 数学Ⅱ

### 2026-12-05
- Shuffle displayed Math Practice trial choices

### 2026-12-04
- Record repeated pre-exam assessment plan
- Record cross-app understanding analysis proposal
- Record approved live analysis requirements
- Record photo-based 5min Review authoring workflow
- Record teacher dashboard and BB Education SOS requirements
- Record learning motivation roadmap and deferred gamification tasks
- Document approved practice modes and weekly challenge requirements

### 2026-12-03
- Bump classification release cache version
- Apply reviewed original-ID classifications to guest practice
- Apply reviewed original-ID classifications to formal practice and history
- Upload existing 2029 QS variants for guest practice
- Use textbook ordered nine-unit trial ranges
- Align range classification with textbook nine units
- Use existing QS variant dataset instead of simplified trial questions
- Add selectable trial ranges with seven sample questions per supported subunit
- Link guest trial from welcome page
- Add isolated no-login trial with original sample questions
- Add teacher SOS placeholder button to practice screen

### 2026-12-02
- Load v0.8 learning portfolio
- Add student learning portfolio and teacher per-student analytics
- Load v0.7 weakness and unit test features
- Add daily weakness practice and teacher-configured unit tests
- Load v0.6 daily challenge
- Add configurable daily five-minute practice challenge
- Load v0.5 review features
- Add spaced repetition and daily mistake retry with persisted attempt metadata
- Load v0.4 free practice script
- Implement scoped bulk publication and configurable free practice
- Add explicit logout button and refresh persistent auth script
- Persist login and wait for Firebase session restoration before prompting
- Publish v0.37 account navigation scripts
- Separate student preview data scope from authenticated teacher permissions

- 2026-12-19: 非公開登録専用窓口に単一ランナー用オフライン事前検査・日次件数予約クライアントを追加（合成試験5件）。本番未配置。
