const assert = require("node:assert/strict");
const test = require("node:test");
const {createHash,webcrypto} = require("node:crypto");
const {open} = require("../question-catalog.js");
const hash = str => createHash("sha256").update(str).digest("hex");

function fixture() {
  const files=new Map(), requests=[];
  function page(value) {
    const body=JSON.stringify(value), sha256=hash(body);
    files.set("/index/"+sha256+".json",body);return sha256;
  }
  const row={id:"q",originalId:"o",kind:"類題",subject:"数学A",materialId:"m",chapter:"c",section:"s",subunit:"u",
    published:true,text:"合成問題",choices:["1","2","3","4"],answer:0};
  const body=JSON.stringify([row]), digest=hash(body);
  const shard=digest+".json";
  files.set("/"+shard,body);
  const flat={schemaVersion:2,count:1,units:[{key:["数学A","m","c","s","u"],file:shard,
    sha256:digest,count:1,items:[["q","o",null,"類題"]]}]};
  const m=page(flat);
  const a=page({subject:"数学A",materials:[{id:"m",sha256:m}]});
  const manifest={schemaVersion:3,subjects:[{id:"数学A",sha256:a}]};
  files.set("/manifest.json",JSON.stringify(manifest));
  return {files,requests,flat,flatPath:"/index/"+m+".json",root:manifest,
    options:{subtle:webcrypto.subtle,fetcher:async url=>{
      requests.push(url.pathname);
      return new Response(files.get(url.pathname),{status:files.has(url.pathname)?200:404});
    }}};
}
const base="https://fixture.invalid/";
test("root, selected subject, selected material and one unit are fetched separately",async()=>{
  const f=fixture(), catalog=await open(base,f.options);
  assert.deepEqual(catalog.subjects,["数学A"]);
  assert.equal(f.requests.length,1);
  assert.deepEqual(await catalog.materials("数学A"),["m"]);
  const {bank,questions}=await catalog.material("数学A","m");
  assert.equal(questions.length,1);
  assert.equal(f.requests.length,3);
  await Promise.all([bank.questions(["q"]),bank.questions(["q"])]);
  assert.equal(f.requests.length,4);
  await assert.rejects(catalog.material("数学A","restricted"),{code:"missing-catalog-scope"});
  assert.equal(f.requests.length,4);
});
test("legacy version 2 is a supported adapter and corrupt pages do not trigger unscoped fallback",async()=>{
  const f=fixture();
  const old=fixture();old.files.set("/manifest.json",JSON.stringify(old.flat));
  const adapter=await open(base,old.options);
  assert.equal(adapter.version,2);
  assert.equal((await adapter.bank.questions(["q"]))[0].originalId,"o");
  f.files.set(f.flatPath,JSON.stringify({...f.flat,count:0}));
  const catalog=await open(base,f.options);
  await assert.rejects(catalog.material("数学A","m"),error=>error.code !== "missing-catalog-scope" && /hash mismatch/.test(error.message));
  assert.equal(f.requests.length,3);
  f.files.set(f.flatPath,JSON.stringify(f.flat));
  assert.equal((await catalog.material("数学A","m")).questions.length,1);
});

test("live adapter lazily loads scopes, coalesces retries and preserves ID order",async()=>{
  const f=fixture();
  const reader=require("../question-catalog.js").create(base,f.options);
  const manifest=f.files.get("/manifest.json");
  f.files.delete("/manifest.json");
  await assert.rejects(reader.open(),/unavailable/);
  f.files.set("/manifest.json",manifest);
  assert.deepEqual(await reader.open(),[]);
  assert.equal(reader.hierarchical,true);
  await assert.rejects(reader.questions(["q"]),/unavailable/);
  const material=f.files.get(f.flatPath);
  f.files.delete(f.flatPath);
  await assert.rejects(reader.load("数学A","m"),/unavailable/);
  f.files.set(f.flatPath,material);
  const [first,second]=await Promise.all([reader.load("数学A","m"),reader.load("数学A","m")]);
  assert.deepEqual(first,second);
  const rows=await reader.questions(["q","q"]);
  assert.deepEqual(rows.map(q=>[q.id,q.originalId]),[["q","o"],["q","o"]]);
  assert.equal(f.requests.filter(path=>path===f.flatPath).length,2);
  const previousFiles=f.requests.length;
  await reader.questions(["q"]);
  assert.equal(f.requests.length,previousFiles);
});

test("a new root removes withdrawn metadata even if a previous immutable shard is available",async()=>{
  const f=fixture();
  const create=require("../question-catalog.js").create;
  const old=create(base,f.options);
  await old.load("数学A","m");
  await old.questions(["q"]);
  f.files.set("/manifest.json",JSON.stringify({schemaVersion:3,subjects:[]}));
  const current=create(base,f.options);
  await assert.rejects(current.load("数学A","m"),{code:"missing-catalog-scope"});
  await assert.rejects(current.questions(["q"]),/Question unavailable/);
  assert.equal(f.requests.at(-1),"/manifest.json");
});

test("retries bypass browser-cached errors for both metadata and the question unit",async()=>{
  const f=fixture();
  const failing = new Set([f.flatPath,"/"+f.flat.units[0].file]);
  const cache = new Map();
  const reader=require("../question-catalog.js").create(base,{subtle:webcrypto.subtle,fetcher:async (url,{cache:mode})=>{
    const name=url.pathname;
    if (mode==="force-cache" && cache.has(name)) return cache.get(name).clone();
    const res=failing.delete(name)
      ? new Response("Temporary failure",{status:503})
      : await f.options.fetcher(url);
    if (mode!=="no-cache") cache.set(name,res.clone());
    return res;
  }});
  await assert.rejects(reader.load("数学A","m"),/Catalog page unavailable/);
  await reader.load("数学A","m");
  await assert.rejects(reader.questions(["q"]),/Question unit unavailable/);
  assert.equal((await reader.questions(["q"]))[0].id,"q");
});

// Production 2026-12-15: material documents and the release may spell a subject differently (数学2 / 数学II /
// 数学Ⅱ), or a material document may name another subject. The material must still load, never silently 0.
function subjectFixture(releaseSubject) {
  const files=new Map(), requests=[];
  const page=value=>{const body=JSON.stringify(value),sha256=hash(body);files.set("/index/"+sha256+".json",body);return sha256;};
  const row={id:"q2",originalId:null,kind:"演習",subject:releaseSubject,materialId:"m2",chapter:"式と証明",section:"式と計算",
    subunit:"整式の除法",published:true,text:"合成問題",choices:["1","2","3","4"],answer:0};
  const body=JSON.stringify([row]), digest=hash(body);
  files.set("/"+digest+".json",body);
  const m=page({schemaVersion:2,count:1,units:[{key:[releaseSubject,"m2","式と証明","式と計算","整式の除法"],file:digest+".json",
    sha256:digest,count:1,items:[["q2",null,null,"演習"]]}]});
  const s=page({subject:releaseSubject,materials:[{id:"m2",sha256:m}]});
  const a=page({subject:"数学A",materials:[]});
  files.set("/manifest.json",JSON.stringify({schemaVersion:3,subjects:[{id:"数学A",sha256:a},{id:releaseSubject,sha256:s}]}));
  return {subtle:webcrypto.subtle,fetcher:async url=>{requests.push(url.pathname);
    return new Response(files.get(url.pathname),{status:files.has(url.pathname)?200:404});}};
}
test("a material loads whatever spelling of the subject the document and the release use",async()=>{
  const {create,normalizeSubject}=require("../question-catalog.js");
  for (const [release, asked] of [["数学2","数学Ⅱ"],["数学II","数学Ⅱ"],["数学Ⅱ","数学2"],["数学Ⅱ","数学II"],["数学Ⅱ","数学A"],["数学２","数学Ⅱ"]]) {
    const reader=create(base,subjectFixture(release));
    const rows=await reader.load(asked,"m2");
    assert.equal(rows.length,1,release+" / "+asked);
    assert.equal((await reader.questions(["q2"]))[0].text,"合成問題");
  }
  await assert.rejects(create(base,subjectFixture("数学Ⅱ")).load("数学Ⅱ","absent"),{code:"missing-catalog-scope"});
  assert.equal(normalizeSubject("数学II"),"数学Ⅱ");
  assert.equal(normalizeSubject("数学Ⅱ"),"数学Ⅱ");
  assert.equal(normalizeSubject("数学A"),"数学A");
});

test("older Safari without static Response.json can load Weekly and flat catalogs", async () => {
  const original = Response.json;
  Response.json = undefined;
  try {
    const {create} = require("../question-catalog.js");
    const weekly = require("../weekly-challenge.js");
    const f = fixture(), reader = create(base, f.options);
    const pool = await weekly.loadPool(reader, [{id:"m",subject:"数学A",published:true}], {allowPartial:true});
    assert.deepEqual(pool.failed, []);
    assert.deepEqual(pool.rows.map(q=>q.id), ["q"]);
    assert.equal((await reader.questions(["q"]))[0].text,"合成問題");
    const flat = fixture();
    flat.files.set("/manifest.json", JSON.stringify(flat.flat));
    const legacy = await open(base, flat.options);
    assert.equal(legacy.version,2);
    assert.equal((await legacy.bank.questions(["q"]))[0].id,"q");
  } finally {
    Response.json = original;
  }
});
