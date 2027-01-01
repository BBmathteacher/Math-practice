// Every place where the app reads Firestore, listed and bounded. A new listener, or a query without a limit, fails here
// until it is added on purpose: each one is paid for by every student, every day.
//   node tests/firestore-inventory.test.cjs --list     the table as Markdown
const fs = require("node:fs"), path = require("node:path"), root = path.join(__dirname, "..");
const SKIP = /^(question-bank-(build|audit|verify)|usage-meter|learning-migration)/;
const files = fs.readdirSync(root).filter(f => /\.js$/.test(f) && !SKIP.test(f)).concat(fs.readdirSync(path.join(root, "training")).filter(f => f.endsWith(".js")).map(f => "training/" + f)).concat(fs.readdirSync(path.join(root, "growth")).filter(f => f.endsWith(".js")).map(f => "growth/" + f), fs.readdirSync(path.join(root, "shell")).filter(f => f.endsWith(".js")).map(f => "shell/" + f));
// Listeners: file → why it must be live and what stops it.
const LISTENERS = {
  "firebase-auth.js": [2, "承認待ちの画面／利用停止・緊急停止を授業中に反映。ログアウトで終了"],
  "account-admin.js": [1, "開いている1クラスの名簿（最大100人）。クラスを変えると終了"],
  "app.js": [1, "当日のランキング（最大60人）。5分、または画面を離れて60秒で終了。節約モードでは使わない"],
};
// Reads whose limit stands elsewhere (in a variable, or one document held by a name).
const BOUNDED = [
  [/\b(ref|main|recent|own|query|q|gate|weeklyFlag|learningFlag|indexRef|pr|base|deliveryRef|learningFlag)\.get\(/, "変数に入れた1件、または上限つきのクエリ"],
  [/collection\("mpGrowth"\)\.where|orderBy\("until"\)\.limit\(20\)/, "上限つきのクエリ"],
  [/read:async\(\)=>\(await netRetry\(\(\)=>query\(\)/, "上限つきのクエリ"],
  [/ref => \{ stats\.reads\+\+/, "1件（種類の一覧・1単元・教員用の資料）"], [/\bref\(k(ind)?\)\.get\(|doc\.get\(/, "1件"],
  [/readMaterials|materialQuery\.limit/, "上限200"], [/shard\(|month\(|raw\(\)/, "クラス集計の固定件数の文書"], [/weeklyEvent\(classId\)/, "1件"], [/claimRefOf|aggregateMembers\(c\)\.doc|scores\.doc/, "1件"],
];
function reads(file) {
  const text = fs.readFileSync(path.join(root, file), "utf8"), out = [];
  for (const m of text.matchAll(/\.get\((\{\s*source:\s*"server"\s*\}|server)?\)|\.onSnapshot\(/g)) {
    const before = text.slice(Math.max(0, m.index - 420), m.index), start = Math.max(before.lastIndexOf(";"), before.lastIndexOf("=> {"), before.lastIndexOf("{\n"));
    const statement = before.slice(start + 1).trim(), line = text.slice(0, m.index).split("\n").length;
    const live = m[0].startsWith(".onSnapshot");
    if (!live && !m[1] && !/collection|classes|\.doc\(|\bref\b|\btx\b/.test(statement)) continue; // Map.get() without arguments and the like
    const one = /\.doc\([^)]*(\([^)]*\))?[^)]*\)\s*$/.test(statement), limit = statement.match(/\.limit\(([^)]+)\)/)?.[1];
    const note = BOUNDED.find(([p]) => p.test(statement.slice(-160) + m[0]))?.[1];
    out.push({file, line, live, bound: one ? "1件" : limit ? "上限 " + limit : note || null, at: statement.replace(/\s+/g, " ").slice(-90)});
  }
  return out;
}
const all = files.flatMap(reads);
// Every place where the app may store data (the documents of the Rules), and where its content comes from. 原本 = the only copy
// of a fact. A new feature first uses what is already here: an answer is stored once, in mathPracticeAttempts, and points,
// levels or totals are calculated from it. A new entry needs a reason why it cannot be calculated from the others.
const STORED = {
  "mathPracticeAttempts/{id}": "原本：学習記録（5問で1件）",
  "mpTraining/{kind}": "教材（Detective・Builder・Lens）の一覧。教材の原本は非公開リポジトリ。登録の仕組みだけが書き、管理者は公開の印だけを変えられる",
  "mpTraining/{kind}/units/{hash}": "同：1単元の教材",
  "mpTraining/{kind}/guides/{hash}": "同：Lens の教員用の資料",
  "mpTrainingAttempts/{id}": "原本：教材の学習記録（5回で1件）。問題バンクの問題ではなく、部分点・段階・ヒント・誤答の型を持つため、mathPracticeAttempts とは分ける",
  "mpTrainingProgress/{id}": "教材の学習記録の集計：本人の経験値・克服率の元",
  "mpClasses/{classId}/weeklyEvents/{eventId}/boards/{period}": "集計：1回の出題の順位に要る値だけを集めた1文書。scores から作り直せる",
  "mpGrowth/{uid}": "集計：経験値・レベル・進化・実績と、課題の進み具合のまとめ。1人1文書。日ごとの値は学習記録から計算し直せるが、記録は35〜66日分しか端末に置かないため、過去の合計・進化した日・配点を変える前に得た経験値は計算し直せない",
  "mpGrowthProof/{uid}": "集計：閉じた月ごとの経験値。教員の端末が学習記録そのものから計算し、足すだけで変えられない",
  "mpClasses/{classId}/assignments/{id}": "原本：教員の課題（BASIC・STANDARD・MASTER・CUSTOM）の範囲と条件",
  "mpMine/{uid}": "原本：自主学習の設定（MY BANK の問題番号・問題集・カスタムチャレンジ・お気に入り・LABの手元の記録）。1人1文書",
  "mpGrants/{uid}": "原本：教材づくりの資格。生徒は申請だけ、許可は教員だけ。1人1文書",
  "mpCreations/{id}": "原本：生徒の作品（下書き〜公開）と、やりとり・状態の履歴",
  "mpCreations/{id}/versions/{rev}": "原本：提出・承認・公開した時の中身。変えられない",
  "mpLibrary/{scope}": "集計：公開中の作品の一覧（クラスか学校全体で1文書）。作品から作り直せる",
  "mpLibrary/{scope}/items/{id}": "集計：公開した中身の写しと、挑戦の合計。やりとりと下書きを見せないため、作品と分ける",
  "mpLibrary/{scope}/items/{id}/results/{uid}": "原本：作品への挑戦の結果。1人1回",
  "mpSettings/lab": "原本：LABで許可した機能",
  "mpSettings/growthContent": "原本：解法カードと、LABの命題。1文書",
  "mpSettings/drillForms": "原本：計算ドリルの形式。資格のある生徒と教員だけが読める。1文書",
  "mpLab/{id}": "原本：LABの感想。1人1機能1件",
  "mpCatalogPacks/{n}": "集計：教材の目録のページを数件にまとめた写し。mpCatalogPages から作り直せる",
  "mpLearning/{uid}": "学習記録の集計：苦手克服・間隔反復の状態、累計",
  "mpLearning/{uid}/parts/{part}": "学習記録の集計：締めていない月の解答",
  "mpLearningMonths/{id}": "学習記録の集計：カルテ用の月別件数",
  "mpClassMonths/{id}": "学習記録の集計：クラスの初回正答率",
  "mpClassFirst/{id}": "学習記録の集計：初回かどうかの印",
  "mpAccess/{uid}": "原本：利用者の区分・クラス・番号",
  "mpRoster/{key}": "原本：出席番号の重複防止",
  "mpClasses/{classId}": "原本：クラスの設定",
  "mpClassCodes/{code}": "原本：クラスコード",
  "mpSettings/access": "原本：緊急停止",
  "mpSettings/weeklyRelease": "原本：Weekly の公開設定",
  "mpSettings/learningState": "原本：月次集約を使うクラス",
  "mpClasses/{classId}/examPlans/{planId}": "原本：定期テスト対策の計画",
  "mpClasses/{classId}/examPlans/{planId}/missions/{mid}": "原本：計画の出題範囲（解放前は読めないように分ける）",
  "mpClasses/{classId}/examPlans/{planId}/progress/{id}": "原本：計画の達成状況",
  "mpClasses/{classId}/weekly/event": "原本：Weekly の設定（1件だけの旧形式）",
  "mpClasses/{classId}/weekly/{id}": "原本：Weekly の設定（旧形式）",
  "mpClasses/{classId}/weeklyEvents/{eventId}": "原本：Weekly の設定",
  "mpWeeklyDaily/{id}": "原本：Weekly の受験（1日1回の旧形式）",
  "mpWeeklyClaims/{id}": "原本：Weekly の受験と得点",
  "mpClasses/{classId}/weeklyScores/{rankId}": "写し：順位表。級友に見せるため、UID を除いて同時に書く（旧形式）",
  "mpClasses/{classId}/weeklyEvents/{eventId}/boards/{period}/scores/{rankId}": "写し：順位表。級友に見せるため、UID を除いて同時に書く",
  "mpClasses/{classId}/weeklyEvents/{eventId}/aggregateMembers/{uid}": "原本：順位表で使う無作為の番号",
  "mpClasses/{classId}/weeklyEvents/{eventId}/aggregateScores/{rankId}": "集計：期間を通した得点。級友に見せるため、UID を除いて書く",
  "mpReviewItems/{itemId}": "原本：5min Review の問題（教員だけ）",
  "mpClasses/{classId}/reviews/{deliveryId}": "写し：配信した問題。生徒に答えを渡さないため分ける",
  "mpClasses/{classId}/reviewKeys/{deliveryId}": "写し：配信した問題の答え。提出後だけ読める",
  "mpReviewSubmissions/{id}": "原本：5min Review の提出",
  "mpUnits/{hash}": "原本：教材（単元ごと）",
  "mpCatalog/current": "目録：公開中の版",
  "mpCatalogPages/{hash}": "目録：問題IDと単元の対応",
  "mpReleases/{version}": "原本：版の記録",
  "mathPracticeMaterials/{id}": "原本：教材の公開状態と難易度",
  "mathPracticeQuestions/{id}": "原本：旧形式の問題",
  "mathPracticeReports/{id}": "原本：問題の誤りの報告",
};
const stored = () => {
  const stack = [], out = [];
  for (const line of fs.readFileSync(path.join(root, "firestore.math-practice.rules"), "utf8").replace(/\/\/.*$/gm, "").split("\n")) {
    const m = line.match(/match \/(.+?) \{\s*(.*)$/), depth = line.match(/^ */)[0].length;
    if (!m) continue;
    while (stack.length && stack.at(-1)[0] >= depth) stack.pop();
    stack.push([depth, m[1]]);
    if (!m[1].startsWith("databases/")) out.push(stack.slice(1).map(x => x[1]).join("/"));
  }
  return out;
};
module.exports = {all, LISTENERS, STORED};
if (process.argv.includes("--list")) {
  console.log("| ファイル | 行 | 種類 | 1回の上限 |\n|---|---:|---|---|");
  for (const r of all) console.log(`| ${r.file} | ${r.line} | ${r.live ? "常時受信" : "取得"} | ${r.live ? LISTENERS[r.file]?.[1] || "未登録" : r.bound || "**なし**"} |`);
} else {
  const test = require("node:test"), assert = require("node:assert/strict");
  test("every listener is listed with its reason", () => {
    const n = {};
    for (const r of all.filter(r => r.live)) n[r.file] = (n[r.file] || 0) + 1;
    assert.deepEqual(n, Object.fromEntries(Object.entries(LISTENERS).map(([f, [k]]) => [f, k])));
  });
  test("every read has an upper bound", () => {
    assert.ok(all.length > 60, "the scan still finds the reads");
    assert.deepEqual(all.filter(r => !r.live && !r.bound).map(r => `${r.file}:${r.line} ${r.at}`), []);
  });
  test("every stored document is listed with its origin, so the same fact is not stored twice", () => {
    assert.deepEqual(stored().sort(), Object.keys(STORED).sort());
  });
}
