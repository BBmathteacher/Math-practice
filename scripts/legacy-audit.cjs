#!/usr/bin/env node
// Legacy PC-challenge clean-up for pc-challenge-7245a. Each step is separate and nothing is deleted by default.
// Output files go to ./legacy-audit/ (git-ignored). They contain UIDs only; keep them off public places.
//
//  1. audit                       counts Authentication users by type and legacy Firestore collections; writes a plan
//  2. backup-rankings             copies the rankings collection to a local JSON file (before any Firestore deletion)
//  3. delete-anonymous --plan F --confirm HASH [--apply]
//                                 deletes only accounts listed in the plan that are STILL anonymous (no provider, no
//                                 email, no phone). Google-linked accounts are never deleted. Dry run without --apply.
//  4. delete-rankings --backup F --confirm COUNT [--apply]
//                                 deletes rankings documents only if the backup still matches. Separate from step 3.
//  5. verify --plan F             confirms no planned anonymous account remains and Google accounts are untouched.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const {args, connect} = require("./admin-target.cjs");
const OUT = path.resolve(process.cwd(), "legacy-audit");
const LEGACY = ["rankings", "users", "scores", "results"];
const MATH_PRACTICE = ["mpAccess", "mpRoster", "mpClasses", "mpSettings", "mathPracticeMaterials", "mathPracticeQuestions",
  "mathPracticeAttempts", "mathPracticeReports", "mpTrialClasses"];

const kind = user => {
  const providers = user.providerData.map(p => p.providerId);
  if (providers.includes("google.com")) return "google";
  if (!providers.length && !user.email && !user.phoneNumber) return "anonymous";
  return "other:" + (providers.join("+") || "unknown");
};
const digest = uids => crypto.createHash("sha256").update([...uids].sort().join("\n")).digest("hex");
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
function write(name, body) {
  fs.mkdirSync(OUT, {recursive: true, mode: 0o700});
  const file = path.join(OUT, name);
  fs.writeFileSync(file, JSON.stringify(body, null, 2), {mode: 0o600});
  return file;
}
async function* users(auth) {
  let token;
  do { const page = await auth.listUsers(1000, token); yield* page.users; token = page.pageToken; } while (token);
}

async function audit({auth, db}, project) {
  const counts = {}, anonymous = [], createdRange = {}, signInRange = {};
  for await (const user of users(auth)) {
    const k = kind(user);
    counts[k] = (counts[k] || 0) + 1;
    const created = user.metadata.creationTime && new Date(user.metadata.creationTime).toISOString().slice(0, 10);
    const last = user.metadata.lastSignInTime && new Date(user.metadata.lastSignInTime).toISOString().slice(0, 10);
    for (const [range, day] of [[createdRange, created], [signInRange, last]]) {
      if (!day) continue;
      range[k] ??= {from: day, to: day};
      if (day < range[k].from) range[k].from = day;
      if (day > range[k].to) range[k].to = day;
    }
    if (k === "anonymous") anonymous.push(user.uid);
  }
  const collections = {}, linkage = {};
  const anon = new Set(anonymous);
  for (const name of [...LEGACY, ...MATH_PRACTICE]) {
    collections[name] = (await db.collection(name).count().get()).data().count;
  }
  const topLevel = (await db.listCollections()).map(c => c.id).sort();
  if (collections.rankings) {
    // Field names only (no values) and how many ranking documents point at anonymous accounts.
    const fields = new Set(); let byAnonymous = 0, notAnonymous = 0;
    for (const doc of (await db.collection("rankings").get()).docs) {
      const row = doc.data(); Object.keys(row).forEach(k => fields.add(k));
      const uid = typeof row.uid === "string" ? row.uid : typeof row.userId === "string" ? row.userId : doc.id;
      if (anon.has(uid)) byAnonymous++; else notAnonymous++;
    }
    linkage.rankings = {fieldNames: [...fields].sort(), byAnonymousAccount: byAnonymous, notAnonymousOrUnknown: notAnonymous};
  }
  const plan = {project, createdAt: new Date().toISOString(), counts, created: createdRange, lastSignIn: signInRange,
    collections, topLevelCollections: topLevel, linkage, anonymous: {count: anonymous.length, sha256: digest(anonymous), uids: anonymous}};
  const file = write(`plan-${stamp()}.json`, plan);
  const {uids, ...summary} = plan.anonymous;
  console.log(JSON.stringify({...plan, anonymous: summary, planFile: file}, null, 2));
  console.log(`\nNext: review the plan. Deleting anonymous accounts needs: delete-anonymous --plan ${file} --confirm ${summary.sha256}`);
}

async function backupRankings({db}, project) {
  const rows = (await db.collection("rankings").get()).docs.map(doc => ({id: doc.id, data: doc.data()}));
  const body = {project, collection: "rankings", createdAt: new Date().toISOString(), count: rows.length, rows};
  body.sha256 = crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  const file = write(`rankings-backup-${stamp()}.json`, body);
  console.log(JSON.stringify({count: rows.length, sha256: body.sha256, file}, null, 2));
}

async function deleteAnonymous({auth}, opt) {
  const plan = JSON.parse(fs.readFileSync(opt.plan, "utf8"));
  if (plan.project !== opt.project) throw new Error("Plan was made for another project");
  if (digest(plan.anonymous.uids) !== plan.anonymous.sha256 || opt.confirm !== plan.anonymous.sha256) {
    throw new Error("--confirm must equal the plan's anonymous.sha256 (shown by audit)");
  }
  const targets = [], skipped = {};
  for (let i = 0; i < plan.anonymous.uids.length; i += 100) {
    const result = await auth.getUsers(plan.anonymous.uids.slice(i, i + 100).map(uid => ({uid})));
    for (const user of result.users) {
      const k = kind(user);
      if (k === "anonymous") targets.push(user.uid); else skipped[k] = (skipped[k] || 0) + 1; // linked since the audit
    }
    skipped.missing = (skipped.missing || 0) + result.notFound.length;
  }
  console.log(JSON.stringify({planned: plan.anonymous.count, stillAnonymous: targets.length, skipped, apply: Boolean(opt.apply)}, null, 2));
  if (!opt.apply) { console.log("Dry run only. Nothing deleted. Re-run with --apply after administrator approval."); return; }
  let deleted = 0; const errors = [];
  for (let i = 0; i < targets.length; i += 1000) {
    const r = await auth.deleteUsers(targets.slice(i, i + 1000));
    deleted += r.successCount; errors.push(...r.errors.map(e => e.error?.code || "error"));
  }
  const file = write(`delete-anonymous-${stamp()}.json`, {project: opt.project, plan: opt.plan, deleted, errors, targets});
  console.log(JSON.stringify({deleted, errors: errors.length, log: file}, null, 2));
}

async function deleteRankings({db}, opt) {
  const backup = JSON.parse(fs.readFileSync(opt.backup, "utf8"));
  if (backup.project !== opt.project || backup.collection !== "rankings") throw new Error("Backup does not match");
  if (String(backup.count) !== String(opt.confirm)) throw new Error("--confirm must equal the backup count");
  const live = (await db.collection("rankings").get()).docs;
  const backedUp = new Set(backup.rows.map(r => r.id));
  const notBackedUp = live.filter(doc => !backedUp.has(doc.id)).length;
  console.log(JSON.stringify({live: live.length, backup: backup.count, notBackedUp, apply: Boolean(opt.apply)}, null, 2));
  if (notBackedUp) throw new Error("Documents were added after the backup. Take a new backup first.");
  if (!opt.apply) { console.log("Dry run only. Nothing deleted."); return; }
  for (let i = 0; i < live.length; i += 400) {
    const batch = db.batch(); live.slice(i, i + 400).forEach(doc => batch.delete(doc.ref)); await batch.commit();
  }
  console.log(JSON.stringify({deleted: live.length, remaining: (await db.collection("rankings").count().get()).data().count}));
}

async function verify({auth}, opt) {
  const plan = JSON.parse(fs.readFileSync(opt.plan, "utf8"));
  let remaining = 0;
  for (let i = 0; i < plan.anonymous.uids.length; i += 100) {
    const r = await auth.getUsers(plan.anonymous.uids.slice(i, i + 100).map(uid => ({uid})));
    remaining += r.users.filter(u => kind(u) === "anonymous").length;
  }
  const counts = {};
  for await (const user of users(auth)) counts[kind(user)] = (counts[kind(user)] || 0) + 1;
  const google = {before: plan.counts.google || 0, after: counts.google || 0};
  console.log(JSON.stringify({plannedAnonymousRemaining: remaining, counts, google,
    ok: remaining === 0 && google.after >= google.before}, null, 2));
  if (remaining || google.after < google.before) process.exit(2);
}

async function main() {
  const opt = args(), command = opt._[0] || "audit";
  const ctx = connect(opt.project);
  if (command === "audit") return audit(ctx, opt.project);
  if (command === "backup-rankings") return backupRankings(ctx, opt.project);
  if (command === "delete-anonymous") return deleteAnonymous(ctx, opt);
  if (command === "delete-rankings") return deleteRankings(ctx, opt);
  if (command === "verify") return verify(ctx, opt);
  throw new Error("Unknown command " + command);
}
main().catch(error => { console.error("ERROR:", error.message); process.exit(1); });
