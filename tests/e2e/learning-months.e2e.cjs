// Monthly learning state on the emulators: the student sees the same figures and the same review questions as from the
// full history, with bounded reads; the raw records are untouched; nobody reads or writes another student's state.
const {chromium} = require("playwright");
const kit = require("./kit.cjs"), {total, HOOK} = require("../load/read-billing.cjs"), L = require("../../learning-state.js");
const PORT = 8134, CLASS = "2026-months", RECORDS = Number(process.env.RECORDS || 240), checks = [];
const check = (label, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail).slice(0, 900)); };
const jst = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10), DAY = 86400000;
const hex = (a, n) => a.repeat(8) + "-" + a.repeat(4) + "-4" + a.repeat(3) + "-8" + a.repeat(3) + "-" + String(n).padStart(12, "0");
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch();
  try {
    await kit.seed("mpClasses/" + CLASS, {name: "月次 1組", schoolYear: 2026, active: true});
    await kit.seed("mpClasses/2026-other", {name: "別", schoolYear: 2026, active: true});
    const units = [["数学A", "mo-a", "場合の数", "場合の数", "順列", 24], ["数学A", "mo-a", "場合の数", "場合の数", "組合せ", 24], ["数学B", "mo-b", "数列", "数列", "等差数列", 24]];
    await kit.publish("mo1", units, {title: id => "教材 " + id});
    const s = await kit.openPage(browser, PORT, {width: 390, height: 844}, {init: HOOK}), uid = await kit.signIn(s.page, "mo-student");
    // Records over the last 190 days: free practice, 苦手克服, 間隔反復 and 5-minute reviews.
    const q = n => { const i = n % 72, u = units[Math.floor(i / 24)]; return {questionId: "e2e-mo1-" + (i + 1), materialId: u[1], materialTitle: "教材 " + u[1], subject: u[0], chapter: u[2], section: u[3], subunit: u[4], problemNumber: "P" + (i + 1), kind: "類題", orig: "o-" + u[4] + "-" + (i % 24 % 6)}; };
    for (let i = 0; i < RECORDS; i++) {
      const at = Date.now() - (190 - i * 189 / RECORDS) * DAY, mode = ["normal", "normal", "weak", "spaced", "daily5"][i % 5];
      const answers = Array.from({length: 5}, (_, k) => { const {orig, ...row} = q(i * 7 + (mode === "weak" ? k * 6 : k)), key = JSON.stringify([row.materialId, orig]);
        return {id: hex("a", i * 5 + k), ...row, correct: (i * 5 + k) % 4 !== 0, selected: 0, practiceMode: mode, reviewKey: mode === "weak" ? "weak3:" + key : mode === "spaced" ? row.materialId + "|" + orig + "|" + jst(at - 3 * DAY) + "|3" : "", answeredAt: Math.floor(at) + k}; });
      await kit.seed("mathPracticeAttempts/" + hex("b", i), {uid, classId: CLASS, studentEmail: "mo-student@example.invalid", date: jst(at), v: 2, n: 5, ids: answers.map(a => a.id), answers, createdAt: new Date(at + 1000)});
    }
    const rawBefore = JSON.stringify(await kit.fetchDoc("mathPracticeAttempts/" + hex("b", 0)));
    await kit.seed("mpAccess/" + uid, {role: "student", status: "approved", classId: CLASS, number: 5, name: "合成 月次"});
    const settle = async page => { for (let still = 0, last = -1; still < 10;) { await page.waitForTimeout(250); const [fly, n] = await page.evaluate(() => [__reads.fly, __reads.list.length]); still = fly <= 0 && n === last ? still + 1 : 0; last = n; } };
    const login = async () => { await s.page.click("[data-role=student]"); await s.page.waitForSelector("#student-view:not(.hidden)"); await settle(s.page); return total(await s.page.evaluate(() => __reads.list.splice(0))); };
    // Everything on the student's home that comes from the history, and 学習カルテ for every subject.
    const view = async () => {
      const home = await s.page.evaluate(() => ({cards: [...document.querySelectorAll("#student-view .student-mode")].map(c => c.querySelector("h3").textContent + "：" + c.querySelector(".material-tag").textContent), count: document.querySelector("#student-history-count").textContent,
        rate: document.querySelector("#accuracy-rate")?.textContent, week: document.querySelector("#week-count")?.textContent, trend: document.querySelector("#student-trend")?.innerText, overview: document.querySelector(".learning-progress-card")?.innerText, latest: document.querySelector("#student-history").innerText}));
      await s.page.evaluate(() => [...document.querySelectorAll("#student-view .student-mode")].find(c => c.querySelector("h3").textContent === "学習カルテ").querySelector("button").click());
      await s.page.locator("[data-k-report] .stats-grid").waitFor();
      const karte = {};
      for (const sub of ["全科目", "数学A", "数学B"]) { await s.page.selectOption("[data-k-sub]", sub); karte[sub] = (await s.page.locator("[data-k-report]").innerText()).split("\n").sort().join("\n"); }
      await s.page.click("[data-k-close]"); await settle(s.page);
      const karteReads = total(await s.page.evaluate(() => __reads.list.splice(0)));
      return {home, karte, karteReads};
    };
    // ---- First sign-in: the full history, then the state is built in the background.
    const first = await login();
    for (let i = 0; i < 80 && !(await kit.fetchDoc("mpLearning/" + uid)); i++) await s.page.waitForTimeout(250);
    await settle(s.page); await s.page.evaluate(() => __reads.list.splice(0));
    const main = await kit.fetchDoc("mpLearning/" + uid), end = L.closable(jst(Date.now()));
    check("the first sign-in builds the state", main?.through.stringValue === end && JSON.parse(main.body.stringValue).complete, main && {through: main.through, end});
    const months = await kit.list("mpLearningMonths");
    const closed = months.flatMap(d => L.cells([JSON.parse(d.fields.body.stringValue)])).reduce((n, c) => n + c.n, 0), recent = L.unpackRecent((await kit.fetchDoc(`mpLearning/${uid}/parts/recent`)).body.stringValue, uid);
    check("closed months and recent answers are all answers", closed + recent.length === RECORDS * 5, {closed, recent: recent.length});
    const kept = recent.filter(h => h.date > jst(Date.now() - 31 * DAY)).length;
    check("every answer of the last month is among the recent ones", kept === (await kit.list("mathPracticeAttempts")).filter(d => d.fields.date.stringValue > jst(Date.now() - 31 * DAY)).length * 5, kept);
    const withState = await view();
    // ---- The same student without the state (deleted on the server and the device): the full history as before.
    const signOut = async () => { await s.page.click("#auth-logout"); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth && !mathPracticeFirebase.auth.currentUser && document.readyState === "complete"); await s.page.waitForTimeout(800); await kit.signIn(s.page, "mo-student"); };
    await signOut();
    check("sign-out removes the state from the device", await s.page.evaluate(() => !Object.keys(localStorage).some(k => /mp-learning|mp-history/.test(k))));
    const second = await login(), shared = await view();
    check("another sign-in after sign-out: same figures and review sets", JSON.stringify([shared.home, shared.karte]) === JSON.stringify([withState.home, withState.karte]), {a: shared.home, b: withState.home});
    await s.page.waitForTimeout(100);
    // Old way: hide the state by blocking its reads.
    await signOut(); await s.page.evaluate(() => { const D = firebase.firestore.DocumentReference.prototype, get = D.get; D.get = function (...a) { return this.path.startsWith("mpLearning/") ? Promise.reject(Object.assign(new Error("off"), {code: "permission-denied"})) : get.apply(this, a); }; });
    const old = await login(), full = await view();
    check("same home figures as from the full history", JSON.stringify(full.home) === JSON.stringify(shared.home), {full: full.home, state: shared.home});
    check("same 学習カルテ as from the full history", JSON.stringify(full.karte) === JSON.stringify(shared.karte), {full: full.karte["全科目"].slice(0, 300), state: shared.karte["全科目"].slice(0, 300)});
    check("reads at a sign-in after sign-out are bounded", second.by.mathPracticeAttempts < 15 && old.by.mathPracticeAttempts >= RECORDS, {second, old});
    console.log("MONTHS " + JSON.stringify({records: RECORDS, first: first.reads, stateSignIn: second.reads, fullSignIn: old.reads, karte: shared.karteReads.reads, by: second.by, stateBytes: main.body.stringValue.length, recentBytes: JSON.stringify(recent).length, months: months.length}));
    // ---- Older records on request.
    await signOut(); await login();
    await s.page.evaluate(() => { document.querySelector("#student-history").closest("details").open = true; });
    const month = jst(Date.now() - 120 * DAY).slice(0, 7);
    await s.page.fill("#student-history-month", month); await s.page.click("#student-history-load"); await s.page.locator("#student-history-old .history-row").first().waitFor();
    check("older records are shown for the chosen month only", (await s.page.locator("#student-history-old .history-row small").allInnerTexts()).every(t => t.startsWith(month)));
    check("raw records are unchanged", JSON.stringify(await kit.fetchDoc("mathPracticeAttempts/" + hex("b", 0))) === rawBefore && (await kit.list("mathPracticeAttempts")).length === Math.min(300, RECORDS));

    // ---- Access: own state only; figures only for a class and month with a record of one's own.
    const o = await kit.openPage(browser, PORT, {width: 390, height: 844}), other = await kit.signIn(o.page, "mo-other");
    await kit.seed("mpAccess/" + other, {role: "student", status: "approved", classId: CLASS, number: 6, name: "合成 他"});
    const t = await kit.openPage(browser, PORT, {width: 1280, height: 900}), teacher = await kit.signIn(t.page, "mo-teacher");
    await kit.seed("mpAccess/" + teacher, {role: "teacher", status: "approved", classIds: [CLASS]});
    const x = await kit.openPage(browser, PORT, {width: 1280, height: 900}), outsider = await kit.signIn(x.page, "mo-outsider");
    await kit.seed("mpAccess/" + outsider, {role: "teacher", status: "approved", classIds: ["2026-other"]});
    const attempt = (page, code, arg) => page.evaluate(async ([code, arg]) => { const db = mathPracticeFirebase.db, now = firebase.firestore.FieldValue.serverTimestamp(); try { await eval("(" + code + ")")(db, arg, now); return "allowed"; } catch (e) { return e.code || String(e); } }, [String(code), arg]);
    const id = months[0].name.split("/").pop(), m = months[0].fields, arg = {uid, other, id, CLASS, month: m.month.stringValue, proof: m.proof.stringValue, rev: Number(main.rev.integerValue)};
    const denied = {
      "another student reads the state": [o.page, (db, a) => db.doc("mpLearning/" + a.uid).get()],
      "another student reads the recent answers": [o.page, (db, a) => db.doc("mpLearning/" + a.uid + "/parts/recent").get()],
      "another student reads a month": [o.page, (db, a) => db.doc("mpLearningMonths/" + a.id).get()],
      "another student lists the class's months": [o.page, (db, a) => db.collection("mpLearningMonths").where("classId", "==", a.CLASS).limit(100).get()],
      "another student overwrites the state": [o.page, (db, a, now) => db.doc("mpLearning/" + a.uid).set({uid: a.uid, rev: a.rev + 1, through: "", cursor: 0, body: "{}", updatedAt: now})],
      "a student adds a month with someone else's record": [o.page, (db, a, now) => db.doc("mpLearningMonths/" + a.other + "_" + a.month + "_" + a.CLASS).set({uid: a.other, classId: a.CLASS, month: a.month, proof: a.proof, body: "{}", updatedAt: now})],
      "a student writes the class month": [o.page, (db, a, now) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).set({classId: a.CLASS, month: a.month, students: 1, body: "{}", updatedAt: now, updatedBy: a.other})],
      "a student adds a month of a class they were not in": [s.page, (db, a, now) => db.doc("mpLearningMonths/" + a.uid + "_" + a.month + "_2026-other").set({uid: a.uid, classId: "2026-other", month: a.month, proof: a.proof, body: "{}", updatedAt: now})],
      "a device with an older state overwrites it": [s.page, (db, a, now) => db.doc("mpLearning/" + a.uid).set({uid: a.uid, rev: 1, through: "", cursor: 0, body: "{}", updatedAt: now})],
      "the student deletes the state": [s.page, (db, a) => db.doc("mpLearning/" + a.uid).delete()],
      "a teacher reads the student's state": [t.page, (db, a) => db.doc("mpLearning/" + a.uid).get()],
      "another class's teacher lists the months": [x.page, (db, a) => db.collection("mpLearningMonths").where("classId", "==", a.CLASS).limit(100).get()],
      "another class's teacher reads the class month": [x.page, (db, a) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).get()]
    };
    for (const [label, [page, code]] of Object.entries(denied)) { const r = await attempt(page, code, arg); check("refused: " + label, r === "permission-denied", r); }

    // ---- Teacher: the class month, kept without students.
    await t.page.click("[data-role=teacher]"); await t.page.locator("#teacher-groups .group-card").first().waitFor();
    await t.page.click("#teacher-analysis");
    const box = t.page.locator(".closed-months"); await box.locator("input[type=month]").fill(arg.month);
    await box.getByRole("button", {name: "この月を表示"}).click(); await box.locator(".unit-row").first().waitFor();
    const cm = await kit.fetchDoc("mpClassMonths/" + CLASS + "_" + arg.month);
    check("teacher: first-answer accuracy of the class month is shown and kept", /集計済みの生徒 1人/.test(await box.innerText()) && cm?.students.integerValue === "1");
    check("the class month holds no student ID or name", cm && !JSON.stringify(cm.body).includes(uid) && !JSON.stringify(cm).includes("合成 月次"));
    check("no page errors", ![s, o, t, x].some(p => p.errors.length), [s, o, t, x].flatMap(p => p.errors));
  } catch (error) { check("the test ran to the end", false, String(error)); }
  finally { await browser.close(); server.close(); }
  console.log(JSON.stringify({monthsE2E: checks.length, passed: checks.filter(Boolean).length}));
  process.exit(checks.every(Boolean) ? 0 : 1);
})();
