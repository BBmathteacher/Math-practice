// Class figures: the definition of first-accuracy.js, graded by the catalog's key, no double counting, continuity of IDs.
const assert = require("node:assert/strict"), test = require("node:test");
const CM = require("../class-months.js"), A = require("../first-accuracy.js"), {seenSet} = require("../learning-state.js"), {unit} = require("../learning-links.js");
function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function answers(seed, months = 14) {
  const r = rng(seed), out = [];
  for (let i = 0; i < 6000; i++) {
    const m = Math.floor(i * months / 6000), q = Math.floor(r() * 300), selected = Math.floor(r() * 4);
    out.push({id: "a" + i, uid: "student" + Math.floor(r() * 12), classId: "c1", date: new Date(Date.UTC(2026, 3 + m, 1 + Math.floor(r() * 27))).toISOString().slice(0, 10), materialId: "m" + q % 3, questionId: "q" + q,
      subject: "数学A", chapter: "章", section: "節", subunit: "単元" + q % 7, problemNumber: "", correct: selected === q % 4, selected, practiceMode: ["normal", "weak", "weekly", "spaced", "daily5"][Math.floor(r() * 5)]});
  }
  return out.map(h => ({...h, answeredAt: Date.parse(h.date) + Number(h.id.slice(1)) * 10}));
}
const lookup = id => ({originalId: "O" + Math.floor(Number(id.slice(1)) / 5), answer: Number(id.slice(1)) % 4});
const monthsOf = rows => [...new Set(rows.map(h => h.date.slice(0, 7)))].sort();
function closeAll(rows, find = lookup) { const sets = new Map(), bodies = []; for (const m of monthsOf(rows)) bodies.push(CM.build(rows.filter(h => h.date.startsWith(m)), u => sets.get(u) || sets.set(u, seenSet()).get(u), find).body); return bodies; }

test("months together equal the first-answer definition over all records", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const rows = answers(seed), s = A.make("c1"); for (const h of rows) A.add(s, h.id, {...h, v: 2, answers: [h]});
    const old = A.report(s), all = CM.merge(closeAll(rows));
    assert.deepEqual(all.a, [6000, rows.filter(h => h.correct).length]);
    assert.ok(Math.abs(all.f[0] - old.n) <= 1 && Math.abs(all.f[1] - old.correct) <= 1, JSON.stringify([all.f, old.n, old.correct]));
    for (const u of all.units) assert.deepEqual(u.f, u.originals.reduce((t, o) => [t[0] + o.f[0], t[1] + o.f[1]], [0, 0]));
  }
});
test("a repeated answer counts once; a record that contradicts the key is left out", () => {
  const rows = answers(1).slice(0, 50), body = r => closeAll(r)[0];
  assert.deepEqual(body([...rows, ...rows]), body(rows));
  const forged = rows.map((h, i) => i < 5 ? {...h, correct: !h.correct} : h), b = body(forged);
  assert.equal(b.mismatch, 5); assert.equal(b.a[0], 45);
  assert.equal(closeAll(rows, () => null)[0].unverified, 50);
});
test("no student in the figures or in the exported file", () => {
  const bodies = closeAll(answers(2)), text = JSON.stringify([bodies, CM.exportFile("c1", ["2026-04"], CM.merge(bodies))]);
  assert.ok(!/student\d/.test(text));
});
test("revised questions stay with their original; replaced materials and renamed units follow the links", () => {
  const rows = answers(3), bodies = closeAll(rows), plain = CM.merge(bodies);
  const from = unit("数学A", "章", "節", "単元0"), to = unit("数学A", "新章", "節", "単元0改");
  const links = {units: {[from]: to}, originals: {"m0|O0": "new|N0", "new|N0": "newer|N0", "x": "y", "y": "x"}, questions: {}};
  const merged = CM.merge(bodies, links);
  assert.deepEqual(merged.f, plain.f, "nothing is lost or counted twice");
  assert.ok(merged.units.some(u => u.unit[1] === "新章") && !merged.units.some(u => u.unit[3] === "単元0"));
  const o = merged.units.flatMap(u => u.originals).filter(x => x.materialId === "newer"), before = plain.units.flatMap(u => u.originals).filter(x => x.materialId === "m0" && x.originalId === "O0");
  assert.ok(o.length); assert.equal(o.reduce((n, x) => n + x.f[0], 0), before.reduce((n, x) => n + x.f[0], 0));
  assert.ok(Object.keys(o[0].questions).length, "each question version keeps its own figures");
  assert.equal(CM.follow(links.originals, "x"), "x", "a circle in the list does not hang");
});
test("Test Craft file", () => {
  const f = CM.exportFile("c1", ["2026-04"], CM.merge(closeAll(answers(4)).slice(0, 1)));
  assert.equal(f.schema, "mp-first-accuracy"); assert.equal(f.schemaVersion, 2);
  const q = f.units[0].originals[0]; assert.ok(q.originalId && q.questions[0].questionId && q.rate >= 0 && q.rate <= 1 && q.firstAnswers >= q.firstCorrect);
});
// A stand-in database: batches are all or nothing; rev and through as in the Rules.
function fake(rows) {
  const docs = new Map(), db = {fail: 0, commits: 0, collection: c => ({doc: id => ({path: c + "/" + id, get: async () => { const d = docs.get(c + "/" + id); return {exists: Boolean(d), data: () => d}; }}), where: () => query([])})};
  const list = rows.map(h => ({id: "d" + h.id, data: () => ({date: h.date, h})})).sort((a, b) => a.data().date.localeCompare(b.data().date));
  const query = conds => ({where: (k, op, v) => query([...conds, [k, op, v]]), orderBy: () => query(conds), limit: n => ({...query(conds), startAfter: d => run(conds, n, d), get: () => run(conds, n).get()}), });
  const run = (conds, n, after) => ({get: async () => { let l = list.filter(d => conds.every(([k, op, v]) => k !== "date" || (op === ">=" ? d.data().date >= v : d.data().date <= v))); if (after) l = l.slice(l.indexOf(after) + 1); l = l.slice(0, n); return {docs: l, size: l.length, empty: !l.length}; }});
  db.batch = () => { const ops = []; return {set: (ref, v) => ops.push([ref.path, v]), commit: async () => {
    if (db.fail && ++db.commits === db.fail) throw Error("closed tab");
    for (const [p, v] of ops) { const old = docs.get(p); if (p.startsWith("mpClassMonths/") ? old : v.rev !== (old?.rev || 0) + 1 || old && v.through <= old.through) throw Object.assign(Error("refused"), {code: "permission-denied"}); }
    for (const [p, v] of ops) docs.set(p, v); }}; };
  const ctx = {db, classId: "c1", uid: "t", stamp: () => 0, seenSet, expand: (id, d) => [d.h], lookupFor: async () => lookup};
  return {db, docs, store: CM.store(ctx)};
}
test("interrupted, repeated and simultaneous runs give the same figures as one run", async () => {
  const rows = answers(5), until = "2027-04", figures = f => [...f.docs].filter(([k]) => k.startsWith("mpClassMonths/")).map(([k, v]) => [k, v.body]).sort();
  const once = fake(rows); assert.equal((await once.store.close(until)).length, 13); assert.equal(await once.store.through(), until);
  const cut = fake(rows); cut.db.fail = 5; await assert.rejects(cut.store.close(until)); assert.equal(await cut.store.through(), "2026-07"); cut.db.fail = 0;
  await cut.store.close(until); assert.deepEqual(figures(cut), figures(once));
  assert.deepEqual(await cut.store.close(until), [], "a second run adds nothing");
  const two = fake(rows); await Promise.allSettled([two.store.close(until), two.store.close(until)]); await two.store.close(until); assert.deepEqual(figures(two), figures(once));
  assert.equal(CM.merge((await once.store.read("2026-04", until)).map(r => r.body)).a[0], rows.filter(h => h.date.slice(0, 7) <= until).length);
});
