// 共通テスト型の回答欄と3分類（合成データのみ。教材本文は使わない）
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const A = require("../answer-sheet.js"), F = require("../answer-format.js"), T = require("../answer-teacher.js"), data = require("../question-select.js");
const FA = require("../first-accuracy.js"), O = require("../attempt-outbox.js"), L = require("../learning-state.js");
const q = (choices, answer = 0, text = "次の値を求めよ。") => F.build({text, choices, answer});

test("the switches are off until the release", () => assert.deepEqual(A.CONFIG, {sheet: false, select: false}));

test("the shipped classes hold letters only", () => {
  let n = 0;
  for (const [id, m] of Object.entries(data)) {
    assert.match(id, /^[\w-]+$/); assert.match(m.h, /^[0-9a-f]{8}$/); assert.match(m.k, /^[csrCSR]+$/); assert.deepEqual(Object.keys(m).sort(), ["h", "k"]);
    n += m.k.length;
  }
  assert.ok(n > 50000);
  assert.ok(fs.statSync(path.join(__dirname, "../question-select.js")).size < 80000);
});

test("before marking, the sheet looks the same whatever the number is", () => {
  const face = n => { const s = q([`$x = ${n}$`, "$x = 7$", "$x = -4$", "$x = 25$"]); assert.ok(s.ok); return [s.lay, s.f, A.notesOf(s)]; };
  for (const n of ["0", "1", "-1", "12", "-35"]) assert.deepEqual(face(n), face("3"));
  assert.ok(A.notesOf({f: ["i"], notes: []}).includes("unit"));
  assert.ok(!A.notesOf({f: [["a", "b"]], notes: ["unit"]}).includes("unit"));
});

test("a material whose question list differs has no class and stays on choices", () => {
  const rows = ["b", "a", "c"].map(id => ({id, materialId: "m"})), look = A.index({m: {h: A.mark(["a", "b", "c"]), k: "CsR"}});
  assert.deepEqual(look(rows, rows[1]), {select: "CORE", sheet: true});
  assert.deepEqual(look(rows, rows[0]), {select: "STANDARD", sheet: false});
  assert.deepEqual(look(rows, rows[2]), {select: "RESERVE", sheet: true});
  const more = [...rows, {id: "d", materialId: "m"}, {id: "x", materialId: "other"}];
  for (const r of more) assert.deepEqual(look(more, r), {select: "", sheet: false});
  const swapped = [{id: "a", materialId: "m"}, {id: "b", materialId: "m"}, {id: "z", materialId: "m"}];
  assert.deepEqual(look(swapped, swapped[0]), {select: "", sheet: false});
});

test("CORE comes first, solved questions last, nothing is dropped", () => {
  const rows = "r1 c1 s1 c2 n1".split(" ").map(id => ({id})), trait = x => ({select: {r: "RESERVE", c: "CORE", s: "STANDARD"}[x.id[0]] || ""});
  assert.deepEqual(A.prioritize(rows, trait, new Set(["c1"])).map(x => x.id), ["c2", "s1", "n1", "r1", "c1"]);
});

test("marking: equal values, order, reduction, blanks and bad input", () => {
  const half = q(["$\\frac{3}{4}$", "$\\frac{4}{3}$", "$-\\frac{3}{4}$", "$\\frac{1}{4}$"]);
  const mark = (s, ...v) => { const r = F.judge(s, v); return [r.status, r.choice]; };
  assert.deepEqual(mark(half, "3", "4"), ["correct", 0]);
  assert.deepEqual(mark(half, "３", "４"), ["correct", 0]);
  assert.deepEqual(mark(half, "6", "8"), ["unsimplified", 0]);
  assert.deepEqual(mark(half, "4", "3"), ["wrong", 1]);
  assert.deepEqual(mark(half, "5", "9"), ["wrong", null]);
  assert.equal(F.judge(half, ["3", ""]).correct, null); assert.equal(F.judge(half, ["3", "x"]).status, "invalid");
  const roots = q(["$x=2,\\ 3$", "$x=-2,\\ -3$", "$x=1,\\ 6$", "$x=-1,\\ 6$"]);
  assert.equal(F.judge(roots, ["3", "2"]).status, "correct");
  assert.equal(q(["必要条件である", "十分条件である", "必要十分条件である", "どちらでもない"]).ok, false);
});

test("the sheet shows no answer before marking", () => {
  const s = q(["$-12\\sqrt{7}$", "$12\\sqrt{7}$", "$-7\\sqrt{12}$", "$84$"]);
  assert.doesNotMatch(s.lay, /12|7|-/);
  assert.equal((s.lay.match(/⟦/g) || []).length, 2); // 1つの数に1枠：桁数と符号は見えない
});

test("only the known math commands reach KaTeX", () => {
  assert.equal(A.fragment("\\frac{⟦0⟧}{⟦1⟧}", i => "H" + i), "\\frac{H0}{H1}");
  for (const bad of ["\\href{x}{y}", "\\htmlData{a=b}{c}", "\\def\\a{b}"]) assert.throws(() => A.fragment(bad, () => ""));
});

test("records: 4 means none of the choices, and sheets stay out of the first accuracy", () => {
  const answer = {id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", date: "2026-12-26", materialId: "m", questionId: "q", correct: false, selected: A.OTHER, answeredAt: 1, kind: "類題" + A.KIND, practiceMode: "normal"};
  const store = new Map(), box = O.open("u", {store: {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k)}, locks: null});
  assert.equal(box.add(answer), 1); assert.equal(box.rows()[0].selected, 4);
  const s = FA.individual();
  FA.addIndividual(s, "1", {...answer});
  FA.addIndividual(s, "2", {...answer, id: "bbbbbbbb-aaaa-4aaa-8aaa-aaaaaaaaaaaa", questionId: "q2", kind: "類題"});
  assert.equal(FA.individualReport(s).first, 1); assert.equal(FA.individualReport(s).total, 2);
  const kept = L.unpackRecent(L.packRecent([{...answer, createdAt: {toMillis: () => 2000}}]), "u")[0];
  assert.deepEqual([kept.selected, kept.correct, kept.kind], [4, false, "類題" + A.KIND]);
});

test("figures of the teacher's table", () => assert.deepEqual(T.tally("CcSrR"), {all: 5, sheet: 3, CORE: 2, STANDARD: 1, RESERVE: 2}));

// 2027-01-01 の本番読み取り専用予行（run 53079835420）で得た2教材の分類。
// 教材本文・問題順が変わる場合は再検証した分類と一緒に更新する。
test("the live Math II standard classification includes both reviewed materials", () => {
  for (const [id, h, length, sheet] of [
    ["m2-clearA-fukuso", "a348db0a", 1282, 1182],
    ["m2-clearA-shiki", "bee0a194", 839, 785],
  ]) {
    assert.equal(data[id].h, h);
    assert.equal(data[id].k.length, length);
    assert.equal((data[id].k.match(/[CSR]/g) || []).length, sheet);
  }
});
