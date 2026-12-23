// Superseded for totals by the measurement: measured-2026-12-23.json and day-cost.cjs.
// Firestore reads per day for 100 and 300 students (ESTIMATE, not a measurement).
//   node tests/load/weekly-read-estimate.cjs [--json OUT]
// Billing rules used: one read per returned document, an empty query = 1 read, and every document referenced by the
// Rules (get/exists/getAfter) = 1 read per request (the same document referenced twice in one request counts once).
// Reads are counted from the request sequence of the code (app.js, account-admin.js, class-records.js); the counts per
// request are the ones the emulator tests return (tests/weekly-multi-emulator.cjs). Emulators do not bill Rules reads,
// so those come from the Rules text: a student request reads mpAccess/{uid}, mpSettings/access, mpSettings/weeklyRelease
// and mpClasses/{classId} (4); a claim create also reads the challenge (5).
const scenario = {
  classSize: 40, challengesPerClass: 2, signInsPerStudent: 2, answersPerStudent: 30,
  weeklyOpensPerChallenge: 1.5, // the student opens the Weekly list (home status is read once per session and day)
  manualRankUpdates: 1, autoRankUpdates: 2, // average while the end screen is open (cap 5)
  averageRankAhead: 20, // entries ahead of a student outside the top 10 (half a class of 40)
  teacherRankingOpens: 3, teacherAutoUpdates: 10, // per challenge and day while the teacher's panel is open (cap 15)
  listReuse: 0.5, // share of list openings within 60 s of the home status (the list is reused, claims re-read)
};
const RULES_STUDENT = 4, RULES_CLAIM = 5;

function perStudentDay(s, version) {
  const k = s.challengesPerClass;
  // Sign-in (unchanged by this change apart from bounds): access + emergency (2), listeners' first snapshot (2),
  // published materials (≤10, bounded at 200), history difference (≥1) and the catalog root (1); Rules 2 per query.
  const signIn = s.signInsPerStudent * (2 + 2 + 10 + 1 + 1 + 2 * 2);
  // Learning records: 5 answers per write; no read-back (unchanged).
  const answers = 0;
  if (version === "before") {
    // One challenge per class (weekly/event). Home: event + claim (2 requests). Open: event + claim (2).
    // End screen: the whole day's ranking of the class (≤100 → classSize) once, and "クラス順位を見る" once.
    const home = 2 * (1 + RULES_STUDENT);
    const open = s.weeklyOpensPerChallenge * 2 * (1 + RULES_STUDENT);
    const start = RULES_CLAIM, finish = RULES_CLAIM;
    const rank = 2 * (s.classSize + RULES_STUDENT);
    return {signIn, answers, weekly: home + open + start + finish + rank, challenges: 1};
  }
  // After: k challenges. Home: list (k docs) + k claims (the legacy delivery check is remembered as absent on the
  // device for the day: ≤1 read per day, ignored here); opening the list reuses a list read within 60 s.
  const listOnly = k + RULES_STUDENT, claims = k * (1 + RULES_STUDENT);
  const home = listOnly + claims, open = s.weeklyOpensPerChallenge * ((1 - s.listReuse) * listOnly + claims);
  const perChallenge = RULES_CLAIM /* start */ + RULES_CLAIM /* finish */
    + (10 + RULES_STUDENT) + (s.averageRankAhead + RULES_STUDENT) // end screen: top 10 + entries ahead
    + s.manualRankUpdates * ((10 + RULES_STUDENT) + (s.averageRankAhead + RULES_STUDENT))
    + s.autoRankUpdates * (10 + RULES_STUDENT); // automatic: top 10 only
  return {signIn, answers, weekly: home + open + k * perChallenge, challenges: k};
}

function teacherDay(s, version, classes) {
  // Teacher home and class records (differential, unchanged): roster listener ≤40 + codes + KPIs, ~150 per class.
  const base = classes * 150;
  if (version === "before") return base + classes * 3 * (s.classSize + 2); // attendance list, 3 times
  const perChallenge = (s.teacherRankingOpens + s.teacherAutoUpdates) * (s.classSize + 2);
  return base + classes * (s.challengesPerClass * perChallenge + 2 * (20 + 2));
}

function estimate(students, version, s = scenario) {
  const classes = Math.ceil(students / s.classSize);
  const st = perStudentDay(s, version);
  const studentReads = students * (st.signIn + st.answers + st.weekly);
  const teacher = teacherDay(s, version, classes);
  return {students, classes, version, challengesPerClass: st.challenges,
    perStudent: {signIn: st.signIn, weekly: Math.round(st.weekly)}, teacher, total: Math.round(studentReads + teacher)};
}

// Unbounded reads removed by this change (first sign-in on a new device, administrator overview).
function bounds(students) {
  const docsPerStudentYear = 30 * 200 / 5; // 30 answers a day, 200 school days, 5 answers per record
  return {
    studentFirstSignIn: {before: "all records (no limit)", after: "≤ 1,800 records per sign-in (400 days, 300 × 6)",
      oneYearStudent: {before: docsPerStudentYear, after: Math.min(docsPerStudentYear, 1800)}},
    adminOverview: {before: students * docsPerStudentYear + " (all records after one year)", after: "≤ 2,000 (last 14 days)"},
    legacyInventory: {before: "all", after: "≤ 3,000"},
    materials: {before: "all", after: "≤ 200"},
  };
}

const rows = [];
for (const n of [100, 300]) for (const v of ["before", "after"]) rows.push(estimate(n, v));
// Same day, one challenge per class (the usual weekly rhythm), for comparison with the budget.
for (const n of [100, 300]) rows.push({...estimate(n, "after", {...scenario, challengesPerClass: 1}), version: "after (1 challenge/day)"});
const out = {kind: "estimate", budgetPerDay: 50000, scenario, rows, bounds: bounds(100),
  note: "Weekly day with every student taking every running challenge. 'before' has one challenge per class; 'after' two. Not a measurement."};
if (require.main === module) {
  console.log(JSON.stringify(out, null, 2));
  const i = process.argv.indexOf("--json");
  if (i > 0) require("node:fs").writeFileSync(process.argv[i + 1], JSON.stringify(out, null, 2) + "\n");
}
module.exports = {estimate, scenario};
