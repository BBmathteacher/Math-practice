const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const {join} = require("node:path");
const {select} = require("../firebase-target.js");

const config = {projectId:"pc-challenge-7245a",apiKey:"fixture",appId:"1:934399403639:web:244676621ff6c0da72c872",authDomain:"pc-challenge-7245a.firebaseapp.com"};
const publicHost = {hostname:"bbmathteacher.github.io",search:""};
const localEmulator = {hostname:"127.0.0.1",search:"?emulator=1"};

test("only the dedicated project can initialize on the published host",()=>{
  assert.deepEqual(select(config,publicHost),{config,emulator:false});
  assert.throws(()=>select(null,publicHost),/Web設定/);
  assert.throws(()=>select({...config,authDomain:"wrong.invalid"},publicHost),/Webアプリ/);
  assert.throws(()=>select({...config,appId:"wrong"},publicHost),/Webアプリ/);
  for(const projectId of ["another-project","demo-mp-final",undefined]) {
    assert.throws(()=>select({...config,projectId},publicHost),/プロジェクト/);
  }
});
test("the emulator is limited to a loopback host and a demo project",()=>{
  assert.equal(select({...config,projectId:"demo-mp-final"},localEmulator).emulator,true);
  assert.throws(()=>select(config,localEmulator),/プロジェクト/);
  assert.throws(()=>select(config,{...publicHost,search:"?emulator=1"}),/ローカル/);
});


test("the checked-in Web config targets the registered app without Analytics or Storage",()=>{
  const window = {};
  runInNewContext(readFileSync(join(__dirname,"../firebase-config.js"),"utf8"),{window});
  const deployed = select(window.MATH_PRACTICE_FIREBASE_CONFIG,publicHost).config;
  assert.equal(deployed.projectId,config.projectId);
  assert.equal(deployed.appId,config.appId);
  assert.equal("storageBucket" in deployed,false);
  assert.equal("measurementId" in deployed,false);
});
