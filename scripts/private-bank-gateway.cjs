// Candidate for an IAM-protected, scale-to-zero registration service.
// No deployment, cloud permissions, or production invocation are provided by this module.
const http = require("node:http");
const {createHash} = require("node:crypto");
const {checkImport} = require("../import-check.js");

const LIMIT_BYTES = 16 * 1024 * 1024;
const MATERIAL = /^[A-Za-z0-9_-]{1,80}$/;
const ID = /^[A-Za-z0-9_().:-]{1,1500}$/;
const isId = id => typeof id === "string" && ID.test(id) && id !== "." && id !== ".." && !/^__.*__$/.test(id);
const isText = (v, max = 65536) => typeof v === "string" && v.trim().length > 0 && Buffer.byteLength(v) <= max;
const exact = (o, keys) => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
const integerBudget = n => Number.isSafeInteger(n) && n >= 1 && n <= 3000;
class Rejected extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const reject = (code = "INVALID_PACKAGE", status = 400) => { throw new Rejected(code, status); };

function validatePackage(raw, checksum, {maxDocuments, allowedMaterials}) {
  if (!integerBudget(maxDocuments) || !(allowedMaterials instanceof Set) || !allowedMaterials.size ||
      [...allowedMaterials].some(id => typeof id !== "string" || !MATERIAL.test(id))) reject("CONFIG", 503);
  if (!Buffer.isBuffer(raw) || raw.length > LIMIT_BYTES) reject("BODY_LIMIT", 413);
  if (typeof checksum !== "string" || !/^[a-f0-9]{64}$/.test(checksum) ||
      createHash("sha256").update(raw).digest("hex") !== checksum) reject("CHECKSUM");
  let p;
  try { p = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(raw)); } catch { reject(); }
  if (!exact(p, ["schemaVersion","engine","materials","originals","questions"]) ||
      p.schemaVersion !== 2 || !Array.isArray(p.materials) || !Array.isArray(p.questions) ||
      !p.materials.length || !p.questions.length || (p.engine !== undefined && !isText(p.engine,256))) reject();
  if (p.materials.length + p.questions.length > maxDocuments) reject("DOCUMENT_BUDGET", 413);
  const materials = new Map();
  for (const m of p.materials) {
    if (!exact(m,["id","title","subject","chapter","level"]) || !MATERIAL.test(m.id ?? "") || !isId(m.id) ||
        materials.has(m.id) || !isText(m.title,512) || !isText(m.subject,128) || !isText(m.chapter,512)) reject();
    if (!allowedMaterials.has(m.id)) reject("MATERIAL_NOT_ALLOWED",403);
    materials.set(m.id,m);
  }
  const originals = new Map();
  if (p.originals !== undefined && (!Array.isArray(p.originals) || p.originals.length > maxDocuments)) reject();
  for (const r of p.originals ?? []) {
    // References only; never accept the original question text or source documents.
    if (!exact(r,["id","materialId"]) || !isId(r.id) || originals.has(r.id) || !materials.has(r.materialId)) reject();
    originals.set(r.id,r.materialId);
  }
  for (const q of p.questions) {
    if (!exact(q,["id","originalId","kind","level","materialId","problemNumber","text","choices","answer","explanation","mathFormat","classification","figure"]) ||
        !isId(q.id) || !["類題","演習"].includes(q.kind) || !materials.has(q.materialId) ||
        (q.kind === "類題" && originals.get(q.originalId) !== q.materialId) ||
        (q.kind === "演習" && q.originalId != null) || !isText(q.text) || !isText(q.explanation) ||
        (q.problemNumber !== undefined && !isText(q.problemNumber,256)) ||
        !Array.isArray(q.choices) || q.choices.length !== 4 || !q.choices.every(c => isText(c,16384)) ||
        !exact(q.classification,["subject","chapter","section","subunit"])) reject();
    const c=q.classification,m=materials.get(q.materialId);
    if (!["subject","chapter","section","subunit"].every(k=>isText(c[k],512)) ||
        c.subject !== m.subject || c.chapter !== m.chapter) reject();
    if (Buffer.byteLength(JSON.stringify(q)) > 128*1024) reject("ROW_LIMIT",413);
  }
  let checked;
  try { checked=checkImport(p); } catch { reject(); }
  // checkImport creates published:false and derives the normalized classification.
  return {rows:checked.rows, materials:checked.materials, documents:checked.rows.length+checked.materials.length};
}

function canonical(x) {
  if (x == null) return null;
  if (Array.isArray(x)) return x.map(canonical);
  if (typeof x === "object") return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
  return x;
}
function sameData(a,b,keys) {
  return keys.every(k=>JSON.stringify(canonical(a[k]))===JSON.stringify(canonical(b[k])));
}

async function createPrivateBank(validated, {db, timestamp}) {
  let created=0, skipped=0;
  try {
    // These two collection names are fixed in server code, never chosen by the caller.
    for (const [collection, rows, fields] of [
      ["mathPracticeMaterials",validated.materials,["title","subject","chapter","level"]],
      ["mathPracticeQuestions",validated.rows,["materialId","originalId","kind","problemNumber","text","choices","answer","explanation","mathFormat","figure","subject","chapter","section","subunit"]]
    ]) {
      for (let i=0;i<rows.length;i+=5) {
        const chunk=rows.slice(i,i+5);
        const refs=chunk.map(row=>db.collection(collection).doc(row.id));
        const result=await db.runTransaction(async tx=>{
          const snaps=await tx.getAll(...refs);
          let missing=0;
          for(let j=0;j<chunk.length;j++) {
            if (snaps[j].exists) {
              if (!sameData(snaps[j].data(),chunk[j],fields)) reject("ID_CONFLICT",409);
            } else {
              // Create with existence precondition, never update/set/delete or write a catalog.
              tx.create(refs[j],{...chunk[j],published:false,createdAt:timestamp()});
              missing++;
            }
          }
          return missing;
        },{maxAttempts:1});
        created+=result; skipped+=chunk.length-result;
      }
    }
    return {created,skipped,documents:validated.documents,documentReadRequestsEstimate:validated.documents};
  } catch (e) {
    // Prior chunks can have completed. A network failure may leave the last commit uncertain.
    // Never include upstream exception messages, document IDs, or document data in a response.
    return {error:e instanceof Rejected ? e.code : "REGISTRATION_FAILED", status:e instanceof Rejected ? e.status : 503,
      confirmedCreated:created, confirmedSkipped:skipped, complete:false};
  }
}

function readBody(req) {
  const chunks=[]; let size=0;
  return new Promise((resolve,rejectBody)=>{
    req.on("data",chunk=>{
      size+=chunk.length;
      if(size>LIMIT_BYTES) { rejectBody(new Rejected("BODY_LIMIT",413)); req.pause(); return; }
      chunks.push(chunk);
    });
    req.on("end",()=>resolve(Buffer.concat(chunks)));
    req.on("error",()=>rejectBody(new Rejected("BODY_READ",400)));
    req.on("aborted",()=>rejectBody(new Rejected("BODY_READ",400)));
  });
}
function send(res,status,body) {
  res.writeHead(status,{"content-type":"application/json","cache-control":"no-store","connection":"close"});
  res.end(JSON.stringify(body));
}
function makeHandler({authorize,connect,allowedMaterials,maxDocuments}) {
  if (typeof authorize !== "function" || typeof connect !== "function") throw Error("Dependencies required");
  let busy=false;
  return async (req,res)=>{
    let acquired=false;
    try {
      if(req.url!=="/v1/register-private" || req.method!=="POST") return send(res,404,{error:"NOT_FOUND"});
      if(!/^Bearer [A-Za-z0-9._-]+$/.test(req.headers.authorization??"")) return send(res,401,{error:"UNAUTHORIZED"});
      // A real verifier must validate a Google-signed ID token, audience and the allowed unique subject.
      let auth=false;
      try {auth=await authorize(req.headers.authorization.slice(7));} catch {}
      if(auth!==true) return send(res,403,{error:"FORBIDDEN"});
      if(req.headers["x-mp-operation"]!=="create-private" ||
         req.headers["content-type"]!=="application/json" ||
         req.headers["content-encoding"]!==undefined) return send(res,400,{error:"INVALID_REQUEST"});
      const length=req.headers["content-length"];
      if(!/^[1-9][0-9]*$/.test(length??"") || Number(length)>LIMIT_BYTES) return send(res,413,{error:"BODY_LIMIT"});
      if(busy) return send(res,429,{error:"BUSY"});
      busy=true; acquired=true;
      const body=await readBody(req);
      if(body.length!==Number(length)) reject("BODY_READ");
      const validated=validatePackage(body,req.headers["x-mp-sha256"],{allowedMaterials,maxDocuments});
      const deps=await connect(); // only after authentication + all package checks
      const result=await createPrivateBank(validated,deps);
      if(result.error) {const {status,...safe}=result;return send(res,status,safe);}
      return send(res,200,{complete:true,...result});
    } catch(e) {return send(res,e instanceof Rejected?e.status:503,{error:e instanceof Rejected?e.code:"REGISTRATION_FAILED"});}
    finally {if(acquired)busy=false;}
  };
}

function googleVerifier(client,audience,subject) {
  if(typeof client?.verifyIdToken !== "function" || typeof audience !== "string" ||
    !/^https:\/\/(?:[a-z0-9-]+\.)+run\.app$/.test(audience) || !/^[0-9]{10,30}$/.test(subject??"")) throw Error("Invalid identity configuration");
  return async token=>{
    const verified=await client.verifyIdToken({idToken:token,audience});
    const p=verified.getPayload();
    return !!p && p.aud===audience && p.sub===subject;
  };
}

// Deliberately no deployed entry point, public invoker, or IAM policy in this change.
// This factory is used by the isolated test harness and can be wired to a separately approved runtime.
function makeServer(options) {
  const server=http.createServer({requestTimeout:30000,headersTimeout:10000},makeHandler(options));
  return server;
}

module.exports={validatePackage,createPrivateBank,makeServer,googleVerifier,LIMIT_BYTES};
