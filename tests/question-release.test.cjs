// Release pipeline: approval gate, ID preservation, duplicate exclusion, integrity and zero-question refusal.
const assert = require("node:assert/strict");
const test = require("node:test");
const { buildRelease, build, fromUnitBank } = require("../question-bank-build.cjs");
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

// BB QUANTUM's unit-bank export (quantum/unit_bank.py) reproduced with synthetic questions.
function quantumUnitBank(questions) {
  const crypto = require("node:crypto");
  const groups = new Map();
  for (const q of questions) {
    const key = JSON.stringify([q.subject, q.materialId, q.chapter || "", q.section || "", q.subunit]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...q, kind: "類題", published: true });
  }
  const units = [], files = {};
  for (const [key, qs] of [...groups].sort()) {
    qs.sort((a, b) => (a.id < b.id ? -1 : 1));
    const body = JSON.stringify(qs), sha = crypto.createHash("sha256").update(body).digest("hex");
    files[sha + ".json"] = body;
    units.push({ key: JSON.parse(key), file: sha + ".json", sha256: sha, count: qs.length,
      items: qs.map(q => [q.id, q.originalId, q.problemNumber, q.kind]) });
  }
  return { manifest: { schemaVersion: 2, count: questions.length, units }, files };
}

test("a one-unit release from BB QUANTUM's unit-bank export keeps IDs and passes the app's own loaders", async () => {
  const { rows } = inventory([["数学Ⅱ", "m2-ch1", "式と証明", "等式・不等式の証明", "相加平均と相乗平均", 12]]);
  const variants = rows.filter(q => q.kind === "類題");
  const result = fromUnitBank(quantumUnitBank(variants), { expect: 12, release: "2026.12.20-trial1" });
  assert.equal(result.report.released, 12);
  const checked = await verify(result.files, { expect: 12 });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  const bodies = Object.entries(result.files).filter(([name]) => !name.startsWith("index/")).map(([, b]) => JSON.parse(b)).filter(Array.isArray).flat();
  assert.deepEqual(bodies.map(q => q.id).sort(), variants.map(q => q.id).sort(), "question IDs unchanged");
  assert.ok(bodies.every(q => q.originalId && q.kind === "類題"), "original IDs kept; no originals");
});

test("the unit-bank path refuses count mismatches, damage, duplicates, originals and empty exports", () => {
  const { rows } = inventory([["数学Ⅱ", "m2-ch1", "式と証明", "等式・不等式の証明", "相加平均と相乗平均", 4]]);
  const variants = rows.filter(q => q.kind === "類題");
  const bank = quantumUnitBank(variants);
  assert.throws(() => fromUnitBank(bank, { expect: 5, release: "r1" }), /Approved count differs/);
  assert.throws(() => fromUnitBank(bank, { release: "r1" }), /approved count/);
  const damaged = structuredClone(bank);
  const name = Object.keys(damaged.files)[0];
  damaged.files[name] = damaged.files[name].replace("合成", "改変");
  assert.throws(() => fromUnitBank(damaged, { expect: 4, release: "r1" }), /damaged/);
  const missing = structuredClone(bank); delete missing.files[name];
  assert.throws(() => fromUnitBank(missing, { expect: 4, release: "r1" }), /missing/);
  const extra = structuredClone(bank); extra.files["x.json"] = "[]";
  assert.throws(() => fromUnitBank(extra, { expect: 4, release: "r1" }), /not listed/);
  const twin = { ...variants[1], text: variants[0].text, choices: [...variants[0].choices].reverse(), answer: 3 };
  assert.throws(() => fromUnitBank(quantumUnitBank([variants[0], twin]), { expect: 2, release: "r1" }), /Duplicate content/);
  const otherDistractors = { ...variants[1], text: variants[0].text, choices: variants[0].choices.map((c, i) => (i === variants[0].answer ? c : c + "+1")), answer: variants[0].answer };
  assert.throws(() => fromUnitBank(quantumUnitBank([variants[0], otherDistractors]), { expect: 2, release: "r1" }), /Duplicate content/);
  const original = structuredClone(bank);
  const unit = original.manifest.units[0], qs = JSON.parse(original.files[unit.file]);
  qs[0].originalId = null;
  const body = JSON.stringify(qs), sha = require("node:crypto").createHash("sha256").update(body).digest("hex");
  delete original.files[unit.file]; original.files[sha + ".json"] = body; Object.assign(unit, { file: sha + ".json", sha256: sha });
  assert.throws(() => fromUnitBank(original, { expect: 4, release: "r1" }), /Ineligible/);
  assert.throws(() => fromUnitBank({ manifest: { schemaVersion: 2, count: 0, units: [] }, files: {} }, { expect: 1, release: "r1" }), /differs/);
});

test("replacing one subject keeps the other subjects' unit files byte for byte and drops the old subject", async () => {
  const { replaceSubject } = require("../scripts/replace-subject-release.cjs");
  const { rows } = inventory([["数学Ⅱ", "m2-ch1", "式と証明", "式と計算", "整式の除法", 6],
    ["数学A", "old-a", "場合の数と確率", "場合の数", "順列", 5]]);
  const variants = rows.filter(q => q.kind === "類題");
  const live = fromUnitBank(quantumUnitBank(variants), { expect: variants.length, release: "live-1" });
  const m2Before = Object.entries(live.files).filter(([n, b]) => !n.startsWith("index/") && n !== "manifest.json" && b.includes("数学Ⅱ"));
  const fresh = inventory([["数学A", "mA-v2-baai", "場合の数", "場合の数", "順列", 4],
    ["数学A", "mA-v2-kakuritsu", "確率", "確率", "条件付き確率", 3]]).rows
    .filter(q => q.kind === "類題").map(q => ({ ...q, id: "new-" + q.id, text: "新 " + q.text }));
  const out = replaceSubject(live.files, quantumUnitBank(fresh), { subject: "数学A", expect: fresh.length, release: "live-2" });
  const m2Count = variants.filter(q => q.subject === "数学Ⅱ").length;
  assert.equal(out.report.released, m2Count + fresh.length);
  assert.equal(out.report.removed, variants.length - m2Count);
  assert.deepEqual(out.report.kept, { "数学Ⅱ": m2Count });
  assert.deepEqual(out.report.newMaterials.sort(), ["mA-v2-baai", "mA-v2-kakuritsu"]);
  for (const [name, body] of m2Before) assert.equal(out.files[name], body); // same file → nothing rewritten
  const checked = await verify(out.files, { expect: out.report.released });
  assert.equal(checked.ok, true, JSON.stringify(checked.problems));
  assert.equal(checked.subjects["数学A"].questions, fresh.length);
  assert.ok(!Object.values(out.files).some(b => b.includes("old-a")), "old 数学A units are not in the new release");
  const clash = fresh.map(q => ({ ...q, id: variants.find(v => v.subject === "数学Ⅱ").id }));
  assert.throws(() => replaceSubject(live.files, quantumUnitBank(clash.slice(0, 1)), { subject: "数学A", expect: 1, release: "x" }), /already used/);
  const wrongSubject = fresh.map(q => ({ ...q, subject: "数学Ⅰ" }));
  assert.throws(() => replaceSubject(live.files, quantumUnitBank(wrongSubject), { subject: "数学A", expect: fresh.length, release: "x" }), /another subject/);
});

test("adding to one subject keeps every live question, merges units by key and leaves other subjects untouched", async () => {
  const { appendSubject } = require("../scripts/replace-subject-release.cjs");
  const { rows } = inventory([["数学Ⅱ", "m2-ch1", "式と証明", "式と計算", "整式の除法", 6],
    ["数学A", "mA-v2-baai", "場合の数", "場合の数", "順列", 5]]);
  const variants = rows.filter(q => q.kind === "類題");
  const live = fromUnitBank(quantumUnitBank(variants), { expect: variants.length, release: "live-1" });
  const aBefore = Object.entries(live.files).filter(([n, b]) => !n.startsWith("index/") && n !== "manifest.json" && b.includes("数学A"));
  const m2Live = variants.filter(q => q.subject === "数学Ⅱ");
  const extra = inventory([["数学Ⅱ", "m2-ch1", "式と証明", "式と計算", "整式の除法", 3],
    ["数学Ⅱ", "m2-ch1", "式と証明", "式と計算", "分数式", 2]]).rows
    .filter(q => q.kind === "類題").map(q => ({ ...q, id: "add-" + q.id, text: "追加 " + q.text }));
  const out = appendSubject(live.files, quantumUnitBank(extra), { subject: "数学Ⅱ", expect: extra.length, release: "live-2" });
  assert.equal(out.report.released, variants.length + extra.length);
  assert.equal(out.report.subjectCount, m2Live.length + extra.length);
  assert.equal(out.report.removed, 0);
  assert.deepEqual(out.report.newMaterials, []);
  for (const [name, body] of aBefore) assert.equal(out.files[name], body);
  const checked = await verify(out.files, { expect: out.report.released });
  assert.equal(checked.ok, true, JSON.stringify(checked.problems));
  assert.equal(checked.subjects["数学Ⅱ"].questions, m2Live.length + extra.length);
  const all = Object.entries(out.files).filter(([n]) => !n.startsWith("index/") && n !== "manifest.json").flatMap(([, b]) => JSON.parse(b));
  for (const q of m2Live) assert.ok(all.some(x => x.id === q.id && x.text === q.text), "live question kept: " + q.id);
  const clash = extra.map(q => ({ ...q, id: m2Live[0].id }));
  assert.throws(() => appendSubject(live.files, quantumUnitBank(clash.slice(0, 1)), { subject: "数学Ⅱ", expect: 1, release: "x" }));
  assert.throws(() => appendSubject(live.files, quantumUnitBank(extra.map(q => ({ ...q, subject: "数学A" }))), { subject: "数学Ⅱ", expect: extra.length, release: "x" }), /another subject/);
});

test("adding to a subject whose live questions include standalone exercises (演習) keeps them; new ones stay variants only", async () => {
  // Reproduces the 2026-12-16 failure: the live 数学Ⅱ had 演習 questions (no original ID), and the merged set went
  // through the variants-only check meant for the new unit bank ("Only variants may be released from BB QUANTUM").
  const { appendSubject } = require("../scripts/replace-subject-release.cjs");
  const { build, hierarchy } = require("../question-bank-build.cjs");
  const m2 = ["数学Ⅱ", "m2-clearA-fukuso", "複素数と方程式", "複素数と二次方程式", "二次方程式の解と判別式"];
  const practice = [1, 2, 3].map(n => question("m2q-discriminantrange-" + n, ...m2, { kind: "演習", originalId: null, published: true }));
  const liveVariants = [4, 5].map(n => question("lv" + n, ...m2, { published: true }));
  const mathA = [6, 7].map(n => question("a" + n, "数学A", "mA-v2-baai", "場合の数", "場合の数", "順列", { published: true }));
  const liveRows = [...practice, ...liveVariants, ...mathA];
  const live = hierarchy(build(liveRows, liveRows.map(q => q.id)), "live-1");
  const aBefore = Object.entries(live.files).filter(([n, b]) => !n.startsWith("index/") && n !== "manifest.json" && b.includes("数学A"));
  const extra = [8, 9, 10].map(n => question("add" + n, ...m2));
  const out = appendSubject(live.files, quantumUnitBank(extra), { subject: "数学Ⅱ", expect: 3, release: "live-2" });
  assert.equal(out.report.released, liveRows.length + 3);
  assert.equal(out.report.previousSubjectCount, 5);
  assert.equal(out.report.subjectCount, 8);
  for (const [name, body] of aBefore) assert.equal(out.files[name], body);
  const checked = await verify(out.files, { expect: out.report.released });
  assert.equal(checked.ok, true, JSON.stringify(checked.problems));
  const all = Object.entries(out.files).filter(([n]) => !n.startsWith("index/") && n !== "manifest.json").flatMap(([, b]) => JSON.parse(b));
  for (const q of practice) assert.deepEqual(all.find(x => x.id === q.id), q, "live 演習 kept unchanged: " + q.id);
  // The bank itself is still variants only, and may not repeat a live question's ID or content.
  const bankPractice = extra.map((q, i) => (i ? q : { ...q, kind: "演習", originalId: null }));
  const raw = quantumUnitBank(extra); // rebuild with one 演習 row: quantumUnitBank forces 類題, so patch the file
  const unit = raw.manifest.units[0], qs = JSON.parse(raw.files[unit.file]);
  qs[0] = { ...qs[0], kind: bankPractice[0].kind, originalId: null };
  const body = JSON.stringify(qs), sha = require("node:crypto").createHash("sha256").update(body).digest("hex");
  delete raw.files[unit.file]; raw.files[sha + ".json"] = body;
  Object.assign(unit, { file: sha + ".json", sha256: sha, items: qs.map(q => [q.id, q.originalId, q.problemNumber, q.kind]) });
  assert.throws(() => appendSubject(live.files, raw, { subject: "数学Ⅱ", expect: 3, release: "x" }), /Only variants/);
  assert.throws(() => appendSubject(live.files, quantumUnitBank([{ ...extra[0], id: practice[0].id }]), { subject: "数学Ⅱ", expect: 1, release: "x" }), /already live/);
  const twin = { ...extra[0], text: practice[0].text, choices: practice[0].choices, answer: practice[0].answer };
  assert.throws(() => appendSubject(live.files, quantumUnitBank([twin]), { subject: "数学Ⅱ", expect: 1, release: "x" }), /Duplicate content/);
});

test("pruning old material removes only documents the live release does not use, never other subjects' materials", () => {
  const { plan } = require("../scripts/prune-old-materials.cjs");
  const { rows } = inventory([["数学Ⅱ", "m2-ch1", "式と証明", "式と計算", "整式の除法", 3],
    ["数学A", "mA-v2-baai", "場合の数", "場合の数", "順列", 2]]);
  const live = fromUnitBank(quantumUnitBank(rows.filter(q => q.kind === "類題")), { expect: 5, release: "live-2" });
  const used = Object.keys(live.files).filter(n => /^[a-f0-9]{64}\.json$/.test(n)).map(n => n.slice(0, 64));
  const pages = Object.keys(live.files).filter(n => n.startsWith("index/")).map(n => n.slice(6, 70));
  const old = "f".repeat(64);
  const out = plan({ liveFiles: live.files, liveRelease: "live-2", subject: "数学A", orphans: true, released: ["old-a", "m2-old"], stored: {
    units: [...used, old], pages: [...pages, "e".repeat(64)], releases: ["live-1", "live-2"],
    materials: [{ id: "mA-v2-baai", subject: "数学A", published: true }, { id: "old-a", subject: "数学A", published: false },
      { id: "m2-old", subject: "数学Ⅱ", published: false }, { id: "draft-a", subject: "数学A", published: true },
      { id: "teacher-draft", subject: "数学A", published: false }],
    questions: [{ id: "q1", materialId: "old-a", subject: "数学A" }, { id: "q2", materialId: "gone", subject: "数学A" },
      { id: "q3", materialId: "m2-old", subject: "数学Ⅱ" }, { id: "q4", materialId: "draft-a", subject: "数学A" },
      { id: "q5", materialId: "teacher-draft", subject: "数学A" }] } });
  assert.deepEqual(out.mpUnits, [old]);
  assert.deepEqual(out.mpCatalogPages, ["e".repeat(64)]);
  assert.deepEqual(out.mpReleases, ["live-1"]);
  assert.deepEqual(out.mathPracticeMaterials, ["old-a"]);
  assert.deepEqual(out.mathPracticeQuestions, ["q1", "q2"]);
  assert.deepEqual(out.keptDrafts, ["teacher-draft"]);
});
