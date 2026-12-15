#!/usr/bin/env node
// Build a new release that replaces one subject's questions and keeps every other subject unchanged.
// Trusted environment only (Cloud Shell or application-default login). Reads Firestore, never writes it,
// except the optional material switch below (only with --switch-materials --apply).
//
//   1) node scripts/replace-subject-release.cjs --project pc-challenge-7245a --subject 数学A \
//        --unit-bank UNIT_BANK_DIR --expect N --release VERSION --out NEW_RELEASE_DIR
//      → NEW_RELEASE_DIR + NEW_RELEASE_DIR.report.json. Units of the other subjects are copied byte for byte
//        from the live release (same files, so publishing them writes nothing new). Units of --subject are
//        replaced by the unit-bank export, validated by question-bank-build.cjs (fromUnitBank).
//   2) node scripts/publish-bank.cjs --project pc-challenge-7245a --dir NEW_RELEASE_DIR --report NEW_RELEASE_DIR.report.json [--apply] [--create-materials]
//   3) node scripts/replace-subject-release.cjs --project pc-challenge-7245a --subject 数学A --switch-materials \
//        --report NEW_RELEASE_DIR.report.json [--apply]
//      → materials of the new release: published true; other materials of --subject: published false.
//        The previous values are saved first to NEW_RELEASE_DIR.materials-before.json.
//      Undo: --restore-materials NEW_RELEASE_DIR.materials-before.json [--apply]; and publish-bank.cjs --rollback.
//
// Nothing is deleted: the replaced subject's unit files stay in mpUnits, so learning records keep their
// question IDs and a rollback restores the previous release exactly.
const fs = require("node:fs");
const path = require("node:path");
const {fromUnitBank, hierarchy, writeRelease} = require("../question-bank-build.cjs");
const {verify} = require("../question-bank-verify.cjs");

const same = (a, b) => String(a ?? "").normalize("NFKC") === String(b ?? "").normalize("NFKC");

function unitsOf(files) {
  const root = JSON.parse(files["manifest.json"]);
  const out = [];
  for (const s of root.subjects) {
    for (const m of JSON.parse(files["index/" + s.sha256 + ".json"]).materials) {
      out.push(...JSON.parse(files["index/" + m.sha256 + ".json"]).units);
    }
  }
  return {root, units: out};
}

// Pure: live release files + unit-bank export → new release (files) and a report. No Firestore access.
function replaceSubject(current, bank, {subject, expect, release}) {
  if (!subject) throw Error("--subject is required");
  const {root, units} = unitsOf(current);
  const kept = [], files = {}, keptBySubject = {};
  let removed = 0, removedUnits = 0;
  for (const unit of units) {
    if (same(unit.key[0], subject)) { removed += unit.count; removedUnits++; continue; }
    if (typeof current[unit.file] !== "string") throw Error("Live release is missing a unit file: " + unit.file);
    kept.push(unit);
    files[unit.file] = current[unit.file];
    keptBySubject[unit.key[0]] = (keptBySubject[unit.key[0]] || 0) + unit.count;
  }
  const fresh = fromUnitBank(bank, {expect, release}); // validates hashes, counts, kinds, duplicates
  const freshUnits = unitsOf(fresh.files).units;
  for (const unit of freshUnits) {
    if (!same(unit.key[0], subject)) throw Error("The unit bank contains another subject: " + unit.key[0]);
    files[unit.file] = fresh.files[unit.file];
  }
  const keptIds = new Set(kept.flatMap(u => u.items.map(i => i[0])));
  const clash = freshUnits.flatMap(u => u.items.map(i => i[0])).filter(id => keptIds.has(id));
  if (clash.length) throw Error("Question IDs already used by another subject: " + clash.slice(0, 3).join(", "));
  const count = kept.reduce((n, u) => n + u.count, 0) + expect;
  const out = hierarchy({manifest: {schemaVersion: 2, count, units: [...kept, ...freshUnits]}, files}, release);
  const materials = [...new Set(freshUnits.map(u => u.key[1]))];
  return {...out, report: {release, released: count, source: "replace-subject", previous: root.release || null,
    subject, added: expect, removed, removedUnits, kept: keptBySubject, newMaterials: materials,
    units: freshUnits.map(u => ({key: u.key, count: u.count}))}};
}

function readBank(dir) {
  const files = {};
  for (const name of fs.readdirSync(dir)) if (name !== "manifest.json" && name.endsWith(".json")) files[name] = fs.readFileSync(path.join(dir, name), "utf8");
  return {manifest: JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), files};
}

async function switchMaterials(db, FieldValue, {subject, report, apply, before}) {
  const snap = await db.collection("mathPracticeMaterials").get();
  const target = new Set(report.newMaterials);
  const rows = snap.docs.map(d => ({id: d.id, subject: d.get("subject") || d.get("unit"), published: d.get("published") === true}));
  const missing = [...target].filter(id => !rows.some(r => r.id === id));
  if (missing.length) throw Error("Materials not registered yet (run publish-bank.cjs with --create-materials): " + missing.join(", "));
  const plan = rows.filter(r => same(r.subject, subject)).map(r => ({id: r.id, from: r.published, to: target.has(r.id)}))
    .filter(r => r.from !== r.to);
  console.log(JSON.stringify({subject, plan, apply}, null, 2));
  if (!apply) { console.log("Dry run only. Re-run with --apply to switch."); return; }
  fs.writeFileSync(before, JSON.stringify(rows.filter(r => same(r.subject, subject)), null, 2));
  const batch = db.batch();
  for (const r of plan) batch.update(db.collection("mathPracticeMaterials").doc(r.id), {published: r.to, updatedAt: FieldValue.serverTimestamp()});
  await batch.commit();
  console.log("Switched " + plan.length + " material(s). Previous values saved to " + before);
}

async function main() {
  const {args, connect} = require("./admin-target.cjs");
  const opt = args();
  const {FieldValue, db, emulator} = connect(opt.project);
  if (opt["restore-materials"]) {
    const rows = JSON.parse(fs.readFileSync(opt["restore-materials"], "utf8"));
    console.log(JSON.stringify({restore: rows.map(r => ({id: r.id, published: r.published})), apply: Boolean(opt.apply)}, null, 2));
    if (!opt.apply) { console.log("Dry run only. Re-run with --apply to restore."); return; }
    const batch = db.batch();
    for (const r of rows) batch.update(db.collection("mathPracticeMaterials").doc(r.id), {published: r.published, updatedAt: FieldValue.serverTimestamp()});
    await batch.commit();
    console.log("Restored " + rows.length + " material(s).");
    return;
  }
  if (opt["switch-materials"]) {
    const report = JSON.parse(fs.readFileSync(opt.report, "utf8"));
    const live = (await db.collection("mpCatalog").doc("current").get()).data();
    if (live?.release !== report.release) throw Error("Publish the release first: live is " + (live?.release || "none") + ", report is " + report.release);
    await switchMaterials(db, FieldValue, {subject: opt.subject, report, apply: Boolean(opt.apply),
      before: opt.report.replace(/\.report\.json$/, "") + ".materials-before.json"});
    return;
  }
  for (const k of ["subject", "unit-bank", "expect", "release", "out"]) if (!opt[k]) throw Error("--" + k + " is required");
  const {loadRelease} = require("./publish-bank.cjs");
  const live = (await db.collection("mpCatalog").doc("current").get()).data();
  if (!live?.body) throw Error("No live release (mpCatalog/current). Use question-bank-build.cjs for a first release.");
  const current = await loadRelease(db, live.body);
  const liveCheck = await verify(current);
  if (!liveCheck.ok) throw Error("The live release does not verify: " + liveCheck.problems.join("; "));
  const result = replaceSubject(current, readBank(opt["unit-bank"]), {subject: opt.subject, expect: Number(opt.expect), release: opt.release});
  const check = await verify(result.files, {expect: result.report.released});
  if (!check.ok) throw Error("New release failed verification: " + check.problems.join("; "));
  writeRelease(result, opt.out);
  fs.writeFileSync(opt.out + ".report.json", JSON.stringify(result.report, null, 2));
  console.log(JSON.stringify({emulator, live: {release: live.release, subjects: liveCheck.subjects},
    next: {release: opt.release, subjects: check.subjects}, removed: result.report.removed, kept: result.report.kept}, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = {replaceSubject, readBank};
