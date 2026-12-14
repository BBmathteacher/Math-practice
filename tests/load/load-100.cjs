// Load test: 1 teacher, 100 students on the local Auth/Firestore emulators (demo project, synthetic data only).
// Each student is an independent client instance that makes the same Firestore calls as the app
// (firebase-auth.js login checks, app.js loadCloudData, answer-save.js save-and-confirm).
//   NODE_PATH=<dir with firebase@12> firebase emulators:exec --only auth,firestore --project demo-math-practice \
//     "node tests/load/load-100.cjs"
// Emulator latency is not production latency. Counts are client-observed document reads/writes; rule-evaluation
// reads are added separately as an estimate (see docs/load-test-2026-12-14.md).
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const {initializeApp, deleteApp} = require("firebase/app");
const {getAuth, connectAuthEmulator, signInWithCredential, GoogleAuthProvider} = require("firebase/auth");
const fsdk = require("firebase/firestore");
const {getFirestore, connectFirestoreEmulator, doc, collection, query, where, limit, getDocFromServer, getDocsFromServer,
  onSnapshot, writeBatch, setDoc, serverTimestamp, Timestamp, orderBy} = fsdk;

const PROJECT = "demo-math-practice", STUDENTS = Number(process.env.STUDENTS || 100);
const CLASSES = ["2026-load-1", "2026-load-2", "2026-load-3"], MATERIALS = 5;
const OUT = process.env.LOAD_OUT || path.join(__dirname, "..", "..", "docs", "load-test-2026-12-14.json");
const cfg = {apiKey: "demo", authDomain: PROJECT + ".firebaseapp.com", projectId: PROJECT, appId: "demo"};
const today = () => new Date().toLocaleDateString("sv-SE", {timeZone: "Asia/Tokyo"});

// ---- counters ------------------------------------------------------------------------------------
const phases = {};
let phase = null;
function begin(name) { phase = phases[name] = {reads: 0, writes: 0, requests: 0, errors: 0, ms: 0, latencies: [], errorCodes: {}}; phase.t0 = Date.now(); }
function end() { phase.ms = Date.now() - phase.t0; delete phase.t0; const l = phase.latencies.sort((a, b) => a - b);
  phase.p50 = l[Math.floor(l.length * 0.5)] ?? null; phase.p95 = l[Math.floor(l.length * 0.95)] ?? null; phase.max = l.at(-1) ?? null;
  phase.operations = l.length; delete phase.latencies; }
async function timed(fn, {reads = 0, writes = 0} = {}) {
  const t = Date.now(); phase.requests++;
  try { const r = await fn(); phase.latencies.push(Date.now() - t); phase.reads += typeof reads === "function" ? reads(r) : reads; phase.writes += writes; return r; }
  catch (e) { phase.errors++; phase.errorCodes[e.code || e.message] = (phase.errorCodes[e.code || e.message] || 0) + 1; throw e; }
}
// Firestore bills at least one read for a query that returns nothing.
const queryReads = snap => Math.max(1, snap.size);

async function owner(method, docPath, fields) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`,
    {method, headers: {"Content-Type": "application/json", Authorization: "Bearer owner"}, body: JSON.stringify({fields})});
  if (!res.ok) throw new Error(method + " " + docPath + " " + res.status);
}
const sv = x => typeof x === "boolean" ? {booleanValue: x} : typeof x === "number" ? {integerValue: String(x)}
  : Array.isArray(x) ? {arrayValue: {values: x.map(sv)}} : {stringValue: x};
const enc = row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, sv(v)]));

async function client(label, i) {
  const app = initializeApp(cfg, label + "-" + i);
  const auth = getAuth(app); connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings: true});
  const db = getFirestore(app); connectFirestoreEmulator(db, "127.0.0.1", 8080);
  const token = JSON.stringify({sub: label + "-" + i + "-" + crypto.randomUUID(), email: `${label}${i}-${crypto.randomUUID().slice(0, 6)}@example.invalid`, email_verified: true});
  const {user} = await signInWithCredential(auth, GoogleAuthProvider.credential(token));
  return {app, auth, db, user, unsub: []};
}

// app.js / firebase-auth.js login sequence for an approved student.
async function login(c, {cursor = null} = {}) {
  const access = await timed(() => getDocFromServer(doc(c.db, "mpAccess", c.user.uid)), {reads: 1});
  await timed(() => getDocFromServer(doc(c.db, "mpSettings", "access")), {reads: 1});
  for (const ref of [doc(c.db, "mpAccess", c.user.uid), doc(c.db, "mpSettings", "access")]) {
    await timed(() => new Promise((resolve, reject) => { const stop = onSnapshot(ref, resolve, reject); c.unsub.push(stop); }), {reads: 1});
  }
  await timed(() => getDocsFromServer(query(collection(c.db, "mathPracticeMaterials"), where("published", "==", true))), {reads: queryReads});
  const owned = query(collection(c.db, "mathPracticeAttempts"), where("uid", "==", c.user.uid));
  const history = await timed(() => getDocsFromServer(cursor ? query(owned, where("createdAt", ">=", cursor)) : owned), {reads: queryReads});
  c.profile = access.data();
  return history.size;
}

// answer-save.js: write, then confirm from the server.
async function answer(c) {
  const ref = doc(c.db, "mathPracticeAttempts", crypto.randomUUID());
  const record = {uid: c.user.uid, classId: c.profile.classId, studentEmail: c.user.email, date: today(), materialId: "load-m0",
    materialTitle: "負荷試験", questionId: "load-q" + Math.floor(Math.random() * 300), subject: "数学A", chapter: "場合の数と確率",
    section: "負荷", subunit: "負荷", problemNumber: "", kind: "類題", correct: Math.random() < 0.7, selected: Math.floor(Math.random() * 4),
    practiceMode: "normal", reviewKey: "", createdAt: serverTimestamp()};
  await timed(() => setDoc(ref, record, {merge: true}), {writes: 1});
  const back = await timed(() => getDocFromServer(ref), {reads: 1});
  if (!back.exists() || back.data().correct !== record.correct) throw new Error("confirm mismatch");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const started = Date.now();
  for (const [i, id] of CLASSES.entries()) await owner("PATCH", `mpClasses/${id}`, enc({name: "負荷" + (i + 1), schoolYear: 2026, active: true}));
  // One class code per class (the teacher shows it; a student needs it to apply).
  const CODES = Object.fromEntries(CLASSES.map((id, i) => [id, "KDCD2" + "ABC"[i]]));
  for (const id of CLASSES) await owner("PATCH", `mpClassCodes/${CODES[id]}`, enc({classId: id, active: true}));
  for (let m = 0; m < MATERIALS; m++) await owner("PATCH", `mathPracticeMaterials/load-m${m}`, enc({title: "教材" + m, unit: "数学A", published: true}));
  const teacher = await client("teacher", 0);
  await owner("PATCH", `mpAccess/${teacher.user.uid}`, enc({role: "teacher", status: "approved", classIds: CLASSES}));

  begin("signIn100");
  const students = await Promise.all(Array.from({length: STUDENTS}, (_, i) => timed(() => client("student", i))));
  end();

  begin("register100");
  await Promise.all(students.map((c, i) => timed(async () => {
    const classId = CLASSES[i % CLASSES.length], number = Math.floor(i / CLASSES.length) + 1;
    const b = writeBatch(c.db);
    b.set(doc(c.db, "mpAccess", c.user.uid), {role: "student", status: "pending", name: "負荷 生徒" + i, classId, number, code: CODES[classId], createdAt: serverTimestamp()});
    b.set(doc(c.db, "mpRoster", classId + "_" + number), {uid: c.user.uid, classId, number});
    await b.commit();
  }, {writes: 2})));
  end();

  begin("teacherApprove100");
  for (const classId of CLASSES) {
    const snap = await timed(() => getDocsFromServer(query(collection(teacher.db, "mpAccess"), where("classId", "==", classId),
      where("role", "==", "student"), limit(100))), {reads: queryReads});
    for (const d of snap.docs) {
      await timed(() => setDoc(d.ref, {status: "approved", updatedAt: serverTimestamp(), updatedBy: teacher.user.uid}, {merge: true}), {writes: 1});
    }
  }
  end();

  begin("firstLogin100");
  await Promise.all(students.map(c => login(c)));
  end();

  const counts = new Map(students.map(c => [c.user.uid, 0]));
  const results = {};
  for (const n of [10, 30, 50]) {
    // A 50-minute class compressed: each student answers n questions with random gaps (Emulator wall time ~seconds).
    begin("practice" + n);
    await Promise.all(students.map(async c => {
      for (let k = 0; k < n; k++) { await sleep(Math.random() * 40); await answer(c); counts.set(c.user.uid, counts.get(c.user.uid) + 1); }
    }));
    end();
    results["practice" + n] = phases["practice" + n];
  }

  // Integrity: every student's records exactly as many as answered, all tagged with the student's class.
  begin("integrityCheck");
  let missing = 0, duplicates = 0, wrongClass = 0;
  await Promise.all(students.map(async c => {
    const snap = await getDocsFromServer(query(collection(c.db, "mathPracticeAttempts"), where("uid", "==", c.user.uid)));
    const ids = new Set(snap.docs.map(d => d.id));
    if (ids.size !== snap.size) duplicates++;
    if (snap.size < counts.get(c.user.uid)) missing += counts.get(c.user.uid) - snap.size;
    if (snap.size > counts.get(c.user.uid)) duplicates += snap.size - counts.get(c.user.uid);
    wrongClass += snap.docs.filter(d => d.data().classId !== c.profile.classId).length;
    c.lastMillis = Math.max(...snap.docs.map(d => d.data().createdAt.toMillis()));
  }));
  end();

  // Teacher: class learning status for today, one query per class (account-admin.js).
  begin("teacherClassView");
  for (const classId of CLASSES) {
    await timed(() => getDocsFromServer(query(collection(teacher.db, "mathPracticeAttempts"), where("classId", "==", classId),
      where("date", ">=", today()), where("date", "<=", today()), orderBy("date"), limit(500))), {reads: queryReads});
  }
  end();

  // Next login with the on-device cache: only records at/after the cursor are fetched.
  for (const c of students) c.unsub.splice(0).forEach(stop => stop());
  begin("cachedLogin100");
  const incrementalDocs = await Promise.all(students.map(c => login(c, {cursor: Timestamp.fromMillis(c.lastMillis)})));
  const incremental = incrementalDocs.reduce((a, b) => a + b, 0);
  end();

  // Emergency stop: all 100 open sessions must be blocked on their next request.
  begin("emergencyStop");
  await owner("PATCH", "mpSettings/access", enc({paused: true}));
  let blocked = 0;
  await Promise.all(students.map(async c => { try { await answer(c); } catch { blocked++; } }));
  await owner("PATCH", "mpSettings/access", enc({paused: false}));
  phase.blockedDuringStop = blocked;
  end();
  phase = null;

  for (const c of [teacher, ...students]) { c.unsub.forEach(stop => stop()); await deleteApp(c.app); }
  const summary = {date: new Date().toISOString(), environment: "Firebase emulators (Auth + Firestore), Node.js, firebase JS SDK " +
    require("firebase/package.json").version, students: STUDENTS, classes: CLASSES.length, materials: MATERIALS,
    integrity: {answered: [...counts.values()].reduce((a, b) => a + b, 0), missing, duplicates, wrongClass},
    cachedLoginHistoryDocs: incremental, wallSeconds: Math.round((Date.now() - started) / 1000), phases};
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 1));
  const ok = !missing && !duplicates && !wrongClass && blocked === STUDENTS &&
    Object.entries(phases).every(([k, p]) => k === "emergencyStop" || p.errors === 0);
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
