// Browser E2E for 5min Review reuse on the local Auth/Firestore emulators (synthetic data only).
// 教材から作成: a teacher narrows the approved catalog by chapter / subunit, picks 2 questions at random (different
// 出題形式), previews and delivers; the delivery stores references only. A student answers on a phone and sees
// marks and explanations from the catalog. Results are graded from the catalog key.
// 写真から作成: the photo stays on the device; a typed problem (or a BB SPECTRA export) finds similar questions by
// structure; a problem with no match shows the shortage and leads to 教材から作成.
// Usage (from the repository root):
//   FIREBASE_COMPAT_DIR=/path/to/node_modules/firebase   # firebase@10.14.1, same as index.html
//   firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/e2e/review-reuse.e2e.cjs"
const fs = require("node:fs"), path = require("node:path"), http = require("node:http");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const SDK = process.env.FIREBASE_COMPAT_DIR;
const OUT = process.env.E2E_OUT || path.join(ROOT, "docs", "e2e-review-reuse");
const PROJECT = "demo-math-practice";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const ORIGIN = "http://127.0.0.1:8125";
if (!SDK) throw new Error("FIREBASE_COMPAT_DIR is required");
fs.mkdirSync(OUT, {recursive: true});

const checks = [];
function check(label, ok, detail) {
  checks.push({label, ok: Boolean(ok), ...(detail === undefined ? {} : {detail})});
  console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail));
}

const v = x => typeof x === "boolean" ? {booleanValue: x} : typeof x === "number" ? {integerValue: String(x)}
  : Array.isArray(x) ? {arrayValue: {values: x.map(v)}}
  : typeof x === "object" ? {mapValue: {fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)]))}} : {stringValue: x};
async function rest(method, doc, row) {
  const res = await fetch(`${FS}/${doc}`, {method, headers: {"Content-Type": "application/json", Authorization: "Bearer owner"},
    body: row ? JSON.stringify({fields: Object.fromEntries(Object.entries(row).map(([k, x]) => [k, v(x)]))}) : undefined});
  if (!res.ok) throw new Error(`${method} ${doc} ${res.status}`);
  return res.json();
}
const seed = (doc, row) => rest("PATCH", doc, row);
async function list(collection) {
  const res = await fetch(`${FS}/${collection}?pageSize=300`, {headers: {Authorization: "Bearer owner"}});
  return (await res.json()).documents || [];
}

const DEMO_CONFIG = `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"demo",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};`;
const TYPES = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"};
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
    server.listen(8125, "127.0.0.1", () => resolve(server));
  });
}

async function openPage(browser, viewport, label) {
  const context = await browser.newContext({viewport, deviceScaleFactor: 1, isMobile: viewport.width < 600, hasTouch: viewport.width < 900});
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("dialog", d => d.accept());
  await page.route("https://www.gstatic.com/firebasejs/10.14.1/*", route => route.fulfill({
    contentType: "text/javascript", body: fs.readFileSync(path.join(SDK, path.basename(new URL(route.request().url()).pathname)))}));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({contentType: "text/css", body: ""}));
  await page.goto(`${ORIGIN}/index.html?emulator=1`);
  await page.waitForFunction(() => window.mathPracticeFirebase?.auth);
  const uid = await page.evaluate(async label => {
    const {auth} = window.mathPracticeFirebase;
    const token = JSON.stringify({sub: label + "-" + crypto.randomUUID(), email: label + "-" + crypto.randomUUID().slice(0, 8) + "@example.invalid", email_verified: true});
    return (await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token))).user.uid;
  }, label);
  await countOps(page);
  return {page, context, errors, uid};
}
// Client-side count of Firestore operations: documents read and writes to the studio collections.
function countOps(page) {
  return page.evaluate(() => {
    const ops = window.__ops = {docsRead: 0, writes: 0, submissions: 0};
    const D = firebase.firestore.DocumentReference.prototype, Q = firebase.firestore.Query.prototype, W = firebase.firestore.WriteBatch.prototype;
    window.__fly = 0;
    const track = p => { window.__fly++; const done = () => { window.__fly--; }; p.then(done, done); return p; };
    const get = D.get, set = D.set, update = D.update, query = Q.get, commit = W.commit;
    D.get = function (...a) { ops.docsRead++; return track(get.apply(this, a)); };
    D.set = function (...a) { ops.writes++; if (this.path.startsWith("mpReviewSubmissions/")) ops.submissions++; return set.apply(this, a); };
    D.update = function (...a) { ops.writes++; return update.apply(this, a); };
    W.commit = function (...a) { ops.writes++; return commit.apply(this, a); };
    Q.get = function (...a) { return track(query.apply(this, a).then(x => { ops.docsRead += Math.max(1, x.size); return x; })); };
  });
}
const ops = page => page.evaluate(() => ({...window.__ops}));
const resetOps = page => page.evaluate(() => { for (const k in window.__ops) window.__ops[k] = 0; });
// The home screen's own requests have finished (nothing in flight for a second), so they are not counted below.
const quiet = async page => { for (let n = 0; n < 5;) { await page.waitForTimeout(200); n = await page.evaluate(() => window.__fly) ? 0 : n + 1; } };
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const shot = (page, name) => page.screenshot({path: path.join(OUT, name + ".png"), fullPage: false});


// ---- Synthetic approved release, published with the real trusted-environment script ------------------
const MATERIAL = "e2e-reuse-m2", SUBJECT = "数学Ⅱ", CHAPTER = "合成章";
const UNIT_A = "剰余の定理と因数定理", UNIT_B = "対数の性質";
const {buildRelease, writeRelease} = require("../../question-bank-build.cjs");
const {approval} = require("../fixtures/synthetic-bank.cjs");
const FAMILIES = [
  [UNIT_A, "FA", k => `合成問題：整式 $x^3+${k}x^2+ax+2$ が $x-1$ で割り切れるとき、定数 $a$ の値を求めよ。`, "因数定理より $P(1)=0$"],
  [UNIT_A, "FB", k => `合成問題：整式 $P(x)$ を $x-${k}$ で割った余りが $3$ のとき、$P(${k})$ の値を求めよ。`, "剰余の定理"],
  [UNIT_B, "LA", k => `合成問題：対数 log_2 ${2 ** (k + 1)} の値を求めよ。`, "対数の定義"],
  [UNIT_B, "LB", k => `合成問題：対数の式 log_3 x = ${k} を満たす $x$ の値を求めよ。`, "対数の定義から指数に直す"],
];
function publishBank() {
  const rows = [], ledger = [], units = [];
  for (const unit of [UNIT_A, UNIT_B]) units.push([SUBJECT, MATERIAL, CHAPTER, "合成節", unit]);
  for (const [unit, family, text, explanation] of FAMILIES) for (let k = 1; k <= 2; k++) {
    const row = {id: `e2e-${family}-${k}`, originalId: `orig-${family}`, problemNumber: `${family}-${k}`, kind: "類題",
      subject: SUBJECT, materialId: MATERIAL, chapter: CHAPTER, section: "合成節", subunit: unit, mathFormat: "texlite1",
      text: text(k), choices: [String(10 + k), String(20 + k), String(30 + k), String(40 + k)], answer: 0,
      explanation: `合成解説：${explanation}`, published: false};
    rows.push(row); ledger.push(approval(row));
  }
  const release = buildRelease(rows, ledger, units, "e2e-reuse-1");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "mp-reuse-")) + "/release";
  writeRelease(release, dir);
  fs.writeFileSync(dir + ".report.json", JSON.stringify(release.report));
  const env = {...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"};
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  const out = require("node:child_process").execFileSync(process.execPath, [path.join(ROOT, "scripts", "publish-bank.cjs"),
    "--project", PROJECT, "--dir", dir, "--report", dir + ".report.json", "--apply"], {env, encoding: "utf8"});
  return /Published release e2e-reuse-1/.test(out);
}
const familyOf = id => id.split("-")[1];

const CLASS = "2026-e2e-reuse";
// A tiny PNG (1x1) standing in for a photo of a problem.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function teacherHome(t, classIds = [CLASS]) {
  await seed(`mpAccess/${t.uid}`, {role: "teacher", status: "approved", classIds});
  await t.page.click("[data-role=teacher]");
  await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
  await t.page.waitForSelector("#teacher-groups .group-card");
}
async function waitInfo(page) {
  await page.waitForFunction(() => /条件に合う問題/.test(document.querySelector(".rv-pane")?.textContent || ""));
}

async function main() {
  const server = await serve();
  const browser = await chromium.launch();
  const uploads = [];
  try {
    await seed(`mpClasses/${CLASS}`, {name: "E2E 再利用 2年1組", schoolYear: 2026, active: true});
    await seed(`mathPracticeMaterials/${MATERIAL}`, {title: "E2E 合成教材（数学Ⅱ）", unit: "数学2", subject: SUBJECT, chapter: CHAPTER, published: true});
    check("catalog: synthetic release published", publishBank());

    // ---- Teacher (PC): 教材から作成 ---------------------------------------------------------------------
    const t = await openPage(browser, {width: 1280, height: 900}, "teacher");
    t.page.on("request", r => { if (r.method() !== "GET" && (r.postData() || "").length > 20000) uploads.push(r.url()); });
    await teacherHome(t);
    check("entry: 写真から作成 and 教材から作成 on the 5min Review card",
      (await t.page.locator("[data-action=review] [data-review-tab=photo]").count()) === 1 && (await t.page.locator("[data-action=review] [data-review-tab=bank]").count()) === 1);
    await quiet(t.page);
    await resetOps(t.page);
    await t.page.click("[data-review-tab=bank]");
    await waitInfo(t.page);
    const pane = t.page.locator(".rv-pane");
    check("bank: the material and its 8 questions are listed from the catalog", /全 8問/.test(await pane.textContent()));
    const openOps = await ops(t.page);
    check("bank: opening reads at most the catalog root, subject and material pages", openOps.writes === 0 && openOps.docsRead <= 4, openOps);
    check("bank: default 2 questions / 5 minutes", await pane.getByLabel("問題数").inputValue() === "2" && await pane.getByLabel("制限時間（分）").inputValue() === "5");
    await pane.getByLabel("章").selectOption(CHAPTER); await waitInfo(t.page);
    await pane.getByLabel("節").selectOption("合成節"); await waitInfo(t.page);
    await pane.getByLabel("小単元").selectOption(UNIT_A); await waitInfo(t.page);
    check("bank: subunit filter narrows to 4 questions", /条件に合う問題 4問/.test(await pane.textContent()));
    const familySel = pane.getByLabel("出題形式");
    check("bank: 出題形式 filter lists the 2 families of the subunit", (await familySel.locator("option").count()) === 3);
    await pane.getByLabel("小単元").selectOption(""); await waitInfo(t.page);
    await resetOps(t.page);
    await pane.locator("button:text-is('ランダムに選ぶ')").click();
    await t.page.waitForFunction(() => document.querySelectorAll(".rv-tray-row").length === 2);
    const randomOps = await ops(t.page);
    check("bank: random pick reads only the needed unit files (and the class's recent deliveries)", randomOps.writes === 0 && randomOps.docsRead <= 4, randomOps);
    const trayIds = await t.page.evaluate(() => window.MathPracticeReviewStudio._state.T.tray.map(q => q.id));
    check("bank: random pick takes 2 different 出題形式", trayIds.length === 2 && familyOf(trayIds[0]) !== familyOf(trayIds[1]), trayIds);
    check("bank: picked questions shown with text and choices", (await pane.locator(".rv-cand.is-picked").count()) === 2
      && /合成問題/.test(await pane.locator(".rv-cand").first().textContent()));
    const paneText = await pane.textContent();
    check("bank: no stray placeholder text", !/null|undefined|NaN/.test(paneText), (paneText.match(/.{0,40}(null|undefined|NaN).{0,40}/) || [""])[0]);
    await shot(t.page, "teacher-bank-pc");
    // Swap one question by hand: remove, browse, choose.
    await pane.locator(".rv-tray-row button").first().click();
    check("bank: removing a question frees the slot", (await t.page.locator(".rv-tray-row").count()) === 1 && await pane.locator("button:text-is('配信する')").isDisabled());
    await pane.locator("button:text-is('問題を見て選ぶ')").click();
    await t.page.waitForFunction(() => document.querySelectorAll(".rv-cand").length === 5);
    const free = pane.locator(".rv-cand:not(.is-picked)").first();
    await free.locator("button:text-is('選ぶ')").click();
    check("bank: choosing by hand fills the tray", (await t.page.locator(".rv-tray-row").count()) === 2 && !(await pane.locator("button:text-is('配信する')").isDisabled()));
    // Preview: the student screen, no writes.
    await resetOps(t.page);
    await pane.locator("button:text-is('生徒画面でプレビュー')").click();
    const dlg = t.page.locator("dialog.rv-run");
    await dlg.waitFor();
    check("preview: 2 questions with 4 choices each", (await dlg.locator(".rv-question").count()) === 2 && (await dlg.locator(".rv-choice").count()) === 8);
    await dlg.locator(".rv-question").nth(0).locator(".rv-choice input").first().check();
    await dlg.locator("button:text-is('提出して答え合わせ')").click();
    await dlg.locator(".rv-results").waitFor();
    check("preview: graded with the catalog answers (1 of 2)", /正解 1 \/ 2/.test(await dlg.locator(".rv-score").textContent()));
    check("preview: catalog explanations shown", /合成解説/.test(await dlg.textContent()));
    check("preview: no Firestore write", (await ops(t.page)).writes === 0, await ops(t.page));
    await dlg.locator("button:text-is('閉じる')").click();
    const chosenIds = await t.page.evaluate(() => window.MathPracticeReviewStudio._state.T.tray.map(q => q.id));
    await resetOps(t.page);
    await pane.locator("button:text-is('配信する')").click();
    await t.page.waitForSelector(".rv-delivery");
    check("deliver: one write", (await ops(t.page)).writes === 1, await ops(t.page));
    check("deliver: listed as a catalog delivery", /登録教材・2問・5分/.test(await t.page.locator(".rv-delivery").first().textContent()));
    const [review] = await list(`mpClasses/${CLASS}/reviews`);
    const stored = JSON.stringify(review.fields);
    check("deliver: references only (no text, choices, answers or explanations)", !/合成問題|合成解説|"answer"|"choices"|"questions"/.test(stored)
      && review.fields.source.stringValue === "bank" && review.fields.refs.arrayValue.values.length === 2, stored.slice(0, 300));
    check("deliver: references keep the chosen order", JSON.stringify(review.fields.refs.arrayValue.values.map(v => v.mapValue.fields.q.stringValue)) === JSON.stringify(chosenIds));
    check("deliver: no answer key document", (await list(`mpClasses/${CLASS}/reviewKeys`)).length === 0);

    // ---- Student on a phone ----------------------------------------------------------------------------
    const s = await openPage(browser, {width: 390, height: 844}, "student-phone");
    await seed(`mpAccess/${s.uid}`, {role: "student", status: "approved", name: "合成 生徒A", classId: CLASS, number: 5});
    await s.page.click("[data-role=student]");
    await s.page.waitForSelector("#student-view:not(.hidden)");
    const card = s.page.locator("#student-review-card");
    await s.page.waitForFunction(() => /挑戦する/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    check("student: the catalog delivery is on the menu", /2問・5分/.test(await card.textContent()));
    await resetOps(s.page);
    await card.locator(".primary-button").click();
    const run = s.page.locator("dialog.rv-run");
    await run.waitFor();
    check("student: questions loaded from the catalog", (await run.locator(".rv-question").count()) === 2 && /合成問題/.test(await run.textContent()));
    check("student: phone layout has no horizontal overflow", await run.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
    await run.locator(".rv-question").nth(0).locator(".rv-choice input").nth(0).check();
    await run.locator(".rv-question").nth(1).locator(".rv-choice input").nth(1).check();
    await shot(s.page, "student-bank-attempt-phone");
    await run.locator("button:text-is('提出して答え合わせ')").click();
    await run.locator(".rv-results").waitFor();
    check("student: marks right after submitting (1 of 2)", /正解 1 \/ 2/.test(await run.locator(".rv-score").textContent()));
    check("student: explanations from the catalog", (await run.locator(".rv-solution").count()) === 2 && /合成解説/.test(await run.textContent()));
    check("student: no stray placeholder text", !/null|undefined|NaN/.test(await run.textContent()));
    const sOps = await ops(s.page);
    check("student: one submission write (+1 learning-record write); reads limited to the unit files", sOps.submissions === 1 && sOps.writes <= 2 && sOps.docsRead <= 3, sOps);
    const attemptsOf = async () => (await list("mathPracticeAttempts")).filter(d => d.fields.uid?.stringValue === s.uid);
    let rec = [];
    for (let i = 0; i < 20 && !rec.length; i++) { rec = await attemptsOf(); if (!rec.length) await new Promise(r => setTimeout(r, 300)); }
    const answersOf = d => (d.fields.answers?.arrayValue?.values || []).map(v => Object.fromEntries(Object.entries(v.mapValue.fields).map(([k, x]) => [k, Object.values(x)[0]])));
    const recRows = rec.flatMap(answersOf);
    check("history: answers saved as one learning record (practiceMode review5)", rec.length === 1 && recRows.length === 2
      && recRows.every(r => r.practiceMode === "review5" && r.reviewKey === "rv:" + review.name.split("/").pop()), recRows);
    check("history: the wrong answer is recorded as wrong (feeds 苦手克服)", recRows.filter(r => r.correct === false).length === 1 && recRows.filter(r => r.correct === true).length === 1);
    check("history: no question text or answers copied", !JSON.stringify(rec).includes("合成問題") && !JSON.stringify(rec).includes("合成解説"));
    await shot(s.page, "student-bank-result-phone");
    await run.locator("button:text-is('閉じる')").click();
    await s.page.reload();
    await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
    await s.page.click("[data-role=student]");
    await s.page.waitForFunction(() => /結果を見る/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    await card.locator(".primary-button").click();
    await s.page.locator("dialog.rv-run .rv-results").waitFor();
    check("student: result restored after reload", /正解 1 \/ 2/.test(await s.page.locator("dialog.rv-run .rv-score").textContent()));
    await s.page.locator("dialog.rv-run button:text-is('閉じる')").click();
    check("history: no duplicate record after reload and reopening", (await attemptsOf()).flatMap(answersOf).length === 2);

    // ---- Teacher results ---------------------------------------------------------------------------------
    await t.page.locator(".rv-delivery button:text-is('結果を見る')").first().click();
    await t.page.locator(".rv-detail .rv-table").waitFor();
    const detail = await t.page.locator(".rv-detail").textContent();
    check("results: graded from the catalog key", /提出 1人/.test(detail) && /100%/.test(detail) && /0%/.test(detail), detail.slice(0, 200));
    check("results: student row by seat", /^5/.test(await t.page.locator(".rv-table tbody tr").first().textContent()));

    // ---- Teacher (PC): 写真から作成 ---------------------------------------------------------------------
    await t.page.click(".rv-tabs button:text-is('写真・データから作成')");
    await resetOps(t.page);
    await pane.getByLabel("問題の写真を撮る・選ぶ").setInputFiles({name: "photo.png", mimeType: "image/png", buffer: PNG});
    await t.page.locator(".rv-photo img").waitFor();
    check("photo: shown on this device only (blob URL)", /^blob:/.test(await t.page.locator(".rv-photo img").getAttribute("src")));
    await pane.getByLabel("問題文（主要な部分）").fill("整式 x^3+2x^2-5x+k が x-1 で割り切れるように k を定めよ。");
    await pane.locator("button:text-is('似た問題を探す')").click();
    await t.page.waitForFunction(() => document.querySelectorAll(".rv-cand").length > 0);
    const cands = await pane.locator(".rv-cand").count();
    check("photo: 1-5 candidates, one per 出題形式", cands >= 1 && cands <= 4, cands);
    const top = await pane.locator(".rv-cand").first().textContent();
    check("photo: the factor-theorem family ranks first, with the shared method", /FA-/.test(top) && /因数定理/.test(top), top.slice(0, 160));
    check("photo: same-family count shown", /同じ形式 2問/.test(top));
    await pane.locator(".rv-cand").first().locator("button:text-is('選ぶ')").click();
    check("photo: a candidate goes to the tray", (await t.page.locator(".rv-tray-row").count()) === 1);
    const photoOps = await ops(t.page);
    check("photo: no writes and no upload of the image", photoOps.writes === 0 && uploads.length === 0, {photoOps, uploads});
    await shot(t.page, "teacher-photo-pc");
    // BB SPECTRA export: text and hints only.
    const spectra = {problems: [{label: "1(1)", problem_id: "p1", problem_text: ["合成：log_2 32 の値を求めよ。"], conditions: [], explanations: ["対数の定義"],
      classification_candidates: [{course: "数学Ⅱ"}]}]};
    await pane.getByLabel("BB SPECTRA の解析結果（JSON）").setInputFiles({name: "spectra.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(spectra))});
    await t.page.waitForFunction(() => /log_2 32/.test(document.querySelector(".rv-pane textarea")?.value || ""));
    check("photo: a BB SPECTRA export fills the problem text", /1問を読み取りました/.test(await pane.textContent()));
    await pane.locator("button:text-is('似た問題を探す')").click();
    await t.page.waitForFunction(() => /LA-/.test(document.querySelector(".rv-cand")?.textContent || ""));
    check("photo: the SPECTRA problem finds the log family", /対数/.test(await pane.locator(".rv-cand").first().textContent()));
    // BB SPECTRA's photo search: candidates by question ID. Every one is confirmed next to the photo before it can be chosen.
    const sha = require("node:crypto").createHash("sha256").update(PNG).digest("hex"), trayRows = () => t.page.locator(".rv-tray-row").count(), had = await trayRows();
    const search = {schema: "bb/review-candidates/v1", photo: sha, confidence: "high", reasons: [], read: "合成 [unreadable] log", candidates: [
      {id: "e2e-LB-1", subject: SUBJECT, material: MATERIAL, score: 0.91, numbers: 1}, {id: "e2e-LA-2", subject: SUBJECT, material: MATERIAL, score: 0.6, numbers: 0.5}, {id: "e2e-not-published", subject: SUBJECT, material: MATERIAL, score: 0.5, numbers: 0.5}]};
    const choosePhoto = buffer => pane.getByLabel("問題の写真を撮る・選ぶ").setInputFiles({name: "photo.png", mimeType: "image/png", buffer});
    const load = async x => pane.getByLabel("BB SPECTRA の解析結果（JSON）").setInputFiles({name: "x.review.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(x))});
    const found = t.page.locator(".rv-found"), pick = n => found.locator(".rv-cand").nth(n).locator(".rv-cand-head button");
    await resetOps(t.page);
    await choosePhoto(PNG); await load(search); await found.locator(".rv-cand").nth(1).waitFor();
    check("photo search: ranked candidates from the approved catalog, unpublished ones left out", (await found.locator(".rv-cand").count()) === 2 && /LB-1/.test(await found.locator(".rv-cand").first().textContent()) && /1問は、公開中の教材にない/.test(await found.textContent()));
    check("photo search: no candidate can be chosen before it was compared with the photo", await pick(0).isDisabled() && await pick(1).isDisabled());
    check("photo search: differing numbers are named", /数値の違いあり/.test(await found.locator(".rv-cand").nth(1).textContent()));
    await found.locator(".rv-look input").first().check();
    await pick(0).click();
    check("photo search: a confirmed candidate goes to the tray", (await trayRows()) === had + 1);
    await shot(t.page, "teacher-photo-search-pc");
    await choosePhoto(Buffer.concat([PNG, Buffer.from([0])]));
    check("photo search: another photo clears the candidates", (await found.locator(".rv-cand").count()) === 0);
    await load({...search, confidence: "low", reasons: ["読めない部分が多い"]}); await found.locator(".rv-cand").first().waitFor();
    check("photo search: a result of another photo and a low confidence are said clearly", /別のもの/.test(await found.locator(".rv-warn").first().textContent()) && /確かな候補がありません/.test(await found.textContent()) && /読めない部分/.test(await found.textContent()));
    await choosePhoto(PNG); await found.locator(".rv-cand").first().waitFor();
    check("photo search: the same photo is not searched twice on this device", /検索済み/.test(await pane.textContent()));
    check("photo search: neither text nor photo is kept", await t.page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith("mp-review-photos:")); return Boolean(k) && !/合成|blob|base64/.test(localStorage.getItem(k)); }));
    check("photo search: nothing written, nothing uploaded", (await ops(t.page)).writes === 0 && uploads.length === 0);
    await load({...search, photo: "broken"}); await t.page.waitForFunction(() => /壊れて/.test(document.querySelector(".rv-pane")?.textContent || ""));
    check("photo search: a damaged file is refused", true);
    // No similar question: the shortage is shown and leads to 教材から作成.
    await pane.getByLabel("問題文（主要な部分）").fill("ベクトル a と b の内積を求めよ。");
    await pane.locator("button:text-is('似た問題を探す')").click();
    await t.page.locator(".rv-pane .rv-warn").first().waitFor();
    check("photo: shortage explained", /十分に見つかりません/.test(await pane.locator(".rv-warn").first().textContent()));
    const quantum = pane.locator("details.rv-quantum");
    check("P2: the BB QUANTUM request panel opens when candidates are short", await quantum.evaluate(d => d.open));
    await quantum.getByLabel("正答").fill("12");
    await quantum.locator("button:text-is('依頼ファイルを保存')").click();
    check("P2: 数学Ⅱ requests are refused with the reason (QUANTUM intake takes 数学A)", /数学A/.test(await quantum.locator(".rv-status").textContent()));
    check("P2: nothing written to Firestore", (await ops(t.page)).writes === 0);
    await pane.locator(".rv-warn button").first().click();
    await waitInfo(t.page);
    check("photo: shortage leads to 教材から作成 with a unit chosen", await t.page.locator(".rv-tabs button[aria-selected=true]").textContent() === "教材から作成"
      && /条件に合う問題 4問/.test(await pane.textContent()));

    // ---- Teacher on a phone ------------------------------------------------------------------------------
    const tp = await openPage(browser, {width: 390, height: 844}, "teacher-phone");
    await teacherHome(tp);
    await tp.page.click("[data-review-tab=bank]");
    await waitInfo(tp.page);
    await tp.page.locator(".rv-pane button:text-is('ランダムに選ぶ')").click();
    await tp.page.waitForFunction(() => document.querySelectorAll(".rv-tray-row").length === 2);
    check("phone: 教材から作成 has no horizontal overflow", await noOverflow(tp.page));
    await shot(tp.page, "teacher-bank-phone");
    await tp.page.click(".rv-tabs button:text-is('写真・データから作成')");
    await tp.page.getByLabel("問題文（主要な部分）").waitFor();
    check("phone: 写真から作成 has no horizontal overflow", await noOverflow(tp.page));
    check("phone: camera input offered", await tp.page.getByLabel("問題の写真を撮る・選ぶ").getAttribute("capture") === "environment");
    await shot(tp.page, "teacher-photo-phone");

    for (const [name, x] of [["teacher", t], ["student-phone", s], ["teacher-phone", tp]]) check(`${name}: no page errors`, x.errors.length === 0, x.errors);
  } finally {
    await browser.close();
    server.close();
  }
  const passed = checks.filter(c => c.ok).length;
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({date: new Date().toISOString().slice(0, 10), passed, total: checks.length, checks}, null, 2) + "\n");
  console.log(JSON.stringify({reviewReuseE2E: checks.length, passed}));
  if (passed !== checks.length) process.exit(1);
}
main().catch(error => { console.error(error); process.exit(1); });
