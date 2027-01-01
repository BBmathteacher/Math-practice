const {shellTab} = require("./shell-tab.cjs");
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
      await shellTab(s.page, "student", "記録");
      const home = await s.page.evaluate(() => ({cards: [...document.querySelectorAll("#student-view .student-mode")].map(c => c.querySelector("h3").textContent + "：" + c.querySelector(".material-tag").textContent), count: document.querySelector("#student-history-count").textContent,
        rate: document.querySelector("#accuracy-rate")?.textContent, week: document.querySelector("#week-count")?.textContent, trend: document.querySelector("#student-trend")?.innerText, overview: document.querySelector(".learning-progress-card")?.innerText, latest: document.querySelector("#student-history").innerText}));
      await shellTab(s.page, "student", "学ぶ"); await s.page.evaluate(() => [...document.querySelectorAll("#student-view .student-mode")].find(c => c.querySelector("h3").textContent === "学習カルテ").querySelector("button").click());
      await s.page.locator("[data-k-report] .stats-grid").waitFor();
      const karte = {};
      for (const sub of ["全科目", "数学A", "数学B"]) { await s.page.selectOption("[data-k-sub]", sub); karte[sub] = (await s.page.locator("[data-k-report]").innerText()).split("\n").sort().join("\n"); }
      await s.page.click("[data-k-close]"); await settle(s.page);
      const karteReads = total(await s.page.evaluate(() => __reads.list.splice(0)));
      return {home, karte, karteReads};
    };
    const signOut = async () => { await s.page.click("#auth-logout"); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth && !mathPracticeFirebase.auth.currentUser && document.readyState === "complete"); await s.page.waitForTimeout(800); await kit.signIn(s.page, "mo-student"); };
    // ---- Not switched on: nothing is built.
    await login(); check("switched off: no state is built", (await kit.list("mpLearning")).length === 0);
    await kit.seed("mpSettings/learningState", {enabled: true, all: false, classes: ["2026-other"]});
    await signOut(); await login(); check("switched on for another class: no state is built", (await kit.list("mpLearning")).length === 0);
    // ---- Switched on for this class. Two devices at once, and one of them is closed in the middle.
    await kit.seed("mpSettings/learningState", {enabled: true, all: false, classes: [CLASS]});
    await signOut();
    const twin = await kit.openPage(browser, PORT, {width: 390, height: 844}); await kit.signIn(twin.page, "mo-student");
    const cut = await kit.openPage(browser, PORT, {width: 390, height: 844}); await kit.signIn(cut.page, "mo-student");
    const go = async page => { await page.click("[data-role=student]"); await page.waitForSelector("#student-view:not(.hidden)"); };
    const both = Promise.all([go(twin.page), go(cut.page).then(() => cut.context.close())]);
    const first = await login(); await both;
    for (let i = 0; i < 80 && !(await kit.fetchDoc("mpLearning/" + uid)); i++) await s.page.waitForTimeout(250);
    await settle(s.page); await s.page.evaluate(() => __reads.list.splice(0));
    const main = await kit.fetchDoc("mpLearning/" + uid), end = L.closable(jst(Date.now()));
    check("two devices at once: saved once, the other device keeps working", Number(main.rev.integerValue) === 1 && !twin.errors.length, {rev: main.rev, errors: twin.errors});
    check("the first sign-in builds the state", main?.through.stringValue === end && JSON.parse(main.body.stringValue).complete, main && {through: main.through, end});
    const months = await kit.list("mpLearningMonths");
    const closed = months.flatMap(d => L.cells([JSON.parse(d.fields.body.stringValue)])).reduce((n, c) => n + c.n, 0), recent = L.unpackRecent((await kit.fetchDoc(`mpLearning/${uid}/parts/recent`)).body.stringValue, uid);
    check("closed months and recent answers are all answers", closed + recent.length === RECORDS * 5, {closed, recent: recent.length});
    const kept = recent.filter(h => h.date > jst(Date.now() - 31 * DAY)).length;
    check("every answer of the last month is among the recent ones", kept === (await kit.list("mathPracticeAttempts")).filter(d => d.fields.date.stringValue > jst(Date.now() - 31 * DAY)).length * 5, kept);
    const withState = await view();
    // ---- The same student without the state (deleted on the server and the device): the full history as before.
    await signOut();
    check("sign-out removes the state from the device", await s.page.evaluate(() => !Object.keys(localStorage).some(k => /mp-learning|mp-history/.test(k))));
    const second = await login(), shared = await view();
    check("another sign-in after sign-out: same figures and review sets", JSON.stringify([shared.home, shared.karte]) === JSON.stringify([withState.home, withState.karte]), {a: shared.home, b: withState.home});
    await s.page.waitForTimeout(100);
    // Switched off again on the same device, without a sign-out: the full history comes back.
    await kit.seed("mpSettings/learningState", {enabled: false, all: false, classes: []});
    await s.page.reload(); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
    const old = await login(), full = await view();
    check("same home figures as from the full history", JSON.stringify(full.home) === JSON.stringify(shared.home), {full: full.home, state: shared.home});
    check("same 学習カルテ as from the full history", JSON.stringify(full.karte) === JSON.stringify(shared.karte), {full: full.karte["全科目"].slice(0, 300), state: shared.karte["全科目"].slice(0, 300)});
    check("reads at a sign-in after sign-out are bounded", second.by.mathPracticeAttempts < 15 && old.by.mathPracticeAttempts >= RECORDS, {second, old});
    console.log("MONTHS " + JSON.stringify({records: RECORDS, first: first.reads, stateSignIn: second.reads, fullSignIn: old.reads, karte: shared.karteReads.reads, by: second.by, stateBytes: main.body.stringValue.length, recentBytes: JSON.stringify(recent).length, months: months.length}));
    await kit.seed("mpSettings/learningState", {enabled: true, all: true, classes: []});
    // ---- Older records on request.
    await signOut(); await login();
    await shellTab(s.page, "student", "記録"); await s.page.evaluate(() => { document.querySelector("#student-history").closest("details").open = true; });
    const month = jst(Date.now() - 120 * DAY).slice(0, 7);
    await s.page.fill("#student-history-month", month); await s.page.click("#student-history-load"); await s.page.locator("#student-history-old .history-row").first().waitFor();
    check("older records are shown for the chosen month only", (await s.page.locator("#student-history-old .history-row small").allInnerTexts()).every(t => t.startsWith(month)));
    check("raw records are unchanged", JSON.stringify(await kit.fetchDoc("mathPracticeAttempts/" + hex("b", 0))) === rawBefore && (await kit.list("mathPracticeAttempts")).length === RECORDS);

    // ---- Access: own state only; figures only for a class and month with a record of one's own.
    const o = await kit.openPage(browser, PORT, {width: 390, height: 844}), other = await kit.signIn(o.page, "mo-other");
    await kit.seed("mpAccess/" + other, {role: "student", status: "approved", classId: CLASS, number: 6, name: "合成 他"});
    const t = await kit.openPage(browser, PORT, {width: 1280, height: 900}), teacher = await kit.signIn(t.page, "mo-teacher");
    await kit.seed("mpAccess/" + teacher, {role: "teacher", status: "approved", classIds: [CLASS]});
    const x = await kit.openPage(browser, PORT, {width: 1280, height: 900}), outsider = await kit.signIn(x.page, "mo-outsider");
    await kit.seed("mpAccess/" + outsider, {role: "teacher", status: "approved", classIds: ["2026-other"]});
    const attempt = (page, code, arg) => page.evaluate(async ([code, arg]) => { const db = mathPracticeFirebase.db, now = firebase.firestore.FieldValue.serverTimestamp(); try { await eval("(" + code + ")")(db, arg, now); return "allowed"; } catch (e) { return e.code || String(e); } }, [String(code), arg]);
    const id = months[0].name.split("/").pop(), arg = {uid, other, teacher, id, CLASS, month: months[0].fields.month.stringValue, rev: Number(main.rev.integerValue)};
    const denied = {
      "another student reads the state": [o.page, (db, a) => db.doc("mpLearning/" + a.uid).get()],
      "another student reads the recent answers": [o.page, (db, a) => db.doc("mpLearning/" + a.uid + "/parts/recent").get()],
      "another student reads a month": [o.page, (db, a) => db.doc("mpLearningMonths/" + a.id).get()],
      "another student lists the months": [o.page, (db, a) => db.collection("mpLearningMonths").where("uid", "==", a.uid).limit(100).get()],
      "another student overwrites the state": [o.page, (db, a, now) => db.doc("mpLearning/" + a.uid).set({uid: a.uid, rev: a.rev + 1, through: "", cursor: 0, body: "{}", updatedAt: now})],
      "another student writes a month": [o.page, (db, a, now) => db.doc("mpLearningMonths/" + a.id).set({uid: a.uid, month: a.month, rev: a.rev + 1, body: "{}", updatedAt: now})],
      "a month is written without the state": [s.page, (db, a, now) => db.doc("mpLearningMonths/" + a.id).set({uid: a.uid, month: a.month, rev: a.rev + 1, body: "{}", updatedAt: now})],
      "a student writes the class month": [o.page, (db, a, now) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).set({classId: a.CLASS, month: a.month, students: 1, body: "{}", createdAt: now, createdBy: a.other})],
      "a student reads who answered what": [o.page, (db, a) => db.doc("mpClassFirst/" + a.CLASS + "_0").get()],
      "a student switches the feature": [o.page, (db, a, now) => db.doc("mpSettings/learningState").set({enabled: false, all: false, classes: [], updatedAt: now, updatedBy: a.other})],
      "a teacher switches the feature": [t.page, (db, a, now) => db.doc("mpSettings/learningState").set({enabled: false, all: false, classes: [], updatedAt: now, updatedBy: a.teacher})],
      "a teacher writes a class month on its own": [t.page, (db, a, now) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).set({classId: a.CLASS, month: a.month, students: 1, body: "{}", createdAt: now, createdBy: a.teacher})],
      "a device with an older state overwrites it": [s.page, (db, a, now) => db.doc("mpLearning/" + a.uid).set({uid: a.uid, rev: 1, through: "", cursor: 0, body: "{}", updatedAt: now})],
      "the student deletes the state": [s.page, (db, a) => db.doc("mpLearning/" + a.uid).delete()],
      "a teacher reads the student's state": [t.page, (db, a) => db.doc("mpLearning/" + a.uid).get()],
      "a teacher reads the student's months": [t.page, (db, a) => db.doc("mpLearningMonths/" + a.id).get()],
      "another class's teacher reads who answered what": [x.page, (db, a) => db.doc("mpClassFirst/" + a.CLASS + "_0").get()],
      "another class's teacher reads the class month": [x.page, (db, a) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).get()]
    };
    for (const [label, [page, code]] of Object.entries(denied)) { const r = await attempt(page, code, arg); check("refused: " + label, r === "permission-denied", r); }

    // ---- Teacher: class months from the raw records. One forged record (its result contradicts the key) is left out.
    await kit.seed("mpAccess/" + other, {role: "student", status: "approved", classId: CLASS, number: 6, name: "合成 他"});
    const forgedAt = Date.now() - 100 * DAY, forged = {id: hex("c", 1), ...q(3), correct: true, selected: 1, practiceMode: "normal", reviewKey: "", answeredAt: Math.floor(forgedAt)}; delete forged.orig;
    await kit.seed("mathPracticeAttempts/" + hex("d", 1), {uid: other, classId: CLASS, studentEmail: "x@example.invalid", date: jst(forgedAt), v: 2, n: 1, ids: [forged.id], answers: [forged], createdAt: new Date(forgedAt)});
    await t.page.click("[data-role=teacher]"); await t.page.locator("#teacher-groups .group-card").first().waitFor();
    await shellTab(t.page, "teacher", "生徒"); await t.page.click("#teacher-analysis");
    const box = t.page.locator(".closed-months"), run = box.getByRole("button", {name: "未集計の月を集計して保存"});
    await run.click(); await box.locator(".unit-row").first().waitFor({timeout: 60000});
    const cms = await kit.list("mpClassMonths"), bodies = cms.map(d => JSON.parse(d.fields.body.stringValue)), firsts = await kit.list("mpClassFirst");
    const rawAll = (await kit.list("mathPracticeAttempts")).filter(d => d.fields.uid.stringValue === uid && d.fields.date.stringValue <= end).length * 5;
    check("teacher: every closed month is stored from the raw records", bodies.reduce((n, b) => n + b.a[0] + b.mismatch, 0) === rawAll + 1 && firsts.length === 8, {stored: bodies.map(b => [b.a, b.mismatch]), rawAll});
    check("teacher: records that contradict the key are left out", bodies.reduce((n, b) => n + b.mismatch, 0) >= 1 && bodies.every(b => b.unverified === 0));
    check("teacher: units and original questions are shown", await box.locator("details .unit-row", {hasText: "原題 o-"}).count() > 0);
    check("the class month holds no student ID or name", !JSON.stringify(cms.map(d => d.fields.body)).includes(uid) && !JSON.stringify(cms).includes("合成"));
    const before = JSON.stringify(cms); await run.click(); await box.getByText(/新しく集計する月はありません/).waitFor();
    check("teacher: a second run changes nothing", JSON.stringify(await kit.list("mpClassMonths")) === before);
    const [file] = await Promise.all([t.page.waitForEvent("download"), box.getByRole("button", {name: /Test Craft/}).click()]);
    const data = JSON.parse(require("node:fs").readFileSync(await file.path(), "utf8"));
    check("Test Craft file: rates per unit, original and question, no student", data.schema === "mp-first-accuracy" && data.units[0].originals[0].questions.length > 0 && !JSON.stringify(data).includes(uid));
    for (const [label, code] of Object.entries({
      "a stored class month is changed": (db, a, now) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).set({classId: a.CLASS, month: a.month, students: 9, body: "{}", createdAt: now, createdBy: a.teacher}),
      "a stored class month is deleted": (db, a) => db.doc("mpClassMonths/" + a.CLASS + "_" + a.month).delete(),
      "a closed month is counted again": (db, a, now) => db.doc("mpClassFirst/" + a.CLASS + "_0").set({classId: a.CLASS, through: a.month, rev: 2, body: "{}", updatedAt: now, updatedBy: a.teacher})
    })) { const r = await attempt(t.page, code, arg); check("refused: " + label, r === "permission-denied", r); }

    // ---- Administrator: the switch.
    const ad = await kit.openPage(browser, PORT, {width: 1280, height: 900}), admin = await kit.signIn(ad.page, "mo-admin");
    await kit.seed("mpAccess/" + admin, {role: "admin", status: "approved"});
    await ad.page.click("[data-role=admin]"); await ad.page.waitForSelector("#teacher-view:not(.hidden)");
    await ad.page.locator(".learning-switch").waitFor({state: "attached"});
    await ad.page.evaluate(() => { document.querySelectorAll(".teacher-tab").forEach(x => x.classList.toggle("hidden", !x.querySelector(".learning-switch"))); });
    await ad.page.locator(".learning-switch select").selectOption([CLASS]);
    await ad.page.locator(".learning-switch").getByRole("button", {name: "選んだクラスで有効にする"}).click();
    await ad.page.locator(".learning-switch").getByText(/先行運用中：月次 1組/).waitFor();
    const flag = await kit.fetchDoc("mpSettings/learningState");
    check("administrator: one class is switched on", flag.enabled.booleanValue && !flag.all.booleanValue && flag.classes.arrayValue.values.map(v => v.stringValue).join() === CLASS);
    check("no page errors", ![s, o, t, x, ad].some(p => p.errors.length), [s, o, t, x, ad].flatMap(p => p.errors));
  } catch (error) { check("the test ran to the end", false, String(error)); }
  finally { await browser.close(); server.close(); }
  console.log(JSON.stringify({monthsE2E: checks.length, passed: checks.filter(Boolean).length}));
  process.exit(checks.every(Boolean) ? 0 : 1);
})();
