// Synthetic test page using the actual application stylesheet and renderers.
// No Firebase endpoint or real material data is used.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PREFIX = "/Math-practice/";
const pageHTML = '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<link rel="stylesheet" href="styles.css"><body><div class="app-shell"><main><div id="home">通常のホーム</div>' +
  '<section id="practice-view" class="workspace hidden"><article class="question-card"><h2 id="question-text"></h2>' +
  '<div id="question-figure"></div><div id="question-choices" class="choice-list"></div><div id="answer-feedback" class="feedback correct"></div>' +
  '<input id="answer" value="7"><div id="malformed"></div><div id="late" style="margin-top:2800px"></div>' +
  '</article></section></main></div><script src="math-render.js"></script><script src="math-figure.js"></script></body></html>';
const isAsset = url => url.includes("/vendor/katex-0.19.1/") || url.includes("/math-katex-renderer.js");
const contentType = f => f.endsWith(".js") ? "text/javascript; charset=utf-8" : f.endsWith(".css") ? "text/css; charset=utf-8" : f.endsWith(".woff2") ? "font/woff2" : "text/plain; charset=utf-8";
function server() {
  const app = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === PREFIX + "fixture") { res.writeHead(200, {"Content-Type":"text/html; charset=utf-8"}); res.end(pageHTML); return; }
    const f = url.pathname.slice(PREFIX.length);
    if (!url.pathname.startsWith(PREFIX) || !/^(?:styles\.css|math-render\.js|math-figure\.js|math-katex-renderer\.js|vendor\/katex-0\.19\.1\/(?:katex\.min\.(?:js|css)|math-display\.css|fonts\/[A-Za-z0-9_-]+\.woff2))$/.test(f)) {
      res.writeHead(404); res.end(); return;
    }
    try {
      const bytes = fs.readFileSync(path.join(ROOT, f));
      res.writeHead(200, {"Content-Type":contentType(f),"Cache-Control":"public, max-age=31536000, immutable"});
      res.end(bytes);
    } catch (_) { res.writeHead(404); res.end(); }
  });
  return new Promise(resolve => app.listen(0, "127.0.0.1", () => resolve({app, url: "http://127.0.0.1:" + app.address().port + PREFIX + "fixture"})));
}
const source = String.raw`$\overrightarrow{AB}=\frac{2\vec{a}+3\vec{b}}{5}$`;
const long = "$" + Array(25).fill(String.raw`\frac{\sqrt{3}}{2}\vec{a}`).join("+") + "$";
async function populate(page) {
  return page.evaluate(({source, long}) => {
    const M=window.MathPracticeMath;
    const q=document.getElementById("question-text");
    q.innerHTML=M.render("合成例： " + source, "texlite1");
    document.getElementById("question-choices").innerHTML='<button id="choice" data-choice="0" aria-pressed="true" class="choice-button selected"><span class="choice-key">A</span><span>'+M.render(source,"texlite1")+'</span></button><button id="long-choice" class="choice-button"><span class="choice-key">B</span><span>'+M.render(long,"texlite1")+'</span></button>';
    document.getElementById("choice").onclick=()=>document.body.dataset.clicked="yes";
    const f=document.getElementById("answer-feedback");
    f.innerHTML=M.explanation("方針："+source+"\n答え："+source,"texlite1");
    const figure = {svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 100"><path d="M10 50L100 50" stroke="#000000"/></svg>',alt:"合成図"};
    document.getElementById("question-figure").innerHTML=window.MathPracticeFigure.html({figure});
    document.getElementById("malformed").innerHTML=M.render(String.raw`<img src=x onerror=alert(1)> $\href{javascript:alert(1)}{x}$`,"texlite1");
    document.getElementById("late").innerHTML=M.render(source,"texlite1");
    return { legacy:q.querySelectorAll(".mp-math").length, katex:q.querySelectorAll(".katex").length, plain:M.plain(source,"texlite1") };
  },{source,long});
}
(async () => {
  const {app,url}=await server();
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
  const results=[];
  try {
    for (const width of [320,390,820,1366]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      let requests=[],pageErrors=[],outside=[];
      page.on("request",r=>{if(isAsset(r.url()))requests.push(r.url()); if(!r.url().startsWith(url.split(PREFIX)[0])&&!r.url().startsWith("data:"))outside.push(r.url());});
      page.on("pageerror",e=>pageErrors.push(e.message));
      await page.route("**/vendor/katex-0.19.1/katex.min.js",async route=>{await new Promise(r=>setTimeout(r,150));await route.continue();});
      await page.goto(url);
      const initial=await populate(page);
      assert.equal(initial.legacy,1);
      assert.equal(initial.katex,0);
      await page.waitForTimeout(150);
      assert.equal(requests.length,0,"hidden math downloaded assets");
      await page.evaluate(()=>{document.getElementById("practice-view").classList.remove("hidden");document.getElementById("answer").value="42";});
      await page.waitForFunction(()=>document.querySelector("#question-text .katex"));
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForFunction(()=>document.querySelector("#choice .katex"));
      assert.equal(await page.getAttribute("#choice","aria-pressed"),"true");
      assert.equal(await page.inputValue("#answer"),"42");
      await page.locator("#choice").click();
      assert.equal(await page.getAttribute("body","data-clicked"),"yes");
      await page.locator("#long-choice").scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelector("#long-choice .katex"));
      assert.equal(await page.locator("#late .katex").count(),0);
      const firstAssets=requests.filter(r=>!r.endsWith(".woff2"));
      assert.equal(new Set(firstAssets).size,4);
      assert.equal(firstAssets.length,4);
      await page.locator("#late").scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelector("#late .katex"));
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(requests.filter(r=>!r.endsWith(".woff2")).length,4);
      await page.evaluate(()=>window.scrollTo(0,0));
      const metrics=await page.evaluate(()=>{
        const card=document.querySelector(".question-card");
        const figure=document.querySelector("#question-figure img");
        return {pageOverflow:document.documentElement.scrollWidth>innerWidth+1,cardOverflow:card.scrollWidth>card.clientWidth+1,formulaScrolls:[...card.querySelectorAll(".mp-katex-preview")].filter(e=>e.scrollWidth>e.clientWidth+1).length,
          mathErrors:card.querySelectorAll(".katex-error").length,unsafe:document.querySelectorAll("#malformed img,#malformed a,#malformed script").length,figure:Boolean(figure?.complete&&figure.naturalWidth),font:document.fonts.check("16px KaTeX_Main")};
      });
      assert.equal(metrics.pageOverflow,false);
      assert.equal(metrics.cardOverflow,false);
      assert.equal(metrics.mathErrors,0);
      assert.equal(metrics.unsafe,0);
      assert.ok(!/\$|\\vec|\\frac/.test(await page.locator("#question-text").innerText()));
      assert.ok(metrics.figure&&metrics.font);
      assert.equal(pageErrors.length,0);
      assert.equal(outside.length,0);
      const fontFiles=[...new Set(requests.filter(r=>r.endsWith(".woff2")))].map(u=>new URL(u).pathname.slice(PREFIX.length));
      const fontBytes=fontFiles.reduce((n,f)=>n+fs.statSync(path.join(ROOT,f)).size,0);
      results.push({width,firstCoreRequests:4,fontRequests:fontFiles.length,fontBytes,repeatCoreRequests:0,...metrics});
      await page.close();
    }
    for (const mode of ["legacy","no-intersection-observer","no-mutation-observer","asset-failure","no-response-json"]) {
      const page=await browser.newPage({viewport:{width:390,height:900}});
      let requests=0;
      page.on("request",r=>{if(isAsset(r.url()))requests++;});
      if(mode==="no-intersection-observer")await page.addInitScript(()=>{window.IntersectionObserver=undefined;});
      if(mode==="no-mutation-observer")await page.addInitScript(()=>{window.MutationObserver=undefined;});
      if(mode==="no-response-json")await page.addInitScript(()=>{Response.json=undefined;});
      if(mode==="asset-failure")await page.route("**/vendor/katex-0.19.1/katex.min.js",r=>r.abort());
      await page.goto(url+(mode==="legacy"?"?mathRenderer=legacy":""));
      await populate(page);
      await page.evaluate(()=>document.getElementById("practice-view").classList.remove("hidden"));
      if(mode==="no-response-json"){
        assert.equal(await page.evaluate(()=>typeof Response.json),"undefined");
        await page.waitForFunction(()=>document.querySelector("#question-text .katex"));
        await page.locator("#choice").click();
        assert.equal(await page.getAttribute("body","data-clicked"),"yes");
        results.push({mode,katexUsable:true});
        await page.close();
        continue;
      }
      if(mode==="asset-failure")await page.waitForFunction(()=>!document.querySelector("#question-text [data-mp-math-pending]"));
      assert.equal(await page.locator("#question-text .mp-math").count(),1);
      assert.equal(await page.locator("#question-text .katex").count(),0);
      await page.locator("#choice").click();
      if(mode!=="asset-failure")assert.equal(requests,0);
      results.push({mode,legacyUsable:true,assetRequests:requests});
      await page.close();
    }
    console.log(JSON.stringify(results,null,2));
  } finally { await browser.close(); await new Promise(resolve=>app.close(resolve)); }
})().catch(e=>{console.error(e);process.exitCode=1;});
