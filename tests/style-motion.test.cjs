"use strict";
// 2026-12-23: WebKit's compositor crashed when a running filter animation was removed (the last answer of a practice →
// back to the home screen). Only properties painted by the page itself may be animated. docs/webkit-stability.md
const assert = require("node:assert/strict"), test = require("node:test"), fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, ".."), files = ["", "shell/", "growth/", "training/", "cover/"].flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => /\.(css|html|js|svg)$/.test(f)).map(f => d + f));
const PAINTED = new Set(["background-color", "border-color", "box-shadow", "color", "width"]);
function wrong(text) {
  const out = [];
  for (const [, v] of text.matchAll(/(?<![\w-])transition:\s*([^;}"'`]+)/g)) for (const part of v.replace("!important", "").split(",")) { const p = part.trim().split(/\s+/)[0]; if (p !== "none" && !PAINTED.has(p)) out.push(v.trim()); }
  for (const [m] of text.matchAll(/@keyframes[^{]*|(?<![\w-])animation:(?!\s*none)\s*[^;}"'`]+|\.animate\(/g)) out.push(m.trim());
  return out;
}
test("no transition or animation that the compositor runs by itself", () => {
  for (const f of files) assert.deepEqual(wrong(fs.readFileSync(path.join(root, f), "utf8")), [], f);
});
test("the check finds the cases that crashed", () => {
  for (const bad of ["a{transition:.18s}", "a{transition:all .2s}", "a{transition:box-shadow .1s,filter .14s}", "a{transition:transform .1s}", "a{animation:x 1s}"]) assert.equal(wrong(bad).length > 0, true, bad);
});
