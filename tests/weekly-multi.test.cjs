// Weekly Challenge (several per class): validation, claim IDs, ranking, summary, wrong answers, auto-refresh.
// Also the network retry used for slow classroom Wi-Fi. Synthetic data only.
const assert = require("node:assert/strict");
const test = require("node:test");
const w = require("../weekly-challenge.js");
const net = require("../net-retry.js");

const NOW = Date.parse("2026-12-16T10:00:00+09:00");
const base = {title: "第3週 確率", comment: "", scopes: ["[]"], n: 10, min: 10, lock: 5, attempts: "daily",
  from: w.startOf("2026-12-16"), until: w.startOf("2026-12-17") + w.DAY};

test("event validation mirrors the Rules", () => {
  assert.deepEqual(w.validateEvent(base, NOW), []);
  assert.ok(w.validateEvent({...base, title: ""}, NOW).length);
  assert.ok(w.validateEvent({...base, title: "x".repeat(41)}, NOW).length);
  assert.ok(w.validateEvent({...base, comment: "x".repeat(301)}, NOW).length);
  assert.ok(w.validateEvent({...base, n: 20}, NOW).length);
  assert.ok(w.validateEvent({...base, min: 1, n: 50, lock: 10}, NOW).length, "time shorter than the lock total");
  assert.ok(w.validateEvent({...base, attempts: "twice"}, NOW).length);
  assert.ok(w.validateEvent({...base, until: base.from + 33 * w.DAY}, NOW).length, "longer than 32 days");
  assert.ok(w.validateEvent({...base, until: NOW - 1}, NOW).length, "already ended");
  assert.equal(w.clean(" a\u0007b ", 40), "a b");
  assert.equal(w.cleanComment("一行目\r\n二行目"), "一行目\n二行目");
});

test("attempt period and claim ID are per challenge", () => {
  const day = w.day(NOW);
  assert.equal(w.period({attempts: "daily"}, day), String(day));
  assert.equal(w.period({attempts: "once"}, day), "all");
  assert.notEqual(w.claimId("e1", String(day), "u"), w.claimId("e2", String(day), "u"), "two challenges, two claims");
  assert.equal(w.claimId("e1", "all", "u"), "e1_all_u");
});

test("the random draw is unchanged and independent per challenge", () => {
  const rows = Array.from({length: 40}, (_, i) => ({id: "q" + String(i).padStart(2, "0")}));
  const a = w.draw(rows, 10, "uid", 20000, "event-a").map(q => q.id);
  assert.deepEqual(w.draw(rows, 10, "uid", 20000, "event-a").map(q => q.id), a, "deterministic for one student/day/challenge");
  assert.notDeepEqual(w.draw(rows, 10, "uid", 20000, "event-b").map(q => q.id), a);
  assert.equal(new Set(a).size, 10);
  assert.throws(() => w.draw(rows.slice(0, 5), 10, "u", 1, "e"));
});

test("sort key orders by correct answers, then time; equal results share a rank", () => {
  assert.ok(w.sortKey(9, 300000) > w.sortKey(8, 1000));
  assert.ok(w.sortKey(9, 1000) > w.sortKey(9, 2000));
  assert.ok(Number.isSafeInteger(w.sortKey(50, 0)) && w.sortKey(0, 10800000) > 0);
  const ranked = w.rank([{seat: 3, score: 8, elapsedMs: 100}, {seat: 1, score: 9, elapsedMs: 500},
    {seat: 2, score: 8, elapsedMs: 100}, {seat: 4, score: 7, elapsedMs: 50}]);
  assert.deepEqual(ranked.map(r => [r.seat, r.rank]), [[1, 1], [2, 2], [3, 2], [4, 4]]);
});

test("teacher summary: participants, finished, average accuracy", () => {
  const s = w.summary([{n: 10, score: 8, elapsedMs: 1, seat: 1, finishedAt: 1}, {n: 10, score: 6, elapsedMs: 2, seat: 2, finishedAt: 1},
    {n: 10, seat: 3}]);
  assert.equal(s.participants, 3); assert.equal(s.finished, 2); assert.equal(s.inProgress, 1);
  assert.equal(s.averageRate, 70); assert.equal(s.averageScore, 7);
  assert.equal(s.ranking[0].seat, 1);
  assert.equal(w.summary([]).averageRate, null, "no data is null, not 0");
});

test("wrong answers keep the original question and the chosen original choice", () => {
  const qs = [{id: "a", choices: ["0", "1"], answer: 1}, {id: "b", choices: ["x", "y"], answer: 0}];
  const items = w.wrongItems(qs, [{id: "a", correct: true, selected: 1}, {id: "b", correct: false, selected: 1}, {id: "gone", correct: false}]);
  assert.equal(items.length, 1);
  assert.equal(items[0].question.id, "b"); assert.equal(items[0].selected, 1); assert.equal(items[0].index, 1);
  // A permuted question maps back: the recorded "selected" is the original index (choiceOrder).
  const p = w.permute({id: "q", choices: ["A", "B", "C", "D"], answer: 2}, "u", 1, "e");
  assert.equal(p.choices[p.answer], "C");
  assert.equal(p.choiceOrder[p.answer], 2);
});

test("a live ranking ends with its time, its screen or a long-hidden page, and comes back with the page", () => {
  let time = 0, tick = null, visible = true, shown = true, opened = 0, closed = 0, onPage = null;
  const timers = {setTimeout: fn => { tick = fn; return 1; }, clearTimeout: () => { tick = null; }};
  const page = {addEventListener: (_, fn) => { onPage = fn; }, removeEventListener: () => { onPage = null; }};
  const watch = w.live(() => { opened++; return () => { closed++; }; },
    {life: 300000, grace: 60000, visible: () => visible, shown: () => shown, page, timers, now: () => time});
  const run = () => { const f = tick; tick = null; f(); };
  watch.open(); assert.equal(opened, 1); assert.equal(watch.active, true);
  visible = false; onPage(); time += 30000; run(); assert.equal(watch.active, true, "a short look elsewhere keeps it");
  time += 40000; run(); assert.equal(watch.active, false, "a long-hidden page stops it");
  visible = true; onPage(); assert.equal(opened, 2); assert.equal(watch.active, true);
  time += 300000; run(); assert.equal(watch.active, false, "its time is over");
  assert.equal(tick, null); assert.equal(onPage, null); assert.equal(closed, 2);
  watch.open(); shown = false; run(); assert.equal(watch.active, false, "closed screen stops it");
});

test("network retry: transient errors are retried, refusals are not", async () => {
  const sleep = async () => {};
  let n = 0;
  const value = await net.retry(async () => { if (++n < 3) throw Object.assign(new Error("x"), {code: "unavailable"}); return "ok"; }, {sleep});
  assert.equal(value, "ok"); assert.equal(n, 3);
  n = 0;
  await assert.rejects(net.retry(async () => { n++; throw Object.assign(new Error("x"), {code: "permission-denied"}); }, {sleep}));
  assert.equal(n, 1, "permission-denied is not retried");
  n = 0;
  const seen = [];
  await assert.rejects(net.retry(async () => { n++; throw new TypeError("Failed to fetch"); }, {sleep, tries: 4, onRetry: a => seen.push(a)}));
  assert.equal(n, 4); assert.deepEqual(seen, [1, 2, 3]);
  await assert.rejects(net.timeout(new Promise(() => {}), 5), e => e.code === "deadline-exceeded");
  assert.equal(await net.timeout(Promise.resolve(1), 50), 1);
});

test("teacher catalog keeps healthy published materials when one unrelated material fails", async () => {
  const mats=[{id:"a",published:true},{id:"bad",published:true},{id:"old",published:true},{id:"private",published:false}];
  const calls=[];
  const reader={hierarchical:true,open:async()=>[],load:async(_,id)=>{
    calls.push(id);
    if(id==="bad") throw Error("page unavailable");
    if(id==="old") throw Object.assign(Error("missing"),{code:"missing-catalog-scope"});
    return [{id:"q",materialId:id,published:true},{id:"hidden",materialId:id,published:false}];
  }};
  const result=await w.loadPool(reader,mats,{allowPartial:true});
  assert.deepEqual(result.rows.map(q=>q.id),["q"]);
  assert.deepEqual(result.failed,["bad"]);
  assert.deepEqual(calls,["a","bad","old"]);
  await assert.rejects(w.loadPool(reader,mats),/page unavailable/);
  const scoped=await w.loadPool(reader,mats,{scopes:[JSON.parse(w.scope(result.rows[0]))]});
  assert.deepEqual(scoped.rows.map(q=>q.id),["q"]);
});
test("permission refusals and root failures are never treated as partial success", async () => {
  const mats=[{id:"a",published:true},{id:"b",published:true}];
  const denied=Object.assign(Error("denied"),{code:"permission-denied"});
  const reader={hierarchical:true,open:async()=>[],load:async(_,id)=>{
    if(id==="b") throw denied;
    return [{id:"q",materialId:id,published:true}];
  }};
  await assert.rejects(w.loadPool(reader,mats,{allowPartial:true}),e=>e===denied);
  await assert.rejects(w.loadPool({...reader,open:async()=>{throw Error("root");}},mats,{allowPartial:true}),/root/);
});
test("flat catalog still filters hidden and unrelated material", async () => {
  const reader={hierarchical:false,open:async()=>[{id:"a",materialId:"a",published:true},{id:"b",materialId:"b",published:true}]};
  const result=await w.loadPool(reader,[{id:"a",published:true},{id:"b",published:false}],{allowPartial:true});
  assert.deepEqual(result.rows.map(q=>q.id),["a"]);
  assert.deepEqual(result.failed,[]);
});

test("wrong-answer life setting is optional, integer, and bounded by the question count", () => {
  for(const v of [undefined,0,1,2,10]) assert.deepEqual(w.validateEvent({...base,wrongLimit:v},NOW),[]);
  for(const v of [-1,11,1.5,"2",null,NaN]) assert.ok(w.validateEvent({...base,wrongLimit:v},NOW).some(x=>x.includes("誤答ライフ")));
  assert.equal(w.wrongLimit(base),0);
  assert.equal(w.wrongLimit({...base,wrongLimit:2}),2);
});
test("lives count cumulative errors, not correct answers or reloads", () => {
  const results=[{correct:false},{correct:true}];
  assert.equal(w.livesLeft(2,results),1);
  assert.equal(w.livesExhausted(2,results),false);
  const restored=JSON.parse(JSON.stringify(results));
  restored.push({correct:false});
  assert.equal(w.livesLeft(2,restored),0);
  assert.equal(w.livesExhausted(2,restored),true);
  assert.equal(w.livesExhausted(0,restored),false);
  assert.equal(w.livesExhausted(1,[{correct:false}]),true);
});
