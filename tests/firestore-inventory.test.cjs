// Every place where the app reads Firestore, listed and bounded. A new listener, or a query without a limit, fails here
// until it is added on purpose: each one is paid for by every student, every day.
//   node tests/firestore-inventory.test.cjs --list     the table as Markdown
const fs = require("node:fs"), path = require("node:path"), root = path.join(__dirname, "..");
const SKIP = /^(question-bank-(build|audit|verify)|usage-meter|learning-migration)/;
const files = fs.readdirSync(root).filter(f => /\.js$/.test(f) && !SKIP.test(f));
// Listeners: file → why it must be live and what stops it.
const LISTENERS = {
  "firebase-auth.js": [2, "承認待ちの画面／利用停止・緊急停止を授業中に反映。ログアウトで終了"],
  "account-admin.js": [1, "開いている1クラスの名簿（最大100人）。クラスを変えると終了"],
  "app.js": [1, "当日のランキング（最大60人）。5分、または画面を離れて60秒で終了。節約モードでは使わない"],
};
// Reads whose limit stands elsewhere (in a variable, or one document held by a name).
const BOUNDED = [
  [/\b(ref|main|recent|own|query|q|gate|weeklyFlag|learningFlag|indexRef|pr|base|deliveryRef|learningFlag)\.get\(/, "変数に入れた1件、または上限つきのクエリ"],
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
module.exports = {all, LISTENERS};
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
}
