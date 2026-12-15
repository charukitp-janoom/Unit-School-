const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');const {createGas}=require('./mock-gas');
(async()=>{
 const root=path.resolve(__dirname,'..'),g=createGas();g.register();g.seed();
 for(let n=4;n<=20;n++)g.sheets.get('Questions').appendRow(['q'+n,'Question '+n,'yes','no','third','fourth','A','ทั่วไป','YES']);g.context.clearCache('Questions');
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const ctx=await browser.newContext({viewport:{width:430,height:900}});let errors=[];
 await ctx.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.hostname==='script.google.com'){
   try {const body=request.method()==='GET'?{action:'get_config'}:request.postDataJSON();const response=g.context.apiDispatch(body);return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(response)});}catch(error){return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({status:'error',message:error.message})});}
  }
  if(url.hostname==='static.line-scdn.net')return route.fulfill({contentType:'text/javascript',body:`window.liff={init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>${JSON.stringify(g.token)},getProfile:async()=>({userId:${JSON.stringify(g.uid)},displayName:'กำลังพลทดสอบ'}),login:()=>{},closeWindow:()=>{},isInClient:()=>true,openWindow:()=>{}};`});
  if(url.hostname==='unit-school.test'){
   const name=decodeURIComponent(url.pathname.slice(1)),file=path.join(root,name);
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({contentType:name.endsWith('.js')?'text/javascript':'text/html',body:fs.readFileSync(file)});
  }
  return route.fulfill({body:'',status:200});
 });
 fs.mkdirSync(path.join(root,'..','output','unit-school-ui'),{recursive:true});
 for(const file of fs.readdirSync(root).filter(f=>/^liff-.*\.html$/.test(f))){
  const page=await ctx.newPage(),local=[];page.on('pageerror',e=>local.push(e.message));
  await page.goto('http://unit-school.test/'+file);await page.waitForTimeout(250);
  if(file==='liff-admin.html'){
   await page.locator('#inp-pin').fill(g.properties.ADMIN_SECRET);await page.getByRole('button',{name:/เข้าสู่ระบบ/}).first().click();await page.waitForTimeout(250);
  }
  if(['liff-game.html','liff-survival.html','liff-codebreaker.html','liff-flashcard.html'].includes(file)){
   await page.evaluate(()=>startGame());
   if(file==='liff-game.html'||file==='liff-survival.html')await page.evaluate(()=>selectAnswer('A'));
   if(file==='liff-flashcard.html')await page.evaluate(async()=>{isDragging=true;currentX=0;currentY=0;await dragEnd({});await handleSwipe('right');});
   if(file==='liff-codebreaker.html')await page.evaluate(async()=>{const b=document.querySelector('[data-real-key="B"]');if(!b)throw Error('No cut wire');await cutWire(Number(b.id.split('-').pop()));});
   await page.waitForTimeout(200);
  }
  await page.screenshot({path:path.join(root,'..','output','unit-school-ui',file.replace('.html','.png')),fullPage:true});
  errors.push(...local.map(e=>file+': '+e));console.log(file+': '+(local.length?'FAIL '+local.join('; '):'loaded'));
  await page.close();
 }
 await browser.close();assert.deepEqual(errors,[]);console.log('13 LIFF pages loaded in Chromium with mocked LINE/GAS. No live service requests.');
})().catch(e=>{console.error(e);process.exitCode=1;});
