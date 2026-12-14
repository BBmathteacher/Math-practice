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
  function draw(rows,count,uid,dayNumber,eventId) {
    const unique=[...new Map(rows.map(q=>[q.id,q])).values()].sort((a,b)=>a.id<b.id?-1:Number(a.id>b.id));
    if(unique.length<count) throw new Error("指定範囲の公開問題が不足しています。");
    return shuffle(unique,seedRandom(uid,dayNumber,eventId)).slice(0,count);
  }
  function permute(q,uid,dayNumber,eventId) {
    const order=shuffle(q.choices.map((_,i)=>i),seedRandom(uid,dayNumber,eventId,q.id));
    return {...q,choices:order.map(i=>q.choices[i]),answer:order.indexOf(Number(q.answer)),choiceOrder:order};
  }
  const api={DAY,day,dateKey,startOf,scope,draw,permute};
  if(typeof module!=="undefined") module.exports=api;
  else root.MathPracticeWeekly=api;
})(typeof window==="undefined"?globalThis:window);
