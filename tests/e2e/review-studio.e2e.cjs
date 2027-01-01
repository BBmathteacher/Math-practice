const {shellTab} = require("./shell-tab.cjs");
// Browser E2E for the 5min Review studio on the local Auth/Firestore emulators.
// Teacher (PC): create a guided item and a final-answer item, save, check, approve, edit (approval drops), preview
// as a student, deliver 2 questions / 5 minutes to a class, read results, end the delivery.
// Students (phone, tablet): find the delivery, answer (number and choice input), submit once, see marks and
// solutions; a timed-out attempt is submitted automatically; reload keeps the result.
// Usage (from the repository root):
//   FIREBASE_COMPAT_DIR=/path/to/node_modules/firebase   # firebase@10.14.1, same as index.html
//   firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/e2e/review-studio.e2e.cjs"
// Only synthetic identities (example.invalid) and synthetic questions are used.
const fs = require("node:fs"), path = require("node:path"), http = require("node:http");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const SDK = process.env.FIREBASE_COMPAT_DIR;
const OUT = process.env.E2E_OUT || path.join(ROOT, "docs", "e2e-review-studio");
const PROJECT = "demo-math-practice";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const ORIGIN = "http://127.0.0.1:8124";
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
    server.listen(8124, "127.0.0.1", () => resolve(server));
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
    const get = D.get, set = D.set, update = D.update, query = Q.get, commit = W.commit;
    D.get = function (...a) { ops.docsRead++; return get.apply(this, a); };
    D.set = function (...a) { ops.writes++; if (this.path.startsWith("mpReviewSubmissions/")) ops.submissions++; return set.apply(this, a); };
    D.update = function (...a) { ops.writes++; return update.apply(this, a); };
    W.commit = function (...a) { ops.writes++; return commit.apply(this, a); };
    Q.get = function (...a) { return query.apply(this, a).then(x => { ops.docsRead += Math.max(1, x.size); return x; }); };
  });
}
const ops = page => page.evaluate(() => ({...window.__ops}));
const resetOps = page => page.evaluate(() => { for (const k in window.__ops) window.__ops[k] = 0; });
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const shot = (page, name) => page.screenshot({path: path.join(OUT, name + ".png"), fullPage: false});

const CLASS = "2026-e2e-review", OTHER = "2026-e2e-other";

async function main() {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    await seed(`mpClasses/${CLASS}`, {name: "E2E 2年1組", schoolYear: 2026, active: true});
    await seed(`mpClasses/${OTHER}`, {name: "E2E 別クラス", schoolYear: 2026, active: true});

    // ---- Teacher (PC) ----------------------------------------------------------------------------
    const t = await openPage(browser, {width: 1280, height: 900}, "teacher");
    await seed(`mpAccess/${t.uid}`, {role: "teacher", status: "approved", classIds: [CLASS]});
    await t.page.click("[data-role=teacher]");
    await t.page.waitForSelector("#teacher-home-view:not(.hidden)");
    await t.page.waitForSelector("#teacher-groups .group-card");
    await shellTab(t.page, "teacher", "配信"); await t.page.click("#teacher-review-studio");
    await t.page.waitForSelector(".rv-studio");
    check("teacher: studio opens from the 5min Review card", await t.page.locator("#teacher-work-title").textContent().then(x => /5min Review/.test(x)));
    check("teacher: empty item list explained", /まだ問題がありません/.test(await t.page.locator(".rv-item-list").textContent()));

    const pane = t.page.locator(".rv-pane");
    async function newItem({title, format, stem, blanks, solution}) {
      await t.page.click(".rv-tabs button:text-is('教材一覧')");
      await t.page.click("text=＋ 新しい問題");
      await pane.getByLabel("題名").fill(title);
      await pane.getByLabel("科目").fill("数学Ⅱ");
      await pane.getByLabel("出題範囲").fill("E2E 合成範囲");
      await pane.locator(`.rv-segment input[value=${format}]`).check();
      await pane.locator(".rv-edit-form textarea").first().fill(stem);
      for (const [i, b] of blanks.entries()) {
        const label = format === "final" ? "答え" : "アイウエオ"[i];
        if (b.kind === "choice") {
          await pane.getByLabel(label + "の形式").selectOption("choice");
          await pane.getByLabel(label + "の選択肢（1行に1つ）").fill(b.choices.join("\n"));
          await pane.getByLabel(label + "の正しい選択肢").selectOption(String(b.answer));
        } else await pane.getByLabel(label + "の正答").fill(b.answer);
      }
      await pane.locator(".rv-edit-form textarea").last().fill(solution);
    }
    // Guided item with a number blank and a choice blank.
    await newItem({title: "E2E 二次方程式", format: "guided", stem: "合成：$x^2+x-6=0$ の負の解は $x=$ {{ア}}、正の解の符号は {{イ}}。",
      blanks: [{kind: "number", answer: "-3"}, {kind: "choice", choices: ["負", "正"], answer: 1}], solution: "方針：因数分解。\n途中式：$(x+3)(x-2)=0$\n答え：$x=-3, 2$"});
    check("teacher: blanks follow the placeholders in the stem", await pane.locator(".rv-blank-edit").count() === 2);
    check("teacher: live student view renders formulas", await pane.locator(".rv-live .mp-math sup, .rv-live .katex msup").count() > 0);
    check("teacher: automatic checks pass", /問題なし/.test(await pane.locator(".rv-checks").textContent()));
    const approveBtn = pane.locator(".rv-actions button:text-is('承認')");
    await pane.locator("button:text-is('下書き保存')").click();
    await t.page.waitForFunction(() => /下書きを保存しました/.test(document.querySelector(".rv-pane .rv-status")?.textContent || ""));
    check("teacher: saved as draft", /下書き/.test(await pane.locator(".rv-edit-head .rv-badge").textContent()));
    await shot(t.page, "teacher-editor-pc");
    await approveBtn.click();
    await t.page.waitForSelector(".rv-edit-head .rv-badge.is-approved");
    check("teacher: approve button disabled once approved", await approveBtn.isDisabled());
    await t.page.click(".rv-tabs button:text-is('教材一覧')");
    check("teacher: approved item listed", /E2E 二次方程式/.test(await t.page.locator(".rv-item:has(.is-approved)").textContent()));

    // Final-answer item.
    await newItem({title: "E2E 小数", format: "final", stem: "合成：$\\frac{3}{4}$ を小数で答えなさい。", blanks: [{kind: "number", answer: "0.75"}], solution: "答え：0.75"});
    await pane.locator("button:text-is('下書き保存')").click();
    await t.page.waitForFunction(() => /下書きを保存しました/.test(document.querySelector(".rv-pane .rv-status")?.textContent || ""));
    await approveBtn.click();
    await t.page.waitForSelector(".rv-edit-head .rv-badge.is-approved");

    // A draft that is never approved, and a broken item that cannot be approved.
    await newItem({title: "E2E 下書きのまま", format: "final", stem: "合成：1+1", blanks: [{kind: "number", answer: "2"}], solution: "2"});
    await pane.locator("button:text-is('下書き保存')").click();
    await t.page.waitForFunction(() => /下書きを保存しました/.test(document.querySelector(".rv-pane .rv-status")?.textContent || ""));
    await t.page.click(".rv-tabs button:text-is('教材一覧')");
    await t.page.click("text=＋ 新しい問題");
    await pane.getByLabel("題名").fill("E2E 不備");
    await pane.locator(".rv-edit-form textarea").first().fill("空欄 {{イ}} だけ");
    check("teacher: structural problems are reported", /順に/.test(await pane.locator(".rv-checks").textContent()));

    // Editing an approved item's solution drops the approval; approving again restores it.
    await t.page.click(".rv-tabs button:text-is('教材一覧')");
    await t.page.locator(".rv-item:has-text('E2E 二次方程式') button:text-is('編集')").click();
    check("teacher: approved item warns before editing", /承認が外れます/.test(await pane.textContent()));
    await pane.locator(".rv-edit-form textarea").last().fill("方針：因数分解する。\n途中式：$(x+3)(x-2)=0$\n答え：$x=-3, 2$");
    await pane.locator("button:text-is('下書き保存')").click();
    await t.page.waitForFunction(() => /承認を外しました/.test(document.querySelector(".rv-pane .rv-status")?.textContent || ""));
    check("teacher: content change drops the approval", /下書き/.test(await pane.locator(".rv-edit-head .rv-badge").textContent()));
    await approveBtn.click();
    await t.page.waitForSelector(".rv-edit-head .rv-badge.is-approved");
    await t.page.click(".rv-tabs button:text-is('教材一覧')");
    check("teacher: two approved items, one draft", await t.page.locator(".rv-item .rv-badge.is-approved").count() === 2
      && await t.page.locator(".rv-item .rv-badge.is-draft").count() === 1);

    // Student-screen preview: same screen, local marking, nothing written.
    await resetOps(t.page);
    await t.page.locator(".rv-item:has-text('E2E 二次方程式') button:text-is('生徒画面で確認')").click();
    const dlg = t.page.locator("dialog.rv-run");
    await dlg.waitFor();
    check("preview: marked as a teacher preview", /保存されません/.test(await dlg.textContent()));
    await dlg.getByLabel("ア（数値）").fill("-3");
    await dlg.locator(".rv-choice:has-text('正') input").check();
    await dlg.locator("button:text-is('提出して答え合わせ')").click();
    await dlg.locator(".rv-results").waitFor();
    check("preview: both blanks marked correct", /正解 2 \/ 2/.test(await dlg.locator(".rv-score").textContent()));
    check("preview: solution shown after submitting", /因数分解/.test(await dlg.locator(".rv-solution").textContent()));
    check("preview: no Firestore write", (await ops(t.page)).writes === 0, await ops(t.page));
    await dlg.locator("button:text-is('閉じる')").click();

    // Delivery: defaults 2 questions / 5 minutes; only approved items offered.
    await t.page.click(".rv-tabs button:text-is('クラス配信')");
    await pane.locator(".rv-pick").first().waitFor();
    check("deliver: default 2 questions", await pane.getByLabel("問題数").inputValue() === "2");
    check("deliver: default 5 minutes", await pane.getByLabel("制限時間（分）").inputValue() === "5");
    const offered = await pane.locator(".rv-pick").allTextContents();
    check("deliver: only approved items offered", offered.length === 2 && !offered.some(x => /下書き/.test(x)), offered);
    await pane.locator(".rv-pick:has-text('E2E 二次方程式') input").check();
    await pane.locator(".rv-pick:has-text('E2E 小数') input").check();
    await pane.getByLabel("受付期間").selectOption("60"); // the default ends at 23:59 JST: less than 5 minutes are left when this runs just before midnight
    await resetOps(t.page);
    await pane.locator("button:text-is('配信する')").click();
    await t.page.waitForSelector(".rv-delivery");
    check("deliver: one batch write", (await ops(t.page)).writes === 1, await ops(t.page));
    check("deliver: listed as open", /受付中/.test(await t.page.locator(".rv-delivery").first().textContent()));
    const [review] = await list(`mpClasses/${CLASS}/reviews`);
    const stored = JSON.stringify(review.fields);
    check("deliver: stored questions carry no answers or solutions", /* not a time such as 14:56:20.75 */ !/"answer"|因数分解|(?<!\d)0\.75/.test(stored));

    // ---- Student on a phone ------------------------------------------------------------------------
    const s = await openPage(browser, {width: 390, height: 844}, "student-phone");
    await seed(`mpAccess/${s.uid}`, {role: "student", status: "approved", name: "合成 生徒A", classId: CLASS, number: 7});
    await s.page.click("[data-role=student]");
    await s.page.waitForSelector("#student-view:not(.hidden)");
    const card = s.page.locator("#student-review-card");
    await s.page.waitForFunction(() => /挑戦する/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    check("student: delivery shown on the menu", /E2E/.test(await card.textContent()));
    check("student: task list shows the delivery", /先生の5min/.test(await s.page.locator("#student-tasks").textContent()));
    await resetOps(s.page);
    await shellTab(s.page, "student", "課題"); await s.page.locator("#student-tasks button.rv-task").click();
    const run = s.page.locator("dialog.rv-run");
    await run.waitFor();
    check("student: timer shows about 5 minutes", /残り [45]:/.test(await run.locator(".rv-clock").textContent()));
    check("student: phone layout has no horizontal overflow", await run.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
    await run.getByLabel("ア（数値）").fill("－３");
    await run.locator(".rv-question").first().locator(".rv-choice:has-text('負') input").check();
    await run.getByLabel("答え（数値）").fill(".750");
    await shot(s.page, "student-attempt-phone");
    await run.locator("button:text-is('提出して答え合わせ')").click();
    await run.locator(".rv-results").waitFor();
    check("student: marks after submitting (2 of 3)", /正解 2 \/ 3/.test(await run.locator(".rv-score").textContent()));
    check("student: wrong choice marked ×", (await run.locator(".rv-mark.is-incorrect").count()) === 1);
    check("student: solutions shown", (await run.locator(".rv-solution").count()) === 2);
    check("student: no stray placeholder text", !/null|undefined/.test(await run.textContent()));
    await shot(s.page, "student-result-phone");
    const sOps = await ops(s.page);
    check("student: one submission write, key read once", sOps.submissions === 1 && sOps.docsRead <= 2, sOps);
    await run.locator("button:text-is('閉じる')").click();
    await s.page.waitForFunction(() => /結果を見る/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    check("student: card shows the submitted state", /提出済み/.test(await card.textContent()));
    const subs = await list("mpReviewSubmissions");
    check("student: submission holds raw answers only", subs.length === 1 && !("score" in subs[0].fields) && subs[0].fields.seat.integerValue === "7");
    // Reload: the result stays available, no second attempt.
    await s.page.reload();
    await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth?.currentUser);
    await s.page.click("[data-role=student]");
    await s.page.waitForFunction(() => /結果を見る/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    await shellTab(s.page, "student", "学ぶ"); await card.locator(".primary-button").click();
    await s.page.locator("dialog.rv-run .rv-results").waitFor();
    check("student: result restored after reload", /正解 2 \/ 3/.test(await s.page.locator("dialog.rv-run .rv-score").textContent()));
    await s.page.locator("dialog.rv-run button:text-is('閉じる')").click();
    await shellTab(s.page, "student", "学ぶ"); await card.locator(".rv-history-link").click();
    await s.page.locator("dialog.rv-run .history-row").waitFor();
    check("student: history lists the submission", /E2E/.test(await s.page.locator("dialog.rv-run .history-row").textContent()));
    await s.page.locator("dialog.rv-run button:text-is('閉じる')").click();

    // ---- Student on a tablet: time runs out, the attempt is submitted automatically -------------------
    const s2 = await openPage(browser, {width: 820, height: 1180}, "student-tablet");
    await seed(`mpAccess/${s2.uid}`, {role: "student", status: "approved", name: "合成 生徒B", classId: CLASS, number: 8});
    await s2.page.click("[data-role=student]");
    await s2.page.waitForFunction(() => /挑戦する/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    const deliveryId = review.name.split("/").pop();
    await s2.page.evaluate(([uid, id]) => localStorage.setItem("mp-review-run:" + uid + ":" + id,
      JSON.stringify({startedAt: Date.now() - 297000, values: [["-3", ""], [""]]})), [s2.uid, deliveryId]);
    await shellTab(s2.page, "student", "学ぶ"); await s2.page.locator("#student-review-card .primary-button").click();
    await s2.page.locator("dialog.rv-run .rv-results").waitFor({timeout: 15000});
    check("tablet: answers kept on the device are submitted when time runs out", /正解 1 \/ 3/.test(await s2.page.locator("dialog.rv-run .rv-score").textContent()));
    await shot(s2.page, "student-result-tablet");

    // ---- A student of another class sees nothing ---------------------------------------------------
    const s3 = await openPage(browser, {width: 390, height: 844}, "student-other");
    await seed(`mpAccess/${s3.uid}`, {role: "student", status: "approved", name: "合成 生徒C", classId: OTHER, number: 1});
    await s3.page.click("[data-role=student]");
    await s3.page.waitForFunction(() => /配信なし/.test(document.querySelector("#student-review-card .primary-button")?.textContent || ""));
    check("other class: no delivery shown", true);

    // ---- Teacher results -------------------------------------------------------------------------
    await resetOps(t.page);
    await t.page.locator(".rv-delivery button:text-is('結果を見る')").click();
    await t.page.locator(".rv-detail .rv-table").waitFor();
    const detail = await t.page.locator(".rv-detail").textContent();
    check("results: two submissions", /提出 2人/.test(detail), detail.slice(0, 80));
    check("results: per-student rows by seat", (await t.page.locator(".rv-table tbody tr").count()) === 2
      && /^7/.test(await t.page.locator(".rv-table tbody tr").first().textContent()));
    check("results: per-blank rates", (await t.page.locator(".rv-rate").count()) === 3);
    check("results: common wrong answer shown", /多い誤答：①/.test(detail));
    const rOps = await ops(t.page);
    check("results: one query and one key read", rOps.docsRead <= 3, rOps);
    await shot(t.page, "teacher-results-pc");
    await t.page.locator(".rv-delivery button:text-is('受付を終了')").click();
    await t.page.waitForFunction(() => /終了/.test(document.querySelector(".rv-delivery .rv-badge")?.textContent || ""));
    check("results: delivery ended early", true);

    // ---- Teacher studio on a phone ------------------------------------------------------------------
    const tp = await openPage(browser, {width: 390, height: 844}, "teacher-phone");
    await seed(`mpAccess/${tp.uid}`, {role: "teacher", status: "approved", classIds: [CLASS]});
    await tp.page.click("[data-role=teacher]");
    await tp.page.waitForSelector("#teacher-home-view:not(.hidden)");
    await shellTab(tp.page, "teacher", "配信"); await tp.page.click("#teacher-review-studio");
    await tp.page.waitForSelector(".rv-item");
    check("phone: another teacher sees shared items (copy, not edit)", (await tp.page.locator(".rv-item button:text-is('複製')").count()) >= 3
      && (await tp.page.locator(".rv-item button:text-is('編集')").count()) === 0);
    check("phone: studio list has no horizontal overflow", await noOverflow(tp.page));
    await tp.page.locator(".rv-item:has-text('E2E 小数') button:text-is('複製')").click();
    check("phone: editor has no horizontal overflow", await noOverflow(tp.page));
    check("phone: editor has no stray placeholder text", !/null|undefined/.test(await tp.page.locator(".rv-pane").textContent()));
    await shot(tp.page, "teacher-editor-phone");

    // ---- After years of use: more rows than one request may return ----------------------------------
    const bulk = async (n, one) => { for (let i = 0; i < n; i += 25) await Promise.all(Array.from({length: Math.min(25, n - i)}, (_, k) => {
      const [doc, row, stamps] = one(i + k), fields = Object.fromEntries([...Object.entries(row).map(([key, x]) => [key, v(x)]), ...Object.entries(stamps).map(([key, at]) => [key, {timestampValue: new Date(at).toISOString()}])]);
      return fetch(`${FS}/${doc}`, {method: "PATCH", headers: {"Content-Type": "application/json", Authorization: "Bearer owner"}, body: JSON.stringify({fields})}).then(r => { if (!r.ok) throw new Error(doc + " " + r.status); });
    })); };
    const DAY = 86400000, serial = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0"), first = (await list("mpReviewItems"))[0].fields;
    await bulk(230, n => [`mpReviewSubmissions/${serial(n)}_${s.uid}`, {uid: s.uid, classId: CLASS, deliveryId: serial(n), title: "昔の記録" + n, seat: 7, answers: "[]", elapsedMs: 1000}, {submittedAt: Date.now() - (n + 2) * DAY}]);
    await bulk(130, n => [`mpReviewItems/${serial(n)}`, {...Object.fromEntries(["subject", "scope", "format", "origin", "content", "hash"].map(k => [k, first[k].stringValue])), title: "昔の教材" + n, rightsConfirmed: true, status: "draft",
      createdBy: "someone", updatedBy: "someone"}, {createdAt: Date.now() - (n + 9) * DAY, updatedAt: Date.now() - (n + 9) * DAY}]);
    await s.page.reload(); await s.page.click("[data-role=student]");
    await shellTab(s.page, "student", "学ぶ"); await s.page.locator("#student-review-card .rv-history-link").click();
    const rowsOf = s.page.locator("dialog.rv-run .history-row"); await rowsOf.first().waitFor();
    check("student, 231 submissions: the newest first, 30 at a time", (await rowsOf.count()) === 30 && /E2E/.test(await rowsOf.first().textContent()) && /昔の記録28/.test(await rowsOf.last().textContent()), await rowsOf.last().textContent());
    for (let i = 0; i < 7; i++) await s.page.locator("dialog.rv-run button:text-is('前の記録を見る')").click();
    check("student, 231 submissions: every one can be reached", (await rowsOf.count()) === 231 && /昔の記録229/.test(await rowsOf.last().textContent()) && (await s.page.locator("dialog.rv-run button:text-is('前の記録を見る')").count()) === 0, await rowsOf.count());
    await tp.page.reload(); await tp.page.click("[data-role=teacher]");
    await tp.page.waitForSelector("#teacher-home-view:not(.hidden)"); await shellTab(tp.page, "teacher", "配信"); await tp.page.click("#teacher-review-studio"); await tp.page.waitForSelector(".rv-item");
    check("teacher, more than 100 materials: the oldest is in the list", (await tp.page.locator(".rv-item:has-text('昔の教材129')").count()) === 1, await tp.page.locator(".rv-item").count());

    for (const [name, x] of [["teacher", t], ["student-phone", s], ["student-tablet", s2], ["student-other", s3], ["teacher-phone", tp]]) {
      check(`${name}: no page errors`, x.errors.length === 0, x.errors);
    }
  } finally {
    await browser.close();
    server.close();
  }
  const passed = checks.filter(c => c.ok).length;
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({date: new Date().toISOString().slice(0, 10), passed, total: checks.length, checks}, null, 2) + "\n");
  console.log(JSON.stringify({reviewStudioE2E: checks.length, passed}));
  if (passed !== checks.length) process.exit(1);
}
main().catch(error => { console.error(error); process.exit(1); });
