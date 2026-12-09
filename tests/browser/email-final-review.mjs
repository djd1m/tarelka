/* global process, window, location, document, localStorage, sessionStorage, navigator, history, innerWidth, console, URL, Event */
// Independent final reviewer probes: actual production Next HTTPS and browser execution.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ?? '/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const base=process.env.EMAIL_FINAL_BASE;
assert(base && new URL(base).hostname==='127.0.0.1' && new URL(base).protocol==='https:', 'requires explicit loopback HTTPS');
const out=process.env.EMAIL_FINAL_ARTIFACTS??'/tmp/email-final-review-browser';mkdirSync(out,{recursive:true});
const results=[];
const proofPaths=['/auth/confirm-registration','/auth/verify-email'];
for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
 const browser=await engine.launch({headless:true,...(name==='chromium'?{args:['--no-sandbox']}:{})});
 try{
 for(const width of [320,375]){console.log('starting',name,width);
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900},locale:'ru-RU'});
  const external=[],errors=[],messages=[];await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(external.push(route.request().url()),route.abort()));
  await context.addInitScript(()=>{
   window.reviewEvents=[];window.Telegram={WebApp:{initData:'synthetic-untrusted-telegram-context'}};
   const originalFetch=window.fetch;window.fetch=function(...args){window.reviewEvents.push({kind:'fetch',url:String(args[0]),hash:location.hash});return originalFetch.apply(this,args);};
   const originalReplace=history.replaceState;history.replaceState=function(...args){window.reviewEvents.push({kind:'strip',before:location.hash});return originalReplace.apply(this,args);};
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>messages.push(m.text()));
  try{
   for(const path of proofPaths){
    const response=await context.request.get(base+path);assert.equal(response.status(),200);const html=await response.text();
    assert.match(response.headers()['cache-control']??'',/no-store/);assert.equal(response.headers()['referrer-policy'],'no-referrer');
    const csp=response.headers()['content-security-policy']??'',nonce=/nonce-([^'\s]+)/.exec(csp)?.[1];assert(nonce,'nonce CSP missing');
    const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m=>!/type=["']application\/(?:json|ld\+json)/.test(m[1]));
    assert(scripts.length>1);assert.match(scripts[0][1],new RegExp('nonce=["\']'+nonce));assert(!/\bsrc=|\basync\b|\bdefer\b|type=["']module/.test(scripts[0][1]));assert.match(scripts[0][2],/replaceState/);
    assert(!html.includes('telegram.org/js/'));writeFileSync(`${out}/${name}-${width}-${path.endsWith('verify-email')?'legacy':'registration'}.html`,html);
    for(const encoded of [path,path.replace('/auth/','/%61uth/')]){
     if(encoded!==path){const redirect=await context.request.get(base+encoded+'?return=https%3A%2F%2Fevil.test%2F',{maxRedirects:0});assert.equal(redirect.status(),307);const location=new URL(redirect.headers().location,base);assert.equal(location.origin,base);assert.equal(location.pathname,path);assert.equal(location.search,'');assert.equal(location.hash,'');assert.match(redirect.headers()['cache-control']??'',/no-store/);}
     const marker='M'.repeat(43);await page.goto(base+encoded+'?return=https%3A%2F%2Fevil.test%2F#token='+marker);await page.waitForLoadState('networkidle');
     assert.equal(decodeURIComponent(new URL(page.url()).pathname),path);assert.equal(new URL(page.url()).hash,'');if(encoded!==path&&name==='chromium')assert.equal(new URL(page.url()).search,'');
     const snapshot=await page.evaluate(async()=>({events:window.reviewEvents,storage:JSON.stringify([localStorage,sessionStorage]),workers:await navigator.serviceWorker.getRegistrations().then(x=>x.length),overflow:document.documentElement.scrollWidth>innerWidth}));
     assert(snapshot.events.some(e=>e.kind==='strip'&&e.before.includes('token=')));assert(snapshot.events.filter(e=>e.kind==='fetch').every(e=>e.hash===''));
     assert(!snapshot.events.some(e=>e.kind==='fetch'&&/telegram|\/confirm$/.test(e.url)));assert(!snapshot.storage.includes(marker));assert.equal(snapshot.workers,0);assert.equal(snapshot.overflow,false);
     for(const control of await page.locator('main button,main a,main input').all()){if(!await control.isVisible())continue;const box=await control.boundingBox();assert(box&&box.width>=43.5&&box.height>=43.5);}
    }
    await page.goto(base+path+'?token='+'Q'.repeat(43));await page.waitForLoadState('networkidle');
    for(const button of await page.getByRole('button',{name:/Подтвердить/}).all())if(await button.isVisible()&&await button.isEnabled())await button.click();
    assert(!(await page.evaluate(()=>window.reviewEvents)).some(e=>e.kind==='fetch'&&/\/confirm$/.test(e.url)));
   }
   assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert(!messages.join(' ').includes('M'.repeat(43)));assert(!messages.join(' ').includes('Q'.repeat(43)));
   results.push({engine:name,width,title:'first executable bootstrap clears direct and redirect-inherited fragments before asynchronous work',status:'passed'});
  }finally{await context.close();}
 }

 // Delayed network responses exercise actor ownership and retained failure feedback.
 {
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:900},locale:'ru-RU'});
  let me={authenticated:true,email:'actor-a@example.test',email_verified:false,email_verification_available:true,owner:false,partner:false};
  let release,requestStarted,deleteCount=0,logoutCount=0;
  let started=new Promise(resolve=>{requestStarted=resolve;});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==base)return route.abort();if(!u.pathname.startsWith('/api/'))return route.continue();
   if(u.pathname==='/api/v1/auth/me')return route.fulfill({contentType:'application/json',body:JSON.stringify({data:me})});
   if(u.pathname==='/api/v1/auth/logout'){logoutCount++;requestStarted();await new Promise(resolve=>{release=resolve;});return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'dependency_unavailable'}})});}
   if(u.pathname==='/api/v1/account'){deleteCount++;requestStarted();await new Promise(resolve=>{release=resolve;});return route.fulfill({contentType:'application/json',body:JSON.stringify({data:{accepted:true}})});}
   return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:{code:'unavailable'}})});
  });
  const page=await context.newPage();
  const ready=async()=>{await page.locator('section[aria-label="Аккаунт"][aria-busy="false"]').waitFor();};
  const invalidate=async()=>{const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/me');await page.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));await response;await ready();};
  try{
   await page.goto(base+'/settings');await ready();
   await page.getByRole('button',{name:'Выйти на этом устройстве',exact:true}).click();await started;release();
   await page.getByRole('alert').filter({hasText:'Не удалось выйти'}).waitFor();await invalidate();
   assert(await page.getByRole('alert').filter({hasText:'Не удалось выйти'}).isVisible());assert.equal(logoutCount,1);
   me={...me,email:'actor-b@example.test'};await invalidate();await page.getByText('actor-b@example.test',{exact:true}).waitFor();
   assert.equal(await page.getByRole('alert').filter({hasText:'Не удалось выйти'}).count(),0);
   results.push({engine:name,title:'failed logout feedback survives same-actor refresh and clears when the actor changes',status:'passed'});
   for(const action of ['withdraw','erase','erase-tg']){
    if(action==='erase-tg')me={...me,email:null,telegram_linked:true};
    await page.goto(base+'/settings');await ready();await page.locator('main summary').click();
    started=new Promise(resolve=>{requestStarted=resolve;});
    await page.getByRole('button',{name:action.startsWith('erase')?'Удалить аккаунт и данные':'Отозвать согласие',exact:false}).click();
    await page.getByRole('button',{name:action.startsWith('erase')?'Да, удалить всё':'Да, отозвать согласие',exact:true}).click();await started;
    assert(await page.getByRole('button',{name:'Выйти на этом устройстве',exact:true}).isDisabled());
    if(action!=='erase-tg')me={...me,email:action==='erase'?'actor-d@example.test':'actor-c@example.test'};await invalidate();
    if(me.email)await page.getByText(me.email,{exact:true}).waitFor();
    release();await page.getByRole('status').filter({hasText:'Выполняем действие'}).waitFor({state:'hidden'});
    assert.equal(await page.getByRole('status').filter({hasText:/Согласие отозвано|Удаление запущено/}).count(),0);
    assert.equal(await page.getByText('Удаление аккаунта запущено',{exact:true}).count(),0);
    assert(!(await page.getByRole('button',{name:'Выйти на этом устройстве',exact:true}).isDisabled()));
   }
   assert.equal(deleteCount,3);
   results.push({engine:name,title:'held privacy responses never attribute actor A success or erasure to actor B',status:'passed'});
  }finally{await context.close();}
 }

 {
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:900}});let healthy=false,offline=true,confirms=0;
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
   if(url.pathname==='/api/v1/auth/me')return route.fulfill({status:healthy?200:503,contentType:'application/json',body:JSON.stringify(healthy?{data:{authenticated:false,email_verification_available:true}}:{error:{code:'dependency_unavailable'}})});
   if(url.pathname==='/api/v1/auth/device')return route.fulfill({contentType:'application/json',body:'{}'});
   if(url.pathname==='/api/v1/auth/register/confirm'){confirms++;return offline?route.abort('internetdisconnected'):route.fulfill({status:410,contentType:'application/json',body:JSON.stringify({error:{code:'verification_invalid'}})});}
   return route.continue();
  });
  const page=await context.newPage();
  try{
   await page.goto(base+'/auth/confirm-registration#token='+'R'.repeat(43));await page.getByText('Не удалось проверить вход. Проверьте соединение и повторите.',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).count(),0);healthy=true;await page.getByRole('button',{name:'Повторить проверку',exact:true}).click();
   await page.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await page.getByRole('alert').filter({hasText:'Нет соединения'}).waitFor();assert.equal(confirms,1);
   offline=false;await page.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await page.getByRole('alert').filter({hasText:'Ссылка отсутствует'}).waitFor();assert.equal(confirms,2);
   assert.equal(await page.getByRole('heading',{name:'Почта подтверждена',exact:true}).count(),0);
   results.push({engine:name,title:'failed me and offline proof keep honest retry without fabricated verification',status:'passed'});
  }finally{await context.close();}
 }

 for(const destination of ['/settings','/invite/recovery-fixture','/auth/confirm-registration#token='+'T'.repeat(43)]){
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:900}});let needsReset=true,logouts=0;console.log('recovery',name,destination.split('#')[0]);
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
   if(url.pathname==='/api/v1/auth/me')return route.fulfill({contentType:'application/json',body:JSON.stringify({data:{authenticated:false,email_verification_available:true,...(needsReset?{session_reset_required:true}:{})}})});
   if(url.pathname==='/api/v1/auth/logout'){logouts++;return route.fulfill({contentType:'application/json',body:JSON.stringify({data:{logged_out:true}})});}
   if(url.pathname.startsWith('/api/v1/partner/invites/'))return route.fulfill({contentType:'application/json',body:JSON.stringify({data:{partner_display_name:'Independent recovery fixture'}})});
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:401,contentType:'application/json',body:'{}'});return route.continue();
  });
  const page=await context.newPage();
  try{
   await page.goto(base+destination);const recovery=page.getByRole('button',{name:'Продолжить без аккаунта',exact:true});await recovery.waitFor();await recovery.click();
   await page.getByRole('alert').filter({hasText:/Не удалось/}).waitFor();assert.equal(logouts,1);assert(await recovery.isVisible());assert.equal(await page.getByRole('status').filter({hasText:/Вы вышли|Вы продолжаете/}).count(),0);
   needsReset=false;await recovery.click();await page.getByRole('button',{name:destination.startsWith('/auth/')?'Подтвердить регистрацию':'Войти',exact:true}).waitFor();if(!destination.startsWith('/auth/'))await page.getByText(/Вы вышли|Вы продолжаете/).first().waitFor();assert.equal(await page.getByRole('button',{name:'Продолжить без аккаунта',exact:true}).count(),0);assert.equal(logouts,2);
   results.push({engine:name,destination:destination.split('#')[0],title:'logout200 cannot claim anonymous recovery while fresh me still requires session reset',status:'passed'});
  }finally{await context.close();}
 }
 }finally{await browser.close();}
}
writeFileSync(out+'/results.json',JSON.stringify(results,null,2));console.log(JSON.stringify({passed:results.length,results}));
