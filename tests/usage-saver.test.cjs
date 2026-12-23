const test = require("node:test"), assert = require("node:assert/strict"), {parse, create} = require("../usage-saver.js"), meter = require("../usage-meter.js");
const NOW = Date.parse("2026-12-23T12:00:00Z"), until = h => new Date(NOW + h * 3600000).toISOString();
const memory = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v)}; };
const reply = body => async () => ({ok: true, json: async () => body});
test("only a well-formed, unexpired file changes anything", () => {
  assert.equal(parse({schema: 1, level: 2, until: until(10)}, NOW).level, 2);
  for (const bad of [null, {}, {schema: 2, level: 1, until: until(1)}, {schema: 1, level: 3, until: until(1)}, {schema: 1, level: 1}, {schema: 1, level: 1, until: until(-1)}, {schema: 1, level: 2, until: until(24 * 30)}])
    assert.equal(parse(bad, NOW).level, 0);
});
test("levels stop the least needed work first and end by themselves", async () => {
  let now = NOW, asked = 0;
  const store = memory(), s = create({fetcher: async (...a) => { asked++; return reply({schema: 1, level: 1, until: until(20)})(...a); }, store, url: "x", now: () => now});
  assert.equal(s.allows("live"), true);
  assert.equal(await s.refresh(), 1);
  assert.deepEqual(["live", "prepare", "overview", "autoRanking", "anything else"].map(s.allows), [false, false, true, true, true]);
  await s.refresh(); assert.equal(asked, 1, "asked once in three hours");
  assert.equal(create({fetcher: null, store, now: () => now}).level(), 1, "kept for the next page");
  now += 21 * 3600000; assert.equal(s.level(), 0);
});
test("no file, a refusal or no network leaves the app as it is", async () => {
  for (const fetcher of [async () => { throw new Error("offline"); }, async () => ({ok: false}), reply("nonsense")]) {
    const s = create({fetcher, store: memory(), now: () => NOW});
    assert.equal(await s.refresh(), 0); assert.equal(s.allows("live"), true);
  }
});
test("the meter groups reads by feature and counts days as the quota does", () => {
  const got = meter.byFeature([{op: "query", path: "mpClasses/c/weeklyEvents", docs: 0}, {op: "write", paths: ["mathPracticeAttempts/a"]}, {op: "change", path: "mpClasses/c/weeklyEvents/e/boards/all/scores", docs: 2}, {op: "get", path: "mpUnits/h", docs: 1}]);
  assert.deepEqual(got, {Weekly: {reads: 7, writes: 0, requests: 1}, "学習記録": {reads: 2, writes: 1, requests: 1}, "教材": {reads: 3, writes: 0, requests: 1}});
  assert.equal(meter.quotaDay(new Date("2026-12-24T07:59:00Z")), "2026-12-23");
  assert.equal(meter.quotaDay(new Date("2026-12-24T08:00:00Z")), "2026-12-24");
});
