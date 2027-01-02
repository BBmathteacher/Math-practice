/* 機能スイッチ（1か所）。true にした機能だけが、生徒の画面に出る。教員・管理者の「生徒画面で試す」では、切のままでも試せる。
   入れる順番：Rules の反映 → 教材の登録と公開 → ここを true にして公開。止める時は false に戻す（教材だけをすぐ止めるのは、練習コーナーの「公開の状態」）。
   sheet=回答欄（共通テスト型） select=重要度による出題 detective・builder・lens=教材 records=教材の学習記録
   mission=教員の課題（BASIC・STANDARD・MASTER・CUSTOM） growth=経験値・レベル・デイリー・進化・解放（先に mission と Rules・索引を反映する）
   lightRanking=Weekly の順位を、クラス共通の1文書から読む（11位以下も自分の順位が出る。自動更新はしない）
   classFeed=配信が変わった時だけ問い合わせる（先に Rules。教員の画面も新しくしてから入れる）
   shell=統合ホーム（生徒：ホーム・学ぶ・課題・成長・記録、教員：ホーム・配信・生徒）。読み取りは増えない
   adaptive=今日のおすすめ演習（復習と個別の問題）。adaptiveClasses に印のあるクラスで、担当の教員が設定で「出す」にした時だけ出る（先に Rules）
   insight=教員の「つまずきの分析」。教員が押した時だけ、30日分の学習記録を読む
   catalogPack=教材の目録のまとめを使う（先に Rules。教員が1人ログインすると、まとめができる） */
window.MathPracticeFeatures = Object.freeze({sheet: true, select: true, detective: true, builder: true, lens: false, records: true, mission: true, growth: true, lightRanking: true, classFeed: true, shell: true, catalogPack: true});
