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
// Adding to a subject (its live questions stay, new ones join the same units):
//   0) node scripts/replace-subject-release.cjs --project pc-challenge-7245a --dump-subject 数学Ⅱ --out LIVE.json
//      → the live questions of that subject ({id, originalId, chapter, subunit, text}) for the generator's
//        duplicate check. Local file only: never commit it.
//   1') the same as 1) with --append: every live unit is kept; the unit bank's questions are added to the units
//        with the same key (or as new units). No material switch is needed when the materials are already published.
//
// Nothing is deleted: the replaced subject's unit files stay in mpUnits, so learning records keep their
// question IDs and a rollback restores the previous release exactly.
const fs = require("node:fs");
const path = require("node:path");
const {build, contentSignature, fromUnitBank, hierarchy, writeRelease} = require("../question-bank-build.cjs");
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
  const fresh = fromUnitBank(bank, {expect, release}); // validates hashes, counts, kinds, duplicates
  return combine(current, fresh, {subject, added: expect, release});
}

// Live release with every unit of `subject` swapped for the units of `fresh` (an already validated release).
function combine(current, fresh, {subject, added, release}) {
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
  const freshUnits = unitsOf(fresh.files).units;
  for (const unit of freshUnits) {
    if (!same(unit.key[0], subject)) throw Error("The unit bank contains another subject: " + unit.key[0]);
    files[unit.file] = fresh.files[unit.file];
  }
  const keptIds = new Set(kept.flatMap(u => u.items.map(i => i[0])));
  const clash = freshUnits.flatMap(u => u.items.map(i => i[0])).filter(id => keptIds.has(id));
  if (clash.length) throw Error("Question IDs already used by another subject: " + clash.slice(0, 3).join(", "));
  const count = kept.reduce((n, u) => n + u.count, 0) + fresh.manifest.count;
  const out = hierarchy({manifest: {schemaVersion: 2, count, units: [...kept, ...freshUnits]}, files}, release);
  const materials = [...new Set(freshUnits.map(u => u.key[1]))];
  return {...out, report: {release, released: count, source: "replace-subject", previous: root.release || null,
    subject, added, removed, removedUnits, kept: keptBySubject, newMaterials: materials,
    units: freshUnits.map(u => ({key: u.key, count: u.count}))}};
}

function questionsOf(files, units) {
  return units.flatMap(u => JSON.parse(files[u.file]));
}

// Pure: live release + unit bank → release where the subject keeps every live question and gains the bank's.
// Only the bank goes through fromUnitBank (variants only, hashes, counts, duplicates). The live questions were
// released before and may include standalone exercises (演習, no original ID): they are kept as they are and
// re-validated with build(), which accepts exactly the kinds a release may hold. A new question may not repeat
// a live question's ID or content.
function appendSubject(current, bank, {subject, expect, release}) {
  if (!subject) throw Error("--subject is required");
  const {units} = unitsOf(current);
  const liveUnits = units.filter(u => same(u.key[0], subject));
  const liveRows = questionsOf(current, liveUnits);
  const fresh = fromUnitBank(bank, {expect, release}); // the bank alone: hashes, counts, kinds, duplicates
  const freshUnits = unitsOf(fresh.files).units;
  for (const unit of freshUnits) if (!same(unit.key[0], subject)) throw Error("The unit bank contains another subject: " + unit.key[0]);
  const freshRows = questionsOf(fresh.files, freshUnits);
  const liveIds = new Set(liveRows.map(q => q.id));
  const idClash = freshRows.filter(q => liveIds.has(q.id)).map(q => q.id);
  if (idClash.length) throw Error("Question IDs already live in " + subject + ": " + idClash.slice(0, 3).join(", "));
  const liveSigns = new Map(liveRows.map(q => [contentSignature(q), q.id]));
  for (const q of freshRows) {
    const twin = liveSigns.get(contentSignature(q));
    if (twin) throw Error(`Duplicate content: ${twin} (live) and ${q.id}`);
  }
  const rows = [...liveRows, ...freshRows]; // unit files hold the public fields, published included
  const flat = build(rows, rows.map(q => q.id)); // validates every question again; IDs, original IDs, kinds unchanged
  const total = liveRows.length + expect;
  if (flat.manifest.count !== total) throw Error(`Merged count ${flat.manifest.count} differs from ${total}`);
  const out = combine(current, hierarchy(flat, release), {subject, added: expect, release});
  const mergedIds = new Set(flat.manifest.units.flatMap(u => u.items.map(i => i[0])));
  const lost = [...liveIds].filter(id => !mergedIds.has(id));
  if (lost.length) throw Error("Live questions would be dropped: " + lost.slice(0, 3).join(", "));
  return {...out, report: {...out.report, source: "append-subject", mode: "append", added: expect, removed: 0,
    removedUnits: 0, previousSubjectCount: liveRows.length, subjectCount: total, newMaterials: [],
    materials: [...new Set(flat.manifest.units.map(u => u.key[1]))]}};
}

function readBank(dir) {
  const files = {};
  for (const name of fs.readdirSync(dir)) if (name !== "manifest.json" && name.endsWith(".json")) files[name] = fs.readFileSync(path.join(dir, name), "utf8");
  return {manifest: JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), files};
}

async function switchMaterials(db, FieldValue, {subject, report, apply, before}) {
  const snap = await db.collection("mathPracticeMaterials").get();
  if (report.mode === "append" || !report.newMaterials?.length) throw Error("This report adds questions to published materials; there is nothing to switch.");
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
  if (opt["dump-subject"]) {
    if (!opt.out) throw Error("--out is required");
    const {loadRelease} = require("./publish-bank.cjs");
    const live = (await db.collection("mpCatalog").doc("current").get()).data();
    if (!live?.body) throw Error("No live release (mpCatalog/current).");
    const current = await loadRelease(db, live.body);
    const units = unitsOf(current).units.filter(u => same(u.key[0], opt["dump-subject"]));
    const rows = questionsOf(current, units).map(q => ({id: q.id, originalId: q.originalId ?? null, subject: q.subject,
      chapter: q.chapter, subunit: q.subunit, text: q.text}));
    fs.writeFileSync(opt.out, JSON.stringify(rows));
    console.log(JSON.stringify({release: live.release, subject: opt["dump-subject"], questions: rows.length, out: opt.out}));
    return;
  }
  for (const k of ["subject", "unit-bank", "expect", "release", "out"]) if (!opt[k]) throw Error("--" + k + " is required");
  const {loadRelease} = require("./publish-bank.cjs");
  const live = (await db.collection("mpCatalog").doc("current").get()).data();
  if (!live?.body) throw Error("No live release (mpCatalog/current). Use question-bank-build.cjs for a first release.");
  const current = await loadRelease(db, live.body);
  const liveCheck = await verify(current);
  if (!liveCheck.ok) throw Error("The live release does not verify: " + liveCheck.problems.join("; "));
  const build = opt.append ? appendSubject : replaceSubject;
  const result = build(current, readBank(opt["unit-bank"]), {subject: opt.subject, expect: Number(opt.expect), release: opt.release});
  const check = await verify(result.files, {expect: result.report.released});
  if (!check.ok) throw Error("New release failed verification: " + check.problems.join("; "));
  writeRelease(result, opt.out);
  fs.writeFileSync(opt.out + ".report.json", JSON.stringify(result.report, null, 2));
  console.log(JSON.stringify({emulator, live: {release: live.release, subjects: liveCheck.subjects},
    next: {release: opt.release, subjects: check.subjects}, mode: opt.append ? "append" : "replace", added: result.report.added, removed: result.report.removed, kept: result.report.kept}, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = {replaceSubject, appendSubject, readBank};
