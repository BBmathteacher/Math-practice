// Shared by the browser tests on the local Auth/Firestore emulators (synthetic data only): static server, REST seed,
// a signed-in page and a small published release. APP_ROOT serves another checkout of the app (before/after runs).
const fs = require("node:fs"), path = require("node:path"), http = require("node:http"), os = require("node:os");
const ROOT = path.resolve(__dirname, "..", ".."), APP = path.resolve(process.env.APP_ROOT || ROOT), SDK = process.env.FIREBASE_COMPAT_DIR;
const PROJECT = "demo-math-practice", FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const {buildRelease, writeRelease} = require("../../question-bank-build.cjs");
const {approval} = require("../fixtures/synthetic-bank.cjs");

const v = x => x instanceof Date ? {timestampValue: x.toISOString()} : typeof x === "boolean" ? {booleanValue: x}
  : typeof x === "number" ? {integerValue: String(x)} : Array.isArray(x) ? {arrayValue: {values: x.map(v)}}
  : typeof x === "object" ? {mapValue: {fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)]))}} : {stringValue: x};
async function seed(doc, row) {
  const res = await fetch(`${FS}/${doc}`, {method: "PATCH", headers: {"Content-Type": "application/json", Authorization: "Bearer owner"},
    body: JSON.stringify({fields: Object.fromEntries(Object.entries(row).map(([k, x]) => [k, v(x)]))})});
  if (!res.ok) throw new Error(`${doc} ${res.status} ${await res.text()}`);
}
async function fetchDoc(doc) {
  const res = await fetch(`${FS}/${doc}`, {headers: {Authorization: "Bearer owner"}});
  return res.ok ? (await res.json()).fields : null;
}
async function list(collection) {
  const all = [];
  for (let token = ""; ;) { // a page can hold fewer than pageSize when the documents are large
    const res = await fetch(`${FS}/${collection}?pageSize=300${token && "&pageToken=" + encodeURIComponent(token)}`, {headers: {Authorization: "Bearer owner"}}), body = await res.json();
    all.push(...body.documents || []);
    if (!(token = body.nextPageToken || "")) return all;
  }
}
function serve(port) {
  const config = `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"demo",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};`;
  const types = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"};
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1"), file = path.join(APP, decodeURIComponent(url.pathname));
      const send = (status, type, body) => { res.writeHead(status, {"Content-Type": type, "Cache-Control": "no-store"}); res.end(body); };
      if (url.pathname.endsWith("/firebase-config.js")) return send(200, "text/javascript", config);
      if (!file.startsWith(APP) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, "text/plain", "");
      send(200, types[path.extname(file)] || "application/octet-stream", fs.readFileSync(file));
    });
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
// init runs in the page after the SDK and before anything is read.
async function openPage(browser, port, viewport, {init, context} = {}) {
  context ||= await browser.newContext({viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 900});
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("dialog", d => { (page.dialogs ||= []).push(d.message()); d.accept(); });
  await page.route("https://www.gstatic.com/firebasejs/10.14.1/*", route => {
    const name = path.basename(new URL(route.request().url()).pathname);
    route.fulfill({contentType: "text/javascript", body: fs.readFileSync(path.join(SDK, name), "utf8") + (init && name.includes("firestore") ? "\n;(" + init + ")();" : "")});
  });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({contentType: "text/css", body: ""}));
  await page.goto(`http://127.0.0.1:${port}/index.html?emulator=1`);
  await page.waitForFunction(() => window.mathPracticeFirebase?.auth);
  return {page, context, errors};
}
const signIn = (page, sub) => page.evaluate(async sub => (await window.mathPracticeFirebase.auth.signInWithCredential(
  firebase.auth.GoogleAuthProvider.credential(JSON.stringify({sub, email: sub + "@example.invalid", email_verified: true})))).user.uid, sub);

// units: [[subject, materialId, chapter, section, subunit, count]]; the right choice reads 「正<n>」.
// edit(row, n) changes a synthetic question before its approval is made.
async function publish(release, units, {title = id => id, edit = row => row} = {}) {
  const rows = [], ledger = [];
  let n = 0;
  for (const [subject, materialId, chapter, section, subunit, count] of units) for (let i = 0; i < count; i++) {
    n++;
    const row = edit({id: "e2e-" + release + "-" + n, originalId: "o-" + subunit + "-" + (i % 6), problemNumber: "P" + n, kind: "類題", subject, materialId, chapter, section, subunit,
      mathFormat: "texlite1", text: `合成問題 ${n}：正しいものを選べ。`, choices: ["正" + n, "誤A" + n, "誤B" + n, "誤C" + n], answer: 0, explanation: "合成解説 " + n, published: false}, n);
    rows.push(row); ledger.push(approval(row));
  }
  for (const [subject, id, chapter] of new Map(units.map(u => [u[1], u])).values()) await seed("mathPracticeMaterials/" + id, {title: title(id), subject, chapter, level: "standard", published: true});
  const built = buildRelease(rows, ledger, units.map(u => u.slice(0, 5)), release), dir = fs.mkdtempSync(path.join(os.tmpdir(), "mp-kit-")) + "/release";
  writeRelease(built, dir);
  fs.writeFileSync(dir + ".report.json", JSON.stringify(built.report));
  const env = {...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"};
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  require("node:child_process").execFileSync(process.execPath, [path.join(ROOT, "scripts", "publish-bank.cjs"), "--project", PROJECT, "--dir", dir, "--report", dir + ".report.json", "--apply"], {env});
}
module.exports = {ROOT, APP, SDK, PROJECT, seed, fetchDoc, list, serve, openPage, signIn, publish};
