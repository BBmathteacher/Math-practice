const test = require("node:test");
const assert = require("node:assert/strict");
const {select} = require("../firebase-target.js");

const config = {projectId:"pc-challenge-7245a",apiKey:"fixture",appId:"fixture",authDomain:"fixture.invalid"};
const publicHost = {hostname:"bbmathteacher.github.io",search:""};
const localEmulator = {hostname:"127.0.0.1",search:"?emulator=1"};

test("only the dedicated project can initialize on the published host",()=>{
  assert.deepEqual(select(config,publicHost),{config,emulator:false});
  assert.throws(()=>select(null,publicHost),/Web設定/);
  for(const projectId of ["another-project","demo-mp-final",undefined]) {
    assert.throws(()=>select({...config,projectId},publicHost),/プロジェクト/);
  }
});
test("the emulator is limited to a loopback host and a demo project",()=>{
  assert.equal(select({...config,projectId:"demo-mp-final"},localEmulator).emulator,true);
  assert.throws(()=>select(config,localEmulator),/プロジェクト/);
  assert.throws(()=>select(config,{...publicHost,search:"?emulator=1"}),/ローカル/);
});
