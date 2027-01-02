// 生徒の画面（統合ホーム・学ぶ・課題・成長）と、レベルアップの演出を、本物のアプリと合成データで確かめる。Firebase・本物の問題・個人情報は使わない。
//   node tests/student-ui-browser.cjs            E2E_OUT=<フォルダ> を付けると画像を保存。ROOT=<別の版> で、変更前の版の画像も撮れる（SHOTS=1：画像だけ）
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict"), {chromium} = require("playwright");
const ROOT = path.resolve(process.env.ROOT || path.join(__dirname, "..")), OUT = process.env.E2E_OUT, SHOTS = process.env.SHOTS === "1", {build, hierarchy} = require("../question-bank-build.cjs");
global.window = global; require("../growth/growth-config.js"); const E = require("../growth/growth-engine.js"), G = global.MathGrowthConfig; delete global.window;
const DAY = 864e5, now = Date.now(), today = E.dayNow(now), date = n => E.dateOf(today - n);
const rows = []; for (const level of ["beginner", "standard", "advanced"]) for (let i = 0; i < 24; i++) rows.push({id: "syn-" + level[0] + i, materialId: "syn-" + level, subject: "数学Ⅱ", chapter: "三角関数", section: "三角関数", subunit: "単元" + (1 + i % 3), kind: "類題", originalId: "o" + (i % 8), problemNumber: String(i + 1),
  text: "合成問題 " + (i + 1) + "：$\\frac{" + (i + 1) + "}{\\sqrt{3}}$ について、正しいものを選べ。", choices: ["$1$", "$2$", "$3$", "$\\sqrt{" + (i + 2) + "}$"], answer: 0, explanation: "方針：$x$ を整理する。\n答え：$1$", mathFormat: "texlite1", published: true});
const docs = {}; for (const level of ["beginner", "standard", "advanced"]) docs["mathPracticeMaterials/syn-" + level] = {title: "三角関数（" + level + "）", subject: "数学Ⅱ", unit: "数学Ⅱ", chapter: "三角関数", level, published: true};
docs["mathPracticeMaterials/syn-standard"].dailyChallenge = {enabled: true, units: ["単元1"], count: 3};
for (const [n, body] of Object.entries(hierarchy(build(rows, rows.map(q => q.id)), "synthetic").files)) docs[n === "manifest.json" ? "mpCatalog/current" : (n.startsWith("index/") ? "mpCatalogPages/" : "mpUnits/") + n.replace("index/", "").replace(".json", "")] = {body};
const history = Array.from({length: 40}, (_, i) => ({...Object.fromEntries(["materialId", "subject", "chapter", "section", "subunit", "originalId", "problemNumber"].map(k => [k, rows[i].k ?? rows[i][k]])), questionId: rows[i].id, uid: "u1", classId: "c1", correct: i % 3 > 0, date: date(1 + i % 6), at: now - (1 + i % 6) * DAY, practiceMode: "normal"}));
const xpOf = level => { let lo = 0, hi = 5e6; while (lo < hi) { const m = (lo + hi) >> 1; E.level(m, G.levels).level >= level ? hi = m : lo = m + 1; } return lo; };
/** 合成の生徒：level＝いまのレベル、left＝次のレベルまでの残り（少ないと、解いた時に上がる） */
function person({level, left, color, assignments = 2}) {
  const state = E.empty(), xp = left ? xpOf(level + 1) - left : xpOf(level) + Math.round((xpOf(Math.min(100, level + 1)) - xpOf(level)) * .4); state.past = xp; state.upTo = today - 1; if (color) state.look = {color, at: 1};
  const unit = E.unitOf(rows[24]), task = (id, title, until) => ({id, data: {title, to: "*", published: true, form: "any", mode: "STANDARD", from: now - 2 * DAY, until, note: "", scopes: [unit], pool: 24, goal: {count: 10, accuracy: 70}}});
  return {"mpAccess/u1": {status: "approved", role: "student", classId: "c1", number: 1, name: "合成"}, "mpSettings/access": {paused: false}, "mpGrowth/u1": {uid: "u1", classId: "c1", rev: 3, day: today - 1, open: xp, xp, level, body: JSON.stringify(state), missions: {}}, list: [task("a1", "三角関数の合成（とても長い題名でも、はみ出さずに折り返して読めること）", now + 2 * DAY), task("a2", "標準問題の確認", now + 5 * DAY)].slice(0, assignments)};
}
const sdk = `(()=>{class TS{constructor(m){this.m=m}static fromMillis(m){return new TS(m)}static now(){return new TS(Date.now())}toMillis(){return this.m}toDate(){return new Date(this.m)}}
const own=window.__own,S=window.__db={reads:0,writes:[]},meta={fromCache:false},snap=(id,d)=>({id,exists:d!=null,data:()=>d??undefined,get:k=>d?.[k],metadata:meta});
async function get(p){S.reads++;const id=p.split("/").at(-1);if(own[p])return snap(id,own[p]);const r=await fetch("/__db/"+p);return snap(id,r.ok?await r.json():null)}
function query(p){const q={get:async()=>{let ds=[];if(p==="mathPracticeMaterials"||p==="mathPracticeAttempts"){const r=await(await fetch("/__db/"+p)).json();ds=Object.entries(r).map(([k,v])=>snap(k,v.at?{...v,createdAt:new TS(v.at)}:v))}if(p.endsWith("/assignments"))ds=own.list.map(a=>snap(a.id,a.data));S.reads+=ds.length;return{docs:ds,size:ds.length,empty:!ds.length,forEach:f=>ds.forEach(f),metadata:meta}},
onSnapshot:(a,b)=>{const f=typeof a==="function"?a:b;setTimeout(()=>f({docs:[],size:0,empty:true,forEach(){},docChanges:()=>[],metadata:meta}));return()=>{}},doc:i=>ref(p+"/"+(i||"auto"+Math.random()))};for(const k of["where","orderBy","limit","startAfter","limitToLast"])q[k]=()=>q;return q}
function ref(p){const w=async d=>{S.writes.push(p);own[p]={...own[p],...d}};return{id:p.split("/").at(-1),path:p,get:()=>get(p),set:w,update:w,delete:async()=>{},collection:c=>query(p+"/"+c),onSnapshot:(a,b)=>{const f=typeof a==="function"?a:b;get(p).then(f);return()=>{}}}}
const batch=()=>{const l=[];return{set(r,d){l.push([r,d])},update(r,d){l.push([r,d])},delete(){},commit:async()=>{for(const [r,d] of l)await r.set(d)}}};
const db={collection:query,doc:ref,collectionGroup:query,batch,runTransaction:async f=>f({get:r=>r.get(),set:(r,d)=>r.set(d),update:(r,d)=>r.set(d)})};
const auth={currentUser:{uid:"u1",getIdTokenResult:async()=>({signInProvider:"google.com"})},onAuthStateChanged:f=>setTimeout(()=>f(auth.currentUser)),signOut:async()=>{}};
const F={apps:[],initializeApp:c=>{const a={options:c,name:"math-practice"};F.apps.push(a);return a},auth:()=>auth,firestore:()=>db};
F.firestore.Timestamp=TS;F.firestore.FieldValue={serverTimestamp:()=>new TS(Date.now()),increment:v=>v,arrayUnion:(...x)=>x,delete:()=>null};F.firestore.FieldPath={documentId:()=>"__name__"};F.auth.GoogleAuthProvider=function(){};window.firebase=F})();`;
const lists = {mathPracticeMaterials: Object.fromEntries(Object.entries(docs).filter(([k]) => k.startsWith("mathPracticeMaterials/")).map(([k, v]) => [k.split("/")[1], v])), mathPracticeAttempts: Object.fromEntries(history.map((h, i) => ["h" + i, h]))};
const types = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"};
let broken = null;                                                                  // 読み込みに失敗させるファイル
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname), send = (s, t, b) => { res.writeHead(s, {"Content-Type": t}); res.end(b); };
  if (p.startsWith("/__db/")) { const k = p.slice(6), v = k.includes("/") ? docs[k] : lists[k] || {}; return v ? send(200, "application/json", JSON.stringify(v)) : send(404, "text/plain", ""); }
  const f = path.join(ROOT, p === "/" ? "index.html" : p); if (broken?.test(p) || !f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, "text/plain", "");
  send(200, types[path.extname(f)] || "application/octet-stream", fs.readFileSync(f));
});
async function open(browser, who, {width = 390, motion = "no-preference", gate} = {}) {
  const phone = width < 820, context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, reducedMotion: motion}), errors = [];
  await context.route(/^https:/, r => /firebasejs.*app-compat/.test(r.request().url()) ? r.fulfill({contentType: "text/javascript", body: sdk}) : /gstatic\.com\/firebasejs/.test(r.request().url()) ? r.fulfill({contentType: "text/javascript", body: ""}) : r.abort());
  await context.addInitScript(o => { window.__own = o; }, who); const page = await context.newPage(); page.on("pageerror", e => errors.push(e.message)); page.on("dialog", d => d.accept());
  await page.goto("http://127.0.0.1:" + server.address().port + "/index.html"); await page.waitForFunction(() => window.mathPracticeUser);
  await page.evaluate(g => { if (g) window.mathPracticeGate = g; window.dispatchEvent(new CustomEvent("mathpractice-authenticated", {detail: {user: mathPracticeUser, profile: {status: "approved", role: "student", classId: "c1", number: 1, name: "合成"}, viewRole: "student"}})); }, gate);
  await page.waitForFunction(() => document.querySelector(".shell-host")?.childElementCount && window.MathPracticeApp.questions().length && (window.MathPracticeGrowthApp.view()?.level || window.mathPracticeGate?.growth === false), null, {timeout: 20000}); await page.waitForTimeout(900);
  const shot = async (n, full = false) => { if (OUT) { fs.mkdirSync(OUT, {recursive: true}); await page.screenshot({path: path.join(OUT, n + ".png"), fullPage: full}); } };
  const go = async name => { await page.locator("#student-view .shell-nav button", {hasText: name}).click(); await page.waitForTimeout(500); };
  const fits = async what => { const w = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, [...document.querySelectorAll("#student-view button,.mg-student button,.ev-fx-modal button")].filter(b => b.offsetParent && b.getBoundingClientRect().height < 43 && !b.matches(".mi-obs-more")).map(b => b.className + ":" + b.textContent.slice(0, 20))]); if (!SHOTS) { assert(w[0] <= 1, what + "：横にはみ出す " + w[0]); assert.deepEqual(w[1], [], what + "：押しにくいボタン"); } };
  return {page, context, errors, shot, go, fits};
}
module.exports = {person, open, server};
if (require.main === module) server.listen(0, "127.0.0.1", async () => {
  const browser = await chromium.launch(), check = (c, m) => { if (!SHOTS) assert(c, m); };
  async function screens(width) {
    const t = await open(browser, person({level: 21}), {width}), names = [["home", null], ["learn", "学ぶ"], ["tasks", "課題"], ["growth", "成長"], ["record", "記録"]];
    for (const [id, tab] of names) { if (tab) await t.go(tab); await t.fits(width + " " + id); await t.shot(id + "-" + width, true); }
    if (!SHOTS) { await t.go("課題"); await t.page.getByRole("tab", {name: /ミッション/}).click(); await t.fits("missions"); await t.shot("missions-" + width, true); check(await t.page.locator("#student-tasks").isHidden() && await t.page.locator(".e4-mission-list").first().isVisible(), "ミッションの画面"); await t.page.getByRole("tab", {name: /教員課題/}).click(); check(await t.page.locator("#student-tasks").isVisible(), "教員課題に戻る"); }
    await t.page.evaluate(() => window.MathPracticeGrowthApp.open("growth")); await t.page.waitForTimeout(500); await t.fits("dialog"); await t.shot("dialog-" + width);
    assert.deepEqual(t.errors, []); await t.context.close();
  }
  const levels = async () => {
    for (const [level, color, stage] of [[1, "", "SEED"], [9, "", "SEED"], [30, "green", "PRISM"], [70, "gold", ""], [100, "purple", "INFINITY"]]) {
      const t = await open(browser, person({level, color, assignments: 0})); const v = await t.page.evaluate(() => ({lv: document.querySelector(".mi-obs-lv")?.textContent, drawn: document.querySelectorAll("#student-view .mg-orb.is-cockpit.is-drawn canvas").length, all: document.querySelectorAll("canvas").length, color: document.querySelector(".mg-orb.is-cockpit")?.dataset.color, crown: !!document.querySelector(".mi-obs-lvrow .mg-crown"), weak: document.querySelector("[data-home-action=weak]").disabled, detective: document.querySelector(".shell-more")?.textContent || "", stage: window.MathPracticeGrowthApp.view().evolution.stage.id}));
      assert.equal(v.lv, "Lv." + level); assert.equal(v.drawn, 1); assert(v.all <= 3, "canvas が増えすぎ " + v.all); assert.equal(v.color, color || "blue"); assert.equal(v.crown, level >= 30); assert.equal(v.weak, level < 5); assert.equal(/Lv\.10 で解放/.test(v.detective), level < 10); if (stage) assert.equal(v.stage, stage);
      await t.shot("level-" + level); assert.deepEqual(t.errors, []); await t.context.close();
    }
  };
  /** 1問解いて、ほんとうにレベルが上がった時だけ演出が出る。解いている間は出ない */
  const levelUp = async (level, kind, motion) => {
    const t = await open(browser, person({level, left: 1, assignments: 0}), {motion}), p = t.page, fx = p.locator(".ev-fx-modal"), reads = await p.evaluate(() => window.__db.reads); assert.equal(await fx.count(), 0, "開いただけで演出が出た");
    await t.go("学ぶ"); await p.evaluate(() => document.querySelector("[data-mode=free] button").click()); await p.evaluate(() => { const f = k => document.querySelector('#student-free-settings [data-f="' + k + '"]'); for (const [k, v] of [["subject", "数学Ⅱ"], ["chapter", "三角関数"], ["level", "standard"]]) { f(k).value = v; f(k).dispatchEvent(new Event("change", {bubbles: true})); } f("count").value = "10"; f("start").click(); }); await p.waitForFunction(() => !document.querySelector("#practice-view").classList.contains("hidden"));
    await p.locator("#question-choices .choice-button").first().click(); await p.locator("#check-answer").click(); await p.waitForTimeout(1500); assert.equal(await fx.count(), 0, "解いている間に演出が出た");
    await p.evaluate(() => { document.querySelector("#back-to-student").click(); document.querySelectorAll("dialog[open]").forEach(d => d.close()); }); await fx.waitFor({timeout: 8000}); assert(await fx.evaluate((n, k) => n.classList.contains("is-" + k), kind), kind + " ではない " + await fx.getAttribute("class"));
    await p.waitForTimeout(motion === "reduce" ? 200 : 900); await t.fits("fx"); await t.shot("fx-" + kind + (motion === "reduce" ? "-reduced" : "")); const text = await fx.innerText(); assert(text.includes(String(level + 1)) || kind === "evolve", text); if (motion === "reduce") assert.match(text, /静止/);
    await p.keyboard.press("Escape"); assert.equal(await fx.count(), 0); await p.waitForTimeout(2200); assert.equal(await fx.count(), 0, "2回出た"); assert.equal(await p.evaluate(() => window.MathPracticeGrowthApp.view().level.level), level + 1); assert.deepEqual(t.errors, []); await t.context.close(); return [kind, reads];
  };
  const trouble = async () => {
    broken = /evolution-renderer\.js/; const a = await open(browser, person({level: 21})); assert.match(await a.page.locator(".mg-orb.is-cockpit").innerText(), /Lv21/); assert.deepEqual(a.errors, []); await a.context.close(); broken = null;
    const b = await open(browser, person({level: 21}), {gate: {growth: false}}); assert.match(await b.page.locator(".shell-host").innerText(), /停止中/); assert.equal(await b.page.locator("canvas").count(), 0); await b.shot("stopped"); assert.deepEqual(b.errors, []); await b.context.close();
    const c = await open(browser, person({level: 21})); await c.page.evaluate(() => window.dispatchEvent(new CustomEvent("mathpractice-access-revoked"))); await c.page.waitForTimeout(300); assert.equal(await c.page.locator("canvas,.shell-host,.shell-part,.mi-mode-banner,.ev-fx-backdrop").count(), 0, "利用停止の後に残っている"); await c.context.close();
  };
  try {
    await Promise.all([360, 390, 768, 1280].map(screens));
    if (!SHOTS) { await Promise.all([levels(), levelUp(21, "levelup"), levelUp(24, "evolve"), levelUp(29, "crown"), levelUp(99, "lv100", "reduce")]); await trouble(); }
    console.log("PASS 生徒の画面（4つの幅）・レベルの境目・演出・読み込み失敗・停止中");
  } catch (e) { console.error(e); process.exitCode = 1; } finally { await browser.close(); server.close(); server.closeAllConnections(); }
});
