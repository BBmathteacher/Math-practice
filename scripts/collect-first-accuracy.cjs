// Operator-only incremental collector. No Firestore writes, no AI calls, no question texts.
// Save checkpoints in a restricted, persistent private directory outside this public repo.
"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {args,connect}=require("./admin-target.cjs");
const core=require("../first-accuracy.js");
const PAGE=500, OVERLAP=5*60*1000;
function atomic(file,value) {
  const temp=file+"."+crypto.randomUUID()+".tmp";
  const body=JSON.stringify(value);
  fs.writeFileSync(temp,file.endsWith(".gz")?zlib.gzipSync(body):body,{mode:0o600,flag:"wx"});
  fs.renameSync(temp,file);
}
async function collect(db,Timestamp,state,studentKey,maxDocs) {
  const stats={reads:0,queries:0};
  // Checkpoint pages are resumed from an overlap to catch concurrent commits and tied timestamps.
  // A full page budget run stores the last committed document ID to guarantee forward progress.
  // Explicit document ID ordering makes page boundaries deterministic, even for equal timestamps.
  let q=db.collection("mathPracticeAttempts").where("classId","==",state.classId).orderBy("createdAt").orderBy("__name__");
  q=state.resume ? q.startAfter(new Timestamp(state.resume[0],state.resume[1]),state.resume[2]) : q.where("createdAt",">=",Timestamp.fromMillis(Math.max(0,state.cursor-OVERLAP)));
  let cursor=null, n=0;
  state.complete=false;
  while(n<maxDocs) {
    const limit=Math.min(PAGE,maxDocs-n);
    const snap=await (cursor?q.startAfter(cursor):q).limit(limit).get();
    stats.queries++;stats.reads+=Math.max(1,snap.size);
    for(const doc of snap.docs) core.add(state,doc.id,doc.data(),studentKey);
    n+=snap.size;
    if(snap.size<limit){state.complete=true;delete state.resume;break;}
    cursor=snap.docs.at(-1);
    const time=cursor.data().createdAt;
    state.resume=[time.seconds,time.nanoseconds,cursor.id];
  }
  return stats;
}
async function main() {
  const a=args(), classId=a.class, stateFile=a.state, out=a.out, max=Number(a["max-docs"]||2000);
  if(typeof classId!=="string"||!classId||/[\/]/.test(classId)||typeof stateFile!=="string"||typeof out!=="string"||!Number.isInteger(max)||max<1||max>10000) throw Error("--project --class --state --out required; --max-docs 1..10000");
  const root=path.resolve(__dirname,"..")+path.sep;
  for(const f of [stateFile,out]) { const resolved=path.join(fs.realpathSync(path.dirname(path.resolve(f))),path.basename(f)); if(resolved.startsWith(root)||path.resolve(f).startsWith(root))throw Error("Store private results outside the public repository"); }
  if(path.resolve(stateFile)===path.resolve(out))throw Error("Separate checkpoint and aggregate output required");
  const statePath=path.resolve(stateFile), outPath=path.resolve(out);
  // Exclusive lock prevents concurrent operators from overwriting the same checkpoint.
  const lock=statePath+".lock"; const fd=fs.openSync(lock,"wx",0o600);
  let app;
  try {
    const existing=fs.existsSync(statePath);
    const cp=existing?JSON.parse(statePath.endsWith(".gz")?zlib.gunzipSync(fs.readFileSync(statePath)).toString("utf8"):fs.readFileSync(statePath,"utf8")):{project:a.project,secret:crypto.randomBytes(32).toString("hex"),state:core.make(classId)};
    if(cp.project!==a.project||cp.state?.classId!==classId||cp.state?.version!==1||!cp.secret)throw Error("Checkpoint/class mismatch");
    const conn=connect(a.project);app=conn.app;
    const {Timestamp}=require("firebase-admin/firestore");
    const stats=await collect(conn.db,Timestamp,cp.state,uid=>crypto.createHmac("sha256",cp.secret).update(uid).digest("hex"),max);
    atomic(statePath,cp);
    const result=core.report(cp.state);
    atomic(outPath,result);
    console.log(JSON.stringify({...stats,complete:cp.state.complete,firstAnswers:result.n}));
  } finally {if(app)await require("firebase-admin/app").deleteApp(app);fs.closeSync(fd);fs.unlinkSync(lock);}
}
if(require.main===module)main().catch(()=>{console.error("First-accuracy collection failed; check arguments, private directory, index and credentials. No Firestore writes performed.");process.exitCode=1;});
module.exports={collect};
