"use strict";
// The same archive code in real browsers: packed here, restored there, and the other way round.
const assert = require("node:assert/strict"), http = require("node:http"), pw = require("playwright"), path = require("node:path");
const Z = require("../attempt-archive.js"), F = require("./fixtures/attempt-records.cjs");
(async () => {
  const list = F.student("u", "c", F.bank(100000), {start: Date.UTC(2026, 3, 1), days: 30, seed: 3, odd: 0.1}), [p] = await Z.pack(list), server = http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end("ok"); }).listen(0, "127.0.0.1");
  await new Promise(r => server.on("listening", r)); // crypto.subtle needs a secure address (localhost)
  for (const name of (process.env.BROWSERS || "chromium").split(",")) {
    const browser = await pw[name].launch(name === "chromium" && process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {}), page = await browser.newPage();
    await page.goto("http://localhost:" + server.address().port); await page.addScriptTag({path: path.join(__dirname, "../attempt-archive.js")});
    if (name === "chromium") await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", {rate: 4});
    const out = await page.evaluate(async b => { const Z = MathPracticeAttemptArchive, t = performance.now(), back = await Z.unpack(new Uint8Array(b)), ms = performance.now() - t, again = await Z.pack(back); return {n: back.length, digest: await Z.digest(back), ms, again: [...again[0].data]}; }, [...p.data]);
    assert.equal(out.n, list.length); assert.equal(out.digest, p.digest); assert.equal(await Z.digest(await Z.unpack(new Uint8Array(out.again))), p.digest);
    console.log(name, out.n, "records restored in", Math.round(out.ms) + "ms"); await browser.close();
  }
  server.close();
})().catch(e => { console.error(e); process.exit(1); });
