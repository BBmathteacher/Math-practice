const {test} = require("node:test");
const assert = require("node:assert/strict");
const {registerPrivateChunk} = require("../import-check");

test("existing documents are preserved and new questions are always private", async () => {
  const old = {text: "approved original", published: true};
  const saved = new Map([["existing", old]]);
  const db = {
    collection: () => ({doc: id => id}),
    runTransaction: operation => operation({
      get: async id => ({exists: saved.has(id)}),
      set: (id, data) => saved.set(id, data)
    })
  };
  const rows = [{id: "existing", text: "other"}, {id: "new", text: "new", published: true}];
  assert.equal(await registerPrivateChunk(db, "questions", rows), 1);
  assert.equal(await registerPrivateChunk(db, "questions", rows), 0);
  assert.equal(saved.get("existing"), old);
  assert.equal(saved.get("new").published, false);
});
