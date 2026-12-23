// Reads, writes, storage and monthly cost for 40-300 students, 50,000 / 100,000 questions and 600 / 3,000 / 10,000
// records (documents of 5 answers) per student, before (e303f0e) and after (the monthly state).
//   node tests/load/long-cost.cjs
// Measured: reads of every step (measured-2026-12-23.json), history reads, data volume and times (long-2026-12-23.json).
// Assumed: `use`. List prices (no regional discount or surcharge except egress, taken at the Tokyo rate).
const {steps} = require("./measured-2026-12-23.json"), long = require("./long-2026-12-23.json");
const use = {signIns: 2, records: 6, newUnits: 5, classSize: 40, teacherSignIns: 2, days: 20, weeklyDays: 4, saveEvery: 10, karte: 2};
const price = {read: 0.03 / 1e5, write: 0.09 / 1e5, storage: 0.15, egress: 0.14}, free = {read: 50000, write: 20000, storage: 1, egress: 10};
const INDEX = 1200; // bytes of the 8 index entries of a record (calculated)
function row(students, bank, records, version, shared) {
  const speed = long.speed.find(x => x.bank === bank && Number(x.records) === records && x.app === version), size = long.sizes.find(x => x.bank === bank && x.records === records);
  const m = steps[version], at = shared ? "signout" : "same", base = m[shared ? "afterSignOut" : "sameDevice"], classes = Math.ceil(students / use.classSize), after = version === "after";
  // A device that cannot store the history (over the browser's 5 MB) reads the capped 1,800 records at every sign-in.
  const lost = !shared && speed[at].records >= 600, history = lost ? 1800 : speed[at].records, pages = Math.max(1, Math.ceil((history + 1) / 300));
  const saves = after ? use.records / use.saveEvery : 0;
  const signIn = base.reads - base.by.mathPracticeAttempts + history + pages * 2 + (after && shared ? 6 : 0) + (after ? 1 : 0); // state 2 + Rules 4; the switch 1
  const student = use.signIns * signIn + use.records * 2 + use.newUnits * 3 + saves * 5 + (after ? (use.karte * (size.months + 2) + 6) / use.days : 0);
  const teacher = use.teacherSignIns * m.teacherSignIn.reads, day = students * student + classes * teacher;
  const weekly = day + students * m.weekly.reads + classes * m.teacherRanking245s.reads;
  const writes = students * (use.records + saves * 2 + (after ? 3 / use.days : 0));
  const storage = (long.bank[bank].MB * 1e6 + students * (size.rawBytes + records * INDEX + (after ? size.stateBytes + size.recentBytes + size.seenBytes + size.monthBytes : 0))) / 2 ** 30;
  const kb = lost ? 3863 : speed[at].KB, egress = students * use.days * (use.signIns * kb + use.newUnits * long.bank[bank].MB * 1e3 / long.bank[bank].units) * 1024 / 2 ** 30;
  // Class figures of a month: every record of the month once, 8 marks and 1 figure written per class.
  const classMonth = after ? price.read * (students * use.records * use.days + classes * 40) + price.write * classes * 9 : 0;
  const over = (x, f) => Math.max(0, x - f);
  const cost = {reads: price.read * ((use.days - use.weeklyDays) * over(day, free.read) + use.weeklyDays * over(weekly, free.read)), writes: price.write * use.days * over(writes, free.write), storage: price.storage * over(storage, free.storage), egress: price.egress * over(egress, free.egress), classMonth};
  return {students, bank, records, use: shared ? "shared" : "own", version, day: Math.round(day), weekly: Math.round(weekly), writes: Math.round(writes), storageGiB: +storage.toFixed(2), egressGiB: +egress.toFixed(1),
    usd: +Object.values(cost).reduce((a, b) => a + b).toFixed(2), signInSec: +(speed[at].home_ms / 1000).toFixed(1), cost};
}
// Building the first state of students who already have records (once).
const build = (students, bank, records) => { const s = long.sizes.find(x => x.bank === bank && x.records === records); return {reads: Math.round(students * (records + 2 * records / 300 + 3 * s.months + 10)), writes: students * s.buildWrites}; };
if (require.main === module) {
  for (const shared of [true, false]) console.table([40, 200, 300].flatMap(n => ["q50k", "q100k"].flatMap(b => [600, 3000, 10000].flatMap(r => ["before", "after"].map(v => { const {cost, ...x} = row(n, b, r, v, shared); return x; })))));
  console.table([600, 3000, 10000].map(r => ({records: r, ...build(300, "q50k", r)})));
}
module.exports = {row, build};
