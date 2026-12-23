// Prints the common curriculum (curriculum-master.js) as Markdown: node scripts/curriculum-list.cjs > docs/curriculum-list.md
const C = require("../curriculum.js"), out = [];
const n = f => C.master.reduce((t, s) => t + f(s), 0), sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const sections = s => sum(s.chapters, c => c.sections.length), units = s => sum(s.chapters, c => sum(c.sections, x => x.units.length)), forms = s => sum(s.chapters, c => sum(c.sections, x => sum(x.units, u => u.forms.length)));
out.push("# 全科目の分類一覧（章 → 節 → 小単元 → 出題形式）", "", "`curriculum-master.js` から作成（`node scripts/curriculum-list.cjs > docs/curriculum-list.md`）。並びは画面の表示順です。", "",
  "| 科目 | 章 | 節 | 小単元 | 出題形式 |", "|---|---:|---:|---:|---:|", ...C.master.map(s => `| ${s.name} | ${s.chapters.length} | ${sections(s)} | ${units(s)} | ${forms(s)} |`),
  `| 合計 | ${n(s => s.chapters.length)} | ${n(sections)} | ${n(units)} | ${n(forms)} |`);
for (const s of C.master) {
  out.push("", "## " + s.name);
  for (const c of s.chapters) {
    out.push("", "### " + c.name, "");
    if (!c.sections.length) { out.push("（登録教材なし）"); continue; }
    out.push("| 節 | 小単元 | 出題形式 |", "|---|---|---|");
    for (const x of c.sections) x.units.forEach((u, i) => out.push(`| ${i ? "" : x.name} | ${u.name} | ${u.forms.map(f => f.name.replaceAll("|", "\\|")).join("／")} |`));
  }
}
console.log(out.join("\n"));
