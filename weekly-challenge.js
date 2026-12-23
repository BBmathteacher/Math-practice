(function(root) {
  const DAY=86400000, JST=32400000;
  const day=(now=Date.now())=>Math.floor((now+JST)/DAY);
  const dateKey=(now=Date.now())=>new Date(now+JST).toISOString().slice(0,10);
  const startOf=date=>Date.parse(date+"T00:00:00+09:00");
  const scope=q=>JSON.stringify([q.subject,q.materialId,q.chapter||"未分類",q.section||"未分類",q.subunit||"未分類"]);
  function shuffle(rows,random) {
    const result=[...rows];
    for(let i=result.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [result[i],result[j]]=[result[j],result[i]];
    }
    return result;
  }
  function seedRandom(...values) {
    let state=2166136261;
    for(const char of JSON.stringify(values)) state=Math.imul(state^char.charCodeAt(0),16777619);
    return ()=>{
      state=(state+0x6D2B79F5)|0;
      let result=Math.imul(state^(state>>>15),1|state);
      result^=result+Math.imul(result^(result>>>7),61|result);
      return ((result^(result>>>14))>>>0)/4294967296;
    };
  }
  // The random draw is unchanged from the single-delivery version: same seed (uid, JST day, delivery ID).
  function draw(rows,count,uid,dayNumber,eventId) {
    const unique=[...new Map(rows.map(q=>[q.id,q])).values()].sort((a,b)=>a.id<b.id?-1:Number(a.id>b.id));
    if(unique.length<count) throw new Error("指定範囲の公開問題が不足しています。");
    return shuffle(unique,seedRandom(uid,dayNumber,eventId)).slice(0,count);
  }
  // Load only published materials; a broken unrelated material must not block a new teacher delivery.
  // For an existing attempt the caller uses strict mode, so a read failure cannot change its question pool.
  async function loadPool(reader, materials, {scopes, allowPartial=false, normalizeSubject=x=>x}={}) {
    const eligible=materials.filter(m=>m.published&&(!scopes||scopes.some(k=>k[1]===m.id)));
    const flat=await reader.open(), failed=[];
    let rows=flat;
    if(reader.hierarchical) {
      rows=[];
      // Sequential reads avoid a burst of catalog requests for legacy materials and keep failure attribution clear.
      for(const m of eligible) {
        try { rows.push(...await reader.load(normalizeSubject(m.subject||m.unit),m.id)); }
        catch(error) {
          if(error.code==="missing-catalog-scope") continue;
          if(!allowPartial||error.code==="permission-denied") throw error;
          failed.push(m.id);
        }
      }
    }
    const ids=new Set(eligible.map(m=>m.id)), keys=scopes&&new Set(scopes.map(k=>JSON.stringify(k)));
    return {rows:rows.filter(q=>q.published&&ids.has(q.materialId)&&(!keys||keys.has(scope(q)))),failed};
  }

  function permute(q,uid,dayNumber,eventId) {
    const order=shuffle(q.choices.map((_,i)=>i),seedRandom(uid,dayNumber,eventId,q.id));
    return {...q,choices:order.map(i=>q.choices[i]),answer:order.indexOf(Number(q.answer)),choiceOrder:order};
  }

  // ---- Several challenges per class (mpClasses/{classId}/weeklyEvents/{eventId}) ----
  const TITLE_MAX=40, COMMENT_MAX=300, MAX_SCOPES=100, MAX_DAYS=32;
  const COUNTS=[10,30,50], LOCKS=[5,10], ATTEMPTS=["daily","once"];
  // Attempt period of a challenge: one attempt per JST day ("daily", as before) or one for the whole period.
  const period=(event,dayNumber=day())=>event.attempts==="once"?"all":String(dayNumber);
  // One claim per challenge, period and student (create-only in the Rules).
  const claimId=(eventId,periodKey,uid)=>eventId+"_"+periodKey+"_"+uid;
  // A single descending sort key: more correct answers first, then the shorter time. Equal keys share a rank.
  // elapsedMs is at most 3 h (10,800,000 ms < 1e8), so the key stays an exact integer.
  const sortKey=(score,elapsedMs)=>score*100000000+(99999999-elapsedMs);
  const clean=(text,max)=>String(text??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max);
  const cleanComment=text=>String(text??"").replace(/\r\n?/g,"\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g," ").trim().slice(0,COMMENT_MAX);

  // Absent or zero means unlimited; only graded incorrect answers consume a life.
  const validWrongLimit=(value,n)=>Number.isInteger(value)&&value>=0&&value<=n;
  const wrongLimit=event=>validWrongLimit(event?.wrongLimit,event?.n)?event.wrongLimit:0;
  const wrongCount=results=>results.filter(r=>r.correct===false).length;
  const livesLeft=(limit,results)=>limit>0?Math.max(0,limit-wrongCount(results)):null;
  const livesExhausted=(limit,results)=>livesLeft(limit,results)===0;
  const lifeLabel=limit=>limit>0?"誤答"+limit+"回で終了":"誤答制限なし";

  // Client-side mirror of the Rules (firestore.math-practice.rules, weeklyEvents). Returns the problems found.
  function validateEvent(e,now=Date.now()) {
    const problems=[];
    if(typeof e.title!=="string"||!e.title.trim()||e.title.length>TITLE_MAX) problems.push("タイトル（1〜"+TITLE_MAX+"文字）");
    if(typeof e.comment!=="string"||e.comment.length>COMMENT_MAX) problems.push("先生からのコメント（"+COMMENT_MAX+"文字以内）");
    if(!Array.isArray(e.scopes)||!e.scopes.length||e.scopes.length>MAX_SCOPES) problems.push("出題範囲（1〜"+MAX_SCOPES+"単元）");
    if(!COUNTS.includes(e.n)) problems.push("出題数");
    if(e.wrongLimit!==undefined&&!validWrongLimit(e.wrongLimit,e.n)) problems.push("誤答ライフ（0〜出題数）");
    if(!Number.isInteger(e.min)||e.min<1||e.min>180) problems.push("制限時間（1〜180分）");
    if(!LOCKS.includes(e.lock)||e.min*60<=e.lock*e.n) problems.push("回答ロック");
    if(!ATTEMPTS.includes(e.attempts)) problems.push("受験回数");
    const from=+e.from, until=+e.until;
    if(!Number.isFinite(from)||!Number.isFinite(until)||until<=from||until<=now||until-from>MAX_DAYS*DAY) problems.push("開催期間（最長"+MAX_DAYS+"日）");
    return problems;
  }
  function state(event,now=Date.now()) {
    const from=millis(event.from), until=millis(event.until);
    if(event.endedAt) return "終了";
    return now<from?"開始前":now<until?"配信中":"終了";
  }
  const millis=t=>typeof t?.toMillis==="function"?t.toMillis():t instanceof Date?t.getTime():Number(t);

  // Ranking rows: {score, elapsedMs, ...} → sorted with shared ranks (same score and time = same rank).
  function rank(rows) {
    const sorted=[...rows].sort((a,b)=>b.score-a.score||a.elapsedMs-b.elapsedMs||(a.seat??0)-(b.seat??0));
    let r=0;
    return sorted.map((row,i)=>{
      if(!i||sorted[i-1].score!==row.score||sorted[i-1].elapsedMs!==row.elapsedMs) r=i+1;
      return {...row,rank:r};
    });
  }
  // One compact event projection per random participant ID. This is written atomically with the daily claim.
  // Daily eligibility is unchanged. Old events without this projection remain daily-only.
  function nextAggregate(old, result, period) {
    if(old?.period===period)throw Error("already projected");
    const best=!old||sortKey(result.score,result.elapsedMs)>old.sortKey;
    return {seat:result.seat,score:best?result.score:old.score,elapsedMs:best?result.elapsedMs:old.elapsedMs,
      sortKey:best?sortKey(result.score,result.elapsedMs):old.sortKey,cumulative:(old?.cumulative||0)+result.score,
      attempts:(old?.attempts||0)+1,period};
  }
  // Teacher summary from the claims of one challenge period (participants, finished, average accuracy).
  function summary(claims) {
    const done=claims.filter(c=>c.finishedAt);
    const answered=done.reduce((n,c)=>n+(c.n||0),0), correct=done.reduce((n,c)=>n+(c.score||0),0);
    return {participants:claims.length,finished:done.length,inProgress:claims.length-done.length,
      averageRate:answered?Math.round(correct/answered*1000)/10:null,
      averageScore:done.length?Math.round(correct/done.length*10)/10:null,ranking:rank(done)};
  }
  // Wrong answers after a challenge: [{index, question (original order), selected (original index)}].
  function wrongItems(questions,results) {
    const byId=new Map(questions.map(q=>[q.id,q]));
    return results.map((r,index)=>({...r,index})).filter(r=>r.id&&r.correct===false&&byId.has(r.id))
      .map(r=>({index:r.index,question:byId.get(r.id),selected:Number.isInteger(r.selected)?r.selected:null}));
  }
  const time=ms=>{const s=Math.max(0,Math.floor((ms||0)/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};

  // A live query that costs one read per entry and one per new entry, instead of reading everything again at each
  // refresh. It runs only while it is on screen: it ends after `life`, when its panel is gone, and after the page has
  // been hidden for `grace`; it comes back with the page if its time is not over. open() starts it again.
  function live(subscribe,{life=300000,grace=60000,visible=()=>true,shown=()=>true,page=root.document,timers=root,now=()=>Date.now()}={}) {
    let off=null, until=0, tick=null, hiddenAt=null;
    const pause=()=>{const f=off;off=null;f?.();};
    const onPage=()=>{if(visible()){hiddenAt=null;if(!off&&now()<until&&shown())off=subscribe();}else hiddenAt??=now();};
    const check=()=>{
      tick=null;
      if(!shown()||now()>=until) {close();return;}
      if(hiddenAt!==null&&now()-hiddenAt>=grace) pause();
      tick=timers.setTimeout(check,Math.min(15000,life));
    };
    function open() {close();until=now()+life;hiddenAt=visible()?null:now();page?.addEventListener("visibilitychange",onPage);off=subscribe();tick=timers.setTimeout(check,Math.min(15000,life));}
    function close() {pause();until=0;if(tick!==null)timers.clearTimeout(tick);tick=null;page?.removeEventListener("visibilitychange",onPage);}
    return {open,close,get active(){return off!==null;}};
  }

  const api={DAY,day,dateKey,startOf,scope,draw,loadPool,permute,period,claimId,sortKey,clean,cleanComment,validateEvent,state,millis,
    rank,summary,nextAggregate,wrongItems,time,live,wrongLimit,wrongCount,livesLeft,livesExhausted,lifeLabel,TITLE_MAX,COMMENT_MAX,COUNTS,LOCKS,ATTEMPTS};
  if(typeof module!=="undefined") module.exports=api;
  else root.MathPracticeWeekly=api;
})(typeof window==="undefined"?globalThis:window);
