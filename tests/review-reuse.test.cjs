// 5min Review reuse of approved catalog questions (教材から作成) and the rule-based similar-question search
// (写真から作成). Synthetic questions only.
const assert = require("node:assert/strict");
const {test} = require("node:test");
const core = require("../review-studio-core.js");
const match = require("../review-match.js");

const q = (id, extra = {}) => ({id, subject:"数学Ⅱ", materialId:"m2", chapter:"章1", section:"節1", subunit:"小単元1", kind:"類題",
  originalId:"O1", problemNumber:"P1", text:"合成問題 " + id + "：$1+1$ を計算せよ。", choices:["2", "3", "4", "5"], answer:0,
  explanation:"合成解説", mathFormat:"texlite1", published:true, ...extra});

test("a catalog question becomes a 4-choice item; the answer stays in the key only", () => {
  const {question, key} = core.fromBank(q("a", {answer:2}));
  assert.equal(question.format, "final");
  assert.equal(question.blanks.length, 1);
  assert.equal(question.blanks[0].answer, undefined);
  assert.equal(key.blanks[0].answer, 2);
  const graded = core.grade([key], [["2"]]);
  assert.equal(graded[0].correct, 1);
  assert.equal(core.grade([key], [["0"]])[0].blanks[0].status, "incorrect");
  assert.equal(core.fromBank(q("b", {mathFormat:undefined})).question.mathFormat, "");
  assert.throws(() => core.fromBank(q("c", {answer:7})), /読み込めません/);
  assert.throws(() => core.fromBank(q("d", {choices:["1"]})), /読み込めません/);
});

test("a bank delivery holds references only (no text, choices, answers or explanations)", () => {
  const d = core.buildBankDelivery([q("a"), q("b", {subunit:"小単元2"})], {minutes:5});
  assert.deepEqual(Object.keys(d).sort(), ["minutes", "n", "refs", "source", "title"]);
  assert.deepEqual(d.refs, [{s:"数学Ⅱ", m:"m2", q:"a"}, {s:"数学Ⅱ", m:"m2", q:"b"}]);
  assert.equal(d.source, "bank");
  assert.equal(d.title, "小単元1・小単元2");
  assert.ok(!JSON.stringify(d).includes("合成"));
  assert.equal(core.buildBankDelivery([q("a")], {title:"復習"}).title, "復習");
  assert.throws(() => core.buildBankDelivery([], {}), /1〜10/);
  assert.throws(() => core.buildBankDelivery([q("a"), q("a")], {}), /2回/);
  assert.throws(() => core.buildBankDelivery([q("a")], {minutes:0}), /制限時間/);
  assert.throws(() => core.buildBankDelivery(Array.from({length:11}, (_, i) => q("x" + i)), {}), /1〜10/);
  assert.deepEqual(core.bankRefs({refs:[{s:"a", m:"b", q:"c"}, {s:"", m:"b", q:"c"}, null, {s:"a", m:"b"}]}), [{s:"a", m:"b", q:"c"}]);
});

test("outline, filters and 出題形式 families come from metadata only", () => {
  const meta = [q("a"), q("b", {originalId:"O2"}), q("c", {section:"節2", subunit:"小単元3", originalId:"O3", kind:"演習"}), q("d", {originalId:null})];
  const tree = core.outline(meta);
  assert.equal(tree.length, 1);
  assert.deepEqual(tree[0].sections.map(s => [s.name, s.count]), [["節1", 3], ["節2", 1]]);
  assert.equal(core.filterBank(meta, {section:"節1"}).length, 3);
  assert.deepEqual(core.filterBank(meta, {family:"o:O1"}).map(x => x.id), ["a"]);
  assert.deepEqual(core.filterBank(meta, {kind:"演習"}).map(x => x.id), ["c"]);
  assert.equal(core.familyOf(q("d", {originalId:null})), "q:d");
});

test("random choice prefers different 出題形式 and leaves recently delivered questions for last", () => {
  const pool = [q("a1", {originalId:"A"}), q("a2", {originalId:"A"}), q("b1", {originalId:"B"}), q("c1", {originalId:"C"})];
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20; i++) {
    const two = core.pickRandom(pool, 2, {rand});
    assert.equal(new Set(two.map(core.familyOf)).size, 2);
  }
  const pick = core.pickRandom(pool, 3, {exclude:new Set(["b1", "c1"]), rand});
  assert.deepEqual(pick.slice(0, 1).map(x => x.originalId), ["A"]);
  assert.ok(pick.filter(x => x.originalId === "A").length === 2, "fills from the same family before recent ones");
  assert.equal(core.pickRandom(pool, 9, {rand}).length, 4);
});

const bank = [
  q("f1", {originalId:"F", text:"整式 $P(x)=x^3-2x^2+ax+6$ が $x-1$ で割り切れるとき、定数 $a$ の値を求めよ。", explanation:"因数定理より $P(1)=0$"}),
  q("f2", {originalId:"F", text:"整式 $P(x)=x^3+ax^2-x+2$ が $x+2$ で割り切れるとき、$a$ の値を求めよ。", explanation:"因数定理"}),
  q("l1", {originalId:"L", text:"$\\log_2 8 + \\log_2 4$ の値を求めよ。", explanation:"対数の性質"}),
  q("p1", {originalId:"P", text:"5人を1列に並べる並べ方は何通りあるか。", explanation:"順列"}),
  q("d1", {originalId:"D", text:"$x^2-4x+k=0$ が異なる2つの実数解をもつような $k$ の値の範囲を求めよ。", explanation:"判別式 $D>0$"}),
];

test("similar questions are ranked by structure and solution method, one per 出題形式", () => {
  const top = match.rank("整式 x^3+2x^2-5x+k が x-2 で割り切れるように k を定めよ。", bank, {limit:3});
  assert.equal(top[0].family, "o:F");
  assert.equal(top[0].siblings, 2);
  assert.ok(top[0].reasons.includes("因数定理"));
  assert.equal(new Set(top.map(r => r.family)).size, top.length);
  assert.equal(match.rank("2次方程式 x^2+2mx+m+2=0 が実数解をもつ m の範囲を求めよ", bank)[0].family, "o:D");
  assert.equal(match.rank("6人を円形に並べる方法は何通りあるか", bank)[0].family, "o:P");
  assert.equal(match.rank("log_3 27 - log_3 9 の値", bank)[0].family, "o:L");
  // Same words, different mathematics: the structure decides.
  const words = match.rank("次の値を求めよ。$\\log_5 25$", bank);
  assert.equal(words[0].family, "o:L");
});

test("units are ranked from names in the metadata so only a few unit files are read", () => {
  const meta = [
    {id:"1", chapter:"式と証明", section:"式と計算", subunit:"整式の除法"},
    {id:"2", chapter:"複素数と方程式", section:"高次方程式", subunit:"剰余の定理と因数定理"},
    {id:"3", chapter:"指数関数と対数関数", section:"対数関数", subunit:"対数の性質"},
  ];
  assert.equal(match.rankUnits("x-2 で割り切れる、剰余の定理", meta, 1)[0].subunit, "剰余の定理と因数定理");
  assert.equal(match.rankUnits("log_2 8 を求めよ 対数", meta, 1)[0].subunit, "対数の性質");
  assert.equal(match.rankUnits("何か", meta, 2).length, 2);
});

test("BB SPECTRA exports are read for text and hints only", () => {
  const spectra = {problems:[{label:"1(1)", problem_text:["整式 P(x) を x-1 で割った余り"], conditions:["P(1)=3"], explanations:["剰余の定理"],
    classification_candidates:[{course:"数学Ⅱ"}], original_reference:"secret-ref"}]};
  const [p] = match.fromSpectra(JSON.stringify(spectra));
  assert.equal(p.text, "整式 P(x) を x-1 で割った余り\nP(1)=3");
  assert.deepEqual(p.hints, ["数学Ⅱ"]);
  assert.ok(!JSON.stringify(p).includes("secret-ref"));
  const qs = match.fromSpectra({schemaVersion:1, questions:[{id:"spectra-x", text:"問題文", explanation:"解説", classification:{subject:"数学A", chapter:"場合の数と確率"}}]});
  assert.deepEqual(qs[0].hints, ["数学A", "場合の数と確率"]);
  assert.throws(() => match.fromSpectra({problems:[]}), /問題文が見つかりません/);
});

test("P2: a BB QUANTUM intake request row (数学A), checked before it is saved", () => {
  const base = {subject:"数学A", materialId:"m-a", chapter:"場合の数と確率", subunit:"順列", text:"合成問題：\r\n5人を並べる。", answer:"120", explanation:"5!"};
  const {row, problems} = match.quantumRequest(base, "mp-1a2b3c4d");
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(row), ["subject", "materialId", "chapter", "subunit", "id", "text", "answer", "explanation"]);
  assert.equal(row.text, "合成問題：\n5人を並べる。");
  assert.match(match.quantumRequest({...base, subject:"数学Ⅱ"}, "mp-1").problems.join(), /数学A/);
  assert.match(match.quantumRequest({...base, answer:" "}, "mp-1").problems.join(), /正答/);
  assert.match(match.quantumRequest(base, "bad id!").problems.join(), /原題ID/);
});

test("P3: answered catalog questions become learning records (blank answers are skipped)", () => {
  const parts = [q("a", {answer:1}), q("b", {answer:0}), q("c")].map(x => core.fromBank(x).question);
  const rows = core.historyRows("d-1", parts, [["1"], ["3"], [""]]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => [r.questionId, r.selected, r.correct]), [["a", 1, true], ["b", 3, false]]);
  assert.equal(rows[0].reviewKey, "rv:d-1");
  assert.equal(rows[0].materialId, "m2");
  assert.ok(!("text" in rows[0]) && !("answer" in rows[0]));
  assert.deepEqual(core.historyRows("d", parts, [["9"], ["x"], []]), []);
});
