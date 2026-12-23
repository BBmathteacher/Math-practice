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
const {fromUnitBank, hierarchy, writeRelease} = require("../question-bank-build.cjs");
const {verify, readDirectory} = require("../question-bank-verify.cjs");
const {acquireLock} = require("./ops-checkpoint.cjs");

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

function questionsOf(files, units) {
  return units.flatMap(u => JSON.parse(files[u.file]));
}

// Pure: live release + unit bank → release where the subject keeps every live question and gains the bank's.
function appendSubject(current, bank, {subject, expect, release}) {
  if (!subject) throw Error("--subject is required");
  const {units} = unitsOf(current);
  const liveUnits = units.filter(u => same(u.key[0], subject));
  const liveCount = liveUnits.reduce((n, u) => n + u.count, 0);
  const fresh = fromUnitBank(bank, {expect, release}); // the bank alone: hashes, counts, kinds, duplicates
  const freshUnits = unitsOf(fresh.files).units;
  for (const unit of freshUnits) if (!same(unit.key[0], subject)) throw Error("The unit bank contains another subject: " + unit.key[0]);
  const byKey = new Map();
  for (const [unitsHere, filesHere] of [[liveUnits, current], [freshUnits, fresh.files]]) {
    for (const u of unitsHere) {
      const k = JSON.stringify(u.key);
      if (!byKey.has(k)) byKey.set(k, {key: u.key, questions: []});
      byKey.get(k).questions.push(...JSON.parse(filesHere[u.file]));
    }
  }
  const merged = {files: {}, units: []};
  for (const {key, questions} of byKey.values()) {
    questions.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const body = JSON.stringify(questions);
    const sha = require("node:crypto").createHash("sha256").update(body).digest("hex");
    merged.files[sha + ".json"] = body;
    merged.units.push({key, file: sha + ".json", sha256: sha, count: questions.length,
      items: questions.map(q => [q.id, q.originalId ?? null, q.problemNumber ?? null, q.kind])});
  }
  const total = liveCount + expect;
  const out = replaceSubject(current, {manifest: {schemaVersion: 2, count: total, units: merged.units}, files: merged.files},
    {subject, expect: total, release});
  const liveIds = new Set(questionsOf(current, liveUnits).map(q => q.id));
  const mergedIds = new Set(merged.units.flatMap(u => u.items.map(i => i[0])));
  const lost = [...liveIds].filter(id => !mergedIds.has(id));
  if (lost.length) throw Error("Live questions would be dropped: " + lost.slice(0, 3).join(", "));
  return {...out, report: {...out.report, source: "append-subject", mode: "append", added: expect, removed: 0,
    removedUnits: 0, previousSubjectCount: liveCount, subjectCount: total, newMaterials: [],
    materials: [...new Set(merged.units.map(u => u.key[1]))]}};
}

function readBank(dir) {
  const files = {};
  for (const name of fs.readdirSync(dir)) if (name !== "manifest.json" && name.endsWith(".json")) files[name] = fs.readFileSync(path.join(dir, name), "utf8");
  return {manifest: JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), files};
}

const INDEX = require("../material-index.js").ID;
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
  // Kept from the first run: a rerun after an interruption must not overwrite the values from before the switch.
  if (!fs.existsSync(before)) fs.writeFileSync(before, JSON.stringify(rows.filter(r => same(r.subject, subject)), null, 2));
  if (!plan.length) { console.log("Already switched. Previous values are in " + before); return; }
  const batch = db.batch();
  for (const r of plan) batch.update(db.collection("mathPracticeMaterials").doc(r.id), {published: r.to, updatedAt: FieldValue.serverTimestamp()});
  batch.delete(db.collection("mathPracticeMaterials").doc(INDEX)); // the students' list; staff sign-in builds it again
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
    batch.delete(db.collection("mathPracticeMaterials").doc(INDEX));
    await batch.commit();
    console.log("Restored " + rows.length + " material(s).");
    return;
  }
  if (opt["switch-materials"]) {
    const report = JSON.parse(fs.readFileSync(opt.report, "utf8"));
    const live = (await db.collection("mpCatalog").doc("current").get()).data();
    if (live?.release !== report.release) throw Error("Publish the release first: live is " + (live?.release || "none") + ", report is " + report.release);
    const lock = opt.apply ? await acquireLock(db, {name: "publish", release: "materials:" + report.release, takeover: Boolean(opt["takeover-lock"])}) : null;
    try {
      await switchMaterials(db, FieldValue, {subject: opt.subject, report, apply: Boolean(opt.apply),
        before: opt.report.replace(/\.report\.json$/, "") + ".materials-before.json"});
    } finally { await lock?.release(); }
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
  // Resume: a finished build (directory + report, written last) is reused when it still verifies; nothing is rebuilt.
  const out = String(opt.out).replace(/\/+$/, ""), reportFile = out + ".report.json";
  if (fs.existsSync(reportFile) && fs.existsSync(out)) {
    const saved = JSON.parse(fs.readFileSync(reportFile, "utf8"));
    const again = await verify(readDirectory(out), {expect: saved.released});
    if (saved.release === opt.release && again.ok) {
      console.log(JSON.stringify({reused: out, release: saved.release, released: saved.released, note: "already built and verified; continue with publish-bank.cjs"}, null, 2));
      return;
    }
    throw Error(out + " exists but does not match --release " + opt.release + " or does not verify. Choose another --out.");
  }
  if (fs.existsSync(out)) throw Error(out + " exists without its report (an interrupted run of an older version?). Remove it or choose another --out.");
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
  // Written to a temporary directory and renamed, then the report (the "finished" marker) is written atomically:
  // an interruption leaves either nothing or a complete, verified build.
  const partial = out + ".partial-" + process.pid;
  writeRelease(result, partial);
  fs.renameSync(partial, out);
  fs.writeFileSync(reportFile + ".tmp", JSON.stringify(result.report, null, 2));
  fs.renameSync(reportFile + ".tmp", reportFile);
  console.log(JSON.stringify({emulator, live: {release: live.release, subjects: liveCheck.subjects},
    next: {release: opt.release, subjects: check.subjects}, mode: opt.append ? "append" : "replace", added: result.report.added, removed: result.report.removed, kept: result.report.kept}, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = {replaceSubject, appendSubject, readBank};
