/* Staging-only migration writer. Not loaded by the production UI. */
(function(root){
"use strict";
async function stage(db,rows,questions,runId,{write=false}={}){
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(runId))throw Error("Invalid migration ID");
 const p=root.MathPracticeMigration.preview(rows,questions);
 if(!p.report.readyForFurtherValidation)throw Error("Migration reconciliation failed");
 const base=db.collection("mathPracticeMigrationStaging").doc(runId);
 const docs=[];
 for(const a of p.aggregates){
 const u=base.collection("users").doc(a.uid);
 docs.push([u,{uid:a.uid,...a.total}]);
 for(const [name,values] of [["days",a.days],["units",a.units],["modes",a.modes]]){
 for(const [key,value] of Object.entries(values))docs.push([u.collection(name).doc(encodeURIComponent(key)),{key,...value}]);
 }}
 for(const s of p.reviewStates)docs.push([base.collection("users").doc(s.uid).collection("reviews").doc(encodeURIComponent(s.key)),s]);
 if(!write)return {report:p.report,documents:docs.length,dryRun:true};
 // Each run is a snapshot. Never reuse a run ID for a different input snapshot.
 const existing=await base.get();
 if(existing.exists)throw Error("Run ID already exists; use a new ID for a fresh snapshot");
 await base.set({status:"writing",expected:docs.length,report:p.report});
 for(let i=0;i<docs.length;i+=400){const batch=db.batch();for(const [ref,value] of docs.slice(i,i+400))batch.set(ref,value);await batch.commit();}
 for(const [ref,value] of docs){const snap=await ref.get();if(!snap.exists||!equal(snap.data(),value))throw Error("Readback mismatch: "+ref.path);}
 await base.update({status:"verified",verified:docs.length});
 return {report:p.report,documents:docs.length,dryRun:false};
}
function equal(a,b){if(a===b)return true;if(!a||!b||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b))return false;const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equal(a[k],b[k]));}
root.MathPracticeMigrationStore={stage};
})(globalThis);
