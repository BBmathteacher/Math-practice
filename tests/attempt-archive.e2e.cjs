"use strict";
// The trial on the emulator: 40 students and 5 months, interruption, repetition, late records, full restore.
// firebase emulators:exec --only firestore --project demo-math-practice "node tests/attempt-archive.e2e.cjs"
const assert = require("node:assert/strict"), {initializeApp} = require("firebase-admin/app"), {getFirestore, Timestamp, FieldValue} = require("firebase-admin/firestore");
const F = require("./fixtures/attempt-records.cjs"), Z = require("../attempt-archive.js"), T = require("../scripts/attempt-archive-trial.cjs");
(async () => {
  initializeApp({projectId: "demo-math-practice"}); const db = getFirestore(), questions = F.bank(100000), START = Date.UTC(2026, 3, 1), all = [];
  for (let i = 0; i < 40; i++) all.push(...F.student("s" + i, "2026-" + i % 2, questions, {start: START, days: 150, perDay: 3, seed: 900 + i, odd: i % 5 ? 0 : 0.1}));
  const live = v => v?.toMillis ? new Timestamp(v.seconds, v.nanoseconds) : Array.isArray(v) ? v.map(live) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, live(x)])) : v;
  const put = async rows => { for (let i = 0; i < rows.length; i += 300) { const b = db.batch(); for (const r of rows.slice(i, i + 300)) b.create(db.collection(T.RAW).doc(r.id), live(r.data)); await b.commit(); } };
  const lateOnes = all.filter(r => r.data.date < "2026-06-01").filter((_, i) => i % 97 === 0), early = all.filter(r => !lateOnes.includes(r)); await put(early);
  const raw = async () => (await db.collection(T.RAW).get()).docs.map(d => ({id: d.id, data: d.data()})), before = await Z.digest(await raw()), o = {until: "2026-06", today: "2026-12-23", stamp: () => FieldValue.serverTimestamp()};
  await assert.rejects(T.archive(db, {...o, until: "2026-09"}), /stay as they are/);
  let n = 0; await assert.rejects(T.archive(db, {...o, hook: () => { if (++n === 25) throw Error("cut"); }}), /cut/);
  const t = Date.now(), one = await T.archive(db, o); console.log("archive", JSON.stringify(one), Date.now() - t + "ms");
  assert.ok(one.already > 0);
  const two = await T.archive(db, o); assert.equal(two.writes, 0);
  await put(lateOnes); const three = await T.archive(db, o); assert.equal(three.records, lateOnes.length); assert.ok(three.writes);
  // Every record of the archived months, from the archive alone, with the database's own time type.
  const target = all.filter(r => r.data.date < "2026-07-01"), back = []; for (let i = 0; i < 40; i++) back.push(...await T.restore(db, "s" + i, (s, ns) => new Timestamp(s, ns)));
  assert.equal(back.length, target.length); assert.equal(await Z.digest(back), await Z.digest(target));
  // Written back into an empty collection and read again: the same documents.
  for (let i = 0; i < back.length; i += 300) { const b = db.batch(); for (const r of back.slice(i, i + 300)) b.create(db.collection("restored").doc(r.id), r.data); await b.commit(); }
  assert.equal(await Z.digest((await db.collection("restored").get()).docs.map(d => ({id: d.id, data: d.data()}))), await Z.digest(target));
  assert.equal(await Z.digest((await raw()).filter(r => !lateOnes.some(l => l.id === r.id))), before, "the original records are untouched");
  console.log("ok", back.length, "records restored exactly"); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
