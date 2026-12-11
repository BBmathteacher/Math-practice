// Offline builder. Input must be an authorized export of current Firestore documents.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
function build(rows){
 if(!Array.isArray(rows))throw Error("Expected array");
 const seen=new Set(),groups=new Map();
 for(const q of rows){
  if(q.published!==true)continue;
  if(typeof q.id!=="string"||!q.id||seen.has(q.id))throw Error("Missing or duplicate ID");
  seen.add(q.id);
  if(!Array.isArray(q.choices)||q.choices.length!==4||!Number.isInteger(q.answer)||q.answer<0||q.answer>3||!q.subject||!q.materialId||!q.subunit)throw Error("Invalid published question: "+q.id);
  const key=JSON.stringify([q.subject,q.materialId,q.chapter||"",q.section||"",q.subunit]);
  if(!groups.has(key))groups.set(key,[]);
  const clean={};for(const k of ["id","materialId","subject","chapter","section","subunit","originalId","problemNumber","kind","text","choices","answer","explanation","published","mathFormat"])if(q[k]!==undefined)clean[k]=q[k];
  groups.get(key).push(clean);
 }
 const files={},units=[];
 for(const [key,qs] of groups){const body=JSON.stringify(qs);const hash=crypto.createHash("sha256").update(body).digest("hex");const file=hash+".json";files[file]=body;units.push({key:JSON.parse(key),file,count:qs.length,sha256:hash});}
 return {manifest:{schemaVersion:1,count:seen.size,units},files};
}
if(require.main===module){const [input,out]=process.argv.slice(2);if(!input||!out)throw Error("Usage: node question-bank-build.cjs export.json output-directory");const result=build(JSON.parse(fs.readFileSync(input,"utf8")));fs.mkdirSync(out,{recursive:true});for(const [name,body] of Object.entries(result.files))fs.writeFileSync(path.join(out,name),body);fs.writeFileSync(path.join(out,"manifest.json"),JSON.stringify(result.manifest,null,2));console.log(result.manifest.count+" published questions");}
module.exports={build};
