const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {spawnSync} = require("node:child_process");
const cli = path.resolve(__dirname, "../scripts/register-private-bank.cjs");

function payload() {
  return {schemaVersion: 2, materials: [{id:"synthetic-m",title:"synthetic",subject:"数学C",chapter:"ベクトル"}],
    questions: [{id:"synthetic-q",materialId:"synthetic-m",kind:"演習",text:"synthetic question",
      choices:["1","2","3","4"],answer:0,explanation:"synthetic solution",
      classification:{subject:"数学C",chapter:"ベクトル",section:"平面",subunit:"成分"}}]};
}
function run(body, flags = ["--offline", "--max-documents", "2"], checksum) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mp-preflight-"));
  try {
    const file = path.join(tmp, "package.json");
    const raw = JSON.stringify(body);
    fs.writeFileSync(file, raw);
    const sha = checksum ?? createHash("sha256").update(raw).digest("hex");
    // A bogus credential path proves offline mode does not need the Admin SDK or credentials.
    return spawnSync(process.execPath, [cli, "--package", file, "--sha256", sha, ...flags], {
      encoding:"utf8", timeout:5000, env:{...process.env, GOOGLE_APPLICATION_CREDENTIALS:path.join(tmp,"nonexistent")}
    });
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}
function refusal(result, pattern) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, pattern);
  assert.equal(result.stdout, "");
}
test("offline validates package, returns aggregate-only estimate without SDK", () => {
  const res = run(payload());
  assert.equal(res.status,0,res.stderr);
  const out = JSON.parse(res.stdout);
  assert.deepEqual({...out,packageBytes:0},{
    mode:"offline",questions:1,materials:1,documents:2,maxDocuments:2,packageBytes:0,
    firestoreReads:0,firestoreWrites:0,registrationReadRequestsEstimate:4,registrationWriteUpperBound:2
  });
  assert.ok(out.packageBytes > 0);
  assert.doesNotMatch(res.stdout,/synthetic/);
});
test("offline refuses mismatched checksum", () => refusal(run(payload(),undefined,"0".repeat(64)),/checksum mismatch/));
test("offline refuses schema mismatch", () => refusal(run({...payload(),schemaVersion:1}),/schemaVersion 2/));
test("offline refuses original bodies", () => {
  const p=payload();p.questions[0].kind="原題";p.questions[0].originalId="o";
  refusal(run(p),/Original question bodies/);
});
test("offline refuses duplicate question IDs", () => {
  const p=payload();p.questions.push({...p.questions[0]});
  refusal(run(p,["--offline","--max-documents","3"]),/Package format check failed/);
});
test("offline refuses mismatched subject", () => {
  const p=payload();p.questions[0].classification.subject="数学A";
  refusal(run(p),/material\/subject mismatch/);
});
test("offline rejects unsafe figure", () => {
  const p=payload();p.questions[0].figure={svg:"<svg><script/></svg>",alt:"synthetic"};
  refusal(run(p),/Package format check failed/);
});
test("offline requires a positive bounded budget", () => {
  for(const flags of [["--offline"],["--offline","--max-documents","0"],["--offline","--max-documents","3001"],["--offline","--max-documents","1e2"]])
    refusal(run(payload(),flags),/--max-documents/);
});
test("budget exceeded before any Firebase access in either mode", () => {
  for(const flags of [["--offline","--max-documents","1"],["--apply","--project","pc-challenge-7245a","--max-documents","1"]])
    refusal(run(payload(),flags),/document budget/);
});
test("offline is incompatible with project or apply", () => {
  for (const flag of [["--apply"],["--project","pc-challenge-7245a"]])
    refusal(run(payload(),["--offline","--max-documents","2",...flag]),/cannot be combined/);
});
test("1,368 synthetic questions require one material and no Firebase operations for preflight", () => {
  const p=payload();p.questions=Array.from({length:1368},(_,i)=>({...p.questions[0],id:"synthetic-q"+i}));
  const res=run(p,["--offline","--max-documents","1400"]);
  assert.equal(res.status,0,res.stderr);
  const out=JSON.parse(res.stdout);
  assert.equal(out.questions,1368);
  assert.equal(out.firestoreReads,0);
  assert.equal(out.firestoreWrites,0);
  assert.equal(out.registrationReadRequestsEstimate,1371);
  assert.equal(out.registrationWriteUpperBound,1369);
});

test("offline refuses invalid Firestore document IDs", () => {
  for (const id of ["..", "__reserved__", "a".repeat(1501)]) {
    const p=payload();p.questions[0].id=id;
    refusal(run(p),/Invalid Firestore document ID/);
  }
});
