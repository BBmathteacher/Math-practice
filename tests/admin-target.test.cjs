// Admin scripts: key files are refused; only a keyless federation configuration (external_account) is accepted.
const test = require("node:test");
const assert = require("node:assert");
const {credentialFile, connect} = require("../scripts/admin-target.cjs");

const reader = body => () => body;
test("no credential file is fine", () => assert.strictEqual(credentialFile(undefined), null));
test("a service-account key is refused", () => {
  assert.throws(() => credentialFile("k.json", reader(JSON.stringify({type: "service_account", private_key: "x"}))), /not a key file/);
});
test("an unreadable or unknown file is refused", () => {
  assert.throws(() => credentialFile("k.json", () => { throw Error("ENOENT"); }), /not a key file/);
  assert.throws(() => credentialFile("k.json", reader("{}")), /not a key file/);
  assert.throws(() => credentialFile("k.json", reader(JSON.stringify({type: "authorized_user"}))), /not a key file/);
});
test("a Workload Identity Federation configuration is accepted", () => {
  assert.strictEqual(credentialFile("wif.json", reader(JSON.stringify({type: "external_account", audience: "a"}))), "external_account");
});
test("project guard is unchanged", () => {
  assert.throws(() => connect("bb-education-cf310"), /shared BB Education project/);
  assert.throws(() => connect("other-project"), /not allowed/);
});
