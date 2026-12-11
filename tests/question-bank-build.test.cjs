const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { build, buildDelivery } = require("../question-bank-build.cjs");

const variant = (id, extra = {}) => ({
  id, materialId: "drill", subject: "数学Ⅱ", chapter: "式と証明", section: "式と計算",
  subunit: "整式の除法", kind: "類題", published: true, originalId: "1",
  text: "$x^2$", choices: ["$1$", "$2$", "$3$", "$4$"], answer: 0, mathFormat: "texlite1",
  sourceJson: "private source", ...extra,
});

test("public output contains exactly the approved IDs, by unit, with stable content hashes", () => {
  const rows = [
    variant("v3", { subunit: "展開" }), variant("v2"), variant("v1"),
    variant("original", { kind: "原題" }), variant("unapproved"),
  ];
  const approved = ["v3", "v1", "v2"];
  const result = build(rows, approved);
  assert.deepEqual(result, build([...rows].reverse(), [...approved].reverse()));
  assert.equal(result.manifest.count, 3);
  assert.equal(result.manifest.units.length, 2);
  const output = result.manifest.units.flatMap(unit => {
    const body = result.files[unit.file];
    assert.equal(unit.sha256, crypto.createHash("sha256").update(body).digest("hex"));
    assert.equal(unit.file, unit.sha256 + ".json");
    const questions = JSON.parse(body);
    assert.equal(questions.length, unit.count);
    assert.ok(questions.every(q => q.subunit === unit.key[4]));
    return questions;
  });
  assert.deepEqual(output.map(q => q.id).sort(), [...approved].sort());
  assert.ok(output.every(q => q.mathFormat === "texlite1" && !Object.hasOwn(q, "sourceJson")));
});

test("missing, duplicated, unpublished, original, and malformed approvals fail the build", () => {
  assert.throws(() => build([variant("v1")]), /approved question IDs/);
  assert.throws(() => build([variant("v1")], ["v1", "missing"]), /missing from export/);
  assert.throws(() => build([variant("v1")], ["v1", "v1"]), /Duplicate approved/);
  assert.throws(() => build([variant("v1"), variant("v1")], ["v1"]), /Duplicate exported/);
  assert.throws(() => build([variant("v1", { published: false })], ["v1"]), /Ineligible/);
  assert.throws(() => build([variant("v1", { kind: "原題" })], ["v1"]), /Ineligible/);
  assert.throws(() => build([variant("v1", { choices: [{ private: true }, "a", "b", "c"] })], ["v1"]), /Invalid/);
});

test("approved delivery packages can release selected variants and standalone exercises", () => {
  const classification = { subject: "数学Ⅱ", chapter: "式と証明", section: "式と計算", subunit: "整式の除法" };
  const delivery = {
    schemaVersion: 2,
    materials: [{ id: "drill", title: "Drill", subject: "数学Ⅱ" }],
    originals: [{ id: "1", materialId: "drill" }],
    questions: [
      { ...variant("v1"), classification },
      { ...variant("e1", { kind: "演習", originalId: null }), classification },
      { ...variant("held"), classification },
    ],
  };
  const output = Object.values(buildDelivery(delivery, ["e1", "v1"]).files).flatMap(JSON.parse);
  assert.deepEqual(output.map(q => q.id).sort(), ["e1", "v1"]);
  assert.deepEqual(output.map(q => q.kind).sort(), ["演習", "類題"]);
  assert.equal(output.find(q => q.id === "v1").originalId, "1");
  assert.ok(output.every(q => !Object.hasOwn(q, "sourceJson")));
});
