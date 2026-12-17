const test=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {validatePackage,createPrivateBank,makeServer,googleVerifier}=require("../scripts/private-bank-gateway.cjs");
const config={allowedMaterials:new Set(["synthetic-m"]),maxDocuments:3};
function fixture(){
  return {schemaVersion:2,materials:[{id:"synthetic-m",title:"synthetic",subject:"数学C",chapter:"ベクトル"}],questions:[
    {id:"synthetic-q",materialId:"synthetic-m",kind:"演習",text:"synthetic question",choices:["1","2","3","4"],answer:0,explanation:"synthetic explanation",classification:{subject:"数学C",chapter:"ベクトル",section:"平面",subunit:"成分"}}]};
}
const raw=p=>Buffer.from(JSON.stringify(p));
const sha=b=>createHash("sha256").update(b).digest("hex");
const plan=(p=fixture(),cfg=config)=>validatePackage(raw(p),sha(raw(p)),cfg);
function fakeDb(){
  const data=new Map(), reads=[],writes=[];
  const db={
    collection(name){assert.ok(["mathPracticeMaterials","mathPracticeQuestions"].includes(name));return {doc:id=>name+"/"+id};},
    async runTransaction(fn,opts){
      assert.equal(opts.maxAttempts,1);
      const staged=[];
      const result=await fn({
        getAll:async(...refs)=>refs.map(ref=>{reads.push(ref);return {exists:data.has(ref),data:()=>data.get(ref)};}),
        create:(ref,value)=>{assert.equal(value.published,false);staged.push([ref,value]);}
      });
      for(const [ref] of staged)assert.equal(data.has(ref),false);
      for(const [ref,value] of staged){data.set(ref,value);writes.push(ref);}
      return result;
    }
  };
  return {db,data,reads,writes,timestamp:()=>0};
}
test("strict plan uses the existing importer and two fixed document targets",()=>{
  const p=plan();assert.equal(p.documents,2);assert.equal(p.rows[0].published,false);assert.equal(p.rows[0].sourceJson,"null");
});
test("reject checksum mismatch, over-budget, and empty allowlist",()=>{
  const b=raw(fixture());
  assert.throws(()=>validatePackage(b,"0".repeat(64),config),/CHECKSUM/);
  assert.throws(()=>plan(fixture(),{...config,maxDocuments:1}),/DOCUMENT_BUDGET/);
  assert.throws(()=>plan(fixture(),{...config,allowedMaterials:new Set()}),/CONFIG/);
});
test("reject attempts to target another material",()=>{
  const p=fixture();p.materials[0].id="other";p.questions[0].materialId="other";
  assert.throws(()=>plan(p),/MATERIAL_NOT_ALLOWED/);
});
test("reject original question body, custom publication state, and user data fields",()=>{
  for(const edit of [p=>p.questions[0].kind="原題",p=>p.questions[0].published=true,p=>p.questions[0].studentEmail="test@example.invalid",
  p=>p.originals=[{id:"synthetic-orig",materialId:"synthetic-m",text:"original-body-canary"}],p=>p.project="other",p=>p.questions[0].source={body:"source-canary"}]){
    const p=fixture();edit(p);assert.throws(()=>plan(p),/INVALID_PACKAGE/);
  }
});
test("reject invalid classification and document ID",()=>{
  for(const edit of [p=>p.questions[0].classification.subject="数学A",p=>p.questions[0].classification.chapter="other",p=>p.questions[0].id="folder/id",p=>p.questions[0].id="__reserved__"]){
    const p=fixture();edit(p);assert.throws(()=>plan(p),/INVALID_PACKAGE/);
  }
});
test("allow valid references but reject references to another material",()=>{
  const p=fixture();p.originals=[{id:"synthetic-orig",materialId:"synthetic-m"}];p.questions[0].kind="類題";p.questions[0].originalId="synthetic-orig";
  assert.equal(plan(p).documents,2);
  p.originals[0].materialId="other";assert.throws(()=>plan(p),/INVALID_PACKAGE/);
});
test("reject wrong answer shape and duplicate IDs via shared importer",()=>{
  let p=fixture();p.questions[0].answer=5;assert.throws(()=>plan(p),/INVALID_PACKAGE/);
  p=fixture();p.questions.push({...p.questions[0]});assert.throws(()=>plan(p),/INVALID_PACKAGE/);
});
test("create only, retry checks exact IDs and never writes twice",async()=>{
  const f=fakeDb();
  assert.deepEqual(await createPrivateBank(plan(),f),{created:2,skipped:0,documents:2,documentReadRequestsEstimate:2});
  assert.deepEqual(await createPrivateBank(plan(),f),{created:0,skipped:2,documents:2,documentReadRequestsEstimate:2});
  assert.equal(f.writes.length,2);assert.equal(f.reads.length,4);
});
test("existing published row remains published; conflicting row is refused without mutation",async()=>{
  const f=fakeDb();await createPrivateBank(plan(),f);
  const ref="mathPracticeQuestions/synthetic-q";f.data.get(ref).published=true;
  const again=await createPrivateBank(plan(),f);assert.equal(again.created,0);assert.equal(f.data.get(ref).published,true);
  const p=fixture();p.questions[0].explanation="changed";
  const diff=await createPrivateBank(plan(p),f);
  assert.equal(diff.error,"ID_CONFLICT");assert.equal(diff.status,409);assert.equal(f.data.get(ref).explanation,"synthetic explanation");assert.equal(f.writes.length,2);
});
test("malformed upstream errors do not disclose details",async()=>{
  const f=fakeDb();f.db.runTransaction=async()=>{throw Error("secret-canary")};
  const result=await createPrivateBank(plan(),f);assert.equal(result.error,"REGISTRATION_FAILED");assert.doesNotMatch(JSON.stringify(result),/secret-canary/);
});
test("identity verifier passes fixed audience and requires exact subject",async()=>{
  const aud="https://example-test.run.app",sub="123456789012345678901";
  const verify=googleVerifier({verifyIdToken:async opts=>{assert.equal(opts.audience,aud);return {getPayload:()=>({aud,sub:opts.idToken})};}},aud,sub);
  assert.equal(await verify(sub),true);assert.equal(await verify("999"),false);
  assert.throws(()=>googleVerifier({},aud,sub),/identity configuration/);
});
test("HTTP gateway authenticates before DB, refuses bad requests, and returns aggregate-only data",async t=>{
  const f=fakeDb();let connections=0;
  const server=makeServer({...config,authorize:async token=>token==="synthetic-token",connect:async()=>{connections++;return f;}});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url="http://127.0.0.1:"+server.address().port;
  const b=raw(fixture());
  const headers={authorization:"Bearer synthetic-token","x-mp-operation":"create-private","content-type":"application/json","x-mp-sha256":sha(b)};
  const post=(overrides={},body=b,path="/v1/register-private")=>fetch(url+path,{method:"POST",headers:{...headers,...overrides},body});
  assert.equal((await post({authorization:""})).status,401);
  assert.equal((await post({authorization:"Bearer wrong"})).status,403);
  assert.equal((await post({"x-mp-operation":"publish"})).status,400);
  assert.equal((await post({"x-mp-sha256":"0".repeat(64)})).status,400);
  assert.equal((await post({},b,"/v1/publish")).status,404);
  assert.equal(connections,0);
  const first=await post();assert.equal(first.status,200);const result=await first.json();assert.equal(result.created,2);
  assert.doesNotMatch(JSON.stringify(result),/synthetic-q|synthetic question|synthetic-token/);
  const again=await post();assert.equal((await again.json()).created,0);assert.equal(f.writes.length,2);
});
test("managed runtime is unarmed by default and requires explicit dedicated project and bounded identity",()=>{
  const {deploymentConfig}=require("../scripts/private-bank-gateway-runtime.cjs");
  const env={MP_GATEWAY_ARMED:"true",K_SERVICE:"synthetic",MP_GATEWAY_PROJECT:"pc-challenge-7245a",
    MP_GATEWAY_MAX_DOCUMENTS:"1400",MP_GATEWAY_ALLOWED_MATERIALS:"synthetic-m",MP_GATEWAY_AUDIENCE:"https://example-test.run.app",
    MP_GATEWAY_CALLER_SUB:"123456789012345678901"};
  assert.equal(deploymentConfig(env).maxDocuments,1400);
  assert.equal(deploymentConfig({...env,MP_GATEWAY_AUDIENCE:"https://example-test.a.run.app"}).audience,"https://example-test.a.run.app");
  for(const patch of [{MP_GATEWAY_ARMED:"false"},{K_SERVICE:""},{MP_GATEWAY_PROJECT:"bb-education-cf310"},
    {GOOGLE_APPLICATION_CREDENTIALS:"key.json"},{FIRESTORE_EMULATOR_HOST:"localhost:8080"},
    {MP_GATEWAY_MAX_DOCUMENTS:"3001"},{MP_GATEWAY_ALLOWED_MATERIALS:""},{MP_GATEWAY_AUDIENCE:"https://example.invalid"},
    {MP_GATEWAY_CALLER_SUB:""}]) assert.throws(()=>deploymentConfig({...env,...patch}));
  assert.throws(()=>deploymentConfig({}));
});
