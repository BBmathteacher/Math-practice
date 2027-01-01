const {shellTab} = require("./shell-tab.cjs");
// 共通テスト型の回答欄と3分類：生徒（スマホ・PC）、記録、Rules、教員の確認画面、停止スイッチ。合成データだけ。
const {chromium} = require("playwright"), fs = require("node:fs"), path = require("node:path");
const kit = require("./kit.cjs"), A = require("../../answer-sheet.js");
const PORT = 8141, CLASS = "2026-sheet", OUT = process.env.E2E_OUT || "", checks = [];
const check = (label, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail).slice(0, 700)); };
// 24問：分数・根号・解の組・範囲（選択欄）・ことば・個数を見せない並び
const KINDS = [
  n => [`$\\frac{${n}}{7}$ を求めよ。`, [`$\\frac{${n}}{7}$`, `$-\\frac{${n}}{7}$`, `$\\frac{7}{${n}}$`, `$\\frac{${n}}{5}$`]],
  n => [`$${n}\\sqrt{3}$ を求めよ。`, [`$${n}\\sqrt{3}$`, `$3\\sqrt{${n * 7}}$`, `$-${n}\\sqrt{3}$`, `$${n + 1}\\sqrt{3}$`]],
  n => ["方程式を解け。", [`$x=-${n},\\ ${n + 3}$`, `$x=${n},\\ -${n + 3}$`, `$x=${n},\\ ${n + 3}$`, `$x=-${n},\\ -${n + 3}$`]],
  n => ["不等式を解け。", [`$-${n}<x<${n + 2}$`, `$x<-${n},\\ ${n + 2}<x$`, `$-${n}\\le x\\le ${n + 2}$`, `$x\\le -${n},\\ ${n + 2}\\le x$`]],
  n => [`正しいものを選べ（${n}）。`, ["必要条件である", "十分条件である", "必要十分条件である", "どちらでもない"]],
  n => ["集合を求めよ。", [`{${n}, ${n + 1}}`, `{${n}}`, `{${n}, ${n + 2}}`, `{${n + 1}}`]]
];
const COUNT = 24, id = n => "e2e-as1-" + n, LETTERS = "CSRSrC";     // 種類ごとの分類（5番目は4択のまま）
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch();
  try {
    await kit.seed("mpClasses/" + CLASS, {name: "回答 1組", schoolYear: 2026, active: true});
    await kit.publish("as1", [["数学A", "as-a", "場合の数", "場合の数", "順列", COUNT]], {title: () => "合成教材", edit: (row, n) => {
      const [text, choices] = KINDS[(n - 1) % 6](n + 1), move = n % 4, order = choices.map((_, i) => choices[(i + move) % 4]);
      return {...row, text, choices: order, answer: order.indexOf(choices[0])};
    }});
    const ids = Array.from({length: COUNT}, (_, i) => id(i + 1)).sort(), kind = x => (Number(x.split("-").pop()) - 1) % 6;
    const table = {"as-a": {h: A.mark(ids), k: ids.map(x => LETTERS[kind(x)]).join("")}};
    const open = async (viewport, {on = true, block} = {}) => {
      const s = await kit.openPage(browser, PORT, viewport);
      s.asked = [];
      s.page.on("request", r => { const f = path.basename(new URL(r.url()).pathname); if (/^(answer-format|question-select)\.js$/.test(f)) s.asked.push(f); });
      await s.page.route("**/question-select.js*", r => r.fulfill({contentType: "text/javascript", body: "window.QuestionSelectData=" + JSON.stringify(table)}));
      await s.page.route("**/answer-sheet.js*", r => r.fulfill({contentType: "text/javascript", body: fs.readFileSync(path.join(kit.APP, "answer-sheet.js"), "utf8").replace("root.MathPracticeFeatures || {}", on ? "{sheet: true, select: true}" : "{}")}));
      if (block) await s.page.route("**/answer-format.js*", r => r.abort());
      await s.page.reload(); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth);
      return s;
    };
    const student = async (viewport, sub, options) => {
      const s = await open(viewport, options);
      s.uid = await kit.signIn(s.page, sub);
      await kit.seed("mpAccess/" + s.uid, {role: "student", status: "approved", classId: CLASS, number: 5, name: "合成 " + sub});
      await s.page.click("[data-role=student]"); await s.page.waitForSelector("#student-view:not(.hidden)");
      return s;
    };
    const free = async page => { await shellTab(page, "student", "学ぶ"); await page.locator('.student-mode[data-mode="free"] button').click(); await page.locator('#student-free-settings [data-f="start"]').waitFor(); 
      for (let i = 0; i < 40 && (await page.locator('[data-f="start"]').innerText()) !== "演習開始"; i++) { if (i === 5) await page.click('[data-f="start"]'); await page.waitForTimeout(250); } await page.waitForTimeout(700); };
    const now = page => page.evaluate(() => ({text: document.querySelector("#question-text").textContent, sheet: !document.querySelector("#question-sheet").hidden, choices: !document.querySelector("#question-choices").classList.contains("hidden"), status: document.querySelector("#answer-status").textContent}));
    const shot = async (page, name) => { if (OUT) { fs.mkdirSync(OUT, {recursive: true}); await page.screenshot({path: path.join(OUT, name + ".png"), fullPage: true}); } };
    const wide = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    for (const [name, viewport] of [["360", {width: 360, height: 740}], ["390", {width: 390, height: 844}], ["pc", {width: 1280, height: 900}]]) {
      const s = await student(viewport, "as-student-" + name), {page} = s;
      await free(page);
      const focus = page.locator('[data-f="focus"]');
      await focus.waitFor({state: "visible"});
      check(name + " CORE first is the default", (await focus.inputValue()) === "first");
      const status = () => page.locator('[data-f="status"]').innerText();
      check(name + " the whole range is offered", /対象 24問/.test(await status()), await status());
      for (const [k, n] of [["CORE", 8], ["STANDARD", 8], ["RESERVE", 8]]) { await focus.selectOption(k); check(`${name} filter ${k}`, new RegExp("対象 " + n + "問").test(await status()), await status()); }
      check(name + " nothing about the answers was loaded yet", !s.asked.includes("answer-format.js"), s.asked);
      await focus.selectOption("first");
      await page.selectOption('[data-f="form"]', "sheet");
      await page.selectOption('[data-f="count"]', "全問");
      await shot(page, name + "-settings");
      await page.click('[data-f="start"]'); await page.waitForSelector("#practice-view:not(.hidden)");
      const seen = [], did = {};
      for (let i = 0; i < COUNT; i++) {
        await page.waitForFunction(i => document.querySelector("#practice-progress").textContent.includes(`QUESTION ${i + 1} /`), i);
        const at = await now(page);
        if (!at.sheet) {
          check(name + " a question of words stays on choices", at.choices && at.text.includes("正しいもの"), at);
          seen.push("r");
          await page.locator('[data-choice="0"]').click(); await page.click("#check-answer"); await page.click("#next-question"); continue;
        }
        const type = at.text.includes("方程式") ? 2 : at.text.includes("不等式") ? 3 : at.text.includes("集合") ? 5 : at.text.includes("√") || (await page.locator("#question-text .sqrt, #question-text .mp-sqrt").count()) ? 1 : 0;
        seen.push(LETTERS[type]);
        if (did["shot" + type] === undefined) { did["shot" + type] = 1; await shot(page, `${name}-type${type}`); check(`${name} type ${type}: no sideways scroll`, (await wide(page)) <= 0, await wide(page)); }
        const holes = await page.locator(".as-strip button").count();
        if (i === 0) {
          const small = await page.evaluate(() => [...document.querySelectorAll("#question-sheet button, #answer-form button")].filter(b => { const r = b.getBoundingClientRect(); return r.width < 40 || r.height < 44; }).length);
          check(name + " every key is large enough to touch", small === 0, small);
          await page.click("#check-answer");
          check(name + " a blank is not marked", /まだ答えていない/.test((await now(page)).status) && await page.locator("#next-question").isHidden());
          check(name + " the answer is not in the sheet before marking", !(await page.locator("#question-sheet").evaluate(e => e.outerHTML)).match(/data-answer|正答|correct/));
        }
        const wrongInput = async value => { for (let h = 0; h < holes; h++) { await page.locator(`.as-strip [data-hole="${h}"]`).click(); if (await page.locator(".as-pick button").count()) await page.locator(".as-pick button").first().click(); else for (const c of value) await page.locator(`.as-pad [data-key="${c}"]`).click(); } };
        await wrongInput("97");
        await page.click("#check-answer");
        await page.locator("#next-question:not(.hidden)").waitFor();
        const after = await now(page);
        if (did["wrong" + type] === undefined) { did["wrong" + type] = 1; await shot(page, `${name}-type${type}-marked`); check(`${name} type ${type}: a wrong answer shows the right one`, /もう一歩。正解は/.test(after.status) && await page.locator('.as-strip [data-state="bad"]').count() > 0, after); }
        await page.click("#next-question");
      }
      check(name + " all CORE questions come before the others", seen.slice(0, 8).every(x => x === "C") && seen.slice(16).every(x => x.toLowerCase() === "r"), seen.join(""));
      await page.locator("dialog.free-result").waitFor(); await page.locator("dialog.free-result [data-home]").click();
      const uid = s.uid, sent = async () => (await kit.list("mathPracticeAttempts")).filter(d => d.fields.uid.stringValue === uid).flatMap(d => d.fields.answers.arrayValue.values.map(v => v.mapValue.fields));
      let rows = [];
      for (let i = 0; i < 40 && rows.length < COUNT; i++) { rows = await sent(); await page.waitForTimeout(250); }
      check(name + " every answer reached the records under the Rules", rows.length === COUNT, rows.length);
      const sheets = rows.filter(r => r.kind.stringValue.endsWith(A.KIND));
      check(name + " typed answers: 4 for none of the choices, 15 fields", sheets.length === 20 && sheets.every(r => r.selected.integerValue === "4" && r.correct.booleanValue === false && Object.keys(r).length === 15), sheets.length);
      check(name + " no page error", !s.errors.length, s.errors);
      await s.context.close();
    }

    // 正答・約分・順序・キーボード・切り替え・再挑戦
    const s = await student({width: 390, height: 844}, "as-student-right"), {page} = s;
    await free(page); await page.selectOption('[data-f="count"]', "全問"); await page.click('[data-f="start"]'); await page.waitForSelector("#practice-view:not(.hidden)");
    check("choices are the default", (await now(page)).choices);
    await page.click('#answer-form [data-form="sheet"]'); await page.locator("#question-sheet .as-pad").waitFor();
    check("the student can change to the sheet in a question", (await now(page)).sheet);
    await page.click('#answer-form [data-form="choice"]'); check("and back", (await now(page)).choices); await page.click('#answer-form [data-form="sheet"]');
    const tex = () => page.evaluate(() => [...document.querySelectorAll("#question-text annotation")].map(a => a.textContent).join(" "));
    const keys = async values => { for (const [h, value] of values.entries()) { await page.locator(`.as-strip [data-hole="${h}"]`).click(); await page.evaluate(() => document.activeElement.blur()); for (const c of value) await page.keyboard.press(c); } };
    const done = {};
    for (let i = 0; i < COUNT; i++) {
      await page.waitForFunction(i => document.querySelector("#practice-progress").textContent.includes(`QUESTION ${i + 1} /`), i);
      const at = await now(page);
      if (!at.sheet) { await page.locator('[data-choice="0"]').click(); await page.click("#check-answer"); await page.click("#next-question"); continue; }
      await page.locator("#question-text .katex, #question-text .mp-math").first().waitFor({timeout: 1500}).catch(() => {});
      await page.waitForTimeout(100);
      const source = await tex(), frac = /\\frac\{(\d+)\}\{7\}/.exec(source), root = /(\d+)\\sqrt/.exec(source);
      if (frac) {
        const n = Number(frac[1]);
        if (n % 7 && !done.frac) {
          await keys([String(2 * n), "14"]); await page.keyboard.press("Enter");
          check("a fraction that can be reduced is asked again, not recorded", /整理/.test((await now(page)).status) && await page.locator("#next-question").isHidden(), await now(page));
          for (const h of [0, 1]) { await page.locator(`.as-strip [data-hole="${h}"]`).click(); for (let k = 0; k < 3; k++) await page.locator('[data-key="back"]').click(); }
          await keys([String(n), "7"]); await page.keyboard.press("Enter");
          check("the reduced fraction is right (keyboard)", (await now(page)).status === "正解！", await now(page)); await shot(page, "right"); done.frac = 1;
        }
      } else if (root && !done.root) { await keys([root[1], "3"]); await page.click("#check-answer"); check("a root is right", (await now(page)).status === "正解！", [source, await now(page)]); done.root = 1; }
      if (await page.locator("#next-question").isHidden()) { await page.click('#answer-form [data-form="choice"]'); await page.locator('[data-choice="1"]').click(); await page.click("#check-answer"); await page.locator("#next-question:not(.hidden)").waitFor(); await page.click("#next-question"); if (i + 1 < COUNT) await page.click('#answer-form [data-form="sheet"]:not([disabled])', {timeout: 1000}).catch(() => {}); }
      else await page.click("#next-question");
    }
    check("fraction and root were both tried", done.frac && done.root, done);
    await page.locator("dialog.free-result [data-retry]").click(); await page.waitForFunction(() => !document.querySelector("dialog.free-result"));
    check("retry after free practice works", await page.locator("#practice-view:not(.hidden)").count() === 1);
    check("no page error", !s.errors.length, s.errors);
    await s.context.close();

    // 読み込みに失敗しても4択で続く
    const b = await student({width: 390, height: 844}, "as-student-block", {block: true});
    await free(b.page); await b.page.selectOption('[data-f="form"]', "sheet"); await b.page.click('[data-f="start"]'); await b.page.waitForSelector("#practice-view:not(.hidden)");
    check("without the marking file the choices are used", (await now(b.page)).choices);
    await b.page.click('#answer-form [data-form="sheet"]:not([disabled])').catch(() => {}); await b.page.waitForTimeout(400);
    check("and the student is told", /読み込めません/.test(await b.page.locator("#answer-form small").innerText()));
    await b.context.close();

    // 停止スイッチ：切なら画面も通信も今までどおり
    const off = await student({width: 390, height: 844}, "as-student-off", {on: false});
    await free(off.page);
    check("switched off: no new control and no new file", await off.page.locator('[data-f="focus"]').isHidden() && await off.page.locator('[data-f="form"]').isHidden() && !off.asked.length, off.asked);
    await off.page.click('[data-f="start"]'); await off.page.waitForSelector("#practice-view:not(.hidden)");
    check("switched off: choices only", (await now(off.page)).choices && await off.page.locator("#answer-form").isHidden());
    // Rules：4 まで。5 と −1 は拒否
    const write = selected => off.page.evaluate(async ([selected, classId]) => {
      const f = window.mathPracticeFirebase, u = f.auth.currentUser, id = crypto.randomUUID(), doc = crypto.randomUUID();
      const a = {id, questionId: "q", materialId: "m", materialTitle: "", subject: "", chapter: "", section: "", subunit: "", problemNumber: "", kind: "", practiceMode: "normal", reviewKey: "", correct: false, selected, answeredAt: Date.now()};
      try { await f.db.collection("mathPracticeAttempts").doc(doc).set({uid: u.uid, classId, studentEmail: u.email, date: new Date(Date.now() + 324e5).toISOString().slice(0, 10), v: 2, n: 1, ids: [id], answers: [a], createdAt: firebase.firestore.FieldValue.serverTimestamp()}); return "ok"; } catch (e) { return e.code; }
    }, [selected, CLASS]);
    check("Rules: 0-4 are accepted, others refused", JSON.stringify([await write(0), await write(4), await write(5), await write(-1)]) === JSON.stringify(["ok", "ok", "permission-denied", "permission-denied"]));
    await off.context.close();

    // 教員：件数・絞り込み・問題と回答欄の確認（記録なし）
    const t = await open({width: 1280, height: 900}, {on: false}), teacher = await kit.signIn(t.page, "as-teacher");
    await kit.seed("mpAccess/" + teacher, {role: "admin", status: "approved", classIds: [CLASS]});
    await t.page.click("[data-role=admin]"); await t.page.waitForSelector("#teacher-view:not(.hidden), #teacher-home-view:not(.hidden)");
    await t.page.evaluate(() => document.querySelector('[data-tab="questions"]').click());
    await t.page.locator("#answer-overview > summary").click(); await t.page.locator(".answer-table").waitFor();
    check("teacher: counts", /合計\s*24\s*20\s*4\s*8\s*8\s*8/.test((await t.page.locator(".answer-table").innerText()).replace(/\n/g, " ")), await t.page.locator(".answer-table").innerText());
    await t.page.locator(".answer-filter select").nth(0).selectOption("as-a"); await t.page.locator(".answer-list li").first().waitFor();
    const found = async () => t.page.locator("#answer-overview [role=status]").first().innerText();
    await t.page.locator(".answer-filter select").nth(1).selectOption("RESERVE"); check("teacher: filter by class", /該当 8問/.test(await found()), await found());
    await t.page.locator(".answer-filter select").nth(2).selectOption("sheet"); check("teacher: filter by form", /該当 4問/.test(await found()), await found());
    await t.page.locator(".answer-list details > summary").first().click(); await t.page.locator(".answer-preview .as-pad").waitFor();
    await shot(t.page, "teacher");
    const before = (await kit.list("mathPracticeAttempts")).length;
    for (let h = 0; h < await t.page.locator(".answer-preview .as-strip button").count(); h++) { await t.page.locator(`.answer-preview .as-strip [data-hole="${h}"]`).click(); await t.page.locator(".answer-preview .as-pad [data-key='9']").click(); }
    await t.page.locator(".answer-preview > .secondary-button").click();
    check("teacher: marking can be tried without a record", (await t.page.locator(".answer-preview .auth-note").innerText()) === "不正解" && (await kit.list("mathPracticeAttempts")).length === before);
    check("teacher: no page error", !t.errors.length, t.errors);
    await t.context.close();
  } catch (e) { checks.push(false); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(checks.filter(Boolean).length + "/" + checks.length);
  process.exit(checks.every(Boolean) ? 0 : 1);
})();
