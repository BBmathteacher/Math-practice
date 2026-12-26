// Group first-answer statistics. One earliest event per student/material/question (not one per session).
// Retried/review-only first observations are excluded rather than being called an unseen first attempt.
(function(root) {
  "use strict";
  const reviewModes = new Set(["freeRetry", "weeklyRetry", "retry", "spaced", "weak"]);
  // 共通テスト型の回答欄（種別に「・回答欄」）は、当てずっぽうの正解が起きにくく4択と比べられないので、初回正答率に入れない。
  const apart = a => reviewModes.has(a.practiceMode) || String(a.kind || "").endsWith("・回答欄");
  const key = (...parts) => JSON.stringify(parts);
  function make(classId) { return {version:1,classId,cursor:0,first:{},complete:false}; }
  function add(state, documentId, data, studentKey = uid => uid) {
    if (!data || data.classId !== state.classId || !data.uid || !/^\d{4}-\d{2}-\d{2}$/.test(data.date||"")) return;
    const created = data.createdAt?.toMillis?.() ?? (typeof data.createdAt==="number"?data.createdAt:0);
    if (!Number.isFinite(created)) return;
    const answers = data.v===2 && Array.isArray(data.answers) ? data.answers : [{...data,id:documentId}];
    const who = studentKey(data.uid);
    for (const a of answers) {
      if (!a.id || !a.materialId || !a.questionId || typeof a.correct !== "boolean") continue;
      const at = Number.isFinite(a.answeredAt) ? a.answeredAt : created;
      const k = key(who,a.materialId,a.questionId), id=String(a.id), old = state.first[k];
      if (old && (old[0]<at || (old[0]===at && old[1]<=id))) continue;
      // Store neither email, answer text, selected answer, nor student name. Keep only the minimum needed
      // to replace a first answer when an older offline answer arrives later.
      state.first[k] = [at,id,data.date.slice(0,7),a.subject||"",a.chapter||"",a.section||"",a.subunit||"",a.problemNumber||"",Number(a.correct),Number(apart(a))];
    }
    state.cursor=Math.max(state.cursor,created);
  }
  function report(state) {
    const questions=new Map(), units=new Map(), months=new Map();
    let n=0,ok=0,excluded=0;
    const bump=(map,k,fields,c)=>{const v=map.get(k)||{...fields,n:0,correct:0};v.n++;v.correct+=c;map.set(k,v);};
    for (const [k,v] of Object.entries(state.first)) {
      const [,materialId,questionId]=JSON.parse(k);
      const [,,month,subject,chapter,section,subunit,problemNumber,c,skip]=v;
      if (skip) {excluded++;continue;}
      const scope={materialId,subject,chapter,section,subunit};
      bump(questions,key(materialId,questionId),{...scope,questionId,problemNumber},c);
      bump(units,key(materialId,subject,chapter,section,subunit),scope,c);
      bump(months,key(month,materialId,subject,chapter,section,subunit),{month,...scope},c);
      n++;ok+=c;
    }
    const rows = map => [...map.values()].sort((a,b)=>a.n-b.n||JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return {schemaVersion:1,classId:state.classId,complete:state.complete,throughCommitMillis:state.cursor,
      definition:"first-recorded-answer-per-student-material-question; review-only-first-excluded",n,correct:ok,excluded,
      questions:rows(questions),units:rows(units),months:rows(months)};
  }
  // Individual statistics use recorded answer IDs for idempotency and chronological order, including offline arrivals.
  // Versions are separate when supplied; legacy records contain no version and cannot distinguish reused IDs.
  function individual() { return {answers:new Map()}; }
  function addIndividual(state, documentId, data) {
    const list=data.v===2&&Array.isArray(data.answers)?data.answers:[{...data,id:documentId}];
    const created=data.createdAt?.toMillis?.()??Number(data.createdAt||0);
    for(const a of list) {
      if(!a.id || !a.materialId || !a.questionId || typeof a.correct!=="boolean") continue;
      const at=Number.isFinite(a.answeredAt)?a.answeredAt:created;
      if(!Number.isFinite(at)) continue;
      const id=String(a.id);
      state.answers.set(id,{id,at,key:key(a.materialId,a.questionId,a.questionVersion??a.contentVersion??""),correct:a.correct,review:apart(a)});
    }
  }
  function individualReport(state) {
    let total=0,correct=0,first=0,firstCorrect=0,wrong=0,recovered=0;
    const questions=new Map();
    for(const a of [...state.answers.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))) {
      total++;correct+=Number(a.correct);
      if(!questions.has(a.key)) {
        questions.set(a.key,{eligible:!a.review,wrong:!a.correct,recovered:false});
        if(!a.review){first++;firstCorrect+=Number(a.correct);wrong+=Number(!a.correct);}
      } else {
        const q=questions.get(a.key);
        if(q.eligible&&q.wrong&&a.correct&&!q.recovered){q.recovered=true;recovered++;}
      }
    }
    return {total,correct,first,firstCorrect,wrong,recovered};
  }
  const api={make,add,report,individual,addIndividual,individualReport};
  root.MathPracticeFirstAccuracy=api;
  if(typeof module!=="undefined") module.exports=api;
})(globalThis);
