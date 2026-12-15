// Trusted grading primitives for the numeric 5min Review. The service will own the result of prepare().
const {createHash} = require("node:crypto");
const {question,mark} = require("../review-preview.js");
const {releaseApproval} = require("../question-bank-build.cjs");

function prepare({minutes, questions}) {
  if (![3,5].includes(minutes) || !Array.isArray(questions) || questions.length<1 || questions.length>2) {
    throw Error("制限時間は3分または5分、出題は1問または2問です。");
  }
  const items=questions.map(item=>{
    if (typeof item.id!=="string" || !item.id.trim() || typeof item.originalId!=="string" || !item.originalId.trim() ||
        typeof item.stem!=="string" || item.stem.length>4000 || typeof item.solution!=="string" || item.solution.length>8000 ||
        typeof item.key!=="string" || item.key.length>350) throw Error("教材IDと設問を確認してください。");
    const parsed=question(item.stem,item.solution,item.key);
    return {id:item.id,originalId:item.originalId,...parsed};
  });
  if (new Set(items.map(q=>q.id)).size!==items.length) throw Error("問題IDが重複しています。");
  return {minutes,items};
}

const digest = q => createHash("sha256").update(JSON.stringify([q.id,q.originalId,q.stem,q.solution,q.fields,q.answers])).digest("hex");

function approvedReview(draft, ledger) {
  const review=prepare(draft);
  for (const q of review.items) {
    const matches=ledger.filter(row=>row.id===q.id);
    if (matches.length!==1 || !releaseApproval(matches[0]) || matches[0].snapshotHash!==digest(q)) {
      throw Error("現在の問題・正答・模範解答に対応する独立検証と教員承認が必要です。");
    }
  }
  return review;
}

const studentPayload = review => ({
  minutes:review.minutes,
  questions:review.items.map(({id,stem,fields})=>({id,stem,fields:[...fields]}))
});

function grade(review, responses) {
  if (!Array.isArray(responses) || responses.length!==review.items.length) throw Error("提出した問題数を確認してください。");
  return review.items.map((q,i)=>{
    if (!Array.isArray(responses[i]) || responses[i].length!==q.fields.length ||
        responses[i].some(value=>typeof value!=="string" || value.length>32)) throw Error("提出した空欄を確認してください。");
    return {id:q.id, blanks:mark(q,responses[i]), solution:q.solution};
  });
}

module.exports={prepare,digest,approvedReview,studentPayload,grade};
