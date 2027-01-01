const {shellTab} = require("./shell-tab.cjs");
// The whole life of a learning plan (定期テスト対策) on the emulators: a teacher makes and delivers it, a student sees it,
// answers, the result is stored, the next mission opens, the teacher sees it, and a reload or a worse retry loses nothing.
const {chromium} = require("playwright");
const path = require("node:path"), fs = require("node:fs"), kit = require("./kit.cjs");
const PORT = 8131, OUT = process.env.E2E_OUT || path.join(kit.ROOT, "e2e-exam-plan"), CLASS = "2026-e2e-exam";
fs.mkdirSync(OUT, {recursive: true});
const checks = [];
const check = (label, ok, detail) => { checks.push({label, ok: Boolean(ok)}); console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail)); };

async function answerAll(page, wrong) {
  await page.waitForSelector("#practice-view:not(.hidden)");
  for (let i = 0; ; i++) {
    const right = page.locator("#question-choices button").filter({hasText: /正\d+/}), other = page.locator("#question-choices button").filter({hasText: /誤A\d+/});
    await (i < wrong ? other : right).click();
    await page.click("#check-answer");
    await page.locator("#next-question:not(.hidden)").waitFor();
    const last = await page.evaluate(() => /(\d+)\s*\/\s*(\d+)/.exec(document.querySelector("#practice-progress").textContent)?.slice(1).map(Number));
    await page.click("#next-question");
    if (last[0] === last[1]) return last[1];
  }
}
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch();
  try {
    await kit.seed("mpClasses/" + CLASS, {name: "E2E 2年1組", schoolYear: 2026, active: true});
    await kit.publish("exam1", [["数学A", "exam-a", "場合の数", "場合の数", "順列", 6], ["数学A", "exam-a", "場合の数", "場合の数", "組合せ", 6]], {title: () => "合成 場合の数"});
    const t = await kit.openPage(browser, PORT, {width: 1280, height: 900}), teacher = await kit.signIn(t.page, "exam-teacher");
    await kit.seed("mpAccess/" + teacher, {role: "teacher", status: "approved", classIds: [CLASS]});
    const s = await kit.openPage(browser, PORT, {width: 390, height: 844}), student = await kit.signIn(s.page, "exam-student");
    await kit.seed("mpAccess/" + student, {role: "student", status: "approved", classId: CLASS, number: 7, name: "合成 花子"});
    const home = async () => { await s.page.click("[data-role=student]"); await s.page.waitForSelector("#student-view:not(.hidden)"); await shellTab(s.page, "student", "学ぶ"); };
    await home();
    check("student: no card before a delivery", await s.page.locator("[data-mode=exam]").isHidden());

    // ---- Teacher: make, save, deliver
    await t.page.click("[data-role=teacher]");
    await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
    await t.page.locator("#teacher-groups .group-card").first().waitFor();
    await shellTab(t.page, "teacher", "配信"); await t.page.locator("[data-action=exam] button").click();
    const d = t.page.locator("dialog.exam-dialog");
    await d.getByRole("button", {name: "新しい学習プラン"}).click();
    await d.getByLabel("対策名").fill("合成 中間対策");
    for (const [i, name] of ["順列の確認", "組合せの確認"].entries()) {
      await d.getByRole("button", {name: "DAYを追加"}).click();
      const row = d.locator("section.exam-mission").nth(i);
      await row.getByLabel("出題範囲").locator("option").nth(1).waitFor({state: "attached"});
      await row.getByLabel("名称").fill(name);
      await row.getByLabel("出題範囲").selectOption({index: i});
      await row.getByLabel("問題数").fill("5");
      await row.getByLabel("開放条件").selectOption(i ? "previous" : "manual");
    }
    await t.page.screenshot({path: path.join(OUT, "teacher-editor.png")});
    const keep = await d.locator("section.exam-mission").evaluateAll(rows => rows.map(r => [...r.querySelectorAll("input,select")].map(x => x.value)));
    check("teacher: adding a second day keeps the first", keep[0][0] === "順列の確認" && keep[0].includes("5"), keep);
    await d.getByRole("button", {name: "下書きを保存"}).click();
    await d.locator("section.exam-plan", {hasText: "下書き"}).waitFor();
    const plans = await kit.list(`mpClasses/${CLASS}/examPlans`);
    check("teacher: one draft is stored", plans.length === 1 && plans[0].fields.published.booleanValue === false);
    const planId = plans[0].name.split("/").pop(), missions = plans[0].fields.missionIds.arrayValue.values.map(x => x.stringValue);
    await s.page.reload(); await home();
    check("student: a draft is not shown", await s.page.locator("[data-mode=exam]").isHidden());
    await d.getByRole("button", {name: "配信する"}).click();
    await d.locator("section.exam-plan", {hasText: "配信中"}).waitFor();
    check("teacher: delivered", (await kit.fetchDoc(`mpClasses/${CLASS}/examPlans/${planId}`)).published.booleanValue === true);

    // ---- Student: the plan appears; both days are closed
    await s.page.reload(); await home();
    const card = s.page.locator("[data-mode=exam]");
    await card.waitFor();
    check("student: the card shows the delivery", /1件配信中/.test(await card.textContent()));
    const sd = s.page.locator("dialog.exam-dialog"), day = n => sd.locator("article.exam-mission").nth(n);
    const open = async () => { await card.locator("button").click(); await sd.getByRole("button", {name: "ミッションを見る"}).click(); await day(1).waitFor(); };
    await open();
    check("student: both days are closed until opened", /未開放/.test(await day(0).textContent()) && /未開放/.test(await day(1).textContent()) && await sd.getByRole("button", {name: "挑戦する"}).count() === 0);
    await sd.getByRole("button", {name: "閉じる"}).click();
    await d.getByRole("button", {name: "開放する"}).click();
    await d.getByRole("button", {name: "開放する"}).waitFor({state: "detached"});

    // ---- Student: day 1 below the target, then above it
    const progress = n => kit.fetchDoc(`mpClasses/${CLASS}/examPlans/${planId}/progress/${student}_${missions[n]}`);
    const finish = async () => { await s.page.getByText("達成状況を保存しました。").waitFor({timeout: 20000}); await s.page.screenshot({path: path.join(OUT, "student-result.png")});
      await s.page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(x => x.close())); };
    await open();
    check("student: day 1 is open, day 2 still closed", await day(0).getByRole("button", {name: "挑戦する"}).count() === 1 && /未開放/.test(await day(1).textContent()));
    await s.page.screenshot({path: path.join(OUT, "student-missions.png")});
    await day(0).getByRole("button").click();
    check("student: five questions of the chosen range", await answerAll(s.page, 2) === 5);
    await finish();
    let p = await progress(0);
    check("result: 3 of 5 is stored and not passed", p.best.integerValue === "3" && p.n.integerValue === "5" && p.passed.booleanValue === false && p.attempts.integerValue === "1", p);
    await open();
    check("student: day 2 stays closed below the target", /未開放/.test(await day(1).textContent()));
    await day(0).getByRole("button").click(); await answerAll(s.page, 0); await finish();
    p = await progress(0);
    check("result: passed at the second attempt", p.best.integerValue === "5" && p.passed.booleanValue === true && p.attempts.integerValue === "2", p);
    await open();
    check("student: day 1 done, day 2 open", /達成済み/.test(await day(0).textContent()) && await day(1).getByRole("button", {name: "挑戦する"}).count() === 1 && /達成 1 \/ 2日/.test(await sd.textContent()));
    await day(1).getByRole("button").click(); await answerAll(s.page, 0); await finish();
    check("result: day 2 is stored", (await progress(1))?.passed.booleanValue === true);

    // ---- A worse retry and a reload lose nothing; answers are in the ordinary learning records
    await open(); await day(0).getByRole("button", {name: "もう一度復習"}).click(); await answerAll(s.page, 4); await finish();
    p = await progress(0);
    check("result: a worse retry keeps the best score and the pass", p.best.integerValue === "5" && p.passed.booleanValue === true && p.attempts.integerValue === "3", p);
    await s.page.reload(); await home(); await card.waitFor(); await open();
    check("student: progress remains after a reload", /達成 2 \/ 2日/.test(await sd.textContent()));
    const records = (await kit.list("mathPracticeAttempts")).filter(r => r.fields.uid.stringValue === student).flatMap(r => r.fields.answers.arrayValue.values.map(a => a.mapValue.fields));
    check("records: all 20 answers are learning records of this plan", records.length === 20 && records.every(a => a.practiceMode.stringValue === "exam" && a.reviewKey.stringValue.startsWith("exam:" + planId)), records.length);

    // ---- Teacher: who did it
    await d.locator("section.exam-plan .exam-mission").first().getByRole("button", {name: "達成状況"}).click();
    await d.getByText(/達成 1人 \/ 取組 1人/).waitFor();
    check("teacher: sees the student's name and best score", /合成 花子　5\/5問/.test(await d.textContent()));
    await t.page.screenshot({path: path.join(OUT, "teacher-progress.png")});

    // ---- Another class sees nothing
    await kit.seed("mpClasses/2026-e2e-other", {name: "E2E 別", schoolYear: 2026, active: true});
    const o = await kit.openPage(browser, PORT, {width: 390, height: 844}), other = await kit.signIn(o.page, "exam-other");
    await kit.seed("mpAccess/" + other, {role: "student", status: "approved", classId: "2026-e2e-other", number: 1, name: "合成 別"});
    await o.page.click("[data-role=student]"); await o.page.waitForSelector("#student-view:not(.hidden)");
    const refused = await o.page.evaluate(async path => { try { await window.mathPracticeFirebase.db.doc(path).get({source: "server"}); return false; } catch (e) { return e.code; } }, `mpClasses/${CLASS}/examPlans/${planId}`);
    await shellTab(o.page, "student", "学ぶ"); check("another class: no card, reading is refused", await o.page.locator("[data-mode=exam]").isHidden() && refused === "permission-denied", refused);
    check("no page errors", ![t, s, o].some(x => x.errors.length), [t, s, o].flatMap(x => x.errors));
  } catch (error) {
    check("the test ran to the end", false, String(error).slice(0, 600));
    for (const [i, c] of browser.contexts().entries()) for (const pg of c.pages()) await pg.screenshot({path: path.join(OUT, "stopped-" + i + ".png")}).catch(() => {});
  } finally { await browser.close(); server.close(); }
  console.log(JSON.stringify({examPlanE2E: checks.length, passed: checks.filter(c => c.ok).length}));
  process.exit(checks.every(c => c.ok) ? 0 : 1);
})();
