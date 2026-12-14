const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const {once} = require("node:events");

async function browserSmoke({base,signIn,advanceClock}) {
  const {chromium}=require("playwright");
  const app=http.createServer((req,res)=>{
    if (["/weekly-challenge.js","/math-render.js"].includes(req.url)) {
      res.setHeader("Content-Type","text/javascript");
      return res.end(fs.readFileSync(path.join(__dirname,"..",req.url.slice(1))));
    }
    res.setHeader("Content-Type","text/html; charset=utf-8");
    res.end('<meta name="viewport" content="width=device-width, initial-scale=1">'+
      '<meta name="math-practice-weekly-api" content="'+new URL(base).origin+'">'+
      '<div id="exam"></div><script src="/math-render.js"></script><script src="/weekly-challenge.js"></script>');
  }).listen(8137,"127.0.0.1");
  await once(app,"listening");
  const browser=await chromium.launch(process.env.WEEKLY_CHROMIUM ? {executablePath:process.env.WEEKLY_CHROMIUM} : {});
  try {
    for (const [i,viewport] of [{width:390,height:844},{width:820,height:1180},{width:1366,height:900}].entries()) {
      const page=await browser.newPage({viewport});
      const token=await signIn(i+1);
      await page.goto("http://127.0.0.1:8137");
      await page.evaluate(token=>{
        const user={getIdToken:async()=>token};
        return MathPracticeWeekly.student(document.querySelector("#exam"),
          (action,input)=>MathPracticeWeekly.request(user,action,input),MathPracticeMath,()=>true);
      },token);
      await page.getByRole("button",{name:"本日の受験を始める"}).click();
      await page.getByText("1 / 10問").waitFor();
      await page.locator('input[type=radio]').first().check();
      assert(await page.getByRole("button",{name:"回答を送信"}).isDisabled());
      advanceClock(5000);
      await page.getByRole("button",{name:"回答を送信"}).click();
      await page.getByText("2 / 10問").waitFor();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.close();
    }
    console.log("Weekly browser: phone, tablet, PC passed");
  } finally {
    await browser.close();
    app.close();
  }
}
module.exports={browserSmoke};
