// The monthly state must give every feature the result it would get from all records (random synthetic histories).
const assert = require("node:assert/strict"), test = require("node:test"), crypto = require("node:crypto");
const L = require("../learning-state.js"), A = require("../first-accuracy.js");
const DAY = 86400000, START = Date.UTC(2026, 3, 1), TODAY = 400;
const jst = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const questions = [];
for (const m of ["m1", "m2", "m3"]) for (let o = 0; o < 12; o++) for (let v = 0; v < 4; v++) questions.push({id: `${m}-${o}-${v}`, materialId: m, originalId: "O" + o});
const byId = new Map(questions.map(q => [q.id, q]));
function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
// Records arrive up to 30 days after they were answered.
function history(seed, days = TODAY) {
  const r = rng(seed), rows = [], doneFirst = new Map(), touched = new Map();
  for (let d = 0; d < days; d++) for (let i = Math.floor(r() * 5); i > 0; i--) {
    const q = questions[Math.floor(r() * questions.length)], at = START + d * DAY + Math.floor(r() * 80000) * 1000, date = jst(at), k = L.spacedKey(q);
    let mode = ["normal", "normal", "weak", "weak", "spaced", "retry", "weekly"][Math.floor(r() * 7)];
    // 苦手克服 is offered only for 30 days after the last wrong answer or practice of the family.
    if (mode === "weak" && !(touched.get(L.weakKey(q)) > d - 30)) mode = "normal";
    if (mode === "normal" && !doneFirst.has(k)) doneFirst.set(k, date);
    const pair = mode === "weak" ? questions.filter(x => L.weakKey(x) === L.weakKey(q)).slice(0, 2) : [q];
    for (const x of pair) { const correct = r() < 0.8; if (mode === "weak" || !correct) touched.set(L.weakKey(q), d); rows.push({id: crypto.randomUUID(), batchId: crypto.randomUUID(), uid: "u", classId: d < 200 ? "c1" : "c2", date, materialId: x.materialId, materialTitle: "教材", questionId: x.id,
      subject: "数学A", chapter: "章", section: "節", subunit: "単元" + x.originalId, problemNumber: "P", kind: "類題", correct, selected: Math.floor(r() * 4), practiceMode: mode,
      reviewKey: mode === "weak" ? "weak3:" + L.weakKey(q) : mode === "spaced" ? k + "|" + (doneFirst.get(k) || date) + "|" + [1, 3, 6][Math.floor(r() * 3)] : "",
      answeredAt: at, made: at + (r() < 0.05 ? Math.floor(r() * 30) * DAY : 2000)}); }
  }
  return rows.map(h => ({...h, createdAt: {toMillis: () => h.made}})).sort((a, b) => a.made - b.made);
}
const again = (state, uid = "u") => { state.rev++; return L.unpackState({uid, rev: state.rev, through: state.through, cursor: state.cursor, body: L.packState(state)}, L.packRecent(state.recent)); };
const spacedView = m => [...m].filter(([, s]) => s.first).map(([k, s]) => [k, s.first, [1, 3, 6].map(o => { const d = [...s.done[k + "|" + s.first + "|" + o] || []]; return d.length >= 2 ? "done" : d; })]).sort();
// What 苦手克服 can offer: active, with a wrong answer or practice in the last 30 days.
const from = new Date(START + (TODAY - 30) * DAY).toISOString().slice(0, 10);
const weakView = m => [...m].filter(([, w]) => w.active && w.last >= from).map(([k, w]) => [k, w.progress, w.lastWrong, w.seed, [...w.used].sort()]).sort();

for (const [name, step] of [["one sign-in a week", 7], ["a first reading of years of records, 300 at a time", 0]]) test("same features as all records: " + name, () => {
  for (let seed = 1; seed <= 25; seed++) {
    const all = history(seed), seen = L.seenSet(), months = new Map(); let state = L.create("u"), n = 0;
    const closeAll = today => { for (let list; (list = L.due(state, today)).length;) L.close(state, list, seen, months, byId); state = again(state); };
    if (step) { state.complete = true; for (let d = step; d <= TODAY + 38; d += step) { const now = START + d * DAY; const from = n; while (n < all.length && all[n].made <= now) n++; L.add(state, all.slice(Math.max(0, from - 3), n)); closeAll(jst(now)); } }
    else { for (; n < all.length; n += 300) { L.add(state, all.slice(n, n + 300)); closeAll("2026-04-01"); } state.complete = true; closeAll(jst(START + TODAY * DAY)); }
    assert.ok(state.through >= "2027-02-28", state.through);
    assert.ok(state.recent.length < all.length / 4);
    const sorted = [...all].sort((a, b) => a.answeredAt - b.answeredAt);
    assert.deepEqual(spacedView(L.spaced(state, state.recent, byId)), spacedView(L.spaced(null, sorted, byId)));
    assert.deepEqual(weakView(L.weak(state, state.recent, byId)), weakView(L.weak(null, sorted, byId)));
    // 学習カルテ: closed months plus the recent answers are all answers.
    const total = [...months.values()].flatMap(m => L.cells([m])).reduce((s, x) => [s[0] + x.n, s[1] + x.c], [0, 0]);
    assert.equal(total[0] + state.recent.length, all.length); assert.equal(state.sum.n, total[0]); assert.equal(state.sum.c, total[1]);
    assert.equal(total[1] + state.recent.filter(h => h.correct).length, all.filter(h => h.correct).length);
    // First answers: the definition of first-accuracy.js.
    const old = {}; for (const classId of ["c1", "c2"]) { const s = A.make(classId); for (const h of all) if (h.date <= state.through) A.add(s, h.id, {...h, v: 2, answers: [h]}); old[classId] = A.report(s); }
    const first = c => L.classMonth([...months].filter(([id]) => id.endsWith("_" + c)).map(([, m]) => m));
    const c1 = Object.values(first("c1").units).reduce((s, u) => [s[0] + u.f[0], s[1] + u.f[1]], [0, 0]);
    assert.ok(Math.abs(c1[0] - old.c1.n) <= 1 && Math.abs(c1[1] - old.c1.correct) <= 1, JSON.stringify([c1, old.c1.n, old.c1.correct]));
    assert.ok([...months.keys()].every(id => /^u_\d{4}-\d\d_c[12]$/.test(id)));
  }
});

test("months are closed only when 35 days have passed", () => {
  assert.equal(L.closable("2026-02-04"), "2025-12-31"); assert.equal(L.closable("2026-02-03"), "2025-11-30"); assert.equal(L.monthEnd("2028-02"), "2028-02-29");
});
test("compact answers keep every field the features use", () => {
  const rows = history(3).slice(0, 200), back = L.unpackRecent(L.packRecent(rows), "u");
  for (const [i, h] of back.entries()) for (const k of ["id", "uid", "classId", "date", "materialId", "materialTitle", "questionId", "subject", "chapter", "section", "subunit", "problemNumber", "kind", "correct", "selected", "practiceMode", "reviewKey"]) assert.equal(h[k], rows[i][k], k);
  assert.equal(L.unpackRecent(L.packRecent([{...rows[0], id: "legacy id"}]), "u")[0].id, "legacy id");
});
test("an answer that arrives after its month was closed is counted once and changes no 苦手克服", () => {
  const all = history(5), seen = L.seenSet(), months = new Map(), state = L.create("u"); state.complete = true;
  L.add(state, all); for (let l; (l = L.due(state, "2027-05-06")).length;) L.close(state, l, seen, months, byId);
  const before = [state.sum.n, weakView(state.weak)], late = {...all[0], id: crypto.randomUUID(), correct: false, createdAt: {toMillis: () => START + 435 * DAY}};
  L.add(state, [late]); for (let l; (l = L.due(state, "2027-05-06")).length;) L.close(state, l, seen, months, byId);
  assert.equal(state.sum.n, before[0] + 1); assert.deepEqual(weakView(state.weak), before[1]);
  const next = again(state); L.add(next, [late]); assert.equal(next.recent.filter(h => h.id === late.id).length, 0, "read again at the next sign-in");
});
test("the class month holds no student", () => {
  const state = L.create("student-uid"), months = new Map(), rows = history(7).map(h => ({...h, uid: "student-uid"})); state.complete = true;
  L.add(state, rows); for (let l; (l = L.due(state, "2027-05-06")).length;) L.close(state, l, L.seenSet(), months, byId);
  assert.ok(!JSON.stringify(L.classMonth([...months.values()])).includes("student-uid"));
});
