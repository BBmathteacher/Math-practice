// Node unit tests (no dependencies): node --test tests/
const test = require("node:test"), assert = require("node:assert");
const { checkImport } = require("../import-check.js");
require("../math-render.js");
const { render, plain } = globalThis.MathPracticeMath;

const cls = { subject: "数学Ⅱ", chapter: "式と証明", section: "式と計算", subunit: "整式の除法" };
const q = (over = {}) => ({ id: "m2q-a", originalId: null, kind: "演習", text: "$x^2$", choices: ["$1$", "$2$", "$3$", "$4$"], answer: 1, explanation: "e", classification: cls, materialId: "m2-x", mathFormat: "texlite1", source: { system: "bb-quantum" }, ...over });
const v2 = (questions, materials = [{ id: "m2-x", title: "式と証明（数学Ⅱ）", subject: "数学Ⅱ", chapter: "式と証明" }]) => ({ schemaVersion: 2, materials, questions });

test("v1 package keeps the fixed 数学A material", () => {
  const out = checkImport({ schemaVersion: 1, questions: [q({ kind: "原題", originalId: "130(1)", materialId: undefined, mathFormat: undefined })] });
  assert.equal(out.rows[0].materialId, "qs035-probability");
  assert.equal(out.rows[0].published, false);
  assert.deepEqual(out.materials, []);
});
test("v2 package: materials, practice rows, unpublished", () => {
  const out = checkImport(v2([q()]));
  assert.equal(out.rows[0].materialId, "m2-x");
  assert.equal(out.rows[0].subject, "数学Ⅱ");
  assert.equal(out.rows[0].published, false);
  assert.equal(out.rows[0].sourceJson, JSON.stringify({ system: "bb-quantum" }));
  assert.deepEqual(out.materials[0], { id: "m2-x", title: "式と証明（数学Ⅱ）", unit: "数学Ⅱ", subject: "数学Ⅱ", chapter: "式と証明" });
});
test("v2 rejects unknown material, bad kind, bad format, duplicate choices, duplicate ids", () => {
  assert.throws(() => checkImport(v2([q({ materialId: "nope" })])));
  assert.throws(() => checkImport(v2([q({ kind: "応用" })])));
  assert.throws(() => checkImport(v2([q({ mathFormat: "latex" })])));
  assert.throws(() => checkImport(v2([q({ choices: ["$1$", "$1$", "$3$", "$4$"] })])));
  assert.throws(() => checkImport(v2([q(), q()])));
  assert.throws(() => checkImport(v2([q({ originalId: "m2clrA-1-1" })])), "演習 must not claim an original");
});
test("v2 variant needs its original in the package or already registered", () => {
  const variant = q({ id: "m2clrA-1-1-v01", kind: "類題", originalId: "m2clrA-1-1" });
  assert.throws(() => checkImport(v2([variant])));
  assert.equal(checkImport(v2([variant]), { questions: [{ id: "m2clrA-1-1", kind: "原題", originalId: "m2clrA-1-1" }] }).rows.length, 1);
  assert.equal(checkImport(v2([q({ id: "m2clrA-1-1", kind: "原題", originalId: "m2clrA-1-1" }), variant])).rows.length, 2);
});
test("renderer escapes HTML and renders texlite1", () => {
  const html = render("<b>x</b> $\\frac{1}{2} + x^{2} \\le \\sqrt{3}$", "texlite1");
  assert.ok(!html.includes("<b>"));
  assert.ok(html.includes("mp-frac") && html.includes("mp-sqrt") && html.includes("<sup>2</sup>") && html.includes("≦"));
  assert.ok(!/\$|\\frac|\\sqrt/.test(html));
  assert.ok(!/\$|\\/.test(plain("$\\frac{a}{b} \\pm \\alpha$", "texlite1")));
});
test("renderer leaves non-math text untouched apart from escaping", () => {
  assert.equal(plain("5人を1列に並べる", undefined), "5人を1列に並べる");
});
test("v2 variant may cite its 原題 by reference only", () => {
  const variant = q({ id: "m2q-a", kind: "類題", originalId: "m2clrA-1-12(1)" });
  assert.throws(() => checkImport(v2([variant])));
  const payload = { ...v2([variant]), originals: [{ id: "m2clrA-1-12(1)", materialId: "m2-x", problemNumber: "12(1)" }] };
  assert.equal(checkImport(payload).rows[0].originalId, "m2clrA-1-12(1)");
  assert.throws(() => checkImport({ ...payload, originals: [{ id: "m2clrA-1-12(1)", materialId: "unknown" }] }));
  assert.throws(() => checkImport({ ...payload, originals: "x" }));
});

// ----- Ver.1.3 cloud-sync helpers -----
const S = require("../cloud-sync.js");
const pq = (i, over = {}) => ({ id: "t-" + String(i).padStart(4, "0"), materialId: "m-test", text: "試験用 " + i, choices: ["1", "2", "3", "4"], answer: 0, explanation: "e", published: true, sourceJson: "{}", ...over });
test("catalog: published only, chunked, sourceJson omitted, stable hash", () => {
  const qs = [...Array.from({ length: 450 }, (_, i) => pq(i)), pq(999, { published: false }), pq(1000, { materialId: "m-other" })];
  const docs = S.buildCatalog(qs);
  assert.deepEqual(docs.map(d => d.id), ["m-other--0", "m-test--0", "m-test--1", "m-test--2"]);
  assert.equal(docs.reduce((n, d) => n + d.data.count, 0), 451);
  assert.ok(docs.every(d => d.data.published === true && d.data.questions.every(q => !("sourceJson" in q))));
  assert.ok(docs.every(d => JSON.stringify(d.data).length < 1000000));
  assert.deepEqual(S.buildCatalog([...qs].reverse()).map(d => d.data.hash), docs.map(d => d.data.hash));
  const flat = S.catalogQuestions(docs.map(d => d.data));
  assert.equal(flat.length, 451);
  assert.ok(!flat.some(q => q.id === "t-0999"));
});
test("catalog changes: only changed chunks written, stale chunks removed", () => {
  const docs = S.buildCatalog([pq(1), pq(2)]);
  assert.deepEqual(S.catalogChanges(docs, { [docs[0].id]: docs[0].data.hash }), { write: [], remove: [] });
  const changed = S.buildCatalog([pq(1), pq(2, { text: "変更" })]);
  assert.equal(S.catalogChanges(changed, { [docs[0].id]: docs[0].data.hash, "old--3": "x" }).write.length, 1);
  assert.deepEqual(S.catalogChanges(changed, { "old--3": "x" }).remove, ["old--3"]);
});
test("attempt cache: timestamps survive storage, merge dedupes by id and sorts", () => {
  const ts = ms => ({ toMillis: () => ms });
  const stored = [{ id: "a", createdAt: ts(2000) }, { id: "b", createdAt: ts(1000) }].map(S.storeAttempt);
  assert.deepEqual(stored.map(a => a.createdAt), [2000, 1000]);
  const merged = S.mergeById(stored, [S.storeAttempt({ id: "a", createdAt: ts(2000) }), S.storeAttempt({ id: "c", createdAt: { seconds: 3, nanoseconds: 0 } })]);
  assert.deepEqual(merged.map(a => a.id), ["b", "a", "c"]);
  assert.equal(S.newestMillis(merged), 3000);
  assert.equal(S.reviveAttempt(merged[2]).createdAt.toMillis(), 3000);
});
test("catalog index: devices download only new or changed chunks", () => {
  const docs = S.buildCatalog(Array.from({ length: 450 }, (_, i) => pq(i)));
  const index = S.catalogIndex(docs);
  assert.equal(index.count, 450);
  assert.deepEqual(S.chunksToFetch(index, {}), docs.map(d => d.id));
  const cached = Object.fromEntries(docs.map(d => [d.id, { hash: d.data.hash, questions: d.data.questions }]));
  assert.deepEqual(S.chunksToFetch(index, cached), []);
  const changed = S.catalogIndex(S.buildCatalog(Array.from({ length: 450 }, (_, i) => pq(i, i === 300 ? { text: "変更" } : {}))));
  assert.deepEqual(S.chunksToFetch(changed, cached), ["m-test--1"]);
});
