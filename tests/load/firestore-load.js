// Load test against the local Firebase emulators (test data only, no production project).
// 300 students and 5 teachers; compares the Ver.1.2 read pattern with the Ver.1.3 one
// (question catalog, incremental attempts, teacher question cache) using the real security rules.
//   firebase emulators:start --project demo-mathpractice --only auth,firestore
//   STUDENTS=300 TEACHERS=5 QUESTIONS=4200 ATTEMPTS=100 OUT=<file.json> node tests/load/firestore-load.js
// Reads are counted as Firestore bills them: one per document returned (at least one per query).
const fs = require("fs");
const { buildCatalog, catalogIndex } = require("../../cloud-sync.js");
let catalogIds = [];

const PROJECT = "demo-mathpractice", BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = "http://127.0.0.1:9099";
const N_STUDENTS = +process.env.STUDENTS || 300, N_TEACHERS = +process.env.TEACHERS || 5;
const N_QUESTIONS = +process.env.QUESTIONS || 4200, N_ATTEMPTS = +process.env.ATTEMPTS || 100, QSIZE = +process.env.QSIZE || 717;
const owner = { Authorization: "Bearer owner", "Content-Type": "application/json" };

function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
const docName = (col, id) => `projects/${PROJECT}/databases/(default)/documents/${col}/${id}`;
async function commit(writes, size = 400) {
  for (let i = 0; i < writes.length; i += size) {
    const r = await fetch(`${BASE}:commit`, { method: "POST", headers: owner, body: JSON.stringify({ writes: writes.slice(i, i + size) }) });
    if (!r.ok) throw new Error("commit " + r.status + " " + (await r.text()).slice(0, 200));
  }
}
const upsert = (col, id, obj) => ({ update: { name: docName(col, id), fields: enc(obj).mapValue.fields } });
async function signUp(email) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "load-test-pass", returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId) throw new Error("signUp"); return { uid: j.localId, token: j.idToken, email };
}
// One structured query as a user; returns {reads, bytes, ms, docs}
async function query(user, structuredQuery) {
  const t = performance.now();
  const r = await fetch(`${BASE}:runQuery`, { method: "POST", headers: { Authorization: "Bearer " + user.token, "Content-Type": "application/json" }, body: JSON.stringify({ structuredQuery }) });
  const text = await r.text();
  if (!r.ok) throw new Error("query " + r.status + " " + text.slice(0, 200));
  const docs = JSON.parse(text).filter(x => x.document).map(x => x.document);
  return { reads: Math.max(1, docs.length), bytes: text.length, ms: performance.now() - t, docs };
}
async function getDoc(user, col, id) {
  const t = performance.now();
  const r = await fetch(`${BASE}/${col}/${id}`, { headers: { Authorization: "Bearer " + user.token } });
  const text = await r.text();
  return { reads: 1, bytes: text.length, ms: performance.now() - t, ok: r.ok };
}
const where = (field, op, value) => ({ fieldFilter: { field: { fieldPath: field }, op, value: enc(value) } });
const and = (...f) => ({ compositeFilter: { op: "AND", filters: f } });
const from = id => [{ collectionId: id }];
async function create(user, col, id, obj) {
  const t = performance.now();
  const r = await fetch(`${BASE}/${col}?documentId=${id}`, { method: "POST", headers: { Authorization: "Bearer " + user.token, "Content-Type": "application/json" }, body: JSON.stringify({ fields: enc(obj).mapValue.fields }) });
  if (!r.ok) throw new Error("create " + r.status);
  return performance.now() - t;
}
async function pool(items, limit, work) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await work(items[k], k); } }));
  return out;
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); };
const sum = (a, k) => a.reduce((n, x) => n + x[k], 0);

// ---- the two read patterns ----
const oldStudent = async s => {
  const parts = await Promise.all([query(s, { from: from("mathPracticeMaterials"), where: where("published", "EQUAL", true) }),
    query(s, { from: from("mathPracticeQuestions"), where: where("published", "EQUAL", true) }),
    query(s, { from: from("mathPracticeAttempts"), where: where("uid", "EQUAL", s.uid) })]);
  return { reads: sum(parts, "reads"), bytes: sum(parts, "bytes"), ms: Math.max(...parts.map(p => p.ms)) };
};
// Ver.1.3 student: catalog index (1 read) + only the chunks missing on the device; attempts since last visit
const newStudent = async (s, since, cachedChunks) => {
  const att = since === null ? { from: from("mathPracticeAttempts"), where: where("uid", "EQUAL", s.uid) }
    : { from: from("mathPracticeAttempts"), where: and(where("uid", "EQUAL", s.uid), where("createdAt", "GREATER_THAN_OR_EQUAL", new Date(since))) };
  const idx = await getDoc(s, "mathPracticeCatalogIndex", "current");
  const chunkIds = cachedChunks ? [] : catalogIds;
  const parts = await Promise.all([query(s, { from: from("mathPracticeMaterials"), where: where("published", "EQUAL", true) }), query(s, att),
    ...chunkIds.map(id => getDoc(s, "mathPracticeCatalog", id))]);
  return { reads: idx.reads + sum(parts, "reads"), bytes: idx.bytes + sum(parts, "bytes"), ms: idx.ms + Math.max(...parts.map(p => p.ms)), chunks: chunkIds.length };
};
const allCatalogStudent = async (s, since) => {
  const att = since === null ? { from: from("mathPracticeAttempts"), where: where("uid", "EQUAL", s.uid) }
    : { from: from("mathPracticeAttempts"), where: and(where("uid", "EQUAL", s.uid), where("createdAt", "GREATER_THAN_OR_EQUAL", new Date(since))) };
  const parts = await Promise.all([query(s, { from: from("mathPracticeMaterials"), where: where("published", "EQUAL", true) }),
    query(s, { from: from("mathPracticeCatalog"), where: where("published", "EQUAL", true) }), query(s, att)]);
  return { reads: sum(parts, "reads"), bytes: sum(parts, "bytes"), ms: Math.max(...parts.map(p => p.ms)), catalogDocs: parts[1].docs.length };
};
const oldTeacher = async t => {
  const parts = await Promise.all([query(t, { from: from("mathPracticeMaterials") }), query(t, { from: from("mathPracticeQuestions") }), query(t, { from: from("mathPracticeAttempts") })]);
  return { reads: sum(parts, "reads"), bytes: sum(parts, "bytes"), ms: Math.max(...parts.map(p => p.ms)) };
};
const newTeacher = async (t, since) => {   // questions from the device cache (version unchanged); attempts since last visit
  const parts = await Promise.all([query(t, { from: from("mathPracticeMaterials") }), getDoc(t, "mathPracticeMeta", "questions"),
    query(t, { from: from("mathPracticeAttempts"), where: where("createdAt", "GREATER_THAN_OR_EQUAL", new Date(since)) })]);
  return { reads: sum(parts, "reads"), bytes: sum(parts, "bytes"), ms: Math.max(...parts.map(p => p.ms)) };
};
function summary(rows) {
  return { users: rows.length, readsPerLoad: Math.round(sum(rows, "reads") / rows.length), totalReads: sum(rows, "reads"),
    kbPerLoad: Math.round(sum(rows, "bytes") / rows.length / 1024), p50ms: pct(rows.map(r => r.ms), 0.5), p95ms: pct(rows.map(r => r.ms), 0.95), maxMs: pct(rows.map(r => r.ms), 1) };
}

(async () => {
  const t0 = Date.now(), report = { config: { students: N_STUDENTS, teachers: N_TEACHERS, questions: N_QUESTIONS, attemptsPerStudent: N_ATTEMPTS, questionBytes: QSIZE } };
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  const teachers = await pool(Array.from({ length: N_TEACHERS }, (_, i) => `load-teacher-${i}@example.test`), 10, signUp);
  const students = await pool(Array.from({ length: N_STUDENTS }, (_, i) => `load-student-${i}@example.test`), 20, signUp);
  await commit([...teachers.map(t => upsert("users", t.uid, { uid: t.uid, email: t.email, role: "teacher" })),
    ...students.map(s => upsert("users", s.uid, { uid: s.uid, email: s.email, role: "student" }))]);
  // synthetic test questions of the measured average size (not material text)
  const filler = "試験用の合成データ。".repeat(Math.ceil(QSIZE / 30));
  const questions = Array.from({ length: N_QUESTIONS }, (_, i) => ({ id: "load-q-" + i, materialId: "load-m-" + (i % 15), text: filler.slice(0, Math.round(QSIZE * 0.25)),
    choices: ["選択肢A", "選択肢B", "選択肢C", "選択肢D"], answer: i % 4, explanation: filler.slice(0, Math.round(QSIZE * 0.3)), subject: "数学Ⅱ", chapter: "章" + (i % 6),
    section: "節", subunit: "小単元" + (i % 60), kind: "類題", mathFormat: "texlite1", published: i < N_QUESTIONS * 0.95, sourceJson: JSON.stringify({ system: "load-test", contentHash: "0".repeat(64) }) }));
  await commit([...Array.from({ length: 15 }, (_, i) => upsert("mathPracticeMaterials", "load-m-" + i, { title: "試験教材" + i, unit: "数学Ⅱ", subject: "数学Ⅱ", published: true })),
    ...questions.map(q => { const { id, ...f } = q; return upsert("mathPracticeQuestions", id, f); }), upsert("mathPracticeMeta", "questions", { version: 1 })]);
  const catalog = buildCatalog(questions);
  await commit(catalog.map(d => upsert("mathPracticeCatalog", d.id, d.data)), 2);
  await commit([upsert("mathPracticeCatalogIndex", "current", catalogIndex(catalog))]);
  catalogIds = catalog.map(d => d.id);
  report.catalog = { documents: catalog.length, questions: catalog.reduce((n, d) => n + d.data.count, 0), maxDocumentKB: Math.round(Math.max(...catalog.map(d => JSON.stringify(d.data).length)) / 1024) };
  const start = Date.now() - 30 * 86400000;
  const attempts = [];
  students.forEach((s, si) => { for (let k = 0; k < N_ATTEMPTS; k++) attempts.push(upsert("mathPracticeAttempts", `load-a-${si}-${k}`, { uid: s.uid, studentEmail: s.email, date: "2026-11-30", questionId: "load-q-" + ((si * 7 + k) % N_QUESTIONS), subject: "数学Ⅱ", chapter: "章1", section: "節", subunit: "小単元1", kind: "類題", correct: k % 3 > 0, selected: 0, practiceMode: "normal", createdAt: new Date(start + k * 25000000 + si * 1000) })); });
  await commit(attempts);
  report.seedSeconds = Math.round((Date.now() - t0) / 1000);
  const lastSeen = start + N_ATTEMPTS * 25000000 + N_STUDENTS * 1000;   // newest attempt already on the device

  // ---- loads ----
  const conc = +process.env.CONCURRENCY_OLD || 50;
  report.v12 = { student: summary(await pool(students, conc, oldStudent)), teacher: summary(await pool(teachers, N_TEACHERS, oldTeacher)), concurrency: conc };
  // a day of answers: 20 per student, all students at once in batches (the 300-student lesson case)
  const writes = await pool(students.flatMap((s, si) => Array.from({ length: 20 }, (_, k) => [s, si, k])), 300, ([s, si, k]) =>
    create(s, "mathPracticeAttempts", `load-new-${si}-${k}`, { uid: s.uid, studentEmail: s.email, date: "2026-12-08", questionId: "load-q-" + k, subject: "数学Ⅱ", correct: true, selected: 0, practiceMode: "normal", createdAt: new Date() }));
  report.writes = { count: writes.length, concurrency: 300, p50ms: pct(writes, 0.5), p95ms: pct(writes, 0.95), maxMs: pct(writes, 1) };
  report.v13 = {
    studentFirstVisit: summary(await pool(students, conc, s => newStudent(s, null, false))),
    studentRepeatVisit: summary(await pool(students, conc, s => newStudent(s, lastSeen, true))),
    studentRepeatVisitWithoutIndex: summary(await pool(students, conc, s => allCatalogStudent(s, lastSeen))),
    teacher: summary(await pool(teachers, N_TEACHERS, t => newTeacher(t, lastSeen))),
    concurrency: conc };
  report.seconds = Math.round((Date.now() - t0) / 1000);
  console.log(JSON.stringify(report, null, 1));
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(report, null, 1));
})().catch(e => { console.error(e); process.exit(2); });
