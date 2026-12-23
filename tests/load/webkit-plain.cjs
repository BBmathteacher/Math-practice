"use strict";
// Control: no app. A page with a list of buttons that is redrawn, clicked and reloaded for about as long as the app test.
const {webkit} = require("playwright"), http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const html = `<!doctype html><meta name=viewport content="width=device-width"><style>button{padding:12px;margin:4px;border-radius:10px}</style><div id=a></div><script>let n=0;function draw(){a.innerHTML=Array.from({length:60},(_,i)=>"<button data-i="+i+">"+(n*61+i)+"</button><p>"+"本文 ".repeat(20)+"</p>").join("");n++}a.onclick=draw;draw()</script>`;
const server = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(html); }).listen(0, "127.0.0.1", async () => {
  const context = await webkit.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "plain-")), {viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}), page = await context.newPage(), t = Date.now();
  page.on("crash", () => console.log("STEP PAGE CRASHED"));
  try { while (Date.now() - t < 14000) { await page.goto("http://localhost:" + server.address().port); for (let i = 0; i < 25; i++) { console.log("STEP click " + i); await page.locator("button").nth(i % 7).click(); await page.waitForTimeout(60); } } }
  catch (e) { console.error(e.message); process.exitCode = 1; }
  await context.close().catch(() => {}); server.close(); server.closeAllConnections();
});
