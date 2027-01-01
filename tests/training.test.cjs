// 練習・探究教材の入口：スイッチは切で始まる、読み込む順番、記録のまとめ方。教材は合成データだけ。
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), root = path.join(__dirname, ".."), read = f => fs.readFileSync(path.join(root, f), "utf8");
test("every switch in features.js is read by the app, and features.js is loaded first", () => {
  const w = {}; vm.runInNewContext(read("features.js"), {window: w}); assert.deepEqual(Object.keys(w.MathPracticeFeatures), ["sheet", "select", "detective", "builder", "lens", "records", "mission", "growth", "lightRanking", "classFeed", "shell", "catalogPack"]);
  assert.ok(Object.values(w.MathPracticeFeatures).every(v => typeof v === "boolean"));
  const html = read("index.html"), at = s => html.indexOf('<script src="' + s); assert.ok(at("features.js") > 0 && at("features.js") < at("answer-sheet.js") && at("answer-sheet.js") < at("training/training-app.js"));
  for (const k of ["detective", "builder", "lens", "records"]) assert.ok(read("training/training-app.js").includes("F." + k + " === true"), k);
  for (const k of ["mission", "growth"]) assert.ok(read("growth/growth-app.js").includes("F." + k + " === true"), k);
  assert.ok(read("app.js").includes("MathPracticeFeatures?.lightRanking"));
  for (const k of ["sheet", "select"]) assert.ok(read("answer-sheet.js").includes("F." + k + " === true"), k);
});
test("every file that the entrance asks for exists, and none holds a question", () => {
  const files = fs.readdirSync(path.join(root, "training")), asked = [...read("training/training-app.js").matchAll(/"([a-z-]+\.(?:js|css))"/g)].map(m => m[1]);
  assert.ok(asked.length > 10); for (const f of asked) assert.ok(files.includes(f), f); assert.ok(files.every(f => /\.(js|css)$/.test(f)));
});
test("results are kept on the device and sent five at a time, each once", async () => {
  const w = {crypto: globalThis.crypto}, ctx = {window: w, structuredClone, Date, JSON, Promise, Math, Object, Error}; for (const f of ["growth", "records"]) vm.runInNewContext(read("training/training-" + f + ".js"), ctx);
  const saved = [], m = new Map(), docs = new Map(), store = {getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k)};
  const db = {collection: c => ({doc: id => ({path: c + "/" + id, get: async () => ({exists: docs.has(c + "/" + id), data: () => docs.get(c + "/" + id)})})}), batch: () => { const w = []; return {set: (r, d) => w.push([r.path, d]), commit: async () => { for (const [p, d] of w) docs.set(p, d); saved.push(w.map(x => x[0])); }}; }};
  const r = w.MathTrainingRecords.open({db, uid: "u", classId: "c", stamp: () => 0, store, today: () => "2027-01-01"}), e = n => ({kind: "lens", id: "L/q" + n, itemId: "L", level: null, contentHash: "h", correct: true, score: {got: 1, of: 1}, hints: 0, misconceptionIds: []});
  for (let i = 0; i < 4; i++) await r.add(e(i)); assert.equal(saved.length, 0); assert.equal(r.count("lens"), 4);
  await r.add({kind: "lens-done", id: "L", contentHash: "h", correct: 3, of: 4}); assert.equal(saved.length, 1); assert.equal(r.count("lens"), 0);
  const body = JSON.parse(docs.get("mpTrainingProgress/u_lens").body); assert.equal(body.n, 4); assert.equal(body.done.L[1], 75); assert.equal(m.size, 0);
});
