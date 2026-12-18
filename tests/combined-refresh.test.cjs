const test=require("node:test"),assert=require("node:assert/strict");
const lib=require("../first-accuracy.js"),grade=require("../result-grade.js").grade,core=require("../review-studio-core.js");
test("individual accuracy and recovery: chronological across modes, duplicated writes, versions, and review-only first",()=>{
  const state=lib.individual();
  const a=(id,at,q,correct,mode="normal",v="1")=>({id,answeredAt:at,materialId:"synthetic",questionId:q,questionVersion:v,correct,practiceMode:mode});
  const rows=[a("a",10,"x",false),a("b",20,"x",true,"freeRetry"),a("c",30,"x",true),a("d",5,"y",true,"weak"),a("e",12,"y",true),a("f",12,"x",true,"normal","2"),a("g",1,"z",false),a("h",40,"z",false)];
  lib.addIndividual(state,"batch2",{v:2,answers:rows.slice(4)});lib.addIndividual(state,"batch1",{v:2,answers:rows.slice(0,4)});lib.addIndividual(state,"batch1",{v:2,answers:rows.slice(0,4)});
  assert.deepEqual(lib.individualReport(state),{total:8,correct:5,first:3,firstCorrect:1,wrong:2,recovered:1});
});
test("empty and invalid attempts are not counted",()=>{
  const s=lib.individual();lib.addIndividual(s,"a",{materialId:"m",questionId:"q",correct:null});
  assert.deepEqual(lib.individualReport(s),{total:0,correct:0,first:0,firstCorrect:0,wrong:0,recovered:0});
});
test("SABC boundaries, zero not rated",()=>{assert.deepEqual([grade(10,10),grade(8,10),grade(6,10),grade(5,10),grade(0,0),grade(11,10)],["S","A","B","C",null,null]);});
test("all catalog types are accessible, no arbitrary 200-group truncation",()=>{
  const rows=Array.from({length:600},(_,i)=>({id:"q"+i,originalId:"type"+Math.floor(i/2)}));
  const groups=core.groupFamilies(rows);assert.equal(groups.length,300);assert.equal(groups[299].rows.length,2);
});

test("weekly period cumulative and best survive weaker attempts and duplicate period",()=>{
 const w=require("../weekly-challenge.js");let a=w.nextAggregate(null,{seat:1,score:7,elapsedMs:1000},"1");
 a=w.nextAggregate(a,{seat:1,score:5,elapsedMs:500},"2");
 assert.equal(a.score,7);assert.equal(a.cumulative,12);assert.equal(a.elapsedMs,1000);
 a=w.nextAggregate(a,{seat:2,score:7,elapsedMs:800},"3");
 assert.equal(a.score,7);assert.equal(a.elapsedMs,800);assert.equal(a.cumulative,19);assert.equal(a.attempts,3);
 assert.throws(()=>w.nextAggregate(a,{seat:2,score:7,elapsedMs:800},"3"),/already projected/);
});

test("exam mission gates and repeated practice progress",()=>{
 const e=require("../exam-plan-core.js"),p=new Map();assert.equal(e.available({unlock:"manual",open:false},p),false);assert.equal(e.available({unlock:"scheduled",opensAt:10},p,9),false);assert.equal(e.available({unlock:"scheduled",opensAt:10},p,10),true);
 assert.equal(e.available({unlock:"previous",previous:"a"},p),false);const a=e.progress(null,4,5,80,"a");p.set("a",a);assert.equal(e.available({unlock:"previous",previous:"a"},p),true);
 assert.equal(e.progress(a,4,5,80,"a"),null);const b=e.progress(a,1,5,80,"b");assert.equal(b.best,4);assert.equal(b.passed,true);assert.equal(b.attempts,2);
});
