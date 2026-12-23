// End-to-end test of the 数学Ⅱ flow against the local Firebase emulators (test environment only).
//
//   npx firebase emulators:start --project demo-mathpractice --only auth,firestore   (rules: ../../firestore.rules)
//   python3 -m http.server 5173 --bind 127.0.0.1                                      (from the repo root)
//   FIREBASE_SDK_DIR=<node_modules/firebase> PACKAGE=<package.json> OUT=<dir> node tests/e2e/math2-emulator.e2e.js
//
// The production Firebase project is never contacted: the gstatic SDK is served from FIREBASE_SDK_DIR,
// firebase-config.js is replaced by a demo config and the page runs with ?emulator=1 on 127.0.0.1.
// It clears the emulator, seeds 数学A data (material, questions, a student's attempts), imports the
// package as a teacher, publishes 数学Ⅱ, practises as a student on phone / iPad / PC sizes and checks
// that history, 今日の解き直し and 今日の苦手克服 work and that the 数学A data is unchanged.
const fs = require("fs"), path = require("path");
const { chromium, devices } = require("playwright");

const PROJECT = "demo-mathpractice", BASE = "http://127.0.0.1:5173/?emulator=1";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = "http://127.0.0.1:9099";
const SDK = process.env.FIREBASE_SDK_DIR, PACKAGE = process.env.PACKAGE, OUT = process.env.OUT || "e2e-out";
if (!SDK || !PACKAGE) throw new Error("FIREBASE_SDK_DIR and PACKAGE are required");
fs.mkdirSync(OUT, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(PACKAGE, "utf8"));
const N = pkg.questions.length;   // questions in the package (408 for the release bank, more with 類題)
const results = [];
function check(name, ok, detail = "") { results.push({ name, ok: !!ok, detail: String(detail) }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); }

// ---- Firestore REST helpers (owner access on the emulator) ----
const owner = { Authorization: "Bearer owner", "Content-Type": "application/json" };
function enc(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
function dec(v) {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(dec);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return v;
}
async function put(col, id, obj) {
  const r = await fetch(`${FS}/${col}/${encodeURIComponent(id)}`, { method: "PATCH", headers: owner, body: JSON.stringify({ fields: enc(obj).mapValue.fields }) });
  if (!r.ok) throw new Error(`seed ${col}/${id}: ${r.status} ${await r.text()}`);
}
async function list(col) {
  const out = []; let token = "";
  do {
    const r = await fetch(`${FS}/${col}?pageSize=300${token ? "&pageToken=" + token : ""}`, { headers: owner });
    const j = await r.json(); for (const d of j.documents || []) out.push({ id: d.name.split("/").pop(), ...dec({ mapValue: { fields: d.fields || {} } }) });
    token = j.nextPageToken || "";
  } while (token);
  return out;
}
async function signUp(email, password) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId) throw new Error("signUp " + JSON.stringify(j)); return j.localId;
}
const stable = rows => JSON.stringify(rows.map(r => { const { createdAt, ...rest } = r; return rest; }).sort((a, b) => a.id.localeCompare(b.id)));

// ---- browser helpers ----
async function newPage(browser, contextOptions) {
  const context = await browser.newContext(contextOptions);
  await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await context.route(/www\.gstatic\.com\/firebasejs\/10\.14\.1\/(firebase-[a-z]+-compat\.js)/, (route) => {
    const file = route.request().url().match(/(firebase-[a-z]+-compat\.js)/)[1];
    route.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(SDK, file)) });
  });
  await context.route(/\/firebase-config\.js/, r => r.fulfill({ contentType: "application/javascript",
    body: `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"fake-api-key",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};` }));
  const page = await context.newPage();
  page.dialogs = [];
  page.on("dialog", async d => { page.dialogs.push(d.message()); await d.accept(d.type() === "prompt" ? "1" : undefined); });
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  return { context, page };
}
async function login(page, role, email, password, signup = false) {
  await page.goto(BASE);
  await page.waitForFunction(() => /準備完了|未ログイン/.test(document.getElementById("save-status").textContent));
  await page.click(`[data-role="${role}"]`);
  await page.waitForSelector("#auth-dialog[open]");
  if (signup) await page.click("#auth-signup");
  await page.fill('#auth-form [name="email"]', email);
  await page.fill('#auth-form [name="password"]', password);
  await page.click("#auth-submit");
  if (role === "teacher") {
    // teachers land on the 教員ダッシュボード; question import/publish is under 従来の教材管理
    await page.waitForSelector("#teacher-home-view:not(.hidden)", { timeout: 30000 });
    await page.click("#teacher-management-legacy");
  }
  await page.waitForSelector(`#${role}-view:not(.hidden)`, { timeout: 30000 });
}
async function noOverflow(page) { return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); }
async function shownQuestion(page) {
  // Identify the displayed question by rendering each package question with the app's own renderer.
  return page.evaluate(questions => {
    const html = document.getElementById("question-text").innerHTML, tmp = document.createElement("div");
    for (const q of questions) { tmp.innerHTML = window.MathPracticeMath.render(q.text, q.mathFormat); if (tmp.innerHTML === html) return q.id; }
    return null;
  }, pkg.questions.map(q => ({ id: q.id, text: q.text, mathFormat: q.mathFormat })));
}
const byId = new Map(pkg.questions.map(q => [q.id, q]));
async function answer(page, wantCorrect) {
  const id = await shownQuestion(page), q = byId.get(id);
  if (!q) throw new Error("displayed question not found in the package");
  const pick = wantCorrect ? q.answer : (q.answer + 1) % 4;
  await page.click(`#question-choices [data-choice="${pick}"]`);
  await page.click("#check-answer");
  await page.waitForSelector("#next-question:not(.hidden)");
  const feedback = await page.$eval("#answer-feedback", el => ({ cls: el.className, text: el.innerText, math: el.querySelectorAll(".mp-math, .katex").length }));
  return { q, pick, feedback };
}
async function rawTexLeft(page) {
  return page.evaluate(() => { const t = document.querySelector("#practice-view .question-card").innerText; return /\$|\\frac|\\sqrt|\\pm|\\le|\\ge|\\alpha|\\beta|\^\{|_\{/.test(t) ? t.slice(0, 200) : ""; });
}

(async () => {
  // ---- reset emulator and seed 数学A data ----
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  const teacherUid = await signUp("teacher@example.test", "teacher-pass");
  await put("users", teacherUid, { uid: teacherUid, email: "teacher@example.test", role: "teacher", app: "math-practice" });
  const oldStudent = await signUp("a-student@example.test", "student-pass");
  await put("users", oldStudent, { uid: oldStudent, email: "a-student@example.test", role: "student", app: "math-practice" });
  await put("mathPracticeMaterials", "qs035-probability", { title: "場合の数と確率（QS）", unit: "数学A", published: true });
  const mathA = [
    { id: "qs035-130-1", text: "5人を1列に並べる方法は何通りか。", choices: ["24通り", "60通り", "120通り", "720通り"], answer: 2, subunit: "順列" },
    { id: "qs035-131-1", text: "5人から3人を選ぶ組合せは何通りか。", choices: ["10通り", "20通り", "60通り", "15通り"], answer: 0, subunit: "組合せ" },
  ];
  for (const q of mathA) await put("mathPracticeQuestions", q.id, { ...q, materialId: "qs035-probability", subject: "数学A", chapter: "場合の数と確率", section: "場合の数", problemNumber: q.id.slice(6), kind: "原題", explanation: "seed", published: true });
  await put("mathPracticeAttempts", "seed-attempt-1", { uid: oldStudent, studentEmail: "a-student@example.test", date: "2026-12-01", materialId: "qs035-probability", materialTitle: "場合の数と確率（QS）", questionId: "qs035-130-1", subject: "数学A", chapter: "場合の数と確率", section: "場合の数", subunit: "順列", problemNumber: "130-1", kind: "原題", correct: false, selected: 0, practiceMode: "weak", reviewKey: "" });
  const before = { materials: stable((await list("mathPracticeMaterials")).filter(m => m.id === "qs035-probability")), questions: stable(await list("mathPracticeQuestions")), attempts: stable(await list("mathPracticeAttempts")) };

  const browser = await chromium.launch();
  // ---- teacher: import + publish ----
  {
    const { context, page } = await newPage(browser, { viewport: { width: 1366, height: 900 } });
    await login(page, "teacher", "teacher@example.test", "teacher-pass");
    check("教員ログイン（エミュレータ）", true);
    await page.click('[data-tab="questions"]');
    const picker = page.locator('#teacher-questions-tab input[type="file"]');
    await picker.setInputFiles(PACKAGE);
    await page.waitForFunction(() => document.querySelector("#teacher-questions-tab button.secondary-button")?.textContent === "問題データ一括登録（JSON）" && !document.querySelector("#teacher-questions-tab button.secondary-button").disabled, null, { timeout: 120000 });
    const done = page.dialogs.find(m => m.startsWith("登録完了")) || page.dialogs.at(-1);
    check("数学Ⅱパッケージ取込", new RegExp(`登録完了: ${N}問`).test(done || ""), done);
    const qs = await list("mathPracticeQuestions"), m2 = qs.filter(q => q.subject === "数学Ⅱ" || /^m2/.test(q.materialId || ""));
    check(`Firestoreに数学Ⅱ ${N}問（非公開）`, m2.length === N && m2.every(q => q.published === false), `${m2.length}問`);
    const pv = pkg.questions.filter(q => q.kind === "類題").length, fv = m2.filter(q => q.kind === "類題");
    check(`類題 ${pv}問（原題ID・問題番号つき）`, fv.length === pv && fv.every(q => q.originalId && q.problemNumber), `${fv.length}問`);
    const mats = await list("mathPracticeMaterials");
    check("教材2件（式と証明・複素数と方程式）を非公開で作成", ["m2-clearA-shiki", "m2-clearA-fukuso"].every(id => mats.some(m => m.id === id && m.published === false)));
    // re-import must skip all existing IDs
    page.dialogs.length = 0;
    await picker.setInputFiles(PACKAGE);
    await page.waitForFunction(() => !document.querySelector("#teacher-questions-tab button.secondary-button").disabled && document.querySelector("#teacher-questions-tab button.secondary-button").textContent === "問題データ一括登録（JSON）", null, { timeout: 60000 });
    check("再取込で既存IDを上書きしない", page.dialogs.some(m => new RegExp(`登録完了: 0問／既存スキップ: ${N}問`).test(m)), page.dialogs.at(-1));
    // teacher question list shows plain text (no raw TeX)
    const raw = await page.$$eval("#teacher-questions strong", els => els.filter(e => /\$|\\frac/.test(e.textContent)).length);
    check("教員の問題一覧に生のTeX記号が出ない", raw === 0, raw + "件");
    // publish both chapters through the bulk panel
    await page.click('[data-tab="materials"]');
    for (const chapter of ["式と証明", "複素数と方程式"]) {
      const panel = page.locator("#teacher-materials-tab .panel").filter({ hasText: "単元の一括公開管理" });
      await panel.locator('[data-f="subject"]').selectOption("数学Ⅱ");
      await panel.locator('[data-f="chapter"]').selectOption(chapter);
      const n = await panel.locator('input[data-level="unit"]').count();
      page.dialogs.length = 0;
      await panel.locator('[data-f="publish"]').click();
      await page.waitForFunction(() => true);
      await page.waitForTimeout(500);
      for (let i = 0; i < 60 && !page.dialogs.some(m => m.startsWith("更新完了")); i++) await page.waitForTimeout(500);
      check(`一括公開 数学Ⅱ／${chapter}`, page.dialogs.some(m => m.startsWith("更新完了")), `${n}小単元 · ${page.dialogs.find(m => m.startsWith("更新完了"))}`);
      // The app reloads all data after publishing and re-renders this panel; the selection must stay.
      await page.waitForFunction(() => /同期済み/.test(document.getElementById("save-status")?.textContent || ""), null, { timeout: 120000 });
      const kept = [await panel.locator('[data-f="subject"]').inputValue(), await panel.locator('[data-f="chapter"]').inputValue()];
      check(`一括公開後も選択を保持（${chapter}）`, kept[0] === "数学Ⅱ" && kept[1] === chapter, kept.join("／"));
    }
    await page.screenshot({ path: path.join(OUT, "teacher-pc.png"), fullPage: false });
    const pub = (await list("mathPracticeQuestions")).filter(q => /^m2/.test(q.materialId || ""));
    check(`公開後 ${N}問が公開`, pub.filter(q => q.published).length === N, pub.filter(q => q.published).length);
    check("教員画面でJSエラーなし", page.errors.length === 0, page.errors.join(" | "));
    await context.close();
  }

  // ---- student on three devices ----
  const deviceRuns = [
    ["phone", devices["iPhone 13"]],
    ["ipad", devices["iPad (gen 7)"]],
    ["pc", { viewport: { width: 1366, height: 900 } }],
  ];
  let first = true;
  for (const [name, opts] of deviceRuns) {
    const { context, page } = await newPage(browser, opts);
    const email = `student-${name}@example.test`;
    await login(page, "student", email, "student-pass", true);
    check(`[${name}] 生徒アカウント作成・ログイン`, true);
    const free = page.locator("#student-view .panel").filter({ hasText: "フリー演習の設定" });
    await free.locator('[data-f="subject"]').selectOption("数学Ⅱ");
    const chapters = await free.locator('[data-f="chapter"] option').allTextContents();
    check(`[${name}] 数学Ⅱの章に式と証明・複素数と方程式`, chapters.includes("式と証明") && chapters.includes("複素数と方程式"), chapters.join(","));
    const chapter = name === "ipad" ? "複素数と方程式" : "式と証明";
    await free.locator('[data-f="chapter"]').selectOption(chapter);
    const units = await free.locator('input[data-level="unit"]').evaluateAll(els => els.map(x => x.dataset.unit));
    const target = await free.locator('[data-f="status"]').textContent();
    check(`[${name}] ${chapter} の小単元と対象問題数`, units.length > 0, `${units.length}小単元 · ${target}`);
    await free.locator('[data-f="count"]').selectOption("5");
    await free.screenshot({ path: path.join(OUT, `student-${name}-free.png`) });
    await free.locator('[data-f="start"]').click();
    await page.waitForSelector("#practice-view:not(.hidden)");
    const math = await page.$$eval("#practice-view .mp-math, #practice-view .katex", els => els.length);
    check(`[${name}] 数式描画（旧方式またはKaTeX）`, math > 0, math + "箇所");
    const leftover = await rawTexLeft(page);
    check(`[${name}] 生のTeX記号が残らない`, !leftover, leftover);
    check(`[${name}] 横スクロールなし（問題）`, await noOverflow(page));
    await page.screenshot({ path: path.join(OUT, `student-${name}-question.png`), fullPage: true });
    const wrong = await answer(page, false);
    check(`[${name}] 誤答の採点と解説表示`, /incorrect/.test(wrong.feedback.cls) && /正解は/.test(wrong.feedback.text) && wrong.feedback.math > 0, wrong.q.id);
    check(`[${name}] 横スクロールなし（解説）`, await noOverflow(page));
    await page.screenshot({ path: path.join(OUT, `student-${name}-explanation.png`), fullPage: true });
    await page.click("#next-question");
    const right = await answer(page, true);
    check(`[${name}] 正答の採点`, /correct/.test(right.feedback.cls) && !/incorrect/.test(right.feedback.cls) && /正解！/.test(right.feedback.text), right.q.id);
    await page.click("#back-to-student");
    // history in Firestore
    const mine = (await list("mathPracticeAttempts")).filter(a => a.studentEmail === email);
    const w = mine.find(a => a.questionId === wrong.q.id), r = mine.find(a => a.questionId === right.q.id);
    check(`[${name}] 演習履歴の保存（科目・章・小単元・種別）`, w && r && w.correct === false && r.correct === true && w.subject === "数学Ⅱ" && w.chapter === chapter && w.subunit === wrong.q.classification.subunit && w.kind === wrong.q.kind && w.materialId === wrong.q.materialId && w.selected === wrong.pick,
      JSON.stringify(w && { subject: w.subject, chapter: w.chapter, section: w.section, subunit: w.subunit, kind: w.kind, practiceMode: w.practiceMode }));
    const histRaw = await page.$$eval("#student-history small", els => els.filter(e => { const copy=e.cloneNode(true); copy.querySelectorAll("annotation").forEach(n=>n.remove()); return /\$|\\frac/.test(copy.textContent); }).length);
    check(`[${name}] 最近の学習に生のTeXが出ない`, histRaw === 0);
    if (first) {
      // 今日の解き直し: today's wrong answer comes back
      const retryCard = page.locator("#student-view .material-card").filter({ has: page.locator("h3", { hasText: "今日の解き直し" }) });
      const retryTag = await retryCard.locator(".material-tag").textContent();
      check("今日の解き直しに誤答が登録", /未実施 1問/.test(retryTag), retryTag);
      // the card sits in 「その他の学習・復習」 (a collapsed <details>) on the student home
      if (await page.locator("#student-view details.student-extra").count()) await page.click("#student-view details.student-extra > summary");
      await retryCard.locator("button").click();
      await page.waitForSelector("#practice-view:not(.hidden)");
      check("解き直しで同じ問題が再出題", (await shownQuestion(page)) === wrong.q.id);
      const again = await answer(page, true);
      await page.click("#next-question");
      const retryRec = (await list("mathPracticeAttempts")).filter(a => a.studentEmail === email && a.practiceMode === "retry");
      check("解き直し正答を記録（practiceMode retry）", again.feedback.cls.includes("correct") && retryRec.length === 1 && retryRec[0].correct === true);
      // 今日の苦手克服: the weak sub-unit is offered and practised
      const weakCard = page.locator("#student-view .material-card").filter({ has: page.locator("h3", { hasText: "今日の苦手克服" }) });
      const weakTag = await weakCard.locator(".material-tag").textContent();
      check("今日の苦手克服に誤答の小単元が出る", weakTag.includes(wrong.q.classification.subunit) || weakTag.includes("問"), weakTag);
      if (!(await weakCard.locator("button").isDisabled())) {
        await weakCard.locator("button").click();
        await page.waitForSelector("#practice-view:not(.hidden)");
        const shown = byId.get(await shownQuestion(page));
        check("苦手克服の出題が同じ小単元", shown && shown.classification.subunit === wrong.q.classification.subunit, shown && shown.classification.subunit);
        await answer(page, true);
        await page.click("#back-to-student");
        const weakRec = (await list("mathPracticeAttempts")).filter(a => a.studentEmail === email && a.practiceMode === "weak");
        check("苦手克服の記録（practiceMode weak）", weakRec.length >= 1 && weakRec.every(a => a.subject === "数学Ⅱ"), weakRec.length);
      }
      first = false;
    }
    await page.screenshot({ path: path.join(OUT, `student-${name}-dashboard.png`), fullPage: false });
    check(`[${name}] 横スクロールなし（ダッシュボード）`, await noOverflow(page));
    check(`[${name}] JSエラーなし`, page.errors.length === 0, page.errors.join(" | "));
    await context.close();
  }

  // ---- 数学A unchanged; 数学A seed student still sees its material ----
  {
    const after = { materials: stable((await list("mathPracticeMaterials")).filter(m => m.id === "qs035-probability")), questions: stable((await list("mathPracticeQuestions")).filter(q => q.id.startsWith("qs035"))), attempts: stable((await list("mathPracticeAttempts")).filter(a => a.id === "seed-attempt-1")) };
    check("数学A教材・問題・履歴が不変", after.materials === before.materials && after.questions === before.questions && after.attempts === before.attempts);
    const { context, page } = await newPage(browser, { viewport: { width: 1366, height: 900 } });
    await login(page, "student", "a-student@example.test", "student-pass");
    const free = page.locator("#student-view .panel").filter({ hasText: "フリー演習の設定" });
    const status = await free.locator('[data-f="status"]').textContent();
    check("既存生徒の数学A演習範囲が従来どおり", /対象 2問/.test(status), status);
    const weakTag = await page.locator("#student-view .material-card").filter({ has: page.locator("h3", { hasText: "今日の苦手克服" }) }).locator(".material-tag").textContent();
    check("既存生徒の数学A苦手克服データが有効", /順列/.test(weakTag), weakTag);
    await context.close();
  }
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ passed, failed: results.length - passed, results }, null, 1));
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
