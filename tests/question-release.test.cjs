// Release pipeline: approval gate, ID preservation, duplicate exclusion, integrity and zero-question refusal.
const assert = require("node:assert/strict");
const test = require("node:test");
const { buildRelease, build } = require("../question-bank-build.cjs");
const { verify } = require("../question-bank-verify.cjs");
const { inventory, approval, question } = require("./fixtures/synthetic-bank.cjs");

const UNITS = [
  ["数学A", "matA", "場合の数と確率", "場合の数", "順列", 4],
  ["数学A", "matA", "場合の数と確率", "確率", "条件付き確率", 3],
  ["数学Ⅱ", "mat2", "式と証明", "式と計算", "整式の除法", 3],
];
const keyOf = unit => unit.slice(0, 5);

function fixture() {
  const { rows, ledger } = inventory(UNITS);
  // Held back: failed, unverified, approval of another snapshot, a missing quality check, a duplicate pair.
  const failed = question("bad1", "数学A", "matA", "場合の数と確率", "場合の数", "順列");
  const unverified = question("unv1", "数学A", "matA", "場合の数と確率", "場合の数", "順列");
  const stale = question("stale1", "数学A", "matA", "場合の数と確率", "場合の数", "順列");
  const partial = question("part1", "数学A", "matA", "場合の数と確率", "場合の数", "順列");
  const dupA = question("dup1", "数学Ⅱ", "mat2", "式と証明", "式と計算", "整式の除法");
  const dupB = { ...dupA, id: "dup2" };
  const standalone = question("ex1", "数学Ⅱ", "mat2", "式と証明", "式と計算", "整式の除法", { kind: "演習", originalId: null });
  rows.push(failed, unverified, stale, partial, dupA, dupB, standalone);
  const partialRecord = approval(partial);
  delete partialRecord.quality.checks.rendering;
  ledger.push(approval(failed, { verification: "fail" }), approval(stale, { snapshotHash: "0".repeat(64) }),
    partialRecord, approval(dupA), approval(dupB), approval(standalone));
  return { rows, ledger };
}

test("only verified, teacher-approved, non-duplicate variants and standalone exercises are released", async () => {
  const { rows, ledger } = fixture();
  const result = buildRelease(rows, ledger, UNITS.map(keyOf), "2026.12.14-1");
  const check = await verify(result.files);
  assert.deepEqual(check.problems, []);
  assert.equal(check.total, 11);
  assert.equal(result.report.released, 11);
  assert.equal(result.report.withheld.duplicateIds, 2);
  const delivered = new Set(Object.entries(result.files).filter(([n]) => /^[a-f0-9]{64}\.json$/.test(n))
    .flatMap(([, body]) => JSON.parse(body).map(q => q.id)));
  for (const id of ["bad1", "unv1", "stale1", "part1", "dup1", "dup2", "orig-順列"]) assert.ok(!delivered.has(id), id);
  assert.ok(delivered.has("ex1") && delivered.has("v1"));
  // IDs and original references are carried through unchanged.
  const v1 = Object.values(result.files).flatMap(body => { try { return JSON.parse(body); } catch { return []; } })
    .find(q => q && q.id === "v1");
  assert.equal(v1.originalId, "O-順列");
  assert.equal(result.manifest.subjects.length, 2);
  assert.ok(Buffer.byteLength(result.files["manifest.json"]) < 600, "root stays small");
});

test("the same input always produces the same release (stable hashes for caching and rollback)", () => {
  const { rows, ledger } = fixture();
  const a = buildRelease(rows, ledger, UNITS.map(keyOf), "r1");
  const b = buildRelease([...rows].reverse(), [...ledger].reverse(), UNITS.map(keyOf).reverse(), "r1");
  assert.deepEqual(Object.keys(a.files).sort(), Object.keys(b.files).sort());
});

test("missing, corrupted, miscounted and orphaned files are detected", async () => {
  const { rows, ledger } = fixture();
  const { files } = buildRelease(rows, ledger, UNITS.map(keyOf), "r1");
  const unit = Object.keys(files).find(n => /^[a-f0-9]{64}\.json$/.test(n));
  const page = Object.keys(files).find(n => n.startsWith("index/"));
  const without = name => Object.fromEntries(Object.entries(files).filter(([n]) => n !== name));
  await assert.rejects(verify(without(unit)), /unavailable/);
  await assert.rejects(verify(without(page)), /unavailable/);
  await assert.rejects(verify({ ...files, [unit]: files[unit].replace("合成", "改変") }), /hash mismatch/);
  const root = JSON.parse(files["manifest.json"]);
  assert.match((await verify({ ...files, "manifest.json": JSON.stringify({ ...root, count: root.count + 1 }) })).problems.join(), /root count/);
  assert.match((await verify({ ...files, ["a".repeat(64) + ".json"]: "[]" })).problems.join(), /orphaned/);
  assert.match((await verify(files, { expect: 99 })).problems.join(), /expected 99/);
  assert.match((await verify({ ...files, "notes.txt": "x" })).problems.join(), /unexpected file/);
});

test("a release with no questions, an unknown unit or a duplicate ID across units is refused", () => {
  const { rows, ledger } = fixture();
  assert.throws(() => buildRelease(rows, ledger, [], "r1"), /selected unit keys/);
  assert.throws(() => buildRelease(rows, ledger, [["数学A", "matA", "x", "y", "z"]], "r1"), /no eligible approved/);
  assert.throws(() => buildRelease(rows, [], UNITS.map(keyOf), "r1"), /no eligible approved/);
  assert.throws(() => buildRelease(rows, ledger, UNITS.map(keyOf), "bad version!"), /release version/);
  const twice = [...rows, { ...rows.find(r => r.id === "v1") }];
  assert.throws(() => build(twice.map(r => ({ ...r, published: true })), ["v1"]), /Duplicate exported/);
});
