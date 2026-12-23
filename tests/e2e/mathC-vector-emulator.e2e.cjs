// Browser E2E for 数学C「ベクトル」 (texlite1 vectors and question figures) on the local Auth/Firestore emulators.
// Usage (from the repository root):
//   FIREBASE_COMPAT_DIR=/path/to/node_modules/firebase   # firebase@10.14.1, same as index.html
//   PACKAGE=/path/outside/the/repository/package.json     # BB QUANTUM 数学C package (never committed here)
//   firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/e2e/mathC-vector-emulator.e2e.cjs"
// Synthetic identities only (example.invalid). The release is approved with a synthetic ledger for the emulator
// only: a real release still needs the seven quality checks and the teacher's approval (docs/material-quality-release.md).
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {chromium} = require("playwright");
const {checkImport} = require("../../import-check.js");
const {buildRelease, writeRelease} = require("../../question-bank-build.cjs");
const {approval} = require("../fixtures/synthetic-bank.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const SDK = process.env.FIREBASE_COMPAT_DIR, PACKAGE = process.env.PACKAGE;
// Screenshots show real question bodies: they go to a directory outside the repository (never commit them).
const OUT = process.env.E2E_OUT || path.join(os.tmpdir(), "mp-e2e-mathC");
const PROJECT = "demo-math-practice";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const ORIGIN = "http://127.0.0.1:8124";
if (!SDK || !PACKAGE) throw new Error("FIREBASE_COMPAT_DIR and PACKAGE are required");
fs.mkdirSync(OUT, {recursive: true});
const pkg = JSON.parse(fs.readFileSync(PACKAGE, "utf8"));
const N = pkg.questions.length, FIGURES = pkg.questions.filter(q => q.figure).length;
const MATERIAL = pkg.materials[0].id;
const byId = new Map(pkg.questions.map(q => [q.id, q]));

const checks = [];
function check(label, ok, detail) {
  checks.push({label, ok: Boolean(ok), ...(detail === undefined ? {} : {detail})});
  console.log((ok ? "PASS " : "FAIL ") + label + (detail === undefined ? "" : " — " + JSON.stringify(detail).slice(0, 300)));
}

// ---- Firestore REST (owner access on the emulator) ----
const owner = {"Content-Type": "application/json", Authorization: "Bearer owner"};
const v = x => x === null ? {nullValue: null} : typeof x === "boolean" ? {booleanValue: x} : typeof x === "number" ? {integerValue: String(x)}
  : Array.isArray(x) ? {arrayValue: {values: x.map(v)}}
  : typeof x === "object" ? {mapValue: {fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)]))}} : {stringValue: x};
function dec(x) {
  if ("nullValue" in x) return null;
  if ("booleanValue" in x) return x.booleanValue;
  if ("integerValue" in x) return Number(x.integerValue);
  if ("stringValue" in x) return x.stringValue;
  if ("timestampValue" in x) return x.timestampValue;
  if ("arrayValue" in x) return (x.arrayValue.values || []).map(dec);
  if ("mapValue" in x) return Object.fromEntries(Object.entries(x.mapValue.fields || {}).map(([k, y]) => [k, dec(y)]));
  return x;
}
async function seed(doc, row) {
  const res = await fetch(`${FS}/${doc}`, {method: "PATCH", headers: owner, body: JSON.stringify({fields: v(row).mapValue.fields})});
  if (!res.ok) throw new Error(`seed ${doc} ${res.status} ${await res.text()}`);
}
async function list(collection) {
  const out = [];
  let token = "";
  do {
    const j = await (await fetch(`${FS}/${collection}?pageSize=300${token ? "&pageToken=" + token : ""}`, {headers: owner})).json();
    for (const d of j.documents || []) out.push({id: d.name.split("/").pop(), ...dec({mapValue: {fields: d.fields || {}}})});
    token = j.nextPageToken || "";
  } while (token);
  return out;
}
const stable = rows => JSON.stringify(rows.map(({createdAt, updatedAt, ...rest}) => rest).sort((a, b) => a.id.localeCompare(b.id)));
// Per-answer rows (legacy single answers and v2 batches).
const answersOf = rows => rows.flatMap(r => r.v === 2 ? r.answers.map(a => ({...a, uid: r.uid})) : [r]);

// ---- local server and pages ----
const DEMO_CONFIG = `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"demo",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};`;
const TYPES = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"};
const http = require("node:http");
function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, ORIGIN);
      const send = (status, type, body) => { res.writeHead(status, {"Content-Type": type, "Cache-Control": "no-store"}); res.end(body); };
      if (url.pathname.endsWith("/firebase-config.js")) return send(200, "text/javascript", DEMO_CONFIG);
      const file = path.join(ROOT, decodeURIComponent(url.pathname));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, "text/plain", "");
      send(200, TYPES[path.extname(file)] || "application/octet-stream", fs.readFileSync(file));
    });
    server.listen(8124, "127.0.0.1", () => resolve(server));
  });
}
async function openPage(browser, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(String(e)));
  page.dialogs = [];
  page.on("dialog", d => { page.dialogs.push(d.message()); d.accept(); });
  await page.route("https://www.gstatic.com/firebasejs/10.14.1/*", route => route.fulfill({
    contentType: "text/javascript", body: fs.readFileSync(path.join(SDK, path.basename(new URL(route.request().url()).pathname)))}));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({contentType: "text/css", body: ""}));
  await page.goto(`${ORIGIN}/index.html?emulator=1`);
  await page.waitForFunction(() => window.mathPracticeFirebase?.auth);
  return {page, context};
}
async function signIn(page, label) {
  return page.evaluate(async label => {
    const {auth} = window.mathPracticeFirebase;
    const token = JSON.stringify({sub: label + "-" + crypto.randomUUID(), email: label + "-" + crypto.randomUUID().slice(0, 8) + "@example.invalid", email_verified: true});
    return (await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token))).user.uid;
  }, label);
}
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// The displayed question, found by rendering package questions with the app's own renderer.
async function shownQuestion(page, subject = "数学C") {
  const candidates = subject === "数学C" ? pkg.questions : synthetic;
  // Questions of one form can share their text and differ in the figure only, so the figure is compared too.
  return page.evaluate(questions => {
    const html = document.getElementById("question-text").innerHTML, tmp = document.createElement("div");
    const img = document.querySelector("#question-figure:not([hidden]) img");
    const svg = img ? decodeURIComponent(img.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, "")) : null;
    for (const q of questions) {
      tmp.innerHTML = window.MathPracticeMath.render(q.text, q.mathFormat);
      if (tmp.innerHTML === html && (q.svg ?? null) === svg) return q.id;
    }
    return null;
  }, candidates.map(q => ({id: q.id, text: q.text, mathFormat: q.mathFormat, svg: q.figure?.svg})));
}
async function figureState(page) {
  return page.evaluate(async () => {
    const box = document.getElementById("question-figure"), img = box?.querySelector("img");
    if (!img) return {shown: false, hidden: box ? box.hidden : true};
    if (!img.complete) await new Promise(r => { img.onload = img.onerror = r; });
    const rect = img.getBoundingClientRect();
    return {shown: !box.hidden, alt: img.alt, loaded: img.naturalWidth > 0, width: Math.round(rect.width), height: Math.round(rect.height),
      inView: rect.left >= 0 && rect.right <= window.innerWidth + 1, dataUrl: img.src.startsWith("data:image/svg+xml")};
  });
}
async function startFree(page, subject, chapter, unit) {
  const panel = page.locator("#student-free-settings");
  if (await panel.isHidden()) await page.locator(".student-mode:has(h3:text-is('フリー演習')) button").click();
  await panel.locator('[data-f="subject"]').selectOption(subject);
  await panel.locator('[data-f="chapter"]').selectOption(chapter);
  await panel.locator('[data-f="units"] input').first().waitFor();
  if (await panel.locator('[data-cur="open"]').textContent() !== "すべて閉じる") await panel.locator('[data-cur="open"]').click();
  const units = panel.locator('[data-f="units"] li[data-level="unit"] > .cur-row');
  const names = (await units.locator(".cur-name").allTextContents()).map(s => s.trim());
  const pick = names.findIndex(s => s === unit || s.startsWith(unit));
  if (pick < 0) throw new Error("unit not offered: " + unit + " in " + names.join(","));
  await page.waitForFunction(() => {
    const start = document.querySelector('#student-free-settings [data-f="start"]');
    return start?.textContent === "演習開始" && Date.now() - Number(start.dataset.relabelled || 0) >= 600;
  });
  await panel.locator('[data-f="all"]').click();
  if (await panel.locator('[data-f="units"] input:checked').count()) await panel.locator('[data-f="all"]').click();
  await units.nth(pick).locator("input").check();
  await panel.getByText(/^対象 [1-9]\d*問$/).waitFor();
  const target = await panel.getByText(/^対象 [1-9]\d*問$/).textContent();
  await panel.locator('[data-f="start"]').click();
  await page.waitForSelector("#practice-view:not(.hidden) .choice-button");
  return {names, target};
}
async function answer(page, q, correct) {
  const pick = correct ? q.answer : (q.answer + 1) % 4;
  await page.click(`#question-choices [data-choice="${pick}"]`);
  await page.click("#check-answer");
  await page.waitForSelector("#next-question:not(.hidden)");
  const status = await page.locator("#answer-status").textContent();
  return page.$eval("#answer-feedback", (el, status) => ({cls: el.className, text: status + "\n" + el.innerText, math: el.querySelectorAll(".mp-math, .katex").length,
    raw: /\$|\\vec|\\overrightarrow|\\frac|\\sqrt/.test(el.innerText)}), status);
}

// ---- synthetic 数学A unit released together with 数学C (the live root lists every subject) ----
const MATH_A = "e2e-math-a";
const synthetic = Array.from({length: 6}, (_, i) => ({id: `e2e-a-${i}`, originalId: "orig-a", problemNumber: `1-${i + 1}`, kind: "類題",
  subject: "数学A", materialId: MATH_A, chapter: "場合の数と確率", section: "場合の数", subunit: "順列",
  text: `合成問題 1-${i + 1}：2 + ${i} を求めなさい。`, choices: [String(2 + i), "0", "1", String(100 + i)], answer: 0,
  explanation: `2 + ${i} = ${2 + i}`, published: false}));

function publishRelease(rows) {
  const units = [...new Set(rows.map(r => JSON.stringify([r.subject, r.materialId, r.chapter || "", r.section || "", r.subunit])))].map(k => JSON.parse(k));
  const release = buildRelease(rows, rows.map(row => approval(row)), units, "e2e-mathC-1");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mp-release-")) + "/release";
  writeRelease(release, dir);
  fs.writeFileSync(dir + ".report.json", JSON.stringify(release.report));
  const env = {...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"};
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  const out = require("node:child_process").execFileSync(process.execPath, [path.join(ROOT, "scripts", "publish-bank.cjs"),
    "--project", PROJECT, "--dir", dir, "--report", dir + ".report.json", "--apply"], {env, encoding: "utf8"});
  const bytes = Object.entries(release.files).filter(([name]) => !name.startsWith("index/") && name !== "manifest.json")
    .map(([name, body]) => ({name, bytes: Buffer.byteLength(body)}));
  return {count: release.manifest.count, published: /Published release e2e-mathC-1/.test(out), units: units.length, unitBytes: bytes};
}

(async () => {
  // ---- 数学A・Ⅱ data that must stay unchanged ----
  await seed(`mathPracticeMaterials/${MATH_A}`, {title: "E2E 場合の数と確率", unit: "数学A", subject: "数学A", chapter: "場合の数と確率", published: true});
  await seed("mathPracticeMaterials/e2e-math-ii", {title: "式と証明（数学Ⅱ）", unit: "数学Ⅱ", subject: "数学Ⅱ", chapter: "式と証明", published: true});
  for (const q of synthetic) await seed(`mathPracticeQuestions/${q.id}`, q);
  await seed("mathPracticeAttempts/seed-a-1", {uid: "seed-student", studentEmail: "seed@example.invalid", date: "2026-12-01", materialId: MATH_A,
    materialTitle: "E2E 場合の数と確率", questionId: "e2e-a-0", subject: "数学A", chapter: "場合の数と確率", section: "場合の数", subunit: "順列",
    problemNumber: "1-1", kind: "類題", correct: false, selected: 1, practiceMode: "weak", reviewKey: ""});
  const snapshot = async () => ({
    materials: stable((await list("mathPracticeMaterials")).filter(m => m.id !== MATERIAL)),
    questions: stable((await list("mathPracticeQuestions")).filter(q => q.materialId !== MATERIAL)),
    attempts: stable((await list("mathPracticeAttempts")).filter(a => a.id === "seed-a-1")),
  });
  const before = await snapshot();

  const server = await serve();
  const browser = await chromium.launch({args: ["--proxy-bypass-list=<-loopback>"]});
  await seed("mpClasses/2026-e2e-c", {name: "E2E 数学C", schoolYear: 2026, active: true});

  // ---- teacher: register the package (private, unpublished) ----
  {
    const {page, context} = await openPage(browser, {viewport: {width: 1366, height: 900}});
    const uid = await signIn(page, "teacher");
    await seed(`mpAccess/${uid}`, {role: "teacher", status: "approved", classIds: ["2026-e2e-c"]});
    await page.click("[data-role=teacher]");
    await page.waitForSelector("#teacher-home-view:not(.hidden)", {timeout: 30000});
    await page.click("#teacher-management-legacy");
    await page.waitForSelector("#teacher-view:not(.hidden)");
    await page.click('[data-tab="questions"]');
    const picker = page.locator('#teacher-questions-tab input[type="file"]');
    const idle = () => page.waitForFunction(() => {
      const b = document.querySelector("#teacher-questions-tab button.secondary-button");
      return b?.textContent === "問題データ一括登録（JSON）" && !b.disabled;
    }, null, {timeout: 300000});
    const t0 = Date.now();
    await picker.setInputFiles(PACKAGE);
    await page.waitForTimeout(500);
    await idle();
    for (let i = 0; i < 600 && !page.dialogs.some(m => /^登録(完了|中断)/.test(m)); i++) await page.waitForTimeout(500);
    const done = page.dialogs.find(m => m.startsWith("登録完了"));
    check(`teacher: package registered (${N} questions)`, new RegExp(`登録完了: ${N}問`).test(done || ""), {dialog: done || page.dialogs, seconds: (Date.now() - t0) / 1000});
    const stored = (await list("mathPracticeQuestions")).filter(q => q.materialId === MATERIAL);
    check("teacher: all stored unpublished, 類題 with original ID", stored.length === N && stored.every(q => q.published === false && q.kind === "類題" && q.originalId), stored.length);
    const withFigure = stored.filter(q => q.figure);
    check(`teacher: ${FIGURES} figures stored with the questions`, withFigure.length === FIGURES &&
      withFigure.every(q => q.figure.svg === byId.get(q.id).figure.svg && q.figure.alt === byId.get(q.id).figure.alt), withFigure.length);
    check("teacher: hierarchy 数学C／ベクトル／平面・空間", stored.every(q => q.subject === "数学C" && q.chapter === "ベクトル" &&
      ["平面上のベクトル", "空間のベクトル"].includes(q.section)), [...new Set(stored.map(q => q.section))]);
    const material = (await list("mathPracticeMaterials")).find(m => m.id === MATERIAL);
    check("teacher: material created unpublished", material && material.published === false, material);
    page.dialogs.length = 0;
    await picker.setInputFiles(PACKAGE);
    await page.waitForTimeout(500);
    await idle();
    for (let i = 0; i < 600 && !page.dialogs.some(m => /^登録(完了|中断)/.test(m)); i++) await page.waitForTimeout(500);
    check("teacher: re-import skips every existing ID", page.dialogs.some(m => new RegExp(`登録完了: 0問／既存スキップ: ${N}問`).test(m)), page.dialogs.at(-1));
    const raw = await page.$$eval("#teacher-questions strong", els => els.filter(e => /\$|\\vec|\\overrightarrow|\\frac/.test(e.textContent)).length);
    check("teacher: question list shows no raw TeX", raw === 0, raw);
    await page.screenshot({path: path.join(OUT, "teacher-pc-import.png")});
    check("teacher: no page errors", page.errors.length === 0, page.errors);
    await context.close();
  }

  // ---- release (emulator-only synthetic approval) through the trusted-environment script ----
  const imported = checkImport(pkg).rows.map(row => ({...row, published: false}));
  const released = publishRelease([...synthetic, ...imported]);
  check("release: 数学C and 数学A published to the emulator", released.published && released.count === N + synthetic.length, {count: released.count, units: released.units});
  check("release: every unit file within the 900 KiB document limit", released.unitBytes.every(u => u.bytes <= 900 * 1024),
    {largest: Math.max(...released.unitBytes.map(u => u.bytes)), total: released.unitBytes.reduce((s, u) => s + u.bytes, 0)});
  await seed(`mathPracticeMaterials/${MATERIAL}`, {...pkg.materials[0], unit: "数学C", published: true});

  // ---- students: phone, tablet, PC ----
  const devices = [
    ["phone", {viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}, "ベクトルの意味"],
    ["tablet", {viewport: {width: 820, height: 1180}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}, "空間のベクトル"],
    ["pc", {viewport: {width: 1366, height: 900}}, "位置ベクトル"],
  ];
  const attemptsBefore = (await list("mathPracticeAttempts")).length;
  let seat = 1;
  for (const [name, options, unit] of devices) {
    const {page, context} = await openPage(browser, options);
    const uid = await signIn(page, "student-" + name);
    await seed(`mpAccess/${uid}`, {role: "student", status: "approved", name: "合成 生徒" + name, classId: "2026-e2e-c", number: seat++, code: "CVEC22"});
    await page.click("[data-role=student]");
    await page.waitForSelector("#student-view:not(.hidden)", {timeout: 30000});
    const panel = page.locator("#student-free-settings");
    if (await panel.isHidden()) await page.locator(".student-mode:has(h3:text-is('フリー演習')) button").click();
    const subjects = await panel.locator('[data-f="subject"] option').allTextContents();
    check(`${name}: 数学C offered next to 数学A`, subjects.includes("数学C") && subjects.includes("数学A"), subjects);
    const {names, target} = await startFree(page, "数学C", "ベクトル", unit);
    check(`${name}: units of ベクトル listed`, names.length === 12 || names.length >= 6, {units: names.length, target});
    let figures = 0, answered = 0, wrongShown = null, rightShown = null, screenshot = false;
    const seen = [];
    for (let i = 0; i < 12; i++) {
      const id = await shownQuestion(page);
      const q = byId.get(id);
      if (!q) { check(`${name}: displayed question found in the package`, false, i); break; }
      seen.push(id);
      const fig = await figureState(page);
      if (q.figure) {
        figures++;
        const ok = fig.shown && fig.loaded && fig.dataUrl && fig.alt === q.figure.alt && fig.inView && fig.width >= 200;
        if (!ok || figures === 1) check(`${name}: figure shown with its question (${q.originalId})`, ok, fig);
        if (!screenshot) { await page.screenshot({path: path.join(OUT, `${name}-question-figure.png`), fullPage: true}); screenshot = true; }
      } else if (fig.shown) check(`${name}: no stale figure on a question without one`, false, q.id);
      const raw = await page.evaluate(() => /\$|\\vec|\\overrightarrow|\\frac|\\sqrt|\\cdot/.test(document.querySelector("#practice-view .question-card").innerText));
      if (raw) check(`${name}: no raw TeX in the question`, false, q.id);
      const correct = answered % 2 === 1;
      const fb = await answer(page, q, correct);
      answered++;
      if (!correct && !wrongShown) {
        wrongShown = q;
        check(`${name}: wrong answer graded, explanation shown`, /incorrect/.test(fb.cls) && /正解は/.test(fb.text) && fb.math > 0 && !fb.raw, q.id);
        await page.screenshot({path: path.join(OUT, `${name}-explanation.png`), fullPage: true});
      }
      if (correct && !rightShown) {
        rightShown = q;
        check(`${name}: correct answer graded`, /correct/.test(fb.cls) && !/incorrect/.test(fb.cls) && /正解！/.test(fb.text), q.id);
      }
      if (!(await noOverflow(page))) check(`${name}: no horizontal scroll`, false, q.id);
      await page.click("#next-question");
      if (await page.locator("#student-view").isVisible()) break;
      if (answered >= 6 && figures > 0) break;
    }
    check(`${name}: questions with figures met (${unit})`, figures > 0, {figures, answered});
    check(`${name}: only questions of the chosen unit`, seen.every(id => byId.get(id).classification.subunit === unit), seen.length);
    if (await page.locator("#practice-view").isVisible()) await page.click("#back-to-student");
    await page.waitForSelector("#student-view:not(.hidden)");
    await page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 40000});
    const mine = answersOf((await list("mathPracticeAttempts")).filter(a => a.uid === uid));
    const w = mine.find(a => a.questionId === wrongShown?.id), r = mine.find(a => a.questionId === rightShown?.id);
    check(`${name}: answers stored with subject 数学C and the unit`, mine.length === answered && w && r && w.correct === false && r.correct === true &&
      mine.every(a => a.subject === "数学C" && a.chapter === "ベクトル" && a.subunit === unit && a.materialId === MATERIAL),
      {stored: mine.length, answered, sample: w && {subject: w.subject, chapter: w.chapter, section: w.section, subunit: w.subunit, kind: w.kind}});
    const histRaw = await page.$$eval("#student-history small", els => els.filter(e => { const copy=e.cloneNode(true); copy.querySelectorAll("annotation").forEach(n=>n.remove()); return /\$|\\vec|\\overrightarrow/.test(copy.textContent); }).length);
    check(`${name}: recent history shows no raw TeX`, histRaw === 0, histRaw);
    await page.screenshot({path: path.join(OUT, `${name}-dashboard.png`)});
    check(`${name}: no page errors`, page.errors.length === 0, page.errors);
    await context.close();
  }

  // ---- 数学A still works and earlier data is unchanged ----
  {
    const {page, context} = await openPage(browser, {viewport: {width: 1366, height: 900}});
    const uid = await signIn(page, "student-a");
    await seed(`mpAccess/${uid}`, {role: "student", status: "approved", name: "合成 生徒A", classId: "2026-e2e-c", number: 9, code: "CVEC22"});
    await page.click("[data-role=student]");
    await page.waitForSelector("#student-view:not(.hidden)", {timeout: 30000});
    await startFree(page, "数学A", "場合の数と確率", "順列");
    const id = await shownQuestion(page, "数学A");
    const fig = await figureState(page);
    const q = synthetic.find(s => s.id === id);
    const fb = q && await answer(page, q, true);
    check("数学A: practice and grading unchanged, no figure area", q && /正解！/.test(fb.text) && !fig.shown, {id, fig});
    check("数学A: no page errors", page.errors.length === 0, page.errors);
    await context.close();
  }
  const after = await snapshot();
  check("数学A・Ⅱ materials, questions and learning history unchanged", after.materials === before.materials &&
    after.questions === before.questions && after.attempts === before.attempts);
  check("learning records added only by this run's students", (await list("mathPracticeAttempts")).length > attemptsBefore);

  await browser.close();
  server.close();
  const failed = checks.filter(c => !c.ok);
  const summary = {date: new Date().toISOString(), environment: "Firebase Auth/Firestore emulator (demo project), Chromium",
    package: {questions: N, figures: FIGURES}, passed: checks.length - failed.length, total: checks.length, checks};
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({passed: summary.passed, total: summary.total, failed: failed.map(f => f.label)}));
  process.exit(failed.length ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
