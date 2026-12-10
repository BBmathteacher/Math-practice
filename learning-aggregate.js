/* Pure aggregation of attempt records. No database writes. */
(function(root){
"use strict";
function aggregate(rows){
 const users=new Map(),seen=new Set();
 const bump=(m,k,h)=>{const v=m.get(k)||{attempts:0,correct:0,free:0};v.attempts++;v.correct+=h.correct===true?1:0;v.free+=(!h.practiceMode||h.practiceMode==="normal")?1:0;m.set(k,v);};
 for(const h of rows){if(!h.uid||!h.id||seen.has(h.id)||!/^\d{4}-\d{2}-\d{2}$/.test(h.date)||typeof h.correct!=="boolean")continue;seen.add(h.id);if(!users.has(h.uid))users.set(h.uid,{total:new Map(),days:new Map(),units:new Map(),modes:new Map()});const u=users.get(h.uid);bump(u.total,"all",h);bump(u.days,h.date,h);bump(u.units,JSON.stringify([h.subject||"",h.chapter||"",h.section||"",h.subunit||""]),h);bump(u.modes,h.practiceMode||"normal",h);}
 return [...users].map(([uid,u])=>({uid,total:u.total.get("all"),days:Object.fromEntries(u.days),units:Object.fromEntries(u.units),modes:Object.fromEntries(u.modes)}));
}
root.MathPracticeAggregate={aggregate};
})(typeof globalThis!=="undefined"?globalThis:this);
