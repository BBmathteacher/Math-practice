// What one device reads and writes, by feature, in billed Firestore operations: returned documents (an empty query = 1)
// plus every other document the Rules open for the request (get/exists/getAfter; once per document and request).
// The table is taken from firestore.math-practice.rules (tests/load/read-billing.test.cjs compares them).
// In the app it is off. Staff switch it on for one device with ?meter=1: nothing is sent, the counts stay in this
// browser as daily figures without IDs or names. The emulator tests use the same code.
(function (root) {
  const BASE = ["access", "settings"], WEEKLY = [...BASE, "weekly"];
  function opened(path, write) {
    const p = path.split("/"), sub = p[2];
    if (p[0] === "mpSettings" && p[1] === "drillForms" && !write) return ["access", "grant"];
    if (p[0] === "mpSettings") return write ? ["access"] : [];
    if (p[0] === "mpWeeklyClaims" || p[0] === "mpWeeklyDaily") return write ? [...WEEKLY, "class", "event"] : WEEKLY;
    if (write && p[0] === "mpLearning") return p[2] ? [...BASE, "state"] : BASE;
    if (write && p[0] === "mpLearningMonths") return [...BASE, "record:" + path];
    if (p[0] === "mpTraining" && sub === "units") return [...BASE, "kind"];
    if (p[0] === "mpGrowthProof") return write ? BASE : [...BASE, "student"];
    if (p[0] === "mpGrants" && write) return [...BASE, "student"];
    if (p[0] === "mpCreations") return sub === "versions" ? [...BASE, "creation:" + path] : write ? [...BASE, "grant"] : BASE;
    if (p[0] === "mpLibrary" && write) return p[4] ? [...BASE, "item"] : sub ? [...BASE, "creation", "result"] : BASE;
    if (p[0] === "mpLab" && write) return [...BASE, "lab"];
    if (p[0] !== "mpClasses") return BASE;
    if (!sub) return p[1] && !write ? [] : BASE;
    if (sub === "assignments") return write ? [...BASE, "class"] : BASE;
    if (sub === "examPlans") {
      const base = [...BASE, "class"];
      if (p[4] === "missions") return [...base, "plan", "previous"];
      return p[4] === "progress" && write ? [...base, "plan", "mission", "previous"] : base;
    }
    if (sub === "weeklyEvents" && p[4] === "boards" && !p[6] && !write) return BASE;
    if (sub === "weekly" || sub === "weeklyEvents" || sub === "weeklyScores") return write && p[4] ? [...WEEKLY, "class", "claim"] : [...WEEKLY, "class"];
    return [...BASE, "class"];
  }
  // record: {op: "get"|"query"|"listen"|"change"|"write", path | paths, docs, own}
  function bill(record) {
    if (record.op === "change") return {docs: record.docs, rules: 0};
    const rules = new Set((record.paths || [record.path]).flatMap(p => record.own ? [] : opened(p, record.op === "write")));
    return {docs: record.op === "write" ? 0 : Math.max(1, record.docs), rules: rules.size};
  }
  function total(records) {
    const sum = {reads: 0, docs: 0, rules: 0, requests: 0, writes: 0, by: {}};
    for (const r of records) {
      const b = bill(r), key = (r.paths ? r.paths[0] : r.path).split("/").filter((_, i) => i % 2 === 0).join("/") + (r.op === "write" ? " (write)" : "");
      sum.docs += b.docs; sum.rules += b.rules; sum.reads += b.docs + b.rules;
      if (r.op !== "change") sum.requests++;
      if (r.op === "write") sum.writes += r.paths.length;
      sum.by[key] = (sum.by[key] || 0) + b.docs + b.rules;
    }
    return sum;
  }
  const FEATURE = [[/^mpClasses\/[^/]+\/(weekly|weeklyEvents|weeklyScores)/, "Weekly"], [/^mpWeekly/, "Weekly"], [/^mpGrowth|^mpMine|^mpGrants|^mpCreations|^mpLibrary|^mpLab|^mpSettings\/(lab|growthContent|drillForms)|^mpClasses\/[^/]+\/assignments/, "課題と成長"], [/^mpClasses\/[^/]+\/(reviews|reviewKeys)/, "5min Review"], [/^mpReview/, "5min Review"],
    [/^mpClasses\/[^/]+\/examPlans/, "定期テスト対策"], [/^(mpCatalog|mpCatalogPages|mpUnits|mpTraining\/|mathPracticeMaterials|mathPracticeQuestions)/, "教材"], [/^(mathPracticeAttempts|mpTrainingAttempts|mpTrainingProgress|mpLearning|mpLearningMonths)/, "学習記録"],
    [/^(mpClassMonths|mpClassFirst)/, "クラス集計"], [/^(mpAccess|mpSettings|mpClasses|mpClassCodes)/, "ログイン・名簿"]];
  const feature = path => FEATURE.find(([p]) => p.test(path))?.[1] || "その他";
  // {feature: {reads, writes, requests}}
  function byFeature(records) {
    const out = {};
    for (const r of records) {
      const f = out[feature(r.paths ? r.paths[0] : r.path)] ||= {reads: 0, writes: 0, requests: 0}, b = bill(r);
      f.reads += b.docs + b.rules;
      if (r.op === "write") f.writes += r.paths.length;
      if (r.op !== "change") f.requests++;
    }
    return out;
  }
  // The free quota is counted from midnight Pacific time.
  const quotaDay = (at = new Date()) => new Intl.DateTimeFormat("en-CA", {timeZone: "America/Los_Angeles"}).format(at);
  function install() {
    const F = firebase.firestore, D = F.DocumentReference.prototype, Q = F.Query.prototype, W = F.WriteBatch.prototype, T = F.Transaction?.prototype;
    const log = window.__reads = {list: [], fly: 0}, paths = new WeakMap(), batches = new WeakMap();
    const pathOf = q => q.path || paths.get(q) || "?", own = p => p === "mpAccess/" + window.mathPracticeFirebase?.auth?.currentUser?.uid;
    const track = (promise, done) => { log.fly++; promise.then(x => { log.fly--; done(x); }, () => { log.fly--; }); return promise; };
    for (const name of ["where", "orderBy", "limit", "startAfter", "startAt", "endAt", "endBefore", "limitToLast"]) {
      const f = Q[name]; if (f) Q[name] = function (...a) { const r = f.apply(this, a); paths.set(r, pathOf(this)); return r; };
    }
    const docGet = D.get, queryGet = Q.get, commit = W.commit;
    D.get = function (...a) { const path = this.path; return track(docGet.apply(this, a), s => s.metadata.fromCache || log.list.push({op: "get", path, docs: 1, own: own(path)})); };
    Q.get = function (...a) { const path = pathOf(this); return track(queryGet.apply(this, a), s => s.metadata.fromCache || log.list.push({op: "query", path, docs: s.size})); };
    for (const proto of [D, Q]) {
      const f = proto.onSnapshot;
      proto.onSnapshot = function (...a) {
        const path = pathOf(this), i = a.findIndex(x => typeof x === "function" || typeof x?.next === "function");
        let first = true; log.fly++;
        const seen = s => {
          if (s.metadata.fromCache) return;
          const n = s.docChanges ? s.docChanges().length : 1;
          if (first) { first = false; log.fly--; log.list.push({op: "listen", path, docs: s.docs ? s.size : 1, own: own(path)}); }
          else if (n && s.docChanges) log.list.push({op: "change", path, docs: n});
        };
        if (typeof a[i] === "function") { const next = a[i]; a[i] = s => { seen(s); next(s); }; }
        else { const o = a[i]; a[i] = {...o, next: s => { seen(s); o.next(s); }}; }
        const stop = f.apply(this, a);
        return () => { if (first) { first = false; log.fly--; } stop(); };
      };
    }
    for (const name of ["set", "update", "delete"]) {
      const one = D[name], many = W[name];
      D[name] = function (...a) { const path = this.path; return track(one.apply(this, a), () => log.list.push({op: "write", paths: [path]})); };
      W[name] = function (ref, ...a) { batches.set(this, [...(batches.get(this) || []), ref.path]); return many.call(this, ref, ...a); };
    }
    W.commit = function (...a) { const all = batches.get(this) || []; return track(commit.apply(this, a), () => all.length && log.list.push({op: "write", paths: all})); };
    if (T) { const f = T.get; T.get = function (ref) { return f.call(this, ref).then(s => { log.list.push({op: "get", path: ref.path, docs: 1}); return s; }); }; }
  }
  const KEY = "mp-usage-meter", api = {opened, bill, total, feature, byFeature, quotaDay, install};
  if (typeof module !== "undefined") { module.exports = api; return; }
  root.MathPracticeMeter = api;
  let on = false;
  try {
    const q = new URLSearchParams(root.location.search).get("meter");
    if (q === "1" || q === "0") localStorage.setItem(KEY + ":on", q);
    on = localStorage.getItem(KEY + ":on") === "1";
  } catch { /* private mode */ }
  if (!on || !root.firebase?.firestore) return;
  install();
  function flush() {
    const rows = root.__reads.list.splice(0);
    if (!rows.length) return;
    try {
      const all = JSON.parse(localStorage.getItem(KEY) || "{}"), day = all[quotaDay()] ||= {};
      for (const [f, v] of Object.entries(byFeature(rows))) { const o = day[f] ||= {reads: 0, writes: 0, requests: 0}; for (const k in v) o[k] += v[k]; }
      for (const old of Object.keys(all).sort().slice(0, -31)) delete all[old];
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch { /* quota: figures of this moment are lost */ }
    draw();
  }
  const box = document.createElement("details");
  box.className = "usage-meter";
  box.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:99;max-width:320px;background:#fff;color:#1f2937;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;font-size:13px";
  function draw() {
    let day = {};
    try { day = JSON.parse(localStorage.getItem(KEY) || "{}")[quotaDay()] || {}; } catch { /* none */ }
    const rows = Object.entries(day).sort((a, b) => b[1].reads - a[1].reads), sum = k => rows.reduce((n, [, v]) => n + v[k], 0);
    const head = document.createElement("summary"), table = document.createElement("table"), save = document.createElement("button");
    head.textContent = "この端末の今日：読み取り " + sum("reads") + "・書き込み " + sum("writes") + "（計算値）";
    for (const [f, v] of rows) { const tr = table.insertRow(); for (const t of [f, v.reads, v.writes]) { const td = tr.insertCell(); td.textContent = t; td.style.padding = "2px 8px 2px 0"; } }
    save.type = "button"; save.textContent = "JSONを保存";
    save.onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({schema: "mp-usage-meter/1", kind: "calculated", days: JSON.parse(localStorage.getItem(KEY) || "{}")}, null, 1)], {type: "application/json"})); a.download = "mp-usage-" + quotaDay() + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
    box.replaceChildren(head, table, save);
  }
  root.addEventListener("DOMContentLoaded", () => { document.body.append(box); draw(); });
  setInterval(flush, 3000);
  root.addEventListener("pagehide", flush);
})(typeof window !== "undefined" ? window : globalThis);
