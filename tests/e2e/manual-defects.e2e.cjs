// 取扱説明書の制作中に見つかった不具合のうち、保存を伴う2件を、エミュレータ（Auth・Firestore と本物の Rules）で確かめる。合成データだけ。
// 単元確認テストの設定と受験／教材の問題を使った計算ドリルの承認。承認・公開の守り（公開前の教材、担当外の教員、生徒）も確かめる。
const {chromium} = require("playwright"), path = require("node:path"), fs = require("node:fs"), kit = require("./kit.cjs"), {shellTab} = require("./shell-tab.cjs"), CE = require("../../growth/creator-engine.js");
const PORT = 8149, CLASS = "2026-md", OTHER = "2026-md2", OUT = process.env.E2E_OUT || "", checks = [];
const check = (label, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)); };
const id = n => "e2e-md1-" + n, item = (n, m) => ({q: id(n), s: "数学A", m});
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"]} : {});
  try {
    for (const c of [CLASS, OTHER]) await kit.seed("mpClasses/" + c, {name: c, schoolYear: 2026, active: true});
    await kit.publish("md1", [["数学A", "md-a", "場合の数", "S", "順列", 6], ["数学A", "md-a", "場合の数", "S", "組合せ", 6], ["数学A", "md-b", "確率", "S", "確率", 4]], {title: m => "合成教材 " + m});
    await kit.seed("mathPracticeMaterials/md-b", {title: "合成教材 md-b", subject: "数学A", chapter: "確率", level: "standard", published: false});   // 目録には残るが、教材は非公開
    const sign = async (viewport, role, sub, access) => {
      const s = await kit.openPage(browser, PORT, viewport), p = s.page; s.uid = await kit.signIn(p, sub); await kit.seed("mpAccess/" + s.uid, {status: "approved", number: 5, name: "合成 " + sub, role, ...access});
      await p.click(`[data-role=${role}]`); await p.waitForSelector(role === "teacher" ? "#teacher-home-view:not(.hidden)" : "#student-view:not(.hidden)"); await p.waitForTimeout(2500); return s;
    };
    const T = await sign({width: 1280, height: 900}, "teacher", "md-t", {classIds: [CLASS]}), tp = T.page;
    // ---- 単元確認テスト ----
    await shellTab(tp, "teacher", "配信"); await tp.locator("[data-action=review] button").first().click(); await tp.getByText("クラス配信", {exact: true}).first().click(); await tp.getByRole("button", {name: "範囲指定の配信設定"}).click();
    await tp.evaluate(() => { document.querySelector("#unit-test-panel").closest("details").open = true; });
    const panel = tp.locator("#unit-test-panel"), box = name => panel.locator(`[data-t=units] input[value="${name}"]`);
    await panel.locator("[data-t=material]").selectOption("md-a"); await box("組合せ").waitFor({timeout: 15000}); check("教員：配信中の単元が出る", await box("順列").count() === 1);
    await box("順列").uncheck(); await panel.locator("[data-t=count]").fill("3"); await panel.locator("[data-t=enabled]").check(); if (OUT) { fs.mkdirSync(OUT, {recursive: true}); await panel.screenshot({path: path.join(OUT, "unit-test.png")}); }
    await panel.locator("[data-t=save]").click(); for (let i = 0; i < 40 && !(tp.dialogs || []).length; i++) await tp.waitForTimeout(250); check("教員：保存できる", (tp.dialogs || []).some(t => /保存しました/.test(t)), tp.dialogs);
    const set = (await kit.fetchDoc("mathPracticeMaterials/md-a")).unitTest?.mapValue.fields; check("保存の形", set?.enabled.booleanValue === true && set.count.integerValue === "3" && set.units.arrayValue.values.map(x => x.stringValue).join() === "組合せ", set);
    const S = await sign({width: 390, height: 844}, "student", "md-s", {classId: CLASS}), sp = S.page;
    check("Rules：生徒は設定を書けない", await sp.evaluate(() => window.mathPracticeFirebase.db.collection("mathPracticeMaterials").doc("md-a").update({"unitTest.count": 99}).then(() => "ok", e => e.code)) === "permission-denied");
    for (let i = 0; i < 20 && await sp.locator("#practice-view.hidden").count(); i++) { await sp.evaluate(() => { const b = [...document.querySelectorAll("#student-view .student-mode")].find(c => c.textContent.includes("単元確認テスト"))?.querySelector("button"); if (b && !b.disabled) b.click(); }); await sp.waitForTimeout(600); }
    check("生徒：設定した問題数で始まる", /\/\s*3/.test(await sp.locator("#practice-progress").innerText()), await sp.locator("#practice-progress").innerText());
    for (let i = 0; i < 3; i++) { await sp.waitForFunction(i => document.querySelector("#practice-progress").textContent.includes(`QUESTION ${i + 1} /`), i); if (i === 0) check("生徒：選んだ単元から出る", /合成問題 ([789]|1[0-2])/.test(await sp.locator("#question-text").innerText()), await sp.locator("#question-text").innerText()); await sp.locator('[data-choice="0"]').click(); await sp.click("#check-answer"); await sp.click("#next-question"); }
    let saved = []; for (let i = 0; i < 40 && !saved.length; i++) { await sp.waitForTimeout(500); saved = (await kit.list("mathPracticeAttempts")).filter(d => d.fields.uid?.stringValue === S.uid && JSON.stringify(d.fields).includes("unitTest")); } check("生徒：記録が「確認テスト」として保存される", saved.length > 0);
    // ---- 計算ドリルの承認 ----
    const work = async (wid, title, items) => kit.seed("mpCreations/" + wid, {uid: "maker", classId: CLASS, kind: "drill", title, status: "submitted", rev: 1, by: "student", show: "none", nick: "", nameOk: false, name: "", scope: "", log: [], talk: [], updatedAt: new Date(),
      body: JSON.stringify({title, note: "", unit: "MA_COUNT", level: "standard", items, text: {}, own: true, clear: CE.mark({items})})});
    await kit.seed("mpAccess/maker", {role: "student", status: "approved", classId: CLASS, number: 6, name: "合成 制作者"}); await kit.seed("mpGrants/maker", {uid: "maker", classId: CLASS, level: 50, ask: 0});
    const good = [1, 2, 3, 7, 8].map(n => item(n, "md-a")), A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222"; await work(A, "公開できるドリル", good); await work(B, "公開前の問題入り", [...good.slice(0, 4), item(13, "md-b")]);
    await shellTab(tp, "teacher", "ホーム"); await shellTab(tp, "teacher", "配信"); await tp.locator("#teacher-home-view .teacher-dispatch-actions").getByRole("button", {name: "生徒の作品・資格"}).click(); const d = tp.locator("dialog[open].mg-teacher"), step = n => d.getByRole("button", {name: n});
    const look = async t => { if (await step("一覧へ").count()) await step("一覧へ").first().click(); await d.locator("section", {hasText: t}).getByRole("button", {name: "確認する"}).click(); await d.getByText(/自動検査：/).waitFor(); return d.locator(".mg-page").innerText(); };
    let text = await look("公開前の問題入り"); check("公開前の教材の問題だけを止める", /5問目：いま公開していない教材の問題です/.test(text) && !/1問目：いま公開/.test(text), text.slice(0, 300));
    await step("承認して公開する").click(); await tp.waitForTimeout(1500); check("公開前の問題入りは承認できない", (await kit.fetchDoc("mpCreations/" + B)).status.stringValue === "submitted");
    text = await look("公開できるドリル"); check("公開中の問題だけなら、検査に通り本文も出る", /自動検査：問題なし/.test(text) && /合成問題 1/.test(text) && !/表示できない問題/.test(text), text.slice(0, 300)); if (OUT) await d.screenshot({path: path.join(OUT, "drill.png")});
    await step("承認して公開する").click(); let now = ""; for (let i = 0; i < 40 && now !== "published"; i++) { await tp.waitForTimeout(250); now = (await kit.fetchDoc("mpCreations/" + A)).status.stringValue; } check("Rules を通して承認・公開できる", now === "published", [now, await d.locator(".mg-note").first().innerText().catch(() => "")]);
    const read = p => p.evaluate(([c, i]) => window.mathPracticeFirebase.db.collection("mpLibrary").doc(c).collection("items").doc(i).get().then(x => x.exists ? "ok" : "none", e => e.code), [CLASS, A]); check("同じクラスの生徒は読める", await read(sp) === "ok");
    const O = await sign({width: 1280, height: 900}, "teacher", "md-other", {classIds: [OTHER]}); check("Rules：担当でない教員は作品を読めない・変えられない", await O.page.evaluate(async i => { const r = window.mathPracticeFirebase.db.collection("mpCreations").doc(i), f = x => x.then(() => "ok", e => e.code); return (await f(r.get())) + "," + (await f(r.update({status: "stopped"}))); }, A) === "permission-denied,permission-denied");
    check("画面のエラーなし", ![T, S, O].some(x => x.errors.length), [T, S, O].flatMap(x => x.errors));
  } finally { await browser.close(); server.close(); }
  console.log(`${checks.filter(Boolean).length}/${checks.length}`); process.exit(checks.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
