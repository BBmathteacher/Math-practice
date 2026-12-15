const assert = require("node:assert/strict");
const {prepare,digest,approvedReview,studentPayload,grade} = require("../scripts/review-grading.cjs");
const draft={minutes:3,questions:[{id:"synthetic",originalId:"synthetic-original",stem:"{{ア}}、{{イ}}、{{ウ}}",
  key:"-12,0.5,3",solution:"合成模範解答"}]};
const hash=digest(prepare(draft).items[0]);
const ledger=[{id:"synthetic",approved:true,snapshotHash:hash,quality:{
  snapshotHash:hash, designVersion:"1",assessmentVersion:"1",
  approval:{decision:"approved",snapshotHash:hash,designVersion:"1",assessmentVersion:"1"},
  checks:Object.fromEntries(["question","answer","transformations","method","pedagogy","clarity","rendering"].map(k=>[k,"pass"]))
}}];
const review=approvedReview(draft,ledger);
assert.deepEqual(studentPayload(review),{minutes:3,questions:[{id:"synthetic",stem:draft.questions[0].stem,fields:["ア","イ","ウ"]}]});
assert.deepEqual(grade(review,[["−１２",".５０",""]])[0].blanks.map(b=>b.status),["correct","correct","blank"]);
assert.throws(()=>approvedReview({...draft,questions:[{...draft.questions[0],solution:"更新後の合成解答"}]},ledger),/教員承認/);
assert.throws(()=>approvedReview(draft,[]),/教員承認/);
assert.throws(()=>grade(review,[["-12"]]),/空欄/);
assert.throws(()=>prepare({...draft,minutes:4}),/制限時間/);
