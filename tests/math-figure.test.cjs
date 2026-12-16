// 数学C ベクトル: texlite1 vectors and question figures (synthetic data only).
const assert = require("node:assert/strict");
const test = require("node:test");
const {createHash, webcrypto} = require("node:crypto");
const Figure = require("../math-figure.js");
const MathText = require("../math-render.js");
const {checkImport} = require("../import-check.js");
const {build} = require("../question-bank-build.cjs");
const {snapshotHash} = require("../question-bank-audit.cjs");
const {create} = require("../question-bank.js");

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = `<svg ${NS} viewBox="0 0 240 120" fill="none" font-size="13"><path d="M18 100L120 20" stroke="#1f2433" stroke-width="1.6"/><g font-style="italic"><text x="12" y="112" fill="#1f2433">A</text></g></svg>`;
const figure = {svg, alt: "合成の図"};

test("figure check accepts plain drawing SVG and refuses anything active or oversized", () => {
  assert.equal(Figure.problem(figure), "");
  const bad = [
    `<svg ${NS}><script>alert(1)</script></svg>`,
    `<svg ${NS} onload="x"></svg>`,
    `<svg ${NS}><path fill="url(javascript:x)"/></svg>`,
    `<svg ${NS}><foreignObject></foreignObject></svg>`,
    `<svg ${NS}><image href="https://example.invalid/x.png"/></svg>`,
    `<svg ${NS}></svg><svg ${NS}></svg>`,
    `<svg ${NS}><text>a</svg>`,
    `<svg ${NS}><text>a &x; b</text></svg>`,
    `<svg><path d="M0 0"/></svg>`,
    `<svg ${NS}><path d="${"M0 0".repeat(1100)}"/></svg>`,
  ];
  for (const s of bad) assert.notEqual(Figure.problem({svg: s, alt: "x"}), "", s.slice(0, 60));
  assert.notEqual(Figure.problem({svg, alt: ""}), "");
  assert.notEqual(Figure.problem({svg, alt: "x", extra: 1}), "");
  const html = Figure.html({figure});
  assert.match(html, /^<figure class="mp-figure"><img src="data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  assert.ok(!/<svg/.test(html));
  assert.equal(Figure.html({figure: {svg: `<svg ${NS} onload="x"></svg>`, alt: "x"}}), "");
});

test("texlite1 draws vectors and upright cos, plain text keeps them readable", () => {
  const html = MathText.render("$\\overrightarrow{AB}=2\\vec{a}$, $\\cos 30°$", "texlite1");
  assert.match(html, /<span class="mp-vec"><i>A<\/i><i>B<\/i><\/span>=2<span class="mp-vec"><i>a<\/i><\/span>/);
  assert.match(html, /<span class="mp-fn">cos<\/span>/);
  assert.equal(MathText.plain("$\\overrightarrow{AB}\\cdot\\vec{a}=\\sqrt{x^{2}+1},\\ \\cos θ$", "texlite1"), "AB⃗·a⃗=√(x^2+1), cos θ");
  // earlier 数学Ⅱ output is unchanged
  assert.equal(MathText.plain("$x^{2}-\\frac{1}{2}$", "texlite1"), "x^2-(1)/(2)");
});

const question = extra => ({id: "c-1", originalId: "C-01(1)", kind: "類題", materialId: "fixture-c", problemNumber: "1(1)",
  text: "合成問題 $\\vec{a}$", choices: ["1", "2", "3", "4"], answer: 0, explanation: "答え：1", mathFormat: "texlite1",
  classification: {subject: "数学C", chapter: "ベクトル", section: "平面上のベクトル", subunit: "ベクトルの演算"}, ...extra});
const pkg = q => ({schemaVersion: 2, materials: [{id: "fixture-c", title: "合成", subject: "数学C", chapter: "ベクトル"}],
  originals: [{id: "C-01(1)", materialId: "fixture-c"}], questions: [q]});

test("import accepts an optional valid figure and refuses an unsafe one", () => {
  const {rows} = checkImport(pkg(question({figure})));
  assert.deepEqual(rows[0].figure, figure);
  assert.equal(checkImport(pkg(question())).rows[0].figure, undefined);
  assert.throws(() => checkImport(pkg(question({figure: {svg: `<svg ${NS}><script/></svg>`, alt: "x"}}))), /不正な問題/);
});

test("release keeps the figure, the app loader accepts it, and snapshots without figures are unchanged", async () => {
  const row = {...checkImport(pkg(question({figure}))).rows[0], published: true};
  const {manifest, files} = build([row], [row.id]);
  const unit = manifest.units[0];
  assert.deepEqual(JSON.parse(files[unit.file])[0].figure, figure);
  assert.throws(() => build([{...row, figure: {svg: "<svg/>", alt: "x"}}], [row.id]), /Invalid approved question/);
  const bank = create("https://fixture.invalid/", {subtle: webcrypto.subtle, fetcher: async url =>
    url.pathname === "/manifest.json" ? Response.json(manifest) : new Response(files[url.pathname.slice(1)])});
  await bank.open();
  const [q] = await bank.questions([row.id]);
  assert.deepEqual(q.figure, figure);
  const plain = {...row}; delete plain.figure;
  const legacy = createHash("sha256").update(JSON.stringify([plain.id, plain.originalId, plain.materialId, plain.subject,
    plain.chapter, plain.section, plain.subunit, plain.kind, plain.text, plain.choices, plain.answer, plain.explanation,
    plain.mathFormat].map(v => v ?? null))).digest("hex");
  assert.equal(snapshotHash(plain), legacy);
  assert.notEqual(snapshotHash(row), legacy);
  // an export may list the figure's keys in another order: same hash; a changed figure: another hash
  assert.equal(snapshotHash({...row, figure: {alt: figure.alt, svg: figure.svg}}), snapshotHash(row));
  assert.notEqual(snapshotHash({...row, figure: {...figure, alt: "別の図"}}), snapshotHash(row));
});
