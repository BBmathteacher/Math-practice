"use strict";
const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {generateKeyPairSync, sign} = require("node:crypto");
const {createServer} = require("node:http");
const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {getAuth} = require("firebase-admin/auth");
const {checkImport} = require("../import-check");
const {fingerprint} = require("../server/publication.cjs");
const {stageApproval} = require("../server/provision.cjs");
const {publicationHandler} = require("../server/http.cjs");

const projectId = "demo-bb-publication";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
for (const host of [firestoreHost, authHost]) assert.match(host || "", /^127\.0\.0\.1:\d+$/);
const app = initializeApp({projectId});
const db = getFirestore(app);
const keys = generateKeyPairSync("rsa", {modulusLength: 2048});
const other = generateKeyPairSync("rsa", {modulusLength: 2048});
const server = createServer(publicationHandler(getAuth(app), db));
const payload = {schemaVersion: 2, generatedBy: "bb-quantum",
  materials: [{id: "fixture-material", title: "Synthetic", subject: "数学Ⅱ", chapter: "検証"}],
  questions: [{id: "fixture-question", materialId: "fixture-material", originalId: "fixture", kind: "原題",
    text: "1 + 1", choices: ["1","2","3","4"], answer: 1, explanation: "synthetic",
    classification: {subject: "数学Ⅱ", chapter: "検証", section: "検証", subunit: "検証"},
    source: {system: "bb-quantum", verification: "pass", approvalId: "approval-1", contentHash: "a".repeat(64)}}]};
const draft = db.collection("mathPracticeQuestions").doc("fixture-question");
const material = db.collection("mathPracticeMaterials").doc("fixture-material");
const trust = db.collection("publicationTrust").doc("key-1");
let token, endpoint, student;
function envelope(packageData = payload, key = keys.privateKey) {
  const raw = Buffer.from(JSON.stringify(packageData));
  return {format: "bb-quantum-signed-v1", algorithm: "RS256", payload: raw.toString("base64"),
    signature: sign("RSA-SHA256", raw, key).toString("base64")};
}
const signed = envelope();
const digest = fingerprint(Buffer.from(signed.payload, "base64"));
const approval = db.collection("publicationApprovals").doc(digest).collection("questions").doc("fixture-question");
async function account(email, role) {
  const result = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email, password:"fixture-temporary-login", returnSecureToken:true})
  });
  assert.equal(result.status, 200);
  const user = await result.json();
  await db.collection("users").doc(user.localId).set({role});
  return user.idToken;
}
async function request(body, auth = token) {
  const headers = {"Content-Type":"application/json"};
  if (auth) headers.Authorization = "Bearer " + auth;
  const response = await fetch(endpoint, {method: "POST", headers, body:JSON.stringify(body)});
  return {status: response.status, ...(await response.json())};
}
async function firestoreWrite(path, fields) {
  return fetch(`http://${firestoreHost}/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
    method:"PATCH", headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
    body:JSON.stringify({fields})
  });
}
before(async () => {
  [token, student] = await Promise.all([account("teacher@example.invalid","teacher"), account("student@example.invalid","student")]);
  await trust.set({status:"active", publicKey: keys.publicKey.export({type:"spki",format:"pem"})});
  await stageApproval(db, signed, {
    digest, issuedAt: new Date().toISOString(), questions: [{id:"fixture-question", approvalId:"approval-1", contentHash:"a".repeat(64)}]
  });
  await Promise.all([draft.set(checkImport(payload).rows[0]), material.set({
    title:"Synthetic", unit:"数学Ⅱ", subject:"数学Ⅱ", chapter:"検証", published:false
  })]);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${server.address().port}/api/publication`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  await db.terminate();
  await deleteApp(app);
});
test("rejects an unsigned package", async () => assert.equal((await request(payload)).error,"signature_required"));
test("rejects a signature from an unknown key", async () => assert.equal((await request(envelope(payload,other.privateKey))).error,"bad_signature"));
test("rejects bytes changed after signing", async () => {
  const changed = structuredClone(payload);
  changed.questions[0].text = "changed";
  assert.equal((await request({...signed,payload:envelope(changed).payload})).error,"bad_signature");
});
test("rejects a re-signed change after approval", async () => {
  const changed = structuredClone(payload);
  changed.questions[0].text = "changed";
  assert.equal((await request(envelope(changed))).error,"unapproved");
});
test("rejects approved package when the stored draft changed", async () => {
  const original = (await draft.get()).data();
  await draft.update({text:"edited"});
  try { assert.equal((await request(signed)).error,"content_changed"); }
  finally { await draft.set(original); }
});
test("rejects a revoked key", async () => {
  await trust.update({status:"revoked"});
  try { assert.equal((await request(signed)).error,"inactive_key"); }
  finally { await trust.update({status:"active"}); }
});
test("rejects an approval withdrawn or superseded by the operator", async () => {
  const current = db.collection("publicationCurrent").doc("fixture-question");
  const original = (await current.get()).data();
  await current.update({revoked:true, issuedAt:new Date()});
  try { assert.equal((await request(signed)).error,"unapproved"); }
  finally { await current.set(original); }
});
test("rejects an expired approval lease", async () => {
  const original = (await approval.get()).data();
  await approval.update({expiresAt:new Date(0)});
  try { assert.equal((await request(signed)).error,"unapproved"); }
  finally { await approval.set(original); }
});
test("client flags and direct writes cannot publish or create trust", async () => {
  const flags = {published:{booleanValue:true}, verified:{booleanValue:true}};
  for (const path of ["mathPracticeQuestions/fixture-question","mathPracticeQuestions/new-fixture",
    "mathPracticeMaterials/fixture-material","publicationTrust/forged","publicationCurrent/fixture-question",
    `publicationApprovals/${digest}/questions/fixture-question`]) {
    assert.equal((await firestoreWrite(path, flags)).status,403,path);
  }
  assert.equal((await request({...signed, uid:"teacher", verified:true},student)).status,403);
  assert.equal((await request(signed,null)).status,401);
});
test("signed approved package publishes once", async () => {
  // The original draft importer and canonical signing can order source keys differently.
  const source = payload.questions[0].source;
  await draft.update({sourceJson:JSON.stringify(Object.fromEntries(Object.entries(source).reverse()))});
  const results = await Promise.all([request(signed),request(signed)]);
  assert.deepEqual(results.map(x=>x.status),[200,200]);
  assert.equal(results.reduce((n,x)=>n+x.published,0),1);
  assert.equal((await draft.get()).data().published,true);
  assert.equal((await material.get()).data().published,true);
  assert.equal((await firestoreWrite("mathPracticeQuestions/fixture-question",{text:{stringValue:"changed"},published:{booleanValue:true}})).status,403);
});
