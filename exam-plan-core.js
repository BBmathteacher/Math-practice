(function(root){
  const LIMIT=12, MAX=50, ms=x=>typeof x?.toMillis==="function"?x.toMillis():Number(x);
  const active=(p,now=Date.now())=>p.published===true&&ms(p.from)<=now&&now<ms(p.until);
  const available=(m,progress,now=Date.now())=>m.unlock==="manual"?m.open===true:m.unlock==="scheduled"?ms(m.opensAt)<=now:m.unlock==="previous"?progress.get(m.previous)?.passed===true:false;
  function validate(plan,missions){
    const errors=[];
    if(!plan.title?.trim()||plan.title.length>80||!plan.subject||!/^\d{4}-\d\d-\d\d$/.test(plan.examDate||"")||!Number.isFinite(ms(plan.from))||ms(plan.until)<=ms(plan.from))errors.push("対策名・科目・試験日・配信期間を確認してください。");
    if(!missions.length||missions.length>LIMIT)errors.push("ミッションは1〜12件。");
    missions.forEach((m,i)=>{if(!m.title?.trim()||m.title.length>80||!m.materialId||!m.scope||!Number.isInteger(m.count)||m.count<1||m.count>MAX||!Number.isInteger(m.target)||m.target<1||m.target>100||!["manual","scheduled","previous"].includes(m.unlock)||m.unlock==="previous"&&i===0||m.unlock==="scheduled"&&!Number.isFinite(ms(m.opensAt)))errors.push("DAY "+(i+1)+" の設定を確認してください。");});
    return errors;
  }
  function progress(old,correct,n,target,attemptId){
    if(old?.attemptId===attemptId)return null;
    if(!Number.isInteger(correct)||!Number.isInteger(n)||n<1||correct<0||correct>n)throw Error("invalid");
    // Achieved status and best score never regress because of later practice.
    return {attemptId,correct,n,best:Math.max(old?.best||0,correct),attempts:(old?.attempts||0)+1,passed:old?.passed===true||correct*100>=target*n};
  }
  const api={LIMIT,MAX,ms,active,available,validate,progress};if(typeof module!=="undefined")module.exports=api;else root.MathPracticeExamCore=api;
})(globalThis);
