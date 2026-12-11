const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(require("node:path").resolve(__dirname, "../app.js"), "utf8");
const sync = source.slice(source.indexOf("  function publishedContent"), source.indexOf("  async function loadCloudData"));
const {publishedContent, readAttempts} = vm.runInNewContext(sync + "\n({publishedContent,readAttempts})");
const snap = (rows, fromCache = false) => ({
  metadata:{fromCache}, docs:rows.map(([id,data])=>({id,data:()=>data})),
});
const material = ["m",{published:true}];
const question = ["q",{materialId:"m",published:true,text:"初版"}];

test("publication follows parent and question publish, unpublish, update and delete", () => {
  const texts = (materials, questions) => Array.from(publishedContent(snap(materials),snap(questions)).questions, q=>q.text);
  assert.deepEqual(texts([material],[question]), ["初版"]);
  assert.deepEqual(texts([material],[["q",{...question[1],text:"改訂版"}]]), ["改訂版"]);
  assert.deepEqual(texts([["m",{published:false}]],[question]), []);
  assert.deepEqual(texts([material],[["q",{...question[1],published:false}]]), []);
  assert.deepEqual(texts([],[question]), []);
  assert.deepEqual(texts([material],[]), []);
  assert.deepEqual(texts([material],[question]), ["初版"]);
});

test("either cached snapshot blocks publication regardless of previous content", () => {
  assert.equal(publishedContent(snap([material],true),snap([question])), null);
  assert.equal(publishedContent(snap([material]),snap([question],true)), null);
  assert.equal(publishedContent(null,snap([question])), null);
});

test("an unavailable history index falls back to a complete history read", async () => {
  const cursor = {seconds:1, nanoseconds:1};
  const snapshot = {docs:[]};
  const query = {where:(key,op,value)=>{
    assert.equal(key, "createdAt"); assert.equal(op, ">="); assert.equal(value, cursor);
    return {get:async()=>{throw Error("index unavailable");}};
  }, get:async()=>snapshot};
  const result = await readAttempts(query, {cursor});
  assert.equal(result.incremental, false);
  assert.equal(result.snapshot, snapshot);
});


test("an open practice loses content on unpublish and on cached snapshots", () => {
  const callbacks = {};
  const query = name => ({
    where: (...args) => {
      assert.deepEqual(args, ["published", "==", true]);
      return {onSnapshot: (options, changed) => {
        assert.equal(options.includeMetadataChanges, true);
        callbacks[name] = changed;
        return () => {};
      }};
    },
  });
  let hidden = false, clears = 0;
  const scope = {
    data:{materials:[],questions:[]}, syncSession:{},
    cloud:()=>({collection:query}), reviewedUnit:(_,v)=>v,
    $:()=>({replaceChildren:()=>{clears++;},classList:{contains:()=>hidden}}),
    show:()=>{hidden=true;}, renderStudent:()=>{}, setCloudStatus:()=>{},
    weeklyDialog:{open:false},
  };
  const result = vm.runInNewContext(
    "let activeMaterial,activeQuestions,activeIndex,selectedChoice,cloudReady;" +
    sync + "\nwatchPublication(syncSession)", scope);
  const syncMaterial = callbacks.mathPracticeMaterials, syncQuestion = callbacks.mathPracticeQuestions;
  syncMaterial(snap([material])); syncQuestion(snap([question]));
  assert.equal(scope.data.questions.length, 1);
  hidden = false;
  syncMaterial(snap([]));
  assert.equal(scope.data.questions.length, 0);
  assert.equal(hidden, true);
  assert.ok(clears >= 3);
  syncMaterial(snap([material]));
  hidden = false;
  syncQuestion(snap([question],true));
  assert.equal(scope.data.questions.length, 0);
  assert.equal(hidden,true);
  result();
  syncQuestion(snap([question]));
  assert.equal(scope.data.questions.length, 0);
});
