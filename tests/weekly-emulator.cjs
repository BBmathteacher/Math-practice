const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const firebase=require("firebase/compat/app");
require("firebase/compat/auth");
require("firebase/compat/firestore");
const {connect}=require("../scripts/admin-target.cjs");
const weekly=require("../weekly-challenge.js");

(async()=>{
  assert(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const project=process.env.GCLOUD_PROJECT || "demo-math-practice";
  const {db,auth,app}=connect(project);
  const applications=[];
  const classId="2026-weekly", otherClass="2026-weekly-other", now=Date.now(), day=weekly.day(now);
  const credentials=index=>({uid:"weekly-user-"+index,email:"weekly-user-"+index+"@example.invalid"});
  const password="synthetic-weekly-password";
  async function signIn(index){
    const app=firebase.initializeApp({projectId:project,apiKey:"demo"},String(index));
    applications.push(app);
    app.auth().useEmulator("http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
    const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(":");
    app.firestore().useEmulator(host,Number(port));
    await app.auth().signInWithEmailAndPassword(credentials(index).email,password);
    return app.firestore();
  }
  const indices=Array.from({length:43},(_,i)=>i);
  try {
    await Promise.all(indices.map(i=>auth.createUser({...credentials(i),password})));
    const setup=db.batch();
    setup.set(db.doc("mpClasses/"+classId),{active:true});
    setup.set(db.doc("mpClasses/"+otherClass),{active:true});
    for(const i of indices) {
      const profile=i<40 ? {role:"student",classId,number:i+1,status:"approved"} :
        i===40 ? {role:"teacher",classIds:[classId],status:"approved"} :
        i===41 ? {role:"teacher",classIds:[otherClass],status:"approved"} : {role:"student",classId,number:43,status:"pending"};
      setup.set(db.doc("mpAccess/"+credentials(i).uid),profile);
    }
    await setup.commit();
    const clients=await Promise.all(indices.map(signIn));
    const teacher=clients[40], outsider=clients[41], pending=clients[42];
    const schedulePath="mpClasses/"+classId+"/weekly/event";
    const synthetic=Array.from({length:75},(_,i)=>({id:"synthetic-"+i,subject:"数学Ⅱ",materialId:"test",
      chapter:"式と証明",section:"式と計算",subunit:"整式",choices:["0","1","2","3"],answer:i%4}));
    const config={id:randomUUID(),scopes:[weekly.scope(synthetic[0])],n:10,min:10,lock:5,
      from:new Date(now-10000),until:new Date(now+86400000),updatedBy:credentials(40).uid};
    await assert.rejects(outsider.doc(schedulePath).set({...config,updatedBy:credentials(41).uid}),{code:"permission-denied"});
    await assert.rejects(teacher.doc(schedulePath).set(config),{code:"permission-denied"});
    await assert.rejects(teacher.doc("mpSettings/weeklyRelease").set({enabled:true}),{code:"permission-denied"});
    await db.doc("mpSettings/weeklyRelease").set({enabled:true});
    await teacher.doc(schedulePath).set(config);
    await assert.rejects(pending.doc(schedulePath).get({source:"server"}),{code:"permission-denied"});
    await assert.rejects(outsider.doc(schedulePath).get({source:"server"}),{code:"permission-denied"});
    const stamp=()=>firebase.firestore.FieldValue.serverTimestamp();
    const rankIds=indices.map(()=>randomUUID());
    const board=client=>client.collection("mpClasses/"+classId+"/weeklyScores");
    const claim=(i,d=day)=>({uid:credentials(i).uid,classId,eventId:config.id,n:10,seat:i+1,rankId:rankIds[i],day:d,startedAt:stamp()});
    const slot=(i,d=day)=>"mpWeeklyDaily/"+d+"_"+credentials(i).uid;
    await assert.rejects(clients[0].doc(slot(0,day+1)).set(claim(0,day+1)),{code:"permission-denied"});
    await assert.rejects(clients[0].doc(slot(1)).set(claim(1)),{code:"permission-denied"});
    await assert.rejects(pending.doc(slot(42)).set(claim(42)),{code:"permission-denied"});
    const times=[], sampleSignatures=new Set();
    await Promise.all(clients.slice(0,40).map(async (client,i)=>{
      const start=performance.now();
      const conf=(await client.doc(schedulePath).get({source:"server"})).data();
      const ref=client.doc(slot(i));
      assert.equal((await ref.get({source:"server"})).exists,false);
      const quiz=weekly.draw(synthetic,conf.n,credentials(i).uid,day,conf.id);
      sampleSignatures.add(quiz.map(q=>q.id).join(","));
      const answers=quiz.map(q=>weekly.permute(q,credentials(i).uid,day,conf.id));
      for(let j=0;j<quiz.length;j++) assert.equal(answers[j].choices[answers[j].answer],quiz[j].choices[quiz[j].answer]);
      await ref.set(claim(i));
      times.push(performance.now()-start);
      const batch=client.batch();
      batch.update(ref,{answered:answers.length,score:answers.length,elapsedMs:50000,finishedAt:stamp()});
      batch.set(board(client).doc(rankIds[i]),{day,seat:i+1,score:answers.length,elapsedMs:50000});
      await batch.commit();
    }));
    assert.equal(sampleSignatures.size,40);
    assert.notDeepEqual(weekly.draw(synthetic,10,"day-check",day,config.id),
      weekly.draw(synthetic,10,"day-check",day+1,config.id));
    for(const n of [10,30,50]) assert.equal(weekly.draw(synthetic,n,"size-check",day,config.id).length,n);
    await assert.rejects(clients[0].doc(slot(0)).set(claim(0)),{code:"permission-denied"});
    await assert.rejects(clients[0].doc(slot(0)).update({answered:1,score:1,finishedAt:stamp()}),{code:"permission-denied"});
    await assert.rejects(clients[0].doc(slot(1)).get({source:"server"}),{code:"permission-denied"});
    const query=client=>client.collection("mpWeeklyDaily").where("classId","==",classId).where("day","==",day).limit(100).get({source:"server"});
    assert.equal((await query(teacher)).size,40);
    await assert.rejects(query(outsider),{code:"permission-denied"});
    const rank=await board(clients[0]).where("day","==",day).limit(100).get({source:"server"});
    assert.equal(rank.size,40);
    assert(rank.docs.every(d=>Object.keys(d.data()).sort().join(",")==="day,elapsedMs,score,seat"));
    await assert.rejects(board(outsider).where("day","==",day).limit(100).get({source:"server"}),{code:"permission-denied"});
    await assert.rejects(board(clients[0]).doc(randomUUID()).set({day,seat:1,score:10,elapsedMs:50000}),{code:"permission-denied"});
    await db.doc("mpSettings/access").set({paused:true});
    await assert.rejects(clients[0].doc(schedulePath).get({source:"server"}),{code:"permission-denied"});
    await assert.rejects(clients[0].doc(slot(0)).get({source:"server"}),{code:"permission-denied"});
    times.sort((a,b)=>a-b);
    console.log(JSON.stringify({students:40,answersDrawn:400,uniqueDraws:sampleSignatures.size,
      explicitReadRequestsForStart:80,weeklyWrites:120,teacherAttendanceReads:40,startP95Ms:Math.round(times[37])}));
  } finally {
    await Promise.all(applications.map(a=>a.delete()));
    await require("firebase-admin/app").deleteApp(app);
  }
})().catch(error=>{console.error(error);process.exit(1);});
