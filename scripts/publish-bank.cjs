#!/usr/bin/env node
// Publish an approved question release to the dedicated project, or roll back to an earlier release.
// Trusted environment only (Cloud Shell or application-default login); never from the app. Default is a dry run.
//
//   node scripts/publish-bank.cjs --project pc-challenge-7245a --dir RELEASE_DIR --report RELEASE_DIR.report.json [--apply]
//     (refused when the release leaves out a material of the live release, unless --allow-removal is given)
//   node scripts/publish-bank.cjs --project pc-challenge-7245a --rollback RELEASE_VERSION [--apply]
//   node scripts/publish-bank.cjs --project pc-challenge-7245a --status
//
// Interruption (Cloud Shell disconnect): run the same command again. RELEASE_DIR.publish-state.json records the
// finished stages (verified → written → recorded → switched → materials → reconciled) for this exact content; the
// rerun reuses the verification, writes only missing files and continues from the first unfinished stage. One
// publish at a time (lock mpOps/publish, expires 5 minutes after an interrupted run stopped; --takeover-lock only
// when sure the other run has stopped). After the switch the live release is read back and reconciled
// automatically (release name, question count, every file's hash).
//
// Students see a material only when mathPracticeMaterials/{materialId} exists with published: true. A publish
// lists the release's materials that have no such document; with --create-materials (and --apply) it creates
// them, create-only and unpublished (title "<章>（<科目>）"). Existing material documents are never changed;
// making a material visible to students stays a separate step (the 公開 checkbox in the teacher screen).
//
// Layout (content-addressed, nothing is ever overwritten or deleted):
//   mpCatalogPages/{sha256}  catalog pages (IDs, unit names, counts; no question bodies)
//   mpUnits/{sha256}         unit files (question bodies), readable only by approved users
//   mpReleases/{version}     every published root, for audit and rollback
//   mpCatalog/current        the live root; switching it is the last step of a publish or rollback
const crypto = require("node:crypto");
const {args, connect} = require("./admin-target.cjs");
const {verify, readDirectory} = require("../question-bank-verify.cjs");
const {digestFiles, checkpoint, acquireLock} = require("./ops-checkpoint.cjs");

const sha = body => crypto.createHash("sha256").update(body, "utf8").digest("hex");
const MAX_BATCH_BYTES = 8 * 1024 * 1024;

function docFor(db, name) {
  const page = name.match(/^index\/([a-f0-9]{64})\.json$/);
  if (page) return db.collection("mpCatalogPages").doc(page[1]);
  const unit = name.match(/^([a-f0-9]{64})\.json$/);
  if (unit) return db.collection("mpUnits").doc(unit[1]);
  return null;
}

async function getAll(db, refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += 5) {
    const chunk = refs.slice(i, i + 5);
    console.error(`[read] ${i + 1}-${i + chunk.length}/${refs.length}`);
    let snapshots;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        snapshots = await db.getAll(...chunk);
        break;
      } catch (error) {
        const code = String(error.code || "").toLowerCase();
        if (attempt === 3 || !["4", "8", "10", "13", "14", "deadline-exceeded", "resource-exhausted", "aborted", "internal", "unavailable"].includes(code)) throw error;
        console.error(`[read retry] attempt ${attempt + 1}/3: ${code}`);
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
      }
    }
    out.push(...snapshots);
    console.error(`[read complete] ${out.length}/${refs.length}`);
  }
  return out;
}

// Reads a release back from Firestore into the same file map the verifier checks.
async function loadRelease(db, rootBody) {
  const files = {"manifest.json": rootBody};
  let frontier = ["manifest.json"];
  while (frontier.length) {
    const next = [];
    for (const name of frontier) {
      const value = JSON.parse(files[name]);
      const refs = [];
      if (Array.isArray(value.subjects)) refs.push(...value.subjects.map(s => "index/" + s.sha256 + ".json"));
      if (Array.isArray(value.materials)) refs.push(...value.materials.map(m => "index/" + m.sha256 + ".json"));
      if (Array.isArray(value.units)) refs.push(...value.units.map(u => u.file));
      next.push(...refs.filter(n => !(n in files)));
    }
    const snaps = await getAll(db, next.map(n => docFor(db, n)));
    snaps.forEach((snap, i) => { if (snap.exists) files[next[i]] = snap.get("body"); });
    frontier = next.filter(n => n in files);
  }
  return files;
}

// Materials of a release (subject, ID, chapter) from its catalog pages.
function releaseMaterials(files) {
  const rows = [];
  for (const subject of JSON.parse(files["manifest.json"]).subjects) {
    for (const material of JSON.parse(files["index/" + subject.sha256 + ".json"]).materials) {
      const page = JSON.parse(files["index/" + material.sha256 + ".json"]);
      const chapters = [...new Set(page.units.map(unit => unit.key[2]).filter(Boolean))];
      rows.push({id: material.id, subject: subject.id, chapter: chapters.length === 1 ? chapters[0] : "", count: material.count});
    }
  }
  return rows;
}

// Materials of the live release ("subject/materialId"), read from its catalog pages only (no question bodies).
async function liveMaterials(db, rootBody) {
  const root = JSON.parse(rootBody);
  const pages = await getAll(db, root.subjects.map(s => db.collection("mpCatalogPages").doc(s.sha256)));
  return pages.flatMap((page, i) => page.exists ? JSON.parse(page.get("body")).materials.map(m => root.subjects[i].id + "/" + m.id) : []);
}

async function switchRoot(db, FieldValue, {release, body, count}) {
  const current = db.collection("mpCatalog").doc("current");
  await current.set({release, body, count, updatedAt: FieldValue.serverTimestamp(), updatedBy: "admin-sdk"});
  const check = (await current.get()).data();
  if (check.release !== release || check.body !== body) throw new Error("Read-back mismatch on mpCatalog/current");
}

async function main() {
  const opt = args();
  const {FieldValue, db, emulator} = connect(opt.project);
  const current = (await db.collection("mpCatalog").doc("current").get()).data() || null;

  if (opt.status) {
    const releases = await db.collection("mpReleases").orderBy("createdAt", "desc").limit(10).get();
    console.log(JSON.stringify({emulator, current: current && {release: current.release, count: current.count},
      releases: releases.docs.map(d => ({release: d.id, count: d.get("count"), previous: d.get("previous")}))}, null, 2));
    return;
  }

  if (opt.rollback) {
    const snap = await db.collection("mpReleases").doc(String(opt.rollback)).get();
    if (!snap.exists) throw new Error("Unknown release: " + opt.rollback);
    const body = snap.get("body");
    const check = await verify(await loadRelease(db, body));
    console.log(JSON.stringify({emulator, from: current?.release || null, to: snap.id, check}, null, 2));
    if (!check.ok) throw new Error("The stored release is incomplete; rollback refused.");
    if (!opt.apply) { console.log("Dry run only. Re-run with --apply to switch."); return; }
    const lock = await acquireLock(db, {name: "publish", release: "rollback:" + snap.id, takeover: Boolean(opt["takeover-lock"])});
    try {
      await switchRoot(db, FieldValue, {release: snap.id, body, count: check.total});
      console.log(JSON.stringify({reconciled: await reconcile(db, {release: snap.id, expect: check.total})}, null, 2));
    } finally { await lock.release(); }
    console.log("Switched to release " + snap.id);
    return;
  }

  if (!opt.dir) throw new Error("--dir, --rollback or --status is required");
  if (!opt.report) throw new Error("--report is required: the builder's reconciliation report (approved count)");
  const report = JSON.parse(require("node:fs").readFileSync(opt.report, "utf8"));
  const files = readDirectory(opt.dir);
  const cp = checkpoint(opt.state || String(opt.dir).replace(/\/+$/, "") + ".publish-state.json",
    {release: report.release, digest: digestFiles(files)});
  const reuse = cp.get("verified");
  const check = reuse && reuse.expect === report.released ? reuse.check : await verify(files, {expect: report.released});
  if (!check.ok) throw new Error("Release verification failed: " + check.problems.join("; "));
  if (check.release !== report.release) throw new Error("Report and release versions differ");
  if (!reuse) cp.mark("verified", {expect: report.released, check});
  else console.log("Verification reused from " + cp.file + " (same content).");
  if (opt.apply && cp.done("reconciled") && current?.release === check.release) {
    console.log("Release " + check.release + " is already published and reconciled (" + cp.get("reconciled").at + "). Nothing to do.");
    return;
  }
  const root = files["manifest.json"];
  const existingRelease = await db.collection("mpReleases").doc(check.release).get();
  if (existingRelease.exists && existingRelease.get("body") !== root) {
    throw new Error("Release version " + check.release + " already exists with different content. Use a new version.");
  }
  const names = Object.keys(files).filter(n => n !== "manifest.json");
  const snaps = await getAll(db, names.map(n => docFor(db, n)));
  const missing = names.filter((n, i) => !snaps[i].exists);
  const conflicting = names.filter((n, i) => snaps[i].exists && snaps[i].get("body") !== files[n]);
  if (conflicting.length) throw new Error(conflicting.length + " stored files differ from their hash; stop and investigate.");
  const materials = releaseMaterials(files);
  const materialSnaps = await getAll(db, materials.map(m => db.collection("mathPracticeMaterials").doc(m.id)));
  const unregistered = materials.filter((m, i) => !materialSnaps[i].exists);
  const unpublished = materials.filter((m, i) => materialSnaps[i].exists && materialSnaps[i].get("published") !== true).map(m => m.id);
  // A release replaces the live catalog as a whole: a material it leaves out disappears from every student's screen.
  // Build each release with all live units; --allow-removal is for a deliberate withdrawal only.
  const kept = new Set(materials.map(m => m.subject + "/" + m.id));
  const dropped = current?.body ? (await liveMaterials(db, current.body)).filter(id => !kept.has(id)) : [];
  if (dropped.length && !opt["allow-removal"]) {
    throw new Error("This release leaves out materials that students can use now: " + dropped.join(", ") +
      ". Include every live unit in the selected units, or pass --allow-removal for a deliberate withdrawal.");
  }
  const createMaterials = Boolean(opt["create-materials"]);
  if (opt.apply && unregistered.length && !createMaterials) throw new Error("Register new materials as unpublished with --create-materials before switching the catalog.");
  if (createMaterials && unregistered.some(m => !m.chapter)) throw new Error("A material spans several chapters; register it by hand.");
  console.log(JSON.stringify({emulator, project: opt.project, release: check.release, from: current?.release || null,
    questions: check.total, subjects: check.subjects, files: names.length, alreadyStored: names.length - missing.length,
    toWrite: missing.length, materials: materials.map(m => m.id), materialsNotRegistered: unregistered.map(m => m.id),
    materialsNotPublished: unpublished, liveMaterialsDropped: dropped, createMaterials, apply: Boolean(opt.apply)}, null, 2));
  if (unregistered.length && !createMaterials) {
    console.log("Students cannot see " + unregistered.map(m => m.id).join(", ") + " until a material document exists (--create-materials).");
  }
  if (!opt.apply) { console.log("Dry run only. Re-run with --apply to publish."); return; }
  if (cp.resumed) console.log("Resuming from " + cp.file + ": done " + Object.keys(cp.state.stages).join(", "));
  // Emulator-only test hooks: simulate a Cloud Shell disconnect after a stage, small batches, a short lock and a slow run.
  const test = emulator ? process.env : {};
  const batchLimit = Number(test.MP_TEST_BATCH) || 400;
  if (test.MP_TEST_INTERRUPT_AT) { const mark = cp.mark; cp.mark = (stage, info) => { mark(stage, info); if (stage === test.MP_TEST_INTERRUPT_AT) process.exit(75); }; }

  const lock = await acquireLock(db, {name: "publish", release: check.release, takeover: Boolean(opt["takeover-lock"]),
    ttl: Number(test.MP_LOCK_TTL_MS) || undefined});
  if (test.MP_TEST_PAUSE_MS) await new Promise(r => setTimeout(r, Number(test.MP_TEST_PAUSE_MS)));
  try {
    // Files are content-addressed and created only when missing, so a rerun writes just the rest.
    let batch = db.batch(), bytes = 0, pending = 0, written = 0;
    const commit = async () => {
      await batch.commit(); written += pending; cp.progress("written", {count: written, of: missing.length}); batch = db.batch(); bytes = pending = 0;
      console.error(`[write complete] ${written}/${missing.length}; rerun the same command to resume`);
      if (test.MP_TEST_INTERRUPT_AT === "written-partial") process.exit(75);
    };
    for (const name of missing) {
      const size = Buffer.byteLength(files[name]);
      if (pending && (bytes + size > MAX_BATCH_BYTES || pending >= batchLimit)) await commit();
      batch.create(docFor(db, name), {body: files[name], bytes: size});
      bytes += size; pending++;
    }
    if (pending) await commit();
    const stored = await getAll(db, names.map(n => docFor(db, n)));
    const bad = names.filter((n, i) => !stored[i].exists || sha(stored[i].get("body")) !== n.replace(/^index\//, "").replace(/\.json$/, ""));
    if (bad.length) throw new Error(bad.length + " files failed read-back; the live release was not changed.");
    cp.mark("written", {files: names.length, newlyWritten: written});
    if (!existingRelease.exists) {
      await db.collection("mpReleases").doc(check.release).create({body: root, count: check.total,
        previous: current?.release || null, createdAt: FieldValue.serverTimestamp(), createdBy: "admin-sdk"});
    }
    cp.mark("recorded");
    if (createMaterials) {
      const created = [];
      for (const m of unregistered) {
        // create() fails if the document appeared meanwhile, so an existing material is never overwritten.
        // A rerun recomputes `unregistered`, so materials created before an interruption are not created again.
        await db.collection("mathPracticeMaterials").doc(m.id).create({title: m.chapter + "（" + m.subject + "）", subject: m.subject,
          unit: m.subject, chapter: m.chapter, published: false, createdAt: FieldValue.serverTimestamp(), createdBy: "admin-sdk"});
        created.push(m.id);
        cp.progress("materials", {created: [...(cp.get("materials")?.created || []), m.id]});
        console.log("Registered material " + m.id + " (unpublished). Tick 公開 in the teacher screen to show it to students.");
      }
      cp.mark("materials", {created: [...new Set([...(cp.get("materials")?.created || []), ...created])]});
    }
    await lock.assertHeld(); // never switch the live root after the lock was taken over
    if (current?.release !== check.release || current?.body !== root) {
      await switchRoot(db, FieldValue, {release: check.release, body: root, count: check.total});
    }
    const previous = (await db.collection("mpReleases").doc(check.release).get()).get("previous") ?? null;
    cp.mark("switched", {previous});
    const reconciled = await reconcile(db, {release: check.release, expect: check.total});
    cp.mark("reconciled", reconciled);
    console.log(JSON.stringify({reconciled}, null, 2));
    console.log("Published release " + check.release + " (" + check.total + " questions). Previous: " + (previous || "none"));
  } finally {
    await lock.release();
  }
}

// After a publish: the live root names the release, and the release read back from Firestore verifies with the
// expected question count (every page and unit file present with its hash).
async function reconcile(db, {release, expect}) {
  const live = (await db.collection("mpCatalog").doc("current").get()).data();
  if (live?.release !== release) throw new Error("Reconcile: the live release is " + (live?.release || "none") + ", expected " + release);
  const check = await verify(await loadRelease(db, live.body), {expect});
  if (!check.ok || check.total !== expect || live.count !== expect) {
    throw new Error("Reconcile failed: " + (check.problems || []).join("; ") + " (count " + live.count + "/" + check.total + ", expected " + expect + ")");
  }
  return {release, questions: check.total, subjects: check.subjects};
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = {loadRelease, releaseMaterials, reconcile};
