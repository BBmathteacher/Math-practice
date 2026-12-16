// 5min Review studio: item checks, approval hash, answer-free delivery payload, grading and teacher summary.
// Synthetic content only.
const assert = require("node:assert/strict");
const {test} = require("node:test");
const core = require("../review-studio-core.js");

const guided = {format:"guided", stem:"$x^2-5x+6=0$ の解は $x=$ {{ア}}, {{イ}}。符号は {{ウ}}。",
  blanks:[{kind:"number", answer:"2"}, {kind:"number", answer:"３"}, {kind:"choice", choices:["正", "負"], answer:0}],
  solution:"方針：因数分解する。\n途中式：$(x-2)(x-3)=0$\n答え：$x=2, 3$"};
const final = {format:"final", stem:"$\\frac{3}{4}$ を小数で表しなさい。", blanks:[{kind:"number", answer:"0.75"}], solution:"答え：0.75"};
const approved = (id, content, title = id) => {
  const text = core.serialize(content);
  return {id, title, content:text, hash:"h-" + id, approvedHash:"h-" + id, status:"approved"};
};

test("defaults: two questions and five minutes", () => {
  assert.equal(core.DEFAULTS.questions, 2);
  assert.equal(core.DEFAULTS.minutes, 5);
});

test("valid final-answer and guided items pass the automatic checks", () => {
  assert.deepEqual(core.check(guided, {title:"二次方程式", origin:"own"}), []);
  assert.deepEqual(core.check(final, {title:"小数", origin:"variant"}), []);
});

test("checks catch structural mistakes", () => {
  const has = (content, meta, pattern) => assert.ok(core.check(content, meta).some(p => pattern.test(p)), String(pattern));
  has({...guided, stem:"{{ア}} と {{ウ}}"}, {}, /順に/);
  has({...guided, stem:"{{ア}} {{ア}} {{イ}}"}, {}, /2回以上/);
  has({...guided, stem:"空欄なし"}, {}, /誘導付き形式/);
  has({...final, stem:"答えは {{ア}}"}, {}, /最終解答のみ/);
  has({...final, blanks:[{kind:"number", answer:"1/2"}]}, {}, /整数または小数/);
  has({...final, blanks:[{kind:"choice", choices:["A"], answer:0}]}, {}, /2つ以上/);
  has({...final, blanks:[{kind:"choice", choices:["A", "A"], answer:0}]}, {}, /同じ選択肢/);
  has({...final, blanks:[{kind:"choice", choices:["A", "B"], answer:5}]}, {}, /正しい選択肢/);
  has({...final, solution:""}, {}, /解説/);
  has({...final, stem:"$x^2 を計算"}, {}, /\$ が閉じて/);
  has(final, {title:"", origin:"own"}, /題名/);
  has(final, {title:"原題", origin:"original", rightsConfirmed:false}, /利用権限/);
  assert.deepEqual(core.check(final, {title:"原題", origin:"original", rightsConfirmed:true}), []);
});

test("approval hash follows the content and only the content", async () => {
  const a = await core.digest(guided);
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.equal(await core.digest(JSON.parse(core.serialize(guided))), a, "stable after a save/load round trip");
  assert.equal(await core.digest({...guided, blanks:[{kind:"number", answer:"2.0"}, guided.blanks[1], guided.blanks[2]]}), a, "same number, same hash");
  assert.notEqual(await core.digest({...guided, solution:guided.solution + "。"}), a);
  assert.notEqual(await core.digest({...guided, blanks:[{kind:"number", answer:"-2"}, guided.blanks[1], guided.blanks[2]]}), a);
  assert.notEqual(await core.digest({...guided, blanks:[guided.blanks[0], guided.blanks[1], {...guided.blanks[2], answer:1}]}), a);
});

test("the delivered questions carry no answers and no solutions", () => {
  const built = core.buildDelivery([approved("q1", guided), approved("q2", final)], {minutes:5});
  assert.equal(built.public.n, 2);
  assert.equal(built.public.minutes, 5);
  assert.deepEqual(built.public.itemIds, ["q1", "q2"]);
  assert.deepEqual(built.public.hashes, ["h-q1", "h-q2"]);
  const text = JSON.stringify(built.public);
  assert.doesNotMatch(text, /"answer"/);
  assert.doesNotMatch(text, /因数分解|答え：/);
  assert.deepEqual(built.public.questions[0].blanks[2], {label:"ウ", kind:"choice", choices:["正", "負"]});
  const key = JSON.parse(built.key);
  assert.equal(key[0].blanks[1].answer, "3", "full-width answer normalised");
  assert.match(key[1].solution, /0\.75/);
});

test("only approved, unchanged items are delivered; count and minutes are limited", () => {
  assert.throws(() => core.buildDelivery([{...approved("q1", guided), status:"draft"}]), /承認済み/);
  assert.throws(() => core.buildDelivery([{...approved("q1", guided), hash:"changed"}]), /承認済み/);
  assert.throws(() => core.buildDelivery([approved("q1", guided), approved("q1", guided)]), /同じ問題/);
  assert.throws(() => core.buildDelivery([]), /1〜10/);
  assert.throws(() => core.buildDelivery(Array.from({length:11}, (_, i) => approved("q" + i, final))), /1〜10/);
  assert.throws(() => core.buildDelivery([approved("q1", final)], {minutes:0}), /制限時間/);
  assert.throws(() => core.buildDelivery([approved("q1", {...final, solution:""})]), /検査/);
  assert.equal(core.buildDelivery(Array.from({length:10}, (_, i) => approved("q" + i, final)), {minutes:60}).public.n, 10);
});

test("grading: numbers (sign, decimal, full width), choices and blanks", () => {
  const key = JSON.parse(core.buildDelivery([approved("q1", guided), approved("q2", final)]).key);
  const g = core.grade(key, [["２", "3.0", "1"], [".750"]]);
  assert.deepEqual(g[0].blanks.map(b => b.status), ["correct", "correct", "incorrect"]);
  assert.deepEqual(g[1].blanks.map(b => b.status), ["correct"]);
  assert.deepEqual(core.grade(key, [["", "x", ""], []]).flatMap(q => q.blanks.map(b => b.status)), ["blank", "incorrect", "blank", "blank"]);
  assert.equal(core.markBlank({kind:"number", answer:"-3"}, "－3"), "correct");
  assert.equal(core.markBlank({kind:"number", answer:"0"}, "-0"), "correct");
});

test("responses are encoded compactly and invalid choice values are dropped", () => {
  const built = core.buildDelivery([approved("q1", guided)]);
  const text = core.encodeResponses(built.public, [["2", " 3 ", "7"]]);
  assert.deepEqual(core.decodeResponses(text), [["2", "3", ""]]);
  assert.ok(text.length < 100);
  assert.deepEqual(core.decodeResponses("not json"), []);
});

test("teacher summary is computed from raw responses, by seat, with per-blank rates and common wrong answers", () => {
  const built = core.buildDelivery([approved("q1", guided), approved("q2", final)]);
  const key = JSON.parse(built.key);
  const subs = [
    {uid:"u3", seat:3, answers:core.encodeResponses(built.public, [["2", "3", "0"], ["0.75"]])},
    {uid:"u1", seat:1, answers:core.encodeResponses(built.public, [["2", "4", "1"], [""]])},
    {uid:"u2", seat:2, answers:core.encodeResponses(built.public, [["-2", "4", "0"], ["0.7"]])}
  ];
  const sum = core.summarize(key, subs, 5);
  assert.equal(sum.submitted, 3);
  assert.equal(sum.notSubmitted, 2);
  assert.deepEqual(sum.students.map(s => s.seat), [1, 2, 3]);
  assert.deepEqual(sum.students.map(s => s.correct), [1, 1, 4]);
  assert.equal(sum.blanks[0][0].rate, 67);
  assert.deepEqual(sum.blanks[0][1].commonWrong, [["4", 2]]);
  assert.equal(sum.blanks[1][0].blank, 1);
  assert.equal(core.summarize(key, [], null).notSubmitted, null, "unknown roster stays unknown (not 0)");
});

test("an attempt ends at the earlier of its own limit and the delivery end", () => {
  assert.equal(core.deadline(1000, 5, 10 ** 9), 301000);
  assert.equal(core.deadline(1000, 5, 2000), 2000);
});

test("stem segments place the blanks in order", () => {
  const parts = core.segments("a {{ア}} b {{イ}}");
  assert.deepEqual(parts.map(p => p.blank ?? p.text), ["a ", 0, " b ", 1]);
  assert.deepEqual(core.segments("no blanks").map(p => p.text), ["no blanks"]);
});
