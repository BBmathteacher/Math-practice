// Rehearsal of the monthly aggregation's trial run: one class first, a week of lessons, the end of a month, off again, then every class.
//   firebase emulators:exec --config firebase.json --only auth,firestore --project demo-math-practice "node tests/load/months-rehearsal.cjs [out.json]"
// Emulators and synthetic data only (rest-db.cjs). Every student reads and writes under the Rules with the app's own modules, in the order of app.js
// (hydrateLearning, buildLearning, maintainLearning); the administrator's switch is written under the Rules too. After each step the figures of
// every student (total, 苦手克服, 間隔反復, 学習カルテ) are compared with the figures from all raw records.
const assert = require("node:assert/strict"), crypto = require("node:crypto"), fs = require("node:fs");
const {open, signUp, seed, ownerQuery, Book, TS, STAMP} = require("./rest-db.cjs"), L = require("../../learning-state.js"), Outbox = require("../../attempt-outbox.js");
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) throw Error("emulators only");
const SIZE = Number(process.env.SIZE || 40), DAY = 864e5, PAGE = 300, FIRST = Date.UTC(2027, 0, 12, 1), CLASSES = ["2026-trial", "2026-other"], jst = ms => new Date(ms + 9 * 36e5).toISOString().slice(0, 10);
const questions = []; for (let m = 0; m < 6; m++) for (let o = 0; o < 30; o++) for (let v = 0; v < 3; v++) questions.push({id: `m${m}-${o}-${v}`, materialId: "m" + m, originalId: "O" + o});
const byId = new Map(questions.map(q => [q.id, q]));
const rng = s => { let x = s >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); };
const spacedView = m => [...m].filter(([, s]) => s.first).map(([k, s]) => [k, s.first, [1, 3, 6].map(o => { const d = [...s.done[k + "|" + s.first + "|" + o] || []]; return d.length >= 2 ? "done" : d.sort(); })]).sort();
const weakView = (m, today) => { const from = jst(Date.parse(today) - 30 * DAY); return [...m].filter(([, w]) => w.active && w.last >= from).map(([k, w]) => [k, w.progress, w.lastWrong, w.seed, [...w.used].sort()]).sort(); };
const cellView = list => { const t = {}; for (const c of list) { const k = [c.subject, c.subunit, c.mode].join("|"); t[k] = [(t[k]?.[0] || 0) + c.n, (t[k]?.[1] || 0) + c.c]; } return Object.entries(t).sort(); };

class Student {
  constructor(user, classId, seat, book) { Object.assign(this, {user, classId, seat, rows: [], docs: 0, touched: new Map(), first: new Map(), rand: rng(seat * 7919 + classId.length), db: open(user, book)}); }
  // One record as the app stores it: up to five answers of one sitting.
  record(at) {
    const r = this.rand, id = crypto.randomUUID(), start = Math.floor(r() * questions.length), date = jst(at), qs = Array.from({length: 5}, (_, i) => questions[(start + i) % questions.length]);
    let mode = ["normal", "normal", "weak", "spaced", "daily5"][Math.floor(r() * 5)];
    // The app offers 苦手克服 only for families with a wrong answer or practice in the last 30 days, and 間隔反復 only after a first free practice.
    if (mode === "weak" && !qs.every(q => at - this.touched.get(L.weakKey(q)) < 30 * DAY)) mode = "normal";
    if (mode === "spaced" && !qs.every(q => this.first.has(L.spacedKey(q)))) mode = "normal";
    const answers = qs.map((q, i) => { const key = L.spacedKey(q), correct = r() < 0.7;
      if (mode === "normal" && !this.first.has(key)) this.first.set(key, date);
      if (mode === "weak" || !correct) this.touched.set(L.weakKey(q), at);
      return {id: crypto.randomUUID(), questionId: q.id, materialId: q.materialId, materialTitle: "教材 " + q.materialId, subject: "数学A", chapter: "章", section: "節", subunit: "単元" + q.materialId, problemNumber: q.originalId, kind: "類題",
        correct, selected: 0, practiceMode: mode, reviewKey: mode === "weak" ? "weak3:" + L.weakKey(q) : mode === "spaced" ? key + "|" + this.first.get(key) + "|" + [1, 3, 6][start % 3] : "", answeredAt: at + i * 1000}; });
    const doc = {uid: this.user.uid, classId: this.classId, studentEmail: this.user.email, date, v: 2, n: 5, ids: answers.map(a => a.id), answers, createdAt: TS.fromMillis(at + 6000)};
    this.rows.push(...Outbox.expand(id, doc)); this.docs++;
    return ["mathPracticeAttempts/" + id, doc];
  }
  truth(today) { const all = [...this.rows].sort((a, b) => a.answeredAt - b.answeredAt), m = {v: 1, days: {}, units: {}}, cells = all.map(h => ({subject: h.subject, subunit: h.subunit, mode: h.practiceMode, n: 1, c: h.correct ? 1 : 0}));
    return {n: all.length, correct: all.filter(h => h.correct).length, spaced: spacedView(L.spaced(null, all, byId)), weak: weakView(L.weak(null, all, byId), today), karte: cellView(cells)}; }
  // A sign-in on a shared device: nothing is kept on it. Returns the figures the screens would show.
  async signIn(today) {
    const d = this.db, uid = this.user.uid, store = L.store(d, uid, () => STAMP), owned = d.collection("mathPracticeAttempts").where("uid", "==", uid);
    const flag = (await d.doc("mpSettings/learningState").get()).data(), on = flag?.enabled === true && (flag.all === true || (flag.classes || []).includes(this.classId));
    let state = on ? await store.read() : null, rows;
    this.used = false;
    const pages = async (from, add) => { for (let last = null; ;) { let q = owned.where("createdAt", ">=", TS.fromMillis(from)).orderBy("createdAt").limit(PAGE); if (last) q = q.startAfter(last); const s = await q.get(); await add(s.docs.flatMap(x => Outbox.expand(x.id, x.data()))); if (s.size < PAGE) return; last = s.docs.at(-1); } };
    if (state?.complete) { const list = []; await pages(Math.max(0, state.cursor - 3e5), r => void list.push(...r)); const before = state.cursor, fresh = new Set(list.filter(h => h.createdAt.toMillis() > before).map(h => h.batchId)).size;
      L.add(state, list); this.used = true; if (fresh >= 10 || L.due(state, today).length) do await store.save(state, today, byId); while (L.due(state, today).length); }
    else { rows = []; await pages(0, r => void rows.push(...r));
      if (on && new Set(rows.map(h => h.batchId)).size >= 30) { state = L.create(uid); L.add(state, rows); state.complete = true; do await store.save(state, today, byId); while (L.due(state, today).length); this.used = true; } else state = null; }
    if (!state) { const all = rows.sort((a, b) => a.answeredAt - b.answeredAt); return {n: all.length, correct: all.filter(h => h.correct).length, spaced: spacedView(L.spaced(null, all, byId)), weak: weakView(L.weak(null, all, byId), today), karte: cellView(all.map(h => ({subject: h.subject, subunit: h.subunit, mode: h.practiceMode, n: 1, c: h.correct ? 1 : 0})))}; }
    const months = await store.months(), recent = state.recent;
    return {n: state.sum.n + recent.length, correct: state.sum.c + recent.filter(h => h.correct).length, spaced: spacedView(L.spaced(state, recent, byId)), weak: weakView(L.weak(state, recent, byId), today),
      karte: cellView([...L.cells(months), ...recent.map(h => ({subject: h.subject, subunit: h.subunit, mode: h.practiceMode, n: 1, c: h.correct ? 1 : 0}))])};
  }
}
(async () => {
  const book = new Book(), steps = [], admin = await signUp("months-admin"), students = [];
  await seed([["mpSettings/access", {paused: false}], ["mpAccess/" + admin.uid, {role: "admin", status: "approved"}], ...CLASSES.map(c => ["mpClasses/" + c, {name: "合成 " + c, schoolYear: 2026, active: true}])]);
  for (const c of CLASSES) for (let i = 0; i < SIZE; i++) students.push(new Student(await signUp(`months-${c}-${i}`), c, i + 1, book));
  const docs = [];
  for (const [i, s] of students.entries()) {      // since September: some hardly used the app, most a few times a week, some every day
    docs.push(["mpAccess/" + s.user.uid, {role: "student", status: "approved", classId: s.classId, number: s.seat, name: "合成 " + s.seat}]);
    const n = i % SIZE < 4 ? 10 : i % SIZE < 32 ? 70 : 320;
    for (let k = 0; k < n; k++) docs.push(s.record(FIRST - (130 - k * 128 / n) * DAY + k % 7 * 36e5));
  }
  await seed(docs);
  const flag = open(admin, book).doc("mpSettings/learningState"), turn = v => { book.step("switch"); return flag.set({...v, updatedAt: STAMP, updatedBy: admin.uid}); };
  const digest = async () => { const all = await ownerQuery("mathPracticeAttempts"); return [all.length, crypto.createHash("sha256").update(JSON.stringify(all.map(x => [x.path, x.ids, x.answers]).sort())).digest("hex")]; };
  const everyone = async (name, day, expectState) => {
    const today = jst(day), step = book.step(name), wrong = []; let used = 0;
    await Promise.all(students.map(async s => { const seen = await s.signIn(today), want = s.truth(today); used += s.used;
      for (const k of Object.keys(want)) if (JSON.stringify(seen[k]) !== JSON.stringify(want[k])) wrong.push([s.classId, s.seat, k, JSON.stringify(seen[k]).slice(0, 160), JSON.stringify(want[k]).slice(0, 160)]); }));
    const r = {step: name, day: today, students: students.length, withState: used, reads: step.reads, writes: step.writes, failed: step.failed, wrong: wrong.length}; steps.push(r); console.log(JSON.stringify(r));
    assert.deepEqual(wrong.slice(0, 3), [], name); assert.deepEqual(step.failed, {}, name); assert.equal(used, expectState, name);
  };
  const can = SIZE - 4;                            // four students of a class have too few records: they stay with the full history
  await everyone("0 有効にする前", FIRST, 0);
  await turn({enabled: true, all: false, classes: [CLASSES[0]]});
  await everyone("1 1クラスで有効・最初のログイン", FIRST, can);
  assert.equal((await ownerQuery("mpLearning")).length, can, "only the chosen class has a state");
  await everyone("2 同じ日の2回目のログイン", FIRST, can);
  for (let d = 1; d <= 7; d++) { await seed(students.flatMap(s => s.seat > 4 && (s.seat + d) % 3 ? [s.record(FIRST + d * DAY), s.record(FIRST + d * DAY + 36e5)] : [])); await everyone(`3 授業のある週 ${d}日目`, FIRST + d * DAY + 9 * 36e5, can); }
  await everyone("4 月の締めの後", Date.UTC(2027, 1, 8, 1), can);
  const raw = await digest();
  await turn({enabled: false, all: false, classes: []});
  await everyone("5 停止した後", Date.UTC(2027, 1, 8, 2), 0);
  assert.deepEqual(await digest(), raw, "the raw records are unchanged");
  await turn({enabled: true, all: true, classes: []});
  await everyone("6 全クラスで有効・最初のログイン", Date.UTC(2027, 1, 8, 3), 2 * can);
  await everyone("7 全クラス・2回目のログイン", Date.UTC(2027, 1, 8, 4), 2 * can);
  assert.deepEqual(await digest(), raw, "the raw records are unchanged");
  assert.equal(raw[0], students.reduce((n, s) => n + s.docs, 0));
  // a student cannot turn it on, and cannot read another student's state
  const one = open(students[0].user, new Book()); await assert.rejects(one.doc("mpSettings/learningState").set({enabled: false, all: false, classes: [], updatedAt: STAMP, updatedBy: students[0].user.uid}), {code: "permission-denied"});
  await assert.rejects(one.doc("mpLearning/" + students[5].user.uid).get(), {code: "permission-denied"});
  fs.writeFileSync(process.argv[2] || "/tmp/months-rehearsal.json", JSON.stringify({size: SIZE, records: raw[0], steps}, null, 1)); console.log("PASS", raw[0], "records");
})().catch(e => { console.error(e); process.exit(1); });
