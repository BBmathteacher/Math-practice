// 成長オブジェクトのつなぎ役（growth/orb.js）。図形の段階・王冠・色・演出の選び方を、レベルの境目で確かめる（画面なし）
const test = require("node:test"), assert = require("node:assert/strict"); require("../growth/evolution-data.js");
const O = require("../growth/orb.js"), D = globalThis.MathEvolutionData;
test("図形は5レベルごとに変わり、王冠は今までの 30・50・70・100 のまま", () => {
  assert.equal(D.STAGES.length, 21); for (const s of D.STAGES) { assert.equal(O.config(s.minLevel).stageId, s.id); assert.equal(O.config(s.maxLevel).stageId, s.id); assert(s.variants.some(v => v.id === O.config(s.minLevel).variantId)); }
  for (const [lv, crown] of [[1, 0], [29, 0], [30, 30], [49, 30], [50, 50], [69, 50], [70, 70], [99, 70], [100, 100], [120, 100]]) assert.equal(O.config(lv).crownLevel, crown, "Lv." + lv);
  assert.equal(O.config(29).dualEnabled, false); assert.equal(O.config(30).dualEnabled, true);
  for (const [c, want] of [["blue", "sapphire"], ["green", "emerald"], ["purple", "amethyst"], ["gold", "royal_gold"], ["unknown", "sapphire"]]) { assert.equal(O.config(1, c).mainColorId, want); assert.equal(D.getColor(want).id, want); }
  assert.deepEqual(O.figure(21), {index: 5, of: 21, name: "単結晶正八面体", from: 20}); assert.equal(new Set(D.STAGES.map(s => O.figure(s.minLevel).name)).size >= 20, true);
});
test("演出は、ほんとうに上がった時だけ1つ。見本の値は使わない", () => {
  assert.equal(O.plan(5, 5), null); assert.equal(O.plan(6, 5), null); assert.equal(O.plan(100, 101), null);
  for (const [a, b, kind] of [[1, 2, "levelup"], [4, 5, "evolve"], [3, 12, "evolve"], [29, 30, "crown"], [49, 50, "crown"], [69, 70, "crown"], [99, 100, "lv100"]]) { const p = O.plan(a, b, {color: "green"}); assert.equal(p.kind, kind, a + "→" + b); assert.equal(p.before.stageId, O.config(a).stageId); assert.equal(p.after.stageId, O.config(b).stageId); assert.equal(p.after.mainColorId, "emerald"); assert.match(p.title + p.detail, new RegExp("Lv\\." + b + " ")); }
  assert.match(O.plan(49, 50).title, /銀の王冠/); assert.match(O.plan(19, 20, {opened: ["Math Lens"]}).detail, /「Math Lens」が使えるように/);
});
