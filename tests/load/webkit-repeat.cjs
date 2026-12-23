"use strict";
// Repeats tests/large-catalog-browser.cjs and counts EVERY outcome: one failure in N is a failure rate, not a pass.
//   BROWSERS=webkit UNITS=12 node tests/load/webkit-repeat.cjs 15 [script]
const {spawn, execSync} = require("node:child_process"), path = require("node:path"), fs = require("node:fs");
const [times = "10", script = path.join(__dirname, "../large-catalog-browser.cjs")] = process.argv.slice(2);
const memory = () => { try { return execSync("ps -eo rss,comm", {encoding: "utf8"}).split("\n").reduce((o, l) => { const m = l.trim().match(/^(\d+)\s+(.*)$/); if (m && /WebKit|MiniBrowser|WPE|chrom|headless/i.test(m[2])) o[m[2].slice(0, 15)] = (o[m[2].slice(0, 15)] || 0) + Math.round(m[1] / 1024); return o; }, {}); } catch { return {}; } };
(async () => {
  const out = [];
  for (let i = 1; i <= Number(times); i++) {
    const started = Date.now(), peak = {}; let text = "";
    const child = spawn("node", [script], {env: {...process.env, DEBUG: "pw:browser*"}});
    child.stdout.on("data", d => { text += d; }); child.stderr.on("data", d => { text += d; });
    const timer = setInterval(() => { for (const [k, v] of Object.entries(memory())) peak[k] = Math.max(peak[k] || 0, v); }, 500);
    const code = await new Promise(r => child.on("close", r)); clearInterval(timer);
    const lines = text.split("\n"), steps = lines.filter(l => l.startsWith("STEP ")).map(l => l.slice(5));
    const row = {run: i, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000), peakMB: peak};
    if (code) { row.last = steps.slice(-4); const at = steps.findIndex(x => /PAGE ERROR/.test(x)); row.around = at < 0 ? [] : steps.slice(Math.max(0, at - 14), at + 6); row.why = lines.filter(l => /crash|Error|closed|exceeded|assert|signal|GPU|EGL|memory|terminated/i.test(l) && !/STEP/.test(l)).slice(0, 6).map(l => l.slice(0, 260)); if (process.env.OUT) fs.writeFileSync(path.join(process.env.OUT, "fail-" + i + ".log"), text); }
    row.left = Number(text.match(/stopped while leaving (\d+)/)?.[1] || 0); out.push(row); console.log(JSON.stringify(row));
  }
  const bad = out.filter(r => !r.ok).length; console.log(`RESULT units=${process.env.UNITS || 12} failed ${bad} of ${out.length}`); process.exitCode = bad ? 1 : 0;
})();
