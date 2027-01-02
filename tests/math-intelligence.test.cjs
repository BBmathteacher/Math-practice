// 教員の「つまずきの分析」（math-intelligence.js）。データはすべて合成。
const test=require("node:test"),assert=require("node:assert/strict"),records=require("../class-records.js"),I=require("../math-intelligence.js"),{analyze,expand,classExport}=I;
const SUBJECT="数学Ⅰ",chapter="二次関数",section="最大・最小";
function synth({students=300,days=30,daily=10,classes=6}={}){
 const roster=[],catalog=[],documents=[]; const asOf="2027-01-01";
 for(let u=0;u<12;u++)for(let q=0;q<40;q++)catalog.push({id:"Q"+u+"-"+q,materialId:"SYN-M",originalId:"F"+u+"-"+Math.floor(q/2),subject:SUBJECT,chapter,section,subunit:"合成単元"+(u+1),answer:q%4,published:true,approved:true,active:true});
 let i=0;
 for(let s=0;s<students;s++){
  const uid="SYN-"+String(s+1).padStart(3,"0"),classId="SYN-C"+(s%classes+1);roster.push({uid,classId,role:"student",status:"approved"});
  for(let d=0;d<days;d++){
   const date=new Date(Date.parse(asOf)-864e5*(days-1-d)).toISOString().slice(0,10),answers=[];
   for(let a=0;a<daily;a++){
    const u=(d*3+a+s)%12,qi=(d*7+a*3+s)%40,q=catalog[u*40+qi],correct=(s*17+d*13+a*7)%10<(u<3?4:8),mode=a%7===6?"weak":"normal";
    const time=Date.parse(date+"T08:00:00+09:00")+a*45000;
    const {id,originalId,answer,published,approved,active,...metadata}=q;
    answers.push({id:"A-"+i++,questionId:id,...metadata,correct,selected:correct?answer:(answer+1)%4,practiceMode:mode,answeredAt:time});
   }
   for(let j=0;j<answers.length;j+=5){const chunk=answers.slice(j,j+5);documents.push({id:"DOC-"+documents.length,data:{v:2,uid,classId,date,n:chunk.length,ids:chunk.map(a=>a.id),answers:chunk,createdAt:Date.parse(date+"T18:00:00+09:00")}});}
  }
 }
 return {asOf,roster,catalog,documents,classes};
}
function run(data,classId){return analyze({...data,classId,session:{role:"teacher",status:"approved",paused:false,classIds:[classId]}});}
const setup=()=>{const d=synth({students:1,classes:1,days:1,daily:1});const doc=d.documents[0],h=doc.data.answers[0],q=d.catalog.find(x=>x.id===h.questionId);return {...d,classId:"SYN-C1",session:{role:"teacher",status:"approved",paused:false,classIds:["SYN-C1"]},doc,h,q};};
const check=(modify,validate)=>{let f=setup();modify(f);validate(analyze(f),f)};
const first=r=>r.classUnits.reduce((s,u)=>s+u.first.n,0);
test("normal batch",()=>check(()=>{},r=>assert.equal(r.stats.accepted,1)));
test("legacy v1",()=>check(f=>{const d=f.doc.data;f.documents=[{id:f.h.id,data:{...f.h,uid:d.uid,classId:d.classId,date:d.date,createdAt:d.createdAt}}]},r=>assert.equal(r.stats.accepted,1)));
test("duplicated batch",()=>check(f=>f.documents.push(structuredClone(f.doc)),r=>{assert.equal(r.stats.duplicate,1);assert.equal(r.stats.accepted,1)}));
test("conflicting ID excluded",()=>check(f=>{let d=structuredClone(f.doc);d.data.answers[0].selected=(f.h.selected+1)%4;f.documents.push(d)},r=>{assert.equal(r.stats.conflictIds,1);assert.equal(r.stats.accepted,0)}));
test("wrong key excluded",()=>check(f=>f.h.correct=!f.h.correct,r=>assert.equal(r.stats.keyMismatch,1)));
test("unknown key excluded",()=>check(f=>f.h.questionId="NOT_FOUND",r=>assert.equal(r.stats.unverified,1)));
test("range excluded",()=>check(f=>f.h.selected=5,r=>assert.equal(r.stats.invalidAnswer,1)));
test("untrusted scope override rejected",()=>check(f=>f.h.uid="OTHER",r=>assert.equal(r.stats.invalidDocument,1)));
test("batch id mismatch",()=>check(f=>f.doc.data.ids=["OTHER"],r=>assert.equal(r.stats.invalidDocument,1)));
test("unknown version",()=>check(f=>f.doc.data.v=3,r=>assert.equal(r.stats.invalidDocument,1)));
test("batch size",()=>check(f=>f.doc.data.n=6,r=>assert.equal(r.stats.invalidDocument,1)));
test("denied student",()=>{let f=setup();f.session.role="student";assert.throws(()=>analyze(f),/DENIED/)});
test("denied pending",()=>{let f=setup();f.session.status="pending";assert.throws(()=>analyze(f),/DENIED/)});
test("denied paused",()=>{let f=setup();f.session.paused=true;assert.throws(()=>analyze(f),/DENIED/)});
test("denied other class",()=>{let f=setup();f.session.classIds=["OTHER"];assert.throws(()=>analyze(f),/DENIED/)});
test("other class row not read",()=>check(f=>f.doc.data.classId="OTHER",r=>{assert.equal(r.stats.accepted,0);assert.equal(r.stats.outsideScope,1)}));
test("transferred/suspended excluded",()=>check(f=>f.roster[0].status="suspended",r=>{assert.equal(r.stats.inactiveStudent,1);assert.equal(r.learners.length,0)}));
test("date boundary included",()=>check(f=>f.doc.data.date="2026-12-03",r=>assert.equal(r.stats.accepted,1)));
test("previous day excluded",()=>check(f=>f.doc.data.date="2026-12-02",r=>assert.equal(r.stats.outsideWindow,1)));
test("future excluded",()=>check(f=>f.doc.data.date="2027-01-02",r=>assert.equal(r.stats.outsideWindow,1)));
test("calendar malformed",()=>check(f=>f.doc.data.date="2026-02-30",r=>assert.equal(r.stats.invalidDocument,1)));
test("late server delivery uses attempt date",()=>check(f=>f.doc.data.createdAt=Date.parse("2027-01-08T00:00:00Z"),r=>assert.equal(r.stats.accepted,1)));
test("review-only first omitted",()=>check(f=>f.h.practiceMode="weak",r=>{assert.equal(first(r),0);assert.equal(r.stats.accepted,1);assert.equal(r.stats.reviewOnlyFirst,1)}));
test("review5 existing mode retained",()=>check(f=>f.h.practiceMode="review5",r=>{assert.equal(first(r),1);assert.equal(r.stats.accepted,1)}));
test("historical challenge retained",()=>check(f=>f.h.practiceMode="challenge10",r=>assert.equal(r.stats.accepted,1)));
test("repeated question only first",()=>check(f=>{let d=structuredClone(f.doc);d.id="OTHER";d.data.answers[0].id="SECOND";d.data.ids=["SECOND"];d.data.answers[0].answeredAt+=1000;f.documents.push(d)},r=>{assert.equal(first(r),1);assert.equal(r.stats.accepted,2)}));
test("authoritative classification",()=>check(f=>f.h.subunit="FAKE",r=>assert.equal(r.stats.classificationMismatch,1)));
test("sparse not review candidate",()=>check(()=>{},r=>assert.equal(r.learners[0].recommendations.length,0)));
test("unpracticed null",()=>check(()=>{},r=>assert.ok(r.classUnits.some(u=>u.first.status==="unpracticed"&&u.first.rate===null))));
test("counts-only class export",()=>check(()=>{},r=>{const o=classExport(r);assert.equal(o.learners,undefined);assert.ok(!JSON.stringify(o).includes("SYN-001"))}));
test("recommendation excludes old/unapproved/attempted",()=>check(f=>{f.minN=1;f.h.selected=(f.q.answer+1)%4;f.h.correct=false;for(const q of f.catalog)if(q.id!==f.q.id)q.approved=false},r=>{assert.equal(r.learners[0].recommendations.length,1);assert.deepEqual(r.learners[0].recommendations[0].candidates,[])}));
test("recs are unique family and approved",()=>check(f=>{f.minN=1;f.h.correct=false;f.h.selected=(f.q.answer+1)%4},(r,f)=>{let v=r.learners[0].recommendations[0];assert.equal(v.candidates.length,3);const qs=v.candidates.map(x=>f.catalog.find(q=>q.id===x.questionId));assert.equal(new Set(qs.map(q=>q.originalId)).size,3);assert.ok(qs.every(q=>q.active&&q.approved&&q.published&&q.id!==f.q.id))}));
test("threshold invalid",()=>{let f=setup();f.threshold=NaN;assert.throws(()=>analyze(f),/PARAM/)});
test("noncurrent roster not included",()=>check(f=>f.roster[0].classId="OTHER",r=>assert.equal(r.learners.length,0)));
test("回答欄で、どの選択肢とも違う答え（4）は誤答として数える",()=>check(f=>{f.h.selected=4;f.h.correct=false},r=>{assert.equal(r.stats.accepted,1);assert.equal(first(r),1);assert.equal(r.stats.invalidAnswer,0)}));
test("4なのに正解と書いた記録は、数えない",()=>check(f=>{f.h.selected=4;f.h.correct=true},r=>{assert.equal(r.stats.accepted,0);assert.equal(r.stats.keyMismatch,1)}));

test("定期テスト対策・単元テストの記録も数える",()=>{for(const m of ["exam","unitTest"])check(f=>f.h.practiceMode=m,r=>{assert.equal(r.stats.accepted,1);assert.equal(first(r),1)})});
test("管理者は見られる。正解を読めなかった問題は数えず、件数に出す",()=>{check(f=>{f.session={role:"admin",status:"approved",paused:false,classIds:[]}},r=>assert.equal(r.stats.accepted,1));check(f=>{delete f.q.answer},r=>{assert.equal(r.stats.accepted,0);assert.equal(r.stats.unverified,1)})});

// ---- 端末の控えと読み取り ----
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]??null,get length(){return m.size}}},ts=ms=>({toMillis:()=>ms}),Timestamp={fromMillis:ts};
function db(rows,log={docs:0}){const make=(w=[],o=null,n=1e9,a=null)=>({where:(f,op,v)=>make([...w,[f,op,v]],o,n,a),orderBy:f=>make(w,f,n,a),limit:k=>make(w,o,k,a),startAfter:d=>make(w,o,n,d),async get(){
  const val=(r,f)=>f==="createdAt"?r.data.createdAt.toMillis():r.data[f];let out=rows.filter(r=>w.every(([f,op,v])=>{const x=val(r,f),y=v?.toMillis?v.toMillis():v;return op==="=="?x===y:x>=y})).sort((x,y)=>val(x,o)<val(y,o)?-1:val(x,o)>val(y,o)?1:x.id<y.id?-1:1);
  if(a)out=out.slice(out.findIndex(r=>r.id===a.id)+1);out=out.slice(0,n);log.docs+=out.length;const docs=out.map(r=>({id:r.id,data:()=>r.data}));return {size:docs.length,docs}}});return {log,collection:n=>{assert.equal(n,"mathPracticeAttempts");return make()}}}
const real=d=>d.documents.map(x=>({id:x.id,data:{...x.data,createdAt:ts(x.data.createdAt)}})),shrink=c=>({docs:Object.keys(c.docs).length,from:c.from});
test("控えから作り直した集計は、元の記録からの集計と同じ。2回目は新しい記録だけ読む",async()=>{
  const d=synth({students:40,classes:2}),rows=real(d),store=memory(),base=db(rows),ctx={db:base,uid:"t",classId:"SYN-C1",Timestamp,store};
  const a=await I.sync(ctx,d.asOf);assert.equal(a.stats.mode,"full");const want=run(d,"SYN-C1"),from=c=>analyze({...d,classId:"SYN-C1",session:{role:"teacher",status:"approved",paused:false,classIds:["SYN-C1"]},documents:I.documents(c)});
  assert.deepEqual(from(a.cache).classUnits,want.classUnits);assert.deepEqual(from(a.cache).learners,want.learners);assert.deepEqual(from(a.cache).stats,{...want.stats,scopedDocuments:want.stats.scopedDocuments-want.stats.outsideWindow,outsideWindow:0,outsideScope:0});
  const n=base.log.docs,b=await I.sync(ctx,d.asOf);assert.equal(b.stats.mode,"diff");assert.ok(base.log.docs-n<=40,String(base.log.docs-n));assert.deepEqual(from(b.cache).classUnits,want.classUnits);
  const text=store.getItem(I.PREFIX+"t:SYN-C1");assert.doesNotMatch(text,/二次関数|合成単元|最大/);console.log("# 控えの大きさ",Math.round(text.length/1024),"KB／20人・30日・6,000回答");
  require("../history-cache.js").clearAll(store,null);assert.equal(store.length,0)});
test("古い日は控えから落とし、範囲の始まりも進める。今までの集計の控えとは別",async()=>{
  const d=synth({students:2,classes:1}),store=memory(),ctx={db:db(real(d)),uid:"t",classId:"SYN-C1",Timestamp,store};await records.sync(ctx,"2026-12-03");await I.sync(ctx,d.asOf);
  const c=await I.sync(ctx,"2027-01-20");assert.equal(c.stats.mode,"diff");assert.deepEqual(shrink(c.cache),{docs:Object.values(c.cache.docs).filter(r=>r[1]>="2026-12-16").length,from:"2026-12-16"});assert.equal(Object.keys(records.load("t","SYN-C1",store).docs).length,d.documents.length)});
test("形が正しくない記録は、控えを通しても件数に出る",async()=>{const f=setup();f.doc.data.ids=["OTHER"];const c=await I.sync({db:db(real(f)),uid:"t",classId:"SYN-C1",Timestamp,store:memory()},f.asOf);const r=analyze({...f,documents:I.documents(c.cache)});assert.equal(r.stats.invalidDocument,1);assert.equal(r.stats.accepted,0)});
test("保存できない端末でも分析はできる",async()=>{const d=synth({students:2,classes:1}),s={...memory(),setItem(){throw Error("full")}},r=await I.sync({db:db(real(d)),uid:"t",classId:"SYN-C1",Timestamp,store:s},d.asOf);assert.equal(r.stats.stored,false);assert.ok(Object.keys(r.cache.docs).length)});
test("目録：公開中の教材だけを読み、正解は回答のあった問題だけ",async()=>{
  const d=synth({students:1,classes:1}),c=(await I.sync({db:db(real(d)),uid:"t",classId:"SYN-C1",Timestamp,store:memory()},d.asOf)).cache,asked=[];
  const bank={load:async(s,id)=>{assert.equal(id,"SYN-M");return d.catalog.map(({answer,...q})=>q)},questions:async ids=>{asked.push(...ids);return ids.map(id=>({...d.catalog.find(q=>q.id===id),text:"本文"}))}};
  const list=await I.catalogOf(bank,[{id:"SYN-M",subject:SUBJECT,published:true}],c);assert.equal(list.length,480);assert.equal(list.filter(q=>q.answer!==undefined).length,new Set(asked).size);assert.ok(asked.length<480);assert.ok(!JSON.stringify(list).includes("本文"));
  const r=analyze({...d,classId:"SYN-C1",session:{role:"admin",status:"approved",paused:false},documents:I.documents(c),catalog:list});assert.deepEqual(r.classUnits.map(u=>u.first),run(d,"SYN-C1").classUnits.map(u=>u.first));assert.deepEqual(r.learners[0].recommendations,run(d,"SYN-C1").learners[0].recommendations);
  assert.deepEqual(await I.catalogOf(bank,[{id:"SYN-M",subject:SUBJECT,published:false}],c),[])});
test("スイッチが切なら、教員の画面に何も足さない",()=>{const src=require("node:fs").readFileSync(__dirname+"/../account-admin.js","utf8");assert.match(src,/F\.insight === true && window\.MathPracticeInsight/);const sw=require("node:fs").readFileSync(__dirname+"/../features.js","utf8");assert.doesNotMatch(sw.slice(sw.indexOf("Object.freeze")),/insight|adaptive/)});
