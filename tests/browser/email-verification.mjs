/* global process, document, window, Event, innerWidth, localStorage, sessionStorage, URL, URLSearchParams, console */
// Actual Next HTTPS + isolated real Fastify/PostgreSQL. Transport is reserved-domain synthetic capture.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import pg from 'pg';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const folder='/var/lib/tarelka/four-features-20261209/email-verification/frontend';
const {base}=JSON.parse(readFileSync(folder+'/servers.json','utf8'));
assert.equal(new URL(base).hostname,'127.0.0.1');assert.equal(new URL(base).protocol,'https:');
const database=new URL(process.env.DATABASE_URL??'');assert.equal(database.hostname,'127.0.0.1');assert.equal(database.port,'32773');assert.equal(database.pathname,'/n4_test');
const pool=new pg.Pool({connectionString:database.href});
// Fresh abuse fixture between complete runs on this assigned isolated DB; product limits stay intact.
await pool.query('TRUNCATE email_verification_admission');
const password='browser-registration-password';const results=[],errors=[];const contexts=[];let serial=0;
mkdirSync(folder+'/screens',{recursive:true});
function email(prefix){return prefix+'-'+Date.now()+'-'+serial+++'@example.test';}
function captured(to){const rows=readFileSync(folder+'/capture.jsonl','utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));const row=rows.reverse().find(r=>r.to===to);assert(row,'synthetic capture exists');return row.url;}
async function count(to){return Number((await pool.query('SELECT count(*) AS n FROM account WHERE email=$1',[to])).rows[0].n);}
async function me(context){return (await context.request.get(base+'/api/v1/auth/me')).json().then(x=>x.data);}
async function context(browser,width=375){
 const c=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900},locale:'ru-RU'});contexts.push(c);
 await c.route('https://telegram.org/**',r=>r.fulfill({contentType:'application/javascript',body:'window.Telegram={};'}));
 return c;
}
async function page(c){const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));return p;}
async function guestSettings(p){await p.goto(base+'/settings');await p.locator('section[aria-label="Аккаунт"][aria-busy="false"]').waitFor();await p.getByRole('button',{name:'Войти',exact:true}).click();}
async function registerAPI(c,to){const r=await c.request.post(base+'/api/v1/auth/register',{headers:{Origin:base},data:{email:to,password}});assert.equal(r.status(),202,await r.text());assert.equal(await count(to),0);return captured(to);}
async function cleanProof(p,url){
 const external=[];const listener=r=>{if(new URL(r.url()).origin!==base)external.push(new URL(r.url()).origin);};p.on('request',listener);
 const response=await p.goto(url);assert(response);
 assert(response.headers()['cache-control'].includes('private')&&response.headers()['cache-control'].includes('no-store'));
 assert.equal(response.headers()['referrer-policy'],'no-referrer');
 const html=await response.text();const first=html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)?.[1];assert(first?.includes('__n4EmailProof'),'first executable script is synchronous fragment bootstrap');
 assert(!html.includes('telegram.org/js/telegram-web-app.js'));await p.waitForFunction(()=>window.location.hash==='');
 assert.equal(await p.evaluate(()=>document.scripts[0].src),'');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(external,[],'proof page has no third-party requests');p.off('request',listener);
}
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 // Full settings UI -> real202 pending -> explicit proof -> real verified account.
 const c=await context(browser),p=await page(c),to=email('same');let registerPosts=0;
 p.on('request',r=>{if(new URL(r.url()).pathname==='/api/v1/auth/register'&&r.method()==='POST')registerPosts++;});
 await guestSettings(p);await p.getByRole('button',{name:'Регистрация',exact:true}).click();
 await p.getByLabel('Почта',{exact:true}).fill(to);await p.getByLabel(/^Пароль/).fill(password);
 await p.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();await p.getByText('Проверьте почту',{exact:true}).waitFor();
 assert.equal(await count(to),0);assert.equal((await me(c)).authenticated,false);assert.equal(registerPosts,1);
 assert.equal(await p.getByLabel(/^Пароль/).inputValue(),'');assert.equal(await p.getByText('Аккаунт создан',{exact:false}).count(),0);
 const url=captured(to),marker=new URLSearchParams(new URL(url).hash.slice(1)).get('token');
 await cleanProof(p,url.replace('#','?return=https%3A%2F%2Fevil.test#'));await p.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).waitFor();assert.equal(await count(to),0);
 assert.equal(await p.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage})).then(x=>x.includes(marker)),false);
 await p.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await p.getByRole('heading',{name:'Почта подтверждена',exact:true}).waitFor();
 assert.equal(await count(to),1);assert.equal((await me(c)).email_verified,true);
 for(const width of [320,375,1280]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.screenshot({path:folder+'/screens/confirmed-'+width+'.png'});}
 await p.reload();await p.getByRole('alert').filter({hasText:'Ссылка отсутствует'}).waitFor();assert.equal(await count(to),1);
 results.push({scenario:'real settings202: no account until explicit same-cookie proof, memory-only/reload, verified me',status:'passed'});console.log('Passed group '+results.length);
 // Foreign cookie context proves the original password; original PWA remains anonymous.
 const issuing=await context(browser),foreign=await context(browser),otherEmail=email('foreign');const otherURL=await registerAPI(issuing,otherEmail);const foreignPage=await page(foreign);
 await cleanProof(foreignPage,otherURL.replace('/auth/confirm-registration','/auth/%63onfirm-registration'));
 await foreignPage.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await foreignPage.getByLabel('Пароль при регистрации').waitFor();assert.equal(await count(otherEmail),0);
 await foreignPage.getByLabel('Пароль при регистрации').fill(password);await foreignPage.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await foreignPage.getByRole('heading',{name:'Почта подтверждена',exact:true}).waitFor();
 assert.equal((await me(foreign)).email_verified,true);assert.equal((await me(issuing)).authenticated,false);
 const sourcePage=await page(issuing);await guestSettings(sourcePage);await sourcePage.getByLabel('Почта',{exact:true}).fill(otherEmail);await sourcePage.getByLabel(/^Пароль/).fill(password);await sourcePage.locator('dialog[open] button[type="submit"]').click();
 await sourcePage.getByText(otherEmail,{exact:true}).waitFor();await sourcePage.getByText('Почта подтверждена',{exact:true}).waitFor();
 results.push({scenario:'real foreign-cookie password proof and original PWA ordinary login; encoded alias protected',status:'passed'});console.log('Passed group '+results.length);
 // Existing unverified account uses ordinary login on proof page and retains issuing authority.
 await pool.query('UPDATE account SET email_verified_at=NULL WHERE email=$1',[to]);await pool.query("UPDATE email_verification_admission SET created_at=clock_timestamp()-interval '61 seconds'");
 await p.goto(base+'/settings');await p.getByText('Почта не подтверждена',{exact:true}).waitFor();await p.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();await p.getByRole('status').filter({hasText:'Письмо принято'}).waitFor();
 const oldURL=captured(to),legacy=await context(browser),legacyPage=await page(legacy);await cleanProof(legacyPage,oldURL.replace('/auth/verify-email','/%61uth/verify-email'));
 await legacyPage.getByLabel('Почта',{exact:true}).fill(to);await legacyPage.getByLabel(/^Пароль/).fill(password);await legacyPage.getByRole('button',{name:'Войти',exact:true}).click();
 await legacyPage.getByRole('button',{name:'Подтвердить адрес',exact:true}).click();await legacyPage.getByRole('heading',{name:'Почта подтверждена',exact:true}).waitFor();
 await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.getByText('Почта подтверждена',{exact:true}).waitFor();
 results.push({scenario:'real existing-email unverified login + sameaccount confirmation, PWA focus refresh',status:'passed'});console.log('Passed group '+results.length);
 // Expiry remains a refusal and offers safe recovery.
 const expired=await context(browser),expiredEmail=email('expired'),expiredURL=await registerAPI(expired,expiredEmail);await pool.query("UPDATE email_verification_token SET expires_at=clock_timestamp()-interval '1 second' WHERE email_snapshot=$1",[expiredEmail]);
 const expiredPage=await page(expired);await cleanProof(expiredPage,expiredURL);await expiredPage.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await expiredPage.getByRole('alert').filter({hasText:'Ссылка отсутствует'}).waitFor();assert.equal(await count(expiredEmail),0);
 results.push({scenario:'real expired proof refuses account creation and shows reopen/new-letter recovery',status:'passed'});console.log('Passed group '+results.length);
 // Disabled/unknown UI uses intercepted outcomes only; never sends live mail.
 const off=await context(browser),offPage=await page(off);let offRegistrations=0;
 await off.route('**/api/v1/auth/me',r=>r.fulfill({json:{data:{authenticated:false,email_verification_available:false}}}));
 offPage.on('request',r=>{if(new URL(r.url()).pathname==='/api/v1/auth/register')offRegistrations++;});
 await guestSettings(offPage);await offPage.getByRole('button',{name:'Регистрация',exact:true}).click();await offPage.getByRole('status').filter({hasText:'пока не подключена'}).waitFor();assert.equal(await offPage.locator('dialog input').count(),0);assert.equal(offRegistrations,0);
 await offPage.getByRole('button',{name:'Вход',exact:true}).click();assert.equal(await offPage.getByLabel('Почта',{exact:true}).count(),1);
 const ambiguous=await context(browser),unknownPage=await page(ambiguous);
 await ambiguous.route('**/api/v1/auth/register',r=>r.fulfill({status:503,json:{error:{code:'email_delivery_unknown'}}}));
 await guestSettings(unknownPage);await unknownPage.getByRole('button',{name:'Регистрация',exact:true}).click();await unknownPage.getByLabel('Почта',{exact:true}).fill(email('unknown'));await unknownPage.getByLabel(/^Пароль/).fill(password);await unknownPage.locator('dialog button[type="submit"]').click();
 await unknownPage.getByRole('alert').filter({hasText:'Не удалось подтвердить отправку'}).waitFor();assert.equal(await unknownPage.getByText('Письмо принято к отправке.',{exact:false}).count(),0);
 results.push({scenario:'disabled before collecting registration, login accessible, ambiguous delivery never accepted/created',status:'passed'});console.log('Passed group '+results.length);
 // Invitation consumes the shared pending outcome, not authenticated account creation.
 const invitation=await context(browser),invitePage=await page(invitation),inviteEmail=email('invite');
 await invitation.route('**/api/v1/partner/invites/*',r=>r.fulfill({json:{data:{partner_display_name:'Тестовый партнёр'}}}));
 await invitePage.goto(base+'/invite/synthetic-only');await invitePage.getByRole('button',{name:'Регистрация',exact:true}).click();await invitePage.getByLabel('Почта',{exact:true}).fill(inviteEmail);await invitePage.getByLabel(/^Пароль/).fill(password);await invitePage.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();await invitePage.getByText('Проверьте почту',{exact:true}).waitFor();
 assert.equal(await count(inviteEmail),0);assert.equal(await invitePage.getByRole('button',{name:'Принять приглашение',exact:true}).count(),0);
 results.push({scenario:'real invitation shared form202 remains pending and cannot accept enrollment',status:'passed'});console.log('Passed group '+results.length);
 // The shared invitation controller retains failed-attempt notices through its own BC echo.
 const inviteErrors=await context(browser),ie=await page(inviteErrors);let ieMe={authenticated:false,email_verification_available:true};let ieOutcome={status:401,body:{error:{code:'invalid_credentials'}}};
 await inviteErrors.route('**/api/v1/partner/invites/*',r=>r.fulfill({json:{data:{partner_display_name:'Тестовый партнёр'}}}));
 await inviteErrors.route('**/api/v1/auth/me',r=>r.fulfill({json:{data:ieMe}}));
 await inviteErrors.route('**/api/v1/auth/login',r=>r.fulfill({status:ieOutcome.status,json:ieOutcome.body}));
 await ie.goto(base+'/invite/notice-fixture');await ie.getByLabel('Почта',{exact:true}).fill('notice@example.test');await ie.getByLabel(/^Пароль/).fill(password);await ie.getByRole('button',{name:'Войти',exact:true}).click();
 await ie.getByRole('alert').filter({hasText:'Почта или пароль неверны'}).waitFor();await ie.evaluate(()=>new Promise(resolve=>window.setTimeout(resolve,150)));assert(await ie.getByRole('alert').filter({hasText:'Почта или пароль неверны'}).isVisible());
 ieOutcome={status:503,body:{error:{code:'dependency_unavailable'}}};await ie.getByRole('button',{name:'Войти',exact:true}).click();await ie.getByRole('alert').filter({hasText:'Сервис временно недоступен'}).waitFor();
 ieMe={authenticated:true,email:'notice@example.test',email_verified:true,email_verification_available:true};await ie.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));
 await inviteErrors.route('**/api/v1/auth/logout',r=>r.fulfill({status:503,json:{error:{code:'dependency_unavailable'}}}));
 await ie.getByRole('button',{name:'Выйти на этом устройстве',exact:true}).click();await ie.getByRole('alert').filter({hasText:'Не удалось выйти'}).waitFor();await ie.evaluate(()=>new Promise(resolve=>window.setTimeout(resolve,150)));assert(await ie.getByRole('alert').filter({hasText:'Не удалось выйти'}).isVisible());
 ieMe={authenticated:false,email_verification_available:true};await ie.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));await ie.getByRole('button',{name:'Регистрация',exact:true}).click();
 let inviteDelivery='email_delivery_unknown';await inviteErrors.route('**/api/v1/auth/register',r=>r.fulfill({status:503,json:{error:{code:inviteDelivery}}}));
 await ie.getByLabel('Почта',{exact:true}).fill('unknown-invite@example.test');await ie.getByLabel(/^Пароль/).fill(password);await ie.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();await ie.getByRole('alert').filter({hasText:'Не удалось подтвердить отправку'}).waitFor();await ie.evaluate(()=>new Promise(resolve=>window.setTimeout(resolve,150)));assert(await ie.getByRole('alert').filter({hasText:'Не удалось подтвердить отправку'}).isVisible());
 inviteDelivery='email_delivery_failed';await ie.getByLabel('Почта',{exact:true}).fill('failed-invite@example.test');await ie.getByLabel(/^Пароль/).fill(password);await ie.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();await ie.getByRole('alert').filter({hasText:'Не удалось отправить письмо'}).waitFor();await ie.evaluate(()=>new Promise(resolve=>window.setTimeout(resolve,150)));assert(await ie.getByRole('alert').filter({hasText:'Не удалось отправить письмо'}).isVisible());
 results.push({scenario:'shared invitation failed login/logout and ambiguous sending retain feedback through own auth echo',status:'passed'});console.log('Passed group '+results.length);
 // Delayed A erase response cannot relabel B after external auth invalidation.
 const privacy=await context(browser),privacyPage=await page(privacy);let current={authenticated:true,email:'actor-a@example.test',email_verified:true,email_verification_available:true};let release;const held=new Promise(resolve=>{release=resolve;});let deletes=0;
 await privacy.route('**/api/v1/auth/me',r=>r.fulfill({json:{data:current}}));
 await privacy.route('**/api/v1/account',async r=>{deletes++;await held;await r.fulfill({json:{data:{accepted:true}}});});
 await privacyPage.goto(base+'/settings');await privacyPage.getByText('actor-a@example.test',{exact:true}).waitFor();await privacyPage.locator('main summary').click();await privacyPage.getByRole('button',{name:'Удалить аккаунт и данные',exact:false}).click();await privacyPage.getByRole('button',{name:'Да, удалить всё',exact:true}).click();
 await privacyPage.getByRole('status').filter({hasText:'Выполняем'}).waitFor();current={...current,email:'actor-b@example.test'};await privacyPage.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));await privacyPage.getByText('actor-b@example.test',{exact:true}).waitFor();release();
 await privacyPage.waitForFunction(()=>!Array.from(document.querySelectorAll('[role=status]')).some(e=>e.textContent.includes('Выполняем')));assert.equal(deletes,1);assert.equal(await privacyPage.getByText('Удаление аккаунта запущено',{exact:true}).count(),0);assert.equal(await privacyPage.getByRole('status').filter({hasText:'Удаление запущено'}).count(),0);
 results.push({scenario:'external auth invalidates in-flight privacy A outcome without relabeling B or replay',status:'passed'});console.log('Passed group '+results.length);
 // Accepted erasure remains running while explicit checked logout detaches this device.
 const recovery=await context(browser),recoveryPage=await page(recovery);let recoveryMe={authenticated:true,email:'erase-recovery@example.test',email_verified:true};let recoveryDeletes=0,recoveryLogouts=0;
 await recovery.route('**/api/v1/auth/me',r=>r.fulfill({json:{data:recoveryMe}}));
 await recovery.route('**/api/v1/account',async r=>{recoveryDeletes++;recoveryMe={authenticated:false};await r.fulfill({json:{data:{accepted:true}}});});
 await recovery.route('**/api/v1/auth/logout',async r=>{recoveryLogouts++;recoveryMe={authenticated:false};await r.fulfill({json:{data:{logged_out:true}}});});
 await recoveryPage.goto(base+'/settings');await recoveryPage.getByText('erase-recovery@example.test',{exact:true}).waitFor();await recoveryPage.locator('main summary').click();await recoveryPage.getByRole('button',{name:'Удалить аккаунт и данные',exact:false}).click();await recoveryPage.getByRole('button',{name:'Да, удалить всё',exact:true}).click();
 await recoveryPage.getByRole('button',{name:'Продолжить без аккаунта',exact:true}).waitFor();await recoveryPage.getByRole('button',{name:'Продолжить без аккаунта',exact:true}).click();await recoveryPage.getByRole('button',{name:'Войти',exact:true}).waitFor();
 await recoveryPage.getByRole('status').filter({hasText:'Удаление прежних данных продолжается'}).waitFor();assert.equal(recoveryDeletes,1);assert.equal(recoveryLogouts,1);
 results.push({scenario:'post-erase explicit checked logout continues anonymously while72h erasure remains pending',status:'passed'});console.log('Passed group '+results.length);
 // Identical Telegram flags cannot prove actor continuity: any auth signal invalidates sensitive results.
 const tg=await context(browser),tp=await page(tg);const sameFlags={authenticated:true,email:null,owner:false,partner:false,telegram_linked:true};let tgRelease;let tgHold=true;const tgHeld=new Promise(resolve=>{tgRelease=resolve;});
 await tg.route('**/api/v1/auth/me',r=>r.fulfill({json:{data:sameFlags}}));
 await tg.route('**/api/v1/account',async r=>{if(tgHold)await tgHeld;await r.fulfill({json:{data:{accepted:true}}});});
 await tp.goto(base+'/settings');await tp.getByText('Вход через Telegram',{exact:true}).waitFor();await tp.locator('main summary').click();await tp.getByRole('button',{name:'Удалить аккаунт и данные',exact:false}).click();await tp.getByRole('button',{name:'Да, удалить всё',exact:true}).click();await tp.getByRole('status').filter({hasText:'Выполняем'}).waitFor();
 await tp.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));tgRelease();await tp.waitForFunction(()=>!Array.from(document.querySelectorAll('[role=status]')).some(e=>e.textContent.includes('Выполняем')));assert.equal(await tp.getByText('Удаление аккаунта запущено',{exact:true}).count(),0);
 tgHold=false;await tp.getByRole('button',{name:'Удалить аккаунт и данные',exact:false}).click();await tp.getByRole('button',{name:'Да, удалить всё',exact:true}).click();await tp.getByText('Удаление аккаунта запущено',{exact:true}).waitFor();
 await tp.evaluate(()=>window.dispatchEvent(new Event('n4-auth-state-changed')));await tp.getByText('Вход через Telegram',{exact:true}).waitFor();assert.equal(await tp.getByRole('button',{name:'Продолжить без аккаунта',exact:true}).count(),0);assert.equal(await tp.getByRole('status').filter({hasText:'Удаление запущено'}).count(),0);
 results.push({scenario:'identical Telegram flags never preserve stale privacy callback or accepted erasing state across auth signals',status:'passed'});console.log('Passed group '+results.length);
 // WebKit is browser logic evidence, not a physical iPhone claim.
 const wk=await webkit.launch({headless:true});try{const wc=await context(wk),wp=await page(wc);await cleanProof(wp,base+'/auth/%76erify-email#token='+'x'.repeat(43));await wp.getByLabel('Почта',{exact:true}).waitFor();assert.equal(await wp.evaluate(()=>window.location.hash),'');results.push({scenario:'WebKit encoded proof bootstrap and isolated login view (not physical iPhone)',status:'passed'});console.log('Passed group '+results.length);await wc.close();}finally{await wk.close();}
 assert.deepEqual(errors,[],'no unhandled page errors');writeFileSync(folder+'/browser-results.json',JSON.stringify({results,errors,physical_iPhone:'not_available'},null,2));
 console.log(JSON.stringify({groups:results.length,passed:results.length,errors:errors.length}));
}catch(error){console.error(String(error).replace(/#token=[A-Za-z0-9_-]+/g,'#token=[redacted]'));process.exitCode=1;}finally{for(const c of contexts)await c.close().catch(()=>{});await browser.close();await pool.end();}
