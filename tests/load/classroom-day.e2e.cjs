// Measured reads of one school day on the emulators (synthetic data only): sign-ins, one Weekly with a class of 40 and
// a teacher watching the ranking. APP_ROOT = the app to measure (an older checkout for "before"), LABEL = its name.
const {chromium} = require("playwright");
const fs = require("node:fs"), path = require("node:path"), kit = require("../e2e/kit.cjs"), {total, HOOK} = require("./read-billing.cjs");
const PORT = 8132, LABEL = process.env.LABEL || "app", OUT = process.env.E2E_OUT || kit.ROOT, CLASS = "2026-day", EVENT = "11111111-1111-4111-8111-111111111111";
const TITLE = "計測チャレンジ", uuid = n => "22222222-2222-4222-8222-" + String(n).padStart(12, "0"), ago = m => new Date(Date.now() - m * 60000);
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch(), steps = {};
  // Quiet = no request without an answer and no new record for 2 s.
  const settle = async page => { for (let still = 0, last = -1; still < 8;) { await sleep(250); const [fly, n] = await page.evaluate(() => [__reads.fly, __reads.list.length]); still = fly <= 0 && n === last ? still + 1 : 0; last = n; } };
  const take = async (page, name) => { const list = await page.evaluate(() => __reads.list.splice(0)); steps[name] = total(list); console.log(LABEL, name, JSON.stringify(steps[name])); };
  const login = async (page, role, name) => { const t = Date.now(); await page.click(`[data-role=${role}]`); await page.waitForSelector(role === "student" ? "#student-view:not(.hidden)" : "#teacher-home-view:not(.hidden)"); const ms = Date.now() - t; await settle(page); await take(page, name); steps[name].homeMs = ms; };
  const result = (n, minutes) => { const row = {rankId: uuid(n), seat: n, n: 10, score: n % 9 + 1, elapsedMs: 200000 + n * 1000}; return [
    ["mpWeeklyClaims/" + EVENT + "_all_mate" + n, {uid: "mate" + n, classId: CLASS, eventId: EVENT, period: "all", day: Math.floor((Date.now() + 32400000) / 86400000), n: 10, seat: n, rankId: row.rankId, startedAt: ago(20), finishedAt: ago(minutes), score: row.score, answered: 10, elapsedMs: row.elapsedMs}],
    [`mpClasses/${CLASS}/weeklyEvents/${EVENT}/boards/all/scores/${row.rankId}`, {seat: n, score: row.score, n: 10, elapsedMs: row.elapsedMs, sortKey: row.score * 1e8 + (99999999 - row.elapsedMs)}]]; };
  const put = async rows => { for (const [doc, row] of rows) await kit.seed(doc, row); };
  try {
    await kit.seed("mpClasses/" + CLASS, {name: "計測 1組", schoolYear: 2026, active: true});
    await kit.seed("mpSettings/weeklyRelease", {enabled: true});
    const subjects = ["数学Ⅰ", "数学A", "数学Ⅱ", "数学B", "数学Ⅲ", "数学C"];
    await kit.publish("day1", Array.from({length: 66}, (_, i) => [subjects[i % 6], "day-m" + i, "章" + i, "節" + i, "単元" + i, i < 6 ? 14 : 3]));
    await kit.seed(`mpClasses/${CLASS}/weeklyEvents/${EVENT}`, {title: TITLE, comment: "", scopes: [JSON.stringify(["数学A", "day-m1", "章1", "節1", "単元1"])], n: 10, min: 10, lock: 5, attempts: "once",
      from: ago(60), until: ago(-2880), createdAt: ago(60), updatedAt: ago(60), updatedBy: "x"});
    for (let n = 1; n < 40; n++) await kit.seed("mpAccess/mate" + n, {role: "student", status: "approved", classId: CLASS, number: n, name: "合成" + n});
    for (let n = 1; n <= 20; n++) await put(result(n, 5));
    const t = await kit.openPage(browser, PORT, {width: 1280, height: 900}, {init: HOOK}), teacher = await kit.signIn(t.page, "day-teacher");
    await kit.seed("mpAccess/" + teacher, {role: "teacher", status: "approved", classIds: [CLASS]});
    await login(t.page, "teacher", "teacherSignIn");
    const s = await kit.openPage(browser, PORT, {width: 390, height: 844}, {init: HOOK}), uid = await kit.signIn(s.page, "day-student");
    // 60 earlier records (300 answers) of this student.
    for (let i = 0; i < 60; i++) { const id = "33333333-3333-4333-8333-" + String(i).padStart(12, "0"), at = ago(1440 * 3 + i);
      const answers = Array.from({length: 5}, (_, k) => ({id: "44444444-4444-4444-8444-" + String(i * 5 + k).padStart(12, "0"), questionId: "e2e-day1-" + (k + 1), materialId: "day-m0", materialTitle: "day-m0", subject: "数学Ⅰ", chapter: "章0", section: "節0", subunit: "単元0", problemNumber: "P" + k, kind: "類題", correct: k > 0, selected: 0, practiceMode: "normal", reviewKey: "", answeredAt: at.getTime()}));
      await kit.seed("mathPracticeAttempts/" + id, {uid, classId: CLASS, studentEmail: "day-student@example.invalid", date: at.toISOString().slice(0, 10), v: 2, n: 5, ids: answers.map(a => a.id), answers, createdAt: at}); }
    await kit.seed("mpAccess/" + uid, {role: "student", status: "approved", classId: CLASS, number: 40, name: "計測 生徒"});
    await login(s.page, "student", "newDevice");
    const reopen = async () => { await s.page.goto(`http://127.0.0.1:${PORT}/index.html?emulator=1`); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth); };
    await reopen(); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser); await login(s.page, "student", "sameDevice");
    await Promise.all([s.page.waitForEvent("load"), s.page.click("#auth-logout")]); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth && !mathPracticeFirebase.auth.currentUser); await reopen();
    await kit.signIn(s.page, "day-student"); await login(s.page, "student", "afterSignOut");

    // ---- Weekly: the teacher watches for 245 s; the student takes it and stays on the ranking for 130 s; 19 classmates finish meanwhile.
    await t.page.evaluate(() => window.MathPracticeStaffShell?.go("deliver"));
    await t.page.locator("#teacher-home-view .material-card:has(h3:text-is('ウィークリーチャレンジ')) button").click();
    await t.page.locator("dialog.weekly-setup").getByRole("button", {name: "ランキング・参加状況"}).click();
    await t.page.locator(".weekly-teacher-board tbody tr").first().waitFor();
    const opened = Date.now(), learner = s.page.locator("#student-view .material-card:has(h3:text-is('ウィークリーチャレンジ')) button");
    await s.page.evaluate(() => window.MathPracticeShell?.go("learn"));
    if (await learner.isHidden()) await s.page.locator("details.student-extra > summary").click();
    await learner.click();
    await s.page.locator(".weekly-setup .weekly-card").getByRole("button", {name: "受験を始める"}).click();
    await s.page.waitForSelector("#practice-view:not(.hidden)");
    await s.page.locator("#question-choices button").first().click();
    await s.page.waitForFunction(() => !document.querySelector("#check-answer").disabled, null, {timeout: 15000});
    await s.page.click("#check-answer"); await s.page.click("#next-question");
    await s.page.evaluate(() => { const now = Date.now; window.__back = () => { Date.now = now; }; Date.now = () => now() + 11 * 60000; });
    await s.page.getByText("結果を保存しました。").waitFor({timeout: 40000});
    await s.page.evaluate(() => __back());
    await s.page.locator("dialog.weekly-finish .weekly-rank-table tbody tr").first().waitFor();
    const start = Date.now();
    for (let n = 21; n < 40; n++) { await put(result(n, 0)); await sleep(Math.max(0, start + (n - 20) * 6500 - Date.now())); }
    await sleep(Math.max(0, start + 130000 - Date.now()));
    await s.page.locator("dialog.weekly-finish .weekly-ranking-head").getByRole("button").click();
    await settle(s.page); await take(s.page, "weekly");
    await sleep(Math.max(0, opened + 245000 - Date.now()));
    const again = t.page.locator("dialog.weekly-setup button", {hasText: /^順位を更新$/}); if (await again.count()) { await again.first().click(); await settle(t.page); }
    await take(t.page, "teacherRanking245s");
    steps.teacherRanking245s.finishedShown = await t.page.locator(".weekly-teacher-board tbody tr").count();
    steps.errors = [...t.errors, ...s.errors];
  } catch (error) { steps.failed = String(error).slice(0, 600); console.log("FAIL", steps.failed); for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({path: path.join(OUT, `day-stopped-${LABEL}-${i}.png`)}).catch(() => {}); }
  finally { await browser.close(); server.close(); }
  fs.writeFileSync(path.join(OUT, `reads-${LABEL}.json`), JSON.stringify(steps, null, 1));
  console.log("MEASURED " + LABEL + " " + JSON.stringify(steps));
  process.exit(steps.failed || steps.errors.length || steps.teacherRanking245s.finishedShown !== 40 ? 1 : 0);
})();
