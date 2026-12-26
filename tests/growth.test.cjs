// 課題と成長の計算（growth/）：合成の記録だけで、二重付与・消失・達成の判定・設定を確かめる
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), root = path.join(__dirname, "..");
const E = require("../growth/growth-engine.js"), M = require("../growth/mission-engine.js"), SE = require("../growth/study-engine.js"), CE = require("../growth/creator-engine.js"), box = {}; new Function("window", fs.readFileSync(path.join(root, "growth/growth-config.js"), "utf8"))(box);
const G = box.MathGrowthConfig, X = G.experience, C = G.missions, T0 = E.dayOf("2027-01-04");                      // 月曜
let serial = 0; const copy = x => structuredClone(x), U = JSON.stringify(["数学Ⅰ", "m1", "章", "節", "u1"]);
const row = (day, q, ok, o = {}) => ({id: "r" + serial++, questionId: q, correct: ok, date: E.dateOf(day), answeredAt: day * E.DAY + 3600000 + serial, createdAt: {toMillis: () => day * E.DAY + 3600000 + serial}, subject: "数学Ⅰ", materialId: "m1", chapter: "章", section: "節", subunit: "u1", kind: "類題", ...o});
const xp = s => E.totals(s, X).xp, sumDay = v => E.AXES.reduce((n, a) => n + v[E.at[a]], 0), ledger = (rows, from = T0 - 40, cfg = X) => E.apply(E.empty(), E.daily(rows, cfg, {from}));

test("設定に誤りがなく、学習に必要な機能は解放の対象にできない", () => {
  assert.deepEqual(E.check(G), []);
  const g = copy(G); g.unlocks.items.push({id: "x", gate: "retry", title: "x", lv: 2, state: "ready"}); assert.match(E.check(g).join(), /学習に必要/);
  const h = copy(G); delete h.evolution.stages[4].anyway; assert.match(E.check(h).join(), /anyway/);
});
test("同じ記録を何回入れても、どの順番でも、同じ経験値", () => {
  const rows = []; for (let d = T0 - 20; d <= T0; d++) for (let i = 0; i < 12; i++) rows.push(row(d, "q" + (d * 7 + i * 5) % 90, (d + i) % 3 > 0));
  const s = ledger(rows), n = xp(s); assert.ok(n > 300); assert.equal(xp(ledger([...rows, ...rows].reverse())), n); E.apply(s, E.daily(rows, X, {from: T0 - 40})); assert.equal(xp(s), n);
});
test("2台の端末の台帳を合わせても、失わず、重ならない", () => {
  const a = Array.from({length: 10}, (_, i) => row(T0, "a" + i, true)), b = Array.from({length: 10}, (_, i) => row(T0, "b" + i, true));
  const one = ledger(a), two = ledger(b), both = ledger([...a, ...b]); one.done["a:x"] = [T0, "assign", 30]; two.done["a:x"] = [T0, "assign", 30]; both.done["a:x"] = [T0, "assign", 30];
  const m = E.merge(one, two); assert.deepEqual(m, E.merge(two, one)); assert.deepEqual(E.merge(m, m), m); assert.ok(xp(m) >= Math.max(xp(one), xp(two)) && xp(m) <= xp(both));
  assert.equal(xp(E.apply(m, E.daily([...a, ...b], X, {from: T0 - 40}))), xp(both));                            // 記録がそろえば、正しい値になる
});
test("配点やレベル曲線を下げても、得た経験値とレベルは減らない", () => {
  const rows = []; for (let d = T0 - 10; d <= T0; d++) for (let i = 0; i < 15; i++) rows.push(row(d, "z" + d + "-" + i, i % 4 > 0));
  const s = E.view(ledger(rows), G, T0).state, before = xp(s), low = copy(G); low.experience.answer = {...X.answer, try: 0, first: 1, overcome: X.answer.overcome}; low.levels.total = low.levels.total.map(n => n * 3);
  const after = E.view(E.apply(copy(s), E.daily(rows, low.experience, {from: T0 - 40})), low, T0); assert.equal(after.xp, before); assert.equal(after.level.level, s.lv); assert.ok(s.lv > 5 && after.level.level <= 100 && after.level.held); assert.deepEqual(after.state.evo, s.evo);
});
test("同じ問題のくり返しでは増えず、日をあけた復習と克服は増える", () => {
  const one = sumDay(ledger([row(T0, "p", true)]).days[T0]), many = sumDay(ledger(Array.from({length: 4}, () => row(T0, "p2", true))).days[T0]); assert.equal(one, many);
  const s = ledger([row(T0 - 5, "k", false), row(T0 - 5, "k", true), row(T0, "k", true)]); assert.equal(s.days[T0 - 5][E.at.overcome], 1); assert.ok(s.days[T0][E.at.review] > 0);
  const swing = ledger(Array.from({length: 10}, (_, i) => row(T0, "sw", i % 2 === 1))); assert.equal(swing.days[T0][E.at.overcome], 1);   // わざと間違えて直すのは1回だけ
});
test("40日より前をたたんでも、長く休んでも、合計は変わらない。記録がたりない日の値は変えない", () => {
  const s = ledger([...Array(30)].flatMap((_, d) => [...Array(8)].map((_, i) => row(T0 - 30 + d, "f" + d + i, i > 2)))); s.done["d:1:a"] = [T0 - 20, "steady", 15]; s.done["a:9"] = [T0 - 20, "assign", 30];
  const t = E.totals(s, X), f = E.fold(copy(s), T0 + 200), u = E.totals(f, X); assert.deepEqual(u, t); assert.equal(Object.keys(f.days).length + Object.keys(f.done).length, 0); assert.deepEqual(E.merge(f, s), f);
  const kept = copy(s.days[T0 - 3]); E.apply(s, {[T0 - 3]: kept.map(n => n + 99)}, T0); assert.deepEqual(s.days[T0 - 3], kept);
});
test("レベルは100まで、累計はその後も増える。休んでも進化は戻らず、特定の活動をしなくても最後まで進める", () => {
  let p = 0; for (let n = 0; n < 60000; n += 90) { const l = E.level(n, G.levels); assert.ok(l.level >= p && l.level <= 100 && (l.max || l.left > 0)); p = l.level; } assert.equal(p, 100);
  const s = E.empty(); s.base[E.at.practice] = 90000; s.upTo = T0 - 41; const v = E.view(s, G, T0); assert.equal(v.level.level, 100); assert.equal(v.xp, 90000); assert.equal(v.evolution.stage.id, "INFINITY"); assert.equal(v.evolution.branch, "MASTER");
  const d = E.empty(); d.base[E.at.practice] = 5000; d.base[E.at.review] = 6000; d.upTo = T0 - 41; assert.equal(E.view(d, G, T0).evolution.branch, "DETECTIVE");
  const w = E.view(v.state, G, T0 + 300); assert.deepEqual(w.state.evo, v.state.evo);
});
test("解放：指定の21段が、そのレベルで開く。王冠の段と、準備中・一部だけの表示が正しい", () => {
  assert.deepEqual(G.unlocks.items.map(u => u.lv), [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]);
  const at = xp => { const s = E.empty(); s.base[E.at.practice] = xp; return E.view(s, G, T0); }, v = at(G.levels.total[34]); assert.equal(v.level.level, 35); assert.ok(v.unlocks.find(u => u.id === "bank").open); const tree = v.unlocks.find(u => u.id === "tree"); assert.ok(!tree.open && tree.left === 5);
  assert.equal(at(G.levels.total[34] - 1).level.level, 34); assert.deepEqual(G.unlocks.crowns.map(c => c.lv), [30, 50, 70, 100]);
});
test("1日にレベルへ反映する分に上限があり、こえた分は失わず、後の日に入る", () => {
  const s = E.empty(); s.base[E.at.practice] = 5000; const v = E.view(s, G, T0, n => Math.min(n, 1000)); assert.equal(v.xp, 1000); assert.equal(v.waiting, 4000); assert.equal(E.view(v.state, G, T0 + 60).xp, 5000);
});
test("分析：活動の量と正答の指標を混ぜない。記録が少なければ蓄積中。控えは2台でも合わさる", () => {
  const S = G.skills, r = (d, q, ok, o) => row(d, q, ok, {subject: "数学A", chapter: "確率", materialId: "std", ...o}), lv = id => id === "adv" ? "advanced" : "standard", rows = Array.from({length: 40}, (_, i) => r(T0 - i % 5, "v" + i, i % 4 > 0)); assert.deepEqual(SE.check(S), []);
  const a = SE.analyze(rows, {}, S, {levelOf: lv, today: T0}); assert.ok(a.axes.calc.enough && a.axes.calc.score > 55 && a.axes.calc.score < 80); assert.equal(a.axes.apply.score, null); assert.equal(a.axes.logic.score, null); const u = a.units.find(u => u.id === "MA_PROB"); assert.ok(u.score > 40 && u.count === 40); assert.equal(a.units.filter(u => u.count).length, 1);
  assert.equal(SE.analyze([...rows, ...rows], {}, S, {levelOf: lv, today: T0}).axes.calc.score, a.axes.calc.score); assert.ok(!SE.analyze(rows.slice(0, 3), {}, S, {levelOf: lv, today: T0}).axes.calc.enough);
  assert.equal(SE.analyze([r(T0 - 3, "k", true), r(T0, "k", true)], {}, S, {levelOf: lv, today: T0}).axes.keep.count, 1); assert.equal(SE.unitOf({subject: "数学2", chapter: "微分・積分の考え"}, S), "M2_CALC"); assert.equal(SE.unitOf({subject: "数学III", chapter: "積分法"}, S), "M3_INT");
  const one = SE.keep(E.empty(), a, T0), two = SE.keep(E.empty(), SE.analyze(rows.slice(0, 10), {}, S, {levelOf: lv, today: T0 - 35}), T0 - 35); one.cert = {MA_PROB: [90, T0]}; two.cert = {MA_PROB: [70, 0]}; const m = E.merge(one, two); assert.deepEqual(m, E.merge(two, one)); assert.deepEqual(E.merge(m, m), m); assert.deepEqual(m.cert.MA_PROB, [90, T0]); assert.equal(Object.keys(m.snap).length, 2);
});
test("認定試験：同じ日は同じ問題。5問未満は受けられず、80％で認定。カスタムは単元がかたよらない", () => {
  const S = G.skills, bank = Array.from({length: 30}, (_, i) => ({id: "x" + i, subject: "数学A", materialId: i < 12 ? "easy" : "std", chapter: "確率", section: "s", subunit: i % 2 ? "a" : "b", kind: "類題", published: true})), o = {levelOf: id => id === "easy" ? "beginner" : "standard", uid: "u", day: T0}, e = SE.exam("MA_PROB", bank, S, o);
  assert.equal(e.length, 10); assert.ok(e.every(q => q.materialId === "std")); assert.deepEqual(e, SE.exam("MA_PROB", bank.slice().reverse(), S, o)); assert.notDeepEqual(e, SE.exam("MA_PROB", bank, S, {...o, day: T0 + 1})); assert.equal(SE.exam("MA_PROB", bank.slice(0, 4), S, o).length, 0); assert.ok(SE.passed(8, 10, S) && !SE.passed(7, 10, S) && !SE.passed(4, 4, S));
  const c = {name: "c", scopes: [...new Set(bank.map(E.unitOf))], count: 8, accuracy: 80, minutes: 5, overcome: true, level: "", mix: true}; assert.deepEqual(SE.checkCustom(c), []); assert.ok(SE.checkCustom({...c, scopes: [], count: 0}).length === 2); const p = SE.pickCustom(c, bank, {levelOf: o.levelOf, seed: "s"}); assert.equal(new Set(p.map(q => q.id)).size, 8);
  const run = [T0, 7, 8, 200, ["x1"], T0 * E.DAY]; assert.equal(SE.judgeCustom(c, run, []).done, false); assert.ok(SE.judgeCustom(c, run, [row(T0, "x1", true)]).done);
});
test("資格の確認：学習記録と合わない経験値・短すぎる解答・大きすぎる達成を見つける", () => {
  const rows = Array.from({length: 25}, (_, d) => Array.from({length: 12}, (_, i) => row(T0 - d, "au" + d + "-" + i, i % 4 > 0, {answeredAt: (T0 - d) * E.DAY + 3600000 + i * 60000}))).flat(), s = ledger(rows); s.base[E.at.practice] = 9000; s.evo = [["x", T0 - 35]]; const ev = {growth: {xp: 9000 + 2000, body: JSON.stringify(s)}, rows, training: [], full: false, months: {"c_2026-11": {xp: 9000, d: 30, n: 900, v: 1}}}, ok = SE.audit(ev, 50, G, () => "standard", T0); assert.deepEqual(ok.warn, []); assert.ok(ok.ok);
  const fake = copy(s); fake.days[T0 - 1][E.at.practice] += 500; assert.match(SE.audit({...ev, growth: {xp: 11000, body: JSON.stringify(fake)}}, 50, G, () => "standard", T0).warn.join(), /多くなって/); const big = copy(s); big.done["a:x"] = [T0, "assign", 9999]; assert.match(SE.audit({...ev, growth: {xp: 11000, body: JSON.stringify(big)}}, 50, G, () => "standard", T0).warn.join(), /大きすぎ/);
  assert.match(SE.audit({...ev, rows: rows.map((r, i) => ({...r, answeredAt: T0 * E.DAY + i * 500}))}, 50, G, () => "standard", T0).warn.join(), /3秒/); assert.match(SE.audit({...ev, growth: {...ev.growth, xp: 100}}, 50, G, () => "standard", T0).warn.join(), /とどいて/); assert.equal(SE.audit({growth: null, rows: []}, 50, G, () => "standard", T0).ok, false);
});
test("作品：同じ数からは同じ問題。生徒だけでは公開へ進めない。全問正解の確認がなければ申請できない", () => {
  // 試験用の形式（本物は公開リポジトリに置かない）
  const v = k => ["$", k], form = {title: "見本", unit: "M1_NUM", params: ["a", "b", "c", "d"].map(key => ({key, label: key, lo: 1, hi: 9, not: []})), text: "見本", ok: true, let: [["s", ["+", v("a"), v("b"), v("c"), v("d")]]], ask: ["+", "見本 ", ["poly", ["list", v("a"), v("b")]]], answer: ["str", v("s")], wrong: [1, 2, 3].map(n => ["str", ["+", v("s"), n]]), why: "見本"}, forms = {schema: 1, forms: {expand: form}};
  assert.deepEqual(CE.formsBad(forms), []); for (const bad of [{...form, ask: ["constructor", "x"]}, {...form, ask: ["__proto__"]}, {...form, why: ["$", "z"]}, {...form, answer: {}}, {...form, wrong: ["1", "1", "1"]}]) assert.equal(CE.formsBad({schema: 1, forms: {expand: bad}}).length, 1); assert.ok(CE.formsBad(null).length); assert.deepEqual(CE.forms(), {}); CE.loadForms(forms);
  const items = Array.from({length: 5}, (_, i) => ({t: "expand", p: CE.suggest("expand", "k" + i)})).map(i => ({...i, x: CE.make(i.t, i.p)})), b = {title: "展開", note: "", unit: "M1_NUM", level: "beginner", items, text: {}, own: true}; assert.deepEqual(CE.make("expand", items[0].p), CE.make("expand", Object.fromEntries(Object.entries(items[0].p).reverse())));
  assert.deepEqual(CE.validate("drill", b), []); assert.match(CE.validate("drill", b, {submit: true}).join(), /全問正解/); b.clear = CE.mark(b); assert.deepEqual(CE.validate("drill", b, {submit: true}), []); b.items = [...items.slice(1), items[0]]; assert.match(CE.validate("drill", b, {submit: true}).join(), /全問正解/);
  const wrongKey = copy(b); wrongKey.items[0].x.answer = (wrongKey.items[0].x.answer + 1) % 4; assert.match(CE.validate("drill", wrongKey).join(), /合いません/); CE.loadForms(null); assert.ok(CE.validate("drill", b).length); assert.equal(CE.item(b.items[0]).choices.length, 4); CE.loadForms(forms);
  assert.match(CE.validate("drill", {...b, items: [{t: "expand", p: {a: 0, b: 1, c: 1, d: 1}}]}).join(), /整数/); assert.match(CE.validate("drill", {...b, items: [...items, items[0]]}).join(), /2回/);
  const seen = new Set(["draft"]); for (const s of seen) for (const t of CE.NEXT.student[s]) seen.add(t); assert.deepEqual([...seen].sort(), ["draft", "submitted"]); assert.ok(CE.can("teacher", "submitted", "published", "drill") && !CE.can("teacher", "draft", "published", "drill"));
  const say = {id: "t1", text: "x", why: "y", vars: ["x"], if: [">", ["*", "x", "x"], 4], then: [">", "x", 2]}, truth = {...say, id: "t2", never: true, then: ["<", 4, ["*", "x", "x"]]}; assert.deepEqual(CE.contentBad({schema: 1, cards: {}, hunt: [say, truth]}), []); assert.ok(CE.contentBad({schema: 1, cards: {}, hunt: [{...say, then: ["constructor", "x"]}]}).length); assert.ok(CE.contentBad(null).length);
  for (const q of CE.load({hunt: [say, truth]})) { const xs = q.whole ? Array.from({length: 121}, (_, i) => i - 60) : Array.from({length: 41}, (_, i) => (i - 20) / 2), all = q.vars.reduce((a, _) => a.flatMap(r => xs.map(x => [...r, x])), [[]]), found = all.some(a => CE.hunt(q.id, a).ok); assert.equal(found, !q.never, q.id); assert.equal(CE.hunt(q.id, null).ok, !!q.never); }
});
test("経験値は、得た日に全部入る。間違えた問題は、その日の解き直しでも克服になり、翌日以降なら多くもらえる", () => {
  const many = Array.from({length: 120}, (_, i) => row(T0, "m" + i, true)), s = ledger(many); assert.equal(xp(s), sumDay(E.daily(many, X, {from: T0 - 40})[T0])); assert.ok(xp(s) > 220);
  const over = later => { const rows = [row(T0, "o", false), row(T0 + later, "o", true)], days = E.daily(rows, X, {from: T0 - 1}); return [days[T0 + later][E.at.overcome], days[T0 + later][E.at.review]]; };
  const same = over(0), next = over(1); assert.equal(same[0], 1); assert.equal(next[0], 1); assert.ok(same[1] > 0 && next[1] > same[1]);
});
test("閉じた月の検証：40日より前も、教員の端末が残した値で確かめる。抜けた月と、大きすぎる合計は知らせる", () => {
  const old = [], now = []; for (let d = T0 - 90; d <= T0; d++) for (let i = 0; i < 8; i++) (E.dateOf(d) < "2026-12" ? old : now).push(row(d, "p" + d + "-" + i, i % 4 > 0, {answeredAt: d * E.DAY + 3600000 + i * 60000}));
  const s = ledger([...old, ...now], T0 - 100), months = {}; s.evo = [["x", T0 - 90]]; for (const m of ["2026-10", "2026-11"]) { const rows = old.filter(r => r.date.startsWith(m)); if (rows.length) months["c_" + m] = SE.proofOf(E.daily(rows, X, {from: T0 - 100}), G); }
  assert.ok(Object.keys(months).length === 2 && months["c_2026-11"].xp > 0 && months["c_2026-11"].d === 30 && months["c_2026-11"].v === X.version);
  const ev = {growth: {xp: xp(s), body: JSON.stringify(s)}, rows: [...old.filter(r => E.dayOf(r.date) >= T0 - 40), ...now], training: [], full: false, months, from: T0 - 40}, see = o => SE.audit({...ev, ...o}, 50, G, () => "standard", T0); assert.deepEqual(see({}).warn, []); assert.equal(see({}).proven.months, 2); assert.ok(Math.abs(see({}).proven.xp - xp(s)) < xp(s) * 0.05, see({}).proven.xp + " " + xp(s));
  assert.match(see({months: {"c_2026-11": months["c_2026-11"]}}).warn.join(), /2026-10/); const big = copy(s), d = E.dayOf("2026-11-10"); big.days[d][E.at.practice] += 60000; assert.match(see({growth: {xp: E.totals(big, X).xp, body: JSON.stringify(big)}}).warn.join(), /説明できる量/);
});
test("制作者の表示：本人の希望と教員の許可がそろった時だけ。ニックネームと匿名も選べる", () => {
  const w = {show: "real", nick: "", name: "見本", nameOk: true}; assert.equal(CE.shown(w), "見本"); assert.equal(CE.shown({...w, nameOk: false}), ""); assert.equal(CE.shown({...w, show: "none"}), ""); assert.equal(CE.shown({...w, show: "nick", nick: "数楽"}), "数楽"); assert.equal(CE.shown({...w, show: "nick", nick: "数楽", nameOk: false}), ""); assert.equal(CE.shown({}), "");
});
test("共同教材：決まった形で書くと、そのまま解けて、正式教材の候補になる。形が違えば申請できない", () => {
  const w = (kind, text) => ({id: "w", rev: 2, kind, body: {title: "作品", note: "", unit: "M1_QUAD", level: "standard", items: [], text, own: true}}), D = w("detective", {"問題文": "$x^2=4$ を解け。", "答案の行": "両辺の平方根をとる。\nよって $x=2$ である。\n答えは1つ。", "まちがいの行": "２", "理由": "負の解を落としている。", "正しい行": "よって $x=\\pm2$ である。"});
  assert.deepEqual(CE.validate("detective", D.body, {submit: true}), []); const q = CE.quiz("detective", D.body); assert.equal(q[0].answer, 1); assert.equal(CE.formal(D).parts.wrong, 2); assert.deepEqual(Object.keys(CE.formal(D)).sort(), ["kind", "level", "origin", "parts", "schema", "title", "unit"]);
  assert.match(CE.validate("detective", {...D.body, text: {...D.body.text, "まちがいの行": "9"}}, {submit: true}).join(), /まちがいの行/); assert.equal(CE.formal({...D, body: {...D.body, text: {...D.body.text, "正しい行": "$x"}}}), null);
  const B = w("builder", {"問題文": "解け。", "答え": "3", "部品": "あ\nい\nう", "まぎらわしい部品": "え｜2｜ちがう\nお｜２｜これもちがう"}), b = CE.quiz("builder", B.body); assert.equal(b.length, 1); assert.equal(b[0].choices.length, 3); assert.equal(b[0].choices[b[0].answer], "い"); assert.match(CE.structure("builder", {text: {...B.body.text, "まぎらわしい部品": "え"}}).bad.join(), /1行目/);
  const L = w("lens", {"場面と疑問": "場面", "数学のモデル": "式", "問い": "いくつか。｜1｜○2｜3", "考え方": "考え", "まとめ": "まとめ", "数の出どころ": "仮の値"}); assert.equal(CE.quiz("lens", L.body)[0].answer, 1); assert.equal(CE.formal(L).parts.asks[0].options[1], "2"); assert.match(CE.structure("lens", {text: {"問い": "いくつか。｜○1｜○2"}}).bad.join(), /○は1つ/);
});
test("スキルツリーの単元は、教材の分類マスタの章と1対1", {skip: !fs.existsSync(path.join(root, "curriculum.js"))}, () => {
  const w = {}; new Function("window", fs.readFileSync(path.join(root, "curriculum.js"), "utf8"))(w); const K = w.MathPracticeCurriculum, S = G.skills; let n = 0; assert.deepEqual(SE.check(S), []);
  for (const subject of K.subjects) for (const chapter of K.chapters(subject)) { const u = S.units.find(x => x.id === SE.unitOf({subject, chapter}, S)); assert.ok(u && u.title === chapter && u.subject === subject, subject + chapter); assert.equal(S.units[n++], u); } assert.equal(n, S.units.length);
  for (const u of S.units) for (const a of u.after) assert.ok(S.units.find(x => x.id === a).at[0] < u.at[0], u.id + "←" + a);
});
const base = {gid: "g", to: "*", title: "課題", note: "", subject: "数学Ⅰ", form: "any", level: "", scopes: [U], labels: ["u1"], pool: 40, from: T0 * E.DAY, until: (T0 + 7) * E.DAY, published: true}, goal = o => ({count: 0, accuracy: 0, overcome: 0, days: 0, units: 0, ...o});
const go = (a, rows) => M.progress(a, rows.map(h => M.practiceRow(h, a)));
test("BASIC・STANDARD・MASTER・CUSTOM の達成の判定", () => {
  const rows = Array.from({length: 10}, (_, i) => row(T0, "g" + i, i >= 3)), B = {...base, mode: "BASIC", goal: goal({count: 10})}, S = {...base, mode: "STANDARD", goal: goal({count: 10, accuracy: 80})}, MA = {...base, mode: "MASTER", goal: goal({count: 10, accuracy: 70, overcome: 100})};
  assert.ok(go(B, rows).done); let p = go(S, rows); assert.equal(p.done, false); assert.equal(p.accuracy, 70); assert.equal(p.left, 0);
  p = go(MA, rows); assert.equal(p.done, false); assert.equal(p.firstRate, 70); assert.equal(p.overcomeRate, 0); assert.equal(p.wrongKeys.length, 3);                 // 克服していなければ、完了にしない
  const fixed = [...rows, ...[0, 1, 2].map(i => row(T0 + 1, "g" + i, true))]; p = go(MA, fixed); assert.ok(p.done); assert.equal(p.firstRate, 70); assert.equal(p.overcomeRate, 100);   // 初回正答率は変わらない
  assert.ok(go(S, [...rows, ...Array.from({length: 5}, (_, i) => row(T0 + 1, "h" + i, true))]).done);                                                                    // 新しい問題を解けば、正答率を上げられる
  assert.equal(go({...base, mode: "CUSTOM", goal: goal({days: 2})}, rows).done, false); assert.ok(go({...base, mode: "CUSTOM", goal: goal({days: 2})}, fixed).done);
});
test("範囲・期間・形式の外は数えず、同じ問題は1問。達成は後の誤答で消えない", () => {
  const a = {...base, mode: "BASIC", goal: goal({count: 3})}; const p = go(a, [row(T0, "x", true), row(T0, "x", true), row(T0 - 1, "y", true), row(T0 + 8, "z", true), row(T0, "w", true, {subunit: "u2"})]); assert.equal(p.solved, 1);
  assert.equal(go({...a, form: "sheet"}, [row(T0, "x", true)]).solved, 0); assert.equal(go({...a, form: "sheet"}, [row(T0, "x", true, {kind: "類題・回答欄"})]).solved, 1);
  const m = {...base, mode: "MASTER", goal: goal({count: 2, accuracy: 50, overcome: 100})}, rows = [row(T0, "1", true), row(T0, "2", true), row(T0 + 1, "2", false)].map(h => M.practiceRow(h, m)); assert.equal(M.progress(m, rows).done, false); assert.ok(M.achieved(m, rows));
  const late = row(T0 + 6, "9", true); late.createdAt = {toMillis: () => (T0 + 9) * E.DAY}; assert.equal(go(a, [late]).late, 1);
});
test("全部解いてしまっても、達成できなくならない", () => {
  const a = {...base, pool: 4, mode: "STANDARD", goal: goal({count: 4, accuracy: 100})}, rows = [1, 2, 3, 4].map(i => row(T0, "e" + i, i > 1)); assert.equal(go(a, rows).done, false); assert.ok(go(a, [...rows, row(T0, "e1", true)]).done);
});
test("Detective・Builder・Lens の課題", () => {
  const r = (item, screen, result, o = {}) => ({id: "t" + serial++, itemId: item, screenId: screen, result, point: 0, mis: "", at: T0 * E.DAY + 5 + serial, ...o}), a = {...base, form: "builder", scopes: ["B1"], pool: 3, goal: goal({count: 2}), mode: "BASIC"};
  const f = (kind, rows, a) => M.progress(a, rows.map(x => M.trainingRow(kind, x, 0, a, C))); assert.ok(f("builder", [r("B1", "B1-L1", 0), r("B1", "B1-L2", 1), r("B2", "B2-L1", 1)], a).done); assert.equal(f("detective", [r("B1", "B1-L1", 1)], a).solved, 0);
  const l = {...a, form: "lens", scopes: ["L1"], pool: 1, goal: goal({count: 1, accuracy: 100})}; assert.equal(f("lens", [r("L1", "L1", 1)], l).solved, 0); assert.ok(f("lens", [r("L1", "L1", 2, {mis: "#done", point: 80})], l).done);
});
test("課題の入力の確認と、旧名 MASTERY", () => {
  const ok = {...base, mode: "MASTER", goal: goal({count: 10, accuracy: 70, overcome: 100})}; assert.deepEqual(M.validate(ok, C), []); assert.equal(M.modeOf("MASTERY", C), "MASTER"); assert.deepEqual(M.validate({...ok, mode: "MASTERY"}, C), []);
  assert.equal(C.defaults.accuracy, 70); for (const bad of [{mode: "X"}, {title: ""}, {scopes: []}, {goal: goal({count: 10})}, {goal: goal({count: 41, accuracy: 70, overcome: 100})}, {until: base.from}, {until: base.from + 40 * E.DAY}]) assert.ok(M.validate({...ok, ...bad}, C).length, JSON.stringify(bad));
});
test("出す問題：まだの問題を先に。解き直しは、未克服だけ", () => {
  const a = {...base, mode: "MASTER", goal: goal({count: 6, accuracy: 70, overcome: 100})}, bank = Array.from({length: 12}, (_, i) => ({id: "c" + i, subject: "数学Ⅰ", materialId: "m1", chapter: "章", section: "節", subunit: i < 10 ? "u1" : "u2", kind: "類題", published: true})), p = go(a, [row(T0, "c0", false), row(T0, "c1", true)]);
  const next = M.choose(a, p, bank, {seed: "s"}).map(q => q.id); assert.equal(next.length, 4); assert.ok(!next.some(id => ["c0", "c1", "c10", "c11"].includes(id))); assert.deepEqual(M.choose(a, p, bank, {retry: true}).map(q => q.id), ["c0"]); assert.deepEqual(M.choose(a, p, bank, {seed: "s"}).map(q => q.id), next);
});
test("デイリー：同じ日は、どの端末でも同じ。できないものは出さない。日本時間で切りかわる", () => {
  const rows = Array.from({length: 40}, (_, i) => row(T0 - 1 - i % 5, "d" + i, i % 3 > 0)), s = M.situation(rows, T0, {units: 2}), none = M.situation([], T0, {units: 0}), seen = new Set();
  assert.deepEqual(M.pick("daily", "u", T0, s, C), M.pick("daily", "u", T0, M.situation([...rows, row(T0, "today", false)].reverse(), T0, {units: 2}), C));
  for (let d = T0; d < T0 + 200; d++) { const p = M.pick("daily", "u", d, none, C); assert.equal(p.length, 2); p.forEach(([id, n]) => { seen.add(id); assert.ok(n <= 5); }); } assert.deepEqual([...seen].sort(), ["answer", "correct"]);
  assert.equal(E.dayNow(Date.parse("2027-01-03T14:59:59Z")), T0 - 1); assert.equal(E.dayNow(Date.parse("2027-01-03T15:00:00Z")), T0); assert.equal(E.weekOf(T0 + 6), T0); assert.equal(E.weekOf(T0 - 1), T0 - 7);
  const st = ledger(Array.from({length: 6}, (_, i) => row(T0, "n" + i, true))), t = M.track("daily", [["answer", 5, 15], ["correct", 10, 15]], T0, st, C); assert.deepEqual(t.map(x => x.done), [true, false]);
});
test("スイッチは切で始まり、公開される設定に問題・正答・個人の情報がない", () => {
  assert.match(fs.readFileSync(path.join(root, "features.js"), "utf8"), /mission: (true|false), growth: (true|false), lightRanking: (true|false), classFeed: (true|false)[,}]/); assert.ok(!/answer"\s*:\s*\d|@|explanation/.test(fs.readFileSync(path.join(root, "growth/growth-config.js"), "utf8")));
});
test("ログアウトで控えを消した後は、動いている途中の保存が何も書き戻さない", async () => {
  const map = new Map(), store = {get length() { return map.size; }, key: i => [...map.keys()][i], getItem: k => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: k => void map.delete(k)};
  let sent, wait = new Promise(ok => { sent = ok; }); const ref = {get: async () => ({exists: false}), set: () => wait}, win = {MathGrowthEngine: E, localStorage: store};
  new Function("window", fs.readFileSync(path.join(root, "growth/growth-store.js"), "utf8"))(win);
  const s = win.MathGrowthStore.open({db: {collection: () => ({doc: () => ref})}, uid: "u", classId: "c", stamp: () => 0});
  await s.load(); assert.equal(map.size, 1);                                                                      // 控えができる
  const saving = s.save(state => ({state, xp: 0, level: 1, missions: {}})); await new Promise(ok => setTimeout(ok, 10));
  win.MathGrowthStore.clear(); sent(); await saving; assert.equal(map.size, 0);
});
