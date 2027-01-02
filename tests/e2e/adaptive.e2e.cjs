// 今日のおすすめ演習：本人の記録との接続を、エミュレータ（Auth・Firestore と本物の Rules）で確かめる。合成データだけ。
// 教員が画面で範囲を決めるまで出ない／担当でない教員・生徒は設定を書けない／読み込み直しても同じ計画の続き／つまずきの分析
// 切の時に何も変わらない／対象クラスだけ出る／計画どおりに出る／記録は通常の演習と同じ形で1回だけ／読み取りが増えない
const {chromium} = require("playwright"), path = require("node:path"), fs = require("node:fs");
const kit = require("./kit.cjs"), A = require("../../answer-sheet.js"), EV = require("../../quantum-adaptive-evidence.js"), {shellTab} = require("./shell-tab.cjs");
// 公開中の機能スイッチに、この2つを足した状態で試す
const LIVE = (() => { const w = {}; new Function("window", fs.readFileSync(path.join(__dirname, "../../features.js"), "utf8"))(w); return {...w.MathPracticeFeatures}; })();
const PORT = 8147, CLASS = "2026-adapt", OTHER = "2026-other", OUT = process.env.E2E_OUT || "", checks = [];
const check = (label, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? "ok  " : "FAIL", label, ok || detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)); };
const UNITS = ["順列", "組合せ", "確率", "期待値"], EACH = 30, id = n => "e2e-ad1-" + n, jst = d => new Date(Date.now() + 32400000 + d * 864e5).toISOString().slice(0, 10);
(async () => {
  const server = await kit.serve(PORT), browser = await chromium.launch();
  try {
    for (const c of [CLASS, OTHER]) await kit.seed("mpClasses/" + c, {name: c, schoolYear: 2026, active: true});
    await kit.publish("ad1", UNITS.map(u => ["数学A", "ad-a", "場合の数と確率", "S", u, EACH]), {title: () => "合成教材"});
    const ids = Array.from({length: UNITS.length * EACH}, (_, i) => id(i + 1)).sort(), table = {"ad-a": {h: A.mark(ids), k: ids.map((_, i) => "csr"[i % 3]).join("")}};
    const history = async (uid, cls) => { for (let u = 0; u < 3; u++) for (let i = 0; i < 6; i++) await kit.seed(`mathPracticeAttempts/${uid}-${u}-${i}`, {uid, classId: cls, date: jst(-12), createdAt: new Date(Date.now() - 12 * 864e5 + (u * 10 + i) * 1000),
      materialId: "ad-a", materialTitle: "合成教材", questionId: id(u * EACH + i + 1), subject: "数学A", chapter: "場合の数と確率", section: "S", subunit: UNITS[u], problemNumber: "P", kind: "類題", correct: u ? i > 0 : i > 3, selected: (u ? i > 0 : i > 3) ? 0 : 1, practiceMode: "normal", reviewKey: ""}); };
    const student = async (viewport, sub, cls, features) => {
      const s = await kit.openPage(browser, PORT, viewport);
      await s.page.route("**/question-select.js*", r => r.fulfill({contentType: "text/javascript", body: "window.QuestionSelectData=" + JSON.stringify(table)}));
      await s.page.route("**/features.js*", r => r.fulfill({contentType: "text/javascript", body: "window.MathPracticeFeatures=Object.freeze(" + JSON.stringify(features) + ")"}));
      await s.page.reload(); await s.page.waitForFunction(() => window.mathPracticeFirebase?.auth);
      await s.page.evaluate(() => { const Q = firebase.firestore.Query.prototype, D = firebase.firestore.DocumentReference.prototype; window.reads = []; for (const [P, n] of [[Q, "q"], [D, "d"]]) { const g = P.get; P.get = async function (...a) { const r = await g.apply(this, a); window.reads.push((n === "d" ? this.path.split("/")[0] : "q") + ":" + (r.size ?? 1)); return r; }; } });
      s.uid = await kit.signIn(s.page, sub); await kit.seed("mpAccess/" + s.uid, {role: "student", status: "approved", classId: cls, number: 5, name: "合成 " + sub}); await history(s.uid, cls);
      await s.page.click("[data-role=student]"); await s.page.waitForSelector("#student-view:not(.hidden)"); await s.page.waitForTimeout(3500); s.reads = await s.page.evaluate(() => window.reads.slice().sort()); return s;
    };
    const shown = p => p.locator("#adaptive-panel").isVisible(), ON = {...LIVE, adaptive: true, adaptiveClasses: [EV.classMark(CLASS)], insight: true}, learn = p => shellTab(p, "student", "学ぶ");
    // 重要度のファイルは、公開中の版が元から読む。この機能のために頼まないことは tests/adaptive.test.cjs で確かめる
    const [off, other, early] = await Promise.all([["ad-off", CLASS, LIVE], ["ad-other", OTHER, ON], ["ad-early", CLASS, ON]].map(x => student({width: 390, height: 844}, ...x)));
    for (const [s, name] of [[off, "切：出ない"], [other, "対象でないクラス：出ない"], [early, "先生が設定する前：出ない"]]) { await learn(s.page); check(name, !await shown(s.page)); }
    await other.context.close(); await early.context.close();
    // ---- 教員 ----
    const teacher = async (sub, classIds, features) => {
      const s = await kit.openPage(browser, PORT, {width: 1280, height: 900}), p = s.page; await p.route("**/features.js*", r => r.fulfill({contentType: "text/javascript", body: "window.MathPracticeFeatures=Object.freeze(" + JSON.stringify(features) + ")"}));
      await p.reload(); await p.waitForFunction(() => window.mathPracticeFirebase?.auth); s.uid = await kit.signIn(p, sub); await kit.seed("mpAccess/" + s.uid, {role: "teacher", status: "approved", classIds, number: 1, name: "合成 " + sub});
      await p.click("[data-role=teacher]"); await p.waitForSelector("#teacher-home-view:not(.hidden)"); await p.waitForTimeout(2500); return s;
    };
    const openAnalysis = async p => { await shellTab(p, "teacher", "生徒"); await p.evaluate(() => window.MathPracticeDashboard.open("analysis")); await p.waitForTimeout(500); };
    const plain = await teacher("ad-t-off", [CLASS], LIVE); await openAnalysis(plain.page); check("切：教員の画面にも出ない", await plain.page.locator(".adaptive-setting,.insight-panel").count() === 0); await plain.context.close();
    const T = await teacher("ad-t", [CLASS], ON), tp = T.page; await openAnalysis(tp); const set = tp.locator(".adaptive-setting"), noteOf = l => l.locator("[role=status]").textContent();
    const save = async () => { await set.getByRole("button", {name: "この設定を保存"}).click(); await tp.waitForFunction(() => /保存しました|できません|選んでください/.test(document.querySelector(".adaptive-setting [role=status]").textContent)); return noteOf(set); };
    await set.getByRole("button", {name: "今の設定を開く"}).click(); await set.getByRole("button", {name: "この設定を保存"}).waitFor(); check("教員：はじめは切", !await set.locator("input[type=checkbox]").first().isChecked());
    await set.locator("input[type=checkbox]").first().check(); check("教員：30日の範囲で保存できる", /保存しました/.test(await save()));
    const stored = async () => (await kit.fetchDoc("mpClasses/" + CLASS)).adaptive.mapValue.fields; check("保存の形", await stored().then(f => f.on.booleanValue === true && f.level.stringValue === "standard" && !(f.units.arrayValue.values || []).length));
    // Rules：担当でない教員・生徒・形の違う物は書けない。ほかの欄は一緒に変えられない
    const write = (p, cls, patch) => p.evaluate(([cls, patch]) => { const at = firebase.firestore.FieldValue.serverTimestamp(); return window.mathPracticeFirebase.db.collection("mpClasses").doc(cls).update(JSON.parse(JSON.stringify(patch), (k, v) => v === "@now" ? at : v)).then(() => "ok", e => e.code); }, [cls, patch]);
    const good = {on: true, level: "standard", units: [], at: "@now"};
    check("Rules：担当の教員は書ける", await write(tp, CLASS, {adaptive: good}) === "ok"); check("Rules：担当でないクラスは書けない", await write(tp, OTHER, {adaptive: good}) === "permission-denied"); check("Rules：生徒は書けない", await write(off.page, CLASS, {adaptive: good}) === "permission-denied");
    for (const [name, patch] of [["知らない難しさ", {adaptive: {...good, level: "advanced"}}], ["余分な欄", {adaptive: {...good, memo: "x"}}], ["41単元", {adaptive: {...good, units: Array.from({length: 41}, (_, i) => "u" + i)}}], ["時刻の偽り", {adaptive: {...good, at: 1}}], ["欄が足りない", {adaptive: {on: true, at: "@now"}}], ["クラス名と一緒", {adaptive: good, name: "別名"}], ["文字でない範囲", {adaptive: {...good, units: "x"}}]]) check("Rules：" + name + "は断る", await write(tp, CLASS, patch) === "permission-denied");
    if (OUT) await set.screenshot({path: path.join(OUT, "teacher-setting.png")});
    // 読み取りを比べる相手：教員のログインで目録のまとめができた後の、切の生徒
    const base = await student({width: 390, height: 844}, "ad-base", CLASS, LIVE);
    await Promise.all([[390, 844], [1440, 900]].map(async ([w, h]) => {
      const s = await student({width: w, height: h}, "ad-on-" + w, CLASS, ON), p = s.page; await learn(p); check(w + "：対象のクラスで出る", await shown(p));
      check(w + "：Firestore の読み取りは切の時と同じ", JSON.stringify(s.reads) === JSON.stringify(base.reads), {on: s.reads, off: base.reads});
      check(w + "：横にはみ出さない", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); if (OUT) await p.screenshot({path: path.join(OUT, `home-${w}.png`)});
      let rounds = 0, answered = 0; const today = jst(0);
      while (rounds++ < 7 && !(await p.locator("#adaptive-start").isDisabled())) {
        await p.click("#adaptive-start"); await p.waitForSelector("#practice-view:not(.hidden)"); if (OUT && rounds === 1) await p.screenshot({path: path.join(OUT, `question-${w}.png`)});
        for (let i = 0; i < 12; i++) { const c = p.locator("#question-choices button"); await c.first().click(); await p.click("#check-answer"); answered++; await p.waitForTimeout(150);
          if (w === 390 && answered === 1) {
            await p.click("#back-to-student"); await p.waitForTimeout(1500); const plan = () => p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith("mp-adaptive-plan-")); return k && localStorage[k]; }), before = await plan(), line = await p.locator("#adaptive-progress").textContent();
            await p.reload(); await p.waitForFunction(() => window.mathPracticeFirebase?.auth); if (await p.locator("#welcome-view:not(.hidden) [data-role=student]").count()) await p.click("[data-role=student]"); await p.waitForSelector("#student-view:not(.hidden)"); await p.waitForTimeout(3500); await learn(p);
            check("読み込み直しても、同じ計画の続き", Boolean(before) && before === await plan() && /^1 \/ 10/.test(line) && line === await p.locator("#adaptive-progress").textContent(), {line, now: await p.locator("#adaptive-progress").textContent()}); check("読み込み直した後のボタン", /残りの演習/.test(await p.locator("#adaptive-start").textContent())); break; }
          const next = p.locator("#next-question"); if (!await next.isVisible()) break; await next.click(); await p.waitForTimeout(150); if (!await p.locator("#practice-view:not(.hidden)").count()) break; if (!await p.locator("#question-choices button").count() || await p.locator("#check-answer").isHidden()) break; }
        if (await p.locator("#practice-view:not(.hidden)").count()) { console.log("  画面:", (await p.locator("#practice-view").innerText()).slice(0, 300).replace(/\n/g, "／"), "ボタン", await p.locator("#practice-view button:visible").evaluateAll(b => b.map(x => x.id + ":" + x.textContent.trim().slice(0, 12)))); break; }
        await p.waitForTimeout(600);
      }
      console.log("  回数", rounds, "回答", answered, await p.locator("#adaptive-progress").textContent(), await p.locator("#adaptive-start").textContent());
      await p.evaluate(() => dispatchEvent(new Event("online"))); await p.waitForTimeout(1500);
      const docs = (await kit.list("mathPracticeAttempts")).filter(d => d.fields.uid.stringValue === s.uid && d.fields.v), rows = docs.flatMap(d => d.fields.answers.arrayValue.values.map(v => v.mapValue.fields));
      check(w + "：10問がサーバーに1回ずつ残る", rows.length === 10 && new Set(rows.map(r => r.questionId.stringValue)).size === 10, rows.length);
      check(w + "：出題の種類は normal と spaced だけ", rows.every(r => ["normal", "spaced"].includes(r.practiceMode.stringValue) && Boolean(r.reviewKey.stringValue) === (r.practiceMode.stringValue === "spaced")), rows.map(r => r.practiceMode.stringValue));
      check(w + "：復習と個別の両方がある", new Set(rows.map(r => r.practiceMode.stringValue)).size === 2); check(w + "：触れていない単元は出ない", rows.every(r => r.subunit.stringValue !== "期待値"));
      check(w + "：終わりの表示", /演習終了/.test(await p.locator("#adaptive-start").textContent()));
      check(w + "：画面のエラーなし", !s.errors.length, s.errors); check(w + "：保存された記録は今日の日付", docs.every(d => d.fields.date.stringValue === today));
      // ログアウトの後は出ない
      await p.click("#auth-logout"); await p.waitForTimeout(2500); check(w + "：ログアウトで消える", !await shown(p)); check(w + "：ログアウトで計画の控えも消える", await p.evaluate(() => !Object.keys(localStorage).some(k => /adaptive|insight/.test(k)))); await s.context.close();
    }));
    // ---- 教員：単元を選ぶ → その単元だけが出る（まだ解いていない単元でも） ----
    await set.locator("input[type=radio]").nth(1).check(); check("教員：単元を選ばないと保存しない", /1つ以上/.test(await save())); await set.getByLabel("科目").selectOption("数学A"); await set.locator("details summary").first().click(); await set.getByLabel("期待値", {exact: true}).check(); check("教員：選んだ単元で保存できる", /保存しました/.test(await save()));
    check("保存された単元", JSON.stringify((await stored()).units.arrayValue.values.map(v => JSON.parse(v.stringValue)[3])) === '["期待値"]'); if (OUT) await set.screenshot({path: path.join(OUT, "teacher-units.png")});
    const pick = await student({width: 820, height: 1180}, "ad-pick", CLASS, ON), pp = pick.page; await learn(pp); check("選んだ単元：出る", await shown(pp)); await pp.click("#adaptive-start"); await pp.waitForSelector("#practice-view:not(.hidden)");
    check("選んだ単元だけから出る", await pp.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find(k => k.startsWith("mp-adaptive-plan-"))]).items.every(i => i.unit[3] === "期待値"))); await pick.context.close();
    await set.locator("input[type=checkbox]").first().uncheck(); await save(); const shut = await student({width: 390, height: 844}, "ad-shut", CLASS, ON); await learn(shut.page); check("先生が切にすると出ない", !await shown(shut.page)); await shut.context.close();
    // ---- 教員：つまずきの分析 ----
    const ins = tp.locator(".insight-panel"), run = async () => { await ins.getByRole("button", {name: "この30日を分析する"}).click(); await tp.waitForFunction(() => /読み込みました|できませんでした/.test(document.querySelector(".insight-panel [role=status]").textContent)); return noteOf(ins); };
    const one = await run(), rowsText = await ins.locator("tbody").innerText(); check("分析：30日分を読む", /30日分を読み込みました/.test(one), one); check("分析：単元と正答率", /順列/.test(rowsText) && /復習の候補/.test(rowsText), rowsText);
    const attempts = (await kit.list("mathPracticeAttempts")).filter(d => d.fields.classId.stringValue === CLASS), bad = new Map(), seen = new Set();
    for (const d of attempts) { const f = d.fields; for (const a of f.v ? f.answers.arrayValue.values.map(v => v.mapValue.fields) : [f]) { if (a.subunit.stringValue !== "順列" || (a.practiceMode?.stringValue || "normal") === "spaced") continue; const k = f.uid.stringValue + a.questionId.stringValue; if (seen.has(k)) continue; seen.add(k); const c = bad.get("順列") || [0, 0]; c[0]++; c[1] += Number(a.correct.booleanValue); bad.set("順列", c); } }
    check("分析：数は、保存された記録を別に数えた値と同じ", rowsText.includes("（" + bad.get("順列")[1] + "/" + bad.get("順列")[0] + "問）"), {rowsText, 順列: bad.get("順列")}); check("分析：担当クラスの生徒だけ", !(await ins.innerText()).includes("ad-other"));
    const two = await run(), n = Number(two.match(/読み取り (\d+)件/)[1]), all = Number(one.match(/読み取り (\d+)件/)[1]); check("分析：2回目は新しい記録だけ", /新しい記録/.test(two) && n < all, {one, two}); if (OUT) await ins.screenshot({path: path.join(OUT, "insight.png")});
    check("教員：横にはみ出さない・エラーなし", await tp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) && !T.errors.length, T.errors); await tp.click("#auth-logout"); await tp.waitForTimeout(2000); check("教員：ログアウトで控えが消える", await tp.evaluate(() => !Object.keys(localStorage).some(k => k.startsWith("mp-insight-"))));
  } catch (e) { check("最後まで動く", false, String(e.stack || e)); } finally { await browser.close(); server.close(); }
  console.log(checks.filter(Boolean).length + "/" + checks.length); process.exit(checks.every(Boolean) ? 0 : 1);
})();
