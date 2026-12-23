// TRIAL on the Firestore emulator only (docs/attempt-archive.md): copies finished months of the learning records into one
// document per student and month, reads it back and compares it with the originals. There is no delete in this program.
//   archive(db, {until}) → every month up to `until` (YYYY-MM); restore(db, uid) → the student's records from the archive
"use strict";
const Z = require("../attempt-archive.js");
const RAW = "mathPracticeAttempts", ARCHIVE = "mpAttemptArchives";
function emulatorOnly() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !/^demo-/.test(process.env.GCLOUD_PROJECT || "")) throw Error("STOP: this trial runs on the emulator only");
}
const next = m => { const [y, n] = m.split("-").map(Number); return n === 12 ? y + 1 + "-01" : y + "-" + String(n + 1).padStart(2, "0"); };
async function archive(db, {until, stamp, log = () => {}, hook = () => {}, keepMonths = 3, today = new Date().toISOString().slice(0, 10)}) {
  emulatorOnly();
  let oldest = today.slice(0, 7); for (let i = 0; i < keepMonths; i++) { const [y, n] = oldest.split("-").map(Number); oldest = n === 1 ? y - 1 + "-12" : y + "-" + String(n - 1).padStart(2, "0"); }
  if (!(until < oldest)) throw Error("STOP: the last " + keepMonths + " months stay as they are");
  const stats = {reads: 0, writes: 0, records: 0, documents: 0, already: 0}, first = await db.collection(RAW).orderBy("date").limit(1).get();
  if (first.empty) return stats;
  for (let m = first.docs[0].get("date").slice(0, 7); m <= until; m = next(m)) {
    const people = new Map(); let last = null;
    for (;;) {
      let q = db.collection(RAW).where("date", ">=", m + "-01").where("date", "<=", m + "-31").orderBy("date").limit(1000); if (last) q = q.startAfter(last);
      const s = await q.get(); stats.reads += s.size;
      for (const d of s.docs) { const uid = d.get("uid"); (people.get(uid) || people.set(uid, []).get(uid)).push({id: d.id, data: d.data()}); }
      if (s.size < 1000) break; last = s.docs.at(-1);
    }
    for (const [uid, list] of people) {
      // What earlier runs archived: a record that arrived later goes into a further part; nothing is written twice.
      const old = await db.collection(ARCHIVE).where("uid", "==", uid).where("month", "==", m).get(); stats.reads += Math.max(1, old.size);
      const kept = new Map(); for (const d of old.docs) for (const r of await Z.unpack(new Uint8Array(d.get("data")))) kept.set(r.id, r);
      const same = list.filter(r => kept.has(r.id)); if (same.length && await Z.digest(same) !== await Z.digest(same.map(r => kept.get(r.id)))) throw Error("STOP: an archived record differs from the original");
      stats.already += same.length;
      const fresh = list.filter(r => !kept.has(r.id)); if (!fresh.length) continue;
      let part = old.size;
      for (const p of await Z.pack(fresh)) {
        const ref = db.collection(ARCHIVE).doc(`${uid}_${m}_${part}`);
        await ref.create({uid, month: m, part: part++, n: p.n, answers: p.answers, classes: p.classes, digest: p.digest, data: Buffer.from(p.data), createdAt: stamp()});
        stats.writes++; stats.documents++; stats.records += p.n; await hook(ref.id);
      }
      // Independent check: everything read again from the server.
      const back = await db.collection(ARCHIVE).where("uid", "==", uid).where("month", "==", m).get(); stats.reads += back.size;
      const all = (await Promise.all(back.docs.map(d => Z.unpack(new Uint8Array(d.get("data")))))).flat(), ids = new Set(list.map(r => r.id));
      if (all.length !== new Set(all.map(r => r.id)).size || await Z.digest(all.filter(r => ids.has(r.id))) !== await Z.digest(list)) throw Error("STOP: read-back differs " + m);
    }
    log(m, people.size);
  }
  return stats;
}
async function restore(db, uid, time) {
  const s = await db.collection(ARCHIVE).where("uid", "==", uid).get();
  return (await Promise.all(s.docs.map(d => Z.unpack(new Uint8Array(d.get("data")), time)))).flat();
}
module.exports = {archive, restore, RAW, ARCHIVE};
