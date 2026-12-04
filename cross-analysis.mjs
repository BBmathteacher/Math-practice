// Pure analysis; callers must supply authorized, lesson-linked records.
export function crossAnalyze({reactions=[],attempts=[],classId,lessonId,contentId,minAnswers=3,threshold=0.7}={}){
 if(!classId||!lessonId||!contentId||!Number.isInteger(minAnswers)||minAnswers<1||!Number.isFinite(threshold)||threshold<0||threshold>1) throw new Error("Invalid analysis scope");
 const scoped=r=>r&&r.classId===classId&&r.lessonId===lessonId&&r.contentId===contentId&&typeof r.uid==="string"&&r.uid.length>0;
 const rs=new Map(), as=new Map();
 for(const r of reactions.filter(scoped)){
  if(!rs.has(r.uid))rs.set(r.uid,[]);
  rs.get(r.uid).push(r);
 }
 for(const a of attempts.filter(scoped)){
  if(a.practiceMode!=="5minReview"||typeof a.correct!=="boolean"||typeof a.questionId!=="string"||!a.questionId)continue;
  if(!as.has(a.uid))as.set(a.uid,new Map());
  const m=as.get(a.uid);
  if(m.has(a.questionId)&&m.get(a.questionId)!==a.correct)m.set(a.questionId,null);
  else if(!m.has(a.questionId))m.set(a.questionId,a.correct);
 }
 const counts={alignedHigh:0,recheck:0,encourage:0,support:0,insufficient:0},students=[];
 for(const uid of new Set([...rs.keys(),...as.keys()])){
  const confidence=new Set((rs.get(uid)||[]).map(r=>r.confidence));
  const answers=[...(as.get(uid)||new Map()).values()].filter(v=>typeof v==="boolean");
  const rate=answers.length?answers.filter(Boolean).length/answers.length:null;
  const c=confidence.size===1?[...confidence][0]:null;
  const category=answers.length<minAnswers||!["high","low"].includes(c)?"insufficient":c==="high"?(rate>=threshold?"alignedHigh":"recheck"):(rate>=threshold?"encourage":"support");
  counts[category]++;students.push({uid,category,rate,answered:answers.length});
 }
 return {counts,students};
}
