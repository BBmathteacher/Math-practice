// Load test of plans A-D: 1 teacher, 100 students on the local Auth/Firestore emulators (demo project,
// synthetic data only). Answers go through the app's own device queue (attempt-outbox.js: five answers per
// record, sent every fifth answer and at the end of practice); the teacher uses class-records.js (plan D).
//   NODE_PATH=<dir with firebase@10> firebase emulators:exec --only auth,firestore --project demo-math-practice \
//     "node tests/load/load-batch-100.cjs"
// Loads (2026-12-14): normal 10-30 questions per student per day, busy 50, stress 100.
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
const OUT = process.env.LOAD_OUT || path.join(__dirname, "..", "..", "docs", "load-test-batch-2026-12-14.json");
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


const QUESTIONS = Array.from({length: 300}, (_, k) => "load-q" + k);
function answerRow() {
  return {id: crypto.randomUUID(), date: today(), materialId: "load-m0", materialTitle: "負荷試験",
    questionId: QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)], subject: "数学A", chapter: "場合の数と確率",
    section: "負荷", subunit: "負荷", problemNumber: "", kind: "類題", correct: Math.random() < 0.7,
    selected: Math.floor(Math.random() * 4), practiceMode: "normal", reviewKey: "", answeredAt: Date.now()};
}
const ctxOf = c => ({db: compat(c), classId: c.profile.classId, studentEmail: c.user.email, serverTimestamp, timeoutMs: 30000});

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
    for (const d of snap.docs) await timed(() => setDoc(d.ref, {status: "approved", updatedAt: serverTimestamp(), updatedBy: teacher.user.uid}, {merge: true}), {writes: 1});
  }
  end();
  begin("firstLogin100");
  await Promise.all(students.map(c => login(c)));
  end();
  for (const c of students) c.queue = Outbox.open(c.user.uid, {store: memoryStorage(), locks: null});

  const counts = new Map(students.map(c => [c.user.uid, 0])), teacherViews = {};
  const view = async label => {
    begin(label);
    const stats = [];
    for (const classId of CLASSES) stats.push((await ClassRecords.sync({db: compat(teacher), uid: teacher.user.uid, classId,
      Timestamp, store: teacher.store ??= memoryStorage()}, today())).stats);
    end();
    teacherViews[label] = stats;
  };
  for (const n of [10, 30, 50, 100]) {
    // One school day compressed: each student answers n questions in two sessions; every answer is queued
    // on the device first; every fifth answer sends a record; the end of each session sends the rest.
    begin("practice" + n);
    let answerReads = 0;
    await Promise.all(students.map(async c => {
      for (let k = 0; k < n; k++) {
        await sleep(Math.random() * 30);
        c.queue.add(answerRow());
        counts.set(c.user.uid, counts.get(c.user.uid) + 1);
        const session = k === Math.floor(n / 2) - 1 || k === n - 1;
        if (c.queue.count() >= Outbox.BATCH_SIZE || session) {
          const r = await c.queue.flush(ctxOf(c), {all: session});
          if (r.error) throw new Error("send failed: " + r.error);
        }
      }
    }));
    end();
    await view("teacherView" + n);
  }

  // Integrity: per student, every answered question exactly once on the server, with the student's class.
  begin("integrityCheck");
  let missing = 0, duplicates = 0, wrongClass = 0, records = 0;
  await Promise.all(students.map(async c => {
    const snap = await getDocsFromServer(query(collection(c.db, "mathPracticeAttempts"), where("uid", "==", c.user.uid)));
    records += snap.size;
    const rows = snap.docs.flatMap(d => Outbox.expand(d.id, d.data()));
    const ids = new Set(rows.map(r => r.id));
    duplicates += rows.length - ids.size;
    missing += Math.max(0, counts.get(c.user.uid) - ids.size);
    wrongClass += snap.docs.filter(d => d.data().classId !== c.profile.classId).length;
    c.lastMillis = Math.max(...snap.docs.map(d => d.data().createdAt.toMillis()));
    c.pending = c.queue.count();
  }));
  end();

  for (const c of students) c.unsub.splice(0).forEach(stop => stop());
  begin("cachedLogin100");
  const incremental = (await Promise.all(students.map(c => login(c, {cursor: Timestamp.fromMillis(c.lastMillis)})))).reduce((a, b) => a + b, 0);
  end();

  // Emergency stop: every queued send is refused and stays on the device; after the stop it is sent once.
  begin("emergencyStop");
  await owner("PATCH", "mpSettings/access", enc({paused: true}));
  let blocked = 0, kept = 0;
  await Promise.all(students.map(async c => {
    c.queue.add(answerRow());
    const r = await c.queue.flush(ctxOf(c), {all: true});
    if (r.error === "denied") blocked++;
    if (c.queue.count() === 1) kept++;
  }));
  await owner("PATCH", "mpSettings/access", enc({paused: false}));
  let resent = 0;
  await Promise.all(students.map(async c => { const r = await c.queue.flush(ctxOf(c), {all: true}); if (!r.error && !r.pending) resent++; }));
  Object.assign(phase, {blockedDuringStop: blocked, keptOnDevice: kept, sentAfterStop: resent});
  end();
  phase = null;

  for (const c of [teacher, ...students]) { c.unsub.forEach(stop => stop()); await deleteApp(c.app); }
  const answered = [...counts.values()].reduce((a, b) => a + b, 0);
  const summary = {date: new Date().toISOString(), kind: "measured on the emulator (client-side counts; Rules lookups not included)",
    environment: "Firebase emulators (Auth + Firestore), Node.js, firebase JS SDK " + require("firebase/package.json").version,
    students: STUDENTS, classes: CLASSES.length,
    integrity: {answered, records, answersPerRecord: +(answered / records).toFixed(2), missing, duplicates, wrongClass,
      leftInQueues: students.reduce((n, c) => n + c.pending, 0)},
    teacherViews, cachedLoginHistoryDocs: incremental, wallSeconds: Math.round((Date.now() - started) / 1000), phases};
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 1));
  const ok = !missing && !duplicates && !wrongClass && !summary.integrity.leftInQueues && blocked === STUDENTS && kept === STUDENTS
    && resent === STUDENTS && Object.entries(phases).every(([k, p]) => k === "emergencyStop" || p.errors === 0);
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
