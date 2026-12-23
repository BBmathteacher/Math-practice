// The one-document list of published materials: used only while it is right, corrected by staff.
const assert = require("node:assert/strict");
const test = require("node:test");
const index = require("../material-index.js");

const DAY = 86400000, NOW = 1.8e12;
const materials = [
  {id: "a", title: "教材A", subject: "数学A", published: true, level: "beginner", updatedAt: new Date(), dailyChallenge: {units: ["順列"], count: 5, enabled: true}},
  {id: "b", title: "下書き", subject: "数学A", published: false},
  {id: index.ID, title: "控え", published: true, index: true}];

test("only published materials are listed, without server timestamps", () => {
  const doc = index.build(materials, "r1", NOW);
  assert.deepEqual(Object.keys(doc.items), ["a"]);
  assert.equal(doc.published, true);
  const [m] = index.read(doc, "r1", NOW);
  assert.deepEqual(m, {id: "a", title: "教材A", subject: "数学A", published: true, level: "beginner", dailyChallenge: {units: ["順列"], count: 5, enabled: true}});
});

test("another release, an old copy or a damaged one is not used", () => {
  const doc = index.build(materials, "r1", NOW);
  assert.equal(index.read(doc, "r2", NOW), null);
  assert.equal(index.read(doc, null, NOW), null);
  assert.equal(index.read(doc, "r1", NOW + 2 * DAY), null);
  assert.equal(index.read(null, "r1", NOW), null);
  assert.equal(index.read({items: doc.items}, "r1", NOW), null);
  // Withdrawn between two staff sign-ins (the item is removed in the same write) or half-written: never shown.
  assert.deepEqual(index.read({...doc, items: {a: {title: "x", published: false}, c: {published: true}}}, "r1", NOW), []);
});

test("staff write only when the list differs, belongs to another release or is half a day old", () => {
  const doc = index.build(materials, "r1", NOW);
  assert.equal(index.repair(doc, materials, "r1", NOW + 1000), null);
  assert.ok(index.repair(doc, materials, "r1", NOW + DAY / 2 + 1));
  assert.ok(index.repair(doc, materials, "r2", NOW));
  assert.ok(index.repair(undefined, materials, "r1", NOW));
  assert.ok(index.repair(doc, [{...materials[0], title: "改題"}], "r1", NOW));
  assert.deepEqual(Object.keys(index.repair(doc, materials.map(m => ({...m, published: false})), "r1", NOW).items), []);
  assert.equal(index.repair(undefined, materials, null, NOW), null, "nothing is published yet");
});
