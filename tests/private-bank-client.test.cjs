const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
const {plan,reserve,jstDay,submit}=require("../scripts/private-bank-client.cjs");
const fixture=Buffer.from(JSON.stringify({schemaVersion:2,materials:[{id:"synthetic-m",title:"synthetic",subject:"数学Ⅰ",chapter:"二次関数"}],questions:[{id:"synthetic-q",materialId:"synthetic-m",kind:"演習",text:"synthetic question",choices:["1","2","3","4"],answer:0,explanation:"synthetic explanation",classification:{subject:"数学Ⅰ",chapter:"二次関数",section:"最大・最小",subunit:"最小値"}}]}));
const hash=createHash("sha256").update(fixture).digest("hex");
const now=new Date("2026-12-18T15:00:00Z");
function cfg(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"mp-budget-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {ledger:path.join(dir,"ledger.sqlite"),dailyCap:4,maxDocuments:3,allowedMaterials:new Set(["synthetic-m"]),armed:true,token:"fake.jwt.signature",origin:"https://synthetic.a.run.app"};
}
test("offline plan requires the approved package hash",t=>{
 const c=cfg(t);assert.deepEqual(plan(fixture,hash,c),{sha256:hash,documents:2});
 assert.throws(()=>plan(fixture,"0".repeat(64),c));assert.equal(fs.existsSync(c.ledger),false);
});
test("daily reservation persists, duplicates and cap changes are refused",t=>{
 const c=cfg(t),day=jstDay(now);assert.equal(day,"2026-12-19");
 assert.equal(reserve(c.ledger,day,hash,2,4).dailyReserved,2);
 assert.throws(()=>reserve(c.ledger,day,hash,2,4),/ALREADY_RESERVED/);
 assert.throws(()=>reserve(c.ledger,day,"a".repeat(64),1,5),/CAP_CHANGED/);
 assert.throws(()=>reserve(c.ledger,day,"b".repeat(64),3,4),/DAILY_BUDGET/);
 assert.equal(reserve(c.ledger,"2026-12-20",hash,2,4).dailyReserved,2);
});
test("unarmed and invalid URL do not reserve or send",async t=>{
 const c=cfg(t),fetcher=()=>assert.fail("network");
 await assert.rejects(submit(fixture,hash,{...c,armed:false},{fetcher,now}),/NOT_ARMED/);
 await assert.rejects(submit(fixture,hash,{...c,origin:"https://example.com"},{fetcher,now}),/INVALID_GATEWAY/);
 assert.equal(fs.existsSync(c.ledger),false);
});
test("successful simulated request is bounded and retry is blocked",async t=>{
 const c=cfg(t);
 const fetcher=async(url,req)=>{assert.equal(url,c.origin+"/v1/register-private");assert.equal(req.redirect,"error");assert.equal(req.headers["X-MP-SHA256"],hash);assert.equal(req.headers.Authorization,"Bearer "+c.token);
 return new Response(JSON.stringify({complete:true,created:2,skipped:0,documents:2}));};
 assert.deepEqual(await submit(fixture,hash,c,{fetcher,now}),{dailyReserved:2,dailyCap:4,complete:true,created:2,skipped:0,documents:2});
 await assert.rejects(submit(fixture,hash,c,{fetcher:()=>assert.fail(),now}),/ALREADY_RESERVED/);
});
test("ambiguous failure is reserved and cannot automatically retry",async t=>{
 const c=cfg(t),result=await submit(fixture,hash,c,{now,fetcher:async()=>{throw Error("credential-canary")}});
 assert.equal(result.error,"RECONCILIATION_REQUIRED");
 assert.equal(result.dailyReserved,2);
 assert.ok(!JSON.stringify(result).includes("credential-canary"));
 await assert.rejects(submit(fixture,hash,c,{fetcher:()=>assert.fail(),now}),/ALREADY_RESERVED/);
});
