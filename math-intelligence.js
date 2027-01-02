/* 教員の「つまずきの分析」（機能スイッチ insight）。切なら何も読まず、何も出さない。
   - 読む時：教員がボタンを押した時だけ。その端末で初めての時は30日分、2回目からは新しい記録だけ（class-records.js と同じ仕組み）。
   - 数え方：30日の中で、同じ生徒・同じ問題の最初の回答だけ。初めが復習だった問題は数えない。正誤は、公開中の目録の正解と照合し直す。
     回答欄で、どの選択肢とも違う答え（selected 4）は誤答として数える。正解と合わない記録は数えず、件数を表示する。
   - 5問未満は「まだ少ない」。70%未満を「復習の候補」とする（仮の目安）。習熟度や成績の判定ではない。自動の配信はしない。
   - 端末に残す物：生徒の番号（uid）・問題の番号・選んだ番号・正誤・日時。氏名・問題文・正解は残さない。ログアウトで消す。
   権限は Rules が守る（担当クラスの記録だけ読める）。ここでの確認は補助。 */
(function (root) {
"use strict";
const REVIEW=new Set(["freeRetry","weeklyRetry","retry","spaced","weak"]);
const MODES=new Set(["normal","freeRetry","weeklyRetry","retry","spaced","weak","weekly","review5","daily5","challenge10","unitTest","exam","mission"]);
const dateKey=d=>typeof d==="string"&&/^\d{4}-\d\d-\d\d$/.test(d)&&!Number.isNaN(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
const previous=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")-n*864e5).toISOString().slice(0,10);
const nonempty=v=>typeof v==="string"&&v.trim()!=="";
const unitOf=q=>[q.subject,q.chapter,q.section,q.subunit];
const unitKey=q=>JSON.stringify(unitOf(q));
const qkey=(m,q)=>JSON.stringify([m,q]);
const key=(...v)=>JSON.stringify(v);
const counter=()=>({n:0,c:0});
const inc=(c,ok)=>{c.n++;c.c+=Number(ok)};
const rate=c=>c.n?c.c/c.n:null;
const summary=(c,min,threshold)=>({...c,rate:rate(c),status:!c.n?"unpracticed":c.n<min?"insufficient":rate(c)<threshold?"review_candidate":"observed_ok"});
function guard(session, classId){
  if(!session||session.status!=="approved"||session.paused!==false||!(session.role==="admin"||session.role==="teacher"&&Array.isArray(session.classIds)&&session.classIds.includes(classId)))throw Error("DENIED");
}
function expand(id,d){
  if(!d||!nonempty(id)||!nonempty(d.uid)||!nonempty(d.classId)||!dateKey(d.date))throw Error("document");
  if(d.v===2){
    if(!Array.isArray(d.answers)||d.answers.length<1||d.answers.length>5||d.n!==d.answers.length||
       !Array.isArray(d.ids)||d.ids.length!==d.n||new Set(d.ids).size!==d.n)throw Error("batch");
    return d.answers.map((a,i)=>{
      if(!a||a.id!==d.ids[i]||!nonempty(a.id)||["uid","classId","date","createdAt","studentEmail","batchId","pending"].some(k=>Object.hasOwn(a,k)))throw Error("batch_identity");
      return {...a,uid:d.uid,classId:d.classId,date:d.date,createdAt:d.createdAt,batchId:id};
    });
  }
  if(d.v!==undefined&&d.v!==1)throw Error("version");
  return [{...d,id}];
}
function analyze({session,classId,asOf,documents,roster,catalog,minN=5,threshold=.7,days=30}) {
  guard(session,classId);
  if(!dateKey(asOf)||!Number.isInteger(days)||days<1||days>90||!Number.isInteger(minN)||minN<1||minN>100||typeof threshold!=="number"||!Number.isFinite(threshold)||threshold<0||threshold>1)throw Error("PARAM");
  const start=previous(asOf,days-1);
  const people=new Set(roster.filter(p=>p.classId===classId&&p.status==="approved"&&p.role==="student"&&nonempty(p.uid)).map(p=>p.uid));
  const questions=new Map(),unitCatalog=new Map(),units=new Map();
  for(const q of catalog){
    if(!nonempty(q.id)||!nonempty(q.materialId)||!unitOf(q).every(nonempty)||q.answer!==undefined&&(!Number.isInteger(q.answer)||q.answer<0||q.answer>3))throw Error("catalog");
    const k=qkey(q.materialId,q.id);if(questions.has(k))throw Error("catalog_duplicate");questions.set(k,q);
    const u=unitKey(q);units.set(u,unitOf(q));
    if(q.published===true&&q.approved===true&&q.active===true){if(!unitCatalog.has(u))unitCatalog.set(u,[]);unitCatalog.get(u).push(q);}
  }
  for(const rows of unitCatalog.values())rows.sort((a,b)=>qkey(a.materialId,a.id).localeCompare(qkey(b.materialId,b.id)));
  const stats={scopedDocuments:0,accepted:0,outsideScope:0,outsideWindow:0,inactiveStudent:0,invalidDocument:0,invalidAnswer:0,duplicate:0,conflictIds:0,keyMismatch:0,unverified:0,reviewOnlyFirst:0,classificationMismatch:0};
  const rowsById=new Map(),conflicts=new Set();
  for(const d of documents){
    if(d?.data?.classId!==classId){stats.outsideScope++;continue;}
    stats.scopedDocuments++;
    if(!people.has(d.data.uid)){stats.inactiveStudent++;continue;}
    if(dateKey(d.data.date)&&(d.data.date<start||d.data.date>asOf)){stats.outsideWindow++;continue;}
    let rows;try{rows=expand(d.id,d.data)}catch{stats.invalidDocument++;continue;}
    for(const h of rows){
      if(!nonempty(h.id)||!nonempty(h.materialId)||!nonempty(h.questionId)||typeof h.correct!=="boolean"||!Number.isInteger(h.selected)||h.selected<0||h.selected>4){stats.invalidAnswer++;continue;}
      const time=Number.isFinite(h.answeredAt)?h.answeredAt:(typeof h.createdAt==="number"?h.createdAt:h.createdAt?.toMillis?.());
      if(!Number.isFinite(time)){stats.invalidAnswer++;continue;}
      const mode=h.practiceMode||"normal";
      if(typeof mode!=="string"||!MODES.has(mode)){stats.invalidAnswer++;continue;}
      const sig=key(h.uid,h.classId,h.date,h.materialId,h.questionId,h.selected,h.correct,mode,time);
      if(rowsById.has(h.id)){if(rowsById.get(h.id).sig!==sig)conflicts.add(h.id);else stats.duplicate++;continue;}
      rowsById.set(h.id,{h,time,mode,sig});
    }
  }
  stats.conflictIds=conflicts.size;
  const cells=new Map(), classCells=new Map(), seen=new Set(), attempted=new Map();
  const ensure=(map,k)=>{if(!map.has(k))map.set(k,{all:counter(),first:counter(),modes:new Map(),students:new Set()});return map.get(k);};
  const seenRows=[...rowsById.values()].filter(r=>!conflicts.has(r.h.id)).sort((a,b)=>a.time-b.time||a.h.id.localeCompare(b.h.id));
  for(const {h,mode} of seenRows){
    const qk=qkey(h.materialId,h.questionId),q=questions.get(qk);
    if(!q||q.answer===undefined){stats.unverified++;continue;}   // the key was not loaded, or the question is no longer published
    // Recompute only against the exact question/version's trusted key; do not use the student's reported result.
    const ok=h.selected===q.answer;
    if(ok!==h.correct){stats.keyMismatch++;continue;}
    if(h.subject!==undefined&&unitOf(h).some((v,i)=>v!==unitOf(q)[i]))stats.classificationMismatch++;
    const u=unitKey(q),sk=key(h.uid,u),firstKey=key(h.uid,qk);
    if(!attempted.has(h.uid))attempted.set(h.uid,new Set());attempted.get(h.uid).add(qk);
    const first=!seen.has(firstKey);seen.add(firstKey);
    if(first&&REVIEW.has(mode))stats.reviewOnlyFirst++;
    const countedFirst=first&&!REVIEW.has(mode);
    for(const cell of [ensure(cells,sk),ensure(classCells,u)]){
      inc(cell.all,ok);if(!cell.modes.has(mode))cell.modes.set(mode,counter());inc(cell.modes.get(mode),ok);
      if(countedFirst){inc(cell.first,ok);cell.students.add(h.uid);}
    }
    stats.accepted++;
  }
  const flatten=cell=>({all:summary(cell?.all||counter(),minN,threshold),first:summary(cell?.first||counter(),minN,threshold),modes:Object.fromEntries([...(cell?.modes||new Map())].sort()),observedStudents:cell?.students.size||0});
  const classUnits=[...units].sort().map(([u,unit])=>({unit,...flatten(classCells.get(u)),rosterSize:people.size}));
  const learners=[];
  for(const uid of [...people].sort()){
    const unitStats=[...units].sort().map(([u,unit])=>({unit,...flatten(cells.get(key(uid,u)))}));
    const weak=unitStats.filter(v=>v.first.status==="review_candidate").sort((a,b)=>a.first.rate-b.first.rate||b.first.n-a.first.n||key(a.unit).localeCompare(key(b.unit)));
    const recommendations=weak.slice(0,3).map(v=>{
      const pool=unitCatalog.get(JSON.stringify(v.unit))||[],used=attempted.get(uid)||new Set();
      const picks=[],families=new Set();
      for(const q of pool){const fam=key(q.materialId,q.originalId||q.id);if(used.has(qkey(q.materialId,q.id))||families.has(fam))continue;
        picks.push({materialId:q.materialId,questionId:q.id});families.add(fam);if(picks.length===3)break;}
      return {unit:v.unit,n:v.first.n,rate:v.first.rate,candidates:picks};
    });
    learners.push({uid,units:unitStats,recommendations});
  }
  return {classId,window:{from:start,to:asOf,days},definition:"first verified answer per student/material/question within selected window; first review-only excluded; not lifetime mastery",stats,classUnits,learners,policy:{minN,threshold,teacherReviewRequired:true}};
}
// Counts-only class summary, no UID or per-learner rows. Separate existing historical first-accuracy contract.
function classExport(report){
  return {schema:"mi-class-observed-preview",classId:report.classId,window:report.window,definition:report.definition,units:report.classUnits.map(x=>({unit:x.unit,first:x.first,all:x.all,observedStudents:x.observedStudents,rosterSize:x.rosterSize}))};
}

// ---- 端末の控え（class-records.js の仕組みを、別の形で使う） ----
const PREFIX="mp-insight-v1:",DAYS=30;
// [uid, 日付, 回答数, 正答数, createdAt, 回答]。回答＝[番号, 教材, 問題, 選択, 正誤, 種類, 日時]。形が正しくない記録は null にして、件数だけ数える
function compact(data,id){
  const at=data.createdAt?.toMillis?.()??0;let rows=null;
  try{rows=expand(id,data).map(h=>[h.id,h.materialId,h.questionId,h.selected,h.correct===true?1:h.correct===false?0:null,h.practiceMode||"",Number.isFinite(h.answeredAt)?h.answeredAt:at]);}catch{}
  return [data.uid,data.date,rows?.length||0,rows?.filter(r=>r[4]===1).length||0,at,rows];
}
function documents(cache){
  return Object.entries(cache?.docs||{}).map(([id,[uid,date,n,,createdAt,rows]])=>({id,data:rows?{v:2,uid,classId:cache.classId,date,createdAt,n,ids:rows.map(r=>r[0]),
    answers:rows.map(([id,materialId,questionId,selected,ok,practiceMode,answeredAt])=>({id,materialId,questionId,selected,correct:ok===null?undefined:ok===1,practiceMode,answeredAt}))}:{v:-1,uid,classId:cache.classId,date}}));
}
function sync(ctx,today){
  return root.MathPracticeClassRecords.sync({...ctx,shape:{prefix:PREFIX,compact,keepFrom:previous(today,DAYS+5)}},previous(today,DAYS-1));
}
/** 30日の記録に出てくる教材の目録と、回答のあった問題の正解。bank＝画面の目録（端末の控えを使う） */
async function catalogOf(bank,materials,cache){
  const open=new Map(materials.filter(m=>m.published).map(m=>[m.id,m.subject])),asked=new Map();
  for(const [,,,,,rows] of Object.values(cache.docs))for(const r of rows||[]){if(!asked.has(r[1]))asked.set(r[1],new Set());asked.get(r[1]).add(r[2]);}
  const list=[],known=new Map();
  await Promise.all([...asked.keys()].filter(id=>open.has(id)).map(async id=>{
    let rows;try{rows=await bank.load(open.get(id),id);}catch(e){if(e.code!=="missing-catalog-scope")throw e;return;}
    for(const q of rows)if(!known.has(q.id)&&[q.id,q.materialId,...unitOf(q)].every(nonempty)){const x={id:q.id,materialId:q.materialId,originalId:q.originalId,subject:q.subject,chapter:q.chapter,section:q.section,subunit:q.subunit,published:q.published!==false,approved:true,active:true};known.set(q.id,x);list.push(x);}
  }));
  const ids=[...new Set([...asked].flatMap(([m,s])=>[...s].filter(id=>known.get(id)?.materialId===m)))];
  for(const q of ids.length?await bank.questions(ids):[]){const a=Number(q.answer);if(known.has(q.id)&&Number.isInteger(a)&&a>=0&&a<=3)known.get(q.id).answer=a;}
  return list;
}

// ---- 教員の画面 ----
const el=(tag,props={},...kids)=>{const n=Object.assign(document.createElement(tag),props);n.append(...kids.filter(k=>k!=null&&k!==false));return n;};
const pct=x=>x.rate===null?"—":Math.round(x.rate*100)+"%（"+x.c+"/"+x.n+"問）",label=u=>u[0]+"｜"+u[3];
const STATUS={review_candidate:"復習の候補",insufficient:"まだ少ない",observed_ok:"",unpracticed:""};
/** ctx: {db, uid, classId, Timestamp, session, roster, today, live()} */
function panel(ctx){
  const note=el("p",{className:"auth-note",role:"status"}),out=el("div",{}),run=el("button",{type:"button",className:"primary-button compact",textContent:"この30日を分析する"});
  run.onclick=async()=>{
    run.disabled=true;note.textContent="学習記録を読み込み中…";
    try{
      guard(ctx.session,ctx.classId);
      const app=root.MathPracticeApp,bank=app.bank();if(!bank)throw Error("catalog");
      const {cache,stats}=await sync(ctx,ctx.today);if(!ctx.live())return;
      const catalog=await catalogOf(bank,app.materials(),cache);if(!ctx.live())return;
      draw(analyze({session:ctx.session,classId:ctx.classId,asOf:ctx.today,documents:documents(cache),roster:ctx.roster,catalog}));
      note.textContent=(stats.mode==="full"?"30日分を読み込みました":"新しい記録 "+stats.fetched+"件を読み込みました")+"（読み取り "+stats.reads+"件）。"+(stats.stored===false?"この端末には控えを残せないため、次も30日分を読み込みます。":"");
    }catch{if(ctx.live())note.textContent="分析できませんでした。担当クラスか、通信の状態を確認してください。";}
    finally{run.disabled=false;}
  };
  function draw(r){
    const names=new Map(ctx.roster.map(p=>[p.uid,p])),seen=r.classUnits.filter(u=>u.all.n).sort((a,b)=>(a.first.rate??2)-(b.first.rate??2)||b.first.n-a.first.n);
    const weak=r.learners.map(l=>({who:names.get(l.uid),units:l.units.filter(u=>u.first.status==="review_candidate").sort((a,b)=>a.first.rate-b.first.rate),picks:l.recommendations})).filter(x=>x.units.length).sort((a,b)=>(a.who?.number||0)-(b.who?.number||0));
    const s=r.stats,left=[["正解と合わない記録",s.keyMismatch],["公開が終わったなどで正解を照合できない記録",s.unverified],["形が正しくない記録",s.invalidDocument+s.invalidAnswer],["内容が食い違う同じ番号の記録",s.conflictIds]].filter(x=>x[1]);
    out.replaceChildren(
      el("p",{className:"auth-note",textContent:r.window.from+" 〜 "+r.window.to+"。数えた回答 "+s.accepted+"問。"+(left.length?"除いたもの："+left.map(x=>x[0]+" "+x[1]+"件").join("、")+"。":"")}),
      el("h5",{textContent:"単元ごとの初回正答率（低い順）"}),
      seen.length?el("div",{className:"insight-scroll"},el("table",{className:"staff-table insight-units"},el("thead",{},el("tr",{},...["単元","初回","取り組んだ人","目安"].map(t=>el("th",{textContent:t})))),
        el("tbody",{},...seen.map(u=>el("tr",{},el("td",{textContent:label(u.unit)}),el("td",{textContent:pct(u.first)}),el("td",{textContent:u.observedStudents+" / "+u.rosterSize+"人"}),el("td",{textContent:STATUS[u.first.status]})))))):el("p",{className:"empty-state",textContent:"この30日の記録がありません。"}),
      el("h5",{textContent:"生徒ごとの復習の候補"}),
      weak.length?el("ul",{className:"insight-learners"},...weak.map(x=>el("li",{},el("strong",{textContent:(x.who?.number??"")+"番 "+(x.who?.name||"（氏名未登録）")}),el("span",{textContent:"　"+x.units.slice(0,3).map(u=>{const c=x.picks.find(p=>JSON.stringify(p.unit)===JSON.stringify(u.unit))?.candidates.length||0;return label(u.unit)+" "+pct(u.first)+(c?"・まだ解いていない問題あり":"");}).join("、")})))):el("p",{className:"auth-note",textContent:"5問以上解いて70%未満の単元がある生徒はいません。"}));
  }
  return el("section",{className:"analysis-block insight-panel"},el("h4",{textContent:"つまずきの分析（この30日）"}),
    el("p",{className:"auth-note",textContent:"同じ問題は最初の回答だけを数えます。5問以上で70%未満の単元を「復習の候補」とします（目安です。成績や習熟の判定ではありません）。自動の配信はしません。"}),
    el("div",{className:"account-controls"},run),note,out);
}
const api={analyze,expand,guard,classExport,REVIEW,compact,documents,sync,catalogOf,panel,PREFIX,DAYS};
root.MathPracticeInsight=api;if(typeof module!=="undefined")module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
