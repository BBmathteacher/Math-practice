// Reads and cost of a month for 100-300 students, from the measured steps (measured-2026-12-23.json).
//   node tests/load/day-cost.cjs
// Assumed, not measured: the numbers in `use`. Price: list price beyond the free 50,000 reads a day; it differs by region.
const {steps} = require("./measured-2026-12-23.json");
const use = {signIns: 2, answerWrites: 6, newUnits: 5, classSize: 40, teacherSignIns: 2, normalDays: 16, weeklyDays: 4};
const FREE = 50000, PRICE = 0.03 / 100000;
function day(version, students, {shared, weekly, records = 60, newPages = 0}) {
  const m = steps[version], classes = Math.ceil(students / use.classSize), extra = shared ? records - 60 : 0;
  const student = use.signIns * (m[shared ? "afterSignOut" : "sameDevice"].reads + extra) + use.answerWrites * 2 + use.newUnits * 3
    + (weekly ? m.weekly.reads : 0) + newPages * 3 * (shared && version === "before" ? 0 : 1);
  return Math.round(students * student + classes * (use.teacherSignIns * m.teacherSignIn.reads + (weekly ? m.teacherRanking245s.reads : 0)));
}
const month = (version, students, o) => PRICE * (use.normalDays * Math.max(0, day(version, students, {...o, weekly: false}) - FREE) + use.weeklyDays * Math.max(0, day(version, students, {...o, weekly: true}) - FREE));
if (require.main === module) {
  const rows = [];
  for (const students of [100, 200, 300]) for (const [name, o] of [["own device", {shared: false}], ["shared device, sign-out each time", {shared: true}], ["shared, 600 records per student", {shared: true, records: 600}]])
    for (const v of ["before", "after"]) rows.push({students, use: name, version: v, normalDay: day(v, students, o), weeklyDay: day(v, students, {...o, weekly: true}), usdPerMonth: month(v, students, o).toFixed(2)});
  console.table(rows);
  console.log("Release day, all 72 catalog pages new, 300 own devices:", day("after", 300, {shared: false, newPages: 72}), "/ 15 pages new:", day("after", 300, {shared: false, newPages: 15}));
}
module.exports = {day, month};
