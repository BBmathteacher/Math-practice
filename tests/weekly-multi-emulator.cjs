// Several Weekly Challenges per class (P1): Rules and data flow on the Auth/Firestore emulators.
//   firebase emulators:exec --only auth,firestore --project demo-math-practice "node tests/weekly-multi-emulator.cjs"
// WEEKLY_STUDENTS=300 runs the 300-student case (default 100). Synthetic accounts (example.invalid) only.
// Checks: two challenges at once in one class with independent claims, attempt limits and rankings; title and
// comment; editing limits; ending one challenge only; forged or repeated results refused; a lost acknowledgement
// resolved by reading the claim; the ranking queries the app uses (top 10 + entries ahead) and their read counts;
// the teacher's summary; a delivery made before this version still works; access control (other class, pending,
// emergency stop, Weekly switched off).
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const firebase = require("firebase/compat/app");
require("firebase/compat/auth");
require("firebase/compat/firestore");
const {connect} = require("../scripts/admin-target.cjs");
const weekly = require("../weekly-challenge.js");

const STUDENTS = Number(process.env.WEEKLY_STUDENTS || 100);
const CLASS_SIZE = 40;

(async () => {
  assert(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const project = process.env.GCLOUD_PROJECT || "demo-math-practice";
  const {db, auth, app} = connect(project);
  const apps = [];
  const results = [];
  const ok = (name, value) => { assert.ok(value, name); results.push(name); };
  const now = Date.now(), day = weekly.day(now);
  const classes = Array.from({length: Math.ceil(STUDENTS / CLASS_SIZE)}, (_, i) => "2026-multi" + i);
  const cred = i => ({uid: "multi-" + i, email: "multi-" + i + "@example.invalid"});
  const password = "synthetic-multi-password";
  const T = STUDENTS, OUT = STUDENTS + 1, PENDING = STUDENTS + 2; // teacher of all classes, other teacher, pending student
  const all = Array.from({length: STUDENTS + 3}, (_, i) => i);
  async function signIn(i) {
    const a = firebase.initializeApp({projectId: project, apiKey: "demo"}, "m" + i);
    apps.push(a);
    a.auth().useEmulator("http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST, {disableWarnings: true});
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
    a.firestore().useEmulator(host, Number(port));
    await a.auth().signInWithEmailAndPassword(cred(i).email, password);
    return a.firestore();
  }
  try {
    for (let i = 0; i < all.length; i += 50) await Promise.all(all.slice(i, i + 50).map(j => auth.createUser({...cred(j), password})));
    let batch = db.batch(), n = 0;
    const put = async (path, value) => { batch.set(db.doc(path), value); if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); } };
    for (const c of [...classes, "2026-elsewhere"]) await put("mpClasses/" + c, {active: true});
    for (let i = 0; i < STUDENTS; i++) await put("mpAccess/" + cred(i).uid, {role: "student", classId: classes[Math.floor(i / CLASS_SIZE)], number: i % CLASS_SIZE + 1, status: "approved"});
    await put("mpAccess/" + cred(T).uid, {role: "teacher", classIds: classes, status: "approved"});
    await put("mpAccess/" + cred(OUT).uid, {role: "teacher", classIds: ["2026-elsewhere"], status: "approved"});
    await put("mpAccess/" + cred(PENDING).uid, {role: "student", classId: classes[0], number: 99, status: "pending"});
    await batch.commit();
    const clients = [];
    for (let i = 0; i < all.length; i += 50) clients.push(...await Promise.all(all.slice(i, i + 50).map(signIn)));
    const teacher = clients[T], outsider = clients[OUT], pending = clients[PENDING];
    const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
    const ts = ms => firebase.firestore.Timestamp.fromMillis(ms);
    const events = c => teacher.collection("mpClasses/" + c + "/weeklyEvents");
    const synthetic = Array.from({length: 80}, (_, i) => ({id: "syn-" + String(i).padStart(3, "0"), subject: "数学Ⅱ", materialId: "test",
      chapter: "式と証明", section: "式と計算", subunit: "整式", choices: ["0", "1", "2", "3"], answer: i % 4}));
    const event = (over = {}) => ({title: "第1週 整式", comment: "条件をよく読もう。\n終わったら解き直し！", scopes: [weekly.scope(synthetic[0])],
      n: 10, min: 10, lock: 5, attempts: "daily", from: ts(now - 60000), until: ts(now + 2 * 86400000),
      createdAt: stamp(), updatedAt: stamp(), updatedBy: cred(T).uid, ...over});

    // Switched off: nothing works.
    const idA = randomUUID(), idB = randomUUID();
    await assert.rejects(events(classes[0]).doc(idA).set(event()), {code: "permission-denied"});
    await db.doc("mpSettings/weeklyRelease").set({enabled: true});

    // Two challenges in one class (one per day, one for the whole period), plus one in each other class.
    await events(classes[0]).doc(idA).set(event());
    await events(classes[0]).doc(idB).set(event({title: "期間中1回チャレンジ", comment: "", attempts: "once", n: 30, min: 20}));
    const perClass = {};
    for (const c of classes) { perClass[c] = c === classes[0] ? [idA, idB] : [randomUUID()]; if (c !== classes[0]) await events(c).doc(perClass[c][0]).set(event({title: c + " 課題"})); }
    ok("two challenges can run in one class at the same time", (await events(classes[0]).where("until", ">", ts(now)).limit(20).get()).size === 2);
    for (const [name, bad] of [["empty title", {title: ""}], ["long title", {title: "x".repeat(41)}], ["long comment", {comment: "x".repeat(301)}],
      ["unknown attempt rule", {attempts: "twice"}], ["40 questions", {n: 40}], ["no time for the lock", {n: 50, min: 4, lock: 5}],
      ["more than 32 days", {until: ts(now + 40 * 86400000)}], ["extra field", {extra: 1}], ["someone else's name", {updatedBy: cred(OUT).uid}]]) {
      await assert.rejects(events(classes[0]).doc(randomUUID()).set(event(bad)), {code: "permission-denied"}, name);
    }
    results.push("invalid challenges are refused (9 cases)");
    await assert.rejects(outsider.collection("mpClasses/" + classes[0] + "/weeklyEvents").doc(randomUUID()).set(event({updatedBy: cred(OUT).uid})), {code: "permission-denied"});
    await assert.rejects(clients[0].collection("mpClasses/" + classes[0] + "/weeklyEvents").doc(randomUUID()).set(event({updatedBy: cred(0).uid})), {code: "permission-denied"});
    results.push("only the class's teacher creates a challenge");
    // Editing: title / comment / end date only.
    await events(classes[0]).doc(idA).update({title: "第1週 整式（改）", comment: "がんばろう", updatedAt: stamp(), updatedBy: cred(T).uid});
    await assert.rejects(events(classes[0]).doc(idA).update({n: 30, updatedAt: stamp(), updatedBy: cred(T).uid}), {code: "permission-denied"});
    await assert.rejects(events(classes[0]).doc(idA).update({scopes: ["x"], updatedAt: stamp(), updatedBy: cred(T).uid}), {code: "permission-denied"});
    await assert.rejects(events(classes[0]).doc(idA).delete(), {code: "permission-denied"});
    results.push("title and comment can be edited; range, count and deletion cannot");

    // Students read the class's running challenges (one query) and cannot see other classes'.
    const s0 = clients[0];
    const list = await s0.collection("mpClasses/" + classes[0] + "/weeklyEvents").where("until", ">", ts(now)).limit(20).get({source: "server"});
    ok("a student lists the class's challenges with title and comment", list.size === 2 && list.docs.some(d => d.get("comment") === "がんばろう"));
    if (classes.length > 1) await assert.rejects(s0.collection("mpClasses/" + classes[1] + "/weeklyEvents").where("until", ">", ts(now)).limit(20).get({source: "server"}), {code: "permission-denied"});
    await assert.rejects(pending.collection("mpClasses/" + classes[0] + "/weeklyEvents").where("until", ">", ts(now)).limit(20).get({source: "server"}), {code: "permission-denied"});
    await assert.rejects(s0.collection("mpClasses/" + classes[0] + "/weeklyEvents").limit(100).get({source: "server"}), {code: "permission-denied"});
    results.push("other classes, pending students and unbounded lists are refused");

    // Everyone takes every challenge of the class, concurrently.
    const rankIds = new Map(), took = [];
    const claimOf = (i, c, eventId, attempts, nq) => {
      const period = attempts === "once" ? "all" : String(day);
      const rankId = randomUUID(); rankIds.set(i + ":" + eventId, rankId);
      return {id: weekly.claimId(eventId, period, cred(i).uid), period,
        body: {uid: cred(i).uid, classId: c, eventId, period, day, n: nq, seat: i % CLASS_SIZE + 1, rankId, startedAt: stamp()}};
    };
    const t0 = performance.now();
    await Promise.all(Array.from({length: STUDENTS}, (_, i) => i).map(async i => {
      const client = clients[i], c = classes[Math.floor(i / CLASS_SIZE)];
      const evs = (await client.collection("mpClasses/" + c + "/weeklyEvents").where("until", ">", ts(now)).limit(20).get({source: "server"})).docs;
      for (const doc of evs) {
        const e = doc.data(), {id, period, body} = claimOf(i, c, doc.id, e.attempts, e.n);
        const ref = client.collection("mpWeeklyClaims").doc(id);
        assert.equal((await ref.get({source: "server"})).exists, false);
        const quiz = weekly.draw(synthetic, e.n, cred(i).uid, day, doc.id);
        await ref.set(body);
        const score = (i * 7 + e.n) % (e.n + 1), elapsedMs = 30000 + (i * 997) % 400000;
        const b = client.batch();
        b.update(ref, {score, answered: e.n, elapsedMs, finishedAt: stamp()});
        b.set(client.collection("mpClasses/" + c + "/weeklyEvents/" + doc.id + "/boards/" + period + "/scores").doc(body.rankId),
          {seat: body.seat, score, n: e.n, elapsedMs, sortKey: weekly.sortKey(score, elapsedMs)});
        await b.commit();
        took.push({i, c, eventId: doc.id, period, score, elapsedMs, quiz: quiz.length});
      }
    }));
    const elapsed = performance.now() - t0;
    ok("every student finished every challenge of the class", took.length === STUDENTS + Math.min(STUDENTS, CLASS_SIZE));

    // Independence: finishing challenge A does not block B, and each has its own claim.
    const claimA = weekly.claimId(idA, String(day), cred(1).uid), claimB = weekly.claimId(idB, "all", cred(1).uid);
    ok("claims are separate per challenge", (await clients[1].doc("mpWeeklyClaims/" + claimA).get()).exists && (await clients[1].doc("mpWeeklyClaims/" + claimB).get()).exists);
    // Attempt limits per challenge: same day again (daily), and any day again (once).
    await assert.rejects(clients[1].doc("mpWeeklyClaims/" + claimA).set(claimOf(1, classes[0], idA, "daily", 10).body), {code: "permission-denied"});
    await assert.rejects(clients[1].doc("mpWeeklyClaims/" + weekly.claimId(idB, String(day), cred(1).uid)).set({...claimOf(1, classes[0], idB, "once", 30).body, period: String(day)}), {code: "permission-denied"});
    await assert.rejects(clients[1].doc("mpWeeklyClaims/" + weekly.claimId(idA, String(day + 1), cred(1).uid)).set({...claimOf(1, classes[0], idA, "daily", 10).body, period: String(day + 1), day: day + 1}), {code: "permission-denied"});
    results.push("attempt limits apply per challenge (daily / once / no future day)");
    // Results are final: a second finish, a changed score and a forged ranking entry are refused.
    await assert.rejects(clients[1].doc("mpWeeklyClaims/" + claimA).update({score: 10, answered: 10, elapsedMs: 1, finishedAt: stamp()}), {code: "permission-denied"});
    const boardA = client => client.collection("mpClasses/" + classes[0] + "/weeklyEvents/" + idA + "/boards/" + day + "/scores");
    await assert.rejects(boardA(clients[1]).doc(randomUUID()).set({seat: 2, score: 10, n: 10, elapsedMs: 1, sortKey: weekly.sortKey(10, 1)}), {code: "permission-denied"});
    results.push("finished results and ranking entries cannot be changed or forged");

    // Lost acknowledgement: a student whose finish reached the server sends it again; it is refused, and reading the
    // claim back shows the same values (the app treats this as saved).
    const lost = took.find(t => t.i === 2 && t.eventId === idA);
    await assert.rejects(clients[2].doc("mpWeeklyClaims/" + weekly.claimId(idA, String(day), cred(2).uid)).update({score: lost.score, answered: 10, elapsedMs: lost.elapsedMs, finishedAt: stamp()}));
    const back = (await clients[2].doc("mpWeeklyClaims/" + weekly.claimId(idA, String(day), cred(2).uid)).get({source: "server"})).data();
    ok("a resend after a lost acknowledgement is recognised by reading the claim", back.finishedAt && back.score === lost.score && back.elapsedMs === lost.elapsedMs);

    // Student ranking: top 10 (10 reads) and the entries ahead of a student (fewer than 60).
    const top = await boardA(clients[5]).orderBy("sortKey", "desc").limit(10).get({source: "server"});
    const expected = weekly.rank(took.filter(t => t.eventId === idA).map(t => ({score: t.score, elapsedMs: t.elapsedMs, seat: t.i % CLASS_SIZE + 1})));
    ok("top 10 order matches the ranking rule", top.docs.map(d => d.get("score") + "/" + d.get("elapsedMs")).join() ===
      expected.slice(0, 10).map(r => r.score + "/" + r.elapsedMs).join());
    const me = took.find(t => t.i === 5 && t.eventId === idA);
    const ahead = await boardA(clients[5]).where("sortKey", ">", weekly.sortKey(me.score, me.elapsedMs)).orderBy("sortKey", "desc").limit(60).get({source: "server"});
    ok("own rank from the entries ahead matches", ahead.size + 1 === expected.find(r => r.score === me.score && r.elapsedMs === me.elapsedMs).rank);
    ok("ranking entries carry the seat number only", top.docs.every(d => Object.keys(d.data()).sort().join() === "elapsedMs,n,score,seat,sortKey"));
    await assert.rejects(boardA(clients[5]).orderBy("sortKey", "desc").limit(100).get({source: "server"}), {code: "permission-denied"});
    await assert.rejects(boardA(outsider).orderBy("sortKey", "desc").limit(10).get({source: "server"}), {code: "permission-denied"});
    results.push("ranking reads are bounded (≤60) and limited to the class");
    // Rankings are independent: challenge B has its own board.
    const boardB = await clients[5].collection("mpClasses/" + classes[0] + "/weeklyEvents/" + idB + "/boards/all/scores").orderBy("sortKey", "desc").limit(10).get({source: "server"});
    ok("each challenge has its own ranking", boardB.size === 10 && boardB.docs.every(d => d.get("n") === 30));

    // Teacher: claims of one challenge and period (one bounded query) → summary.
    const claims = await teacher.collection("mpWeeklyClaims").where("classId", "==", classes[0]).where("eventId", "==", idA).where("period", "==", String(day)).limit(200).get({source: "server"});
    const s = weekly.summary(claims.docs.map(d => d.data()));
    ok("teacher summary counts participants and finishers", s.participants === Math.min(STUDENTS, CLASS_SIZE) && s.finished === s.participants && s.averageRate !== null);
    await assert.rejects(outsider.collection("mpWeeklyClaims").where("classId", "==", classes[0]).where("eventId", "==", idA).limit(200).get({source: "server"}), {code: "permission-denied"});
    await assert.rejects(clients[3].doc("mpWeeklyClaims/" + claimA).get({source: "server"}), {code: "permission-denied"});
    results.push("only the class's teacher reads the claims; students read only their own");

    // Ending one challenge: new starts refused there, the other keeps running, results stay readable.
    await events(classes[0]).doc(idA).update({endedAt: stamp(), updatedAt: stamp(), updatedBy: cred(T).uid});
    await db.doc("mpWeeklyClaims/" + weekly.claimId(idA, String(day), cred(39).uid)).delete(); // admin reset for the test
    await assert.rejects(clients[39].doc("mpWeeklyClaims/" + weekly.claimId(idA, String(day), cred(39).uid)).set(claimOf(39, classes[0], idA, "daily", 10).body), {code: "permission-denied"});
    await assert.rejects(events(classes[0]).doc(idA).update({title: "x", updatedAt: stamp(), updatedBy: cred(T).uid}), {code: "permission-denied"});
    ok("an ended challenge keeps its ranking", (await boardA(clients[5]).orderBy("sortKey", "desc").limit(10).get({source: "server"})).size === 10);
    ok("the other challenge is still running", !(await events(classes[0]).doc(idB).get()).get("endedAt"));
    results.push("ending one challenge refuses new starts there only");

    // Wrong-answer lives are immutable and captured on the claim; early finishes are ranked normally.
    const lifeId=randomUUID();
    for (const wrongLimit of [-1, 11, 1.5, "2"]) {
      await assert.rejects(events(classes[0]).doc(randomUUID()).set(event({wrongLimit})), {code:"permission-denied"});
    }
    await events(classes[0]).doc(lifeId).set(event({wrongLimit:2}));
    await assert.rejects(events(classes[0]).doc(lifeId).update({wrongLimit:3,updatedAt:stamp(),updatedBy:cred(T).uid}),{code:"permission-denied"});
    const life=claimOf(0,classes[0],lifeId,"daily",10), lifeRef=clients[0].doc("mpWeeklyClaims/"+life.id);
    await assert.rejects(lifeRef.set(life.body),{code:"permission-denied"});
    await assert.rejects(lifeRef.set({...life.body,wrongLimit:3}),{code:"permission-denied"});
    await lifeRef.set({...life.body,wrongLimit:2});
    await assert.rejects(lifeRef.update({score:1,answered:4,elapsedMs:20000,finishedAt:stamp()}),{code:"permission-denied"});
    const lifeBatch=clients[0].batch();
    lifeBatch.update(lifeRef,{score:1,answered:3,elapsedMs:20000,finishedAt:stamp()});
    lifeBatch.set(clients[0].collection("mpClasses/"+classes[0]+"/weeklyEvents/"+lifeId+"/boards/"+life.period+"/scores").doc(life.body.rankId),
      {seat:life.body.seat,score:1,n:10,elapsedMs:20000,sortKey:weekly.sortKey(1,20000)});
    await lifeBatch.commit();
    ok("wrong-answer life limit permits early finish and rejects excess errors", (await lifeRef.get()).get("answered")===3);

    // Opt-in aggregate ranking: completion and projection must be atomic and mapping cannot be stolen.
    await db.doc("mpSettings/weeklyRelease").set({enabled:true,aggregateRanking:true});
    const aggId=randomUUID();await events(classes[0]).doc(aggId).set(event({aggregateRanking:true}));
    const a0=claimOf(0,classes[0],aggId,"daily",10), ar=s0.doc("mpWeeklyClaims/"+a0.id);
    await ar.set(a0.body);
    const res={seat:a0.body.seat,score:7,elapsedMs:33000};
    const path="mpClasses/"+classes[0]+"/weeklyEvents/"+aggId;
    const map=s0.doc(path+"/aggregateMembers/"+cred(0).uid), rid=randomUUID(), projection=s0.doc(path+"/aggregateScores/"+rid);
    await assert.rejects(ar.update({score:7,answered:10,elapsedMs:33000,finishedAt:stamp()}),{code:"permission-denied"});
    const ab=s0.batch();ab.set(map,{rankId:rid});ab.set(projection,{...weekly.nextAggregate(null,res,a0.period),updatedAt:stamp()});
    ab.update(ar,{score:7,answered:10,elapsedMs:33000,finishedAt:stamp()});
    ab.set(s0.doc(path+"/boards/"+a0.period+"/scores/"+a0.body.rankId),{...res,n:10,sortKey:weekly.sortKey(7,33000)});
    await ab.commit();
    ok("aggregate new completion is atomic",(await projection.get()).data().cumulative===7);
    await assert.rejects(projection.update({cumulative:14,updatedAt:stamp()}),{code:"permission-denied"});
    await assert.rejects(clients[1].doc(path+"/aggregateMembers/"+cred(1).uid).set({rankId:rid}),{code:"permission-denied"});
    await assert.rejects(clients[1].doc(path+"/aggregateMembers/"+cred(0).uid).get(),{code:"permission-denied"});
    await assert.rejects(outsider.doc(path+"/aggregateScores/"+rid).get(),{code:"permission-denied"});
    ok("aggregate mapping private, other class denied, double-count refused",true);

    // A delivery made before this version (weekly/event + mpWeeklyDaily + weeklyScores) still works.
    const legacyId = randomUUID(), legacyClass = classes[classes.length - 1], li = (classes.length - 1) * CLASS_SIZE;
    await teacher.doc("mpClasses/" + legacyClass + "/weekly/event").set({id: legacyId, scopes: [weekly.scope(synthetic[0])], n: 10, min: 10, lock: 5,
      from: new Date(now - 10000), until: new Date(now + 86400000), updatedBy: cred(T).uid});
    const lref = clients[li].doc("mpWeeklyDaily/" + day + "_" + cred(li).uid), lrank = randomUUID();
    await lref.set({uid: cred(li).uid, classId: legacyClass, day, eventId: legacyId, n: 10, seat: li % CLASS_SIZE + 1, rankId: lrank, startedAt: stamp()});
    const lb = clients[li].batch();
    lb.update(lref, {score: 7, answered: 10, elapsedMs: 70000, finishedAt: stamp()});
    lb.set(clients[li].doc("mpClasses/" + legacyClass + "/weeklyScores/" + lrank), {day, seat: li % CLASS_SIZE + 1, score: 7, elapsedMs: 70000});
    await lb.commit();
    ok("the earlier single delivery per class keeps working", (await teacher.doc("mpClasses/" + legacyClass + "/weekly/event").get()).exists);

    // Exam plan: draft hidden, question selectors locked by server, previous mission achievement opens next.
    const examPath="mpClasses/"+classes[0]+"/examPlans/"+randomUUID();
    const pRef=teacher.doc(examPath),m1=randomUUID(),m2=randomUUID();
    const mission=(unlock,previous)=>({materialId:"synthetic",scope:"synthetic",count:5,target:80,unlock,previous,open:false,opensAt:ts(now-1000)});
    const summaries=[{id:m1,title:"Day 1",unlock:"manual",previous:"",open:false,opensAt:ts(now-1000)},{id:m2,title:"Day 2",unlock:"previous",previous:m1,open:false,opensAt:ts(now-1000)}];
    const xb=teacher.batch();
    xb.set(pRef,{title:"Synthetic exam",subject:"数学A",examDate:"2026-12-31",from:ts(now-1000),until:ts(now+86400000),published:false,missionIds:[m1,m2],missions:summaries,updatedAt:stamp()});
    xb.set(pRef.collection("missions").doc(m1),mission("manual",""));
    xb.set(pRef.collection("missions").doc(m2),mission("previous",m1));
    await xb.commit();
    await assert.rejects(s0.doc(examPath).get(),{code:"permission-denied"});
    await pRef.update({published:true,updatedAt:stamp()});
    ok("published exam metadata available",(await s0.doc(examPath).get()).exists);
    const studentM1=s0.doc(examPath+"/missions/"+m1),studentM2=s0.doc(examPath+"/missions/"+m2);
    await assert.rejects(studentM1.get(),{code:"permission-denied"});
    const openB=teacher.batch();openB.update(pRef,{missions:[{...summaries[0],open:true},summaries[1]],updatedAt:stamp()});openB.update(pRef.collection("missions").doc(m1),{open:true});await openB.commit();
    ok("manual unlock grants access",(await studentM1.get()).exists);
    await assert.rejects(studentM2.get(),{code:"permission-denied"});
    const progressRef=s0.doc(examPath+"/progress/"+cred(0).uid+"_"+m1);
    const data={uid:cred(0).uid,missionId:m1,attemptId:randomUUID(),correct:4,n:5,best:4,attempts:1,passed:true,updatedAt:stamp()};
    await assert.rejects(progressRef.set({...data,correct:1}),{code:"permission-denied"});
    await progressRef.set(data);
    ok("previous achievement unlocks next",(await studentM2.get()).exists);
    await assert.rejects(progressRef.set({...data,attempts:2,updatedAt:stamp()}),{code:"permission-denied"});
    await assert.rejects(outsider.doc(examPath).get(),{code:"permission-denied"});
    await assert.rejects(clients[1].doc(examPath+"/progress/"+cred(0).uid+"_"+m1).get(),{code:"permission-denied"});
    ok("progress is private, forged and repeated results denied",true);

    // Emergency stop and switching Weekly off refuse everything for students.
    await db.doc("mpSettings/access").set({paused: true});
    await assert.rejects(s0.collection("mpClasses/" + classes[0] + "/weeklyEvents").where("until", ">", ts(now)).limit(20).get({source: "server"}), {code: "permission-denied"});
    await db.doc("mpSettings/access").set({paused: false});
    await db.doc("mpSettings/weeklyRelease").set({enabled: false});
    await assert.rejects(boardA(clients[5]).orderBy("sortKey", "desc").limit(10).get({source: "server"}), {code: "permission-denied"});
    results.push("emergency stop and the Weekly switch refuse student access");

    const out = {students: STUDENTS, classes: classes.length, challenges: classes.length + 1, attempts: took.length,
      concurrentFlowMs: Math.round(elapsed), checks: results.length,
      readsPerStudentPerChallenge: {list: "running challenges of the class (1 query, ≥1 read)", claim: 1, rankingTop10: 10, rankingAheadMax: 60},
      results};
    console.log(JSON.stringify(out, null, 2));
    if (process.env.WEEKLY_OUT) require("node:fs").writeFileSync(process.env.WEEKLY_OUT, JSON.stringify(out, null, 2) + "\n");
  } finally {
    await Promise.all(apps.map(a => a.delete()));
    await require("firebase-admin/app").deleteApp(app);
  }
})().catch(error => { console.error(error); process.exit(1); });
