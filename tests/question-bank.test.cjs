const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const test = require("node:test");
const { audit } = require("../question-bank-audit.cjs");
const { build } = require("../question-bank-build.cjs");
const { create } = require("../question-bank.js");

const base = new URL("https://example.test/question-bank/");
const row = (id, subunit, extra = {}) => ({
  id, subunit, materialId: "drill", subject: "数学A", chapter: "場合の数と確率",
  section: "場合の数", originalId: "ref-1", text: "Fixture question",
  choices: ["a", "b", "c", "d"], answer: 2, kind: "類題", published: true, ...extra,
});
const rows = [row("v1", "順列"), row("v2", "順列"), row("e1", "組合せ", { kind: "演習", originalId: null })];
const bundle = questions => build(questions, questions.map(q => q.id));

function fixture(initial) {
  const persisted = new Map();
  const calls = [];
  const cache = {
    async match(url) { return persisted.get(url)?.clone(); },
    async put(url, response) { persisted.set(url, response.clone()); },
    async delete(url) { return persisted.delete(url); },
  };
  let current = initial;
  let unavailable = false;
  const fetcher = async url => {
    const file = url.pathname.split("/").at(-1);
    calls.push(file);
    const body = file === "manifest.json" ? JSON.stringify(current.manifest) : current.files[file];
    return unavailable && file !== "manifest.json" ? new Response(null, { status: 503 }) : new Response(body, { status: body ? 200 : 404 });
  };
  return {
    calls,
    client: () => create(base, { fetcher, caches: { open: async () => cache }, subtle: webcrypto.subtle }),
    replace: next => { current = next; },
    setUnavailable: value => { unavailable = value; },
  };
}

test("catalog only at login, one download per unit, persistent reuse, updated unit only", async () => {
  const initial = bundle(rows);
  const transport = fixture(initial);
  const first = transport.client();
  const metadata = await first.open();
  assert.deepEqual(transport.calls, ["manifest.json"]);
  assert.ok(metadata.every(q => !("text" in q) && !("answer" in q)));
  const permutations = initial.manifest.units.find(u => u.key[4] === "順列").file;
  const combinations = initial.manifest.units.find(u => u.key[4] === "組合せ").file;
  assert.deepEqual(await first.questions(["v2", "v1"]), [rows[1], rows[0]]);
  await first.questions(["v1"]);
  assert.deepEqual(transport.calls, ["manifest.json", permutations]);
  await first.questions(["e1"]);
  assert.deepEqual(transport.calls, ["manifest.json", permutations, combinations]);

  const updated = bundle([{ ...rows[0], text: "Changed" }, ...rows.slice(1)]);
  transport.replace(updated);
  const second = transport.client();
  await second.open();
  await second.questions(["e1"]);
  assert.equal(transport.calls.length, 4);
  assert.equal((await second.questions(["v1"]))[0].text, "Changed");
  assert.equal(transport.calls.length, 5);
  assert.notEqual(transport.calls.at(-1), permutations);
});

test("failed and corrupt payloads fail closed and can be retried", async () => {
  const valid = bundle(rows);
  const transport = fixture(valid);
  const bank = transport.client();
  await bank.open();
  transport.setUnavailable(true);
  await assert.rejects(bank.questions(["v1"]), /unavailable/);
  transport.setUnavailable(false);
  const file = transport.calls.at(-1);
  transport.replace({ ...valid, files: { ...valid.files, [file]: "[]" } });
  await assert.rejects(bank.questions(["v1"]), /hash mismatch/);
  transport.replace(valid);
  assert.equal((await bank.questions(["v1"]))[0].originalId, "ref-1");
  await assert.rejects(bank.questions(["missing"]), /missing from catalog/);
});

test("inventory compares exact IDs and distinguishes publication, verification and approval", () => {
  const original = row("original", "順列", { kind: "原題" });
  const counts = audit([...rows, original], [
    { id: "v1", verification: "pass", approved: false },
    { id: "v2", verification: "pass", approved: true },
    { id: "e1", verification: "fail", approved: true },
  ])["数学A"];
  assert.deepEqual(counts, {
    total: 4, originals: 1, variants: 2, standalone: 1, other: 0, published: 4,
    publishedVerified: 2, publishedApproved: 1, publishedAbsentFromVerification: 1,
  });
});

test("migration holds duplicate, changed, failed and original questions and measures old references", () => {
  const { migration, snapshotHash } = require("../question-bank-audit.cjs");
  const { buildMigration } = require("../question-bank-build.cjs");
  const fixtures = [
    row("approved", "順列", { text: "approved", published: false }),
    row("pending", "順列", { text: "pending" }),
    row("duplicate-1", "順列", { text: "Same" }),
    row("duplicate-2", "順列", { text: " Same ", choices: ["b", "a", "d", "c"], answer: 3 }),
    row("changed", "順列", { text: "changed" }),
    row("failed", "順列", { text: "failed" }),
    row("original", "順列", { text: "private", kind: "原題" }),
  ];
  const decisions = fixtures.map(q => ({
    id: q.id, snapshotHash: q.id === "changed" ? "old" : snapshotHash(q),
    verification: q.id === "failed" ? "fail" : "pass", approved: q.id !== "pending",
  }));
  const plan = migration(fixtures, decisions, [{ questionId: "approved" }, { questionId: "missing" }]);
  assert.deepEqual(plan.duplicateGroups, [["duplicate-1", "duplicate-2"]]);
  assert.deepEqual(plan.units[0].candidates.map(q => [q.id, q.approved]), [["approved", true], ["pending", false]]);
  assert.deepEqual(plan.history, { records: 2, knownQuestion: 1, approvedCandidate: 1, missingById: 1 });
  const checked = decisions.map(record => {
    const snapshotHash = record.snapshotHash;
    const approval = { decision: "approved", snapshotHash, designVersion: 1, assessmentVersion: 1 };
    const checks = Object.fromEntries(["question", "answer", "transformations", "method", "pedagogy",
      "clarity", "rendering"].map(key => [key, "pass"]));
    return { ...record, quality: { snapshotHash, designVersion: 1, assessmentVersion: 1, approval, checks } };
  });
  assert.throws(() => buildMigration(fixtures, decisions, [plan.units[0].key]), /no eligible approved/);
  for (const field of ["question", "answer", "transformations", "method", "pedagogy", "clarity", "rendering"]) {
    const deficient = structuredClone(checked);
    deficient[0].quality.checks[field] = "unverified";
    assert.throws(() => buildMigration(fixtures, deficient, [plan.units[0].key]), /no eligible approved/);
  }
  for (const field of ["snapshotHash", "designVersion", "assessmentVersion"]) {
    const stale = structuredClone(checked);
    stale[0].quality.approval[field] = "previous";
    assert.throws(() => buildMigration(fixtures, stale, [plan.units[0].key]), /no eligible approved/);
  }
  const result = buildMigration(fixtures, checked, [plan.units[0].key]);
  assert.deepEqual(result.manifest.units[0].items.map(q => q[0]), ["approved"]);
});
