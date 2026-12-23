// 共通カリキュラム分類マスタ: structure, textbook order and the rules that place a question. Synthetic metadata only.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const C = require("../curriculum.js"), {recall} = require("../curriculum-picker.js");
const q = (subject, chapter, id, more = {}) => ({id, subject, chapter, section: "", subunit: "", originalId: null, kind: "類題", ...more});
const at = p => [p.section, p.unit, p.form];

test("six subjects, five levels, no duplicate name or key", () => {
  assert.deepEqual(C.problems, []);
  assert.equal(C.subjects.length, 6);
  for (const s of C.master) for (const c of s.chapters) for (const sec of c.sections) {
    assert.ok(sec.units.length, c.name + "/" + sec.name);
    for (const u of sec.units) { assert.ok(u.forms.length, u.name); for (const f of u.forms) assert.ok(f.keys.length, u.name + "/" + f.name); }
  }
});
test("chapters are the registered ones, in textbook order", () => {
  assert.deepEqual(C.chapters("数学Ⅰ"), ["数と式", "集合と命題", "二次関数", "図形と計量", "データの分析"]);
  assert.deepEqual(C.chapters("数学A"), ["場合の数", "確率", "図形の性質", "数学と人間の活動"]);
  assert.deepEqual(C.chapters("数学Ⅱ"), ["式と証明", "複素数と方程式", "図形と方程式", "三角関数", "指数関数・対数関数", "微分法と積分法"]);
  assert.deepEqual(C.chapters("数学B"), ["数列", "統計的な推測", "数学と社会生活"]);
  assert.deepEqual(C.chapters("数学Ⅲ"), ["関数と極限", "微分法", "積分法"]);
  assert.deepEqual(C.chapters("数学C"), ["ベクトル", "平面上の曲線と複素数平面", "数学的な表現の工夫"]);
  assert.deepEqual(C.sortChapters("数学A", ["新しい章", "確率", "場合の数", "確率"]), ["場合の数", "確率", "新しい章"]);
});
test("every key in the master leads back to its own line", () => {
  let n = 0;
  for (const s of C.master) for (const c of s.chapters) for (const sec of c.sections) for (const u of sec.units) for (const f of u.forms) for (const [t, v] of f.keys) {
    const rows = t === "o" ? v.split(" ").map(o => q(s.name, c.name, "x-1", {originalId: o}))
      : t === "r" ? [q(s.name, c.name, "x-1", {subunit: v})]
      : t === "s" ? [q(s.name, c.name, "x-1", {section: v.split("|")[0], subunit: v.split("|")[1]})]
      : t === "b" ? [q(s.name, c.name, "BBQX-" + v.split("|")[0] + "-zz".replace("zz", "fffff00000"), {subunit: v.split("|")[1] || ""})]
      : t === "i" ? v.split(":")[1].split(",").map(h => q(s.name, c.name, "BBQX-" + v.split(":")[0] + "-" + h + "00000"))
      : [q(s.name, c.name, "m2q-" + v + "-0123456789ab")];
    for (const row of rows) { const p = C.place(row); assert.deepEqual([p.chapter, ...at(p)], [c.name, sec.name, u.name, f.name], t + ":" + v); assert.ok(p.known); n++; }
  }
  assert.ok(n > 1500, String(n));
});
test("numeric variants of one original share one place, whatever the ID, material or level", () => {
  const f = C.master.find(s => s.name === "数学A").chapters[1].sections[0].units[0].forms.find(x => x.keys.some(k => k[0] === "o"));
  const o = f.keys.find(k => k[0] === "o")[1].split(" ")[0];
  const places = ["a-1", "a-2", "zz-9"].map((id, i) => at(C.place(q("数学A", "確率", id, {originalId: o, materialId: "m" + i, subunit: "名称" + i}))).join("/"));
  assert.equal(new Set(places).size, 1);
});
test("a question the master does not know stays selectable, after the known ones, under its registered names", () => {
  const rows = [q("数学Ⅱ", "式と証明", "n1", {section: "新しい節", subunit: "新しい小単元"}), q("数学Ⅱ", "式と証明", "n2"), q("数学Ⅱ", "新しい章", "n3", {subunit: "x"}),
    q("物理", "力学", "n4", {section: "節", subunit: "x"}), q("数学A", "確率", "n5", {subunit: "条件付き確率"})];
  assert.deepEqual(rows.map(x => at(C.place(x)).slice(0, 2)), [["新しい節", "新しい小単元"], ["未分類", "未分類"], ["未分類", "x"], ["節", "x"], ["条件付き確率", "条件付き確率"]]);
  assert.ok(rows.every(x => !C.place(x).known));
  const count = t => t.reduce((n, g) => n + (g.children.length ? count(g.children) : g.rows.length), 0);
  assert.equal(count(C.tree(rows)), rows.length);
  assert.equal(C.tree(rows.slice(0, 2).concat(q("数学Ⅱ", "式と証明", "k", {subunit: "恒等式"})), {from: 1})[0].children[0].name, "恒等式");
});
test("the order never depends on the order or the IDs of the questions", () => {
  const rows = [];
  for (const s of C.master) for (const c of s.chapters) for (const sec of c.sections) for (const u of sec.units) rows.push(q(s.name, c.name, "r" + rows.length, {subunit: u.name}));
  const names = list => JSON.stringify(C.tree(list).map(function f(g) { return [g.name, g.children.map(f)]; }));
  for (const s of C.subjects) {
    const own = rows.filter(r => r.subject === s);
    assert.equal(names([...own].reverse()), names(own));
    assert.deepEqual(C.tree(own).map(g => g.name), C.chapters(s).filter(c => own.some(r => r.chapter === c)));
  }
});
test("registered unit names of saved ranges keep their spelling and count, in textbook order", () => {
  const rows = ["条件付き確率", "確率の基本性質", "条件付き確率", "期待値"].map((u, i) => q("数学A", "確率", "x" + i, {subunit: u}));
  assert.deepEqual(C.labels(rows).map(x => [x.key, x.count]), [["確率の基本性質", 1], ["条件付き確率", 2], ["期待値", 1]]);
});
test("a remembered choice carries over to 出題形式 of another level", () => {
  const keep = recall([[["節1", "単元1", "形式1"], true], [["節1", "単元1", "形式2"], true], [["節1", "単元2", "形式3"], false]], true);
  assert.equal(keep(["節1", "単元2", "形式3"]), false);
  assert.equal(keep(["節1", "単元1", "別の形式"]), true);  // its 小単元 was chosen as a whole
  assert.equal(keep(["節1", "単元3", "形式"]), false);      // its 節 was chosen in part
  assert.equal(keep(["節2", "単元", "形式"]), false);       // the chapter was chosen in part
  assert.equal(recall(null, true)(["x"]), true);
});
test("the master holds names and references only, and the new files are loaded before the app", () => {
  const text = fs.readFileSync(path.join(__dirname, "../curriculum-master.js"), "utf8"), html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.doesNotMatch(text, /\\frac|\\int|\$[^{]|answer|explanation|@.*\./);
  const order = ["question-catalog.js", "curriculum-master.js", "curriculum.js", "curriculum-picker.js", "app.js", "review-studio-core.js"].map(f => html.indexOf('src="' + f));
  assert.deepEqual([...order].sort((a, b) => a - b), order); assert.ok(order[0] > 0);
  for (const f of ["curriculum.js", "curriculum-picker.js"]) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), /\.collection\(|\.get\(\)|fetch\(/);
});
