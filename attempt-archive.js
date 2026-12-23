/* PROTOTYPE, not connected to the app: a finished month of a student's learning records in one document.
 *
 * Lossless by construction: pack() unpacks its own result and compares every record with the original before it returns.
 * A record in the usual form (v: 2) is stored by columns; anything else, or any record the columns would not give back
 * exactly, is stored as it is. Record IDs and answer IDs are kept, so nothing is counted twice after a restore.
 * Format: 4-byte length | deflated JSON | 16 bytes per UUID. The same code runs in browsers and Node (no library).
 * docs/attempt-archive.md */
(function (root) {
  "use strict";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, V = 1, MAX = 900000;
  const COMMON = ["uid", "classId", "studentEmail"], TEXT = ["materialId", "materialTitle", "subject", "chapter", "section", "subunit", "kind", "practiceMode"], OWN = ["questionId", "problemNumber", "reviewKey"];
  const RECORD = [...COMMON, "date", "v", "n", "ids", "answers", "createdAt"].sort().join(), ANSWER = ["id", ...TEXT, ...OWN, "correct", "selected", "answeredAt"].sort().join();
  const isTime = v => v && typeof v === "object" && typeof v.toMillis === "function";
  // Plain, order-free form of a value. Times keep their nanoseconds. A type that is not known here is an error, never a guess.
  function plain(v) {
    if (v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number" && Number.isFinite(v) && !Object.is(v, -0)) return v;
    if (isTime(v)) return {$t: [v.seconds ?? v._seconds, v.nanoseconds ?? v._nanoseconds]};
    if (Array.isArray(v)) return v.map(plain);
    if (v && Object.getPrototypeOf(v) === Object.prototype) { if (Object.keys(v).some(k => k[0] === "$")) throw Error("archive: field name"); return Object.fromEntries(Object.keys(v).sort().map(k => [k, plain(v[k])])); }
    throw Error("archive: unknown type of value");
  }
  const alive = (v, time) => Array.isArray(v) ? v.map(x => alive(x, time)) : v && typeof v === "object" ? (v.$t ? time(...v.$t) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, alive(x, time)]))) : v;
  const stream = async (bytes, s) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(s)).arrayBuffer());
  const hex = Array.from({length: 256}, (_, i) => i.toString(16).padStart(2, "0"));
  async function digest(records) { // order-free fingerprint of a set of records
    const text = records.map(r => JSON.stringify([r.id, plain(r.data)])).sort().join("\n");
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(b => hex[b]).join("");
  }
  function columns(records) {
    const ids = [], raw = [], rows = [], a = [], words = [], at = new Map();
    const word = v => { if (!at.has(v)) { at.set(v, words.length); words.push(v); } return at.get(v); };
    let last = 0, lastAnswer = 0;
    for (const {id, data} of records) {
      const p = plain(data);
      const usual = UUID.test(id) && Object.keys(p).join() === RECORD && p.v === 2 && p.createdAt?.$t && Array.isArray(p.answers) && p.n === p.answers.length && JSON.stringify(p.ids) === JSON.stringify(p.answers.map(x => x?.id))
        && [...COMMON, "date"].every(k => typeof p[k] === "string") && p.answers.every(x => x && Object.keys(x).join() === ANSWER && UUID.test(x.id) && [...TEXT, ...OWN].every(k => typeof x[k] === "string") && typeof x.correct === "boolean" && Number.isInteger(x.selected) && Number.isInteger(x.answeredAt));
      if (!usual) { raw.push([id, p]); continue; }
      ids.push(id); const [s, ns] = p.createdAt.$t;
      rows.push([s - last, ns, word(p.date), ...COMMON.map(k => word(p[k])), p.n]); last = s;
      for (const x of p.answers) { ids.push(x.id); a.push([...TEXT.map(k => word(x[k])), ...OWN.map(k => word(x[k])), x.selected * 2 + (x.correct ? 1 : 0), x.answeredAt - lastAnswer]); lastAnswer = x.answeredAt; }
    }
    const turn = (list, n) => Array.from({length: n}, (_, i) => list.map(r => r[i])); // by column: neighbours are alike and compress well
    return {body: {f: V, words, r: turn(rows, 7), a: turn(a, 13), raw}, ids};
  }
  function records(body, ids, time) {
    if (body.f !== V) throw Error("archive: unknown format");
    const {words: w, r, a} = body, out = []; let i = 0, k = 0, last = 0, lastAnswer = 0;
    for (let j = 0; j < r[0].length; j++) {
      const id = ids[i++]; last += r[0][j]; const answers = [];
      for (let n = r[6][j]; n > 0; n--, k++) {
        lastAnswer += a[12][k]; const x = {id: ids[i++], correct: a[11][k] % 2 === 1, selected: a[11][k] >> 1, answeredAt: lastAnswer};
        TEXT.forEach((f, c) => { x[f] = w[a[c][k]]; }); OWN.forEach((f, c) => { x[f] = w[a[8 + c][k]]; }); answers.push(x);
      }
      out.push({id, data: {...Object.fromEntries(COMMON.map((f, c) => [f, w[r[3 + c][j]]])), date: w[r[2][j]], v: 2, n: answers.length, ids: answers.map(x => x.id), answers, createdAt: time(last, r[1][j])}});
    }
    return [...out, ...body.raw.map(([id, p]) => ({id, data: alive(p, time)}))];
  }
  const own = (s, ns) => ({seconds: s, nanoseconds: ns, toMillis: () => s * 1000 + Math.floor(ns / 1e6)});
  async function unpack(bytes, time = own) {
    const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0), body = JSON.parse(new TextDecoder().decode(await stream(bytes.subarray(4, 4 + n), new DecompressionStream("deflate-raw")))), ids = [];
    for (let i = 4 + n; i < bytes.length; i += 16) { let s = ""; for (let j = 0; j < 16; j++) s += (j === 4 || j === 6 || j === 8 || j === 10 ? "-" : "") + hex[bytes[i + j]]; ids.push(s); }
    return records(body, ids, time);
  }
  async function encode(list) {
    const {body, ids} = columns(list), z = await stream(new TextEncoder().encode(JSON.stringify(body)), new CompressionStream("deflate-raw")), out = new Uint8Array(4 + z.length + ids.length * 16);
    new DataView(out.buffer).setUint32(0, z.length); out.set(z, 4);
    ids.forEach((id, i) => { const h = id.replaceAll("-", ""); for (let j = 0; j < 16; j++) out[4 + z.length + i * 16 + j] = parseInt(h.slice(2 * j, 2 * j + 2), 16); });
    return out;
  }
  // records: [{id, data}] of one student and month → parts [{n, answers, classes, digest, data}], each below the document limit.
  async function pack(list) {
    if (new Set(list.map(r => r.id)).size !== list.length) throw Error("archive: a record appears twice");
    const sorted = [...list].sort((x, y) => (x.data.createdAt?.toMillis?.() || 0) - (y.data.createdAt?.toMillis?.() || 0) || (x.id < y.id ? -1 : 1));
    const data = await encode(sorted);
    if (data.length > MAX) { if (sorted.length === 1) throw Error("archive: a record is too large"); const half = sorted.length >> 1; return [...await pack(sorted.slice(0, half)), ...await pack(sorted.slice(half))]; }
    const sum = await digest(sorted);
    if (await digest(await unpack(data)) !== sum) throw Error("archive: the packed records differ");
    return [{n: sorted.length, answers: sorted.reduce((t, r) => t + (r.data.v === 2 && Array.isArray(r.data.answers) ? r.data.answers.length : 1), 0), classes: [...new Set(sorted.map(r => r.data.classId || ""))].sort(), digest: sum, data}];
  }
  const api = {pack, unpack, digest, plain, MAX};
  root.MathPracticeAttemptArchive = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
