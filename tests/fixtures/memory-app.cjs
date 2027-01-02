// The real app files on a made-up address with an in-memory stand-in for the Firebase SDK (synthetic data only).
// Every request is answered here; nothing leaves this machine. Security Rules are NOT checked: use the emulator tests.
// APP_ROOT serves another checkout of the app (before/after runs).
const fs=require("fs"),path=require("path"),{chromium}=require("playwright");
const APP=path.resolve(process.env.APP_ROOT||path.join(__dirname,"..","..")),ORIGIN="https://bbmathteacher.github.io",BASE=ORIGIN+"/Math-practice/";
const types={".js":"text/javascript",".css":"text/css",".html":"text/html",".json":"application/json",".png":"image/png",".webp":"image/webp",".woff2":"font/woff2",".svg":"image/svg+xml"};
const DB=new Map(),state={traits:null,log:[]};
const val=x=>x&&typeof x==="object"&&"__ts" in x?x.__ts:x,cmp=(a,b)=>{a=val(a);b=val(b);return a===b?0:a==null?-1:b==null?1:a<b?-1:1};
function apply(old,d){const out={...old};for(const[k,x]of Object.entries(d)){if(x?.__op){if(x.__op==="now")out[k]={__ts:Date.now()};else if(x.__op==="inc")out[k]=(out[k]||0)+x.v;else if(x.__op==="union")out[k]=[...(out[k]||[]),...x.v];else delete out[k]}else if(x&&typeof x==="object"&&!Array.isArray(x)&&!("__ts"in x))out[k]=apply(d.__merge?out[k]||{}:{},x);else out[k]=x}return out}
function deep(old,d){const out={...old};for(const[k,x]of Object.entries(d)){if(x&&typeof x==="object"&&!Array.isArray(x)&&!("__ts"in x)&&!x.__op)out[k]=deep(out[k]&&typeof out[k]==="object"?out[k]:{},x);else Object.assign(out,apply(out,{[k]:x}));if(x?.__op==="del")delete out[k]}return out}
const H={get:({path:p})=>({d:DB.get(p)??null}),
 write(list){for(const w of list){if(w.t==="delete")DB.delete(w.path);else if(w.t==="update"){if(!DB.has(w.path))return{error:"not-found"};DB.set(w.path,apply(DB.get(w.path),w.d))}else DB.set(w.path,w.merge?deep(DB.get(w.path)||{},w.d):apply({},w.d))}return{ok:1}},
 query({path:p,w,o,n,last,after}){const depth=p.split("/").length+1,f=(k,d,x)=>x==="__name__"?k.split("/").pop():d[x];
  let rows=[...DB].filter(([k])=>k.startsWith(p+"/")&&k.split("/").length===depth).filter(([k,d])=>w.every(([x,op,v])=>{const a=f(k,d,x);if(op==="==")return cmp(a,v)===0;if(op==="in")return v.some(y=>cmp(a,y)===0);if(a==null)return false;const c=cmp(a,v);return op===">"?c>0:op===">="?c>=0:op==="<"?c<0:c<=0}));
  for(const[x]of o)rows=rows.filter(([k,d])=>f(k,d,x)!=null);const ord=(a,b)=>{for(const[x,dir]of o){const c=cmp(f(...a,x),f(...b,x));if(c)return dir==="desc"?-c:c}return a[0]<b[0]?-1:a[0]>b[0]?1:0};rows.sort(ord);
  if(after){const ix=rows.findIndex(([k,d])=>{for(let i=0;i<o.length&&i<after.v.length;i++){const c=cmp(f(k,d,o[i][0]),after.v[i]);if(c)return o[i][1]==="desc"?c<0:c>0}return after.id?k.split("/").pop()>after.id:false});rows=ix<0?[]:rows.slice(ix)}
  if(n)rows=last?rows.slice(-n):rows.slice(0,n);return{rows}}};
async function launch(){return chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--lang=ja-JP"],env:{...process.env,LANGUAGE:"ja",LANG:"ja_JP.UTF-8"}})}
async function open(browser,{as="",view="pc",popup="",init="",query=""}={}){
 const vp=view==="phone"?{width:390,height:844}:view==="tablet"?{width:820,height:1100}:{width:940,height:860};
 const ctx=await browser.newContext({viewport:vp,deviceScaleFactor:1,isMobile:view==="phone",hasTouch:view==="phone",locale:"ja-JP",timezoneId:"Asia/Tokyo",reducedMotion:"reduce"});
 await ctx.addInitScript(`window.__as=${JSON.stringify(as)};window.__popup=${JSON.stringify(popup)};${init}`);
 await ctx.route("**/*",async r=>{const u=new URL(r.request().url()),js=(b,t="text/javascript")=>r.fulfill({status:200,contentType:t,body:b});
  if(/firebasejs/.test(u.pathname))return js(u.pathname.includes("app-compat")?fs.readFileSync(__dirname+"/memory-firebase.js","utf8"):"");
  if(u.hostname==="fonts.googleapis.com")return js([[400,"Regular"],[500,"Medium"],[700,"Bold"],[800,"Black"]].map(([w,n])=>`@font-face{font-family:"Noto Sans JP";font-weight:${w};src:local("Noto Sans CJK JP ${n}"),local("NotoSansCJKjp-${n}")}`).join(""),"text/css");
  if(u.pathname.startsWith("/__db/"))return js(JSON.stringify(H[u.pathname.slice(6)](JSON.parse(r.request().postData()))),"application/json");
  if(u.origin!==ORIGIN){state.log.push("blocked "+u.href);return r.abort()}
  if(u.pathname.endsWith("/question-select.js")&&state.traits)return js("window.QuestionSelectData="+JSON.stringify(state.traits));
  const f=path.join(APP,decodeURIComponent(u.pathname.replace("/Math-practice/","/")).replace(/\/$/,"/index.html"));
  if(!f.startsWith(APP)||!fs.existsSync(f)||fs.statSync(f).isDirectory())return r.fulfill({status:404,body:""});
  return r.fulfill({status:200,contentType:types[path.extname(f)]||"application/octet-stream",body:fs.readFileSync(f)})});
 const page=await ctx.newPage();page.errors=[];page.dialogs=[];page.answer=null;page.on("pageerror",e=>page.errors.push(String(e)));page.on("console",m=>{if(["error","warning"].includes(m.type()))page.errors.push(m.text())});page.on("dialog",d=>{page.dialogs.push(d.message());page.answer===false?d.dismiss():d.accept(page.answer||undefined)});
 await page.goto(BASE+query);await page.waitForFunction(()=>window.mathPracticeFirebase?.auth);await page.waitForTimeout(300);return page}
module.exports={DB,state,launch,open,APP,BASE};
