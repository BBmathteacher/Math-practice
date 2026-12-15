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

test("a retry after a later chunk fails preserves the previously committed document", async () => {
  const saved = new Map();
  let fail = false;
  const db = {
    collection: () => ({doc: id => id}),
    runTransaction: async operation => {
      const pending = new Map();
      const count = await operation({
        get: async id => ({exists: saved.has(id)}),
        set: (id, data) => pending.set(id, data)
      });
      if (fail) throw Error("simulated commit failure");
      for (const [id, value] of pending) saved.set(id, value);
      return count;
    }
  };
  const first = [{id: "first", text: "first version"}];
  const second = [{id: "second", text: "second version"}];
  assert.equal(await registerPrivateChunk(db, "questions", first), 1);
  fail = true;
  await assert.rejects(registerPrivateChunk(db, "questions", second), /simulated commit failure/);
  assert.equal(saved.has("second"), false);
  fail = false;
  assert.equal(await registerPrivateChunk(db, "questions", first), 0);
  assert.equal(await registerPrivateChunk(db, "questions", second), 1);
  assert.equal(saved.size, 2);
});
