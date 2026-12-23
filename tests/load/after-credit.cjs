// What Math Practice costs once the free credit has ended, year by year. CALCULATED from measured steps, not measured.
//   node tests/load/after-credit.cjs [--json]
// Built on long-cost.cjs (measured reads per step, sizes and list prices). New here: the learning records of every year
// stay, so storage grows; reads saved by this change; saving mode; a free quota shared with nothing else.
const long = require("./long-cost.cjs"), measured = require("./measured-2026-12-23.json"), sizes = require("./long-2026-12-23.json");
const FREE = {reads: 50000, writes: 20000, storage: 1, egress: 10}, PRICE = {read: 0.03 / 1e5, write: 0.09 / 1e5, storage: 0.15, egress: 0.14};
const RECORDS_PER_YEAR = 6 * 20 * 11;     // documents of 5 answers: 6 a day, 20 days a month, 11 months (assumed)
const RECORD_BYTES = sizes.sizes.find(x => x.bank === "q50k" && x.records === 3000).rawBytes / 3000 + 1200; // measured body + calculated index entries
const LESS = {signIn: 2, teacherSignIn: 48};  // get + listener on the same document; the open class read twice (calculated from the billing rules)
const RANKING = measured.steps.after.weekly.by["mpClasses/weeklyEvents/boards/scores"] - 14; // whole class → ten best, once
function year(n, {students = 300, bank = "q100k", shared = true, saver = 0, keep = true, factor = 1}) {
  const have = Math.min(10000, RECORDS_PER_YEAR * Math.min(n, 3)), at = [600, 3000, 10000].find(r => r >= Math.min(have, 10000)) || 10000;
  const r = long.row(students, bank, at, "after", shared), classes = Math.ceil(students / 40);
  const less = students * 2 * LESS.signIn + classes * 2 * LESS.teacherSignIn;
  const day = r.day - less, weekly = r.weekly - less - (saver ? students * RANKING : 0);
  const stored = students * RECORDS_PER_YEAR * (keep ? n : Math.min(n, 3)) * RECORD_BYTES / 2 ** 30 + sizes.bank[bank].MB / 1024;
  const over = (x, f) => Math.max(0, x - f), cost = {
    reads: PRICE.read * (16 * over(day, FREE.reads) + 4 * over(weekly, FREE.reads)), writes: PRICE.write * 20 * over(r.writes, FREE.writes),
    storage: PRICE.storage * over(stored, FREE.storage), egress: PRICE.egress * over(r.egressGiB, FREE.egress)};
  const usd = factor * Object.values(cost).reduce((a, b) => a + b);
  return {year: n, students, bank, use: shared ? "共用端末" : "個人端末", saver, day: Math.round(day), weekly: Math.round(weekly), freeShare: Math.round(weekly / FREE.reads * 100) + "%", storageGiB: +stored.toFixed(2), egressGiB: r.egressGiB, usd: +usd.toFixed(2), cost};
}
const table = o => [1, 2, 3, 5].map(n => year(n, o));
module.exports = {year, table};
if (require.main === module) {
  const all = {"300人・10万問・共用端末・通常": table({}), "300人・10万問・共用端末・節約モード": table({saver: 1}), "200人・5万問・個人端末・通常": table({students: 200, bank: "q50k", shared: false}), "300人・通常・単価が2倍になった場合": table({factor: 2})};
  if (process.argv.includes("--json")) console.log(JSON.stringify(all, null, 1));
  else for (const [name, rows] of Object.entries(all)) { console.log(name); console.table(rows.map(({cost, ...x}) => x)); }
}
