const assert=require("node:assert/strict");
const {test}=require("node:test");
const {numeric,question,mark}=require("../review-preview.js");

test("normalize signed decimal answers without rounding",()=>{
  assert.equal(numeric(" −００１２.５０ "),"-12.5");
  assert.equal(numeric("-0.000"),"0");
  assert.equal(numeric("+.25"),"0.25");
  assert.equal(numeric("9007199254740993"),"9007199254740993");
  assert.equal(numeric("1e3"),null);
  assert.equal(numeric("1/2"),null);
  assert.equal(numeric(""),null);
});
test("check numerator and denominator separately and distinguish omitted answers",()=>{
  const data=question("分子 {{ア}}、分母 {{イ}}、値 {{ウ}}。","合成結果","-12,25,0.5");
  assert.deepEqual(mark(data,["−12","","0.6"]).map(x=>x.status),["correct","blank","incorrect"]);
});
test("reject gaps, repeated labels and missing answer keys",()=>{
  for(const stem of ["{{イ}}", "{{ア}} と {{ウ}}","{{ア}} と {{ア}}"]) {
    assert.throws(()=>question(stem,"合成解答","1"));
  }
  assert.throws(()=>question("{{ア}}","合成解答",""));
  assert.throws(()=>question("{{ア}}","","1"));
});
