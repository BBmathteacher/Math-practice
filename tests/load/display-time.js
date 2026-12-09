// Initial display time of the student screen (time from pressing ログイン to 「Firebase同期済み」),
// Ver.1.2 app (BASE_OLD) vs this app (BASE_NEW), on the data left by firestore-load.js (emulators).
//   FIREBASE_SDK_DIR=<node_modules/firebase> BASE_OLD=http://127.0.0.1:5174 BASE_NEW=http://127.0.0.1:5173 node tests/load/display-time.js
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const SDK = process.env.FIREBASE_SDK_DIR, PROJECT = "demo-mathpractice", RUNS = +process.env.RUNS || 3;
async function open(browser, ctx) {
  ctx = ctx || await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await ctx.route(/www\.gstatic\.com\/firebasejs\/10\.14\.1\/(firebase-[a-z]+-compat\.js)/, route => route.fulfill({ contentType: "application/javascript", body: fs.readFileSync(path.join(SDK, route.request().url().match(/(firebase-[a-z]+-compat\.js)/)[1])) }));
  await ctx.route(/\/firebase-config\.js/, r => r.fulfill({ contentType: "application/javascript", body: `window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"fake-api-key",authDomain:"${PROJECT}.firebaseapp.com",projectId:"${PROJECT}",appId:"demo"};` }));
  return ctx;
}
async function measure(ctx, base, email) {
  const page = await ctx.newPage();
  await page.goto(base + "/?emulator=1");
  await page.waitForFunction(() => /準備完了|未ログイン/.test(document.getElementById("save-status").textContent));
  let t = Date.now();
  await page.click('[data-role="student"]');
  await page.waitForSelector("#auth-dialog[open], #student-view:not(.hidden)");
  if (await page.locator("#auth-dialog[open]").count()) {   // not signed in on this device yet
    await page.fill('#auth-form [name="email"]', email); await page.fill('#auth-form [name="password"]', "load-test-pass");
    t = Date.now();
    await page.click("#auth-submit");
  }
  await page.waitForFunction(() => /同期済み/.test(document.getElementById("save-status").textContent), null, { timeout: 120000 });
  await page.waitForSelector("#student-view:not(.hidden)");
  const ms = Date.now() - t, stats = await page.evaluate(() => window.mathPracticeSyncStats || null);
  await page.close();
  return { ms, stats };
}
(async () => {
  const browser = await chromium.launch(), out = { old: [], first: [], repeat: [] };
  for (let i = 0; i < RUNS; i++) {
    const email = `load-student-${200 + i}@example.test`;
    out.old.push(await measure(await open(browser), process.env.BASE_OLD, email));
    const ctx = await open(browser);
    out.first.push(await measure(ctx, process.env.BASE_NEW, email));
    out.repeat.push(await measure(ctx, process.env.BASE_NEW, email));
  }
  const med = a => a.map(x => x.ms).sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(JSON.stringify({ runs: RUNS, medianMs: { v12: med(out.old), v13FirstVisit: med(out.first), v13RepeatVisit: med(out.repeat) }, samples: out }, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(2); });
