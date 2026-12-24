// The static curriculum master: order, uniqueness, fallbacks, and that nothing stored is changed. Synthetic rows only.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
globalThis.MathPracticeQuestionCatalog = require("../question-catalog.js");
const C = require("../curriculum.js");
const row = (id, x = {}) => ({id, originalId:id, subject:"数学A", chapter:"場合の数", section:"", subunit:"", materialId:"m", published:true, ...x});
const place = q => { const n = C.classify(q); return [n.section, n.unit, n.form]; };

test("the master is well formed: six subjects in order, unique names, no mark assigned twice", () => {
  assert.deepEqual(C.master.problems, []);
  assert.deepEqual(C.subjects, ["数学Ⅰ", "数学A", "数学Ⅱ", "数学B", "数学Ⅲ", "数学C"]);
  assert.deepEqual(C.chapters("数学2"), ["式と証明", "複素数と方程式", "図形と方程式", "三角関数", "指数関数・対数関数", "微分法と積分法"]);
  for (const s of C.master.subjects.values()) for (const c of s.chapters) for (const sec of c.sections) {
    assert.ok(sec.units.length, c.name + " / " + sec.name);
    // An old name must lead to one place inside its chapter.
    for (const u of sec.units) assert.equal(new Set(u.forms.map(f => f.name)).size, u.forms.length);
  }
  const twice = C.parse("# 数学A\n## 確率 [X]\n### 節\n- 小\n* 甲 : A1~2\n* 乙 : A2\n* 乙 : A3").problems;
  assert.equal(twice.length, 2);
});

test("every mark of the master leads back to its own place", () => {
  let checked = 0;
  for (const s of C.master.subjects.values()) for (const [key, nodes] of s.keys) for (const n of nodes) {
    const [mark, raw = ""] = key.split("@"), at = mark.indexOf("=");
    const code = mark.match(/^([A-Z0-9]+-[A-Z]+)-([A-Z]{1,2}\d\d)$/);
    const q = at >= 0 ? row("x", {originalId:"", subunit:mark.slice(at + 1)}) : code ? row(`BBQX-${code[1]}-ADV-${code[2]}-0123456789`) : row("v", {originalId:mark});
    const got = C.classify({...q, subject:s.name, chapter:n.chapter.name, subunit:raw || q.subunit});
    assert.deepEqual([got.section, got.unit, got.form], [n.section.name, n.unit.name, n.form.name], s.name + " " + key);
    assert.deepEqual(got.order, [s.order, n.chapter.order, n.section.order, n.unit.order, n.form.order]);
    checked++;
  }
  assert.ok(checked > 1000, String(checked));
});

test("数学A and 数学Ⅱ materials get their detailed place; numbers-only variants share it", () => {
  assert.deepEqual(place(row("mA2-ba-16-1-01", {originalId:"A16(1)", section:"場合の数", subunit:"順列"})), ["順列", "円順列とじゅず順列", "円順列"]);
  assert.deepEqual(place(row("mA2-ba-16-2-01", {originalId:"A16(2)", section:"場合の数", subunit:"順列"})), ["順列", "円順列とじゅず順列", "玉を円形に並べる順列"]);
  // Legacy IDs, and a chapter name the master does not have: classified inside, the chapter itself is kept by the screens.
  assert.deepEqual(place(row("qs035-42(1)-7", {originalId:"42(1)", chapter:"場合の数と確率", subunit:"独立な試行と確率"})), ["独立な試行と確率", "反復試行の確率", "ちょうど r 回起こる確率"]);
  const m2 = o => row(o + "-v1", {originalId:o, subject:"数学Ⅱ", chapter:"式と証明", section:"式と計算", subunit:"3次式の展開と因数分解"});
  assert.deepEqual(place(m2("m2clrA-1-3(1)")), place(m2("m2clrA-1-3(2)")));
  assert.notDeepEqual(place(m2("m2clrA-1-3(1)")), place(m2("m2clrA-1-3(4)")));
});

test("levels share sections and units", () => {
  const level = l => place(row(`BBQX-MA-PROB-${l}-P06-0123456789`, {subunit:"順列"})).slice(0, 2);
  assert.deepEqual(level("BASIC"), level("ADV"));
});

test("unknown rows are kept: by unit name, by section name, by chapter, and last of all without a subject", () => {
  assert.deepEqual(place(row("new-1", {section:"場合の数", subunit:"重複順列"})), ["順列", "重複順列", C.OTHER]);
  assert.deepEqual(place(row("new-2", {section:"順列", subunit:"新しい小単元"})), ["順列", "新しい小単元", C.OTHER]);
  assert.deepEqual(place(row("new-3", {section:"新しい節", subunit:"新しい小単元"})), ["新しい節", "新しい小単元", C.OTHER]);
  assert.deepEqual(place(row("new-4", {subject:"別の科目", chapter:"章"})), ["未分類", "未分類", C.OTHER]);
  const rows = [row("z", {section:"新しい節"}), row("a", {originalId:"A20(1)"}), row("b", {originalId:"A1(1)"}), row("c", {subject:"別の科目"})];
  assert.deepEqual(C.sorted(rows).map(q => q.id), ["b", "a", "z", "c"]);
});

test("a tree holds every row exactly once, in textbook order, and changes no row", () => {
  const rows = [];
  for (let n = 55; n >= 1; n--) for (let v = 0; v < 3; v++) rows.push(Object.freeze(row(`mA2-${n}-${v}`, {originalId:n === 16 ? "A16(1)" : "A" + n, chapter:n < 27 ? "場合の数" : "確率"})));
  rows.push(Object.freeze(row("odd", {section:"どこにもない節"})));
  const before = JSON.stringify(rows), tree = C.tree(rows.filter(q => q.chapter === "場合の数"));
  assert.deepEqual(tree.map(s => s.name), ["集合の要素の個数", "場合の数", "順列", "組合せ", "どこにもない節"]);
  const ids = tree.flatMap(s => s.children.flatMap(u => u.children.flatMap(f => f.rows.map(q => q.id))));
  assert.equal(ids.length, rows.filter(q => q.chapter === "場合の数").length);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(tree.reduce((n, s) => n + s.count, 0), ids.length);
  assert.equal(JSON.stringify(rows), before);
});

test("classification does not touch what saved settings and learning records are keyed by", () => {
  const src = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
  assert.ok(!/firestore|\.get\(\)|onSnapshot|fetch\(/.test(src("curriculum.js")), "the master is static");
  for (const file of ["weekly-challenge.js", "learning-state.js", "attempt-outbox.js", "question-catalog.js", "class-records.js"]) assert.ok(!src(file).includes("MathPracticeCurriculum"), file);
  const html = src("index.html");
  assert.ok(html.indexOf("question-catalog.js") < html.indexOf("curriculum.js") && html.indexOf("curriculum.js") < html.indexOf('"app.js'));
});

test("5min Review filters by the 節・小単元 of the master and still reaches every question once", () => {
  globalThis.MathPracticeCurriculum = C;
  const core = require("../review-studio-core.js");
  try {
    const old = {section:"場合の数", subunit:"順列"}; // one registered unit, several 小単元 in the master
    const rows = C.sorted([row("p1", {...old, originalId:"A16(1)"}), row("p2", {...old, originalId:"A11(1)"}), row("p3", {...old, originalId:"A11(2)"}), row("p4", {section:"新しい節", subunit:"新しい小単元"}),
      row("p5", {chapter:"場合の数と確率", section:"確率", subunit:"独立な試行と確率", originalId:"42(1)"}), row("p6", {chapter:"", section:"", subunit:""})]);
    const tree = core.outline(rows), found = [];
    for (const c of tree) for (const s of c.sections) for (const u of s.subunits) {
      const hit = core.filterBank(rows, {chapter:c.name, section:s.name, subunit:u.name});
      assert.equal(hit.length, u.count, [c.name, s.name, u.name].join(" / ")); found.push(...hit.map(q => q.id));
    }
    assert.deepEqual(found.sort(), rows.map(q => q.id).sort());
    assert.ok(tree.some(c => c.name === "場合の数と確率"), "the material's own chapter name is kept");
    assert.deepEqual(core.filterBank(rows, {section:"順列", subunit:"円順列とじゅず順列"}).map(q => q.id), ["p1"]);
    assert.deepEqual(core.placeOfUnit(rows, {chapter:"場合の数", ...old}), {chapter:"場合の数", section:"順列", subunit:"順列の計算"});
    assert.deepEqual(core.placeOfUnit(rows, {chapter:"ない章"}), {});
  } finally { delete globalThis.MathPracticeCurriculum; }
});
