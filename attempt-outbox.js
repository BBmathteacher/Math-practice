// On-device queue of answers that the server has not confirmed yet (reading-reduction plans B and C).
//
// * Every answer is written to durable device storage (localStorage) before its explanation is shown,
//   so closing the tab, a crash or a reload does not lose it.
// * Answers are sent five at a time as ONE learning-record document ("batch", v: 2). A batch never mixes
//   dates; the last partial batch is sent when practice ends, on returning home, on logout, when the
//   page is hidden and on the next login.
// * A batch has a fixed ID chosen before its first send and the Rules allow create only, so a retry can
//   never store the same answers twice. If a retry is refused because the document already exists (the
//   first send reached the server but its acknowledgement was lost), one server read confirms it.
// * The queue is stored per account (key includes the uid) and is sent only while that same account is
//   signed in; the Rules also require uid == the signed-in user.
// * The server copy is the record of truth. Answers that only exist in this queue are lost if the device
//   is lost or the browser's site data is cleared before they are sent.
(function (root) {
  const PREFIX = "mp-outbox-v1:";
  const BATCH_SIZE = 5;
  const MAX_ANSWERS = 2000;
  const COLLECTION = "mathPracticeAttempts";
  const ANSWER_FIELDS = ["id", "materialId", "materialTitle", "questionId", "subject", "chapter", "section",
    "subunit", "problemNumber", "kind", "correct", "selected", "practiceMode", "reviewKey", "answeredAt"];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;

  function memoryStore() {
    const m = new Map();
    return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)),
      removeItem: k => void m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }};
  }
  function deviceStore(store) {
    let s = store;
    if (s === undefined) { try { s = root.localStorage; } catch { s = null; } }
    try { s.setItem(PREFIX + "probe", "1"); s.removeItem(PREFIX + "probe"); return {store: s, durable: true}; }
    catch { return {store: memoryStore(), durable: false}; }
  }

  // One learning-record document → the per-answer rows every feature uses (苦手克服, 間隔反復, カルテ,
  // class status, migration). A legacy single-answer document becomes one row with its document ID.
  function expand(id, data) {
    if (!data) return [];
    if (data.v === 2 && Array.isArray(data.answers)) {
      return data.answers.map(a => ({uid: data.uid, classId: data.classId, studentEmail: data.studentEmail,
        date: data.date, createdAt: data.createdAt, ...a, id: a.id, batchId: id}));
    }
    return [{...data, id}];
  }
  // Order of answers as they were given: the device time of a batched answer (a batch may reach the server
  // days later), else the server time of a legacy record. Features such as 今日の解き直し use the latest answer.
  const answerTime = h => (Number.isFinite(h.answeredAt) ? h.answeredAt : h.createdAt?.toMillis?.() || 0);
  const byAnswerTime = (a, b) => answerTime(a) - answerTime(b);
  // Answers in a record (1 for a legacy document).
  const size = data => (data?.v === 2 && Array.isArray(data.answers) ? data.answers.length : 1);

  function clean(answer) {
    const out = {};
    for (const k of ANSWER_FIELDS) if (answer[k] !== undefined) out[k] = answer[k];
    if (!UUID.test(out.id || "") || typeof out.correct !== "boolean" || !Number.isInteger(out.selected) ||
        !Number.isInteger(out.answeredAt) || !out.questionId || !out.materialId || !DATE.test(answer.date || "")) {
      throw new Error("Invalid answer");
    }
    return {...out, date: answer.date};
  }

  function open(uid, {store, locks = root.navigator?.locks, now = () => Date.now()} = {}) {
    if (typeof uid !== "string" || !uid) throw new Error("uid required");
    const {store: s, durable} = deviceStore(store);
    const key = PREFIX + uid;
    let chain = Promise.resolve();

    function read() {
      try {
        const body = JSON.parse(s.getItem(key) || "null");
        if (!body || body.uid !== uid) return {uid, answers: [], batches: []};
        return {uid, answers: Array.isArray(body.answers) ? body.answers : [],
          batches: Array.isArray(body.batches) ? body.batches : []};
      } catch { return {uid, answers: [], batches: []}; }
    }
    function write(state) {
      if (!state.answers.length && !state.batches.length) s.removeItem(key);
      else s.setItem(key, JSON.stringify({...state, savedAt: now()}));
    }
    const all = state => [...state.batches.flatMap(b => b.answers.map(a => ({...a, date: b.date}))), ...state.answers];

    // Stores one answer. Throws if it cannot be stored (the caller then sends it at once).
    function add(answer) {
      const row = clean(answer);
      const state = read();
      if (all(state).some(a => a.id === row.id)) return count();
      if (all(state).length >= MAX_ANSWERS) throw new Error("未送信の記録が上限に達しました");
      state.answers.push(row);
      write(state);
      return count();
    }
    function count() { return all(read()).length; }
    function rows() { return all(read()).map(a => ({...a, uid, pending: true})); }

    // Groups queued answers into batches of up to five with one date. A partial group is formed only when
    // everything is to be sent or when a later answer has another date (the group can no longer grow).
    function form(everything) {
      const state = read();
      let changed = false;
      while (state.answers.length) {
        const date = state.answers[0].date;
        let n = 0;
        while (n < state.answers.length && n < BATCH_SIZE && state.answers[n].date === date) n++;
        if (n < BATCH_SIZE && !everything && n === state.answers.length) break;
        const answers = state.answers.splice(0, n).map(({date: _, ...a}) => a);
        state.batches.push({id: root.crypto.randomUUID(), date, answers});
        changed = true;
      }
      if (changed) write(state);
      return state.batches;
    }

    function payload(batch, ctx) {
      return {uid, classId: ctx.classId, studentEmail: ctx.studentEmail, date: batch.date, v: 2,
        n: batch.answers.length, ids: batch.answers.map(a => a.id), answers: batch.answers,
        createdAt: ctx.serverTimestamp()};
    }
    async function bounded(promise, ms) {
      let timer;
      try {
        return await Promise.race([promise, new Promise((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error("timeout"), {code: "deadline-exceeded"})), ms);
        })]);
      } finally { clearTimeout(timer); }
    }
    const sameIds = (data, batch) => data?.uid === uid && Array.isArray(data.ids) &&
      data.ids.length === batch.answers.length && data.ids.every((id, i) => id === batch.answers[i].id);

    // Sends formed batches in order; stops at the first failure so nothing is reordered.
    // ctx: {db, classId, studentEmail, serverTimestamp, isCurrent?, timeoutMs?}
    async function send(ctx, everything) {
      const result = {confirmed: [], error: null};
      for (const batch of form(everything)) {
        if (ctx.isCurrent && !ctx.isCurrent()) break;
        const ref = ctx.db.collection(COLLECTION).doc(batch.id);
        try {
          try {
            await bounded(ref.set(payload(batch, ctx)), ctx.timeoutMs ?? 15000);
          } catch (error) {
            if (!["permission-denied", "deadline-exceeded", "already-exists"].includes(error.code)) throw error;
            // The first attempt may have been stored; a create-only document cannot be written twice.
            // Reading a record that does not exist is refused by the Rules (they check its owner), so a
            // refused or failed read means "not stored", and the original error decides what happens.
            const snapshot = await bounded(ref.get({source: "server"}), ctx.timeoutMs ?? 15000).catch(() => null);
            if (!snapshot?.exists || !sameIds(snapshot.data(), batch)) throw error;
          }
        } catch (error) {
          result.error = error.code === "permission-denied" ? "denied"
            : error.code === "invalid-argument" ? "invalid" : "network";
          break;
        }
        const state = read();
        state.batches = state.batches.filter(b => b.id !== batch.id);
        write(state);
        result.confirmed.push(...batch.answers.map(a => ({...a, date: batch.date, uid, batchId: batch.id})));
      }
      result.pending = count();
      return result;
    }
    // Serialised per account: within this page by a promise chain, across tabs by the Web Locks API.
    function flush(ctx, {all: everything = false} = {}) {
      const run = () => (locks?.request ? locks.request(key, () => send(ctx, everything)) : send(ctx, everything));
      const next = chain.then(run, run);
      chain = next.catch(() => {});
      return next;
    }
    // Removes batches the server already holds (found while loading history), without extra reads.
    function reconcile(serverIds) {
      const state = read();
      const keep = state.batches.filter(b => !b.answers.every(a => serverIds.has(a.id)));
      const answers = state.answers.filter(a => !serverIds.has(a.id));
      if (keep.length !== state.batches.length || answers.length !== state.answers.length) {
        write({uid, batches: keep, answers});
      }
      return count();
    }
    return {add, count, rows, form, flush, reconcile, durable, uid};
  }

  const api = {open, expand, size, byAnswerTime, BATCH_SIZE, PREFIX, ANSWER_FIELDS};
  root.MathPracticeOutbox = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
