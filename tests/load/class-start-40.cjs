// Load test of the first lesson (2026-12-15): 1 teacher and 40 students of one class on the local Auth/Firestore
// emulators (demo project, synthetic data only), each student an independent client making the app's calls:
//   1. all 40 sign in with Google, look up the class code and apply at the same time (5 also try a taken number);
//   2. each waiting student watches its own application; the teacher watches the class roster live;
//   3. the teacher selects all and approves in batches of 20 (account-admin.js); time until every student starts;
//   4. all 40 start at once (login reads) and take the 5min Review together: 5 answers each, queued on the device
//      and sent as one record (attempt-outbox.js), practiceMode daily5;
//   5. the teacher reads the class status (class-records.js); every answer must be there exactly once.
//   NODE_PATH=<dir with firebase@10> firebase emulators:exec --only auth,firestore --project demo-math-practice \
//     "node tests/load/class-start-40.cjs"
// Emulator latency is not production latency; counts are client-observed reads and writes.
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const {initializeApp, deleteApp} = require("firebase/app");
const {getAuth, connectAuthEmulator, signInWithCredential, GoogleAuthProvider} = require("firebase/auth");
const fsdk = require("firebase/firestore");
const {getFirestore, connectFirestoreEmulator, doc, collection, query, where, limit, getDocFromServer, getDocsFromServer,
  onSnapshot, writeBatch, setDoc, serverTimestamp, Timestamp, orderBy} = fsdk;

const PROJECT = "demo-math-practice", STUDENTS = Number(process.env.STUDENTS || 40);
const CLASS = "2026-start-1", CODE = "KSTA22";
const OUT = process.env.LOAD_OUT || path.join(__dirname, "..", "..", "docs", "load-test-class-start-2026-12-15.json");
globalThis.crypto ??= crypto.webcrypto;
const Outbox = require("../../attempt-outbox.js"), ClassRecords = require("../../class-records.js");
function memoryStorage() {
  const m = new Map();
  return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
    key: i => [...m.keys()][i] ?? null, get length() { return m.size; }};
}
// The queue and the class view use the compat-style API of the app; map it onto the modular SDK and count.
function compat(c) {
  return {collection: name => {
    const where_ = (filters, order, lim, after) => ({
      where: (f, op, v) => where_([...filters, where(f, op, v)], order, lim, after),
      orderBy: f => where_(filters, f, lim, after), limit: n => where_(filters, order, n, after),
      startAfter: d => where_(filters, order, lim, d),
      get: () => timed(() => getDocsFromServer(query(collection(c.db, name), ...filters, ...(order ? [orderBy(order)] : []),
        ...(lim ? [limit(lim)] : []), ...(after ? [fsdk.startAfter(after.snap)] : []))), {reads: queryReads})
        .then(s => ({size: s.size, docs: s.docs.map(d => ({id: d.id, data: () => d.data(), snap: d}))}))});
    return {...where_([], null, null, null), doc: id => ({
      set: data => timed(() => setDoc(doc(c.db, name, id), data), {writes: 1}),
      get: () => timed(() => getDocFromServer(doc(c.db, name, id)), {reads: 1}).then(s => ({exists: s.exists(), data: () => s.data()}))})};
  }};
}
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



function answerRow(i) {
  return {id: crypto.randomUUID(), date: today(), materialId: "start-m2", materialTitle: "式と証明（数学Ⅱ）",
    questionId: "start-q" + i, subject: "数学Ⅱ", chapter: "式と証明", section: "式と証明", subunit: "3次式の展開と因数分解",
    problemNumber: "", kind: "variant", correct: Math.random() < 0.7, selected: Math.floor(Math.random() * 4),
    practiceMode: "daily5", reviewKey: "", answeredAt: Date.now()};
}
const ctxOf = c => ({db: compat(c), classId: c.profile.classId, studentEmail: c.user.email, serverTimestamp, timeoutMs: 30000});
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const started = Date.now();
  await owner("PATCH", `mpClasses/${CLASS}`, enc({name: "2年1組", schoolYear: 2026, active: true}));
  await owner("PATCH", `mathPracticeMaterials/start-m2`, enc({title: "式と証明（数学Ⅱ）", subject: "数学Ⅱ", unit: "数学Ⅱ", chapter: "式と証明", published: true}));
  const teacher = await client("teacher", 0);
  await owner("PATCH", `mpAccess/${teacher.user.uid}`, enc({role: "teacher", status: "approved", classIds: [CLASS]}));
  // The teacher issues the class code from the app (Rules: class teacher only).
  begin("teacherIssuesCode");
  await timed(() => setDoc(doc(teacher.db, "mpClassCodes", CODE), {classId: CLASS, active: true, createdAt: serverTimestamp(), createdBy: teacher.user.uid}), {writes: 1});
  end();

  begin("signIn40");
  const students = await Promise.all(Array.from({length: STUDENTS}, (_, i) => timed(() => client("student", i))));
  end();

  // Teacher roster, watched live (one listener, up to 100 rows).
  let roster = [], rosterEvents = 0;
  const rosterReady = n => new Promise(resolve => { const check = () => roster.length >= n && resolve(); check(); rosterReady.waiters.push(check); });
  rosterReady.waiters = [];
  teacher.unsub.push(onSnapshot(query(collection(teacher.db, "mpAccess"), where("classId", "==", CLASS), where("role", "==", "student"), limit(100)),
    snap => { rosterEvents++; roster = snap.docs; rosterReady.waiters.forEach(f => f()); }));

  begin("codeLookupAndApply40");
  const applied = await Promise.all(students.map((c, i) => timed(async () => {
    const entry = await getDocFromServer(doc(c.db, "mpClassCodes", CODE));
    const cls = await getDocFromServer(doc(c.db, "mpClasses", entry.data().classId));
    if (cls.data().active !== true) throw new Error("inactive class");
    const number = i + 1, b = writeBatch(c.db);
    b.set(doc(c.db, "mpAccess", c.user.uid), {role: "student", status: "pending", name: "合成 生徒" + number, classId: CLASS, number, code: CODE, createdAt: serverTimestamp()});
    b.set(doc(c.db, "mpRoster", CLASS + "_" + number), {uid: c.user.uid, classId: CLASS, number});
    await b.commit();
    return number;
  }, {reads: 2, writes: 2})));
  end();

  // Five more students mistype a number that is already taken: refused, nothing written.
  begin("duplicateNumberRefused");
  const extra = await Promise.all(Array.from({length: 5}, (_, i) => client("late", i)));
  const refused = (await Promise.all(extra.map(async (c, i) => {
    const b = writeBatch(c.db);
    b.set(doc(c.db, "mpAccess", c.user.uid), {role: "student", status: "pending", name: "合成 重複", classId: CLASS, number: i + 1, code: CODE, createdAt: serverTimestamp()});
    b.set(doc(c.db, "mpRoster", CLASS + "_" + (i + 1)), {uid: c.user.uid, classId: CLASS, number: i + 1});
    try { await b.commit(); return false; } catch (e) { return e.code === "permission-denied"; }
  }))).filter(Boolean).length;
  Object.assign(phase, {refused});
  end();

  // Each waiting student watches its own application (firebase-auth.js waitForApproval).
  const approvedAt = new Map();
  for (const c of students) {
    c.unsub.push(onSnapshot(doc(c.db, "mpAccess", c.user.uid), snap => {
      if (snap.data()?.status === "approved" && !approvedAt.has(c.user.uid)) approvedAt.set(c.user.uid, Date.now());
    }));
  }
  await rosterReady(STUDENTS);
  const pendingSeen = roster.filter(d => d.data().status === "pending").length;

  begin("teacherBulkApprove40");
  const approveStart = Date.now();
  const targets = roster.filter(d => d.data().status === "pending");
  for (let i = 0; i < targets.length; i += 20) {
    const b = writeBatch(teacher.db);
    for (const d of targets.slice(i, i + 20)) b.update(d.ref, {status: "approved", updatedAt: serverTimestamp(), updatedBy: teacher.user.uid});
    await timed(() => b.commit(), {writes: Math.min(20, targets.length - i)});
  }
  while (approvedAt.size < STUDENTS && Date.now() - approveStart < 30000) await sleep(50);
  const waits = [...approvedAt.values()].map(t => t - approveStart).sort((a, b) => a - b);
  Object.assign(phase, {studentsStarted: approvedAt.size, startP50: waits[Math.floor(waits.length / 2)] ?? null, startMax: waits.at(-1) ?? null});
  end();

  begin("firstLogin40");
  await Promise.all(students.map(c => login(c)));
  end();

  // 5min Review together: five answers each within the five minutes (compressed), one record per student.
  for (const c of students) c.queue = Outbox.open(c.user.uid, {store: memoryStorage(), locks: null});
  begin("fiveMinuteReview40");
  await Promise.all(students.map(async c => {
    for (let k = 0; k < 5; k++) { await sleep(200 + Math.random() * 800); c.queue.add(answerRow(k)); }
    const r = await c.queue.flush(ctxOf(c), {all: true});
    if (r.error) throw new Error("send failed: " + r.error);
  }));
  end();

  begin("teacherClassStatus");
  const view = (await ClassRecords.sync({db: compat(teacher), uid: teacher.user.uid, classId: CLASS, Timestamp, store: memoryStorage()}, today())).stats;
  end();

  begin("integrityCheck");
  let missing = 0, duplicates = 0, wrongMode = 0, records = 0;
  await Promise.all(students.map(async c => {
    const snap = await getDocsFromServer(query(collection(c.db, "mathPracticeAttempts"), where("uid", "==", c.user.uid)));
    records += snap.size;
    const rows = snap.docs.flatMap(d => Outbox.expand(d.id, d.data()));
    duplicates += rows.length - new Set(rows.map(r => r.id)).size;
    missing += Math.max(0, 5 - rows.length);
    wrongMode += rows.filter(r => r.practiceMode !== "daily5" || r.classId !== CLASS).length;
  }));
  end();
  phase = null;

  for (const c of [teacher, ...students, ...extra]) { c.unsub.forEach(stop => stop()); await deleteApp(c.app); }
  const summary = {date: new Date().toISOString(), kind: "measured on the emulator (client-side counts; Rules lookups not included)",
    environment: "Firebase emulators (Auth + Firestore), Node.js, firebase JS SDK " + require("firebase/package.json").version,
    students: STUDENTS, applied: applied.length, pendingSeenByTeacher: pendingSeen, rosterEvents, duplicateNumbersRefused: refused,
    integrity: {answers: STUDENTS * 5, records, missing, duplicates, wrongMode}, teacherView: view,
    wallSeconds: Math.round((Date.now() - started) / 1000), phases};
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 1));
  const ok = applied.length === STUDENTS && pendingSeen === STUDENTS && refused === 5 && phases.teacherBulkApprove40.studentsStarted === STUDENTS
    && !missing && !duplicates && !wrongMode && records === STUDENTS && Object.values(phases).every(p => p.errors === 0);
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
