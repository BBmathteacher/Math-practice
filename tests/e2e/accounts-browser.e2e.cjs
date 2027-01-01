const {shellTab} = require("./shell-tab.cjs");
// Browser E2E for the dedicated-project account flow, on the local Auth/Firestore emulators.
// Usage (from the repository root):
//   FIREBASE_COMPAT_DIR=/path/to/node_modules/firebase   # firebase@10.14.1, same as index.html
//   firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/e2e/accounts-browser.e2e.cjs"
// Only synthetic identities (example.invalid) and synthetic questions are used.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const SDK = process.env.FIREBASE_COMPAT_DIR;
const OUT = process.env.E2E_OUT || path.join(ROOT, "docs", "e2e-2026-12-14");
const PROJECT = "demo-math-practice";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const ORIGIN = "http://127.0.0.1:8123";
if (!SDK) throw new Error("FIREBASE_COMPAT_DIR is required");
fs.mkdirSync(OUT, {recursive: true});

const checks = [];
function check(label, ok, detail) {
  checks.push({label, ok: Boolean(ok), ...(detail === undefined ? {} : {detail})});
  if (!ok) console.error("FAIL", label, detail ?? "");
}

// ---- Synthetic approved release, published with the real trusted-environment script ----
const MATERIAL = "e2e-math-a";
const MATH2 = "e2e-math-ii";
const {buildRelease, writeRelease} = require("../../question-bank-build.cjs");
const {approval} = require("../fixtures/synthetic-bank.cjs");
function publishBank() {
  const rows = [], ledger = [], units = [];
  for (const [u, subunit] of ["場合の数", "確率の基本性質"].entries()) {
    const key = ["数学A", MATERIAL, "場合の数と確率", "E2E", subunit];
    units.push(key);
    for (let i = 0; i < 6; i++) {
      const row = {id: `e2e-${u}-${i}`, originalId: `orig-${u}-${Math.floor(i / 2)}`, problemNumber: `${u + 1}-${i + 1}`, kind: "類題",
        subject: key[0], materialId: key[1], chapter: key[2], section: key[3], subunit,
        text: `合成問題 ${u + 1}-${i + 1}：2 + ${i} を求めなさい。`, choices: [String(2 + i), "0", "1", String(100 + i)],
        answer: 0, explanation: `2 + ${i} = ${2 + i}`, published: false};
      rows.push(row);
      ledger.push(approval(row));
    }
  }
  const standalone = {id:"e2e-math-ii-standalone",originalId:null,kind:"演習",subject:"数学Ⅱ",
    materialId:MATH2,chapter:"式と証明",section:"式と計算",subunit:"整式の除法",mathFormat:"texlite1",
    text:"合成問題：$x^2$ を $x$ で割りなさい。",choices:["$x$","$x^2$","1","0"],answer:0,
    explanation:String.raw`合成解説：$x^2 = x \times x$ です。`,published:false};
  rows.push(standalone);
  ledger.push(approval(standalone));
  units.push([standalone.subject,MATH2,standalone.chapter,standalone.section,standalone.subunit]);
  // Not approved: must never reach the browser.
  const held = {...rows[0], id: "e2e-held", text: "未承認の合成問題", choices: ["7", "8", "9", "10"]};
  rows.push(held);
  const release = buildRelease(rows, ledger, units, "e2e-1");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "mp-release-")) + "/release";
  writeRelease(release, dir);
  fs.writeFileSync(dir + ".report.json", JSON.stringify(release.report));
  const env = {...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"};
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  const out = require("node:child_process").execFileSync(process.execPath, [path.join(ROOT, "scripts", "publish-bank.cjs"),
    "--project", PROJECT, "--dir", dir, "--report", dir + ".report.json", "--apply"], {env, encoding: "utf8"});
  return {count: release.manifest.count, published: /Published release e2e-1/.test(out)};
}

async function rest(method, doc, fields) {
  const res = await fetch(`${FS}/${doc}`, {method, headers: {"Content-Type": "application/json", Authorization: "Bearer owner"},
    body: fields ? JSON.stringify({fields}) : undefined});
  if (!res.ok) throw new Error(`${method} ${doc} ${res.status}`);
  return res.json();
}
const v = x => typeof x === "boolean" ? {booleanValue: x} : typeof x === "number" ? {integerValue: String(x)}
  : Array.isArray(x) ? {arrayValue: {values: x.map(v)}}
  : typeof x === "object" ? {mapValue: {fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)]))}} : {stringValue: x};
const enc = row => Object.fromEntries(Object.entries(row).map(([k, x]) => [k, v(x)]));
const seed = (doc, row) => rest("PATCH", doc, enc(row));
async function query(collection, field, value) {
  const res = await fetch(`${FS}:runQuery`, {method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer owner"},
    body: JSON.stringify({structuredQuery: {from: [{collectionId: collection}],
      where: {fieldFilter: {field: {fieldPath: field}, op: "EQUAL", value: v(value)}}}})});
  return (await res.json()).filter(r => r.document).map(r => r.document);
}

const DEMO_CONFIG = `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"demo",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};`;
const TYPES = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"};

// A real local server: the page must be a loopback origin to reach the emulators.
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
    server.listen(8123, "127.0.0.1", () => resolve(server));
  });
}

async function openPage(browser, viewport) {
  const context = await browser.newContext({viewport, deviceScaleFactor: 1, isMobile: viewport.width < 600, hasTouch: viewport.width < 900});
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.dialogs = [];
  page.on("dialog", d => { page.dialogs.push(d.message()); if (page.dismissNext) { page.dismissNext = false; d.dismiss(); } else d.accept(); });
  await page.route("https://www.gstatic.com/firebasejs/10.14.1/*", route => route.fulfill({
    contentType: "text/javascript", body: fs.readFileSync(path.join(SDK, path.basename(new URL(route.request().url()).pathname)))}));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({contentType: "text/css", body: ""}));
  await page.goto(`${ORIGIN}/index.html?emulator=1`);
  await page.waitForFunction(() => window.mathPracticeFirebase?.auth);
  await countFirestore(page);
  return {page, context, errors};
}
// Client-side count of Firestore operations (emulator): document reads returned to the app and record writes.
// A document get is billed as one read even when the document is missing; a query as max(1, documents).
function countFirestore(page) {
  return page.evaluate(() => {
    const ops = window.__fsOps = {docGets: 0, queries: 0, docsRead: 0, recordWrites: 0};
    const D = firebase.firestore.DocumentReference.prototype, Q = firebase.firestore.Query.prototype;
    const get = D.get, set = D.set, query = Q.get;
    D.get = function (...a) { ops.docGets++; ops.docsRead++; return get.apply(this, a); };
    D.set = function (...a) { if (this.path.startsWith("mathPracticeAttempts/")) ops.recordWrites++; return set.apply(this, a); };
    Q.get = function (...a) { ops.queries++; return query.apply(this, a).then(x => { ops.docsRead += Math.max(1, x.size); return x; }); };
  });
}
const fsOps = page => page.evaluate(() => ({...window.__fsOps}));
const resetOps = page => page.evaluate(() => { for (const k in window.__fsOps) window.__fsOps[k] = 0; });
const queued = (page, uid) => page.evaluate(uid => {
  const q = JSON.parse(localStorage.getItem("mp-outbox-v1:" + uid) || "null");
  return q ? [...q.batches.flatMap(b => b.answers), ...q.answers].map(a => a.id) : [];
}, uid);
// Per-answer rows on the server for a student (legacy and batched records).
async function serverAnswers(uid) {
  const docs = await query("mathPracticeAttempts", "uid", uid);
  return docs.flatMap(doc => {
    const f = doc.fields, id = doc.name.split("/").pop();
    if (f.v?.integerValue === "2") return f.answers.arrayValue.values.map(a => ({id: a.mapValue.fields.id.stringValue, doc: id,
      n: Number(f.n.integerValue)}));
    return [{id, doc: id, n: 1}];
  });
}
async function answerOne(page) {
  await page.click(".choice-button[data-choice='1']");
  await page.click("#check-answer");
  await page.waitForSelector("#next-question:not(.hidden)");
  return page.locator("#answer-feedback:not(.hidden)").isVisible();
}
const writeChannel = /google\.firestore\.v1\.Firestore\/Write\//;

// Plans A–C on one device: explanation before sending, five answers per record, no reads while answering,
// recovery after a forced close, resend after a network failure, logout with unsent answers.
async function batchChecks(s, uid) {
  const name = "pc";
  const before = (await serverAnswers(uid)).length;
  await startFree(s.page);
  await resetOps(s.page);
  check(`${name}: explanation shown at once, before sending`, await answerOne(s.page));
  check(`${name}: answer kept on the device, not yet sent`, (await queued(s.page, uid)).length === 1
    && (await serverAnswers(uid)).length === before);
  let answered = 1;
  while (answered < 5) {
    await s.page.click("#next-question");
    if (await visible(s.page, "student-view")) break;
    await answerOne(s.page);
    answered++;
  }
  await s.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 20000});
  const after = await serverAnswers(uid), fresh = after.slice(0, 0).concat(after.filter(r => r.n === answered));
  check(`${name}: ${answered} answers stored as one record`, after.length === before + answered && fresh.length >= answered,
    {before, after: after.length, answered});
  const ops = await fsOps(s.page);
  check(`${name}: no Firestore read while answering, one write per ${answered} answers`, ops.docsRead === 0 && ops.recordWrites === 1, ops);
  await s.page.click("#back-to-student").catch(() => {});
  await s.page.waitForSelector("#student-view:not(.hidden)");

  // Forced close: two answers stay on the device (writes blocked, then the tab is closed) and are sent at the next start.
  await startFree(s.page);
  await s.page.route(writeChannel, route => route.abort());
  await answerOne(s.page); await s.page.click("#next-question"); await answerOne(s.page);
  const kept = await queued(s.page, uid);
  check(`${name}: unsent answers stored on the device`, kept.length === 2, kept.length);
  await s.page.close();
  s.page = await s.context.newPage();
  s.page.on("pageerror", e => s.errors.push(String(e)));
  s.page.dialogs = [];
  s.page.on("dialog", d => { s.page.dialogs.push(d.message()); if (s.page.dismissNext) { s.page.dismissNext = false; d.dismiss(); } else d.accept(); });
  await s.page.route("https://www.gstatic.com/firebasejs/10.14.1/*", route => route.fulfill({
    contentType: "text/javascript", body: fs.readFileSync(path.join(SDK, path.basename(new URL(route.request().url()).pathname)))}));
  await s.page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({contentType: "text/css", body: ""}));
  await s.page.goto(`${ORIGIN}/index.html?emulator=1`);
  await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
  await countFirestore(s.page);
  check(`${name}: unsent answers survive closing the tab`, (await queued(s.page, uid)).length === 2);
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  try {
    await s.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 20000});
  } catch (cause) {
    const remaining = (await queued(s.page, uid)).length;
    const saved = (await serverAnswers(uid)).filter(row => kept.includes(row.id)).length;
    throw new Error(`Answer recovery did not report completion: ${saved}/${kept.length} on server, ${remaining} queued, status: ${await s.page.locator("#save-status").textContent()}`, {cause});
  }
  const restored = await serverAnswers(uid);
  check(`${name}: answers from the closed tab sent once at the next start`,
    kept.every(id => restored.filter(r => r.id === id).length === 1) && (await queued(s.page, uid)).length === 0);

  // Network failure: the answer stays queued with a notice, and is sent once the connection is back.
  await startFree(s.page);
  await s.page.route(writeChannel, route => route.abort());
  await answerOne(s.page);
  const offlineId = (await queued(s.page, uid))[0];
  await s.page.click("#back-to-student");
  await s.page.waitForFunction(() => /通信できません/.test(document.getElementById("save-status").textContent), null, {timeout: 40000});
  check(`${name}: failed send reported, answer kept`, (await queued(s.page, uid)).includes(offlineId)
    && /未送信 1問/.test(await s.page.locator("#save-status").textContent()));
  check(`${name}: unsent answer marked in history`, /未送信/.test(await s.page.locator("#student-history").textContent()));

  // Logout with an unsent answer asks first; declining keeps the student signed in.
  s.page.dismissNext = true;
  await s.page.click("#auth-logout");
  await s.page.waitForFunction(() => true, null, {timeout: 100});
  await s.page.waitForTimeout(500);
  for (let i = 0; i < 80 && !s.page.dialogs.some(m => /保存されていない学習記録/.test(m)); i++) await s.page.waitForTimeout(500);
  check(`${name}: logout warns about unsent answers`, s.page.dialogs.some(m => /保存されていない学習記録が 1 問/.test(m)), s.page.dialogs);
  check(`${name}: declining keeps the student signed in`, await visible(s.page, "student-view"));
  await s.page.unroute(writeChannel);
  await s.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await s.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 40000});
  const resent = await serverAnswers(uid);
  check(`${name}: resent after reconnecting, stored once`, resent.filter(r => r.id === offlineId).length === 1);
}

async function signIn(page, label) {
  return page.evaluate(async label => {
    const {auth} = window.mathPracticeFirebase;
    const token = JSON.stringify({sub: label + "-" + crypto.randomUUID(), email: label + "-" + crypto.randomUUID().slice(0, 8) + "@example.invalid", email_verified: true});
    const credential = await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token));
    return credential.user.uid;
  }, label);
}
const bankStats = page => page.evaluate(() => ({...(window.mathPracticeBankStats || {})}));
const unitReads = async page => (await bankStats(page)).mpUnits || 0;
const authText = page => page.locator("#auth-error").textContent();
const visible = (page, id) => page.locator("#" + id).isVisible();

// Free practice: 「教材を選ぶ」 → subject / chapter / units → 演習開始 (the material list itself is hidden by design).
async function startFree(page) {
  await shellTab(page, "student", "学ぶ");
  const panel = page.locator("#student-free-settings");
  if (await panel.isHidden()) await page.locator(".student-mode:has(h3:text-is('フリー演習')) button").click();
  await panel.locator('[data-f="subject"]').selectOption("数学A");
  await panel.locator('[data-f="chapter"]').selectOption("場合の数と確率");
  const boxes = panel.locator('[data-f="units"] input');
  await boxes.first().waitFor();
  await panel.getByText(/^対象 [1-9]\d*問$/).waitFor();
  await page.waitForFunction(() => {
    const start = document.querySelector('#student-free-settings [data-f="start"]');
    return start?.textContent === "演習開始" && Date.now()-Number(start.dataset.relabelled || 0)>=600;
  });
  // The number of unit files fetched is checked exactly below.
  // One 小単元 only: clear the whole chapter, open the first 節, tick its first 小単元.
  await panel.locator('[data-level="chapter"]').check();
  await panel.locator('[data-level="chapter"]').uncheck();
  const section = panel.locator('.range-sections > li').first(), open = section.locator('> .range-row .range-toggle');
  if (await open.getAttribute("aria-expanded") === "false") await open.click();
  await section.locator('input[data-level="unit"]').first().check();
  await panel.locator('[data-f="start"]').click();
  await page.waitForSelector("#practice-view:not(.hidden) .choice-button");
}
async function run(browser, name, viewport, classId) {
  await seed(`mpClasses/${classId}`, {name: "E2E " + name, schoolYear: 2026, active: true});
  const t = await openPage(browser, viewport);
  const teacherUid = await signIn(t.page, "teacher");
  await seed(`mpAccess/${teacherUid}`, {role: "teacher", status: "approved", classIds: [classId]});

  // The class code the teacher shows on the screen (letters without look-alikes).
  const code = {pc: "PCPC22", tablet: "TBTB22", phone: "PHPH22"}[name];
  await seed(`mpClassCodes/${code}`, {classId, active: true, createdBy: teacherUid});
  const applyWith = async (page, who, number, typed = code) => {
    await page.waitForSelector("#apply-dialog input[name=code]");
    await page.fill("#apply-dialog input[name=code]", "");
    await page.type("#apply-dialog input[name=code]", typed.toLowerCase());
    await page.waitForFunction(() => /クラス：/.test(document.querySelector("#apply-dialog .join-class")?.textContent || ""));
    await page.fill("#apply-dialog input[name=name]", who);
    await page.fill("#apply-dialog input[name=number]", String(number));
    await page.click("#apply-dialog button[type=submit]");
  };

  // Student applies with the class code.
  const s = await openPage(browser, viewport);
  const studentUid = await signIn(s.page, "student");
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#apply-dialog input[name=code]");
  check(`${name}: Google sign-in alone opens application`, await s.page.locator("#apply-dialog").isVisible());
  // An unknown code names no class and cannot be sent.
  await s.page.type("#apply-dialog input[name=code]", "zzzz99");
  await s.page.waitForFunction(() => /見つかりません/.test(document.querySelector("#apply-dialog .join-class")?.textContent || ""));
  check(`${name}: unknown class code names no class`, true);
  await s.page.screenshot({path: path.join(OUT, `${name}-application.png`)});
  const started = Date.now();
  await applyWith(s.page, "合成 生徒" + name, 7);
  await s.page.waitForFunction(() => /自動で始まります/.test(document.getElementById("auth-error").textContent));
  check(`${name}: application is pending and says it starts on approval`, /7番/.test(await authText(s.page)));
  check(`${name}: application takes seconds, not minutes`, Date.now() - started < 30000, Date.now() - started);
  check(`${name}: pending student not in student view`, !(await visible(s.page, "student-view")));
  check(`${name}: no question bodies read before approval`, (await unitReads(s.page)) === 0);

  // Duplicate seat, then the same student corrects the number.
  const d = await openPage(browser, viewport);
  await signIn(d.page, "duplicate");
  await d.page.click("[data-role=student]");
  await applyWith(d.page, "合成 重複", 7);
  await d.page.waitForFunction(() => /すでに申請/.test(document.querySelector("#apply-dialog [role=alert]")?.textContent || ""));
  check(`${name}: duplicate class and number refused`, true);
  // A 4-digit attendance number (grade, class, number) is accepted.
  await d.page.fill("#apply-dialog input[name=number]", "2308");
  await d.page.click("#apply-dialog button[type=submit]");
  await d.page.waitForFunction(() => /自動で始まります/.test(document.getElementById("auth-error").textContent));
  check(`${name}: corrected number accepted`, true);

  // Teacher sees the code, the live roster and approves both at once.
  await t.page.click("[data-role=teacher]");
  await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
  await shellTab(t.page, "teacher", "生徒"); await t.page.click("#teacher-accounts");
  await t.page.waitForSelector("#account-panel select option[value='" + classId + "']", {state: "attached"});
  await t.page.waitForSelector("#teacher-home-view #account-panel .account-row.is-pending");
  check(`${name}: roster is a genuine horizontal table row`, await t.page.waitForFunction(()=>{
    // The table is drawn again when learning records arrive: look the row up each time, never a replaced one.
    const row=document.querySelector("#account-panel tr.account-row");
    if(!row) return false;
    const cells=[...row.cells].map(c=>c.getBoundingClientRect());
    return getComputedStyle(row).display==="table-row"&&cells[2].left>cells[1].left&&Math.abs(cells[2].top-cells[1].top)<1;
  },null,{timeout:10000}).then(()=>true,()=>false));
  check(`${name}: teacher sees the class code`, (await t.page.locator("#account-panel .join-code").textContent()) === code);
  await t.page.waitForFunction(() => document.querySelectorAll("#account-panel .account-row.is-pending").length === 2);
  check(`${name}: teacher sees applicant name`, (await t.page.locator("#account-panel .account-row").first().textContent()).includes("合成 生徒" + name));
  const counts = await t.page.locator("#account-panel .roster-chips").textContent();
  check(`${name}: roster counts registrations`, /登録 2.*承認待ち 2/.test(counts), counts);
  check(`${name}: 4-digit attendance number listed`, /2308/.test(await t.page.locator("#account-panel .roster-table").textContent()));
  check(`${name}: teacher home shows the group card and key figures`,
    (await t.page.locator("#teacher-groups .group-card").count()) >= 1 && /承認待ち/.test(await t.page.locator("#teacher-kpis").textContent()));
  await t.page.screenshot({path: path.join(OUT, `${name}-teacher-roster.png`), fullPage: false});
  await t.page.click("#account-panel >> button:text-is(\"承認待ちをすべて選択\")");
  await t.page.click("#account-panel >> button:text-is(\"選択した 2人を承認\")");
  await t.page.waitForFunction(() => document.querySelectorAll("#account-panel .account-row.is-pending").length === 0
    && /利用可/.test(document.querySelector("#account-panel .account-row")?.textContent || ""));
  check(`${name}: teacher bulk approval saved`, true);
  // Approval starts the waiting students without any action on their side.
  await s.page.waitForSelector("#student-view:not(.hidden)", {timeout: 15000});
  await d.page.waitForSelector("#student-view:not(.hidden)", {timeout: 15000});
  check(`${name}: approval starts the waiting students`, true);

  check(`${name}: history starts collapsed`, (await s.page.locator(".lesson-history").getAttribute("open")) === null);
  const learnerWeekly=()=>s.page.locator("#student-view .material-card:has(h3:text-is('ウィークリーチャレンジ')) button");


  // 5min Review: the teacher sets the range from the delivered (published) units only.
  await t.page.locator("#teacher-home-view:not(.hidden) [data-back]").first().click();
  await t.page.click("[data-role=teacher]");
  await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
  await shellTab(t.page, "teacher", "配信"); await t.page.locator("#teacher-home-view .material-card:has(h3:text-is('ウィークリーチャレンジ')) button").click();
  const weeklyPreview = t.page.locator("dialog.weekly-setup");
  // Two challenges for the same class: titles, a teacher's comment, separate attempt rules (P1).
  const deliverWeekly = async (title, comment, attempts, secondUnit) => {
    await weeklyPreview.getByRole("button",{name:"新しく配信する"}).click();
    await weeklyPreview.locator("[data-units] input").first().waitFor({state:"attached"});
    await weeklyPreview.locator("[data-title]").fill(title);
    await weeklyPreview.locator("[data-comment]").fill(comment);
    await weeklyPreview.locator("[data-attempts]").selectOption(attempts);
    await weeklyPreview.locator("[data-wrong-limit]").selectOption(attempts==="daily"?"0":"2");
    await weeklyPreview.locator("[data-subject]").selectOption("数学A");
    await weeklyPreview.locator("[data-destinations] input").evaluateAll((inputs,id)=>inputs.forEach(input=>{input.checked=input.value===id;input.dispatchEvent(new Event("change",{bubbles:true}));}),classId);
    await weeklyPreview.locator("[data-units] input").first().check();
    if (secondUnit) {
      await weeklyPreview.locator("[data-preview]").click();
      check(`${name}: Weekly flags a selected range with too few questions`,
        /範囲内は 6問/.test(await weeklyPreview.locator(".weekly-summary").textContent()));
    }
    await weeklyPreview.locator("[data-units] input").nth(1).check();
    await weeklyPreview.locator("[data-preview]").click();
    await weeklyPreview.locator("[data-preview-output] li").first().waitFor();
    if (secondUnit) check(`${name}: Weekly preview shows ten approved questions`, await weeklyPreview.locator("[data-preview-output] li").count() === 10);
    await weeklyPreview.getByRole("button",{name:"選択した授業集団へ配信"}).click();
    await weeklyPreview.getByText("「"+title+"」を1授業集団に配信しました。").waitFor();
  };
  await weeklyPreview.locator(".weekly-tabs").waitFor();
  await deliverWeekly("第1週 確率チャレンジ", "条件をよく読もう。終わったら間違えた問題を解き直そう！", "daily", true);
  await deliverWeekly("期間中1回 復習", "", "once", false);
  await weeklyPreview.locator(".weekly-card h3:text-is('期間中1回 復習')").waitFor();
  check(`${name}: two Weekly challenges run in one class at the same time`,
    await weeklyPreview.locator(".weekly-card .state-配信中").count() === 2);
  await weeklyPreview.locator("[data-close]").click();
  // The 5min Review card opens the studio; range delivery from the approved bank is one step further.
  await shellTab(t.page, "teacher", "配信"); await t.page.locator("#teacher-review-studio").click();
  await t.page.click(".rv-tabs button:text-is('クラス配信')");
  await t.page.click(".rv-pane button:text-is('範囲指定の配信設定')");
  await t.page.selectOption('[data-d="material"]', MATERIAL);
  await t.page.waitForSelector('[data-d="units"] input');
  const offered = await t.page.locator('[data-d="units"] label').allTextContents();
  check(`${name}: teacher 5min Review range lists the published units`, offered.map(x => x.trim()).join("|") === "場合の数（6問）|確率の基本性質（6問）", offered);
  await t.page.locator('[data-d="units"] input[value="確率の基本性質"]').setChecked(false);
  await t.page.locator('[data-d="units"] input[value="場合の数"]').setChecked(true);
  await t.page.fill('[data-d="count"]', "3");
  await t.page.locator('[data-d="enabled"]').setChecked(true);
  await t.page.click('[data-d="save"]');
  await t.page.waitForTimeout(500);
  const material = (await rest("GET", `mathPracticeMaterials/${MATERIAL}`)).fields.dailyChallenge.mapValue.fields;
  check(`${name}: teacher 5min Review range saved`, material.count.integerValue === "3"
    && material.units.arrayValue.values.map(x => x.stringValue).join() === "場合の数", material);

  // A first-time student (no history) takes the 5min Review: timer, explanation, result, records.
  await d.page.reload();
  await d.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
  await d.page.click("[data-role=student]");
  await d.page.waitForSelector("#student-view:not(.hidden)");
  const dailyCard = d.page.locator(".student-mode, article").filter({has: d.page.locator('h3:text-is("授業前5分チャレンジ")')}).first();
  const dailyButton = dailyCard.locator("button").first();
  await d.page.waitForFunction(() => [...document.querySelectorAll("h3")].find(h => h.textContent === "授業前5分チャレンジ")
    ?.closest(".student-mode, article")?.querySelector("button")?.textContent === "チャレンジ開始", null, {timeout: 15000});
  await shellTab(d.page, "student", "学ぶ"); if (await dailyButton.isHidden()) await d.page.locator("details.student-extra > summary").click();
  await dailyButton.click();
  await d.page.waitForSelector("#practice-view:not(.hidden) .choice-button");
  check(`${name}: 5min Review shows the 5-minute clock`, /残り [45]:\d\d/.test(await d.page.locator("#practice-progress + div").textContent()));
  const dailyUnits = [];
  for (let i = 0; i < 3; i++) {
    await d.page.click(".choice-button[data-choice='0']");
    await d.page.click("#check-answer");
    await d.page.waitForSelector("#next-question:not(.hidden)");
    if (i === 0) check(`${name}: 5min Review shows the explanation`, /解説/.test(await d.page.locator("#answer-feedback").textContent()));
    dailyUnits.push(await d.page.evaluate(() => document.getElementById("next-question").textContent));
    await d.page.click("#next-question");
  }
  check(`${name}: 5min Review uses the teacher's count`, dailyUnits.at(-1) === "演習を終了する", dailyUnits);
  await d.page.waitForSelector("dialog.set-result[open]");
  const result = await d.page.locator("dialog.set-result").textContent();
  check(`${name}: 5min Review shows the result at the end`, /3 \/ 3 問正解/.test(result) && /場合の数：3 \/ 3/.test(result), result);
  await d.page.screenshot({path: path.join(OUT, `${name}-daily-result.png`)});
  await d.page.locator("dialog.set-result button").click();
  await d.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 20000});
  const dUid = await d.page.evaluate(() => window.mathPracticeFirebase.auth.currentUser.uid);
  const dRecords = await query("mathPracticeAttempts", "uid", dUid);
  const dModes = dRecords.flatMap(doc => doc.fields.v?.integerValue === "2" ? doc.fields.answers.arrayValue.values.map(a => a.mapValue.fields.practiceMode.stringValue) : [doc.fields.practiceMode.stringValue]);
  check(`${name}: 5min Review answers saved as daily5`, dModes.length === 3 && dModes.every(m => m === "daily5"), dModes);
  check(`${name}: 5min Review once a day per material`, (await dailyButton.textContent()) === "取り組み済み");
  await d.context.close();

  // The teacher tries the student screen: 5min Review and free practice work, nothing is saved.
  // 5min Review is set in the teacher home itself (no detour through the material list).
  check(`${name}: 5min Review set without leaving the teacher home`, await t.page.locator("#teacher-home-view:not(.hidden) #daily-panel").isVisible());
  await t.page.locator("#teacher-home-view:not(.hidden) [data-back]").first().click();
  await t.page.click("[data-role=student]");
  await t.page.waitForSelector("#student-view:not(.hidden)");
  check(`${name}: teacher can open the student screen as a trial`, await t.page.locator("#student-view > .preview-note").isVisible());
  await t.page.waitForFunction(() => [...document.querySelectorAll("h3")].find(h => h.textContent === "授業前5分チャレンジ")
    ?.closest(".student-mode, article")?.querySelector("button")?.textContent === "チャレンジ開始", null, {timeout: 15000});
  const tDaily = t.page.locator(".student-mode, article").filter({has: t.page.locator('h3:text-is("授業前5分チャレンジ")')}).first().locator("button").first();
  await shellTab(t.page, "student", "学ぶ"); if (await tDaily.isHidden()) await t.page.locator("details.student-extra > summary").click();
  await tDaily.click();
  await t.page.waitForSelector("#practice-view:not(.hidden) .choice-button");
  for (let i = 0; i < 3; i++) {
    await t.page.click(".choice-button[data-choice='0']");
    await t.page.click("#check-answer");
    await t.page.waitForSelector("#next-question:not(.hidden)");
    await t.page.click("#next-question");
  }
  await t.page.waitForSelector("dialog.set-result[open]");
  check(`${name}: teacher trial 5min Review shows the result`, /3 \/ 3 問正解/.test(await t.page.locator("dialog.set-result").textContent()));
  await t.page.locator("dialog.set-result button").click();
  await startFree(t.page);
  await t.page.click(".choice-button[data-choice='0']");
  await t.page.click("#check-answer");
  await t.page.waitForSelector("#next-question:not(.hidden)");
  check(`${name}: teacher trial free practice shows the explanation`, /解説/.test(await t.page.locator("#answer-feedback").textContent()));
  await t.page.click("#back-to-student");
  await t.page.waitForSelector("#student-view:not(.hidden)");
  await t.page.waitForTimeout(800);
  check(`${name}: teacher trial saves nothing`, (await query("mathPracticeAttempts", "uid", teacherUid)).length === 0
    && /保存されません/.test(await t.page.locator("#save-status").textContent()));
  await t.page.locator("#student-view [data-back]").first().click();
  await t.page.click("[data-role=teacher]");
  await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
  check(`${name}: teacher returns to the teacher screen`, true);

  if (name === "phone") {
    // The 5-minute limit: time is moved forward in the page; answering stops and the result is shown.
    const late = await openPage(browser, viewport);
    const lateUid = await signIn(late.page, "late");
    await seed(`mpAccess/${lateUid}`, {role: "student", status: "approved", name: "合成 遅刻", classId, number: 30, code});
    await late.page.click("[data-role=student]");
    await late.page.waitForSelector("#student-view:not(.hidden)");
    await late.page.waitForFunction(() => [...document.querySelectorAll("h3")].find(h => h.textContent === "授業前5分チャレンジ")
      ?.closest(".student-mode, article")?.querySelector("button")?.textContent === "チャレンジ開始", null, {timeout: 15000});
    const lateButton = late.page.locator(".student-mode, article").filter({has: late.page.locator('h3:text-is("授業前5分チャレンジ")')}).first().locator("button").first();
    await shellTab(late.page, "student", "学ぶ"); if (await lateButton.isHidden()) await late.page.locator("details.student-extra > summary").click();
    await lateButton.click();
    await late.page.waitForSelector("#practice-view:not(.hidden) .choice-button");
    await late.page.click(".choice-button[data-choice='1']");
    await late.page.click("#check-answer");
    await late.page.waitForSelector("#next-question:not(.hidden)");
    await late.page.click("#next-question");
    await late.page.evaluate(() => { const now = Date.now; Date.now = () => now() + 301000; });
    await late.page.waitForSelector("dialog.set-result[open]", {timeout: 5000});
    const lateResult = await late.page.locator("dialog.set-result").textContent();
    check("phone: 5min Review stops at five minutes and shows the result", /5分経過/.test(lateResult) && /0 \/ 1 問正解/.test(lateResult)
      && await visible(late.page, "student-view"), lateResult);
    await late.page.locator("dialog.set-result button").click();
    await late.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 20000});
    await late.context.close();
  }

  // Past learning (3 days ago, wrong) so spaced repetition and weak-point review become due.
  const past = new Date(Date.now() - 3 * 86400000);
  const pastDate = past.toLocaleDateString("sv-SE", {timeZone: "Asia/Tokyo"});
  for (const questionId of ["e2e-0-1", "e2e-0-2"]) {
    await rest("PATCH", `mathPracticeAttempts/${crypto.randomUUID()}`, {...enc({uid: studentUid, classId, date: pastDate,
      materialId: MATERIAL, materialTitle: "E2E", questionId, subject: "数学A", chapter: "場合の数と確率", section: "E2E",
      subunit: "場合の数", kind: "類題", correct: false, selected: 1, practiceMode: "normal", reviewKey: ""}),
      createdAt: {timestampValue: past.toISOString()}});
  }

  // Student practises. On the next visit no class code is asked.
  await s.page.reload();
  await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
  await countFirestore(s.page);
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  check(`${name}: approved student enters without the class code again`, !(await s.page.locator("#apply-dialog").count()));
  check(`${name}: login read 0 unit files`, (await unitReads(s.page)) === 0, await bankStats(s.page));
  await s.page.screenshot({path: path.join(OUT, `${name}-student-dashboard.png`)});
  await startFree(s.page);
  const firstFetch = await unitReads(s.page);
  check(`${name}: first practice read 1 unit file`, firstFetch === 1, await bankStats(s.page));
  check(`${name}: unapproved question never delivered`, !(await s.page.content()).includes("未承認の合成問題"));
  for (let i = 0; i < 3; i++) {
    await s.page.click(".choice-button[data-choice='1']");
    await s.page.click("#check-answer");
    await s.page.waitForSelector("#next-question:not(.hidden)");
    await s.page.click("#next-question");
    if (await visible(s.page, "student-view")) break;
  }
  await s.page.screenshot({path: path.join(OUT, `${name}-student-practice.png`)});
  await s.page.click("#back-to-student").catch(() => {});
  await s.page.waitForSelector("#student-view:not(.hidden)");
  // Returning home sends the answers of this practice (fewer than five) as one record.
  await s.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 20000});
  const saved = await query("mathPracticeAttempts", "uid", studentUid);
  const answers = await serverAnswers(studentUid);
  check(`${name}: answers saved with class`, answers.length >= 5 && saved.every(doc => doc.fields.classId?.stringValue === classId),
    answers.length);
  await startFree(s.page);
  check(`${name}: same unit re-practice read 0 more`, (await unitReads(s.page)) === firstFetch, await bankStats(s.page));
  // Problem report from the practice screen.
  await s.page.click("button:text-is('⚑ 問題を報告')");
  const report = s.page.locator("dialog[open]:has(h2:text-is('問題を報告する'))");
  await report.locator("input[type=checkbox]").first().check();
  await report.locator("[data-send]").click();
  await report.locator("[data-status]:text('報告しました')").waitFor();
  const reports = await query("mathPracticeReports", "uid", studentUid);
  check(`${name}: problem report saved`, reports.length === 1, reports.length);
  await report.locator("[data-close]").click();
  await s.page.click("#back-to-student");
  await s.page.waitForSelector("#student-view:not(.hidden)");

  if (name === "pc") await batchChecks(s, studentUid);

  // Other modes: each enabled card must open a practice set or its own dialog without page errors.
  await shellTab(s.page, "student", "学ぶ"); const modes = {};
  for (const mode of ["今日の苦手克服", "間隔反復トレーニング", "今日の解き直し", "授業前5分チャレンジ", "単元確認テスト", "学習カルテ", "ウィークリーチャレンジ"]) {
    const card = s.page.locator(".student-mode, article").filter({has: s.page.locator(`h3:text-is("${mode}")`)}).first();
    const button = card.locator("button").first();
    if (!(await card.count()) || !(await button.count())) { modes[mode] = "card missing"; continue; }
    const label = (await button.textContent()).trim();
    if (await card.evaluate(c => c.classList.contains("mg-shut"))) { modes[mode] = "opened later: " + await card.locator(".mg-shut-note").textContent(); continue; } // growth is on: this level opens it later
    if (await button.isDisabled()) { modes[mode] = "disabled: " + label; continue; }
    await shellTab(s.page, "student", "学ぶ"); if (await button.isHidden()) await s.page.locator("details.student-extra > summary").click();
    await button.click();
    await s.page.waitForTimeout(600);
    const inPractice = await visible(s.page, "practice-view");
    const dialogOpen = await s.page.evaluate(() => !!document.querySelector("dialog[open]"));
    modes[mode] = inPractice ? "practice opened" : dialogOpen ? "dialog opened" : "no change: " + label;
    if (inPractice) { await s.page.click("#back-to-student"); await s.page.waitForSelector("#student-view:not(.hidden)"); }
    if (dialogOpen) await s.page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => d.close()));
  }
  check(`${name}: practice modes open`, ["今日の苦手克服", "間隔反復トレーニング", "今日の解き直し", "授業前5分チャレンジ", "単元確認テスト"]
    .every(mode => modes[mode] === "practice opened" || mode === "今日の苦手克服" && /^opened later: .*Lv\.5 /.test(modes[mode])) && modes["学習カルテ"] === "dialog opened"
    && modes["ウィークリーチャレンジ"] === "dialog opened", modes);

  await shellTab(s.page, "student", "学ぶ"); check(`${name}: exam plan hidden when no teacher delivery exists`,await s.page.locator("[data-mode=exam]").isHidden());
  check(`${name}: old ten-minute entry removed`,await s.page.locator(".student-mode:has(h3:text-is('10分チャレンジ'))").count()===0);

  // A real browser uses the same released bank and the server-enforced daily claim.
  const weeklyCard = title => s.page.locator(".weekly-setup .weekly-card:has(h3:text-is('"+title+"'))");
  const W1 = "第1週 確率チャレンジ", W2 = "期間中1回 復習";
  await shellTab(s.page, "student", "学ぶ"); if (await learnerWeekly().isHidden()) await s.page.locator("details.student-extra > summary").click();
  await learnerWeekly().click();
  await weeklyCard(W1).waitFor();
  check(`${name}: student sees both challenges with the title and the teacher's comment`,
    await weeklyCard(W2).count() === 1 && /条件をよく読もう/.test(await weeklyCard(W1).locator(".weekly-comment").textContent()));
  await s.page.screenshot({path: path.join(OUT, `${name}-weekly-list.png`)});
  await weeklyCard(W1).getByRole("button",{name:"受験を始める"}).click();
  await s.page.waitForSelector("#practice-view:not(.hidden)");
  await s.page.locator("#question-choices button").first().click();
  check(`${name}: Weekly uses free-practice rendering and applies its response lock`,
    await s.page.locator("#check-answer").isDisabled());
  const weeklyText=await s.page.locator("#question-text").textContent();
  const weeklyChoices=await s.page.locator("#question-choices button").allTextContents();
  await s.page.reload();
  await s.page.waitForFunction(()=>window.mathPracticeFirebase?.auth?.currentUser);
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  check(`${name}: student home lists every running challenge`,
    await s.page.waitForFunction(()=>document.querySelectorAll("#student-tasks .task-kind.weekly").length>=2,null,{timeout:15000}).then(()=>true,()=>false));
  await shellTab(s.page, "student", "課題"); await s.page.locator("#student-tasks button.task-action").filter({hasText:W1}).click();
  await weeklyCard(W1).waitFor();
  check(`${name}: task button opens the matching Weekly without claiming it again`,await weeklyCard(W1).evaluate(c=>c.classList.contains("weekly-focused")));
  await weeklyCard(W1).getByRole("button",{name:"受験を再開する"}).click();
  await s.page.waitForSelector("#practice-view:not(.hidden)");
  check(`${name}: Weekly reload retains the same question and choice order`,
    weeklyText===await s.page.locator("#question-text").textContent() &&
      JSON.stringify(weeklyChoices)===JSON.stringify(await s.page.locator("#question-choices button").allTextContents()));
  // Synthetic choice 0 is always wrong; Weekly must not reveal the answer during the attempt.
  const weeklyWrong=1, weeklyAnswered=1, weeklyScore=0;
  await s.page.locator("#question-choices button").filter({has:s.page.locator("span:text-is('0')")}).click();
  await s.page.waitForFunction(()=>!document.querySelector("#check-answer").disabled,null,{timeout:15000});
  await s.page.click("#check-answer");
  await s.page.locator("#answer-status").filter({hasText:"回答を記録しました。"}).waitFor();
  check(`${name}: Weekly hides grading, correct choice and explanation until finish`,
    await s.page.locator("#answer-feedback").isHidden() &&
    await s.page.locator("#question-choices [data-result]").count()===0);
  await s.page.click("#next-question");
  // The connection drops just as time runs out: the result is kept on the device, shown as not saved, and sent
  // automatically when the connection returns (exactly once).
  if (name === "phone") await s.page.context().setOffline(true);
  await s.page.evaluate(()=>{ const original=Date.now; Date.now=()=>original()+11*60000;
    window.restoreWeeklyClock=()=>{Date.now=original;}; });
  if (name === "phone") {
    await s.page.getByText(/結果を保存できませんでした/).waitFor({timeout: 40000});
    check(`${name}: Weekly result is kept on the device when the connection drops`,
      await s.page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith("math-practice-weekly2:")&&JSON.parse(localStorage.getItem(k)).result)));
    await s.page.context().setOffline(false);
    await s.page.getByText("結果を保存しました。").waitFor({timeout: 40000});
    check(`${name}: Weekly result is sent automatically when the connection returns`, true);
  } else await s.page.getByText("結果を保存しました。").waitFor();
  await s.page.evaluate(()=>window.restoreWeeklyClock());
  const finish=s.page.locator("dialog.weekly-finish");
  await finish.locator(".weekly-rank-table tbody tr").first().waitFor();
  check(`${name}: Weekly completion shows score, accuracy, time, own rank, podium and at most ten rows`,
    new RegExp("^正答数"+weeklyScore+" / 10").test((await finish.locator(".weekly-finish-stats > div").first().textContent()).trim()) &&
    /正答率/.test(await finish.locator(".weekly-finish-stats").textContent()) &&
    /\d+位/.test(await finish.locator(".weekly-finish-stats > div").nth(3).textContent()) &&
    await finish.locator(".weekly-podium li").count()>=1 &&
    await finish.locator(".weekly-rank-table tbody tr").count()<=10 &&
    await finish.locator(".weekly-rank-self").count()===1 &&
    /\d{2}:\d{2}:\d{2} 更新|^最終更新 \d{1,2}:\d{2}:\d{2}$/.test(await finish.locator(".weekly-updated").textContent()));
  await s.page.screenshot({path: path.join(OUT, `${name}-weekly-finish.png`)});
  const again = finish.locator(".weekly-ranking-head button");
  if (/^順位を更新（あと\d+秒）$/.test(await again.textContent())) check(`${name}: the manual update waits before it reads again`, await again.isDisabled()); else await again.click();
  await finish.locator(".weekly-updated").filter({hasText:"更新"}).waitFor();
  check(`${name}: the ranking has a manual update button`, true);
  if (weeklyWrong) {
    check(`${name}: wrong answers are listed after the challenge`, /間違えた問題 1問/.test(await finish.locator(".weekly-wrong h3").textContent()));
    const item = finish.locator(".weekly-wrong-list details").first();
    check(`${name}: explanations are not drawn until opened`, !/解説/.test(await item.locator(".weekly-wrong-body").textContent()));
    await item.locator("summary").click();
    await item.locator(".weekly-explanation").waitFor();
    await item.scrollIntoViewIfNeeded();
    await s.page.screenshot({path: path.join(OUT, `${name}-weekly-wrong.png`)});
    check(`${name}: an opened wrong answer shows the question, own answer, correct answer and explanation`,
      await item.locator(".weekly-answer-mine").count()===1 && await item.locator(".weekly-answer-correct").count()===1 &&
      (await item.locator(".weekly-wrong-text").textContent()).length>0);
    await finish.getByRole("button",{name:/間違えた問題を解き直す/}).click();
    await s.page.waitForSelector("#practice-view:not(.hidden)");
    check(`${name}: retry starts with only the wrong questions`, /QUESTION 1 \/ 1/.test(await s.page.locator("#practice-progress").textContent()));
    await s.page.locator("#question-choices button").nth(1).click();
    await s.page.click("#check-answer");
    await s.page.locator("#answer-feedback:not(.hidden)").waitFor();
    await s.page.click("#next-question");
    await s.page.locator("dialog[open]").getByRole("button").last().click().catch(()=>{});
    await s.page.waitForSelector("#student-view:not(.hidden)");
  } else {
    check(`${name}: wrong answers are listed after the challenge (none: all correct)`, /間違えた問題 0問/.test(await finish.locator(".weekly-wrong h3").textContent()));
    await finish.getByRole("button",{name:"ホームに戻る"}).click();
  }
  await s.page.evaluate(()=>document.querySelectorAll("dialog[open]").forEach(d=>d.close()));
  await shellTab(s.page, "student", "学ぶ"); if (await learnerWeekly().isHidden()) await s.page.locator("details.student-extra > summary").click();
  await learnerWeekly().click();
  await weeklyCard(W1).locator(".weekly-done").waitFor();
  check(`${name}: retry does not change the challenge result`,
    new RegExp("受験済み："+weeklyScore+" / "+weeklyAnswered+"問正解").test(await weeklyCard(W1).locator(".weekly-done").textContent()));
  check(`${name}: Weekly refuses another start of the same challenge on the same day`,
    await weeklyCard(W1).getByRole("button",{name:"受験を始める"}).count()===0);
  check(`${name}: the other challenge of the class is still open to start`,
    await weeklyCard(W2).getByRole("button",{name:"受験を始める"}).count()===1);
  // The second delivery has two lives. The synthetic choice 0 is always incorrect.
  await weeklyCard(W2).getByRole("button",{name:"受験を始める"}).click();
  await s.page.waitForSelector("#practice-view:not(.hidden)");
  check(`${name}: Weekly hides remaining lives`,await s.page.getByText(/残りライフ/).count()===0);
  await s.page.locator("#question-choices button").filter({has:s.page.locator("span:text-is('0')")}).click();
  await s.page.waitForFunction(()=>!document.querySelector("#check-answer").disabled,null,{timeout:15000});
  await s.page.click("#check-answer");
  await s.page.locator("#answer-status").filter({hasText:"回答を記録しました。"}).waitFor();
  check(`${name}: the first wrong answer is not disclosed`,await s.page.locator("#answer-feedback").isHidden() && await s.page.getByText(/残りライフ/).count()===0);
  await s.page.reload();
  await s.page.waitForFunction(()=>window.mathPracticeFirebase?.auth?.currentUser);
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  await shellTab(s.page, "student", "学ぶ"); if(await learnerWeekly().isHidden()) await s.page.locator("details.student-extra > summary").click();
  await learnerWeekly().click();
  await weeklyCard(W2).getByRole("button",{name:"受験を再開する"}).click();
  await s.page.locator("#answer-status").filter({hasText:"回答を記録しました。"}).waitFor();
  check(`${name}: resumed answer still hides correctness`,await s.page.locator("#answer-feedback").isHidden() && await s.page.locator("#question-choices [data-result]").count()===0);
  await s.page.click("#next-question");
  await s.page.locator("#question-choices button").filter({has:s.page.locator("span:text-is('0')")}).click();
  await s.page.waitForFunction(()=>!document.querySelector("#check-answer").disabled,null,{timeout:15000});
  await s.page.click("#check-answer");
  await finish.getByText(/ライフがなくなったため終了/).waitFor();
  await finish.getByText("結果を保存しました。").waitFor();
  check(`${name}: Weekly life limit survives reload and auto-finishes after two wrong answers`,
    /間違えた問題 2問/.test(await finish.locator(".weekly-wrong h3").textContent()) &&
    /正答数0 \/ 10/.test((await finish.locator(".weekly-finish-stats > div").first().textContent()).trim()));
  await finish.getByRole("button",{name:"ホームに戻る"}).click();

  // Teacher dashboard: Weekly Challenge settings dialog still opens.
  const back = t.page.locator("#teacher-view:not(.hidden) [data-back]");
  if (await back.count()) { await back.click(); await t.page.click("[data-role=teacher]"); }
  await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
  await shellTab(t.page, "teacher", "配信"); await t.page.locator("#teacher-home-view .material-card:has(h3:text-is('ウィークリーチャレンジ')) button").click();
  const weekly = await t.page.locator("dialog[open]").filter({hasText: "Weekly Challenge"}).waitFor({timeout: 10000}).then(() => true, () => false);
  check(`${name}: teacher weekly settings open`, weekly);
  // Ranking straight from the delivered challenge: participants, finished, accuracy, rank, correct answers, time.
  const tCard = t.page.locator(".weekly-setup .weekly-card:has(h3:text-is('第1週 確率チャレンジ'))");
  await tCard.getByRole("button",{name:"ランキング・参加状況"}).click();
  await tCard.locator(".weekly-rank-table tbody tr").first().waitFor();
  check(`${name}: teacher ranking shows participants, finished, average accuracy and the ranked table`,
    /参加1人/.test((await tCard.locator(".weekly-kpis").textContent()).replace(/\s/g,"")) &&
    /終了1人/.test((await tCard.locator(".weekly-kpis").textContent()).replace(/\s/g,"")) &&
    /平均正答率\d/.test((await tCard.locator(".weekly-kpis").textContent()).replace(/\s/g,"")) &&
    await tCard.locator(".weekly-rank-table tbody tr").count()===1 &&
    /1位/.test(await tCard.locator(".weekly-rank-table tbody tr").first().textContent()));
  await t.page.screenshot({path: path.join(OUT, `${name}-weekly-teacher-ranking.png`)});
  // Ending one challenge leaves the other running.
  await t.page.locator(".weekly-setup .weekly-card:has(h3:text-is('期間中1回 復習'))").getByRole("button",{name:"配信を終了する"}).click();
  await t.page.locator(".weekly-setup .weekly-card:has(h3:text-is('期間中1回 復習')) .state-終了").waitFor();
  check(`${name}: ending one challenge keeps the other running`,
    await t.page.locator(".weekly-setup .weekly-card:has(h3:text-is('第1週 確率チャレンジ')) .state-配信中").count()===1);
  await t.page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => d.close()));
  await shellTab(t.page, "teacher", "生徒"); await t.page.click("#teacher-accounts");
  await t.page.selectOption("#account-panel select[name=classId]", classId);
  await t.page.click("#account-panel >> button:text-is(\"名簿を更新\")");
  await t.page.waitForSelector("#account-panel .account-row");

  // Teacher reads class learning status.
  const learningRange=t.page.locator("#account-panel .learning-range");
  await learningRange.waitFor();
  for (let tries = 1; ; tries++) { // the roster may be drawn again and close the range
    if (!(await learningRange.evaluate(el=>el.open))) await learningRange.locator("summary").click();
    try { await t.page.click("#account-panel >> button:text-is(\"学習状況を読み込む\")", {timeout: 3000}); break; } catch (error) { if (tries === 5) throw error; }
  }
  await t.page.waitForFunction(() => /取組 \d+人/.test(document.querySelector("#account-panel .account-learning")?.textContent || ""));
  const learning = await t.page.locator("#account-panel .account-learning").textContent();
  // The practising student plus the 5min Review student(s) of this class.
  check(`${name}: class learning status`, new RegExp("取組 " + (name === "phone" ? 3 : 2) + "人").test(learning), learning.slice(0, 120));
  // Plan D: a second look reads only records created since the first.
  await t.page.click("#account-panel >> button:text-is(\"学習状況を読み込む\")");
  await t.page.waitForFunction(() => /新しい学習記録/.test(document.querySelector("#account-panel .account-learning")?.textContent || ""));
  const second = await t.page.evaluate(() => ({...window.mathPracticeClassStats}));
  check(`${name}: class status re-read asks only for records created since the first read`, second.mode === "diff" && second.queries === 1, second);
  await t.page.screenshot({path: path.join(OUT, `${name}-teacher-learning.png`), fullPage: true});

  // Suspension closes the open student session.
  // Learning analysis (class, units, students) is drawn from the same device copy without new reads.
  await shellTab(t.page, "teacher", "生徒"); await t.page.click("#teacher-analysis");
  await t.page.locator("#teacher-analysis-host").getByRole("button", {name: /この期間を読み込む|最新の記録を取得/}).click();
  await t.page.waitForSelector("#teacher-analysis-host .analysis-table tbody tr");
  await t.page.locator(".first-accuracy-panel button").first().click();
  await t.page.locator(".first-accuracy-panel").getByText("初回回答数",{exact:true}).waitFor();
  check(`${name}: first-accuracy report is available for the current class`,await t.page.locator(".first-accuracy-panel button").nth(1).isEnabled());
  check(`${name}: analysis shows units and students`, (await t.page.locator("#teacher-analysis-host .unit-row").count()) >= 1, await t.page.locator("#teacher-analysis-host").textContent());
  await t.page.locator("#teacher-analysis-host .analysis-table .link-button").first().click();
  await t.page.waitForSelector("dialog.individual-karte[open]");
  await t.page.locator("dialog.individual-karte").getByText("誤答克服率",{exact:true}).waitFor();
  check(`${name}: individual learning view opens`, true);
  await t.page.screenshot({path: path.join(OUT, `${name}-teacher-analysis.png`), fullPage: true});
  await t.page.locator("dialog.individual-karte").getByRole("button",{name:"閉じる",exact:true}).click();
  await shellTab(t.page, "teacher", "生徒"); await t.page.click("#teacher-accounts");
  const rowMenu = () => t.page.locator("#account-panel .account-row .account-row-menu > summary").first();
  await rowMenu().click();
  await t.page.click("#account-panel .account-row >> button:text-is(\"利用停止\")");
  await s.page.waitForSelector("#welcome-view:not(.hidden)", {timeout: 15000});
  check(`${name}: suspension revokes open session`, /利用権限が変更/.test(await s.page.locator("#save-status").textContent()));
  await t.page.waitForSelector("#account-panel .account-row >> button:text-is(\"利用再開\")", {state: "attached"});
  await rowMenu().click();
  await t.page.click("#account-panel .account-row >> button:text-is(\"利用再開\")");
  await t.page.waitForSelector("#account-panel .account-row >> button:text-is(\"利用停止\")", {state: "attached"});
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  check(`${name}: resumed student re-enters`, true);

  // On-device history cache: present after practice, restores the dashboard after a reload, cleared on logout.
  const cached = await s.page.evaluate(uid => JSON.parse(localStorage.getItem("mp-history-v1:" + uid) || "null")?.rows?.length || 0, studentUid);
  check(`${name}: own history cached on device`, cached >= 5, cached);
  const totalBefore = await s.page.locator("#total-correct").textContent();
  await s.page.reload();
  await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  await s.page.waitForFunction(t => document.getElementById("total-correct").textContent === t, totalBefore, {timeout: 10000}).catch(() => {});
  check(`${name}: history restored after reload`, (await s.page.locator("#total-correct").textContent()) === totalBefore,
    [totalBefore, await s.page.locator("#total-correct").textContent()]);
  check(`${name}: teacher home has no material management`, (await t.page.locator("#teacher-home-view #teacher-materials, #teacher-management-legacy").count()) === 0);

  const freePanel=s.page.locator("#student-free-settings");
  await shellTab(s.page, "student", "学ぶ"); if (await freePanel.isHidden()) await s.page.locator(".student-mode:has(h3:text-is('フリー演習')) button").click();
  await freePanel.locator('[data-f="subject"]').selectOption("数学Ⅱ");
  await freePanel.locator('[data-f="chapter"]').selectOption("式と証明");
  await freePanel.getByText("対象 1問",{exact:true}).waitFor();
  // Respect the catalog-to-start transition guard instead of clicking during its 600 ms lockout.
  await s.page.waitForFunction(() => {const b=document.querySelector('#student-free-settings [data-f="start"]');return b && b.textContent==="演習開始" && Date.now()-Number(b.dataset.relabelled||0)>=600;});
  await freePanel.locator('[data-f="start"]').click();
  await s.page.waitForSelector("#practice-view:not(.hidden) .choice-button");
  await s.page.click(".choice-button[data-choice='0']");
  await s.page.click("#check-answer");
  await s.page.locator("#answer-status").getByText("正解！",{exact:true}).waitFor();
  check(`${name}: Math II standalone question is selectable, graded and explained`,
    /合成解説/.test(await s.page.locator("#answer-feedback").textContent()));
  await s.page.click("#next-question");
  await s.page.waitForSelector("dialog.free-result[open]");
  check(`${name}: completed free practice shows result and no retry for all correct`,
    await s.page.locator("dialog.free-result [data-retry]").count()===0);
  await s.page.locator("dialog.free-result [data-home]").click();
  // The Math II answer is sent on returning home; logging out with an unsent answer asks first (by design).
  await s.page.waitForSelector("#student-view:not(.hidden)");
  await s.page.waitForFunction(() => /すべて保存済み/.test(document.getElementById("save-status").textContent), null, {timeout: 20000});

  if(name === "pc") {
    await startFree(s.page);
    const first=await s.page.locator("#question-text").textContent();
    // Complete five questions with exactly two intentional errors.
    const count=Number((await s.page.locator("#practice-progress").textContent()).split("/").pop());
    for(let i=0;i<count;i++){
      await s.page.click(".choice-button[data-choice='"+(i<2?1:0)+"']");
      await s.page.click("#check-answer");
      await s.page.waitForSelector("#next-question:not(.hidden)");
      await s.page.click("#next-question");
    }
    const result=s.page.locator("dialog.free-result[open]");
    await result.waitFor();
    check("pc: two errors produce four retry questions", /4問/.test(await result.locator("[data-retry]").textContent()));
    await result.locator("details summary").first().click();
    check("pc: model solution is visible before retry",await result.locator("details[open] .retry-solution").isVisible());
    await result.locator("[data-retry]").click();
    await s.page.waitForSelector("#practice-view:not(.hidden)");
    check("pc: retry begins with the exact wrong question",first===await s.page.locator("#question-text").textContent());
    check("pc: retry session length is four", /1 \/ 4/.test(await s.page.locator("#practice-progress").textContent()));
    await s.page.click("#back-to-student");
  }
  if (name !== "pc") {
    // The auth listener can report signed out before location.reload() starts. Wait for that reload first.
    await Promise.all([s.page.waitForNavigation({waitUntil: "load"}), s.page.click("#auth-logout")]);
    await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth && !window.mathPracticeUser && document.getElementById("auth-logout").hidden && document.readyState === "complete");
    check(`${name}: logout clears cached history`, await s.page.evaluate(() =>
      !Object.keys(localStorage).some(k => k.startsWith("mp-history-v1:"))));
  }

  for (const x of [s, t]) check(`${name}: no page errors (${x === s ? "student" : "teacher"})`, x.errors.length === 0, x.errors);
  return {s, t, studentUid, modes};
}

(async () => {
  // Emulators are local: keep them off any proxy configured for the machine.
  const server = await serve();
  const browser = await chromium.launch({args: ["--proxy-bypass-list=<-loopback>"]});
  const viewports = {pc: {width: 1366, height: 900}, tablet: {width: 820, height: 1180}, phone: {width: 390, height: 844}};
  await seed(`mathPracticeMaterials/${MATERIAL}`, {title: "E2E 場合の数と確率", unit: "数学A", subject: "数学A", chapter: "場合の数と確率", published: true,
    dailyChallenge: {enabled: true, units: ["場合の数"]}, unitTest: {enabled: true, units: ["場合の数", "確率の基本性質"], n: 5}});
  // Legacy spelling on the material document (数学2) while the release says 数学Ⅱ: production 2026-12-15.
  await seed(`mathPracticeMaterials/${MATH2}`,{title:"式と証明（数学Ⅱ）",unit:"数学2",subject:"数学2",chapter:"式と証明",published:true});
  await seed("mpSettings/weeklyRelease",{enabled:true});
  const published = publishBank();
  check("release published through the trusted-environment script", published.published && published.count === 13, published);
  const stored = await (await fetch(`${FS}/mpUnits?pageSize=50`, {headers: {Authorization: "Bearer owner"}})).json();
  check("stored unit files hold only approved questions", (stored.documents || []).length === 3 &&
    stored.documents.every(d => !d.fields.body.stringValue.includes("e2e-held")));
  const runs = {};
  for (const [name, viewport] of Object.entries(viewports)) runs[name] = await run(browser, name, viewport, "2026-e2e-" + name);

  // Administrator: emergency stop closes student and teacher sessions, then recovery.
  const {s, t} = runs.pc;
  // A private chapter can be registered even when the active student catalog has no entry.
  const privateVector="synthetic-private-vector";
  await seed(`mathPracticeMaterials/${privateVector}`,{title:"E2E ベクトル",unit:"数学C",subject:"数学C",chapter:"ベクトル",published:false});
  for(let i=0;i<3;i++)await seed(`mathPracticeQuestions/synthetic-private-vector-${i}`,{
    materialId:privateVector,subject:"数学C",chapter:"ベクトル",section:"平面",subunit:"演算",
    problemNumber:"synthetic-"+i,kind:"類題",published:false,text:"Synthetic fixture",choices:["1","2","3","4"],answer:0,explanation:"Synthetic"});
  const a = await openPage(browser, viewports.pc);
  const adminUid = await signIn(a.page, "admin");
  await seed(`mpAccess/${adminUid}`, {role: "admin", status: "approved"});
  await a.page.click("[data-role=admin]");
  await a.page.waitForSelector("#teacher-view:not(.hidden)");
  await a.page.screenshot({path: path.join(OUT, "pc-admin-home.png"), fullPage: true});
  await a.page.locator('[data-tab="materials"]').click();
  await a.page.locator('#teacher-materials [data-subject="数学Ⅱ"]').click();
  await a.page.locator("#teacher-materials summary").filter({hasText:"整式の除法"}).filter({hasText:"1問"}).waitFor({state:"attached"});
  check("admin: catalog counts delivered standalone questions", true);
  await a.page.locator('#teacher-materials [data-subject="数学C"]').click();
  const vector=a.page.locator("#teacher-materials > details").filter({has:a.page.locator('button[data-load-inventory="ベクトル"]')});
  check("admin: private chapter does not claim zero before loading",(await vector.locator("summary").first().innerText()).includes("登録数 未取得"));
  await vector.locator("summary").first().click();
  await vector.getByRole("button",{name:"登録数を取得",exact:true}).click();
  await vector.locator("summary").first().filter({hasText:"登録 3問"}).filter({hasText:"配信 0問"}).waitFor();
  const vectorSummary=await vector.locator("summary").first().innerText();
  check("admin: three registered private questions, none public or delivered",vectorSummary.includes("類題 3")&&vectorSummary.includes("公開設定 0")&&vectorSummary.includes("配信 0問"));
  check("admin: private chapter remains open after the count",(await vector.getAttribute("open"))!==null);

  check("admin: material list carries no lesson delivery settings", (await a.page.locator("#teacher-materials-tab #daily-panel").count()) === 0);
  await a.page.click('[data-tab="system"]');
  await a.page.waitForSelector("#admin-system-host >> button:text-is(\"緊急停止（生徒・教員の利用を止める）\")");
  check("admin: Weekly release switch shown", await a.page.locator("#admin-system-host >> button:text-is(\"Weekly Challenge を停止する\")").count() === 1);
  await a.page.screenshot({path: path.join(OUT, "pc-admin-panel.png"), fullPage: true});
  await a.page.click('[data-tab="classes"]');
  // A class created by the administrator gets its class code at once.
  await a.page.fill('#admin-classes-host input[placeholder="例：2-3"]', "e2e-new");
  await a.page.fill('#admin-classes-host input[placeholder="例：2年3組"]', "E2E 新クラス");
  await a.page.click('#admin-classes-host button:text-is("授業集団を作成")');
  await a.page.waitForFunction(() => /E2E 新クラス.*クラスコード [A-HJKMNP-Z2-9]{6}/.test(document.querySelector("#admin-classes-host [role=status]")?.textContent || ""), null, {timeout: 10000});
  await a.page.click('[data-tab="system"]');
  check("admin: a new class gets a class code at once", true);
  await a.page.click("#admin-system-host >> button:text-is(\"緊急停止（生徒・教員の利用を止める）\")");
  await s.page.waitForSelector("#welcome-view:not(.hidden)", {timeout: 15000});
  await t.page.waitForSelector("#welcome-view:not(.hidden)", {timeout: 15000});
  check("admin: emergency stop closes student and teacher sessions", true);
  await s.page.click("[data-role=student]");
  await s.page.waitForFunction(() => /緊急停止/.test(document.getElementById("auth-error").textContent));
  check("admin: student cannot re-enter during stop", true);
  await a.page.click("#admin-system-host >> button:text-is(\"緊急停止を解除する\")");
  await a.page.waitForSelector("#admin-system-host >> button:text-is(\"緊急停止（生徒・教員の利用を止める）\")");
  await s.page.click("#auth-close");
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  check("admin: access restored after stop", true);
  await startFree(s.page);
  const afterStop = await bankStats(s.page);
  check("device cache: cleared by the emergency stop, unit read again after it is lifted", (afterStop.mpUnits || 0) === 1, afterStop);
  await s.page.click("#back-to-student").catch(() => {});
  await s.page.reload();
  await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
  await s.page.click("[data-role=student]");
  await s.page.waitForSelector("#student-view:not(.hidden)");
  await startFree(s.page);
  const warm = await bankStats(s.page);
  check("device cache: practice after re-entry reads the root only, no unit files", (warm.mpUnits || 0) === 0 && warm.cacheHits > 0, warm);
  await s.page.click("#back-to-student").catch(() => {});
  await a.page.click('[data-tab="students"]');
  await a.page.selectOption("#account-panel select[name=classId]", "2026-e2e-pc");
  await a.page.waitForSelector("#account-panel .account-row >> button:text-is(\"卒業・年度終了\")", {state: "attached"});
  check("admin: graduation action offered", true);
  check("admin: no page errors", a.errors.length === 0, a.errors);
  await browser.close();
  server.close();

  const failed = checks.filter(c => !c.ok);
  const summary = {date: new Date().toISOString(), environment: "Firebase Auth/Firestore emulator (demo project), Chromium",
    passed: checks.length - failed.length, total: checks.length,
    modes: Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, r.modes])), checks};
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({passed: summary.passed, total: summary.total, failed: failed.map(f => f.label)}));
  process.exit(failed.length ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
