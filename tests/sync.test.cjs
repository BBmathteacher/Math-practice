const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(require("node:path").resolve(__dirname, "../app.js"), "utf8");
const sync = source.slice(source.indexOf("  async function readCatalog"), source.indexOf("  async function loadCloudData"));
const {readCatalog, readAttempts} = vm.runInNewContext(sync + "\n({readCatalog,readAttempts})", {
  window:{MATH_PRACTICE_ENABLE_FIRESTORE_CATALOG:true}
});

test("catalog reuses only current chunks and removes withdrawn chunks", async () => {
  const cache = {published:true, hash:"a", count:1, questions:[{id:"one", published:true}]};
  const session = {chunks:new Map([["a",cache],["gone",cache]])};
  let reads = 0;
  const db = {collection:col=>({doc:()=>({get:async()=>{
    reads++;
    assert.equal(col, "mathPracticeCatalogIndex");
    return {exists:true, data:()=>({published:true, count:1, chunks:{a:"a"}})};
  }})})};
  const result = await readCatalog(db, session, {get:async()=>{throw Error("unexpected fallback");}});
  assert.equal(result.docs[0].id, "one");
  assert.equal(reads, 1);
  assert.deepEqual([...session.chunks.keys()], ["a"]);
});

test("catalog rejects internal provenance and falls back to the existing authorized query", async () => {
  const session = {chunks:new Map()};
  const db = {collection:col=>({doc:()=>({get:async()=>({
    exists:true,
    data:()=>col.endsWith("Index") ? {published:true, count:1, chunks:{a:"a"}} : {
      published:true, hash:"a", count:1, questions:[{id:"one", published:true, sourceJson:"private"}]
    }
  })})})};
  const marker = {};
  assert.equal(await readCatalog(db, session, {get:async()=>marker}), marker);
  assert.equal(session.chunks.size, 0);
});

test("an unavailable history index falls back to a complete history read", async () => {
  const cursor = {seconds:1, nanoseconds:1};
  const snapshot = {docs:[]};
  const query = {where:(key,op,value)=>{
    assert.equal(key, "createdAt"); assert.equal(op, ">="); assert.equal(value, cursor);
    return {get:async()=>{throw Error("index unavailable");}};
  }, get:async()=>snapshot};
  const result = await readAttempts(query, {cursor});
  assert.equal(result.incremental, false);
  assert.equal(result.snapshot, snapshot);
});
