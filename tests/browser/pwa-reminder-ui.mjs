/* global process,console,window,document,navigator,innerWidth,getComputedStyle,URL,Buffer,structuredClone,atob,location,Event,setTimeout */
// HTTPS component fixture. Notification/PushManager/SW are instrumented stubs;
// actual OS permission, push delivery and built Next integration are not claimed.
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { createECDH } from 'node:crypto';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=process.env.PWA_REMINDER_ARTIFACTS??'/tmp/tarelka-pwa-reminder-ui';
assert(!resolve(out).startsWith(root+'/')&&resolve(out)!==root);
await mkdir(out,{recursive:true});
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',out+'/key.pem','-out',out+'/cert.pem'],{stdio:'ignore'});
await build({stdin:{contents:`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{PwaReminderPanel}from'./apps/web/app/pwa/reminder-panel';import{PwaReminderEntryBridge}from'./apps/web/app/pwa/reminder-entry';function Fixture(){const[open,setOpen]=useState(false),[busy,setBusy]=useState(false);window.setFixtureBusy=setBusy;return <main style={{maxWidth:480,margin:'0 auto',padding:16}}><button style={{minHeight:44}} onClick={()=>setOpen(!open)}>Открыть напоминания</button><PwaReminderPanel active={open} busy={busy}/><PwaReminderEntryBridge/></main>}createRoot(document.getElementById('root')).render(<Fixture/>);`,resolveDir:root,loader:'tsx'},bundle:true,minify:true,platform:'browser',jsx:'automatic',outfile:out+'/bundle.js',define:{'process.env.NODE_ENV':'"production"'}});
const ecdh=createECDH('prime256v1');ecdh.generateKeys();const key=ecdh.getPublicKey().toString('base64url'),auth=Buffer.alloc(16,7).toString('base64url');
const defaults={timezone:'UTC',lunch:{enabled:false,time:'12:30'},dinner:{enabled:false,time:'19:00'},quiet:{start:'22:00',end:'09:00'},paused_until:null,show_remaining:false};
const unbound=()=>({generation:1,state:'unbound',preference_version:0,preferences:null,subscription_active:false,prompt_category:null});
let scenario='normal',current=unbound(),remaining=3,pro=false,reset=false,holdCurrent=false;
const held=[],requests=[],errors=[],external=[],results=[];
const html='<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/global.css"><link rel="stylesheet" href="/bundle.css"></head><body><div id="root"></div><script src="/bundle.js" nonce="fixture-only-nonce"></script></body></html>';
const server=createServer({key:await readFile(out+'/key.pem'),cert:await readFile(out+'/cert.pem')},async(req,res)=>{
 try{
  const url=new URL(req.url,'https://localhost');requests.push({path:url.pathname,method:req.method});
  res.setHeader('Referrer-Policy','no-referrer');
  if(url.pathname.startsWith('/api/')){
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','private,no-store');
   const send=(data,status=200)=>{res.statusCode=status;res.end(JSON.stringify(status<400?{data}:{error:{code:data}}));};
   let body='';for await(const chunk of req)body+=chunk;const input=body?JSON.parse(body):{};
   if(req.method!=='GET'){assert.match(req.headers['idempotency-key']??'',/^[a-f0-9-]{36}$/);assert.equal(req.headers.origin,new URL(`https://${req.headers.host}`).origin);}
   if(url.pathname.endsWith('/capabilities'))return send(scenario==='disabled'?{available:false,reason:'disabled'}:{available:true,reason:'available',public_key:key,vapid_key_id:'test-key'});
   if(url.pathname.endsWith('/auth/me'))return send(reset?{authenticated:false,session_reset_required:true}:{authenticated:pro,owner:scenario.startsWith('pilot'),tier:pro?'pro':undefined,free_trial:{limit:10,used:remaining===null?null:10-remaining,remaining,historical_coverage:remaining===null?'partial':'complete'}});
   if(url.pathname.endsWith('/current/diagnostics')){
    assert.equal(req.method,'GET');assert(scenario.startsWith('pilot'));assert.equal(current.state,'active');
    const meal={category:'lunch',scheduled_at:'2026-12-16T11:05:00.000Z'};
    return send({generation:scenario==='pilot-stale'?2:1,preference_version:1,next:meal,
     last:scenario==='pilot'?null:{...meal,status:'accepted',reason:null}});
   }
   if(url.pathname.endsWith('/auth/device'))return send({status:'existing'});
   if(url.pathname.endsWith('/installations/current'))return send({generation:current.generation,state:current.state,preference_version:current.preference_version});
   if(req.method==='GET'&&url.pathname.endsWith('/current')){if(scenario==='no-install')return send('not_found',404);const snapshot=structuredClone(current);if(holdCurrent){holdCurrent=false;held.push(()=>send(snapshot));return;}return send(snapshot);}
   if(url.pathname.endsWith('/opt-in')){if(scenario==='conflict'){current={...unbound(),state:'revoked',generation:2};return send('pwa_generation_conflict',409);}current={generation:current.generation,state:'active',preference_version:1,preferences:input.preferences,subscription_active:true,prompt_category:null};return send(current);}
   if(url.pathname.endsWith('/preferences')){if(scenario==='limit')return send('pwa_reminder_limit',409);assert.equal(input.expected_generation,current.generation);assert.equal(input.expected_version,current.preference_version);current={...current,preference_version:current.preference_version+1,preferences:input.preferences};return send(current);}
   if(req.method==='DELETE'){current={...unbound(),generation:current.generation+1,state:'revoked'};return send({enabled:false,generation:current.generation});}
   return send('not_found',404);
  }
  if(url.pathname==='/bundle.js'){res.setHeader('Content-Type','application/javascript');res.end(await readFile(out+'/bundle.js'));return;}
  if(url.pathname==='/bundle.css'){res.setHeader('Content-Type','text/css');res.end(await readFile(out+'/bundle.css'));return;}
  if(url.pathname==='/global.css'){res.setHeader('Content-Type','text/css');res.end(await readFile(resolve(root,'apps/web/app/globals.css')));return;}
  if(url.pathname.startsWith('/fonts/')){res.setHeader('Content-Type','font/ttf');res.end(await readFile(resolve(root,'apps/web/public','.'+url.pathname)));return;}
  res.setHeader('Content-Type','text/html');res.setHeader('Cache-Control','private,no-store');res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self' 'nonce-fixture-only-nonce' 'strict-dynamic';worker-src 'self';connect-src 'self';style-src 'self' 'unsafe-inline';font-src 'self';img-src 'self' data:;object-src 'none';base-uri 'self';form-action 'self';upgrade-insecure-requests");res.end(html);
 }catch(error){errors.push({server:String(error)});res.statusCode=500;res.end('fixture error');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`https://127.0.0.1:${server.address().port}`;
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
async function contextFor(browser,profile,width){
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900},locale:'ru-RU',...(profile.startsWith('iphone')?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'}:{})});
 await context.addInitScript(({key,auth,profile})=>{
  const bytes=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  window.nativeCounts={permission:0,subscribe:0,unsubscribe:0,activation:[]};window.fixturePermission='default';let subscription=null;
  const manager={getSubscription:async()=>subscription,subscribe:async()=>{window.nativeCounts.subscribe++;subscription={endpoint:'https://web.push.apple.com/fixture-only',options:{applicationServerKey:bytes(key).buffer},unsubscribe:async()=>{window.nativeCounts.unsubscribe++;subscription=null;return true;},toJSON:()=>({endpoint:'https://web.push.apple.com/fixture-only',expirationTime:null,keys:{p256dh:key,auth}})};return subscription;}};
  const registration={scope:location.origin+'/',active:{scriptURL:location.origin+'/sw.js'},pushManager:manager};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:async()=>registration,ready:Promise.resolve(registration)}});
  Object.defineProperty(window,'PushManager',{configurable:true,value:class PushManager{}});
  class Notifications{static get permission(){return window.fixturePermission;}static requestPermission(){window.nativeCounts.permission++;window.nativeCounts.activation.push(navigator.userActivation?.isActive??null);if(window.fixturePermission==='default')window.fixturePermission='granted';return Promise.resolve(window.fixturePermission);}}
  Object.defineProperty(window,'Notification',{configurable:true,value:Notifications});
  if(profile==='telegram')window.Telegram={WebApp:{initData:'instrumented'}};
  if(profile==='iphone-standalone')Object.defineProperty(navigator,'standalone',{value:true});
 },{key,auth,profile});
 await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==base){external.push(route.request().url());return route.abort();}return route.continue();});
 return context;
}
function resetFixture(name='normal'){scenario=name;current=unbound();remaining=3;pro=false;reset=false;holdCurrent=false;}
async function open(page){await page.getByRole('button',{name:'Открыть напоминания',exact:true}).click();await page.getByRole('heading',{name:'Напоминания',exact:true}).waitFor();await page.getByRole('checkbox',{name:'Обед',exact:true}).waitFor();}
const changeTime=page=>page.getByRole('button',{name:'Изменить время',exact:true}).click();
const advanced=page=>page.getByRole('button',{name:'Дополнительно',exact:true}).click();
async function preview(page){return page.locator('figure').innerText();}
try{
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
  const browser=await engine.launch({headless:true,...(name==='chromium'?{args:['--no-sandbox','--ignore-certificate-errors']}: {})});
  try{
   const profiles=[['browser',320],['browser',375],['browser',1280],['iphone-browser',375],['iphone-standalone',375],['telegram',320]];
   for(const [profile,width]of profiles){
    resetFixture();const context=await contextFor(browser,profile,width);const page=await context.newPage();page.on('pageerror',error=>errors.push({name,profile,message:error.message}));
    try{
     const before=requests.filter(r=>r.path.startsWith('/api/')).length;await page.goto(base+'/settings');assert.equal(requests.filter(r=>r.path.startsWith('/api/')).length,before,'closed panel no API/bootstrap');
     assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[0,0]);
     if(profile==='iphone-browser'||profile==='telegram'){
      scenario='no-install';
      await page.getByRole('button',{name:'Открыть напоминания',exact:true}).click();
      await page.getByText('Проверяем настройки…').waitFor({state:'hidden'});
      await page.locator('section[aria-busy="false"]').waitFor();
      assert.equal(requests.filter(r=>r.path.startsWith('/api/')).slice(before).some(r=>r.method!=='GET'),false,'no device or installation in unsupported context');
      assert.match(await page.locator('main').innerText(),profile==='telegram'?/браузере вне Telegram/:/со значка на экране «Домой»/);
      assert.equal(await page.locator('form').count(),0);
      assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[0,0]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.screenshot({path:`${out}/${name}-${profile}-${width}.png`,fullPage:true});
      results.push({name,profile,width,unsupportedNoWrite:'pass'});continue;
     }
     await open(page);assert.equal(await page.getByRole('checkbox',{name:'Обед',exact:true}).isChecked(),false);assert.equal(await page.getByRole('checkbox',{name:'Ужин',exact:true}).isChecked(),false);assert.equal(await page.getByRole('checkbox',{name:'Остаток снимков в пуше',exact:true}).isChecked(),false);
     await page.getByRole('checkbox',{name:'Обед',exact:true}).check();await page.getByRole('checkbox',{name:'Остаток снимков в пуше',exact:true}).check();assert.match(await preview(page),/Осталось 3 бесплатных снимка/);
     assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[0,0]);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${name}/${profile}/${width} overflow`);
     const enable=page.getByRole('button',{name:'Включить выбранные напоминания',exact:true});
     assert.equal(await page.getByLabel('Часовой пояс',{exact:true}).count(),0);
     await changeTime(page);
     const lunchTime=page.getByLabel('Время обеда',{exact:true});
     await lunchTime.fill('22:00');
     await page.getByText(/попадает в тихие часы/).waitFor();
     await lunchTime.fill('09:00');
     assert.equal(await page.getByText(/попадает в тихие часы/).count(),0);
     await lunchTime.fill('12:30');
     const box=await enable.boundingBox();assert(box&&box.height>=44&&box.width>=44);await enable.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');assert.equal(await enable.evaluate(el=>el===document.activeElement&&getComputedStyle(el).outlineStyle!=='none'),true);
     await enable.click();await page.getByText('Выбранные напоминания включены. Время доставки зависит от браузера.',{exact:true}).waitFor();
     await page.getByText(/12:30 · по будням/).waitFor();
     assert.equal(current.preferences.lunch.mode,'weekdays');
     assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[1,1]);if(name==='chromium')assert.deepEqual(await page.evaluate(()=>window.nativeCounts.activation),[true]);
     await page.getByRole('checkbox',{name:'Остаток снимков в пуше',exact:true}).uncheck();await page.getByText('Выбор сохранён.',{exact:true}).waitFor();assert.doesNotMatch(await preview(page),/бесплатных сним/);assert.equal(current.preferences.show_remaining,false);assert.equal(await page.evaluate(()=>window.nativeCounts.permission),1);
     await page.screenshot({path:out+'/'+name+'-weekdays-'+width+'.png',fullPage:true});
     await page.getByRole('button',{name:'Отключить напоминания',exact:true}).click();await page.getByText('Напоминания отключены. Уже подготовленное уведомление ещё может прийти.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.nativeCounts.unsubscribe),1);assert.equal(await page.getByRole('checkbox',{name:'Включить заново для текущего пользователя этого браузера',exact:true}).isChecked(),false);
     await page.screenshot({path:`${out}/${name}-${profile}-${width}.png`,fullPage:true});results.push({name,profile,width,promptOnlyGestureAndChoices:'pass'});
    }finally{await context.close();}
   }
   // A saved one-shot must not become a daily notification when changing other preferences.
   {
    resetFixture('smart-once');
    const once={enabled:true,time:'12:50',mode:'once',once_at:'2026-12-17T09:50:00.000Z'};
    current={...unbound(),state:'active',preference_version:1,preferences:{...defaults,timezone:'Europe/Moscow',lunch:once},subscription_active:true};
    const context=await contextFor(browser,'iphone-standalone',375),page=await context.newPage();
    page.on('pageerror',error=>errors.push({mode:'smart-once',message:error.message}));
    try{
     await page.clock.setFixedTime(new Date('2026-12-16T10:00:15Z'));
     await page.goto(base+'/settings');
     await page.evaluate(async()=>{
      window.fixturePermission='granted';
      const {pushManager}=await navigator.serviceWorker.ready;
      await pushManager.subscribe();
     });
     await open(page);
     await page.getByText(/Один раз ·/).waitFor();
     assert.doesNotMatch(await preview(page),/бесплатных сним/);
     assert.equal(await page.getByRole('button',{name:'Сохранить выбор',exact:true}).count(),0);
     await page.screenshot({path:out+'/'+name+'-once.png',fullPage:true});
     await page.getByRole('button',{name:'Пауза до завтра',exact:true}).click();
     await page.getByRole('button',{name:'Возобновить',exact:true}).waitFor();
     assert.equal(current.preferences.paused_until,'2026-12-16T21:00:00.000Z');
     assert.deepEqual(current.preferences.lunch,once);
     await page.getByRole('button',{name:'Возобновить',exact:true}).click();
     await page.getByRole('button',{name:'Пауза до завтра',exact:true}).waitFor();
     assert.equal(current.preferences.paused_until,null);
     await page.getByRole('checkbox',{name:'Остаток снимков в пуше',exact:true}).click();
     await page.getByText('Выбор сохранён.',{exact:true}).waitFor();
     assert.match(await preview(page),/Осталось 3 бесплатных снимка/);
     assert.deepEqual(current.preferences.lunch,once);
     await changeTime(page);await page.getByLabel('Время обеда',{exact:true}).fill('12:45');
     assert.deepEqual(current.preferences.lunch,once);
     await page.getByRole('button',{name:'Сохранить выбор',exact:true}).click();
     await page.getByRole('button',{name:'Пауза до завтра',exact:true}).waitFor();
     assert.deepEqual(current.preferences.lunch,{...once,time:'12:45',once_at:'2026-12-17T09:45:00.000Z'});
     scenario='limit';
     await changeTime(page);
     await page.getByLabel('Время обеда',{exact:true}).fill('12:40');
     await page.getByRole('button',{name:'Сохранить выбор',exact:true}).click();
     await page.getByText(/Для этого приёма пищи уже было напоминание/).waitFor();
     assert.equal(current.preferences.lunch.time,'12:45');
     scenario='smart-once';
     await page.getByRole('checkbox',{name:'Обед',exact:true}).click();
     await page.getByText(/Напоминания выключены/).waitFor();
     assert.deepEqual(current.preferences.lunch,{enabled:false,time:'12:45'});
     assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[0,1]);
     results.push({name,scenario:'smart-once',boundary:'pass'});
    }finally{await context.close();}
   }
   // The shortcut edits only a selected time. A status check cannot subscribe or trigger a send.
   {
    resetFixture('pilot');pro=true;
    const context=await contextFor(browser,'iphone-standalone',320),page=await context.newPage();
    page.on('pageerror',error=>errors.push({mode:'pilot',message:error.message}));
    try{
     await page.clock.setFixedTime(new Date('2026-12-16T11:00:15Z'));
     await page.goto(base+'/settings');await open(page);
     const shortcut=page.getByRole('button',{name:'Обед через 5 минут',exact:true});
     assert.equal(await shortcut.count(),0);
     await advanced(page);await changeTime(page);
     await page.getByLabel('Часовой пояс',{exact:true}).fill('Europe/Moscow');
     await page.getByRole('checkbox',{name:'Обед',exact:true}).check();
     const before=requests.length;
     await shortcut.click();
     assert.equal(await page.getByLabel('Время обеда',{exact:true}).inputValue(),'14:05');
     assert.equal(await page.getByText('Ужин через 5 минут',{exact:true}).count(),0);
     assert.equal(requests.length,before);
     assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[0,0]);
     await page.getByRole('button',{name:'Включить выбранные напоминания',exact:true}).click();
     await page.getByText(/Выбранные напоминания включены/).waitFor();
     assert.equal(await page.getByRole('button',{name:'Проверить отправку',exact:true}).count(),0);
     await advanced(page);
     await page.getByText(/Проверок этого расписания пока не было/).waitFor();
     assert.equal(current.preferences.lunch.time,'14:05');assert.equal(current.preferences.dinner.enabled,false);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
     const check=page.getByRole('button',{name:'Проверить отправку',exact:true}),checked=requests.length;
     scenario='pilot-accepted';await check.click();await page.getByText(/Сервис принял уведомление/).waitFor();
     scenario='pilot-stale';await check.click();await check.waitFor({state:'detached'});
     assert.doesNotMatch(await page.locator('main').innerText(),/Сервис принял уведомление/);
     assert.deepEqual(requests.slice(checked),Array(2).fill({path:'/api/v1/pwa/current/diagnostics',method:'GET'}));
     assert.deepEqual(await page.evaluate(()=>[window.nativeCounts.permission,window.nativeCounts.subscribe]),[1,1]);
     results.push({name,scenario:'pilot',boundary:'pass'});
    }finally{await context.close();}
   }
   if(name==='chromium'){
    // Additional actor/unknown/budget/denied/entry/stale-response controls.
    for(const mode of ['disabled','denied','unknown','pro','zero','conflict','entry','inactive-entry','stale','owner-login','local-loss','ios-denied','lost-on-enable']){
     resetFixture(mode);if(mode==='unknown')remaining=null;if(mode==='pro')pro=true;if(mode==='zero')remaining=0;
     if(mode==='entry'||mode==='local-loss')current={...unbound(),state:'active',preference_version:1,preferences:{...defaults,lunch:{enabled:true,time:'12:30'},show_remaining:true},subscription_active:true,prompt_category:'lunch'};
     if(mode==='inactive-entry')reset=true;
     const context=await contextFor(browser,mode==='ios-denied'?'iphone-standalone':'browser',375),page=await context.newPage();page.on('pageerror',error=>errors.push({mode,message:error.message}));
     try{
      await page.goto(base+(mode.includes('entry')?'/?reminder=1':'/settings'));
      if(mode==='entry'){await page.getByText('А что у тебя на обед?\nОсталось 3 бесплатных снимка.',{exact:true}).waitFor();assert.equal(new URL(page.url()).search,'');}
      else if(mode==='inactive-entry'){await page.getByText('Не удалось проверить актуальные напоминания. Камерой можно пользоваться; настройки доступны в меню.',{exact:true}).waitFor();assert.doesNotMatch(await page.locator('main').innerText(),/бесплатных снимка/);}
      else if(mode==='disabled'){await page.getByRole('button',{name:'Открыть напоминания',exact:true}).click();await page.getByText('Напоминания пока недоступны. Установкой приложения можно пользоваться без них.',{exact:true}).waitFor();}
      else if(mode==='owner-login'){
       scenario='disabled';
       await page.getByRole('button',{name:'Открыть напоминания',exact:true}).click();
       const unavailable=page.getByText(/Напоминания пока недоступны/);
       await unavailable.waitFor();
       await page.evaluate(()=>window.setFixtureBusy(true));
       await page.locator('section[aria-busy="true"]').waitFor();
       const before=requests.length;
       await page.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));
       await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
       await page.evaluate(()=>new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>resolve()))));
       assert.equal(requests.slice(before).some(r=>r.path.endsWith('/capabilities')),false,'defer capability reads while login is in flight');
       scenario='normal';
       await page.evaluate(()=>window.setFixtureBusy(false));
       await page.getByRole('checkbox',{name:'Обед',exact:true}).check();
       assert(requests.slice(before).some(r=>r.path.endsWith('/capabilities')));
       scenario='disabled';
       await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
       await unavailable.waitFor();
       assert.equal(await page.locator('form').count(),0);
       scenario='normal';
       await page.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));
       assert.equal(await page.getByRole('checkbox',{name:'Обед',exact:true}).isChecked(),false);
       assert.equal(await page.evaluate(()=>window.nativeCounts.permission),0);
      }
      else if(mode==='lost-on-enable'){
       await open(page);
       await page.getByRole('checkbox',{name:'Обед',exact:true}).check();
       await page.evaluate(async()=>{
        const {pushManager}=await navigator.serviceWorker.ready;
        pushManager.getSubscription=async()=>null;
       });
       await page.getByRole('button',{name:'Включить выбранные напоминания',exact:true}).click();
       await page.getByText(/в браузере нет действующей подписки/).waitFor();
       await page.locator('section[aria-busy="false"]').waitFor();
       assert.equal(await page.getByText(/Выбранные напоминания включены/).count(),0);
       assert.equal(await page.evaluate(()=>window.nativeCounts.subscribe),1);
      }
      else if(mode==='local-loss'){
       await page.evaluate(()=>{window.fixturePermission='granted';});
       await page.getByRole('button',{name:'Открыть напоминания',exact:true}).click();
       await page.getByText(/в браузере нет действующей подписки/).waitFor();
       assert.equal(await page.getByRole('button',{name:'Сохранить выбор'}).count(),0);
       assert.equal(await page.evaluate(()=>window.nativeCounts.subscribe),0);
       await page.getByRole('button',{name:'Отключить напоминания',exact:true}).click();
       assert.equal(await page.getByRole('checkbox',{name:/Включить заново/}).isChecked(),false);
       assert.equal(current.state,'revoked');
      }
      else if(mode==='denied'||mode==='ios-denied'){
       scenario='no-install';
       await page.evaluate(()=>{window.fixturePermission='denied';});
       const before=requests.length;
       await page.getByRole('button',{name:'Открыть напоминания',exact:true}).click();
       await page.getByText(mode==='ios-denied'?/«Уведомления» → «Тарелка»/:/разрешение в настройках сайта/).waitFor();
       assert.equal(requests.slice(before).some(r=>r.method!=='GET'),false);
       assert.equal(await page.locator('form').count(),0);
       assert.equal(await page.evaluate(()=>window.nativeCounts.permission),0);
       scenario='normal';
       await page.evaluate(()=>{window.fixturePermission='default';window.dispatchEvent(new Event('focus'));});
       await page.getByRole('checkbox',{name:'Обед',exact:true}).waitFor();
       assert.equal(await page.evaluate(()=>window.nativeCounts.permission),0);
      }
      else{
       await open(page);await page.getByRole('checkbox',{name:'Обед',exact:true}).check();await page.getByRole('checkbox',{name:'Остаток снимков в пуше',exact:true}).check();
       if(mode==='unknown'||mode==='pro')assert.doesNotMatch(await preview(page),/Осталось|Остался|закончились/);
       if(mode==='zero')assert.match(await preview(page),/Бесплатные снимки закончились/);
       if(mode==='conflict'){await page.getByRole('button',{name:'Включить выбранные напоминания',exact:true}).click();await page.getByRole('checkbox',{name:'Включить заново для текущего пользователя этого браузера',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Включить выбранные напоминания',exact:true}).isDisabled(),true);assert.equal(await page.evaluate(()=>window.nativeCounts.unsubscribe),0);}
       if(mode==='stale'){
        await advanced(page);holdCurrent=true;const refreshing=page.getByRole('button',{name:'Обновить настройки',exact:true}).click();await refreshing;
        await page.waitForFunction(()=>document.querySelector('[aria-busy="true"]')!==null);for(let n=0;!held.length&&n<100;n++)await new Promise(r=>setTimeout(r,5));assert(held.length);
        current={...unbound(),generation:2,state:'revoked'};await page.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));
        while(held.length)held.shift()();await page.getByRole('checkbox',{name:'Включить заново для текущего пользователя этого браузера',exact:true}).waitFor();assert.equal(await page.getByRole('checkbox',{name:'Обед',exact:true}).isChecked(),false);assert.equal(await page.getByRole('checkbox',{name:'Остаток снимков в пуше',exact:true}).isChecked(),false);
       }
      }
      results.push({name,scenario:mode,boundary:'pass'});
     }finally{while(held.length)held.shift()();await context.close();}
    }
   }
  }finally{await browser.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await writeFile(out+'/results.json',JSON.stringify({results,errors,external,requestCount:requests.length,physicalIPhone:'not measured',nativeApis:'instrumented stubs only',builtNextCspIntegration:'not covered by component fixture'},null,2));
 console.log(JSON.stringify({passed:true,profiles:results.filter(r=>r.width).length,extraScenarios:results.filter(r=>r.scenario).length,errors:errors.length,external:external.length,out}));
}finally{while(held.length)held.shift()();await new Promise(r=>server.close(r));}
