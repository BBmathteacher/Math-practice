// 統合ホームの中身（shell/shell-model.js）と、教材の目録のまとめ（shell/catalog-pack.js）。合成の値だけ
const test = require("node:test"), assert = require("node:assert/strict"), crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const M = require("../shell/shell-model.js"), P = require("../shell/catalog-pack.js"), Q = require("../question-source.js"), sha = s => crypto.createHash("sha256").update(s).digest("hex");
const row = (q, ok, date, at = 0) => ({questionId: q, correct: ok, date, answeredAt: Date.parse(date) + at}), base = {today: "2027-01-06", rows: [], tasks: [], cards: [{id: "weak", title: "苦手克服", text: "", tag: ""}]};
const assign = (id, until, done = 0) => ({a: {id, title: id, until}, p: {left: 3, n: 1}, done, status: "配信中"});

test("次にやること：先生の課題（期限の近い順）→ 5min → Weekly の順。終わったものは分ける", () => {
  const m = M.build({...base, view: {live: [assign("b", 2e12), assign("a", 1e12), assign("z", 1e12, 5)]}, tasks: [{id: "task:0", kind: "weekly", title: "w"}, {id: "task:1", kind: "review", title: "r"}, {id: "task:2", kind: "daily", title: "d", done: true}]});
  assert.deepEqual(m.next.map(t => t.id), ["assign:a", "assign:b", "task:1", "task:0"]); assert.deepEqual(m.finished.map(t => t.id), ["assign:z", "task:2"]); assert.equal(m.screens.find(s => s.id === "tasks").count, 4);
});
test("課題がない時も、必ず1つは押せる。まだ開いていない機能はすすめない", () => {
  assert.equal(M.build(base).next[0].id, "go:learn"); assert.equal(M.build({...base, weak: 3}).next[0].id, "card:weak");
  const shut = M.build({...base, weak: 3, cards: [{...base.cards[0], closed: "Lv.5 で解放されます（あと2レベル）"}]}); assert.equal(shut.next[0].id, "go:learn"); assert.equal(shut.features[0].state, "locked"); assert.match(shut.features[0].reason, /Lv\.5/);
  assert.equal(M.build({...base, cards: [{id: "x", title: "x", soon: true}]}).features[0].state, "soon"); assert.equal(M.build({...base, cards: [{id: "x", title: "x", idle: true}]}).features[0].state, "idle");
});
test("数字：今日・今週（月曜から）・直近7日の正答率・連続・閉じた月の合計", () => {
  const s = M.stats([row("a", true, "2027-01-06"), row("b", false, "2027-01-05"), row("c", true, "2027-01-04"), row("d", true, "2027-01-02")], "2027-01-06", {n: 100}); assert.deepEqual(s, {today: 1, week: 3, total: 104, rate: 75, streak: 3}); assert.equal(M.stats([], "2027-01-06").rate, null);
  assert.equal(M.unsolved([row("a", false, "2027-01-05"), row("a", true, "2027-01-06"), row("b", true, "2027-01-05"), row("b", false, "2027-01-06"), row("c", false, "2027-01-06")], new Set(["a", "b"])), 1);
});
test("成長が切・停止中でも、ほかの中身は変わらない", () => {
  assert.equal(M.build(base).growth, null); assert.ok(!M.build(base).screens.some(s => s.id === "growth")); const m = M.build({...base, view: {live: [], stopped: true}}); assert.deepEqual(m.growth, {stopped: true}); assert.ok(m.screens.some(s => s.id === "growth"));
});

const store = () => { const m = new Map(), log = []; return {m, log, collection: c => ({doc: id => ({get: async () => { log.push(c + "/" + id); const v = m.get(c + "/" + id); return {exists: v !== undefined, data: () => v}; }, set: async v => void m.set(c + "/" + id, v)})})}; };
const memory = () => { const c = new Map(); return {get: async h => c.get(h) ?? null, put: async (h, b) => void c.set(h, b), remove: async h => void c.delete(h), pages: async () => c.size, c}; }, url = h => new URL("https://x.invalid/index/" + h + ".json");
function world() {
  const db = store(), page = o => { const b = JSON.stringify(o), h = sha(b); db.m.set("mpCatalogPages/" + h, {body: b}); return h; }, mats = Array.from({length: 40}, (_, i) => ({id: "m" + i, sha256: page({m: i, pad: "あ".repeat(900)})})), top = {subject: "s", materials: mats}, subjects = [{id: "s", sha256: page(top)}];
  return {db, all: [subjects[0].sha256, ...mats.map(m => m.sha256)], catalog: {release: "r1", body: JSON.stringify({schemaVersion: 3, subjects})}};
}
const env = (on, run) => async () => { globalThis.MathPracticeFeatures = {catalogPack: on}; const keep = new Map(); globalThis.localStorage = {getItem: k => keep.get(k) ?? null, setItem: (k, v) => void keep.set(k, v)}; globalThis.firebase = {firestore: {FieldValue: {serverTimestamp: () => 0}}}; try { await run(); } finally { delete globalThis.MathPracticeFeatures; delete globalThis.firebase; } };
const reads = async (db, hashes, cache) => { db.log.length = 0; const s = Q.create(db, {cache, purge: async () => {}}); for (const h of hashes) assert.equal(sha(await (await s.fetcher(url(h))).text()), h); return db.log.length; };
test("まとめ：新しい端末は数件だけ読む。1ページだけ変わった時は、その1件だけ", env(true, async () => {
  const {db, all, catalog} = world(), read = async h => db.m.get("mpCatalogPages/" + h).body; assert.equal(await P.prepare(db, catalog, read, "t"), true); assert.equal(await P.prepare(db, catalog, read, "t"), false);
  const packs = [...db.m.keys()].filter(k => k.startsWith("mpCatalogPacks")).length, cache = memory(); assert.equal(await reads(db, all, cache), packs); assert.equal(await reads(db, all, cache), 0);
  const b = "new page", h = sha(b); db.m.set("mpCatalogPages/" + h, {body: b}); assert.equal(await reads(db, [...all, h], cache), 1);
}));
test("まとめがない・壊れている・書きかえられた時は、1件ずつ読んで正しい中身になる。切なら触らない", env(true, async () => {
  const {db, all, catalog} = world(); assert.equal(await reads(db, all, memory()), all.length + 1);
  db.m.set("mpCatalogPacks/p0", {release: "r1", n: 0, count: 1, body: JSON.stringify(Object.fromEntries(all.map(h => [h, "うそ"])))}); assert.equal(await reads(db, all, memory()), all.length + 1); db.m.set("mpCatalogPacks/p0", {count: 1, body: "{"}); assert.equal(await reads(db, all, memory()), all.length + 1);
  globalThis.MathPracticeFeatures = {catalogPack: false}; assert.equal(await reads(db, all, memory()), all.length); assert.equal(await P.prepare(db, catalog, null, "t"), false);
}));
test("1件の大きさは上限より小さく、分けても失わない", () => {
  const pages = Object.fromEntries(Array.from({length: 50}, (_, i) => ["h" + i, "漢字\"\\".repeat(300)])), parts = P.split(pages, 20000); assert.ok(parts.length > 1 && parts.every(p => Buffer.byteLength(p) <= 20000)); assert.deepEqual(Object.assign({}, ...parts.map(p => JSON.parse(p))), pages);
});
test("統合ホームは、Firestore に触らない", () => { for (const f of ["shell-app.js", "shell-staff.js", "shell-model.js", "shell-view.js"]) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "../shell", f), "utf8"), /collection\(|firestore|fetch\(|\.innerHTML/i, f); });
