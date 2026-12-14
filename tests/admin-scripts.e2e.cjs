// Emulator test for scripts/provision-staff.cjs and scripts/legacy-audit.cjs (synthetic accounts only).
// firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/admin-scripts.e2e.cjs"
const {execFileSync} = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");
const {initializeApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore} = require("firebase-admin/firestore");
const PROJECT = "demo-math-practice", ROOT = path.resolve(__dirname, "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mp-legacy-"));
const run = (script, ...a) => {
  try { return {code: 0, out: execFileSync("node", [path.join(ROOT, "scripts", script), ...a], {cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]})}; }
  catch (e) { return {code: e.status, out: String(e.stdout) + String(e.stderr)}; }
};
const results = [];
const ok = (label, cond, detail) => { results.push(label); assert.ok(cond, label + " " + (detail ?? "")); };

(async () => {
  const app = initializeApp({projectId: PROJECT});
  const auth = getAuth(app), db = getFirestore(app);
  const anon = [];
  for (let i = 0; i < 5; i++) anon.push((await auth.createUser({})).uid);
  const google = [];
  for (let i = 0; i < 2; i++) {
    const u = await auth.createUser({email: `g${i}@example.invalid`, emailVerified: true});
    await auth.updateUser(u.uid, {providerToLink: {providerId: "google.com", uid: "google-" + i, email: `g${i}@example.invalid`}});
    google.push(u.uid);
  }
  await auth.createUser({email: "p@example.invalid", password: "synthetic-only"});
  for (const [i, uid] of [anon[0], anon[1], anon[2], google[0]].entries()) await db.collection("rankings").doc("r" + i).set({uid, score: i});
  await db.collection("mpClasses").doc("2026-2-3").set({name: "2年3組", schoolYear: 2026, active: true});

  // Project guard.
  ok("refuses shared project", run("legacy-audit.cjs", "audit", "--project", "bb-education-cf310").code === 1);
  ok("refuses non-demo project on emulator", run("legacy-audit.cjs", "audit", "--project", "pc-challenge-7245a").code === 1);

  // Audit.
  const a = run("legacy-audit.cjs", "audit", "--project", PROJECT);
  ok("audit runs", a.code === 0, a.out);
  const planFile = fs.readdirSync(path.join(work, "legacy-audit")).find(f => f.startsWith("plan-"));
  const plan = JSON.parse(fs.readFileSync(path.join(work, "legacy-audit", planFile), "utf8"));
  ok("audit counts anonymous", plan.counts.anonymous === 5 && plan.counts.google === 2 && plan.counts["other:password"] === 1, JSON.stringify(plan.counts));
  ok("audit counts rankings and linkage", plan.collections.rankings === 4 && plan.linkage.rankings.byAnonymousAccount === 3);
  ok("audit output hides uids on screen", !a.out.includes(anon[0]));
  const planPath = path.join(work, "legacy-audit", planFile), hash = plan.anonymous.sha256;

  // One planned account becomes Google-linked after the audit: it must be skipped.
  await auth.updateUser(anon[4], {email: "late@example.invalid"});
  await auth.updateUser(anon[4], {providerToLink: {providerId: "google.com", uid: "google-late", email: "late@example.invalid"}});
  ok("delete requires confirmation hash", run("legacy-audit.cjs", "delete-anonymous", "--project", PROJECT, "--plan", planPath, "--confirm", "x", "--apply").code === 1);
  const dry = run("legacy-audit.cjs", "delete-anonymous", "--project", PROJECT, "--plan", planPath, "--confirm", hash);
  ok("dry run deletes nothing", dry.code === 0 && (await auth.listUsers()).users.length === 8, dry.out);
  ok("dry run skips newly linked account", /"stillAnonymous": 4/.test(dry.out) && /"google": 1/.test(dry.out), dry.out);
  const real = run("legacy-audit.cjs", "delete-anonymous", "--project", PROJECT, "--plan", planPath, "--confirm", hash, "--apply");
  ok("apply deletes only anonymous", real.code === 0 && /"deleted": 4/.test(real.out), real.out);
  const left = (await auth.listUsers()).users;
  ok("google and password accounts kept", left.length === 4 && google.every(uid => left.some(u => u.uid === uid)));
  ok("Firestore untouched by Auth deletion", (await db.collection("rankings").count().get()).data().count === 4);
  const v = run("legacy-audit.cjs", "verify", "--project", PROJECT, "--plan", planPath);
  ok("verify passes", v.code === 0 && /"ok": true/.test(v.out), v.out);

  // Rankings: backup, guarded deletion.
  const b = run("legacy-audit.cjs", "backup-rankings", "--project", PROJECT);
  const backup = path.join(work, "legacy-audit", fs.readdirSync(path.join(work, "legacy-audit")).find(f => f.startsWith("rankings-backup-")));
  ok("backup written", b.code === 0 && JSON.parse(fs.readFileSync(backup, "utf8")).count === 4);
  ok("delete-rankings needs matching count", run("legacy-audit.cjs", "delete-rankings", "--project", PROJECT, "--backup", backup, "--confirm", "3", "--apply").code === 1);
  await db.collection("rankings").doc("late").set({uid: "x"});
  ok("delete-rankings refuses unbacked documents", run("legacy-audit.cjs", "delete-rankings", "--project", PROJECT, "--backup", backup, "--confirm", "4", "--apply").code === 1);
  await db.collection("rankings").doc("late").delete();
  ok("delete-rankings dry run", run("legacy-audit.cjs", "delete-rankings", "--project", PROJECT, "--backup", backup, "--confirm", "4").code === 0
    && (await db.collection("rankings").count().get()).data().count === 4);
  ok("delete-rankings apply", run("legacy-audit.cjs", "delete-rankings", "--project", PROJECT, "--backup", backup, "--confirm", "4", "--apply").code === 0
    && (await db.collection("rankings").count().get()).data().count === 0);

  // Staff provisioning.
  ok("provision refuses unknown email", run("provision-staff.cjs", "--project", PROJECT, "--email", "none@example.invalid", "--role", "admin").code === 1);
  ok("provision refuses non-Google account", run("provision-staff.cjs", "--project", PROJECT, "--email", "p@example.invalid", "--role", "admin", "--apply").code === 1);
  ok("provision dry run writes nothing", run("provision-staff.cjs", "--project", PROJECT, "--email", "g0@example.invalid", "--role", "admin").code === 0
    && !(await db.collection("mpAccess").doc(google[0]).get()).exists);
  ok("provision admin", run("provision-staff.cjs", "--project", PROJECT, "--email", "g0@example.invalid", "--role", "admin", "--apply").code === 0
    && (await db.collection("mpAccess").doc(google[0]).get()).data().role === "admin");
  ok("teacher needs known class", run("provision-staff.cjs", "--project", PROJECT, "--email", "g1@example.invalid", "--role", "teacher", "--classes", "2026-9-9", "--apply").code === 1);
  ok("provision teacher", run("provision-staff.cjs", "--project", PROJECT, "--email", "g1@example.invalid", "--role", "teacher", "--classes", "2026-2-3", "--apply").code === 0
    && (await db.collection("mpAccess").doc(google[1]).get()).data().classIds[0] === "2026-2-3");
  await db.collection("mpAccess").doc(google[1]).set({role: "student", status: "approved"});
  ok("student account cannot become staff", run("provision-staff.cjs", "--project", PROJECT, "--email", "g1@example.invalid", "--role", "admin", "--apply").code === 1);
  ok("revoke staff", run("provision-staff.cjs", "--project", PROJECT, "--email", "g0@example.invalid", "--role", "none", "--apply").code === 0
    && (await db.collection("mpAccess").doc(google[0]).get()).data().status === "suspended");
  console.log(JSON.stringify({adminScriptChecks: results.length, passed: results.length}));
  fs.rmSync(work, {recursive: true, force: true});
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
