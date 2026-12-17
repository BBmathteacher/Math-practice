const test=require("node:test"), assert=require("node:assert/strict");
const inv=require("../staff-inventory.js");
const q=(id,materialId,published=false,kind="類題")=>({id,materialId,published,kind,section:"平面",subunit:"演算",text:"synthetic"});
test("1368 unpublished registration rows are included even with no delivery catalog",async()=>{
  let calls=0;
  const rows=Array.from({length:1368},(_,i)=>q("synthetic-"+i,"vector"));
  const entry=await inv.load(["vector"],async(id,limit)=>{calls++;assert.equal(id,"vector");assert.equal(limit,3000);return rows;});
  assert.equal(calls,1);assert.equal(entry.state,"ready");assert.equal(entry.rows.length,1368);
  assert.deepEqual(inv.counts(entry.rows),{total:1368,original:0,similar:1368,practice:0,other:0,published:0});
  assert.match(inv.label(entry),/登録 1,368問.*公開設定 0/);
  assert.equal("text" in entry.rows[0],false);
});
test("material scopes are deduplicated and exact zero is only after a successful query",async()=>{
  const calls=[];
  const entry=await inv.load(["a","a","b"],async(id,limit)=>{calls.push([id,limit]);return id==="a"?[q("q1","a",true,"演習")]:[];});
  assert.deepEqual(calls,[["a",3000],["b",2999]]);
  assert.equal(inv.counts(entry.rows).published,1);
  assert.match(inv.label(await inv.load(["a"],async()=>[])),/登録 0問/);
  for(const state of [undefined,"error","loading"])assert.doesNotMatch(inv.label(state?{state}:null),/登録 0問/);
  assert.match(inv.label(null),/未取得/);
});
test("cap is labelled as a lower bound, never falsely exact",async()=>{
  let calls=0;
  const entry=await inv.load(["a","b"],async(id,limit)=>{calls++;return Array.from({length:limit},(_,i)=>q(String(i),id));},()=>true,4);
  assert.equal(calls,1);assert.equal(entry.state,"limited");assert.equal(entry.minimum,4);assert.equal(entry.rows.length,0);
  assert.match(inv.label(entry),/4問以上/);
});
test("error, wrong material and stale session cannot return a successful count",async()=>{
  await assert.rejects(inv.load(["a"],async()=>{throw new Error("offline");}),/offline/);
  await assert.rejects(inv.load(["a"],async()=>[q("q1","b")]),/scope mismatch/);
  let current=true;
  assert.equal((await inv.load(["a","b"],async()=>{current=false;return [q("q1","a")];},()=>current)).state,"cancelled");
});
test("legacy variant/exercise are counted without calling them originals",()=>{
  assert.deepEqual(inv.counts([q("a","m",true,"variant"),q("b","m",false,"exercise"),q("c","m",false,"原題"),q("d","m",false,"unknown")]),
    {total:4,original:1,similar:1,practice:1,other:1,published:1});
});
