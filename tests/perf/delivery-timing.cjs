// Time to the first question and number of fetches, by delivery format and device profile (emulator, synthetic data).
//   FIREBASE_COMPAT_DIR=... NODE_PATH=... firebase emulators:exec --only auth,firestore --project demo-math-practice \
//     "node tests/perf/delivery-timing.cjs"
// Formats: v2 flat static manifest (#19 baseline), v3 hierarchical static (stage 4), and v3 delivered from Firestore
// with Rules and the device cache (this change), cold and warm. Emulator latency is not production latency: the
// network profiles add round-trip time and bandwidth limits in the browser so the formats can be compared.
const fs = require("node:fs"), path = require("node:path"), http = require("node:http"), os = require("node:os");
const {chromium} = require("playwright");
const {buildRelease, build, writeRelease} = require("../../question-bank-build.cjs");
const {inventory} = require("../fixtures/synthetic-bank.cjs");

const ROOT = path.resolve(__dirname, "..", ".."), SDK = process.env.FIREBASE_COMPAT_DIR;
const PROJECT = "demo-math-practice", ORIGIN = "http://127.0.0.1:8124";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const MATERIAL = "perf-a", CLASS = "2026-perf";
const UNITS = Array.from({length: 8}, (_, i) => ["数学A", MATERIAL, "場合の数と確率", "PERF", "単元" + (i + 1), 40]);
const PROFILES = {
  pc: {viewport: {width: 1366, height: 900}, cpu: 1, net: null},
  phone4g: {viewport: {width: 390, height: 844}, cpu: 4, net: {latency: 150, down: 1.6e6 / 8, up: 750e3 / 8}},
  slow3g: {viewport: {width: 390, height: 844}, cpu: 4, net: {latency: 400, down: 400e3 / 8, up: 400e3 / 8}},
};

const {rows, ledger} = inventory(UNITS);
const release = buildRelease(rows, ledger, UNITS.map(u => u.slice(0, 5)), "perf-1");
const flat = build(rows.filter(r => r.kind !== "原題").map(r => ({...r, published: true})), rows.filter(r => r.kind !== "原題").map(r => r.id));
const STATIC = {
  "static-v2": {"manifest.json": JSON.stringify(flat.manifest), ...flat.files},
  "static-v3": release.files,
};

async function rest(method, doc, fields) {
  const v = x => typeof x === "boolean" ? {booleanValue: x} : typeof x === "number" ? {integerValue: String(x)}
    : Array.isArray(x) ? {arrayValue: {values: x.map(v)}} : {stringValue: x};
  const res = await fetch(`${FS}/${doc}`, {method, headers: {"Content-Type": "application/json", Authorization: "Bearer owner"},
    body: JSON.stringify({fields: Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, v(x)]))})});
  if (!res.ok) throw new Error(method + " " + doc + " " + res.status);
}

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, ORIGIN);
      const send = (status, type, body) => { res.writeHead(status, {"Content-Type": type, "Cache-Control": "max-age=3600"}); res.end(body); };
      if (url.pathname.endsWith("/firebase-config.js")) return send(200, "text/javascript",
        `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"demo",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};`);
      const mode = url.searchParams.get("bank");
      if (url.pathname === "/index.html" && mode) {
        const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8")
          .replace("<head>", `<head><meta name="math-practice-catalog" content="/${mode}/">`);
        return send(200, "text/html", html);
      }
      const bank = url.pathname.match(/^\/(static-v[23])\/(.+)$/);
      if (bank) return STATIC[bank[1]][bank[2]] ? send(200, "application/json", STATIC[bank[1]][bank[2]]) : send(404, "text/plain", "");
      const file = path.join(ROOT, decodeURIComponent(url.pathname));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, "text/plain", "");
      const types = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".webp": "image/webp"};
      send(200, types[path.extname(file)] || "application/octet-stream", fs.readFileSync(file));
    });
    server.listen(8124, "127.0.0.1", () => resolve(server));
  });
}

async function measure(browser, profile, mode, context) {
  const own = !context;
  context = context || await browser.newContext({viewport: profile.viewport, deviceScaleFactor: 1});
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (profile.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", {rate: profile.cpu});
  if (profile.net) await cdp.send("Network.emulateNetworkConditions", {offline: false, latency: profile.net.latency,
    downloadThroughput: profile.net.down, uploadThroughput: profile.net.up});
  await page.route("https://www.gstatic.com/firebasejs/10.14.1/*", route => route.fulfill({contentType: "text/javascript",
    body: fs.readFileSync(path.join(SDK, path.basename(new URL(route.request().url()).pathname)))}));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({contentType: "text/css", body: ""}));
  const staticFetches = [];
  page.on("request", r => { if (/\/static-v[23]\//.test(r.url())) staticFetches.push(new URL(r.url()).pathname); });
  page.on("dialog", d => d.accept());
  await page.goto(`${ORIGIN}/index.html?emulator=1${mode.startsWith("static") ? "&bank=" + mode : ""}`);
  await page.waitForFunction(() => window.mathPracticeFirebase?.auth);
  const uid = await page.evaluate(async () => {
    const {auth} = window.mathPracticeFirebase;
    if (auth.currentUser) return auth.currentUser.uid;
    const token = JSON.stringify({sub: "perf-" + crypto.randomUUID(), email: "perf-" + crypto.randomUUID().slice(0, 8) + "@example.invalid", email_verified: true});
    return (await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token))).user.uid;
  });
  await rest("PATCH", `mpAccess/${uid}`, {role: "student", status: "approved", name: "合成", classId: CLASS, number: 1});
  const t0 = Date.now();
  await page.click("[data-role=student]");
  await page.waitForSelector("#student-view:not(.hidden)", {timeout: 120000});
  const login = Date.now() - t0;
  const loginFetches = staticFetches.length;
  const t1 = Date.now();
  const panel = page.locator("#student-free-settings");
  if (await panel.isHidden()) await page.locator(".student-mode:has(h3:text-is('フリー演習')) button").click();
  await panel.locator('[data-f="subject"]').selectOption("数学A");
  await panel.locator('[data-f="chapter"]').selectOption("場合の数と確率");
  // The v3 static format without prefetch needs one extra press to load the unit catalog.
  // The unit list appears when the catalog is loaded (background prefetch, or the 「単元目録を取得」 button as a fallback).
  await panel.locator('[data-f="units"] input').first().waitFor({timeout: 60000}).catch(() => {});
  if (!(await panel.locator('[data-f="units"] input').count())) {
    await panel.locator('[data-f="start"]').click();
    await panel.locator('[data-f="units"] input').first().waitFor({timeout: 120000});
  }
  await page.waitForTimeout(700);
  // Select the first unit only (set state directly; long unit lists may be partly scrolled out of view).
  await page.evaluate(() => {
    const panel = document.querySelector("#student-free-settings");
    panel.querySelector('[data-cur="open"]').click();
    panel.querySelector('[data-f="all"]').click();
    panel.querySelector('[data-f="units"] li[data-level="unit"] input').click();
  });
  const checkedBeforeStart = await page.evaluate(() => document.querySelectorAll('#student-free-settings [data-f="units"] li[data-level="unit"] > .cur-row input:checked').length);
  await panel.locator('[data-f="start"]').click();
  await page.waitForSelector("#practice-view:not(.hidden) .choice-button", {timeout: 120000});
  const firstQuestion = Date.now() - t1 - 700; // excludes the fixed 700 ms pause above
  const stats = await page.evaluate(() => ({...(window.mathPracticeBankStats || {})}));
  await page.close();
  if (own) await context.close();
  return {login, firstQuestion, loginFetches, fetchesToFirstQuestion: mode.startsWith("static") ? staticFetches.length : stats.reads,
    firestoreReads: stats.reads || 0, cacheHits: stats.cacheHits || 0, checkedBeforeStart, byCollection: {root: stats.mpCatalog || 0,
      pages: stats.mpCatalogPages || 0, units: stats.mpUnits || 0}};
}

(async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mp-perf-")), "release");
  writeRelease(release, dir);
  fs.writeFileSync(dir + ".report.json", JSON.stringify(release.report));
  require("node:child_process").execFileSync(process.execPath, [path.join(ROOT, "scripts/publish-bank.cjs"), "--project", PROJECT,
    "--dir", dir, "--report", dir + ".report.json", "--apply"], {env: {...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"}});
  await rest("PATCH", `mpClasses/${CLASS}`, {name: "PERF", schoolYear: 2026, active: true});
  await rest("PATCH", `mathPracticeMaterials/${MATERIAL}`, {title: "PERF", unit: "数学A", subject: "数学A", chapter: "場合の数と確率", published: true});
  const server = await serve();
  const browser = await chromium.launch({args: ["--proxy-bypass-list=<-loopback>"]});
  const results = {};
  for (const [name, profile] of Object.entries(PROFILES).filter(([n]) => !process.env.PROFILE || n === process.env.PROFILE)) {
    results[name] = {};
    for (const mode of process.env.PROFILE ? [] : ["static-v2", "static-v3"]) results[name][mode] = await measure(browser, profile, mode);
    const context = await browser.newContext({viewport: profile.viewport, deviceScaleFactor: 1});
    results[name]["firestore-v3-cold"] = await measure(browser, profile, "firestore", context);
    results[name]["firestore-v3-warm"] = await measure(browser, profile, "firestore", context);
    await context.close();
    console.error(name, JSON.stringify(results[name]));
  }
  await browser.close();
  server.close();
  const bytes = name => Buffer.byteLength(release.files[name]);
  const units = Object.keys(release.files).filter(n => /^[a-f0-9]{64}\.json$/.test(n));
  const out = {date: new Date().toISOString(), environment: "Firestore/Auth emulator, Chromium, synthetic 320 questions in 8 units",
    sizes: {rootBytes: bytes("manifest.json"), flatManifestBytes: Buffer.byteLength(STATIC["static-v2"]["manifest.json"]),
      unitBytesAvg: Math.round(units.reduce((s, n) => s + bytes(n), 0) / units.length)},
    profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, p]) => [k, {cpuSlowdown: p.cpu, rttMs: p.net?.latency ?? 0,
      downKbps: p.net ? Math.round(p.net.down * 8 / 1000) : null}])), results};
  fs.writeFileSync(process.env.PERF_OUT || path.join(ROOT, "docs", "delivery-timing-2026-12-14.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out.sizes));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
