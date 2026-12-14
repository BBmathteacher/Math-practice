// Run inside firebase emulators:exec with firebase-admin resolvable on NODE_PATH.
const assert = require("node:assert/strict");
const {once} = require("node:events");
const {performance} = require("node:perf_hooks");
const {createHash} = require("node:crypto");
const {connect} = require("../scripts/admin-target.cjs");
const {approvedPack,assertSeparate,service,httpServer} = require("../scripts/weekly-service.cjs");
const {approval} = require("./fixtures/synthetic-bank.cjs");

(async()=>{
  const project=process.env.GCLOUD_PROJECT || "demo-math-practice";
  assert(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const {db,auth,app}=connect(project);
  const classId="2026-weekly";
  const subject="数学Ⅱ",materialId="synthetic-weekly",chapter="式と証明",section="式と計算",subunit="整式";
  const rows=Array.from({length:51},(_,i)=>({id:"weekly-test-"+i,originalId:"synthetic-"+i,
    problemNumber:String(i+1),kind:"類題",subject,materialId,chapter,section,subunit,
    text:"合成式 1 + "+i,choices:[String(i+1),"100","101","102"],answer:0,explanation:"合成解説 "+i}));
  const verification=rows.map(approval);
  verification[50].approved=false;
  const pack=approvedPack({rows,verification,units:[[subject,materialId,chapter,section,subunit]],
    version:"weekly-synthetic",revealDay:"2026-12-15"});
  assert.equal(pack.questions.size,50);
  await assertSeparate(db,pack);
  await db.doc("mpUnits/synthetic-overlap").set({body:JSON.stringify([{id:"other",text:rows[0].text}])});
  await assert.rejects(assertSeparate(db,pack),/重複/);
  await db.doc("mpUnits/synthetic-overlap").delete();
  let clock=Date.parse("2026-12-14T14:00:00+09:00");
  const run=service({db,pack,now:()=>clock});
  const teacher={uid:"weekly-teacher"}, other={uid:"weekly-other"};
  const students=Array.from({length:40},(_,i)=>({uid:"weekly-student-"+i}));
  const setup=db.batch();
  setup.set(db.doc("mpClasses/"+classId),{active:true});
  setup.set(db.doc("mpAccess/"+teacher.uid),{role:"teacher",status:"approved",classIds:[classId]});
  setup.set(db.doc("mpAccess/"+other.uid),{role:"teacher",status:"approved",classIds:[]});
  students.forEach(({uid},i)=>setup.set(db.doc("mpAccess/"+uid),{role:"student",status:"approved",classId,number:i+1}));
  await setup.commit();
  const input={classId,count:10,minutes:2,lock:5,start:"2026-12-14",end:"2026-12-15",
    ranges:[JSON.stringify([subject,chapter,section,subunit])]};
  await assert.rejects(run(other,"publish",input),{status:403});
  await assert.rejects(run(students[0],"pool",{}),{status:403});
  for (const count of [10,30,50]) assert.equal((await run(teacher,"preview",{...input,count,minutes:12,lock:10})).length,count);
  await run(teacher,"publish",input);
  assert((await run(teacher,"attendance",{classId})).every(row=>row.started===false));
  await assert.rejects(run(teacher,"publish",input),{status:409});
  const server=httpServer({run,auth,origin:"http://127.0.0.1:8137",emulator:true}).listen(0,"127.0.0.1");
  await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port+"/weekly/";
  const anonymous=await fetch(base+"status",{method:"POST",headers:{Origin:"http://127.0.0.1:8137"}});
  assert.equal(anonymous.status,401);
  const authTokens=new Map();
  async function signIn(i) {
    if (authTokens.has(i)) return authTokens.get(i);
    // Use emulator password credentials so the exact accepted provider is exercised.
    const email="weekly-test-"+i+"@example.invalid", password="weekly-synthetic-password";
    await auth.createUser({uid:students[i].uid,email,password});
    const response=await fetch("http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST+"/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo",
      {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true})});
    assert.equal(response.status,200);
    const token=(await response.json()).idToken;
    authTokens.set(i,token);
    return token;
  }
  const headers={Origin:"http://127.0.0.1:8137", "Content-Type":"application/json",Authorization:"Bearer "+await signIn(0)};
  let bytes=0, requestBytes=0;
  const times=[];
  async function operation(action,principal,input={}) {
    const before=performance.now();
    const i=students.indexOf(principal);
    const body=JSON.stringify(input);
    const response=await fetch(base+action,{method:"POST",headers:{...headers,Authorization:"Bearer "+authTokens.get(i)},body});
    const raw=await response.text();
    assert.equal(response.status,200,raw);
    times.push(performance.now()-before);
    bytes+=Buffer.byteLength(raw);
    requestBytes+=Buffer.byteLength(body);
    return JSON.parse(raw);
  }
  try {
    const response=await fetch(base+"status",{method:"POST",headers,body:"{}"});
    assert.deepEqual(await response.json(),{state:"ready"});
    await Promise.all(students.map((_,i)=>signIn(i)));
    const starts=await Promise.all(students.map(student=>operation("start",student)));
    for (const item of starts) assert.deepEqual(Object.keys(item.question).sort(),["choices","mathFormat","text"]);
    const store="http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/"+project+"/databases/(default)/documents/";
    for (const collection of ["mpWeeklyAttempts","mpWeeklySchedules"]) {
      const denied=await fetch(store+collection,{headers:{Authorization:headers.Authorization}});
      assert.equal(denied.status,403);
    }
    const attemptId=createHash("sha256").update(students[0].uid+":2026-12-14").digest("hex");
    const target=store+"mpWeeklyAttempts/"+attemptId;
    assert.equal((await fetch(target,{headers:{Authorization:headers.Authorization}})).status,403);
    assert.equal((await fetch(target,{method:"PATCH",headers:{Authorization:headers.Authorization,"Content-Type":"application/json"},
      body:JSON.stringify({fields:{score:{integerValue:"10"}}})})).status,403);
    await assert.rejects(run(students[0],"answer",{index:0,choice:0}),{status:409});
    assert.equal((await run(students[0],"start",{})).index,0);
    for (let index=0;index<10;index++) {
      clock+=5000;
      const result=await Promise.all(students.map((student,i)=>operation("answer",student,{index,choice:i===0 ? 1 : 0})));
      assert(result.every(row=>index===9 ? row.state==="done" && row.review===null : row.index===index+1));
    }
    const rank=await run(students[0],"ranking",{});
    assert.equal(rank.length,40);
    assert.equal(rank[0].score,10);
    assert.equal(rank.at(-1).score,0);
    assert.equal((await run(students[0],"start",{})).state,"done");
    const attendance=await run(teacher,"attendance",{classId});
    assert.equal(attendance.length,40);
    assert(attendance.every(row=>row.finished && row.answered===10));
    await db.doc("mpSettings/access").set({paused:true});
    await assert.rejects(run(students[0],"status",{}),{status:403});
    await db.doc("mpSettings/access").set({paused:false});
    clock=Date.parse("2026-12-15T00:00:00+09:00");
    const nextDay=await run(students[0],"start",{});
    assert.equal(nextDay.index,0);
    clock+=120000;
    const timedOut=await run(students[0],"status",{});
    assert.equal(timedOut.score,0);
    assert.equal(timedOut.state,"done");
    clock=Date.parse("2026-12-16T00:00:00+09:00");
    assert.equal((await run(students[0],"status",{day:"2026-12-14"})).review.length,10);
    const newerRows=rows.slice(0,10).map(q=>({...q,id:q.id+"-new",text:q.text+" 第2版の別問題"}));
    const newer=approvedPack({rows:newerRows,verification:newerRows.map(approval),
      units:[[subject,materialId,chapter,section,subunit]],version:"synthetic-next",revealDay:"2026-12-22"});
    assert.throws(()=>service({db,pack,archives:[pack]}),/重複/);
    const newerRun=service({db,pack:newer,archives:[pack],now:()=>clock});
    assert.equal((await newerRun(students[0],"status",{day:"2026-12-14"})).review.length,10);
    const stored=await db.collection("mpWeeklyAttempts").get();
    assert.equal(stored.size,41);
    if (process.env.WEEKLY_BROWSER === "1") {
      clock=Date.parse("2026-12-15T09:00:00+09:00");
      await require("./weekly-browser.cjs").browserSmoke({base,signIn,advanceClock:ms=>{clock+=ms;}});
    }
    const alternateClass="2026-weekly-lock";
    const alternate={uid:"weekly-lock-student"};
    await db.doc("mpClasses/"+alternateClass).set({active:true});
    await db.doc("mpAccess/"+other.uid).set({role:"teacher",status:"approved",classIds:[alternateClass]});
    await db.doc("mpAccess/"+alternate.uid).set({role:"student",status:"approved",classId:alternateClass,number:1});
    clock=Date.parse("2026-12-15T10:00:00+09:00");
    await run(other,"publish",{...input,classId:alternateClass,lock:10,start:"2026-12-15"});
    assert.equal((await run(alternate,"start",{})).locked,10000);
    clock+=9999;
    await assert.rejects(run(alternate,"answer",{index:0,choice:0}),{status:409});
    clock+=1;
    const raced=await Promise.all([run(alternate,"answer",{index:0,choice:0}),run(alternate,"answer",{index:0,choice:0})]);
    assert(raced.every(row=>row.index===1));
    times.sort((a,b)=>a-b);
    console.log(JSON.stringify({students:40,answers:400,attempts:40,measuredTransactions:times.length,
      p95Ms:Math.round(times[Math.ceil(times.length*.95)-1]),responseJsonBytes:bytes,requestJsonBytes:requestBytes,
      logicalReads:40*(5+4*10),logicalWrites:440,clock:"controlled; not wall-clock exam duration"}));
  } finally {
    server.close();
    await require("firebase-admin/app").deleteApp(app);
  }
})().catch(error=>{console.error(error);process.exit(1);});
