#!/usr/bin/env node
// Delete old teaching material after a new release is live and has been checked (出題・採点・解説表示).
// Trusted environment only (Cloud Shell or application-default login), like publish-bank.cjs.
//
//   node scripts/prune-old-materials.cjs --project pc-challenge-7245a --subject 数学A --backup ~/mp-release/prune-数学A.json
//      → dry run: what would be deleted, with counts and the learning records that refer to it.
//   node scripts/prune-old-materials.cjs ... --apply --confirm N      (N = the total the dry run printed)
//
// What it deletes (only these collections):
//   mpUnits, mpCatalogPages   documents that the live release (mpCatalog/current) does not use
//   mpReleases                every release record except the live one (rollback to them ends here)
//   mathPracticeMaterials     materials of --subject that are unpublished, not in the live release, and were delivered
//                             by an earlier release (or are named with --materials id,id after the dry run).
//                             Other unpublished materials (a teacher's own drafts) are listed and kept.
//   mathPracticeQuestions     legacy questions of those materials (and, with --orphans, legacy questions of
//                             --subject whose material no longer exists)
// It never reads or writes users or class data, and never deletes mathPracticeAttempts (learning records):
// the app skips records whose question is no longer delivered (苦手克服・復習・集計 keep working).
// Every deleted document is first written to --backup (a local file: never commit it).
// Undo: node scripts/prune-old-materials.cjs --project pc-challenge-7245a --restore BACKUP [--apply]
const fs = require("node:fs");
const {args, connect} = require("./admin-target.cjs");
const {loadRelease, releaseMaterials} = require("./publish-bank.cjs");
const {verify} = require("../question-bank-verify.cjs");

const same = (a, b) => String(a ?? "").normalize("NFKC") === String(b ?? "").normalize("NFKC");
const PRUNABLE = new Set(["mpUnits", "mpCatalogPages", "mpReleases", "mathPracticeMaterials", "mathPracticeQuestions"]);

// Pure: which documents go, given the live release and what is stored.
function plan({liveFiles, liveRelease, stored, subject, orphans, released = [], named = []}) {
  const usedUnits = new Set(), usedPages = new Set();
  for (const name of Object.keys(liveFiles)) {
    const page = name.match(/^index\/([a-f0-9]{64})\.json$/), unit = name.match(/^([a-f0-9]{64})\.json$/);
    if (page) usedPages.add(page[1]);
    if (unit) usedUnits.add(unit[1]);
  }
  const liveMaterials = new Set(releaseMaterials(liveFiles).map(m => m.id));
  const fromRelease = new Set([...released, ...named]);
  const idle = stored.materials.filter(m => same(m.subject, subject) && m.published !== true && !liveMaterials.has(m.id));
  const materials = idle.filter(m => fromRelease.has(m.id)).map(m => m.id);
  const keptDrafts = idle.filter(m => !fromRelease.has(m.id)).map(m => m.id);
  const gone = new Set(materials), known = new Set(stored.materials.map(m => m.id));
  const questions = stored.questions.filter(q => gone.has(q.materialId)
    || (orphans && same(q.subject, subject) && !known.has(q.materialId))).map(q => q.id);
  return {
    mpUnits: stored.units.filter(id => !usedUnits.has(id)),
    mpCatalogPages: stored.pages.filter(id => !usedPages.has(id)),
    mpReleases: stored.releases.filter(id => id !== liveRelease),
    mathPracticeMaterials: materials,
    mathPracticeQuestions: questions,
    keptDrafts,
  };
}

// Material IDs of stored releases, read from their catalog pages only (not the question files).
async function releasedMaterials(db, releaseIds) {
  const out = new Set();
  for (const id of releaseIds) {
    const root = JSON.parse((await db.collection("mpReleases").doc(id).get()).get("body") || "{}");
    for (const s of root.subjects || []) {
      const page = (await db.collection("mpCatalogPages").doc(s.sha256).get()).get("body");
      for (const m of page ? JSON.parse(page).materials : []) out.add(m.id);
    }
  }
  return out;
}

async function ids(db, name) {
  return (await db.collection(name).select().get()).docs.map(d => d.id);
}

function revive(value, Timestamp) {
  if (Array.isArray(value)) return value.map(v => revive(v, Timestamp));
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort().join();
    if (keys === "_nanoseconds,_seconds") return new Timestamp(value._seconds, value._nanoseconds);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v, Timestamp)]));
  }
  return value;
}

async function restore(opt) {
  const {db} = connect(opt.project);
  const {Timestamp} = require("firebase-admin/firestore");
  const backup = JSON.parse(fs.readFileSync(opt.restore, "utf8"));
  const counts = Object.fromEntries(Object.entries(backup).map(([k, v]) => [k, Object.keys(v).length]));
  console.log(JSON.stringify({restore: counts, apply: Boolean(opt.apply)}));
  if (!opt.apply) { console.log("Dry run only. Re-run with --apply to restore."); return; }
  for (const [name, docs] of Object.entries(backup)) {
    if (!PRUNABLE.has(name)) throw Error("Refusing to touch " + name);
    const entries = Object.entries(docs);
    for (let i = 0; i < entries.length; i += 400) {
      const batch = db.batch();
      for (const [id, data] of entries.slice(i, i + 400)) batch.set(db.collection(name).doc(id), revive(data, Timestamp));
      await batch.commit();
    }
  }
  console.log("Restored.");
}

async function main() {
  const opt = args();
  if (opt.restore) return restore(opt);
  if (!opt.subject) throw Error("--subject is required");
  if (!opt.backup) throw Error("--backup FILE is required (deleted documents are saved there first)");
  const {db, emulator} = connect(opt.project);
  const live = (await db.collection("mpCatalog").doc("current").get()).data();
  if (!live?.body) throw Error("No live release (mpCatalog/current).");
  const liveFiles = await loadRelease(db, live.body);
  const before = await verify(liveFiles);
  if (!before.ok) throw Error("The live release does not verify; nothing is deleted: " + before.problems.join("; "));
  const matSnap = await db.collection("mathPracticeMaterials").get();
  const qSnap = await db.collection("mathPracticeQuestions").select("materialId", "subject", "unit").get();
  const stored = {
    units: await ids(db, "mpUnits"), pages: await ids(db, "mpCatalogPages"), releases: await ids(db, "mpReleases"),
    materials: matSnap.docs.map(d => ({id: d.id, subject: d.get("subject") || d.get("unit"), published: d.get("published")})),
    questions: qSnap.docs.map(d => ({id: d.id, materialId: d.get("materialId"), subject: d.get("subject") || d.get("unit")})),
  };
  const released = await releasedMaterials(db, stored.releases.filter(id => id !== live.release));
  const named = String(opt.materials || "").split(",").map(x => x.trim()).filter(Boolean);
  const {keptDrafts, ...out} = plan({liveFiles, liveRelease: live.release, stored, subject: opt.subject,
    orphans: Boolean(opt.orphans), released: [...released], named});
  // Learning records that refer to deleted questions: counted, never changed.
  const qids = new Set(out.mathPracticeQuestions);
  for (const id of out.mpUnits) {
    const snap = await db.collection("mpUnits").doc(id).get();
    for (const q of JSON.parse(snap.get("body") || "[]")) qids.add(q.id);
  }
  let attempts = 0;
  const list = [...qids];
  for (let i = 0; i < list.length; i += 30) {
    attempts += (await db.collection("mathPracticeAttempts").where("questionId", "in", list.slice(i, i + 30)).count().get()).data().count;
  }
  const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length]));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(JSON.stringify({emulator, live: {release: live.release, subjects: before.subjects}, subject: opt.subject,
    delete: counts, total, questionsNoLongerStored: qids.size, learningRecordsKept: attempts,
    materials: out.mathPracticeMaterials, keptUnpublishedMaterials: keptDrafts}, null, 2));
  if (!opt.apply) { console.log("Dry run only. Re-run with --apply --confirm " + total + " to delete."); return; }
  if (Number(opt.confirm) !== total) throw Error("--confirm must equal the total shown by the dry run (" + total + ")");
  const backup = {};
  for (const [name, list] of Object.entries(out)) {
    if (!PRUNABLE.has(name)) throw Error("Refusing to touch " + name);
    backup[name] = {};
    for (let i = 0; i < list.length; i += 100) {
      const snaps = await db.getAll(...list.slice(i, i + 100).map(id => db.collection(name).doc(id)));
      for (const s of snaps) if (s.exists) backup[name][s.id] = s.data();
    }
  }
  fs.writeFileSync(opt.backup, JSON.stringify(backup));
  console.log("Backup written: " + opt.backup);
  for (const [name, list] of Object.entries(out)) {
    for (let i = 0; i < list.length; i += 400) {
      const batch = db.batch();
      for (const id of list.slice(i, i + 400)) batch.delete(db.collection(name).doc(id));
      await batch.commit();
    }
  }
  const after = await verify(await loadRelease(db, live.body), {expect: before.total});
  if (!after.ok) throw Error("The live release no longer verifies — restore from " + opt.backup + ": " + after.problems.join("; "));
  console.log(JSON.stringify({deleted: counts, liveStillVerifies: true, subjects: after.subjects}, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = {plan};
