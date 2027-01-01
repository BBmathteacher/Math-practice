/* First-answer accuracy of a class per month, unit, original question and question, kept for years.
 *
 * Built in a teacher's browser from the raw learning records (create-only), never from figures a student's browser
 * calculated. Each answer is graded again from the choice and the catalog's key.
 *   mpClassMonths/{class}_{month}   the figures; created once and never changed or deleted (Rules). No student ID.
 *   mpClassFirst/{class}_{0..7}     which questions each student has answered up to `through`; staff of the class only.
 * Months are closed one after the other. Both documents are written in one batch and `through` only moves forward, so an
 * interrupted run continues with the next month and a second run cannot count a month twice.
 * Stored figures keep the IDs of the time. learning-links.js says which IDs and unit names belong together after a
 * revision or a replacement, and is applied when reading. */
(function (root) {
  "use strict";
  const SHARDS = 8, DEFINITION = "first-recorded-answer-per-student-material-question-in-class; review-only-first-excluded";
  const reviewModes = new Set(["freeRetry", "weeklyRetry", "retry", "spaced", "weak"]);
  const shardOf = uid => { let h = 0; for (const ch of uid) h = Math.imul(h, 31) + ch.charCodeAt(0) | 0; return (h >>> 0) % SHARDS; };
  const nextMonth = m => { const [y, n] = m.split("-").map(Number); return n === 12 ? (y + 1) + "-01" : y + "-" + String(n + 1).padStart(2, "0"); };
  const add = (pair, ok) => { pair[0]++; pair[1] += ok ? 1 : 0; };

  // answers: expanded rows of the month; seen(uid): the student's marks; lookup(questionId): {originalId, answer} or null.
  function build(answers, seen, lookup) {
    const body = {v: 1, definition: DEFINITION, a: [0, 0], f: [0, 0], review: 0, mismatch: 0, unverified: 0, units: []};
    const units = new Map(), ids = new Set(), people = new Set();
    for (const h of [...answers].sort((x, y) => (x.answeredAt || 0) - (y.answeredAt || 0) || String(x.id).localeCompare(String(y.id)))) {
      if (!h.id || ids.has(h.id) || !h.uid || !h.questionId || !h.materialId || typeof h.correct !== "boolean") continue;
      ids.add(h.id);
      const q = lookup(h.questionId), marks = seen(h.uid), key = h.materialId + "|" + h.questionId, first = !marks.has(key);
      marks.add(key);
      let ok = h.correct;
      if (Number.isInteger(q?.answer) && Number.isInteger(h.selected)) {
        ok = h.selected === q.answer;
        if (ok !== h.correct) { body.mismatch++; continue; } // the record contradicts the key: not counted
      } else body.unverified++;
      people.add(h.uid);
      const k = JSON.stringify([h.subject || "", h.chapter || "", h.section || "", h.subunit || ""]);
      if (!units.has(k)) units.set(k, {u: JSON.parse(k), a: [0, 0], f: [0, 0], people: new Set(), o: new Map()});
      const u = units.get(k);
      add(body.a, ok); add(u.a, ok);
      if (!first) continue;
      if (reviewModes.has(h.practiceMode)) { body.review++; continue; }
      add(body.f, ok); add(u.f, ok); u.people.add(h.uid);
      // Original question → [first answers, correct, {question ID: [first answers, correct]}]. A revised question has a new ID.
      const o = h.materialId + "|" + (q?.originalId || ""), e = u.o.get(o) || [0, 0, {}];
      add(e, ok); add(e[2][h.questionId] ||= [0, 0], ok); u.o.set(o, e);
    }
    body.units = [...units.values()].map(({people: p, o, ...u}) => ({...u, s: p.size, o: Object.fromEntries(o)}));
    return {body, students: people.size};
  }

  // ---- Continuity after revisions and replacements ----
  function follow(map, key) { const been = new Set(); while (map && Object.hasOwn(map, key) && !been.has(key)) { been.add(key); key = map[key]; } return key; }
  // links: {units: {JSON unit: JSON unit}, originals: {"material|original": "material|original"}, questions: {id: "material|original"}}
  function merge(bodies, links = {}) {
    const units = new Map(), out = {a: [0, 0], f: [0, 0], review: 0, mismatch: 0, unverified: 0};
    const sum = (t, s) => { t[0] += s[0]; t[1] += s[1]; };
    for (const b of bodies) {
      sum(out.a, b.a); sum(out.f, b.f); for (const k of ["review", "mismatch", "unverified"]) out[k] += b[k];
      for (const u of b.units) {
        const k = follow(links.units, JSON.stringify(u.u));
        if (!units.has(k)) units.set(k, {unit: JSON.parse(k), a: [0, 0], f: [0, 0], students: 0, originals: new Map()});
        const t = units.get(k); sum(t.a, u.a); sum(t.f, u.f); t.students = Math.max(t.students, u.s);
        for (const [o, [, , questions]] of Object.entries(u.o)) for (const [id, c] of Object.entries(questions)) {
          const key = follow(links.originals, links.questions?.[id] || o);
          if (!t.originals.has(key)) t.originals.set(key, {f: [0, 0], questions: {}});
          const e = t.originals.get(key); sum(e.f, c); sum(e.questions[id] ||= [0, 0], c);
        }
      }
    }
    return {...out, units: [...units.values()].map(u => ({...u, originals: [...u.originals].map(([k, e]) => { const i = k.indexOf("|"); return {materialId: k.slice(0, i), originalId: k.slice(i + 1), ...e}; })}))};
  }
  // The file Test Craft reads: difficulty per unit, original question and question version. Counts only.
  function exportFile(classId, months, merged) {
    const rate = ([n, c]) => ({firstAnswers: n, firstCorrect: c, rate: n ? Math.round(c / n * 1000) / 1000 : null});
    return {schema: "mp-first-accuracy", schemaVersion: 2, definition: DEFINITION, classId, months, ...rate(merged.f),
      excluded: {reviewOnlyFirst: merged.review, keyMismatch: merged.mismatch}, unverified: merged.unverified,
      units: merged.units.map(({unit: [subject, chapter, section, subunit], f, originals}) => ({subject, chapter, section, subunit, ...rate(f),
        originals: originals.map(o => ({materialId: o.materialId, originalId: o.originalId, ...rate(o.f), questions: Object.entries(o.questions).map(([questionId, c]) => ({questionId, ...rate(c)}))}))}))};
  }

  // ---- Firestore ----
  // ctx: {db, classId, uid (staff), stamp, seenSet, expand, lookupFor(rows) → Promise<lookup>}
  function store(ctx) {
    const server = {source: "server"}, shard = i => ctx.db.collection("mpClassFirst").doc(ctx.classId + "_" + i), month = m => ctx.db.collection("mpClassMonths").doc(ctx.classId + "_" + m);
    const raw = () => ctx.db.collection("mathPracticeAttempts").where("classId", "==", ctx.classId);
    async function records(m) {
      const rows = []; let last = null;
      for (;;) {
        let q = raw().where("date", ">=", m + "-01").where("date", "<=", m + "-31").orderBy("date").limit(500);
        if (last) q = q.startAfter(last);
        const snap = await q.get(server);
        rows.push(...snap.docs.flatMap(d => ctx.expand(d.id, d.data())));
        if (snap.size < 500) return rows;
        last = snap.docs.at(-1);
      }
    }
    return {
      through: async () => (await shard(0).get(server)).data()?.through || "",
      // Closes every month up to `until` that is not closed yet. progress(month) before each; stops when live() is false.
      async close(until, {progress = () => {}, live = () => true} = {}) {
        const snaps = await Promise.all(Array.from({length: SHARDS}, (_, i) => shard(i).get(server))), held = snaps.map(s => s.data());
        if (new Set(held.map(h => h?.rev || 0)).size > 1) throw Error("changed meanwhile");
        let through = held[0]?.through || "", rev = held[0]?.rev || 0, m;
        const sets = new Map(held.flatMap(h => h ? Object.entries(JSON.parse(h.body)).map(([uid, t]) => [uid, ctx.seenSet(t)]) : []));
        if (through) m = nextMonth(through);
        else { const first = await raw().where("date", ">=", "2000-01-01").orderBy("date").limit(1).get(server); if (first.empty) return []; m = first.docs[0].data().date.slice(0, 7); }
        const done = [];
        for (; m <= until && live(); m = nextMonth(m)) {
          progress(m);
          const rows = await records(m);
          if (!rows.length) continue;
          const lookup = await ctx.lookupFor(rows), {body, students} = build(rows, uid => sets.get(uid) || sets.set(uid, ctx.seenSet()).get(uid), lookup);
          if (!live()) return done;
          // Records that contradict the key are left out, as in the class figures.
          if (ctx.prove) await ctx.prove(m, rows.filter(h => { const q = lookup(h.questionId); return !(Number.isInteger(q?.answer) && Number.isInteger(h.selected) && (h.selected === q.answer) !== h.correct); }));
          const batch = ctx.db.batch(), parts = Array.from({length: SHARDS}, () => ({}));
          for (const [uid, s] of sets) parts[shardOf(uid)][uid] = s.text();
          batch.set(month(m), {classId: ctx.classId, month: m, students, body: JSON.stringify(body), createdAt: ctx.stamp(), createdBy: ctx.uid});
          parts.forEach((p, i) => batch.set(shard(i), {classId: ctx.classId, through: m, rev: rev + 1, body: JSON.stringify(p), updatedAt: ctx.stamp(), updatedBy: ctx.uid}));
          await batch.commit(); rev++; done.push(m);
        }
        return done;
      },
      async read(from, to) {
        const list = []; for (let m = from; m <= to && list.length < 60; m = nextMonth(m)) list.push(m);
        const docs = await Promise.all(list.map(m => month(m).get(server)));
        return docs.flatMap((d, i) => d.exists ? [{month: list[i], students: d.data().students, body: JSON.parse(d.data().body)}] : []);
      }
    };
  }
  const api = {SHARDS, build, merge, follow, exportFile, store, nextMonth, shardOf};
  root.MathPracticeClassMonths = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
