/* A student's learning state in bounded reads, for years of use.
 *
 * mpLearning/{uid}                 state of every answer dated up to `through` (a month end at least 35 days ago):
 *                                  苦手克服 / 間隔反復 per question family, totals; and the time up to which records were read
 * mpLearning/{uid}/parts/recent    the answers after `through` (35 to about 66 days), compact
 * mpLearning/{uid}/parts/seen      questions already answered up to `through` (read only when a month is closed)
 * mpLearningMonths/{uid}_{month}_{class}   counts of a closed month: days, units, modes, first answers. Read on demand
 * mpClassMonths/{class}_{month}    first-answer accuracy of a class per unit and original question, no student in it
 *
 * Sign-in reads the first two and the records created since; a feature gets exactly the result it would get from all
 * records (tests/learning-state.test.cjs). Raw records (mathPracticeAttempts) stay as they are and remain the record of
 * truth: everything here can be built again from them. The student's own browser writes it; Rules allow only the owner.
 * An answer that arrives more than 35 days late, after its month was closed, is added to the month and to the totals but
 * does not change 苦手克服 any more. */
(function (root) {
  "use strict";
  const KEEP_DAYS = 35, WEAK_DAYS = 30, DAY = 86400000, MONTHS_PER_WRITE = 6, MAX_BODY = 950000, EPOCH = Date.UTC(2020, 0, 1);
  const reviewModes = new Set(["freeRetry", "weeklyRetry", "retry", "spaced", "weak"]);
  const shift = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
  const dayNo = date => Math.round((Date.parse(date) - EPOCH) / DAY), dateOf = n => new Date(EPOCH + n * DAY).toISOString().slice(0, 10);
  const timeOf = h => Number.isFinite(h.answeredAt) ? h.answeredAt : h.createdAt?.toMillis?.() || 0;
  const isFree = h => !h.practiceMode || h.practiceMode === "normal";
  // The last month end that leaves KEEP_DAYS days before `date` untouched.
  const closable = date => shift(shift(date, -KEEP_DAYS + 1).slice(0, 8) + "01", -1);
  const monthEnd = month => shift(shift(month + "-28", 7).slice(0, 8) + "01", -1);

  // ---- Families: the same two keys the features use ----
  const spacedKey = q => q.materialId + "|" + (q.originalId || q.id);
  const weakKey = q => JSON.stringify([q.materialId, q.originalId || q.problemNumber || q.id]);

  // 間隔反復: first day of free practice and the finished questions of each step (days 1, 3 and 6).
  function foldSpaced(map, rows, byId) {
    for (const h of rows) {
      const q = byId.get(h.questionId); if (!q) continue;
      const k = spacedKey(q);
      if (isFree(h)) { const s = map.get(k) || {first: null, done: {}}; if (!s.first || h.date < s.first) s.first = h.date; map.set(k, s); }
      if (h.practiceMode === "spaced" && h.reviewKey) {
        const s = map.get(k) || {first: null, done: {}}; (s.done[h.reviewKey] ||= new Set()).add(h.questionId); map.set(k, s);
      }
    }
    return map;
  }
  // 苦手克服: continues each family day by day.
  function foldWeak(map, rows, byId) {
    const groups = new Map();
    for (const h of rows) { const q = byId.get(h.questionId); if (!q) continue; const k = weakKey(q); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(h); }
    for (const [k, hs] of groups) {
      const w = map.get(k) || {active: false, progress: 0, lastWrong: "", seed: null, used: new Set()}, tag = "weak3:" + k, days = new Map();
      for (const h of hs) { if (!days.has(h.date)) days.set(h.date, []); days.get(h.date).push(h); }
      for (const [day, list] of [...days].sort((a, b) => a[0].localeCompare(b[0]))) {
        const wrong = list.filter(h => !h.correct), practice = list.filter(h => h.practiceMode === "weak" && h.reviewKey === tag);
        practice.forEach(h => w.used.add(h.questionId));
        if (practice.length || wrong.length) w.last = day;
        if (wrong.length) { w.active = true; w.progress = 0; w.lastWrong = day; w.seed = wrong[wrong.length - 1].questionId; }
        else if (w.active && new Set(practice.map(h => h.questionId)).size >= 2) { w.progress++; if (w.progress >= 3) w.active = false; }
      }
      map.set(k, w);
    }
    return map;
  }
  const cloneSpaced = m => new Map([...m || []].map(([k, s]) => [k, {first: s.first, done: Object.fromEntries(Object.entries(s.done).map(([t, v]) => [t, new Set(v)]))}]));
  const cloneWeak = m => new Map([...m || []].map(([k, w]) => [k, {...w, used: new Set(w.used)}]));
  // What the features ask for: the state after `rows` (sorted by answer time), continued from `state` if there is one.
  const spaced = (state, rows, byId) => foldSpaced(cloneSpaced(state?.spaced), rows, byId);
  const weak = (state, rows, byId) => foldWeak(cloneWeak(state?.weak), rows, byId);

  // ---- Months ----
  const unitKey = h => JSON.stringify([h.subject || "", h.chapter || "", h.section || "", h.subunit || ""]);
  const emptyMonth = () => ({v: 1, days: {}, units: {}});
  // units: key → {m: {mode: [answers, correct]}, f: [first answers, correct], q: {material|original: [first answers, correct]}}
  function addMonth(month, h, first, family) {
    const add = (o, k) => { const v = o[k] ||= [0, 0]; v[0]++; v[1] += h.correct ? 1 : 0; };
    add(month.days, h.date.slice(8));
    const u = month.units[unitKey(h)] ||= {m: {}, f: [0, 0], q: {}};
    add(u.m, h.practiceMode || "normal");
    if (first) { add(u, "f"); if (family) add(u.q, family); }
  }
  // Flat counts for 学習カルテ.
  function cells(months) {
    return months.flatMap(m => Object.entries(m.units).flatMap(([k, u]) => {
      const [subject, chapter, section, subunit] = JSON.parse(k);
      return Object.entries(u.m).map(([mode, [n, c]]) => ({subject, chapter, section, subunit, mode, n, c}));
    }));
  }
  // Class month from the students' months: no student ID in the result.
  function classMonth(months) {
    const units = {};
    for (const m of months) for (const [k, u] of Object.entries(m.units)) {
      const t = units[k] ||= {a: [0, 0], f: [0, 0], s: 0, q: {}};
      for (const [n, c] of Object.values(u.m)) { t.a[0] += n; t.a[1] += c; }
      t.f[0] += u.f[0]; t.f[1] += u.f[1]; t.s += u.f[0] ? 1 : 0;
      for (const [q, [n, c]] of Object.entries(u.q)) { const v = t.q[q] ||= [0, 0]; v[0] += n; v[1] += c; }
    }
    return {v: 1, students: months.length, units};
  }

  // ---- State ----
  const create = uid => ({uid, rev: 0, through: "", cursor: 0, complete: false, sum: {n: 0, c: 0, free: 0}, spaced: new Map(), weak: new Map(), materials: new Set(), proofs: {}, late: [], recent: []});
  // Adds records just read (expanded rows with batchId, classId and createdAt). Rows already held are skipped.
  function add(state, rows) {
    const have = new Set([...state.recent.map(h => h.id), ...state.late]);
    for (const h of rows) {
      if (!h.id || have.has(h.id) || h.uid !== state.uid || typeof h.correct !== "boolean" || !/^\d{4}-\d{2}-\d{2}$/.test(h.date || "")) continue;
      have.add(h.id); state.recent.push(h);
      state.cursor = Math.max(state.cursor, h.createdAt?.toMillis?.() || 0);
      state.proofs[h.date.slice(0, 7) + "|" + (h.classId || "")] ||= h.batchId || h.id;
    }
    state.recent.sort((a, b) => timeOf(a) - timeOf(b));
    return state;
  }
  // Months that can be closed, at most MONTHS_PER_WRITE; [] when there is nothing to do.
  function due(state, today) {
    const end = closable(state.complete ? today : dateOf(Math.floor((state.cursor + 9 * 3600000 - EPOCH) / DAY)));
    const months = [...new Set(state.recent.filter(h => h.date <= end).map(h => h.date.slice(0, 7)))].sort().slice(0, MONTHS_PER_WRITE);
    return months;
  }
  // Closes the months: moves their answers from `recent` into the state. seen: Set of question IDs; months: Map id → body.
  function close(state, list, seen, months, byId) {
    if (!list.length) return state;
    const end = monthEnd(list.at(-1)), old = state.recent.filter(h => h.date <= end), onTime = old.filter(h => h.date > state.through);
    // Sign-ins read the last minutes again; an answer that is already counted must not be added a second time.
    state.late = [...state.late, ...old.filter(h => (h.createdAt?.toMillis?.() || 0) > state.cursor - 3600000).map(h => h.id)].slice(-300);
    for (const h of old) {
      const key = h.materialId + "|" + h.questionId, first = !seen.has(key) && !reviewModes.has(h.practiceMode), q = byId.get(h.questionId);
      seen.add(key);
      const id = monthId(state.uid, h.date.slice(0, 7), h.classId);
      if (!months.has(id)) months.set(id, emptyMonth());
      addMonth(months.get(id), h, first, q?.originalId ? spacedKey(q) : "");
      state.sum.n++; state.sum.c += h.correct ? 1 : 0; state.sum.free += isFree(h) ? 1 : 0;
      state.materials.add(h.materialId || "");
    }
    foldSpaced(state.spaced, old, byId); foldWeak(state.weak, onTime, byId);
    state.recent = state.recent.filter(h => h.date > end);
    if (end > state.through) state.through = end;
    return state;
  }
  const monthId = (uid, month, classId) => uid + "_" + month + "_" + (classId || "");

  // ---- Compact text (one string field; Firestore does not index it) ----
  const b64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  function packId(id) {
    if (!UUID.test(id)) return "=" + id;
    let bits = BigInt("0x" + id.replaceAll("-", "")), out = "";
    for (let i = 0; i < 22; i++) { out = b64[Number(bits & 63n)] + out; bits >>= 6n; }
    return out;
  }
  function unpackId(s) {
    if (s[0] === "=") return s.slice(1);
    let bits = 0n; for (const ch of s) bits = bits << 6n | BigInt(b64.indexOf(ch));
    const h = bits.toString(16).padStart(32, "0");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function dictionary() { const list = [], at = new Map(); return {list, of(v) { const k = JSON.stringify(v); if (!at.has(k)) { at.set(k, list.length); list.push(v); } return at.get(k); }}; }
  const UNIT = ["classId", "subject", "materialId", "materialTitle", "chapter", "section", "subunit", "kind"];
  function packRecent(rows) {
    const units = dictionary(), modes = dictionary(), tags = dictionary();
    const list = rows.map(h => { const at = Math.floor(timeOf(h) / 1000), made = Math.ceil((h.createdAt?.toMillis?.() || timeOf(h)) / 1000);
      return [packId(h.id), dayNo(h.date), units.of(UNIT.map(k => h[k] || "")), h.questionId, h.problemNumber || "", (h.selected ?? 0) * 2 + (h.correct ? 1 : 0), modes.of(h.practiceMode || "normal"), tags.of(h.reviewKey || ""), at, made - at]; });
    return JSON.stringify({v: 1, units: units.list, modes: modes.list, tags: tags.list, rows: list});
  }
  function unpackRecent(text, uid) {
    const p = JSON.parse(text); if (p.v !== 1) throw Error("version");
    return p.rows.map(([id, day, unit, questionId, problemNumber, choice, mode, tag, at, lag]) => {
      const ms = (at + lag) * 1000;
      return {id: unpackId(id), uid, date: dateOf(day), ...Object.fromEntries(UNIT.map((k, i) => [k, p.units[unit][i]])), questionId, problemNumber,
        correct: choice % 2 === 1, selected: choice >> 1, practiceMode: p.modes[mode], reviewKey: p.tags[tag], answeredAt: at * 1000,
        createdAt: {toMillis: () => ms, seconds: at + lag, nanoseconds: 0}};
    });
  }
  // Two finished questions complete a step for good (the target is at most 2); a family with all three steps is only a mark.
  function packState(state) {
    const split = k => { const i = k.indexOf("|"); return [k.slice(0, i), k.slice(i + 1)]; }, s = {}, w = {};
    for (const [k, v] of state.spaced) {
      const [m, o] = split(k), done = {};
      for (const step of [1, 3, 6]) { const ids = v.done[k + "|" + v.first + "|" + step]; if (ids) done[step] = ids.size >= 2 ? 1 : [...ids]; }
      (s[m] ||= {})[o] = !v.first ? null : [1, 3, 6].every(x => done[x] === 1) ? -dayNo(v.first) : Object.keys(done).length ? [dayNo(v.first), done] : dayNo(v.first);
    }
    // 苦手克服 offers a family for WEAK_DAYS after its last wrong answer or practice. One left alone for longer comes back
    // only with a new wrong answer, which starts it from zero, so only its used questions are kept.
    const alive = state.through ? shift(state.through, -WEAK_DAYS) : "";
    for (const [k, v] of state.weak) if (v.active && v.last >= alive) w[k] = [v.progress, dayNo(v.lastWrong), v.seed, [...v.used], dayNo(v.last)];
      else if (v.used.size) w[k] = [...v.used]; // finished or left alone: only which questions were used
    return JSON.stringify({v: 1, complete: state.complete, sum: state.sum, materials: [...state.materials], proofs: state.proofs, late: state.late.map(packId), s, w});
  }
  function unpackState(data, recentText) {
    const p = JSON.parse(data.body); if (p.v !== 1) throw Error("version");
    const state = create(data.uid);
    Object.assign(state, {rev: data.rev, through: data.through, cursor: data.cursor, complete: p.complete === true, sum: p.sum, proofs: p.proofs, late: p.late.map(unpackId), materials: new Set(p.materials)});
    for (const [m, families] of Object.entries(p.s)) for (const [o, e] of Object.entries(families)) {
      if (e === null) continue;
      const k = m + "|" + o, all = typeof e === "number" && e < 0, first = dateOf(Math.abs(typeof e === "number" ? e : e[0])), done = {};
      const steps = all ? {1: 1, 3: 1, 6: 1} : typeof e === "number" ? {} : e[1];
      for (const [step, ids] of Object.entries(steps)) done[k + "|" + first + "|" + step] = new Set(ids === 1 ? ["*1", "*2"] : ids);
      state.spaced.set(k, {first, done});
    }
    for (const [k, e] of Object.entries(p.w)) if (!Array.isArray(e[3])) state.weak.set(k, {active: false, progress: 0, lastWrong: "", seed: null, used: new Set(e)});
    else { const [progress, lastWrong, seed, used, last] = e; state.weak.set(k, {active: true, progress, lastWrong: dateOf(lastWrong), last: dateOf(last), seed, used: new Set(used)}); }
    state.recent = unpackRecent(recentText, data.uid);
    return state;
  }
  // 5 characters per question (30 bits): about one false match among 30,000 questions.
  function mark(key) { let h = 2166136261; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; let s = ""; for (let i = 0; i < 5; i++) { s += b64[h & 63]; h >>>= 6; } return s; }
  function seenSet(text = "") {
    const marks = new Set(); for (let i = 0; i < text.length; i += 5) marks.add(text.slice(i, i + 5));
    return {has: k => marks.has(mark(k)), add: k => void marks.add(mark(k)), text: () => [...marks].join("")};
  }

  // ---- Firestore ----
  function store(db, uid, stamp) {
    const main = db.collection("mpLearning").doc(uid), recent = main.collection("parts").doc("recent"), seen = main.collection("parts").doc("seen");
    const month = id => db.collection("mpLearningMonths").doc(id), server = {source: "server"};
    return {
      // The state, or null when there is none, it is unfinished, or it was being replaced while it was read.
      async read() {
        const [a, b] = await Promise.all([main.get(server), recent.get(server)]);
        if (!a.exists) return null;
        if (!b.exists || a.data().rev !== b.data().rev) return undefined;
        return unpackState(a.data(), b.data().body);
      },
      // Closes due months and saves. A state another device saved first is refused by the Rules (rev), nothing is lost.
      async save(state, today, byId) {
        const list = due(state, today), batch = db.batch();
        if (list.length) {
          const end = monthEnd(list.at(-1)), ids = [...new Set(state.recent.filter(h => h.date <= end).map(h => monthId(uid, h.date.slice(0, 7), h.classId)))];
          const [marks, ...olds] = await Promise.all([seen.get(server), ...ids.map(id => month(id).get(server))]);
          const set = seenSet(marks.data()?.body), months = new Map(olds.flatMap((d, i) => d.exists ? [[ids[i], JSON.parse(d.data().body)]] : []));
          close(state, list, set, months, byId);
          batch.set(seen, {uid, rev: state.rev + 1, body: set.text()});
          for (const id of ids) {
            const [m, ...c] = id.slice(uid.length + 1).split("_"), classId = c.join("_"), key = m + "|" + classId;
            batch.set(month(id), {uid, classId, month: m, proof: state.proofs[key], body: JSON.stringify(months.get(id)), updatedAt: stamp()});
          }
          for (const k of Object.keys(state.proofs)) if (monthEnd(k.slice(0, 7)) <= state.through) delete state.proofs[k];
        }
        const body = packState(state), rows = packRecent(state.recent);
        if (body.length > MAX_BODY || rows.length > MAX_BODY) throw Error("too large");
        batch.set(main, {uid, rev: state.rev + 1, through: state.through, cursor: state.cursor, body, updatedAt: stamp()});
        batch.set(recent, {uid, rev: state.rev + 1, body: rows});
        await batch.commit();
        state.rev++;
        return state;
      },
      async months() {
        const snap = await db.collection("mpLearningMonths").where("uid", "==", uid).limit(100).get(server);
        return snap.docs.map(d => ({month: d.data().month, ...JSON.parse(d.data().body)}));
      }
    };
  }
  const api = {KEEP_DAYS, WEAK_DAYS, closable, monthEnd, spacedKey, weakKey, spaced, weak, create, add, due, close, cells, classMonth, monthId,
    packState, packRecent, unpackState, unpackRecent, seenSet, store};
  root.MathPracticeLearningState = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
