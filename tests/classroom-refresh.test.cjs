const test=require("node:test"),assert=require("node:assert/strict");
const retry=require("../practice-retry.js"),accuracy=require("../first-accuracy.js");
const question=(id,originalId,materialId="m",published=true)=>({id,originalId,materialId,published,kind:"類題"});
test("two mistakes produce exact wrong questions and one published family member each",()=>{
  const a=question("a","one"),b=question("b","two"),a2=question("a2","one"),b2=question("b2","two");
  const bad=question("unpublished","one","m",false),foreign=question("foreign","one","elsewhere");
  const pairs=retry.plan([{id:"a",correct:false},{id:"b",correct:false}], [a,b], [bad,foreign,a,b,a2,b2],()=>0);
  assert.deepEqual(pairs.flatMap(p=>[p.question.id,p.similar.id]),["a","a2","b","b2"]);
});
test("no family is explicitly missing, no arbitrary unrelated question",()=>{
  const a=question("a",null);
  assert.deepEqual(retry.plan([{id:"a",correct:false}],[a],[question("other","one")]),[{question:a,similar:null}]);
  assert.deepEqual(retry.plan([{id:"a",correct:true}],[a],[]),[]);
});
test("fresh variants preferred; two-member family remains usable",()=>{
  const a=question("a","one"),b=question("b","one"),c=question("c","one");
  assert.equal(retry.plan([{id:"a",correct:false},{id:"b",correct:true}],[a,b],[a,b,c],()=>0)[0].similar.id,"c");
  assert.deepEqual(retry.plan([{id:"a",correct:false},{id:"b",correct:false}],[a,b],[a,b],()=>0).map(p=>p.similar.id),["b","a"]);
});
const answer=(id,questionId,correct,answeredAt,practiceMode="normal")=>({id,questionId,materialId:"m",subject:"数学A",subunit:"単元",correct,answeredAt,practiceMode});
const batch=(uid,answers,date="2026-11-01",classId="class-a")=>({uid,classId,date,createdAt:1000,v:2,answers});
test("earliest actual answer survives resends, delayed records, review attempts and class isolation",()=>{
  const s=accuracy.make("class-a");
  accuracy.add(s,"d1",batch("u1",[answer("later","q",true,20),answer("r1","q",true,30,"freeRetry")]));
  accuracy.add(s,"d2",batch("u2",[answer("u2q","q",true,15),answer("u2r","other",false,22,"retry")]));
  accuracy.add(s,"d3",batch("u1",[answer("first","q",false,10)],"2026-10-01"));
  accuracy.add(s,"d3",batch("u1",[answer("first","q",false,10)],"2026-10-01"));
  accuracy.add(s,"foreign",batch("u3",[answer("x","q",true,1)],"2026-10-01","class-b"));
  s.complete=true;
  const r=accuracy.report(s);
  assert.equal(r.n,2); assert.equal(r.correct,1); assert.equal(r.excluded,1);
  assert.deepEqual(r.months.map(x=>[x.month,x.correct]).sort(),[["2026-10",0],["2026-11",1]]);
  assert.equal(r.questions[0].n,2);
  assert.equal(r.questions[0].correct,1);
  assert.ok(!JSON.stringify(r).includes("u1")&&!JSON.stringify(r).includes("u2"));
});
test("legacy rows and exact time tie are deterministic across arrival order",()=>{
  const s=accuracy.make("class-a");
  const record={uid:"u",classId:"class-a",date:"2026-11-01",createdAt:100,...answer("unused","q",true,100)};
  delete record.answeredAt;
  accuracy.add(s,"z",record);accuracy.add(s,"a",{...record,correct:false});
  assert.equal(accuracy.report(s).correct,0);
});
test("incremental collector respects budget and resumes tied document timestamps",async()=>{
  const {collect}=require("../scripts/collect-first-accuracy.cjs");
  class T{constructor(seconds,nanoseconds){this.seconds=seconds;this.nanoseconds=nanoseconds} toMillis(){return this.seconds*1000+this.nanoseconds/1e6} static fromMillis(ms){return new T(Math.floor(ms/1000),ms%1000*1e6)}}
  const docs=Array.from({length:5},(_,i)=>({id:"d"+i,data:()=>({...batch("u",[answer("a"+i,"q"+i,i%2===0,i)]),createdAt:new T(1,0)})}));
  const query=(start=0,limit=500)=>({where:()=>query(start,limit),orderBy:()=>query(start,limit),startAfter:(a,b)=>query(docs.findIndex(d=>d.id===(b||a.id))+1,limit),limit:n=>query(start,n),get:async()=>({docs:docs.slice(start,start+limit),size:docs.slice(start,start+limit).length})});
  const db={collection:()=>query()};
  const state=accuracy.make("class-a");
  const first=await collect(db,T,state,x=>x,2);
  assert.equal(first.reads,2);assert.equal(state.complete,false);assert.deepEqual(state.resume,[1,0,"d1"]);
  const second=await collect(db,T,state,x=>x,2);
  assert.equal(second.reads,2);assert.equal(state.complete,false);
  const third=await collect(db,T,state,x=>x,2);
  assert.equal(third.reads,1);assert.equal(state.complete,true);
  assert.equal(accuracy.report(state).n,5);
  assert.equal(accuracy.report(state).correct,3);
  assert.equal(state.resume,undefined);
});


test("teacher accuracy labels distinguish all answers from first and recovered answers",()=>{
  const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"../account-admin.js"),"utf8");
  for(const label of ["本日の全体正答率","単元別・全体正答率","全体正答率","初回正答率","誤答克服率","延べ演習数"]) assert.ok(source.includes(label),label);
  assert.ok(source.includes('"氏名","延べ演習数","全体正答率"'));
  assert.ok(!source.includes('kpi("正答率",'));
});
