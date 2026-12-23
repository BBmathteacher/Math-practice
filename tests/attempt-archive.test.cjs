"use strict";
// The archive gives back every record exactly, and every feature the same result as from the original records.
const assert = require("node:assert/strict"), test = require("node:test");
const Z = require("../attempt-archive.js"), F = require("./fixtures/attempt-records.cjs"), A = require("../first-accuracy.js"), CM = require("../class-months.js"), L = require("../learning-state.js"), R = require("../class-records.js"), {expand} = require("../attempt-outbox.js");
const questions = F.bank(4000), byId = new Map(questions.map(q => [q.id, q])), START = Date.UTC(2026, 3, 1);
const view = list => list.map(r => [r.id, Z.plain(r.data)]).sort((a, b) => a[0] < b[0] ? -1 : 1);
const byMonth = list => { const m = new Map(); for (const r of list) { const k = r.data.uid + "_" + r.data.date.slice(0, 7); m.set(k, [...m.get(k) || [], r]); } return m; };
async function roundTrip(list) { const out = []; for (const l of byMonth(list).values()) for (const p of await Z.pack(l)) out.push(...await Z.unpack(p.data)); return out; }

test("every record comes back exactly, in the usual and in older or unexpected forms", async () => {
  for (let seed = 1; seed <= 30; seed++) {
    const list = F.student("u" + seed, "c1", questions, {start: START, days: 60, seed, odd: seed % 3 ? 0.3 : 0});
    assert.deepEqual(view(await roundTrip(list)), view(list));
  }
  assert.deepEqual(await Z.unpack((await Z.pack([]))[0].data), []);
});
test("what cannot be kept exactly is refused, not changed", async () => {
  const one = d => Z.pack([{id: "a", data: d}]), r = F.student("u", "c", questions, {start: START, days: 3})[0];
  for (const bad of [{x: undefined}, {x: NaN}, {x: -0}, {x: new Date()}, {x: new Uint8Array(2)}, {$t: 1}]) await assert.rejects(one(bad), /archive/);
  await assert.rejects(Z.pack([r, r]), /twice/);
});
test("damage and a missing or changed record are noticed", async () => {
  const list = F.student("u", "c", questions, {start: START, days: 30, seed: 4}), [p] = await Z.pack(list);
  for (const at of [2, 50, p.data.length - 5]) { const b = p.data.slice(); b[at] ^= 1; let got = null; try { got = await Z.digest(await Z.unpack(b)); } catch {} assert.notEqual(got, p.digest); }
  assert.notEqual(await Z.digest(list.slice(1)), p.digest);
  const c = structuredClone(Z.plain(list[0].data)); c.answers[0].correct = !c.answers[0].correct;
  assert.notEqual(await Z.digest([{id: list[0].id, data: {...c, createdAt: list[0].data.createdAt}}, ...list.slice(1)]), p.digest);
  assert.equal(await Z.digest([...list].reverse()), p.digest);
});
test("a very large month is split into documents below the limit", async () => {
  const list = F.student("u", "c", questions, {start: START, days: 28, perDay: 700, seed: 2}), parts = await Z.pack(list);
  assert.ok(parts.length > 1 && parts.every(p => p.data.length <= Z.MAX)); assert.equal(parts.reduce((n, p) => n + p.n, 0), list.length);
  assert.deepEqual(view((await Promise.all(parts.map(p => Z.unpack(p.data)))).flat()), view(list));
});
test("学習カルテ・苦手克服・間隔反復・初回正答率・Test Craft: the same from archived months plus recent records", async () => {
  const all = []; for (let i = 0; i < 6; i++) all.push(...F.student("s" + i, "c1", questions.slice(0, 1200), {start: START, days: 300, perDay: 3, seed: 50 + i}));
  const old = all.filter(r => r.data.date < "2026-12-01"), mixed = [...all.filter(r => r.data.date >= "2026-12-01"), ...await roundTrip(old)]; // another order than the original
  assert.ok(old.length > all.length / 2);
  const results = list => {
    const first = A.make("c1"); for (const r of list) A.add(first, r.id, r.data); first.complete = true;
    const seen = new Map(), months = [...new Set(list.map(r => r.data.date.slice(0, 7)))].sort().map(m => CM.build(list.filter(r => r.data.date.startsWith(m)).flatMap(r => expand(r.id, r.data)), u => seen.get(u) || seen.set(u, L.seenSet()).get(u), id => byId.get(id)).body);
    const out = {first: A.report(first), testCraft: CM.exportFile("c1", ["2026-04", "2027-01"], CM.merge(months)), students: []};
    for (let i = 0; i < 6; i++) {
      const mine = list.filter(r => r.data.uid === "s" + i), one = A.individual(); for (const r of mine) A.addIndividual(one, r.id, r.data);
      const rows = mine.flatMap(r => expand(r.id, r.data)).sort((a, b) => a.answeredAt - b.answeredAt || (a.id < b.id ? -1 : 1)), state = L.create("s" + i), closed = new Map();
      L.add(state, rows); state.complete = true; L.close(state, L.due(state, "2027-02-10"), closed, byId);
      const sorted = m => [...m].map(([k, v]) => [k, JSON.stringify(v, (_, x) => x instanceof Set ? [...x].sort() : x)]).sort();
      out.students.push({karte: A.individualReport(one), months: [...closed].sort(), sum: state.sum, weak: sorted(L.weak(state, state.recent, byId)), spaced: sorted(L.spaced(state, state.recent, byId)), status: mine.map(r => R.compact(r.data)).map(x => JSON.stringify(x)).sort()});
    }
    return out;
  };
  const a = results(all), b = results(mixed);
  assert.ok(a.testCraft.units.length && a.first.n && a.students.every(s => s.months.length && s.weak.length && s.spaced.length));
  assert.deepEqual(b, a);
});
