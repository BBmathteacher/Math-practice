/* Proposed atomic aggregate writer. Not enabled until rules and migration are verified. */
(function(root){
"use strict";
async function saveAttempt(db,id,h){
 if(!h.uid||!id||typeof h.correct!=="boolean"||!/^\d{4}-\d{2}-\d{2}$/.test(h.date))throw new Error("Invalid attempt");
 const attempt=db.collection("mathPracticeAttempts").doc(id);
 const base=db.collection("mathPracticeAggregates").doc(h.uid);
 const unit=JSON.stringify([h.subject||"",h.chapter||"",h.section||"",h.subunit||""]);
 const refs=[base,base.collection("days").doc(h.date),base.collection("units").doc(encodeURIComponent(unit)),base.collection("modes").doc(encodeURIComponent(h.practiceMode||"normal"))];
 return db.runTransaction(async tx=>{
  const existing=await tx.get(attempt);if(existing.exists)return false;
  const snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
  tx.set(attempt,h);
  refs.forEach((ref,i)=>{const old=snaps[i].data()||{};tx.set(ref,{uid:h.uid,attempts:(old.attempts||0)+1,correct:(old.correct||0)+(h.correct?1:0),free:(old.free||0)+(!h.practiceMode||h.practiceMode==="normal"?1:0)},{merge:true});});
  return true;
 });
}
root.MathPracticeAggregateStore={saveAttempt};
})(globalThis);
