const assert = require("node:assert/strict");
const test = require("node:test");
const {save} = require("../answer-save.js");

const expected = {uid:"u",questionId:"q",selected:1,correct:true,createdAt:"serverTimestamp"};
function fixture() {
  let row;
  let loseAck=false, cached=false, pending=false;
  const calls=[];
  const ref={
    async get(options) {
      assert.deepEqual(options,{source:"server"});
      calls.push("get");
      return {exists: Boolean(row), data:()=>row, metadata:{fromCache:cached,hasPendingWrites:pending}};
    },
    async set(value) {
      calls.push("write");
      if(row) throw new Error("existing answers are immutable");
      row={...value, createdAt:{toMillis:()=>123}};
      if(loseAck) throw new Error("fixture disconnected before acknowledgement");
    },
  };
  return {ref,calls,cache(){cached=true;},pending(){pending=true;},loseAck(){loseAck=true;},mutate(value){Object.assign(row,value);}};
}

test("uses confirmed server contents and a committed timestamp",async()=>{
  const f=fixture();
  assert.equal((await save(f.ref,expected)).createdAt.toMillis(),123);
  assert.deepEqual(f.calls,["write","get"]);
});
test("lost acknowledgement retries by reading the same document and never writes twice",async()=>{
  const f=fixture();f.loseAck();
  await assert.rejects(save(f.ref,expected),/disconnected/);
  assert.equal((await save(f.ref,expected,{retry:true})).uid,"u");
  assert.deepEqual(f.calls,["write","get"]);
});
test("cached, pending, mismatched and lost-session results never confirm",async()=>{
  const f=fixture();await save(f.ref,expected);f.cache();
  await assert.rejects(save(f.ref,expected,{retry:true}),/サーバー/);
  const p=fixture();p.pending();
  await assert.rejects(save(p.ref,expected),/サーバー/);
  const stale=fixture();await save(stale.ref,expected);stale.mutate({selected:0});
  await assert.rejects(save(stale.ref,expected,{retry:true}),/一致/);
  const replaced=fixture();
  await assert.rejects(save(replaced.ref,expected,{isCurrent:()=>replaced.calls.length===0}),/セッション/);
  assert.deepEqual(replaced.calls,["write"]);
});
test("a stalled write times out; an eventual commit is recovered without another write",async()=>{
  const f=fixture();
  const write=f.ref.set;
  let complete;
  f.ref.set=value=>new Promise(resolve=>{complete=async()=>{await write(value);resolve();};});
  await assert.rejects(save(f.ref,expected,{timeoutMs:10}),/タイムアウト/);
  await complete();
  await save(f.ref,expected,{retry:true});
  assert.deepEqual(f.calls,["write","get"]);
});
