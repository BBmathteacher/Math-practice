const {shellTab} = require("./shell-tab.cjs");
// After sign-out nothing personal stays on the device, and a change of what is published reaches the next sign-in.
const {chromium} = require("playwright");
const kit = require("./kit.cjs");
const PORT = 8133, CLASS = "2026-signout", NAME = "合成 退出太郎", checks = [];
const check = (label, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)); };
// Everything the browser keeps for this site: localStorage, sessionStorage, Cache Storage, IndexedDB, cookies.
const device = page => page.evaluate(async () => {
  const out = {};
  for (const [name, s] of [["local", localStorage], ["session", sessionStorage]]) for (let i = 0; i < s.length; i++) out[name + ":" + s.key(i)] = s.getItem(s.key(i));
  for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) out["cache:" + name + ":" + r.url] = await (await (await caches.open(name)).match(r)).text();
  for (const {name} of await indexedDB.databases()) {
    const db = await new Promise((ok, no) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); q.onerror = no; });
    for (const st of db.objectStoreNames) out["idb:" + name + ":" + st] = JSON.stringify(await new Promise(ok => { const q = db.transaction(st).objectStore(st).getAll(); q.onsuccess = () => ok(q.result); }));
    db.close();
  }
  out.cookie = document.cookie;
  return out;
});
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch();
  try {
    await kit.seed("mpClasses/" + CLASS, {name: "退出 1組", schoolYear: 2026, active: true});
    const units = [["数学A", "so-a", "場合の数", "場合の数", "順列", 12], ["数学A", "so-b", "確率", "確率", "独立", 8]];
    await kit.publish("so1", units, {title: id => "教材 " + id});
    const t = await kit.openPage(browser, PORT, {width: 1280, height: 900}), teacher = await kit.signIn(t.page, "so-teacher");
    await kit.seed("mpAccess/" + teacher, {role: "teacher", status: "approved", classIds: [CLASS]});
    const staff = async () => { await t.page.click("[data-role=teacher]"); await t.page.locator("#teacher-groups .group-card").first().waitFor(); };
    await staff();
    for (let i = 0; i < 40 && !await kit.fetchDoc("mathPracticeMaterials/_index"); i++) await t.page.waitForTimeout(250);
    check("staff sign-in writes the students' list", Object.keys((await kit.fetchDoc("mathPracticeMaterials/_index"))?.items.mapValue.fields || {}).length === 2);

    const s = await kit.openPage(browser, PORT, {width: 390, height: 844}), student = await kit.signIn(s.page, "so-student");
    await kit.seed("mpAccess/" + student, {role: "student", status: "approved", classId: CLASS, number: 3, name: NAME});
    const home = async () => { await s.page.click("[data-role=student]"); await s.page.waitForSelector("#student-view:not(.hidden)"); await s.page.waitForTimeout(1500); };
    const materials = () => s.page.evaluate(() => MathPracticeApp.materials().map(m => m.id).sort());
    const signOut = async page => { await page.click("#auth-logout"); await page.waitForFunction(() => window.mathPracticeFirebase?.auth && !mathPracticeFirebase.auth.currentUser && document.readyState === "complete"); await page.waitForTimeout(1000); };
    await home();
    check("student sees both materials", (await materials()).join() === "so-a,so-b", await materials());
    // Five answers, so that question bodies, learning records and results are on the device.
    await s.page.evaluate(async () => { const rows = (await MathPracticeApp.bank().load("数学A", "so-a")).slice(0, 5); await MathPracticeApp.startExam(rows, "exam:x:y", async () => {}); });
    await s.page.waitForSelector("#practice-view:not(.hidden)");
    for (let i = 0; i < 5; i++) { await s.page.locator("#question-choices button").first().click(); await s.page.click("#check-answer"); await s.page.locator("#next-question:not(.hidden)").click(); }
    await s.page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => d.close()));
    await s.page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith("mp-history-v1:")));
    for (let i = 0; i < 40 && !(await kit.list("mathPracticeAttempts")).length; i++) await s.page.waitForTimeout(250);
    const during = JSON.stringify(await device(s.page));
    check("before sign-out the device holds bodies and records (the check below can fail)", /合成問題/.test(during) && during.includes("mp-history-v1:"));
    await signOut(s.page);
    const left = await device(s.page), text = JSON.stringify(left);
    check("after sign-out: no name, e-mail, account ID, question text, explanation or learning record",
      ![NAME, "so-student", student, "合成問題", "合成解説", "mp-history", "mp-class-records", "mp-weekly-claim", "questionId"].some(x => text.includes(x)), Object.keys(left));
    check("after sign-out: only catalog pages and settings stay", Object.keys(left).every(k => k === "cookie" || k.startsWith("cache:mp-bank-pages-v1:") || k.startsWith("idb:firebase") || k.startsWith("local:mp-weekly-legacy-none:") || /^local:mp-class-feed:[^:]+:(exam|review|weekly|task)$/.test(k) /* deliveries to the whole class */), Object.keys(left));
    check("after sign-out: the page shows no name or records", !(await s.page.locator("body").innerText()).includes(NAME));

    // ---- A material is withdrawn in the teacher's screen: the next sign-in does not list it.
    await t.page.evaluate(async () => { const {db} = mathPracticeFirebase, f = firebase.firestore.FieldValue, b = db.batch();
      b.set(db.doc("mathPracticeMaterials/so-b"), {published: false}, {merge: true}); b.set(db.doc("mathPracticeMaterials/_index"), {items: {"so-b": f.delete()}}, {merge: true}); await b.commit(); });
    const again = async () => { await kit.signIn(s.page, "so-student"); await home(); const ids = await materials(); return ids.join(); };
    check("withdrawn: gone at the next sign-in", await again() === "so-a");
    // ---- Published again by a script, which deletes the list.
    await signOut(s.page);
    await fetch(`http://127.0.0.1:8080/v1/projects/${kit.PROJECT}/databases/(default)/documents/mathPracticeMaterials/_index`, {method: "DELETE", headers: {Authorization: "Bearer owner"}});
    await kit.seed("mathPracticeMaterials/so-b", {title: "教材 so-b", subject: "数学A", chapter: "確率", level: "standard", published: true});
    check("published by a script: listed at the next sign-in", await again() === "so-a,so-b");
    // ---- A new release: the list and the pages of the old one are not used.
    await signOut(s.page);
    await t.page.reload(); await t.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser); await staff(); await t.page.waitForTimeout(1500);
    await kit.publish("so2", [...units, ["数学B", "so-c", "数列", "数列", "等差数列", 8]], {title: id => "教材 " + id});
    check("new release: the old list is not used", await again() === "so-a,so-b,so-c", await materials());
    check("new release: the new unit is in the catalog", (await s.page.evaluate(async () => (await MathPracticeApp.bank().load("数学B", "so-c")).length)) === 8);

    // ---- A shared device: student A signs out with unsent answers and an unfinished Weekly; student B signs in.
    await signOut(s.page);
    const EVENT = "55555555-5555-4555-8555-555555555555", B = "合成 別人";
    await kit.seed("mpSettings/weeklyRelease", {enabled: true});
    await kit.seed(`mpClasses/${CLASS}/weeklyEvents/${EVENT}`, {title: "共用端末の確認", comment: "", scopes: [JSON.stringify(["数学A", "so-a", "場合の数", "場合の数", "順列"])], n: 10, min: 60, lock: 5, attempts: "once",
      from: new Date(Date.now() - 3600000), until: new Date(Date.now() + 864e5), createdAt: new Date(), updatedAt: new Date(), updatedBy: "x"});
    await kit.signIn(s.page, "so-student"); await home();
    const sent = (await kit.list("mathPracticeAttempts")).length;
    await s.page.evaluate(() => { // the server refuses for now: answers stay in the device's queue
      const W = firebase.firestore.DocumentReference.prototype, set = W.set; W.set = function (...a) { return this.path.startsWith("mathPracticeAttempts/") ? Promise.reject(Object.assign(new Error("offline"), {code: "unavailable"})) : set.apply(this, a); }; });
    const weekly = s.page.locator("#student-view .material-card:has(h3:text-is('ウィークリーチャレンジ')) button");
    await shellTab(s.page, "student", "学ぶ"); if (await weekly.isHidden()) await s.page.locator("details.student-extra > summary").click();
    await weekly.click(); await s.page.locator(".weekly-setup .weekly-card").getByRole("button", {name: "受験を始める"}).click();
    await s.page.waitForSelector("#practice-view:not(.hidden)"); await s.page.locator("#question-choices button").first().click();
    await s.page.waitForFunction(() => !document.querySelector("#check-answer").disabled, null, {timeout: 15000}); await s.page.click("#check-answer"); await s.page.waitForTimeout(500);
    await s.page.reload(); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
    await s.page.evaluate(() => { document.querySelector("#auth-logout").hidden = false; window.mathPracticeBeforeLogout = null; localStorage.setItem("mp-growth-v2:" + mathPracticeFirebase.auth.currentUser.uid, "{}"); }); // sign out with the queue still full and a personal growth cache
    await signOut(s.page);
    const kept = await device(s.page);
    check("shared device: growth cache cleared even without logout hook", !Object.keys(kept).some(k => k.startsWith("local:mp-growth-v2:")), Object.keys(kept));
    const keys = Object.keys(kept).filter(k => /outbox|weekly2|review-run/.test(k)), leftover = JSON.stringify(keys.map(k => kept[k]));
    check("shared device: only unsent work stays, filed under its owner", keys.length === 2 && keys.every(k => k.includes(student)), keys);
    check("shared device: it holds no name, e-mail or question text", ![NAME, "@example", "合成問題", "合成解説"].some(x => leftover.includes(x)), leftover.slice(0, 300));
    const b = await kit.signIn(s.page, "so-other"); await kit.seed("mpAccess/" + b, {role: "student", status: "approved", classId: CLASS, number: 4, name: B});
    await home(); await s.page.waitForTimeout(1500);
    const seen = await s.page.evaluate(() => ({own: MathPracticeApp.ownHistory().length, count: document.querySelector("#student-history-count").textContent, text: document.body.innerText}));
    check("shared device: another student sees none of it", seen.own === 0 && seen.count === "0件" && !seen.text.includes(NAME), {own: seen.own, count: seen.count});
    await shellTab(s.page, "student", "学ぶ"); if (await weekly.isHidden()) await s.page.locator("details.student-extra > summary").click();
    await weekly.click(); const cardB = s.page.locator(".weekly-setup .weekly-card"); await cardB.first().waitFor();
    check("shared device: another student cannot continue the attempt", await cardB.getByRole("button", {name: "受験を始める"}).count() === 1 && await cardB.getByRole("button", {name: "受験を再開する"}).count() === 0);
    await s.page.locator(".weekly-setup [data-close]").click();
    await signOut(s.page);
    const mine = await kit.list("mathPracticeAttempts");
    check("shared device: nothing of the first student is sent under the other account", mine.length === sent && !mine.some(d => d.fields.uid.stringValue === b), [mine.length, sent]);
    check("shared device: the first student's work is still there", (await s.page.evaluate(id => Object.keys(localStorage).filter(k => k.includes(id)).length, student)) === 2);
    await kit.signIn(s.page, "so-student"); await home();
    for (let i = 0; i < 60 && (await kit.list("mathPracticeAttempts")).length === sent; i++) await s.page.waitForTimeout(250);
    check("shared device: it is sent when the owner signs in again", (await kit.list("mathPracticeAttempts")).filter(d => d.fields.uid.stringValue === student).length === sent + 1);
    await shellTab(s.page, "student", "学ぶ"); if (await weekly.isHidden()) await s.page.locator("details.student-extra > summary").click();
    await weekly.click(); await s.page.locator(".weekly-setup .weekly-card").getByRole("button", {name: "受験を再開する"}).waitFor();
    check("shared device: the owner can continue the attempt", true);

    // ---- Teacher: class records and group counts go too.
    await signOut(t.page);
    const staffLeft = Object.keys(await device(t.page));
    check("teacher after sign-out: no class records", !staffLeft.some(k => /class-records|mp-staff|mp-review|mp-history/.test(k)), staffLeft);
    check("no page errors", !t.errors.length && !s.errors.length, [...t.errors, ...s.errors]);
  } catch (error) { check("the test ran to the end", false, String(error)); }
  finally { await browser.close(); server.close(); }
  console.log(JSON.stringify({signOutE2E: checks.length, passed: checks.filter(Boolean).length}));
  process.exit(checks.every(Boolean) ? 0 : 1);
})();
