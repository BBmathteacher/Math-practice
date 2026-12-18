// Single managed runner candidate. No deploy, IAM changes, scheduler, or default network calls.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {DatabaseSync}=require("node:sqlite");
const {validatePackage}=require("./private-bank-gateway.cjs");
const HEX=/^[a-f0-9]{64}$/;
const bounded=n=>Number.isSafeInteger(n)&&n>=1&&n<=3000;
function jstDay(now=new Date()){
  if(!Number.isFinite(now.valueOf()))throw Error("INVALID_DAY");
  return new Date(now.valueOf()+9*3600*1000).toISOString().slice(0,10);
}
function plan(raw,approvedSha,config){
  if(!HEX.test(approvedSha??""))throw Error("APPROVED_SHA_REQUIRED");
  const checked=validatePackage(raw,approvedSha,config);
  return {sha256:approvedSha,documents:checked.documents};
}
function openLedger(file){
  const parent=fs.statSync(path.dirname(file));
  if(!parent.isDirectory()||(parent.mode&0o077)!==0)throw Error("PRIVATE_LEDGER_DIRECTORY_REQUIRED");
  try{
    const fd=fs.openSync(file,"wx",0o600);fs.closeSync(fd);
  }catch(e){if(e.code!=="EEXIST")throw e;}
  const st=fs.lstatSync(file);
  if(!st.isFile()||(st.mode&0o077)!==0)throw Error("PRIVATE_LEDGER_REQUIRED");
  const db=new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout=0; CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY, cap INTEGER NOT NULL, reserved INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS requests(day TEXT NOT NULL, sha TEXT NOT NULL, documents INTEGER NOT NULL, PRIMARY KEY(day,sha))");
  return db;
}
function reserve(file,day,sha,documents,cap){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!HEX.test(sha)||!bounded(documents)||!bounded(cap))throw Error("INVALID_BUDGET");
  const db=openLedger(file);
  try{
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT OR IGNORE INTO daily VALUES(?,?,0)").run(day,cap);
    const before=db.prepare("SELECT cap,reserved FROM daily WHERE day=?").get(day);
    if(before.cap!==cap)throw Error("DAILY_CAP_CHANGED");
    if(db.prepare("SELECT 1 FROM requests WHERE day=? AND sha=?").get(day,sha))throw Error("ALREADY_RESERVED_RECONCILE");
    if(before.reserved+documents>cap)throw Error("DAILY_BUDGET");
    db.prepare("INSERT INTO requests VALUES(?,?,?)").run(day,sha,documents);
    db.prepare("UPDATE daily SET reserved=reserved+? WHERE day=?").run(documents,day);
    db.exec("COMMIT");
    return {dailyReserved:before.reserved+documents,dailyCap:cap};
  }catch(e){try{db.exec("ROLLBACK")}catch{}throw e;}finally{db.close();}
}
function target(origin){
  if(typeof origin!=="string"||!/^https:\/\/(?:[a-z0-9-]+\.)+run\.app$/.test(origin))throw Error("INVALID_GATEWAY_ORIGIN");
  return origin+"/v1/register-private";
}
async function submit(raw,approvedSha,config,{fetcher=fetch,now=new Date()}={}){
  const p=plan(raw,approvedSha,config);
  if(config.armed!==true||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(config.token??""))throw Error("LIVE_NOT_ARMED_OR_TOKEN_MISSING");
  const url=target(config.origin);
  // Reserve ALL requested documents BEFORE networking. Unknown status never refunds.
  const budget=reserve(config.ledger,jstDay(now),p.sha256,p.documents,config.dailyCap);
  try{
    const response=await fetcher(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),
      headers:{"Authorization":"Bearer "+config.token,"Content-Type":"application/json","Content-Length":String(raw.length),
        "X-MP-Operation":"create-private","X-MP-SHA256":p.sha256},body:raw});
    if(!response.ok)return {...budget,complete:false,status:response.status,error:"RECONCILIATION_REQUIRED"};
    const result=await response.json();
    if(result.complete!==true||result.documents!==p.documents||!Number.isSafeInteger(result.created)||
       !Number.isSafeInteger(result.skipped)||result.created<0||result.skipped<0||result.created+result.skipped!==p.documents)
      return {...budget,complete:false,error:"RECONCILIATION_REQUIRED"};
    return {...budget,complete:true,created:result.created,skipped:result.skipped,documents:p.documents};
  }catch{return {...budget,complete:false,error:"RECONCILIATION_REQUIRED"};}
}
async function main(){
  const args=process.argv.slice(2);
  if(args.length!==3||!["--offline","--apply"].includes(args[0]))throw Error("USAGE");
  const [mode,file,hash]=args;
  const raw=fs.readFileSync(file);
  const config={maxDocuments:Number(process.env.MP_CLIENT_MAX_DOCUMENTS),allowedMaterials:new Set((process.env.MP_CLIENT_MATERIALS??"").split(",")),
    dailyCap:Number(process.env.MP_CLIENT_DAILY_CAP),ledger:process.env.MP_CLIENT_LEDGER,
    armed:process.env.MP_CLIENT_ARMED==="true",origin:process.env.MP_CLIENT_ORIGIN,token:process.env.MP_CLIENT_ID_TOKEN};
  const result=mode==="--offline"?{...plan(raw,hash,config),offline:true}:await submit(raw,hash,config);
  console.log(JSON.stringify(result));
  if(result.complete===false)process.exitCode=2;
}
if(require.main===module)main().catch(()=>{console.error("Private registration client refused; inspect configuration privately");process.exitCode=1});
module.exports={plan,reserve,jstDay,submit};
