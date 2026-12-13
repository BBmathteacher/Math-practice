const assert = require("node:assert/strict");
const test = require("node:test");
const {createHash, webcrypto} = require("node:crypto");
const {create} = require("../question-bank.js");

const key = ["数学A","fixture","場合の数","場合の数","組合せ"];
function fixture(text = "合成問題", overrides = {}) {
  const row = {id:"q", originalId:"o", kind:"類題", subject:key[0], materialId:key[1], chapter:key[2],
    section:key[3], subunit:key[4], published:true, text, choices:["1","2","3","4"], answer:0, ...overrides};
  const body = JSON.stringify([row]);
  const sha256 = createHash("sha256").update(body).digest("hex");
  const entry = {key, file:sha256+".json", sha256, count:1,
    items:[[row.id,row.originalId,row.problemNumber??null,row.kind]]};
  return {entry, body};
}
function loader(initial) {
  let current = initial;
  const calls = [];
  const bank = create("https://fixture.invalid/", {subtle:webcrypto.subtle, fetcher:async url => {
    calls.push(url.pathname);
    if(url.pathname === "/manifest.json") return Response.json({schemaVersion:2,count:1,units:[current.entry]});
    return new Response(current.body, {status:200});
  }});
  return {bank,calls,update(next){current=next;}};
}

test("catalog is metadata only, concurrent exercise fetches share a request, and same unit is cached", async () => {
  const {bank,calls} = loader(fixture());
  const [meta] = await bank.open();
  assert.deepEqual(calls, ["/manifest.json"]);
  assert.equal(meta.id,"q");
  assert.equal(meta.text,undefined);
  const [a,b] = await Promise.all([bank.questions(["q"]), bank.questions(["q"])]);
  assert.deepEqual(a,b);
  assert.equal(calls.length,2);
  await bank.questions(["q"]);
  assert.equal(calls.length,2);
});
test("a new content digest is loaded after catalog refresh", async () => {
  const {bank,calls,update} = loader(fixture());
  await bank.open();
  await bank.questions(["q"]);
  update(fixture("変更後の合成問題"));
  await bank.open();
  assert.equal((await bank.questions(["q"]))[0].text,"変更後の合成問題");
  assert.notEqual(calls[1],calls[3]);
});
test("legacy catalogs, original questions, private fields and corrupt bodies are refused", async () => {
  for(const options of [{kind:"原題"},{originalId:null}]){
    const {bank,calls}=loader(fixture("合成",options));
    await assert.rejects(bank.open());
    assert.equal(calls.length,1);
  }
  for(const options of [{published:false},{sourceJson:"非公開の合成フィールド"}]){
    const {bank}=loader(fixture("合成",options));
    await bank.open();
    await assert.rejects(bank.questions(["q"]));
  }
  const valid = fixture();
  const {bank}=loader({...valid,body:valid.body.replace("合成問題","破損")});
  await bank.open();
  await assert.rejects(bank.questions(["q"]), /hash mismatch/);
  const legacy = create("https://fixture.invalid/", {subtle:webcrypto.subtle,fetcher:async()=>Response.json({schemaVersion:1,units:[]})});
  await assert.rejects(legacy.open(), /Invalid question catalog/);
});
test("an earlier catalog response cannot replace an already refreshed catalog", async () => {
  const old = fixture("古い問題"), current = fixture("新しい問題");
  let resolveOld;
  let request = 0;
  const manifest = data => Response.json({schemaVersion:2,count:1,units:[data.entry]});
  const bank = create("https://fixture.invalid/", {subtle:webcrypto.subtle, fetcher:async url => {
    if (url.pathname !== "/manifest.json") {
      assert.equal(url.pathname,"/"+current.entry.file);
      return new Response(current.body);
    }
    if (++request === 1) return new Promise(resolve => { resolveOld = resolve; });
    return manifest(current);
  }});
  const stale = bank.open();
  await bank.open();
  resolveOld(manifest(old));
  await stale;
  assert.equal((await bank.questions(["q"]))[0].text,"新しい問題");
});
