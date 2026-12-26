// A small stand-in for the Firebase compat SDK: one signed-in user on the emulators, over REST, so that 300 users fit into
// one process. The app's own modules run on it unchanged. The Rules decide every request. What is billed is counted with
// usage-meter.js (the table that tests compare with the Rules); traffic is the size of the JSON bodies really exchanged.
const {bill} = require("../../usage-meter.js");
const PROJECT = "demo-math-practice", HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080", AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const NAME = `projects/${PROJECT}/databases/(default)/documents`, URL_ = `http://${HOST}/v1/${NAME}`;
const STAMP = {__op: "time"};
class TS { constructor(ms) { this.ms = ms; } static fromMillis(ms) { return new TS(ms); } static now() { return new TS(Date.now()); } toMillis() { return this.ms; } toDate() { return new Date(this.ms); } }
const enc = x => x === null ? {nullValue: null} : x instanceof TS ? {timestampValue: new Date(x.ms).toISOString()} : x instanceof Date ? {timestampValue: x.toISOString()}
  : typeof x === "boolean" ? {booleanValue: x} : typeof x === "number" ? (Number.isInteger(x) ? {integerValue: String(x)} : {doubleValue: x}) : typeof x === "string" ? {stringValue: x}
  : Array.isArray(x) ? {arrayValue: {values: x.map(enc)}} : {mapValue: {fields: fieldsOf(x)}};
const fieldsOf = row => Object.fromEntries(Object.entries(row).filter(([, x]) => x !== undefined && x !== STAMP).map(([k, x]) => [k, enc(x)]));
const dec = v => "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? Number(v.doubleValue) : "booleanValue" in v ? v.booleanValue
  : "timestampValue" in v ? new TS(Date.parse(v.timestampValue)) : "arrayValue" in v ? (v.arrayValue.values || []).map(dec) : "mapValue" in v ? row(v.mapValue.fields) : null;
const row = fields => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, dec(v)]));
const CODES = {PERMISSION_DENIED: "permission-denied", UNAVAILABLE: "unavailable", DEADLINE_EXCEEDED: "deadline-exceeded", RESOURCE_EXHAUSTED: "resource-exhausted", ABORTED: "aborted", ALREADY_EXISTS: "already-exists",
  FAILED_PRECONDITION: "failed-precondition", INVALID_ARGUMENT: "invalid-argument", INTERNAL: "internal", NOT_FOUND: "not-found", UNAUTHENTICATED: "unauthenticated"};

// Everything of one measured step. Failures seen by the user are counted by the caller; here every refused or failed request.
class Book {
  constructor() { this.steps = {}; this.name = "other"; this.log = null; }
  step(name) { this.name = name; return this.steps[name] ||= {reads: 0, writes: 0, requests: 0, down: 0, up: 0, failed: {}, ms: []}; }
  done(rec, ms, down, up) { const s = this.step(this.name), b = bill(rec); s.requests++; s.reads += b.docs + b.rules; s.down += down; s.up += up; s.ms.push(ms); if (rec.op === "write") s.writes += rec.paths.length; this.log?.push(rec); }
  failed(code, ms) { const s = this.step(this.name); s.requests++; s.failed[code] = (s.failed[code] || 0) + 1; s.ms.push(ms); }
}
async function signUp(sub, admin) {
  const post = async (path, body) => (await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${path}?key=demo`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)})).json();
  const token = JSON.stringify({sub, email: sub + "@example.invalid", email_verified: true});
  const r = await post("signInWithIdp", {postBody: "id_token=" + encodeURIComponent(token) + "&providerId=google.com", requestUri: "http://127.0.0.1", returnSecureToken: true, returnIdpCredential: true});
  if (!r.idToken) throw Error("sign-up failed: " + JSON.stringify(r).slice(0, 200));
  return {uid: r.localId, email: r.email, token: r.idToken};
}
// loseReply(kind): true = the request reaches the server, the client is told that the connection broke.
function open(user, book, {loseReply = () => false} = {}) {
  async function call(path, body, rec) {
    const text = body ? JSON.stringify(body) : "", t = performance.now();
    let res, out;
    try {
      res = await fetch(path, {method: body ? "POST" : "GET", headers: {Authorization: "Bearer " + user.token, ...(body ? {"Content-Type": "application/json"} : {})}, body: text || undefined, signal: AbortSignal.timeout(60000)});
      out = await res.text();
    } catch (e) { book.failed("network", performance.now() - t); throw Object.assign(Error("network: " + (e.cause?.code || e.name)), {code: "unavailable"}); }
    const ms = performance.now() - t, json = out ? JSON.parse(out) : null, err = (Array.isArray(json) ? json[0] : json)?.error;
    if (err && !(res.status === 404 && rec?.op === "get")) { const code = CODES[err.status] || "unknown"; book.failed(code, ms); throw Object.assign(Error(err.message || code), {code}); }
    if (rec) { if (rec.op === "query") rec.docs = json.filter(x => x.document).length; book.done(rec, ms, Buffer.byteLength(out), Buffer.byteLength(text)); }
    if (rec && loseReply(rec)) throw Object.assign(Error("reply lost"), {code: "deadline-exceeded"});
    return err ? null : json;
  }
  const snap = (path, d) => ({id: path.split("/").at(-1), ref: ref(path), exists: Boolean(d), raw: d, data: () => d ? row(d.fields) : undefined, metadata: {fromCache: false}});
  function write(path, data, {update = false} = {}) {
    const stamps = Object.entries(data).filter(([, v]) => v === STAMP).map(([k]) => ({fieldPath: k, setToServerValue: "REQUEST_TIME"})), fields = fieldsOf(data);
    return {update: {name: NAME + "/" + path, fields}, ...(stamps.length ? {updateTransforms: stamps} : {}), ...(update ? {updateMask: {fieldPaths: Object.keys(fields)}, currentDocument: {exists: true}} : {})};
  }
  const commit = (writes, paths) => call(URL_ + ":commit", {writes}, {op: "write", paths});
  function ref(path) {
    return {path, id: path.split("/").at(-1), collection: c => query(path + "/" + c),
      get: async () => snap(path, await call(`${URL_}/${path}`, null, {op: "get", path, docs: 1, own: path === "mpAccess/" + user.uid})),
      set: data => commit([write(path, data)], [path]), update: data => commit([write(path, data, {update: true})], [path])};
  }
  function query(path, q = {}) {
    const next = x => query(path, {...q, ...x}), OPS = {"==": "EQUAL", ">=": "GREATER_THAN_OR_EQUAL", ">": "GREATER_THAN", "<": "LESS_THAN", "<=": "LESS_THAN_OR_EQUAL", in: "IN"};
    return {path, doc: id => ref(path + "/" + (id || crypto.randomUUID())), where: (f, op, v) => next({where: [...q.where || [], {fieldFilter: {field: {fieldPath: f}, op: OPS[op], value: enc(v)}}]}),
      orderBy: (f, d = "asc") => next({orderBy: [...q.orderBy || [], {field: {fieldPath: f}, direction: d === "desc" ? "DESCENDING" : "ASCENDING"}]}), limit: n => next({limit: n}), startAfter: d => next({after: d}),
      async get() {
        const parent = path.split("/").slice(0, -1).join("/"), s = {from: [{collectionId: path.split("/").at(-1)}], ...(q.orderBy || q.after ? {orderBy: [...q.orderBy || [], {field: {fieldPath: "__name__"}, direction: q.orderBy?.at(-1).direction || "ASCENDING"}]} : {}), ...(q.limit ? {limit: q.limit} : {})};
        if (q.where) s.where = q.where.length === 1 ? q.where[0] : {compositeFilter: {op: "AND", filters: q.where}};
        if (q.after) s.startAt = {before: false, values: [...(q.orderBy || []).map(o => q.after.raw.fields[o.field.fieldPath]), {referenceValue: q.after.raw.name}]};
        const out = await call(URL_ + (parent ? "/" + parent : "") + ":runQuery", {structuredQuery: s}, {op: "query", path, docs: 0});
        const docs = out.filter(x => x.document).map(x => snap(x.document.name.split("/documents/")[1], x.document));
        return {docs, size: docs.length, empty: !docs.length};
      }};
  }
  return {collection: query, doc: ref, batch() { const w = [], p = []; const add = (r, d, o) => { w.push(write(r.path, d, o)); p.push(r.path); }; return {set: (r, d) => add(r, d), update: (r, d) => add(r, d, {update: true}), commit: () => commit(w, p)}; }};
}
// Writes of the test itself, outside the Rules and outside every count.
async function seed(docs) {
  for (let i = 0, n; i < docs.length; i += n) {
    let bytes = 0; n = 0;
    while (i + n < docs.length && n < 400 && (n === 0 || bytes < 6e6)) { bytes += JSON.stringify(docs[i + n][1]).length; n++; }
    const res = await fetch(URL_ + ":commit", {method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer owner"}, body: JSON.stringify({writes: docs.slice(i, i + n).map(([p, d]) => ({update: {name: NAME + "/" + p, fields: fieldsOf(d)}}))})});
    if (!res.ok) throw Error("seed " + res.status + " " + (await res.text()).slice(0, 300));
  }
}
async function ownerQuery(collection, field, value, group = false) {
  const res = await fetch(URL_ + ":runQuery", {method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer owner"}, body: JSON.stringify({structuredQuery: {from: [{collectionId: collection, allDescendants: group}], ...(field ? {where: {fieldFilter: {field: {fieldPath: field}, op: "EQUAL", value: enc(value)}}} : {})}})});
  return (await res.json()).filter(x => x.document).map(x => ({path: x.document.name.split("/documents/")[1], ...row(x.document.fields)}));
}
module.exports = {open, signUp, seed, ownerQuery, Book, TS, STAMP};
