"use strict";
(function(root){
const modules={"./adaptive-phase2-base.cjs":function(module,exports,require){
"use strict";
// Local prototype. All data passed to these functions must already be authorized by server Rules.
const nonempty=x=>typeof x==="string"&&x.trim().length>0;
const key=(...a)=>JSON.stringify(a);
const qid=q=>key(q.materialId,q.questionId||q.id);
const ukey=q=>JSON.stringify([q.subject,q.chapter,q.section,q.subunit]);
const family=q=>key(q.materialId,q.originalId||q.id);
const validDate=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
const TIERS=["CORE","STANDARD","RESERVE","UNCLASSIFIED"], DIFF=["basic","standard","advanced"];
function mark(ids){let h=0x811c9dc5;for(const ch of ids.join("\n"))h=Math.imul(h^ch.codePointAt(0),0x01000193);return (h>>>0).toString(16).padStart(8,"0");}
function traitIndex(questions,data){
  const groups=new Map(),result=new Map(),holds=[];
  for(const q of questions){if(!groups.has(q.materialId))groups.set(q.materialId,[]);groups.get(q.materialId).push(q.id);}
  for(const [m,raw] of groups){const ids=[...new Set(raw)].sort(),t=data?.[m];if(raw.length!==ids.length||!t||typeof t.k!=="string"||t.k.length!==ids.length||t.h!==mark(ids)||!/^[cCsSrR]+$/.test(t.k)){holds.push(m);continue}
    ids.forEach((id,i)=>{let ch=t.k[i];result.set(key(m,id),{tier:({c:"CORE",s:"STANDARD",r:"RESERVE"})[ch.toLowerCase()],sheet:ch!==ch.toLowerCase()});});
  }return {result,holds};
}
function indexCatalog(questions,releaseId){
 if(!nonempty(releaseId))throw Error("release");
 const byId=new Map(),byUnit=new Map(),byFamily=new Map(),stats={input:questions.length,eligible:0,held:0};
 for(const q of questions){
  if(!nonempty(q.id)||!nonempty(q.materialId)||![q.subject,q.chapter,q.section,q.subunit].every(nonempty))throw Error("catalog identity");
  const k=qid(q);if(byId.has(k))throw Error("duplicate catalog ID");
  // Exact released version; unclassified items are held unless explicitly enabled per request.
  const eligible=q.releaseId===releaseId&&q.published===true&&q.approved===true&&q.active===true&&q.format==="four-choice"&&DIFF.includes(q.difficulty)&&TIERS.includes(q.tier)&&nonempty(q.originalId||q.id);
  const row=Object.freeze({id:q.id,materialId:q.materialId,originalId:q.originalId||q.id,unit:ukey(q),family:family(q),tier:q.tier,difficulty:q.difficulty,eligible});
  byId.set(k,row);if(!eligible){stats.held++;continue;}stats.eligible++;
  if(!byUnit.has(row.unit))byUnit.set(row.unit,[]);byUnit.get(row.unit).push(row);
  if(!byFamily.has(row.family))byFamily.set(row.family,[]);byFamily.get(row.family).push(row);
 }
 for(const m of [byUnit,byFamily])for(const a of m.values())a.sort((a,b)=>TIERS.indexOf(a.tier)-TIERS.indexOf(b.tier)||a.id.localeCompare(b.id)||a.materialId.localeCompare(b.materialId));
 return {releaseId,byId,byUnit,byFamily,stats};
}
function auth(session,roster,learner,classId){
 if(!session||session.status!=="approved"||session.paused!==false||!roster||roster.role!=="student"||roster.status!=="approved"||roster.uid!==learner.uid||roster.classId!==classId)throw Error("DENIED");
 if(session.role==="teacher"&&Array.isArray(session.classIds)&&session.classIds.includes(classId))return;
 if(session.role==="student"&&session.uid===learner.uid&&session.classId===classId)return;
 throw Error("DENIED");
}
function recommend({session,roster,learner,classId,asOf,reportAsOf,index,releaseId,allowedUnits,history=[],historyComplete=false,due=[],pinned=[],limit=10,maxDifficulty="standard",allowUnclassified=false,allowReserve=true,allowRepeatDue=false,planningProfile=null}){
 auth(session,roster,learner,classId);
 if(!validDate(asOf)||reportAsOf!==asOf||index.releaseId!==releaseId||!Array.isArray(allowedUnits)||!allowedUnits.length||allowedUnits.some(u=>!Array.isArray(u)||u.length!==4||u.some(v=>!nonempty(v)))||!Number.isInteger(limit)||limit<1||limit>20||!DIFF.includes(maxDifficulty)||[allowUnclassified,allowReserve,allowRepeatDue,historyComplete].some(v=>typeof v!=="boolean"))throw Error("PARAM");
 if(session.role!=="teacher"&&(allowUnclassified||pinned.length||allowRepeatDue))throw Error("TEACHER_POLICY_REQUIRED");
 const recentFrom=new Date(Date.parse(asOf+"T00:00:00Z")-29*864e5).toISOString().slice(0,10);
 const scope=new Set(allowedUnits.map(x=>JSON.stringify(x))),observed=new Map();
 for(const s of learner.units||[]){if(!Array.isArray(s.unit)||s.unit.length!==4||!s.unit.every(nonempty))throw Error("report unit");const k=JSON.stringify(s.unit);if(!scope.has(k))continue;
  if(observed.has(k)||!s.first||!Number.isInteger(s.first.n)||!Number.isInteger(s.first.c)||s.first.n<0||s.first.c<0||s.first.c>s.first.n)throw Error("report counts");
  const {n,c}=s.first;observed.set(k,{n,c,rate:n?c/n:null});
 }
 const metrics=[...scope].sort().map(u=>({u,...(observed.get(u)||{n:0,c:0,rate:null})}));
 const weak=metrics.filter(m=>m.n>=5&&m.rate<.7).sort((a,b)=>a.rate-b.rate||b.n-a.n||a.u.localeCompare(b.u));
 const diagnostic=metrics.filter(m=>m.n<5).sort((a,b)=>a.n-b.n||a.u.localeCompare(b.u));
 const consolidation=metrics.filter(m=>m.n>=5&&m.rate>=.7).sort((a,b)=>a.rate-b.rate||a.u.localeCompare(b.u));
 const used=new Map(),wrongFamily=new Map();
 const seenHistory=new Map();
 for(const h of history){
  // Never accept a different learner/class, even if caller handed it in accidentally.
  if(h.uid!==learner.uid||h.classId!==classId)throw Error("HISTORY_SCOPE");
  if(h.verified!==true)continue;if(!validDate(h.date)||h.date>asOf||typeof h.correct!=="boolean"||!nonempty(h.id))throw Error("history");
  const k=qid(h),q=index.byId.get(k);if(!q)continue;
  const sig=key(k,h.date,h.correct,h.answeredAt??0);if(seenHistory.has(h.id)&&seenHistory.get(h.id)!==sig)throw Error("history conflict");seenHistory.set(h.id,sig);
  const old=used.get(k),order=key(h.date,String(h.answeredAt??0).padStart(16,"0"),h.id);
  if(!old||order>old.order)used.set(k,{date:h.date,correct:h.correct,order,q});
 }
 for(const v of used.values()){const old=wrongFamily.get(v.q.family);if(!old||v.order>old.order)wrongFamily.set(v.q.family,v);}
 const items=[],picked=new Set(),families=new Set(planningProfile?.blockedFamilies||[]),perUnit=new Map(planningProfile?.priorUnitCounts||[]),rejectedPins=[];
 const cap=planningProfile?.cap??(scope.size===1?limit:Math.max(1,Math.ceil(limit*.4)));
 const targets=planningProfile?.targets||new Map();
 function permitted(q){return q&&q.eligible&&scope.has(q.unit)&&DIFF.indexOf(q.difficulty)<=DIFF.indexOf(maxDifficulty)&&(!targets.has(q.unit)||DIFF.indexOf(q.difficulty)<=DIFF.indexOf(targets.get(q.unit)))&&(q.tier!=="RESERVE"||allowReserve)&&(q.tier!=="UNCLASSIFIED"||allowUnclassified);}
 function can(q,repeat=false,pin=false){
  if(!permitted(q)||picked.has(key(q.materialId,q.id))||families.has(q.family)||(!pin&&(perUnit.get(q.unit)||0)>=cap))return false;
  const h=used.get(key(q.materialId,q.id));return !h||(repeat&&allowRepeatDue&&h.date<asOf);
 }
 function add(q,reason){items.push({questionId:q.id,materialId:q.materialId,originalId:q.originalId,unit:JSON.parse(q.unit),tier:q.tier,difficulty:q.difficulty,reason});picked.add(key(q.materialId,q.id));families.add(q.family);perUnit.set(q.unit,(perUnit.get(q.unit)||0)+1);}
 function pick(pool,preferred,repeat=false){
  // Two passes: unopened variant before permitted repeat. Tier priority is primary within chosen learning category.
  const target=pool?.[0]&&targets.get(pool[0].unit);
  const pref=target ? DIFF.slice(0,DIFF.indexOf(target)+1).reverse() : (preferred==="basic"?["basic","standard","advanced"]:["standard","basic","advanced"]);
  for(const reuse of [false,true]){if(reuse&&!repeat)break;
    if(target){for(const d of pref)for(const t of TIERS)for(const q of pool||[]){if(q.tier===t&&q.difficulty===d&&can(q,reuse))return q;}}
    else for(const t of TIERS)for(const d of pref)for(const q of pool||[]){if(q.tier===t&&q.difficulty===d&&can(q,reuse))return q;}
  }return null;
 }
 // Pinned is a teacher request for preview, not an assignment. Never bypass eligibility, previous attempt or family constraints.
 for(const p of pinned){if(items.length>=limit)break;const q=index.byId.get(qid(p));if(can(q,false,true))add(q,"teacher_requested");else rejectedPins.push({materialId:p.materialId,questionId:p.questionId||p.id,reason:"not_eligible"});}
 // Due schedules are inputs from the existing spacing engine; no invented completion state.
 const eligibleDue=due.filter(d=>d&&d.source==="existing-spaced"&&d.uid===learner.uid&&d.classId===classId&&d.releaseId===releaseId&&validDate(d.dueDate)&&d.dueDate<=asOf&&nonempty(d.materialId)&&nonempty(d.originalId)).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||key(a.materialId,a.originalId).localeCompare(key(b.materialId,b.originalId)));
 let dueCount=0;for(const d of eligibleDue){if(items.length>=limit||dueCount>=3)break;const q=pick(index.byFamily.get(key(d.materialId,d.originalId)),"basic",true);if(q){add(q,"spaced_due");dueCount++;}}
 // Weak family candidates first, from the same authorized unit; the reason is a recent wrong answer, not a diagnosis.
 const limits=planningProfile?.quotas||{weak:4,diagnostic:2,consolidation:2};
 let weakCount=0;const wrong=[...wrongFamily.values()].filter(x=>!x.correct&&x.date>=recentFrom&&weak.some(m=>m.u===x.q.unit)).sort((a,b)=>b.order.localeCompare(a.order)||a.q.family.localeCompare(b.q.family));
 for(const v of wrong){if(items.length>=limit||weakCount>=limits.weak)break;const q=pick((index.byFamily.get(v.q.family)||[]).filter(q=>q.unit===v.q.unit),"basic");if(q){add(q,"weak_family_variant");weakCount++;}}
 function rounds(list,quota,reason,difficulty){let n=0;while(items.length<limit&&n<quota){let progress=false;for(const m of list){if(items.length>=limit||n>=quota)break;const q=pick(index.byUnit.get(m.u),difficulty);if(q){add(q,reason);n++;progress=true;}}if(!progress)break;}return n;}
 weakCount+=rounds(weak,limits.weak-weakCount,"weak_unit","basic");
 rounds(diagnostic,limits.diagnostic,"diagnostic","basic");
 rounds(consolidation,limits.consolidation,"consolidation","standard");
 // Fill within scope only; never invent candidates or recycle the same family just to hit count.
 rounds([...weak,...diagnostic,...consolidation],limit,"scope_reinforcement","basic");
 return {releaseId,classId,uid:learner.uid,date:asOf,requested:limit,items,shortage:limit-items.length,rejectedPins,historyCoverage:historyComplete?"provided_complete":"provided_window",policy:{minObservations:5,targetRate:.7,teacherReviewRequired:true,automaticAssignment:false,perUnitCap:cap},reasonCounts:items.reduce((a,x)=>(a[x.reason]=(a[x.reason]||0)+1,a),{})};
}
module.exports={mark,traitIndex,indexCatalog,recommend};

},
"./phase2.cjs":function(module,exports,require){
"use strict";
const {recommend}=require("./adaptive-phase2-base.cjs");
const DIFF=["basic","standard","advanced"];
const key=(...x)=>JSON.stringify(x),qid=q=>key(q.materialId,q.questionId||q.id),validDate=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
const shift=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*864e5).toISOString().slice(0,10);
const REVIEW=new Set(["retry","spaced","weak","freeRetry","weeklyRetry"]);
const MODES=new Set(["normal","retry","spaced","weak","freeRetry","weeklyRetry","weekly","review5","daily5","challenge10","unitTest","exam","mission"]);
function ensure(ok,msg){if(!ok)throw Error(msg)}
function auth(i){
 const {session:s,roster:r,learner:l,classId:c}=i;
 ensure(s&&l&&r&&s.status==="approved"&&s.paused===false&&r.role==="student"&&r.status==="approved"&&r.uid===l.uid&&r.classId===c,"DENIED");
 ensure(s.role==="teacher"&&Array.isArray(s.classIds)&&s.classIds.includes(c)||s.role==="student"&&s.uid===l.uid&&s.classId===c,"DENIED");
 ensure(validDate(i.asOf)&&i.reportAsOf===i.asOf&&i.index?.releaseId===i.releaseId&&Array.isArray(i.allowedUnits)&&i.allowedUnits.length&&i.allowedUnits.every(u=>Array.isArray(u)&&u.length===4&&u.every(v=>typeof v==="string"&&v.trim()))&&Number.isInteger(i.limit??10)&&(i.limit??10)>=1&&(i.limit??10)<=20&&DIFF.includes(i.maxDifficulty??"standard"),"PARAM");
 ensure([i.allowReserve??true,i.allowUnclassified??false,i.historyComplete??false].every(v=>typeof v==="boolean"),"PARAM");
 if(s.role!=="teacher")ensure(!i.allowUnclassified&&!(i.pinned||[]).length&&i.maxDifficulty!=="advanced","TEACHER_POLICY_REQUIRED");
}
function profiles(i){
 auth(i);
 const scope=new Set(i.allowedUnits.map(u=>JSON.stringify(u))),report=new Map(),counts=new Map(),seen=new Map(),start=shift(i.asOf,-29),rows=[];
 for(const u of i.learner.units||[]){const uk=JSON.stringify(u.unit);if(!scope.has(uk))continue;const o=u.first;ensure(o&&Number.isInteger(o.n)&&Number.isInteger(o.c)&&o.n>=0&&o.c>=0&&o.c<=o.n&&!report.has(uk),"report counts");report.set(uk,o);}
 for(const h of i.history||[]){
  ensure(h.uid===i.learner.uid&&h.classId===i.classId,"HISTORY_SCOPE");
  if(h.verified!==true)continue;ensure(validDate(h.date)&&h.date<=i.asOf&&typeof h.correct==="boolean"&&typeof h.id==="string"&&h.id.length>0,"history");
  const k=qid(h),q=i.index.byId.get(k),mode=h.practiceMode||"normal",sig=key(k,h.date,h.correct,h.answeredAt??0,mode);
  if(seen.has(h.id)){ensure(seen.get(h.id)===sig,"history conflict");continue;}seen.set(h.id,sig);
  if(!q||!scope.has(q.unit)||!q.eligible||h.date<start||!MODES.has(mode))continue;
  rows.push({h,q,mode,time:Number.isFinite(h.answeredAt)?h.answeredAt:Date.parse(h.date+"T00:00:00Z")});
 }
 rows.sort((a,b)=>a.time-b.time||a.h.id.localeCompare(b.h.id));
 // One observation per family and difficulty in selected 30-day window. First review-only consumes that family slot, but not evidence.
 const observed=new Set(),recent=new Map();
 for(const {h,q,mode,time} of rows){
  const k=key(q.unit,q.family,q.difficulty);
  if(!observed.has(k)){observed.add(k);if(!REVIEW.has(mode)){
   const group=counts.get(q.unit)||Object.fromEntries(DIFF.map(d=>[d,{n:0,c:0}]));group[q.difficulty].n++;group[q.difficulty].c+=Number(h.correct);counts.set(q.unit,group);
  }}
  if(!REVIEW.has(mode)){if(!recent.has(q.unit))recent.set(q.unit,new Map());recent.get(q.unit).set(q.family,{correct:h.correct,time,id:h.id});}
 }
 const out=[];for(const u of [...scope].sort()){
  const all=report.get(u)||{n:0,c:0},ratio=all.n?all.c/all.n:null,levels=counts.get(u)||Object.fromEntries(DIFF.map(d=>[d,{n:0,c:0}]));
  const ready=(d,n,rate)=>levels[d].n>=n&&levels[d].c/levels[d].n>=rate;
  const last=[...(recent.get(u)?.values()||[])].sort((a,b)=>b.time-a.time||b.id.localeCompare(a.id)).slice(0,3);
  const caution=last.length===3&&last.filter(h=>!h.correct).length>=2;
  let target="basic",reason="foundation_or_insufficient";
  if(all.n>=5&&ratio>=.7&&!caution&&(ready("basic",8,.8)||ready("standard",8,.8))){target="standard";reason="consistent_foundation";}
  if(all.n>=5&&ratio>=.8&&!caution&&ready("standard",10,.85)&&i.maxDifficulty==="advanced"){target="advanced";reason="consistent_standard";}
  if(caution){target="basic";reason="recent_distinct_family_errors";}
  if(DIFF.indexOf(target)>DIFF.indexOf(i.maxDifficulty??"standard")){target=i.maxDifficulty??"standard";reason="teacher_ceiling";}
  const advisoryDays=target==="basic"?1:target==="standard"?3:6;
  out.push({unit:JSON.parse(u),observations:all.n,rate:ratio,levels,target,reason,caution,advisoryCheckDate:shift(i.asOf,advisoryDays),advisoryDays});
 }return out;
}
// Pure mirror of current app.reviewQueues: earliest unfinished 1/3/6 step, two variants or available pool.
// Receives the existing LS.spaced(...) state and the same ordered, already-authorized available questions.
function deriveExistingQueue({available,spacedState,asOf,uid,classId,releaseId}){
 ensure(validDate(asOf)&&spacedState instanceof Map&&Array.isArray(available),"queue inputs");
 const groups=new Map(),ids=new Set();
 for(const q of available){ensure(typeof q.id==="string"&&typeof q.materialId==="string"&&!ids.has(q.id),"question metadata");ids.add(q.id);const f=q.materialId+"|"+(q.originalId||q.id);if(!groups.has(f))groups.set(f,[]);groups.get(f).push(q);}
 const pending=[],used=new Set();
 for(const [f,state] of spacedState){
  if(!state.first)continue;ensure(validDate(state.first)&&state.first<=asOf,"queue date");const pool=groups.get(f)||[];
  const days=Math.floor((Date.parse(asOf)-Date.parse(state.first))/864e5);
  for(const step of [1,3,6]){
   if(days<step)continue;const tag=f+"|"+state.first+"|"+step,done=state.done[tag]||new Set();ensure(done instanceof Set,"queue completion");
   const preferred=pool.filter(q=>q.kind==="類題"),eligible=preferred.length?preferred:pool,target=Math.min(2,eligible.length);
   if(done.size>=target)continue;
   const candidates=eligible.filter(q=>!done.has(q.id)&&!used.has(q.id)).slice(0,target-done.size);
   for(const q of candidates)used.add(q.id);
   pending.push({family: f,first:state.first,step,dueDate:shift(state.first,step),reviewKey:tag,remaining:target-done.size,questions:candidates.map(q=>({materialId:q.materialId,questionId:q.id}))});
   break;
  }
 }
 return {uid,classId,releaseId,asOf,source:"existing-spaced",groups:pending};
}
function recommendV2(input){
 auth(input);const i={...input,limit:input.limit??10,maxDifficulty:input.maxDifficulty??"standard"};
 // All profiles are suggestions, never an XP unlock or change to underlying weak/spaced state.
 const p=profiles(i),targets=new Map(p.map(x=>[JSON.stringify(x.unit),x.target])),scope=new Set(targets.keys());
 const cap=scope.size===1?i.limit:Math.max(1,Math.ceil(i.limit*.4));
 const scheduled=[],blockedFamilies=new Set(),priorUnitCounts=new Map(),held=[],deferred={capacity:0,unitCap:0};
 const queue=i.existingQueue;
 if(queue){
  ensure(queue.source==="existing-spaced"&&queue.uid===i.learner.uid&&queue.classId===i.classId&&queue.releaseId===i.releaseId&&queue.asOf===i.asOf&&Array.isArray(queue.groups),"QUEUE_SCOPE");
  // Earliest due group first. Group is atomic; use only exact IDs/tags from the existing queue.
  const groups=[...queue.groups].sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.reviewKey.localeCompare(b.reviewKey));
  for(const g of groups){
   if(!validDate(g.first)||!validDate(g.dueDate)||![1,3,6].includes(g.step)||shift(g.first,g.step)!==g.dueDate||g.dueDate>i.asOf||!Array.isArray(g.questions)||!Number.isInteger(g.remaining)||g.remaining<1||g.remaining>2||g.questions.length!==g.remaining){held.push({reviewKey:g.reviewKey,reason:"incomplete_or_invalid_group"});continue;}
   const qs=g.questions.map(x=>i.index.byId.get(qid(x)));
   const f=qs[0]?.family;const keyIds=new Set(qs.filter(Boolean).map(q=>key(q.materialId,q.id)));
   const valid=qs.length===keyIds.size&&qs.every(q=>q?.eligible&&scope.has(q.unit)&&q.family===f&&q.materialId+"|"+q.originalId===g.family&&g.reviewKey===g.family+"|"+g.first+"|"+g.step&&DIFF.indexOf(q.difficulty)<=DIFF.indexOf(i.maxDifficulty)&&(q.tier!=="RESERVE"||i.allowReserve!==false)&&(q.tier!=="UNCLASSIFIED"||i.allowUnclassified===true));
   if(!valid||blockedFamilies.has(f)){
    let reason=blockedFamilies.has(f)?"duplicate_group":qs.some(q=>!q?.eligible)?"catalog_ineligible":qs.some(q=>!scope.has(q.unit))?"outside_teacher_scope":qs.some(q=>DIFF.indexOf(q.difficulty)>DIFF.indexOf(i.maxDifficulty))?"teacher_difficulty_ceiling":qs.some(q=>q.tier==="RESERVE"&&i.allowReserve===false||q.tier==="UNCLASSIFIED"&&i.allowUnclassified!==true)?"tier_disabled":"identity_or_tag";
    held.push({reviewKey:g.reviewKey,reason});continue;
   }
   if(scheduled.length+qs.length>Math.min(3,i.limit)){deferred.capacity++;continue;}
   const tmp=new Map(priorUnitCounts);for(const q of qs)tmp.set(q.unit,(tmp.get(q.unit)||0)+1);
   if([...tmp.values()].some(n=>n>cap)){deferred.unitCap++;continue;}
   blockedFamilies.add(f);for(const q of qs){scheduled.push({materialId:q.materialId,questionId:q.id,originalId:q.originalId,unit:JSON.parse(q.unit),difficulty:q.difficulty,tier:q.tier,reviewKey:g.reviewKey,dueDate:g.dueDate,reason:"existing_spaced_exact",launch:"existing_spaced_flow"});priorUnitCounts.set(q.unit,(priorUnitCounts.get(q.unit)||0)+1);}
  }
 }
 const remaining=i.limit-scheduled.length;
 const weak=p.filter(x=>x.observations>=5&&x.rate<.7).length,unknown=p.filter(x=>x.observations<5).length;
 const quotas={weak:Math.min(remaining,Math.ceil(remaining*(weak/scope.size>=.5?.6:.4))),diagnostic:Math.min(remaining,Math.ceil(remaining*(unknown/scope.size>=.5?.5:.2))),consolidation:Math.min(remaining,Math.ceil(remaining*.2))};
 // Exact queue never passed to Phase 1 family-selection path.
 const plan=recommend({...i,limit:Math.max(1,remaining),due:[],allowRepeatDue:false,planningProfile:{blockedFamilies:[...blockedFamilies],priorUnitCounts:[...priorUnitCounts],targets,cap,quotas}});
 const adaptive=remaining?plan.items:[];
 return {releaseId:i.releaseId,classId:i.classId,uid:i.learner.uid,date:i.asOf,requested:i.limit,scheduled,adaptive,shortage:i.limit-scheduled.length-adaptive.length,profiles:p,heldScheduled:held,deferredScheduled:deferred,queueState:queue?"provided":"not_available",policy:{...plan.policy,automaticAssignment:false,scheduleMutation:false,quotas,advisoryOnly:true},rejectedPins:plan.rejectedPins};
}
module.exports={profiles,deriveExistingQueue,recommendV2};

},
"./integration.cjs":function(module,exports,require){
"use strict";
// Offline integration contract. No Firebase SDK, network, persistent storage or writes.
// Trusted host must enforce actual auth/Rules and attest revision/content coverage.
const {recommendV2}=require("./phase2.cjs");
const key=(m,q)=>JSON.stringify([m,q]);
const unitKey=u=>JSON.stringify(u);
const signature=s=>JSON.stringify([s.epoch,s.revision,s.uid,s.classId,s.releaseId,s.today]);
const must=(v,message)=>{if(!v)throw Error(message)};
function validate(s){
 must(s&&s.enabled===true&&s.cloudReady===true&&s.practiceIdle===true&&s.preview===false&&s.role==="student"&&s.approved===true&&s.paused===false&&s.eligibleClass===true,"DISABLED_OR_DENIED");
 must(typeof s.epoch==="string"&&s.epoch&&Number.isSafeInteger(s.revision)&&s.revision>=0&&typeof s.uid==="string"&&s.uid&&typeof s.classId==="string"&&s.classId,"SESSION");
 must(s.releaseVerified===true&&s.catalogComplete===true&&s.historyComplete===true&&s.reportVerified===true&&s.policyVerified===true&&s.queueComplete===true,"INCOMPLETE_OR_UNVERIFIED");
 must(s.index?.releaseId===s.releaseId&&s.report?.uid===s.uid&&s.reportAsOf===s.today&&s.queue?.uid===s.uid&&s.queue.classId===s.classId&&s.queue.releaseId===s.releaseId&&s.queue.asOf===s.today&&s.queue.source==="existing-spaced","STALE_OR_SCOPE");
 must(Array.isArray(s.history)&&Array.isArray(s.allowedUnits)&&s.allowedUnits.length&&["basic","standard"].includes(s.maxDifficulty)&&typeof s.allowReserve==="boolean"&&s.liveRows instanceof Map&&s.queue?.groups instanceof Array,"CONTRACT");
 must(s.history.every(h=>h.uid===s.uid&&h.classId===s.classId&&h.verified===true&&!h.pending&&!h.localTime),"HISTORY_SCOPE");
}
function createBridge({snapshot,startExisting}){
 must(typeof snapshot==="function"&&typeof startExisting==="function","HOST");
 let current=null,busy=false,generation=0;
 function clear(){current=null;generation++}
 function prepare({units,limit=10}={}){
  must(!busy,"BUSY");clear();
  const s=snapshot();validate(s);
  const scope=new Set(s.allowedUnits.map(unitKey)),selected=units??s.allowedUnits;
  must(Array.isArray(selected)&&selected.length&&selected.every(u=>scope.has(unitKey(u)))&&[5,10,15].includes(limit),"SCOPE_OR_LIMIT");
  const plan=recommendV2({session:{role:"student",status:"approved",paused:false,uid:s.uid,classId:s.classId},roster:{role:"student",status:"approved",uid:s.uid,classId:s.classId},learner:s.report,classId:s.classId,asOf:s.today,reportAsOf:s.reportAsOf,index:s.index,releaseId:s.releaseId,allowedUnits:selected,history:s.history,historyComplete:true,existingQueue:s.queue,limit,maxDifficulty:s.maxDifficulty,allowReserve:s.allowReserve});
  const token=Object.freeze({});current={token,plan,signature:signature(s)};
  // UI receives only reason, unit, difficulty, counts, not IDs, tags or answer keys.
  const view=rows=>rows.map(r=>({unit:r.unit.slice(),difficulty:r.difficulty,reason:r.reason}));
  return {token,scheduled:view(plan.scheduled),adaptive:view(plan.adaptive),shortage:plan.shortage,requested:plan.requested};
 }
 async function launch(token,lane){
  must(!busy,"BUSY");must(current&&current.token===token,"STALE_PLAN");
  must(lane==="scheduled"||lane==="adaptive","LANE");
  const p=current; const s=snapshot();validate(s);
  must(signature(s)===p.signature,"STALE_PLAN");
  const items=p.plan[lane];must(items.length>0,"EMPTY_LANE");
  const mode=lane==="scheduled"?"spaced":"normal",tags=new Map(),rows=[];
  // Exact tag and full current group are mandatory. No fabricated review key.
  if(mode==="spaced"){
   const byTag=new Map();for(const it of items){if(!byTag.has(it.reviewKey))byTag.set(it.reviewKey,[]);byTag.get(it.reviewKey).push(key(it.materialId,it.questionId))}
   for(const [tag,ids] of byTag){const groups=s.queue.groups.filter(g=>g.reviewKey===tag);must(groups.length===1&&groups[0].remaining===ids.length&&groups[0].questions.length===ids.length&&groups[0].questions.every(q=>ids.includes(key(q.materialId,q.questionId))),"QUEUE_CHANGED")}
  }
  for(const it of items){const r=s.liveRows.get(key(it.materialId,it.questionId)),q=s.index.byId.get(key(it.materialId,it.questionId));
   must(r&&q?.eligible&&r.published===true&&r.id===it.questionId&&r.materialId===it.materialId&&unitKey([r.subject,r.chapter,r.section,r.subunit])===unitKey(it.unit),"CATALOG_CHANGED");
   // Pass metadata only to host. Actual bodies resolved by existing startReview/bank.
   rows.push({id:r.id,materialId:r.materialId,subunit:r.subunit});
   if(mode==="spaced")tags.set(r.id,it.reviewKey);
  }
  busy=true;clear();const runGeneration=generation; // single-use; after either lane must reprepare with fresh data
  const stillCurrent=()=>{try{const t=snapshot();validate(t);return generation===runGeneration&&signature(t)===p.signature}catch{return false}};
  try{
   must(stillCurrent(),"STALE_PLAN");
   // Host MUST call guard again AFTER asynchronous bank.questions and BEFORE view changes.
   const ok=await startExisting({rows,mode,tags,stillCurrent});
   return ok===true;
  }finally{busy=false}
 }
 return Object.freeze({prepare,launch,clear});
}
module.exports={createBridge,validate};

},
"./daily-session.cjs":function(module,exports,require){
"use strict";
// One plan per learner/day. The plan itself (which questions) can be saved by the host and restored after a reload.
// What was answered is never saved here: it is read back from the learner's own verified history.
const {validate}=require("./integration.cjs"),{recommendV2}=require("./phase2.cjs");
const key=(m,q)=>JSON.stringify([m,q]),unitKey=u=>JSON.stringify(u);
const must=(v,msg)=>{if(!v)throw Error(msg)};
const scopeSig=s=>JSON.stringify([s.epoch,s.uid,s.classId,s.releaseId,s.today,s.maxDifficulty,s.allowReserve,s.allowedUnits.map(unitKey).sort()]);
// Everything of the scope except the sign-in session, which changes at every reload.
const metaOf=s=>({uid:s.uid,classId:s.classId,releaseId:s.releaseId,today:s.today,maxDifficulty:s.maxDifficulty,allowReserve:s.allowReserve,units:s.allowedUnits.map(unitKey).sort()});
function createDailySession({snapshot,startExisting}){
 let state=null,loading=false,active=null,generation=0;
 const snap=(idle=true)=>{const s=snapshot();must(s,"UNAVAILABLE");validate(idle?s:{...s,practiceIdle:true});return s};
 const scopeMatches=s=>state&&state.scope===scopeSig(s);
 function clear(){generation++;state=null;active=null}
 function status(){
  if(!state)return null;
  const count=state.done.size,remaining=state.items.filter(x=>!state.done.has(key(x.materialId,x.questionId)));
  return {goal:state.goal,planned:state.items.length,completed:count,correct:state.correct,shortage:state.goal-state.items.length,scheduled:remaining.filter(x=>x.lane==="scheduled").length,adaptive:remaining.filter(x=>x.lane==="adaptive").length,busy:loading||!!active,finished:!remaining.length};
 }
 function prepare({units,limit=10}={}){
  must(!loading&&!active,"BUSY");
  const s=snap(),scope=scopeSig(s);
  if(state){must(state.scope===scope,"STALE_SCOPE");return status()}
  const allowed=new Set(s.allowedUnits.map(unitKey)),chosen=units??s.allowedUnits;
  must([5,10,15].includes(limit)&&Array.isArray(chosen)&&chosen.length&&chosen.every(u=>allowed.has(unitKey(u))),"SCOPE_OR_LIMIT");
  const p=recommendV2({session:{role:"student",status:"approved",paused:false,uid:s.uid,classId:s.classId},roster:{role:"student",status:"approved",uid:s.uid,classId:s.classId},learner:s.report,classId:s.classId,asOf:s.today,reportAsOf:s.reportAsOf,index:s.index,releaseId:s.releaseId,allowedUnits:chosen,history:s.history,historyComplete:true,existingQueue:s.queue,limit,maxDifficulty:s.maxDifficulty,allowReserve:s.allowReserve});
  const items=[...p.scheduled.map(q=>({...q,lane:"scheduled"})),...p.adaptive.map(q=>({...q,lane:"adaptive"}))];
  must(items.length<=limit&&new Set(items.map(q=>key(q.materialId,q.questionId))).size===items.length,"PLAN_INVALID");
  state={scope,meta:metaOf(s),goal:limit,items,done:new Map(),answerIds:new Set(),correct:0};
  return status();
 }
 /** What the host may keep on the device: IDs only. No answers, no question text. */
 function save(){return state?JSON.parse(JSON.stringify({v:1,...state.meta,goal:state.goal,items:state.items.map(({materialId,questionId,unit,difficulty,tier,lane,reviewKey})=>({materialId,questionId,unit,difficulty,tier,lane,...(lane==="scheduled"?{reviewKey}:{})}))})):null}
 /** Marks the items that the verified history of today already holds (answered before a reload, or on another device). */
 function reconcile(s,st){
  for(const it of st.items){
   const k=key(it.materialId,it.questionId);if(st.done.has(k))continue;
   const h=s.history.find(h=>h.date===s.today&&key(h.materialId,h.questionId)===k&&(it.lane==="scheduled"?h.practiceMode==="spaced":true)&&!st.answerIds.has(h.id));
   if(h){st.done.set(k,h.id);st.answerIds.add(h.id);st.correct+=Number(h.correct);}
  }
 }
 function restore(saved){
  must(!loading&&!active&&!state,"BUSY");
  const s=snap(),m=metaOf(s),units=new Set(s.allowedUnits.map(unitKey)),order=["basic","standard","advanced"];
  must(saved&&saved.v===1&&Object.keys(m).every(k=>JSON.stringify(saved[k])===JSON.stringify(m[k])),"STALE_SCOPE");
  const items=saved.items;
  must([5,10,15].includes(saved.goal)&&Array.isArray(items)&&items.length&&items.length<=saved.goal&&items.every(it=>it&&["scheduled","adaptive"].includes(it.lane)&&typeof it.materialId==="string"&&typeof it.questionId==="string"&&Array.isArray(it.unit)&&units.has(unitKey(it.unit))&&order.indexOf(it.difficulty)<=order.indexOf(s.maxDifficulty)&&(it.lane==="adaptive"||typeof it.reviewKey==="string"&&it.reviewKey))&&new Set(items.map(it=>key(it.materialId,it.questionId))).size===items.length,"PLAN_INVALID");
  const st={scope:scopeSig(s),meta:m,goal:saved.goal,items:JSON.parse(JSON.stringify(items)),done:new Map(),answerIds:new Set(),correct:0};
  reconcile(s,st);state=st;return status();
 }
 /** After QUEUE_CHANGED / HISTORY_CHANGED / CATALOG_CHANGED: keeps what was answered, drops what can no longer be asked. */
 function repair(){
  must(!loading&&!active&&state,"BUSY_OR_NO_PLAN");
  const s=snap();must(scopeMatches(s),"STALE_SCOPE");reconcile(s,state);
  const used=new Set(s.history.map(h=>key(h.materialId,h.questionId))),open=it=>!state.done.has(key(it.materialId,it.questionId));
  const whole=tag=>{const ids=state.items.filter(it=>it.lane==="scheduled"&&it.reviewKey===tag&&open(it)).map(it=>key(it.materialId,it.questionId)),g=s.queue.groups.filter(g=>g.reviewKey===tag);return g.length===1&&g[0].questions.length===ids.length&&g[0].questions.every(q=>ids.includes(key(q.materialId,q.questionId)))};
  const tags=new Map(state.items.filter(it=>it.lane==="scheduled").map(it=>[it.reviewKey,whole(it.reviewKey)]));
  state.items=state.items.filter(it=>!open(it)||validItem(s,it)&&(it.lane==="scheduled"?tags.get(it.reviewKey):!used.has(key(it.materialId,it.questionId))));
  return status();
 }
 function validItem(s,it){
  const k=key(it.materialId,it.questionId),r=s.liveRows.get(k),q=s.index.byId.get(k);
  return r?.published===true&&q?.eligible&&r.id===it.questionId&&r.materialId===it.materialId&&unitKey([r.subject,r.chapter,r.section,r.subunit])===unitKey(it.unit)&&q.difficulty===it.difficulty&&q.tier===it.tier;
 }
 async function launch(){
  must(!loading&&!active&&state,"BUSY_OR_NO_PLAN");
  const s=snap();must(scopeMatches(s),"STALE_SCOPE");
  const todo=state.items.filter(it=>!state.done.has(key(it.materialId,it.questionId)));
  if(!todo.length)return false;
  const lane=todo[0].lane,items=todo.filter(it=>it.lane===lane),mode=lane==="scheduled"?"spaced":"normal";
  must(items.length<=state.goal-state.done.size&&items.every(it=>validItem(s,it)),"CATALOG_CHANGED");
  // Revalidate against current exact remaining groups, including a partially answered group.
  if(mode==="spaced"){
   const groups=new Map();for(const it of items){if(!groups.has(it.reviewKey))groups.set(it.reviewKey,[]);groups.get(it.reviewKey).push(key(it.materialId,it.questionId))}
   for(const [tag,ids] of groups){const found=s.queue.groups.filter(g=>g.reviewKey===tag);must(found.length===1&&found[0].remaining===ids.length&&found[0].questions.length===ids.length&&found[0].questions.every(q=>ids.includes(key(q.materialId,q.questionId))),"QUEUE_CHANGED")}
  }else{
   // Never silently repeat a question that became attempted on another device.
   const used=new Set(s.history.map(h=>key(h.materialId,h.questionId)));
   must(items.every(it=>!used.has(key(it.materialId,it.questionId))),"HISTORY_CHANGED");
  }
  const tags=new Map(),rows=items.map(it=>{if(mode==="spaced")tags.set(it.questionId,it.reviewKey);return {id:it.questionId,materialId:it.materialId,subunit:it.unit[3]}});
  const g=generation,revision=s.revision,owner=state;
  const stillCurrent=()=>{try{const t=snap();return generation===g&&state===owner&&scopeMatches(t)&&t.revision===revision}catch{return false}};
  loading=true;
  try{
   const ok=await startExisting({rows,mode,tags,stillCurrent,onStarted:()=>{must(stillCurrent(),"STALE_PLAN");active={mode,items,offset:0};}});
   if(ok!==true||generation!==g){active=null;return false}
   must(active,"HOST_DID_NOT_COMMIT");return true;
  }catch(e){active=null;throw e}finally{loading=false}
 }
 function canAnswer(q,attemptId=null){
  if(!active||!state)return false;
  try{
   // Host supplies policy and verified committed history; pending rows are not evidence.
   const s=snap(false);if(!scopeMatches(s))return false;
   const k=key(q.materialId,q.id),prior=state.done.get(k);
   if(prior)return attemptId===prior&&active.items.some(it=>key(it.materialId,it.questionId)===k);
   const next=active.items[active.offset];
   return !!next&&state.done.size<state.goal&&key(next.materialId,next.questionId)===k&&validItem(s,next);
  }catch{return false}
 }
 function accepted(record){
  if(!active||!state)return false;
  const k=key(record.materialId,record.questionId),next=active.items[active.offset];
  if(state.answerIds.has(record.id)||state.done.has(k))return false;
  must(next&&key(next.materialId,next.questionId)===k&&record.practiceMode===active.mode&&typeof record.correct==="boolean"&&typeof record.id==="string"&&record.id&&state.done.size<state.goal,"ANSWER_CONTRACT");
  if(active.mode==="spaced")must(record.reviewKey===next.reviewKey,"ANSWER_TAG");
  else must(!record.reviewKey,"ANSWER_TAG");
  state.done.set(k,record.id);state.answerIds.add(record.id);state.correct+=Number(record.correct);active.offset++;return true;
 }
 function leave(){active=null;generation++}
 return Object.freeze({prepare,status,launch,canAnswer,accepted,save,restore,repair,leave,clear,isActive:()=>!!active});
}
module.exports={createDailySession};

}};const cache=Object.create(null);function load(id){if(!Object.hasOwn(modules,id))throw Error("Module unavailable");if(!cache[id]){const m={exports:{}};cache[id]=m;modules[id](m,m.exports,load)}return cache[id].exports;}
root.QuantumAdaptiveBridge=Object.freeze({createBridge:load("./integration.cjs").createBridge,createDailySession:load("./daily-session.cjs").createDailySession,indexCatalog:load("./adaptive-phase2-base.cjs").indexCatalog,deriveExistingQueue:load("./phase2.cjs").deriveExistingQueue});
})(globalThis);
