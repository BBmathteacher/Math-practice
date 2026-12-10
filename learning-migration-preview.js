/* Read-only migration preview. Load after learning-aggregate.js and learning-review-state.js. */
(function(root){
"use strict";
function preview(rows,questions){
 const valid=[],rejected=[],seen=new Set();
 for(const h of rows){
 if(!h.id||!h.uid||!/^\d{4}-\d{2}-\d{2}$/.test(h.date)||typeof h.correct!=="boolean"||seen.has(h.id)){rejected.push(h.id||null);continue;}
 seen.add(h.id);valid.push(h);
 }
 const aggregates=root.MathPracticeAggregate.aggregate(valid);
 const reviewStates=aggregates.flatMap(a=>root.MathPracticeReviewState.project(valid,questions,a.uid));
 const attempts=aggregates.reduce((n,a)=>n+a.total.attempts,0),correct=aggregates.reduce((n,a)=>n+a.total.correct,0);
 const known=new Set(questions.map(q=>q.id)),missingQuestions=valid.filter(h=>!known.has(h.questionId)).map(h=>h.id);
 const checks={attempts:attempts===valid.length,correct:correct===valid.filter(h=>h.correct).length,breakdowns:aggregates.every(a=>[a.days,a.units,a.modes].every(m=>Object.values(m).reduce((n,v)=>n+v.attempts,0)===a.total.attempts&&Object.values(m).reduce((n,v)=>n+v.correct,0)===a.total.correct))};
 return {aggregates,reviewStates,report:{source:rows.length,valid:valid.length,attempts,correct,users:aggregates.length,rejected,missingQuestions,checks,readyForFurtherValidation:!rejected.length&&!missingQuestions.length&&Object.values(checks).every(Boolean)}};
}
root.MathPracticeMigration={preview};
})(globalThis);
