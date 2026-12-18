// Emulator test for scripts/provision-staff.cjs, scripts/legacy-audit.cjs and scripts/publish-bank.cjs (synthetic data only).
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
  // Question release: dry run, publish, idempotent re-run, refusals and rollback.
  const {buildRelease, writeRelease} = require("../question-bank-build.cjs");
  const {inventory} = require("./fixtures/synthetic-bank.cjs");
  const UNITS = [["数学A", "m1", "c", "s", "u1", 3], ["数学Ⅱ", "m2", "c", "s", "u2", 2]];
  const release = (version, units, name = version) => {
    const {rows, ledger} = inventory(units);
    const built = buildRelease(rows, ledger, units.map(u => u.slice(0, 5)), version);
    const dir = path.join(work, name);
    writeRelease(built, dir);
    fs.writeFileSync(dir + ".report.json", JSON.stringify(built.report));
    return {dir, report: dir + ".report.json", built};
  };
  const publish = (r, ...extra) => run("publish-bank.cjs", "--project", PROJECT, "--dir", r.dir, "--report", r.report, ...extra);
  const r1 = release("r1", UNITS), r2 = release("r2", [...UNITS, ["数学A", "m1", "c", "s", "u3", 2]]);
  const live = async () => (await db.collection("mpCatalog").doc("current").get()).data();
  ok("publish refuses shared project", run("publish-bank.cjs", "--project", "bb-education-cf310", "--dir", r1.dir, "--report", r1.report, "--apply").code === 1);
  ok("publish dry run writes nothing", publish(r1).code === 0 && !(await live()) && (await db.collection("mpUnits").get()).empty);
  const blocked = publish(r1, "--apply");
  ok("unregistered material blocks apply", blocked.code === 1 && /Register new materials/.test(blocked.out) && !(await live()), blocked.out);
  const first = publish(r1, "--apply", "--create-materials");
  ok("publish r1", first.code === 0 && (await live()).release === "r1" && (await live()).count === 5, first.out);
  ok("first release creates unpublished materials", (await db.collection("mathPracticeMaterials").doc("m2").get()).data().published === false);
  ok("re-publishing the same release writes nothing new", /"toWrite": 0/.test(publish(r1).out));
  const tampered = release("r3", UNITS);
  const unit = fs.readdirSync(tampered.dir).find(n => /^[a-f0-9]{64}\.json$/.test(n));
  fs.writeFileSync(path.join(tampered.dir, unit), fs.readFileSync(path.join(tampered.dir, unit), "utf8").replace("合成", "改変"));
  ok("tampered release refused", publish(tampered, "--apply").code === 1 && (await live()).release === "r1");
  const missing = release("r4", UNITS);
  fs.rmSync(path.join(missing.dir, fs.readdirSync(missing.dir).find(n => /^[a-f0-9]{64}\.json$/.test(n))));
  ok("release with a missing file refused", publish(missing, "--apply").code === 1 && (await live()).release === "r1");
  const wrongCount = {...r2, report: path.join(work, "wrong.json")};
  fs.writeFileSync(wrongCount.report, JSON.stringify({...r2.built.report, released: 99}));
  ok("count mismatch with the approval ledger refused", publish(wrongCount, "--apply").code === 1);
  ok("publish reports materials students cannot see yet", /"materialsNotPublished": \[\s*"m1",\s*"m2"\s*\]/.test(publish(r2).out));
  await db.collection("mathPracticeMaterials").doc("m1").set({title: "既存の教材", subject: "数学A", published: true, dailyChallenge: {enabled: true}});
  ok("publish r2", publish(r2, "--apply", "--create-materials").code === 0 && (await live()).release === "r2" && (await live()).count === 7);
  const m1 = (await db.collection("mathPracticeMaterials").doc("m1").get()).data(), m2 = (await db.collection("mathPracticeMaterials").doc("m2").get()).data();
  ok("an existing material is left unchanged", m1.title === "既存の教材" && m1.published === true && m1.dailyChallenge.enabled === true);
  ok("a missing material is created unpublished", m2.title === "c（数学Ⅱ）" && m2.subject === "数学Ⅱ" && m2.chapter === "c" && m2.published === false);
  const diag = run("diagnose-delivery.cjs", "--project", PROJECT);
  const report = diag.code === 0 ? JSON.parse(diag.out) : {problems: [], materials: []};
  ok("diagnosis is read-only and finds the unpublished material", diag.code === 0
    && report.materials.find(m => m.id === "m1")?.studentsSee === true && report.materials.find(m => m.id === "m2")?.studentsSee === false
    && report.problems.some(p => p.includes("非公開") && p.includes("m2")) && !report.problems.some(p => p.includes("m1")), report.problems);
  const dropsMath2 = release("r5", [["数学A", "m1", "c", "s", "u1", 3], ["数学C", "m3", "c", "s", "u4", 2]]);
  const refused = publish(dropsMath2, "--apply");
  ok("release leaving out a live material refused", refused.code === 1 && /数学Ⅱ\/m2/.test(refused.out) && (await live()).release === "r2");
  ok("--allow-removal lets a deliberate withdrawal through (dry run)", publish(dropsMath2, "--allow-removal").code === 0 && (await live()).release === "r2");
  const conflict = release("r1", [["数学A", "m1", "c", "s", "u9", 1]], "r1-other");
  ok("reusing a version for different content refused", publish(conflict, "--apply").code === 1 && (await live()).release === "r2");
  ok("rollback dry run keeps r2", run("publish-bank.cjs", "--project", PROJECT, "--rollback", "r1").code === 0 && (await live()).release === "r2");
  ok("rollback to r1", run("publish-bank.cjs", "--project", PROJECT, "--rollback", "r1", "--apply").code === 0 && (await live()).release === "r1");
  ok("nothing was deleted by publish or rollback", (await db.collection("mpUnits").get()).size ===
    Object.keys(r2.built.files).filter(n => /^[a-f0-9]{64}\.json$/.test(n)).length);
  ok("unknown rollback target refused", run("publish-bank.cjs", "--project", PROJECT, "--rollback", "r9", "--apply").code === 1);

  // Cloud Shell interruption and resume (P0): checkpoints, lock, automatic reconciliation.
  const runEnv = (env, ...a) => {
    try { return {code: 0, out: execFileSync("node", [path.join(ROOT, "scripts", "publish-bank.cjs"), "--project", PROJECT, ...a],
      {cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: {...process.env, ...env}})}; }
    catch (e) { return {code: e.status, out: String(e.stdout) + String(e.stderr)}; }
  };
  const state = r => JSON.parse(fs.readFileSync(r.dir + ".publish-state.json", "utf8"));
  const BIG = [["数学A", "m1", "c", "s", "u1", 3], ["数学Ⅱ", "m2", "c", "s", "u2", 2], ["数学A", "m1", "c", "s", "u5", 2],
    ["数学A", "m1", "c", "s", "u6", 2], ["数学A", "m1", "c", "s", "u7", 2], ["数学Ⅱ", "m2", "c", "s", "u8", 2]];
  const r6 = release("r6", BIG);
  const cut = runEnv({MP_TEST_BATCH: "2", MP_TEST_INTERRUPT_AT: "written-partial"}, "--dir", r6.dir, "--report", r6.report, "--apply");
  ok("interrupted while writing files: the live release is unchanged", cut.code === 75 && (await live()).release === "r1" && state(r6).stages.written.count === 2);
  const locked = runEnv({}, "--dir", r6.dir, "--report", r6.report, "--apply");
  ok("a second run is refused while the interrupted run's lock is valid", locked.code === 1 && /Another publish is running/.test(locked.out) && (await live()).release === "r1", locked.out);
  const resumed = runEnv({}, "--dir", r6.dir, "--report", r6.report, "--apply", "--takeover-lock");
  ok("resume reuses the verification, writes only the rest and switches", resumed.code === 0 && /Verification reused/.test(resumed.out)
    && /Resuming from/.test(resumed.out) && (await live()).release === "r6", resumed.out);
  ok("resume is reconciled automatically", /"reconciled"/.test(resumed.out) && state(r6).stages.reconciled.questions === 13);
  const r7 = release("r7", [...BIG, ["数学A", "m1", "c", "s", "u9", 1]]);
  const cut2 = runEnv({MP_TEST_INTERRUPT_AT: "switched", MP_LOCK_TTL_MS: "1500"}, "--dir", r7.dir, "--report", r7.report, "--apply");
  ok("interrupted after the switch: live is the new release, not yet reconciled", cut2.code === 75 && (await live()).release === "r7" && !state(r7).stages.reconciled);
  await new Promise(r => setTimeout(r, 2000));
  const after = runEnv({}, "--dir", r7.dir, "--report", r7.report, "--apply");
  ok("an expired lock is taken over and the run finishes without writing again", after.code === 0 && state(r7).stages.written.newlyWritten === 0
    && state(r7).stages.reconciled && (await live()).release === "r7", after.out);
  ok("a finished publish run again does nothing", /Nothing to do/.test(runEnv({}, "--dir", r7.dir, "--report", r7.report, "--apply").out));
  ok("the lock is released after a run", !(await db.collection("mpOps").doc("publish").get()).exists);
  // Two runs at the same time: exactly one publishes.
  const {spawn} = require("node:child_process");
  const r8 = release("r8", [...BIG, ["数学A", "m1", "c", "s", "u10", 1]]), r9 = release("r9", [...BIG, ["数学A", "m1", "c", "s", "u11", 1]]);
  const start = (r, env) => new Promise(resolve => {
    const child = spawn("node", [path.join(ROOT, "scripts", "publish-bank.cjs"), "--project", PROJECT, "--dir", r.dir, "--report", r.report, "--apply"],
      {cwd: work, env: {...process.env, ...env}});
    let out = ""; child.stdout.on("data", d => out += d); child.stderr.on("data", d => out += d);
    child.on("close", code => resolve({code, out}));
  });
  const firstRun = start(r8, {MP_TEST_PAUSE_MS: "4000"});
  await new Promise(r => setTimeout(r, 2500));
  const [a8, a9] = await Promise.all([firstRun, start(r9, {})]);
  ok("two publishes at the same time: the second is refused", a8.code === 0 && a9.code === 1 && /Another publish is running/.test(a9.out)
    && (await live()).release === "r8", a8.out + a9.out);
  // Private package registration: synthetic data, no original bodies.
  const privatePayload = {schemaVersion: 2, materials: [{id:"private-c", title:"合成教材", subject:"数学C", chapter:"ベクトル"}], questions: [{id:"private-c-1", materialId:"private-c", kind:"演習", text:"合成問題", choices:["1","2","3","4"], answer:0, explanation:"合成解説", classification:{subject:"数学C",chapter:"ベクトル",section:"平面",subunit:"成分"}}]};
  const packagePath = path.join(work, "private.json");
  const packageBody = JSON.stringify(privatePayload);
  fs.writeFileSync(packagePath, packageBody);
  const checksum = require("node:crypto").createHash("sha256").update(packageBody).digest("hex");
  const register = (...extra) => run("register-private-bank.cjs", "--project", PROJECT, "--package", packagePath, "--sha256", checksum, ...extra);
  const privateRef = db.collection("mathPracticeQuestions").doc("private-c-1");
  const privateMaterial = db.collection("mathPracticeMaterials").doc("private-c");
  const beforePrivate = await live();
  const refusedBudget = register("--apply", "--max-documents", "1");
  ok("private import over budget refuses before writes", refusedBudget.code === 1
    && !(await privateRef.get()).exists && !(await privateMaterial.get()).exists, refusedBudget.out);
  const boundedDry = register("--max-documents", "2");
  ok("bounded private dry-run estimates four document reads and two possible writes", boundedDry.code === 0
    && JSON.parse(boundedDry.out).registrationReadRequestsEstimate === 4
    && JSON.parse(boundedDry.out).registrationWriteUpperBound === 2
    && !(await privateRef.get()).exists && !(await privateMaterial.get()).exists, boundedDry.out);
  const privateDry = register();
  ok("private import dry run", privateDry.code === 0 && !(await privateRef.get()).exists && !(await privateMaterial.get()).exists, privateDry.out);
  const privateApply = register("--apply", "--max-documents", "2");
  ok("private import creates unpublished documents", privateApply.code === 0 && (await privateRef.get()).get("published") === false && (await privateMaterial.get()).get("published") === false, privateApply.out);
  const privateAgain = register("--apply", "--max-documents", "2");
  ok("private import rerun skips existing documents", privateAgain.code === 0 && /"created": 0/.test(privateAgain.out), privateAgain.out);
  await privateRef.update({subunit:"changed"});
  const privateClassificationConflict = register("--apply", "--max-documents", "2");
  ok("bounded private import refuses classification conflict", privateClassificationConflict.code === 1
    && (await privateRef.get()).get("subunit") === "changed", privateClassificationConflict.out);
  await privateRef.update({subunit:"成分",text:"changed"});
  const privateConflict = register("--apply");
  ok("private import refuses conflicting existing ID", privateConflict.code === 1 && (await privateRef.get()).get("text") === "changed", privateConflict.out);
  ok("private import leaves live release untouched", (await live()).body === beforePrivate.body && (await live()).release === beforePrivate.release);
  // Registration gateway transport, using synthetic data and a mock identity verifier only.
  const {makeServer} = require("../scripts/private-bank-gateway.cjs");
  const gatewayPayload = JSON.parse(packageBody.replaceAll("private-c","gateway-c"));
  const gateRaw = Buffer.from(JSON.stringify(gatewayPayload));
  const gateSha = require("node:crypto").createHash("sha256").update(gateRaw).digest("hex");
  const gateRef = db.collection("mathPracticeQuestions").doc("gateway-c-1");
  const gateMaterial = db.collection("mathPracticeMaterials").doc("gateway-c");
  let gateConnects = 0;
  const gate = makeServer({maxDocuments:2,allowedMaterials:new Set(["gateway-c"]),
    authorize: async token => token === "synthetic-token", connect: async () => {
      gateConnects++; return {db,timestamp:()=>require("firebase-admin/firestore").FieldValue.serverTimestamp()};
    }});
  await new Promise(resolve=>gate.listen(0,"127.0.0.1",resolve));
  try {
    const gatePost = (authorization,body=gateRaw,hash=gateSha) => fetch("http://127.0.0.1:"+gate.address().port+"/v1/register-private",{
      method:"POST",headers:{authorization,"x-mp-operation":"create-private","content-type":"application/json","x-mp-sha256":hash},body});
    const denied = await gatePost("Bearer wrong");
    ok("gateway rejects wrong identity without DB initialization",denied.status===403 && gateConnects===0 && !(await gateRef.get()).exists);
    const firstGate = await gatePost("Bearer synthetic-token");
    const firstReport = await firstGate.json();
    ok("gateway creates two non-public docs",firstGate.status===200 && firstReport.created===2 && (await gateRef.get()).get("published")===false && (await gateMaterial.get()).get("published")===false,firstReport);
    const replayGate = await gatePost("Bearer synthetic-token");
    const replayReport = await replayGate.json();
    ok("gateway replay creates zero documents",replayGate.status===200 && replayReport.created===0 && replayReport.skipped===2,replayReport);
    const altered=JSON.parse(gateRaw);altered.questions[0].text="changed";
    const alteredRaw=Buffer.from(JSON.stringify(altered));
    const conflictGate=await gatePost("Bearer synthetic-token",alteredRaw,require("node:crypto").createHash("sha256").update(alteredRaw).digest("hex"));
    ok("gateway refuses conflicting ID",conflictGate.status===409 && (await gateRef.get()).get("text")===gatewayPayload.questions[0].text);
    ok("gateway leaves live catalog untouched",(await live()).body===beforePrivate.body && (await live()).release===beforePrivate.release);
  } finally { await new Promise(resolve=>gate.close(resolve)); }
  console.log(JSON.stringify({adminScriptChecks: results.length, passed: results.length}));
  fs.rmSync(work, {recursive: true, force: true});
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
