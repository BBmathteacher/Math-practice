const assert = require("node:assert/strict"), test = require("node:test"), fs = require("node:fs"), path = require("node:path");
const {opened, bill, total} = require("./read-billing.cjs");
test("reads are the returned documents plus the documents the Rules open", () => {
  assert.deepEqual(bill({op: "query", path: "mathPracticeMaterials", docs: 66}), {docs: 66, rules: 2});
  assert.deepEqual(bill({op: "query", path: "mathPracticeAttempts", docs: 0}), {docs: 1, rules: 2}, "an empty query is one read");
  assert.deepEqual(bill({op: "get", path: "mpAccess/me", docs: 1, own: true}), {docs: 1, rules: 0});
  assert.deepEqual(bill({op: "get", path: "mpWeeklyClaims/x", docs: 1}), {docs: 1, rules: 3});
  assert.deepEqual(bill({op: "listen", path: "mpClasses/c/weeklyEvents/e/boards/all/scores", docs: 21}), {docs: 21, rules: 4});
  assert.deepEqual(bill({op: "change", path: "mpClasses/c/weeklyEvents/e/boards/all/scores", docs: 1}), {docs: 1, rules: 0});
  // A document used by both writes of a batch counts once.
  assert.deepEqual(bill({op: "write", paths: ["mpWeeklyClaims/x", "mpClasses/c/weeklyEvents/e/boards/all/scores/r"]}), {docs: 0, rules: 6});
  assert.equal(total([{op: "get", path: "mpCatalog/current", docs: 1}, {op: "write", paths: ["mathPracticeAttempts/a"]}]).reads, 5);
});
test("the table still matches the Rules it was taken from", () => {
  const rules = fs.readFileSync(path.join(__dirname, "../../firestore.math-practice.rules"), "utf8");
  assert.match(rules, /match \/mpWeeklyClaims[\s\S]{0,900}allow get: if weeklyEnabled\(\) && student\(\)/);
  assert.match(rules, /match \/boards[\s\S]{0,500}allow list: if weeklyEnabled\(\) && request\.query\.limit <= 60 && activeClass/);
  assert.match(rules, /match \/mpSettings\/access \{\s*allow get: if signedIn\(\);/);
  assert.equal(opened("mpCatalogPages/h", false).length, 2);
});
