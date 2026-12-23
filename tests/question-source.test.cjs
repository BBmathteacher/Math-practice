// Firestore-backed question source: reads, device cache by content hash, and refusal handling.
const assert = require("node:assert/strict");
const test = require("node:test");
const { create, clear, localCache } = require("../question-source.js");
const catalog = require("../question-catalog.js");
const { buildRelease } = require("../question-bank-build.cjs");
const { inventory } = require("./fixtures/synthetic-bank.cjs");

const UNITS = [["数学A", "matA", "場合の数と確率", "場合の数", "順列", 3], ["数学A", "matA", "場合の数と確率", "確率", "条件付き確率", 2]];

function fakeDb(files, { deny = new Set() } = {}) {
  const docs = new Map([["mpCatalog/current", files["manifest.json"]]]);
  for (const [name, body] of Object.entries(files)) {
    const page = name.match(/^index\/([a-f0-9]{64})\.json$/), unit = name.match(/^([a-f0-9]{64})\.json$/);
    if (page) docs.set("mpCatalogPages/" + page[1], body);
    if (unit) docs.set("mpUnits/" + unit[1], body);
  }
  const reads = [];
  return {
    reads,
    collection: c => ({ doc: id => ({ get: async () => {
      const key = c + "/" + id;
      reads.push(key);
      if (deny.has(c)) throw Object.assign(new Error("denied"), { code: "permission-denied" });
      return { exists: docs.has(key), data: () => ({ body: docs.get(key) }) };
    } }) }),
  };
}
function memoryCache() {
  const map = new Map();
  return { map, get: async h => map.get(h) ?? null, put: async (h, b) => { map.set(h, b); }, remove: async h => { map.delete(h); } };
}

async function firstPractice(db, cache) {
  const source = create(db, { cache, subtle: globalThis.crypto.subtle });
  const bank = catalog.create(source.base, { fetcher: source.fetcher, subtle: globalThis.crypto.subtle });
  await bank.open();
  const questions = await bank.load("数学A", "matA");
  const bodies = await bank.questions(questions.filter(q => q.subunit === "順列").map(q => q.id));
  return { source, bodies };
}

test("cold device: root, subject page, material page and one unit; warm device: root only", async () => {
  const { rows, ledger } = inventory(UNITS);
  const { files } = buildRelease(rows, ledger, UNITS.map(u => u.slice(0, 5)), "r1");
  const db = fakeDb(files), cache = memoryCache();
  const cold = await firstPractice(db, cache);
  assert.equal(cold.bodies.length, 3);
  assert.ok(cold.bodies.every(q => q.text.startsWith("合成問題")));
  assert.equal(cold.source.stats.reads, 4);
  assert.deepEqual(db.reads.map(r => r.split("/")[0]), ["mpCatalog", "mpCatalogPages", "mpCatalogPages", "mpUnits"]);
  const warm = await firstPractice(db, cache);
  assert.equal(warm.source.stats.reads, 1, "only the live root is read again");
  assert.equal(warm.source.stats.cacheHits, 3);
});

test("a corrupted device copy is discarded and fetched again", async () => {
  const { rows, ledger } = inventory(UNITS);
  const { files } = buildRelease(rows, ledger, UNITS.map(u => u.slice(0, 5)), "r1");
  const db = fakeDb(files), cache = memoryCache();
  await firstPractice(db, cache);
  for (const key of cache.map.keys()) cache.map.set(key, "tampered");
  const again = await firstPractice(db, cache);
  assert.equal(again.bodies.length, 3);
  assert.equal(again.source.stats.reads, 4);
});

test("no release, refused access and missing files surface as errors with a status", async () => {
  const { rows, ledger } = inventory(UNITS);
  const { files } = buildRelease(rows, ledger, UNITS.map(u => u.slice(0, 5)), "r1");
  const empty = create(fakeDb({ "manifest.json": undefined }), { cache: null });
  const emptyDb = fakeDb({});
  emptyDb.collection = () => ({ doc: () => ({ get: async () => ({ exists: false }) }) });
  const none = create(emptyDb, { cache: null });
  await assert.rejects(catalog.create(none.base, { fetcher: none.fetcher }).open(), /unavailable/);
  assert.equal(none.stats.lastStatus, 404);
  const denied = create(fakeDb(files, { deny: new Set(["mpUnits"]) }), { cache: null });
  const bank = catalog.create(denied.base, { fetcher: denied.fetcher });
  await bank.open();
  const qs = await bank.load("数学A", "matA");
  await assert.rejects(bank.questions([qs[0].id]), /unavailable/);
  assert.equal(denied.stats.lastStatus, 403);
  assert.ok(empty);
});

test("a suspended or stopped account cannot open questions left in the device cache, and the cache is purged", async () => {
  const { rows, ledger } = inventory(UNITS);
  const { files } = buildRelease(rows, ledger, UNITS.map(u => u.slice(0, 5)), "r1");
  const cache = memoryCache();
  await firstPractice(fakeDb(files), cache);
  assert.ok(cache.map.size > 0, "warm device cache");
  let purged = 0;
  const source = create(fakeDb(files, { deny: new Set(["mpCatalog", "mpCatalogPages", "mpUnits"]) }),
    { cache, purge: async () => { purged++; cache.map.clear(); } });
  const bank = catalog.create(source.base, { fetcher: source.fetcher });
  await assert.rejects(bank.open(), /unavailable/, "the live root is always read from the server first");
  assert.equal(source.stats.lastStatus, 403);
  assert.equal(source.stats.cacheHits, 0, "nothing was served from the device cache");
  assert.equal(purged, 1);
  assert.equal(cache.map.size, 0);
});

function fakeStorage() {
  const caches = new Map(), counts = { listed: 0 };
  return { caches, counts, storage: {
    open: async name => {
      if (!caches.has(name)) caches.set(name, new Map());
      const kept = caches.get(name);
      return { match: async r => kept.has(r.url) ? new Response(kept.get(r.url)) : undefined,
        put: async (r, response) => { kept.set(r.url, await response.text()); },
        keys: async () => (counts.listed++, [...kept.keys()].map(url => ({ url }))), delete: async r => kept.delete(r.url) };
    },
    delete: async name => caches.delete(name),
  } };
}

test("opening every unit of a 45,617-question release does not push the catalog pages off the device", async () => {
  const { storage, caches, counts } = fakeStorage(), cache = localCache(storage), name = n => n.toString(16).padStart(64, "0");
  for (let n = 0; n < 72; n++) await cache.put(name(n), "page " + n, true);
  for (let n = 72; n < 1700; n++) await cache.put(name(n), "unit " + n);
  assert.ok(counts.listed === 0, "a write does not list every copy");
  await cache.trim();
  assert.equal(await cache.get(name(0), true), "page 0");
  assert.equal(caches.get("mp-bank-v1").size, 1500, "still bounded");
});

test("sign-out removes question bodies and keeps catalog pages; a refusal removes both; older copies are moved", async () => {
  const { storage, caches } = fakeStorage(), cache = localCache(storage), h = c => c.repeat(64);
  await cache.put(h("a"), "page", true); await cache.put(h("b"), "unit");
  await cache.put(h("c"), "page of the previous version");
  assert.equal(await cache.get(h("c"), true), "page of the previous version");
  assert.equal(caches.get("mp-bank-v1").size, 1, "moved, not copied");
  await clear(storage, { keepPages: true });
  assert.equal(await cache.get(h("b")), null); assert.equal(await cache.get(h("a"), true), "page"); assert.ok(await cache.get(h("c"), true));
  await clear(storage);
  assert.equal(await cache.get(h("a"), true), null);
});
