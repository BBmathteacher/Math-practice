(()=>{ // Stand-in for the Firebase compat SDK (tests/fixtures/memory-app.cjs). Synthetic data only.
class TS{constructor(m){this.m=m}static fromMillis(m){return new TS(m)}static now(){return new TS(Date.now())}static fromDate(d){return new TS(+d)}toMillis(){return this.m}toDate(){return new Date(this.m)}valueOf(){return this.m}}
const pack=x=>x instanceof TS?{__ts:x.m}:x&&x.__op?{...x,v:pack(x.v)}:Array.isArray(x)?x.map(pack):x instanceof Date?{__ts:+x}:x&&typeof x==="object"?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).map(([k,v])=>[k,pack(v)])):x;
const open=x=>x&&typeof x==="object"?("__ts" in x?new TS(x.__ts):Array.isArray(x)?x.map(open):Object.fromEntries(Object.entries(x).map(([k,v])=>[k,open(v)]))):x;
const call=async(op,body)=>(await fetch("/__db/"+op,{method:"POST",body:JSON.stringify(body)})).json(),meta={fromCache:false,hasPendingWrites:false},watch=new Set();
const snap=(path,d)=>({id:path.split("/").pop(),ref:doc(path),exists:d!=null,data:()=>d==null?undefined:open(d),get:k=>open(d)?.[k],metadata:meta});
const write=async list=>{const r=await call("write",list.map(pack));if(r.error)throw Object.assign(Error(r.error),{code:r.error});for(const w of watch)w();};
function doc(path){const me={id:path.split("/").pop(),path,collection:c=>query(path+"/"+c),get:async()=>snap(path,(await call("get",{path})).d),set:(d,o)=>write([{t:"set",path,d,merge:!!o?.merge}]),update:d=>write([{t:"update",path,d}]),delete:()=>write([{t:"delete",path}]),
 onSnapshot:(a,b)=>{const f=typeof a==="function"?a:b;let on=true;const run=()=>me.get().then(s=>on&&f(s));watch.add(run);run();return()=>{on=false;watch.delete(run)}}};return me}
function query(path,q={w:[],o:[]}){const add=x=>query(path,{...q,...x}),me={id:path.split("/").pop(),path,doc:id=>doc(path+"/"+(id||crypto.randomUUID())),where:(f,op,v)=>add({w:[...q.w,[String(f),op,v]]}),orderBy:(f,d="asc")=>add({o:[...q.o,[String(f),d]]}),limit:n=>add({n}),limitToLast:n=>add({n,last:true}),
 startAfter:(...v)=>add({after:v[0]?.ref?{id:v[0].id,v:q.o.map(([f])=>f==="__name__"?v[0].id:v[0].data()[f])}:{v}}),
 get:async()=>{const r=await call("query",pack({path,...q})),docs=r.rows.map(([p,d])=>snap(p,d));return{docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f),docChanges:()=>docs.map(doc=>({type:"added",doc})),metadata:meta}},
 add:async d=>{const r=me.doc();await r.set(d);return r},
 onSnapshot:(a,b)=>{const f=typeof a==="function"?a:b;let on=true;const run=()=>me.get().then(s=>on&&f(s));watch.add(run);run();return()=>{on=false;watch.delete(run)}}};return me}
const db={collection:c=>query(c),doc,batch:()=>{const l=[];const b={set:(r,d,o)=>(l.push({t:"set",path:r.path,d,merge:!!o?.merge}),b),update:(r,d)=>(l.push({t:"update",path:r.path,d}),b),delete:r=>(l.push({t:"delete",path:r.path}),b),commit:()=>write(l)};return b},
 runTransaction:async f=>{const b=db.batch(),r=await f({get:r=>r.get(),set:(...a)=>b.set(...a),update:(...a)=>b.update(...a),delete:(...a)=>b.delete(...a)});await b.commit();return r},settings(){},enablePersistence:async()=>{}};
const user=uid=>({uid,email:uid+"@example.invalid",isAnonymous:false,getIdTokenResult:async()=>({signInProvider:"google.com"})}),hear=new Set();
const auth={currentUser:window.__as?user(window.__as):null,onAuthStateChanged:f=>{hear.add(f);setTimeout(()=>f(auth.currentUser));return()=>hear.delete(f)},setPersistence:async()=>{},signOut:async()=>{auth.currentUser=null},
 signInWithPopup:async()=>{auth.currentUser=user(window.__popup||"new1");for(const f of hear)f(auth.currentUser);return{user:auth.currentUser}}};
const F={apps:[],initializeApp:(c,name)=>{const a={options:c,name};F.apps.push(a);return a},auth:()=>auth,firestore:()=>db},op=(o,v)=>({__op:o,v});
F.firestore.Timestamp=TS;F.firestore.FieldValue={serverTimestamp:()=>op("now"),increment:v=>op("inc",v),arrayUnion:(...v)=>op("union",v),delete:()=>op("del")};F.firestore.FieldPath={documentId:()=>"__name__"};
F.auth.Auth={Persistence:{LOCAL:"local"}};F.auth.GoogleAuthProvider=function(){this.setCustomParameters=()=>{}};window.firebase=F})();
