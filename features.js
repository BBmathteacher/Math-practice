/* 機能スイッチ（1か所）。true にした機能だけが、生徒の画面に出る。教員・管理者の「生徒画面で試す」では、切のままでも試せる。
   入れる順番：Rules の反映 → 教材の登録と公開 → ここを true にして公開。止める時は false に戻す（教材だけをすぐ止めるのは、練習コーナーの「公開の状態」）。
   sheet=回答欄（共通テスト型） select=重要度による出題 detective・builder・lens=教材 records=教材の学習記録 */
window.MathPracticeFeatures = Object.freeze({sheet: false, select: false, detective: false, builder: false, lens: false, records: false});
