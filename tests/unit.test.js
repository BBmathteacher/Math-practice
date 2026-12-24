// Node unit tests (no dependencies): node --test tests/
const test = require("node:test"), assert = require("node:assert");
const { checkImport } = require("../import-check.js");
require("../math-render.js");
const { render, plain } = globalThis.MathPracticeMath;

const cls = { subject: "数学Ⅱ", chapter: "式と証明", section: "式と計算", subunit: "整式の除法" };
const q = (over = {}) => ({ id: "m2q-a", originalId: null, kind: "演習", text: "$x^2$", choices: ["$1$", "$2$", "$3$", "$4$"], answer: 1, explanation: "e", classification: cls, materialId: "m2-x", mathFormat: "texlite1", source: { system: "generator" }, ...over });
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
  assert.equal(out.rows[0].sourceJson, JSON.stringify({ system: "generator" }));
  assert.deepEqual(out.materials[0], { id: "m2-x", title: "式と証明（数学Ⅱ）", unit: "数学Ⅱ", subject: "数学Ⅱ", chapter: "式と証明" });
});
test("v2 keeps 初級・標準・上級 on the material, so nothing has to be set after the import", () => {
  const load = (m, over = {}) => checkImport(v2([q(over)], [{ id: "m2-x", title: "式と証明（数学Ⅱ）", subject: "数学Ⅱ", chapter: "式と証明", ...m }]));
  for (const level of ["beginner", "standard", "advanced"]) assert.equal(load({ level }).materials[0].level, level);
  assert.equal(load({ level: "advanced" }, { level: "advanced" }).rows[0].level, "advanced");
  // Older packages say it only in the title; without any mark the field stays absent (標準編 in the app, as before).
  assert.equal(load({ title: "数学Ⅱ 式と証明（類題・初級）" }).materials[0].level, "beginner");
  assert.equal(load({ title: "数学Ⅱ 式と証明（上級）", level: "advanced" }).materials[0].level, "advanced");
  assert.ok(!("level" in load({}).materials[0]));
  assert.equal(load({ title: "標準偏差（上級）" }).materials[0].level, "advanced");
  for (const bad of ["上級", "expert", "", null, 3]) assert.throws(() => load({ level: bad }), /難易度が不正/);
  assert.throws(() => load({ title: "式と証明（初級）", level: "advanced" }), /一致しません/);
  assert.throws(() => load({ title: "式と証明（初級・上級）" }), /一致しません/);
  assert.throws(() => load({ level: "advanced" }, { level: "beginner" }), /難易度が違う/);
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

test("explanation preserves line order, emphasis, safe text and nested equations", () => {
  const html = require("../math-render.js").explanation("方針：展開\n\n途中式：$\\frac{x^2}{\\sqrt{3}}$\n答え：<script>不可</script>", "texlite1");
  assert.match(html, /<b>方針：<\/b>展開/);
  assert.match(html, /explanation-break/);
  assert.match(html, /<b>途中式：<\/b>.*mp-frac.*<sup>2<\/sup>.*mp-sqrt/);
  assert.match(html, /&lt;script&gt;不可&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
