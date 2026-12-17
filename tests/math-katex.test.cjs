const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const katex = require("../vendor/katex-0.19.1/katex.min.js");
const legacy = require("../math-render.js");
const { create, normalize } = require("../math-katex-renderer.js");
const math = create(katex, legacy);

test("pinned local renderer supports existing fractions, radicals, vectors and Japanese", () => {
  assert.equal(katex.version, "0.19.1");
  for (const source of [
    String.raw`\frac{2\vec{a}+3\vec{b}}{5}`,
    String.raw`\sqrt{\frac{3}{2}}`,
    String.raw`\overrightarrow{AB}\cdot\overrightarrow{BC}=|\vec{a}||\vec{b}|\cos θ`,
    String.raw`\left(\frac{1}{2},-3\right)^{2}`,
    String.raw`\overrightarrow{AQ}=(Qの座標)-(Aの座標)`
  ]) {
    const html = math.renderFragment(source);
    assert.match(html, /<math/);
    assert.match(html, /class="katex"/);
    assert.doesNotMatch(html, /katex-error/);
  }
  assert.equal(normalize("Aの座標"), String.raw`A\text{の座標}`);
});
test("legacy non-math and plain history remain unchanged", () => {
  for (const input of ["<script>sample</script>", "通常の問題", "値は $5$"]) {
    assert.equal(math.render(input, undefined), legacy.render(input, undefined));
  }
  const question = String.raw`$\vec{a}=\frac{1}{2}$`;
  assert.equal(math.plain(question, "texlite1"), legacy.plain(question, "texlite1"));
  assert.match(legacy.render(question, "texlite1"), /mp-math/);
});
test("rejects active TeX commands, malformed and oversized input safely", () => {
  let failures = 0;
  const m = create(katex, legacy, () => failures++);
  for (const tex of [
    String.raw`\href{javascript:alert(1)}{x}`,
    String.raw`\includegraphics{https://example.invalid/a}`,
    String.raw`\htmlId{test}{x}`,
    String.raw`\gdef\x{y}\x`,
    String.raw`\frac{1}`, "x".repeat(4097)
  ]) {
    assert.throws(() => m.renderFragment(tex));
    assert.doesNotMatch(m.render("$" + tex + "$", "texlite1"), /<a\b|<img\b|<script\b/i);
  }
  assert.equal(failures, 6);
});
test("vendor manifest checks every font, and CSS references only present fonts", () => {
  const root = path.resolve(__dirname, "../vendor/katex-0.19.1");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  for (const [name, digest] of Object.entries(manifest.sha256)) {
    const bytes = fs.readFileSync(path.join(root, name));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, name);
  }
  const css = fs.readFileSync(path.join(root,"katex.min.css"),"utf8");
  const fonts = [...css.matchAll(/url\((fonts\/[^)]+)\)/g)].map(m=>m[1]);
  assert.equal(fonts.length, 20);
  for (const font of fonts) assert.ok(manifest.sha256[font]);
});
