// The large load test (P0-07): banks of 50,000 and 100,000 questions, 200 and 300 students, 40, 100 and 300 of them at the same time.
//   firebase emulators:exec --config firebase.json --only auth,firestore --project demo-math-practice "node tests/load/matrix.cjs 50000 out.json"
// Emulators and synthetic data only; there is no way to point it at another project (rest-db.cjs).
// Every simulated user runs the app's own modules (catalog reader with its hash checks and device copies, answer queue, retry,
// class records) and the same Firestore requests as the screens; all of a wave start each step in the same instant, which is
// harder than a real lesson. 3 % of the answer batches lose their reply after being stored, as on bad Wi-Fi.
// First it repeats the day measured in a real browser (measured-*.json): the counts must agree, or the run fails.
const crypto = require("node:crypto"), fs = require("node:fs"), {setTimeout: sleep} = require("node:timers/promises");
const {open, signUp, seed, ownerQuery, Book, TS, STAMP} = require("./rest-db.cjs");
const Source = require("../../question-source.js"), Catalog = require("../../question-catalog.js"), Outbox = require("../../attempt-outbox.js"), Records = require("../../class-records.js"),
  Index = require("../../material-index.js"), Net = require("../../net-retry.js"), weekly = require("../../weekly-challenge.js"), {build, hierarchy} = require("../../question-bank-build.cjs");
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) throw Error("emulators only");
const TOTAL = Number(process.argv[2] || 50000), OUT = process.argv[3] || "/tmp/matrix.json", QUICK = process.env.QUICK === "1";
const SUBJECTS = ["数学Ⅰ", "数学A", "数学Ⅱ", "数学B", "数学Ⅲ", "数学C"], CHAPTERS = ["第1章", "第2章", "第3章"], PER_MATERIAL = 690, PER_UNIT = 60, SIZE = 40, day = weekly.day(), date = weekly.dateKey();
const PRICE = {reads: 0.03 / 1e5, writes: 0.09 / 1e5, egress: 0.14 / 2 ** 30};       // list prices, free quota not deducted (Tokyo, 2026-12)
const pause = ms => sleep(ms, undefined, {ref: true});

function bankOf(total) {                       // 690 questions a material as in the prepared 45,617; about 900 bytes a question
  const rows = [], materials = new Map(), pad = "条件を整理し、途中式を一行ずつ書く。".repeat(9);
  for (let i = 0; i < total; i++) {
    const m = Math.floor(i / PER_MATERIAL), subject = SUBJECTS[m % 6], chapter = CHAPTERS[Math.floor(m / 6) % 3], id = "ld-m" + m, a = i % 97 + 2;
    if (!materials.has(id)) materials.set(id, {title: `${chapter}（${subject}）${m}`, subject, unit: subject, chapter, level: ["beginner", "standard", "advanced"][m % 3], published: true});
    rows.push({id: "ld-" + i, materialId: id, originalId: `${id}-o${Math.floor(i % PER_MATERIAL / 20)}`, problemNumber: String(i % PER_MATERIAL), kind: "類題", subject, chapter, section: chapter, subunit: "単元" + Math.floor(i % PER_MATERIAL / PER_UNIT),
      mathFormat: "texlite1", text: `合成問題 ${i}：$${a}x^{2}-${i}=0$ の解の個数を求めよ。`, choices: ["$" + a + "$", "$" + (a + 1) + "$", "$-" + a + "$", "$\\frac{" + a + "}{2}$"], answer: i % 4, explanation: pad + "\n答え：$" + a + "$", published: true});
  }
  const release = "load-" + total, files = hierarchy(build(rows, rows.map(q => q.id)), release).files, docs = [];
  for (const [name, body] of Object.entries(files)) docs.push(name === "manifest.json" ? ["mpCatalog/current", {release, body, count: total}] : [(name.startsWith("index/") ? "mpCatalogPages/" : "mpUnits/") + name.replace("index/", "").replace(".json", ""), {body}]);
  for (const [id, m] of materials) docs.push(["mathPracticeMaterials/" + id, m]);
  const index = Index.build([...materials].map(([id, m]) => ({...m, id})), release);
  docs.push(["mathPracticeMaterials/" + Index.ID, index]);
  return {rows, byId: new Map(rows.map(q => [q.id, q])), materials: [...materials.keys()], docs, release, files: Object.keys(files).length, bytes: Object.values(files).reduce((n, b) => n + Buffer.byteLength(b), 0), indexBytes: JSON.stringify(index).length};
}
const memoryStore = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: k => void m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }}; };
// Device copies of the catalog. The bodies themselves are shared between the simulated devices: 300 × 90 MB would not fit.
const bodies = new Map();
const deviceCache = () => { const pages = new Set(), units = new Set(), at = p => p ? pages : units; return {clearUnits: () => units.clear(), async get(h, p) { return at(p).has(h) ? bodies.get(h) : null; }, async put(h, b, p) { bodies.set(h, b); at(p).add(h); }, async remove(h) { pages.delete(h); units.delete(h); }}; };

class Student {
  constructor(user, seat, classId, book, bank, rand) { Object.assign(this, {user, seat, classId, book, bank, rand, cache: deviceCache(), store: memoryStore(), problems: [], answered: 0, ids: [], cursor: null});
    this.db = open(user, book, {loseReply: r => r.op === "write" && r.paths[0].startsWith("mathPracticeAttempts/") && !this.sure && rand() < 0.03 && (this.lost = (this.lost || 0) + 1)});
    this.queue = Outbox.open(user.uid, {store: this.store, locks: null}); }
  read(ref) { return Net.retry(() => ref.get({source: "server"})); }
  async signIn() {                             // firebase-auth.js, then app.js loadCloudData and the student's home
    const c = this.db.collection("mpClasses").doc(this.classId), now = TS.now(), out = {};
    const access = (await this.read(this.db.doc("mpAccess/" + this.user.uid))).data(), gate = (await this.read(this.db.doc("mpSettings/access"))).data();
    if (access?.status !== "approved" || gate?.paused) throw Error("not approved");
    this.source = Source.create(this.db, {cache: this.cache, net: Net, purge: async () => { this.problems.push("purged"); }});
    const root = async () => { this.manifest = await (await this.source.fetcher(new URL("manifest.json", this.source.base))).text(); };
    const learning = (async () => { if (this.calibrate && !this.cursor) { await this.read(this.db.doc("mpSettings/learningState")); await Promise.all([this.read(this.db.doc("mpLearning/" + this.user.uid)), this.read(this.db.doc(`mpLearning/${this.user.uid}/parts/recent`))]); } })();
    const [, copy] = await Promise.all([root(), this.read(this.db.doc("mathPracticeMaterials/" + Index.ID)), learning]);
    this.materials = Index.read(copy.data(), this.source.stats.release);
    if (!this.materials) throw Error("the list of materials was not usable");
    const since = this.cursor ?? TS.fromMillis(Date.now() - 400 * 864e5);
    const history = await this.read(this.db.collection("mathPracticeAttempts").where("uid", "==", this.user.uid).where("createdAt", ">=", since).orderBy("createdAt").limit(300));
    out.history = history.size; if (history.size) this.cursor = TS.fromMillis(Math.max(0, history.docs.at(-1).data().createdAt.toMillis() - 300000));
    // The whole index is read and checked as in the app, one material after another; 300 complete indexes would not fit here.
    for (const m of this.materials) await this.reader().load(m.subject, m.id);
    if (!this.legacy) { this.legacy = true; await this.read(this.db.doc(`mpClasses/${this.classId}/weekly/event`)); }
    await Promise.all([this.read(c.collection("examPlans").where("published", "==", true).where("until", ">", now).orderBy("until", "desc").limit(20)), this.review(), this.weeklyHome()]);
    return out;
  }
  // The app's catalog reader over this device's copies; the live root is the one read at sign-in.
  reader() { return Catalog.create(this.source.base, {fetcher: (url, o) => /manifest\.json$/.test(url.pathname) ? Promise.resolve(new Response(this.manifest)) : this.source.fetcher(url, o)}); }
  async questions(ids) { const c = this.reader(), of = new Map(ids.map(i => [this.bank.byId.get(i).materialId, this.bank.byId.get(i).subject])); for (const [m, s] of of) await c.load(s, m); return c.questions(ids); }
  async review() { const d = (await this.read(this.db.collection(`mpClasses/${this.classId}/reviews`).orderBy("until", "desc").limit(1))).docs[0]; this.delivery = d ? {id: d.id, ...d.data()} : null; }
  async weeklyHome() { const s = await this.read(this.db.collection(`mpClasses/${this.classId}/weeklyEvents`).where("until", ">", TS.now()).limit(20)); this.event = s.docs[0] ? {id: s.docs[0].id, ...s.docs[0].data()} : null;
    if (this.event) { this.claim = this.db.collection("mpWeeklyClaims").doc(weekly.claimId(this.event.id, weekly.period(this.event, day), this.user.uid)); this.done = (await this.read(this.claim)).data(); } }
  draw(n, units, from) {                       // n questions from that many units of one material
    const m = from ?? this.materials[Math.floor(this.rand() * this.materials.length)], k = Number(m.id.slice(4)) * PER_MATERIAL, size = Math.min(PER_MATERIAL, this.bank.rows.length - k), all = Math.max(1, Math.floor(size / PER_UNIT)), at = Math.floor(this.rand() * all);
    return Array.from({length: n}, (_, i) => "ld-" + (k + ((at + i % units) % all) * PER_UNIT + Math.floor(this.rand() * Math.min(PER_UNIT, size)) ));
  }
  async practice(ids, mode, reviewKey = "") {
    const rows = await this.questions([...new Set(ids)]);
    for (const q of rows) {
      const real = this.bank.byId.get(q.id);
      if (!real || real.text !== q.text || real.answer !== q.answer || q.choices.length !== 4) this.problems.push("question differs from the bank");
      const id = crypto.randomUUID(), selected = this.rand() < 0.7 ? q.answer : (q.answer + 1) % 4;
      this.queue.add({id, date, materialId: q.materialId, materialTitle: "負荷試験", questionId: q.id, subject: q.subject, chapter: q.chapter, section: q.section, subunit: q.subunit, problemNumber: q.problemNumber || "", kind: q.kind, correct: selected === q.answer, selected, practiceMode: mode, reviewKey, answeredAt: Date.now()});
      this.ids.push(id); this.answered++;
      if (this.queue.count() >= Outbox.BATCH_SIZE) await this.send(false);
    }
    await this.send(true);
  }
  async send(all) { const r = await this.queue.flush({db: this.db, classId: this.classId, studentEmail: this.user.email, serverTimestamp: () => STAMP}, {all}); if (r.error) this.problems.push("answers not stored: " + r.error); }
  free() { return this.practice(this.draw(10, 2), "normal"); }
  weak() { return this.practice(this.draw(10, 4), "weak", "weak3:" + JSON.stringify(["ld", "o"])); }
  ten() { return this.practice(this.draw(10, 3), "challenge10"); }
  async review5() {
    await this.review(); const d = this.delivery; if (!d) throw Error("no delivery");
    const sub = this.db.collection("mpReviewSubmissions").doc(d.id + "_" + this.user.uid);
    if ((await this.read(sub)).exists) throw Error("already submitted");
    const answers = JSON.stringify(d.refs.map((_, i) => i % 4)); await this.questions(d.refs.map(r => r.q));
    await sub.set({uid: this.user.uid, classId: this.classId, deliveryId: d.id, title: d.title, seat: this.seat, answers, elapsedMs: 200000, submittedAt: STAMP});
    await this.practice(d.refs.map(r => r.q), "review5");
  }
  async weekly() {
    await this.weeklyHome(); const c = this.event; if (!c || this.done) throw Error("no challenge");
    const pool = c.scopes.map(s => JSON.parse(s)), rows = weekly.draw(this.bank.rows.filter(q => pool.some(p => p[1] === q.materialId && p[4] === q.subunit)), c.n, this.user.uid, day, c.id), rankId = crypto.randomUUID(), period = weekly.period(c, day);
    await this.claim.set({uid: this.user.uid, classId: this.classId, eventId: c.id, period, day, n: c.n, seat: this.seat, rankId, startedAt: STAMP});
    await this.practice(rows.map(q => q.id), "weekly", "weekly:" + c.id);
    const score = Math.floor(this.rand() * (c.n + 1)), elapsedMs = 100000 + Math.floor(this.rand() * 400000), b = this.db.batch(), board = this.db.collection(`mpClasses/${this.classId}/weeklyEvents/${c.id}/boards/${period}/scores`);
    b.update(this.claim, {finishedAt: STAMP, score, answered: c.n, elapsedMs}); b.set(board.doc(rankId), {seat: this.seat, score, n: c.n, elapsedMs, sortKey: weekly.sortKey(score, elapsedMs)}); await b.commit();
    this.board = board;
  }
  async ranking() { this.seen = (await this.read(this.board.orderBy("sortKey", "desc").limit(60))).size; }     // the live list costs each entry once
  async again() { this.cache.clearUnits(); return this.signIn(); }
}
class Teacher {
  constructor(user, classId, book, bank) { Object.assign(this, {user, classId, book, bank, store: memoryStore(), problems: [], db: open(user, book)}); }
  read(ref) { return Net.retry(() => ref.get({source: "server"})); }
  async signIn() {                             // staff: all materials, the catalog root, the class roster and codes, today's records
    await this.read(this.db.doc("mpAccess/" + this.user.uid)); await this.read(this.db.doc("mpSettings/access"));
    const found = []; for (let q = this.db.collection("mathPracticeMaterials").limit(200), last; ;) { const s = await this.read(last ? q.startAfter(last) : q); found.push(...s.docs); if (s.size < 200) break; last = s.docs.at(-1); }
    if (found.length !== this.bank.materials.length + 1) this.problems.push(`materials ${found.length - 1} of ${this.bank.materials.length}`);
    await this.read(this.db.doc("mpCatalog/current")); await this.roster();
    await this.read(this.db.collection("mpClassCodes").where("classId", "==", this.classId).limit(20)); await this.records();
  }
  async roster() { this.students = (await this.read(this.db.collection("mpAccess").where("classId", "==", this.classId).where("role", "==", "student").limit(100))).size; }
  async records() { this.sync = await Records.sync({db: this.db, uid: this.user.uid, classId: this.classId, Timestamp: TS, store: this.store}, date); }
  async deliver() { const id = crypto.randomUUID(), refs = this.bank.rows.slice(120, 125).map(q => ({s: q.subject, m: q.materialId, q: q.id})); this.delivery = id;
    await this.db.collection(`mpClasses/${this.classId}/reviews`).doc(id).set({title: "5min 負荷", minutes: 5, n: 5, source: "bank", refs, from: STAMP, until: TS.fromMillis(Date.now() + 36e5), createdBy: this.user.uid, createdAt: STAMP}); }
  async screens() {                            // Weekly board, 5min Review results, class status: together, as three open screens
    const [w, r] = await Promise.all([this.read(this.db.collection("mpWeeklyClaims").where("classId", "==", this.classId).where("eventId", "==", this.eventId).where("period", "==", "all").limit(200)),
      this.read(this.db.collection("mpReviewSubmissions").where("classId", "==", this.classId).where("deliveryId", "==", this.delivery).limit(100)), this.records()]);
    this.view = {weekly: w.docs.filter(d => d.data().finishedAt).length, reviews: r.size};
  }
}
const random = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pct = (l, p) => l.length ? Math.round(l[Math.min(l.length - 1, Math.floor(l.length * p))]) : null;

async function cell(bank, students, together) {
  const tag = `s${students}c${together}`, classes = Array.from({length: Math.ceil(students / SIZE)}, (_, i) => `2026-${tag}-${i}`), book = new Book(), users = [], events = new Map(), t0 = Date.now();
  for (let i = 0; i < students + classes.length; i += 50) users.push(...await Promise.all(Array.from({length: Math.min(50, students + classes.length - i)}, (_, k) => signUp(`${tag}-${i + k}-${bank.rows.length}`))));
  const docs = classes.flatMap((id, i) => { const e = crypto.randomUUID(), u = bank.rows[((i % 6) * PER_MATERIAL)]; events.set(id, e);
    return [["mpClasses/" + id, {name: id, schoolYear: 2026, active: true}], ["mpClassCodes/" + ("K" + tag + i).toUpperCase(), {classId: id, active: true}], ["mpAccess/" + users[students + i].uid, {role: "teacher", status: "approved", classIds: [id]}],
      [`mpClasses/${id}/weeklyEvents/${e}`, {title: "負荷", comment: "", scopes: [weekly.scope(u)], n: 10, min: 10, lock: 5, attempts: "once", from: TS.fromMillis(Date.now() - 36e5), until: TS.fromMillis(Date.now() + 864e5), createdAt: TS.now(), updatedAt: TS.now(), updatedBy: "x"}]]; });
  for (let i = 0; i < students; i++) docs.push(["mpAccess/" + users[i].uid, {role: "student", status: "approved", classId: classes[Math.floor(i / SIZE)], number: i % SIZE + 1, name: "合成" + i}]);
  await seed(docs);
  const S = users.slice(0, students).map((u, i) => new Student(u, i % SIZE + 1, classes[Math.floor(i / SIZE)], book, bank, random(i * 7919 + students * 31 + together)));
  const T = classes.map((c, i) => Object.assign(new Teacher(users[students + i], c, book, bank), {eventId: events.get(c)}));
  const steps = {}, waves = Array.from({length: Math.ceil(students / together)}, (_, i) => S.slice(i * together, (i + 1) * together));
  const run = async (name, groups, f) => {
    book.step(name); const user = [], failed = {}, mem = [], start = performance.now(); let n = 0;
    for (const g of groups) await Promise.all(g.map(async x => { const t = performance.now(); try { await f(x); user.push(performance.now() - t); } catch (e) { const k = (e.code || e.message).slice(0, 60); failed[k] = (failed[k] || 0) + 1; } n++; }));
    const s = book.steps[name], ms = s.ms.sort((a, b) => a - b); user.sort((a, b) => a - b);
    steps[name] = {users: n, wallMs: Math.round(performance.now() - start), userMs: {p50: pct(user, 0.5), p95: pct(user, 0.95), max: pct(user, 1)}, requestMs: {p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: pct(ms, 1)}, requests: s.requests, reads: s.reads, writes: s.writes, downMB: +(s.down / 2 ** 20).toFixed(2), upMB: +(s.up / 2 ** 20).toFixed(2),
      usd: +(s.reads * PRICE.reads + s.writes * PRICE.writes + s.down * PRICE.egress).toFixed(5), failedUsers: failed, refusedRequests: s.failed};
    if (process.env.LOG) console.log(tag, name, JSON.stringify(steps[name]));
  };
  await run("教員：ログイン", [T], x => x.signIn()); await run("教員：5min Review 配信", [T], x => x.deliver());
  await run("ログイン（初めての端末）", waves, x => x.signIn()); await run("フリー演習", waves, x => x.free()); await run("苦手克服", waves, x => x.weak()); await run("10分チャレンジ", waves, x => x.ten());
  await run("5min Review", waves, x => x.review5()); await run("Weekly Challenge", waves, x => x.weekly()); await run("Weekly 順位表", waves, x => x.ranking());
  await run("教員画面（順位表・提出・学習状況）", [T], x => x.screens()); await run("ログイン（2回目・同じ端末）", waves, x => x.again());
  // ---- integrity: what the server holds against what every student did
  const bad = [], want = new Map(S.flatMap(s => s.ids.map(id => [id, s.user.uid]))), seen = new Map(); let docsStored = 0;
  for (const c of classes) for (const d of await ownerQuery("mathPracticeAttempts", "classId", c)) { docsStored++; for (const a of d.answers) { seen.set(a.id, (seen.get(a.id) || 0) + 1); if (want.get(a.id) !== d.uid) bad.push("an answer of nobody or somebody else"); } }
  const missing = [...want.keys()].filter(id => !seen.has(id)).length, twice = [...seen.values()].filter(n => n > 1).length;
  const claims = []; for (const c of classes) claims.push(...await ownerQuery("mpWeeklyClaims", "classId", c));
  const boards = (await ownerQuery("scores", null, null, true)).filter(b => classes.includes(b.path.split("/")[1])), subs = []; for (const c of classes) subs.push(...await ownerQuery("mpReviewSubmissions", "classId", c));
  const key = new Map(claims.map(c => [c.rankId, weekly.sortKey(c.score, c.elapsedMs)]));
  for (const b of boards) if (key.get(b.path.split("/").at(-1)) !== b.sortKey) bad.push("a ranking entry differs from the attempt");
  const sizeOf = c => S.filter(s => s.classId === c).length;
  for (const s of S) { bad.push(...s.problems); if (s.queue.count()) bad.push("answers left on the device"); if (s.seen !== sizeOf(s.classId) && together >= students) bad.push("ranking incomplete: " + s.seen); }
  for (const t of T) { const n = sizeOf(t.classId), got = Records.summarize(t.sync.cache, date, date).total, all = S.filter(s => s.classId === t.classId).reduce((k, s) => k + s.answered, 0); bad.push(...t.problems); if (t.view?.weekly !== n || t.view?.reviews !== n || got !== all) bad.push(`teacher sees ${JSON.stringify(t.view)} / ${got} of ${all} answers`); }
  const integrity = {answers: want.size, storedAnswers: seen.size, missing, twice, documents: docsStored, repliesLost: S.reduce((n, s) => n + (s.lost || 0), 0), weekly: claims.filter(c => c.finishedAt).length, ranking: boards.length, submissions: subs.length, expected: students, problems: [...new Set(bad)].slice(0, 20), problemCount: bad.length};
  integrity.ok = !missing && !twice && !bad.length && integrity.weekly === students && boards.length === students && subs.length === students;
  const sum = k => Object.values(steps).reduce((n, s) => n + s[k], 0), failed = Object.values(steps).reduce((n, s) => n + Object.values(s.failedUsers).reduce((a, b) => a + b, 0), 0), ops = Object.values(steps).reduce((n, s) => n + s.users, 0);
  return {questions: bank.rows.length, students, together, classes: classes.length, seconds: Math.round((Date.now() - t0) / 1000), errorRate: +(failed / ops).toFixed(5), reads: sum("reads"), writes: sum("writes"), downMB: +sum("downMB").toFixed(1), upMB: +sum("upMB").toFixed(1), usd: +sum("usd").toFixed(4),
    freeShare: {reads: +(sum("reads") / 50000).toFixed(3), writes: +(sum("writes") / 20000).toFixed(3)}, steps, integrity, memoryMB: Math.round(process.memoryUsage().rss / 2 ** 20)};
}
// The day that was measured with the real app in Chromium: 66 materials, 60 earlier records, one student. Same counts or stop.
async function calibrate() {
  const m = require("./measured-app-2026-12-23.json").steps, bank = bankOf(66 * PER_MATERIAL), book = new Book(), u = await signUp("calibration"), c = "2026-cal"; await seed(bank.docs);
  await seed([["mpClasses/" + c, {name: c, schoolYear: 2026, active: true}], ["mpSettings/access", {paused: false}], ["mpSettings/weeklyRelease", {enabled: true}], ["mpAccess/" + u.uid, {role: "student", status: "approved", classId: c, number: 1, name: "x"}],
    [`mpClasses/${c}/weeklyEvents/${crypto.randomUUID()}`, {title: "x", scopes: [weekly.scope(bank.rows[0])], n: 10, attempts: "once", from: TS.fromMillis(0), until: TS.fromMillis(Date.now() + 1e8)}],
    ...Array.from({length: 60}, (_, i) => ["mathPracticeAttempts/" + crypto.randomUUID(), {uid: u.uid, classId: c, date, v: 2, n: 0, ids: [], answers: [], createdAt: TS.fromMillis(Date.now() - 1e8 - i * 60000)}])]);
  const s = new Student(u, 1, c, book, bank, random(1)); s.calibrate = true; const out = {};
  for (const [name, f, want] of [["newDevice", () => s.signIn(), m.newDevice], ["sameDevice", () => s.again(), m.sameDevice]]) {
    book.log = []; book.step(name); await f(); const got = require("../../usage-meter.js").total(book.log);
    out[name] = {simulated: got.reads, browser: want.reads, by: Object.fromEntries([...new Set([...Object.keys(got.by), ...Object.keys(want.by)])].filter(k => got.by[k] !== want.by[k]).map(k => [k, [got.by[k] || 0, want.by[k] || 0]]))};
  }
  return out;
}
(async () => {
  const calibration = await calibrate(); console.log("CALIBRATION", JSON.stringify(calibration));
  const bank = bankOf(TOTAL), t = Date.now(); await seed(bank.docs); await seed([["mpSettings/access", {paused: false}], ["mpSettings/weeklyRelease", {enabled: true}]]);
  const about = {questions: TOTAL, materials: bank.materials.length, files: bank.files, MB: +(bank.bytes / 2 ** 20).toFixed(1), materialListKB: Math.round(bank.indexBytes / 1024), seedSeconds: Math.round((Date.now() - t) / 1000)}, cells = [];
  console.log("BANK", JSON.stringify(about));
  for (const [students, together] of QUICK ? [[40, 40]] : [[200, 40], [200, 100], [300, 40], [300, 100], [300, 300]]) {
    const r = await cell(bank, students, together); cells.push(r); console.log("CELL", JSON.stringify({...r, steps: undefined}));
    fs.writeFileSync(OUT, JSON.stringify({measuredAt: new Date().toISOString(), environment: `${process.platform} ${require("node:os").cpus().length} CPU, Firestore emulator`, bank: about, calibration, cells}, null, 1));
    await pause(500);
  }
  const wrong = Object.values(calibration).filter(x => Math.abs(x.simulated - x.browser) > 0.03 * x.browser);
  process.exit(cells.every(c => c.integrity.ok && c.errorRate === 0) && !wrong.length ? 0 : 1);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
