// Superseded for totals by the measurement: measured-2026-12-23.json and day-cost.cjs.
// Firestore reads of a school day when the catalog grows (ESTIMATE from measured document counts, not a load test).
//   node tests/load/catalog-scale-estimate.cjs
// Measured with the real app and a stand-in database: documents read at sign-in (published materials, catalog pages, root).
// Added here: Rules look-ups. Every request also reads mpAccess/{uid} and mpSettings/access (2 per request); emulators
// and stand-ins do not show them. Weekly and teachers: tests/load/weekly-read-estimate.cjs.
const {estimate, scenario} = require("./weekly-read-estimate.cjs");
const RULES = 2, FREE = 50000;
const sizes = {"8,810": {materials: 17, pages: 21}, "30,760": {materials: 48, pages: 54}, "45,617": {materials: 66, pages: 72}};
const OTHER = 2 + 2 + 1 + 4 * RULES;             // access, emergency, two listeners, history difference and their look-ups
const signIn = (c, first) => c.materials + RULES + (1 + RULES) + OTHER + (first ? c.pages * (1 + RULES) : 0);
const practice = sessions => sessions * 3 * (1 + RULES); // three unit files not yet on the device per session
const rows = [];
for (const [questions, c] of Object.entries(sizes)) for (const students of [40, 200, 300]) {
  const normal = students * (2 * signIn(c, false) + practice(1));
  const release = students * (signIn(c, true) + signIn(c, false) + practice(1)); // every page changed (new device, new release)
  const w = estimate(students, "after", {...scenario, challengesPerClass: 1});
  const weekly = w.total - students * w.perStudent.signIn;
  rows.push({questions, students, "通常日": normal, "全教材の公開直後": release, "通常日+Weekly1件": normal + weekly,
    "無料枠に対する割合": [normal, release, normal + weekly].map(x => Math.round(x / FREE * 100) + "%").join(" / "),
    "書き込み/日": students * (30 / 5 + 3)});
}
if (require.main === module) console.table(rows);
module.exports = {signIn, sizes, rows};
