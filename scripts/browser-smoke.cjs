const { chromium } = require("playwright");
const fs = require("node:fs");
const http = require("node:http");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..", "public");
const proposals = [
  { id: 1, text:"dobije više sigurnih biciklističkih staza", description:"Povezivanje naselja, škole i kolodvora.", category:"Promet", support:7, createdAt:"2026-12-31T12:00:00Z", supported:false },
  { id: 2, text:"uredi parkove i igrališta", description:"Više hlada i klupa.", category:"Okoliš", support:4, createdAt:"2026-12-30T12:00:00Z", supported:false }
];
let verified=false, support=7, submitted=false, loadFail=false;
const types={".html":"text/html",".css":"text/css",".js":"application/javascript",".webp":"image/webp"};
const server=http.createServer((req,res)=>{
  let p=new URL(req.url,"http://localhost").pathname;
  if(p==="/") p="/index.html";
  const file=path.resolve(root,"."+p);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
  res.setHeader("Content-Type",types[path.extname(file)]||"application/octet-stream");res.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 try {
 const url="http://127.0.0.1:"+server.address().port;
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.setDefaultTimeout(10000);
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 // This is an isolated UI test. No production API or real Turnstile token is used.
 await page.route("https://challenges.cloudflare.com/**",r=>r.fulfill({contentType:"application/javascript",body:`
  const target=document.querySelector('.cf-turnstile');
  const input=document.createElement('input'); input.type='hidden'; input.name='cf-turnstile-response'; input.value='proposal'; target.appendChild(input);
  window.turnstile={render(sel,opts){document.querySelector(sel).textContent='Test: provjera spremna'; setTimeout(()=>opts.callback('support'),5); return 'support-widget';},reset(){},remove(){}};
 `}));
 await page.route("**/api/**",async r=>{
  const p=new URL(r.request().url()).pathname;
  const method=r.request().method();
  const response=(status,body)=>r.fulfill({status,contentType:"application/json",body:JSON.stringify(body)});
  if(p==="/api/proposals"&&method==="GET") return loadFail?response(503,{error:"Nije dostupno"}):response(200,proposals.map((x,i)=>i?x:{...x,support,supported:verified}));
  if(p==="/api/proposals"&&method==="POST"){submitted=true;assert.equal(r.request().postDataJSON().rulesAccepted,true);return response(201,{success:true});}
  if(p.endsWith("/support")){if(!verified&&!r.request().postData()) return response(428,{code:"verification_required"});verified=true;support+=1;return response(200,{success:true,support,supported:true});}
  if(p==="/api/admin/proposals") return response(200,proposals.map(x=>({...x,status:"approved"})).concat([{...proposals[0],id:99,text:"Tajni prijedlog",status:"pending"}]));
  if(p==="/api/admin/stats") return response(200,{totalProposals:3,pendingProposals:1,approvedProposals:2,rejectedProposals:0,totalSupports:12,approvalRate:66.7,averageModerationHours:1,byCategory:[]});
  return response(404,{error:"not found"});
 });
 await page.goto(url);await page.locator(".proposal-card").first().waitFor();
 assert.equal(await page.locator(".proposal-card").count(),2);
 await page.locator("#searchInput").fill("biciklističkih");
 assert.equal(await page.locator(".proposal-card").count(),1);
 await page.locator("#clearFilters").click();
 assert.equal(await page.locator(".proposal-card").count(),2);
 await page.locator("#categoryFilter").selectOption("Okoliš");
 assert.equal(await page.locator(".proposal-card").count(),1);
 await page.locator("#clearFilters").click();
 await page.locator('[data-support-id="1"]').click();
 await page.locator("#supportDialog[open]").waitFor();
 await page.locator("#confirmSupport").click();
 await page.getByText("Podržano ✓").waitFor();
 assert.equal(support,8);
 await page.reload();await page.getByText("Podržano ✓").waitFor();
 await page.locator("#proposalText").fill("uredi nova dječja igrališta");
 await page.locator("#proposalCategory").selectOption("Djeca i mladi");
 await page.locator("#rulesAccepted").check();
 await page.locator("#proposalForm button[type=submit]").click();
 await page.locator("#formFeedback:not([hidden])").waitFor();
 assert.equal(submitted,true);
 await page.locator("#openAdminButton").click();
 await page.locator("#adminCode").fill("mock");
 await page.locator("#adminLoginForm button[type=submit]").click();
 await page.locator("#adminPanelDialog[open]").waitFor();
 assert.equal(await page.locator("#adminList").getByText("Tajni prijedlog").count(),1);
 assert.equal(await page.locator("#proposalList").getByText("Tajni prijedlog").count(),0);
 await page.locator('[data-close=adminPanelDialog]').click();
 await page.waitForFunction(()=>document.querySelector("#adminList").childElementCount===0);
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:844});
  await page.evaluate(()=>window.scrollTo(0,0));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"Horizontal overflow at "+width+"px");
 }
 await page.setViewportSize({width:390,height:844});
 await page.locator("#menuButton").click();assert.equal(await page.locator("#menuButton").getAttribute("aria-expanded"),"true");
 await page.locator('#navLinks a[href="#prijedlozi"]').click();assert.equal(await page.locator("#menuButton").getAttribute("aria-expanded"),"false");
 loadFail=true;await page.reload();await page.locator("#retryLoad").waitFor();
 loadFail=false;await page.locator("#retryLoad").click();await page.locator(".proposal-card").first().waitFor();
 assert.deepEqual(errors,[]);
 console.log("Browser UI smoke check passed (mock API): desktop/mobile widths 320/390/768/1440, search, categories, support/reload, form, admin isolation, mobile navigation, retry.");
 } finally { await browser.close(); server.close(); }
})().catch(err=>{console.error(err);server.close();process.exitCode=1;});
