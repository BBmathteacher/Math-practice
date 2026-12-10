/* Pure review-state projection for migration; does not write or delete production data. */
(function(root){
"use strict";
function project(rows,questions,uid){
 const byId=new Map(questions.map(q=>[q.id,q])),groups=new Map(),seen=new Set();
 for(const h of rows){if(h.uid!==uid||!h.id||seen.has(h.id)||!h.date||typeof h.correct!=="boolean")continue;seen.add(h.id);const q=byId.get(h.questionId);if(!q)continue;const key=JSON.stringify([q.materialId,q.originalId||q.problemNumber||q.id]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(h);}
 return [...groups].map(([key,hs])=>{
 const days=new Map(),spaced=new Map(),used=new Set();let first=null,active=false,progress=0,lastWrong=null,seed=null;
 for(const h of hs){if(!days.has(h.date))days.set(h.date,[]);days.get(h.date).push(h);if(!h.practiceMode||h.practiceMode==="normal"){if(!first||h.date<first)first=h.date;}if(h.practiceMode==="spaced"&&h.reviewKey){if(!spaced.has(h.reviewKey))spaced.set(h.reviewKey,new Set());spaced.get(h.reviewKey).add(h.questionId);}}
 for(const [day,rs] of [...days].sort((a,b)=>a[0].localeCompare(b[0]))){const wrong=rs.filter(h=>!h.correct),weak=rs.filter(h=>h.practiceMode==="weak"&&h.reviewKey==="weak3:"+key);weak.forEach(h=>used.add(h.questionId));if(wrong.length){active=true;progress=0;lastWrong=day;seed=wrong[wrong.length-1].questionId;}else if(active&&new Set(weak.map(h=>h.questionId)).size>=2){progress++;if(progress>=3)active=false;}}
 const lastDay=[...days.keys()].sort().pop();const partial=days.get(lastDay).filter(h=>h.practiceMode==="weak"&&h.reviewKey==="weak3:"+key).map(h=>({questionId:h.questionId,correct:h.correct}));
 return {uid,key,weak:{active,progress,lastWrong,seed,used:[...used],lastDay,partial},spaced:{first,completed:Object.fromEntries([...spaced].map(([k,v])=>[k,[...v]]))}};
 });
}
root.MathPracticeReviewState={project};
})(globalThis);
