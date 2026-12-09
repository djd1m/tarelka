/* global process, console, URL, window, Event */
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import pg from 'pg';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'/var/lib/tarelka/browser-qe/node_modules/playwright/index.mjs');
const base=process.env.EMAIL_FINAL_BASE,db=new URL(process.env.DATABASE_URL??'');
assert(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).protocol==='https:');assert.equal(db.hostname,'127.0.0.1');assert.equal(db.port,'32778');assert.equal(db.pathname,'/n4_test');
const folder=process.env.EMAIL_FINAL_ARTIFACTS??'/tmp/email-final-review-browser';mkdirSync(folder,{recursive:true});
const pool=new pg.Pool({connectionString:db.href}),results=[];const password='independent-browser-proof-password';let seq=0;
const capture=to=>{const row=readFileSync(folder+'/captures.jsonl','utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)).reverse().find(x=>x.to===to);assert(row);return row.url;};
const account=async email=>(await pool.query('SELECT id,email_verified_at,status FROM account WHERE email=$1',[email])).rows;
const me=async context=>(await(await context.request.get(base+'/api/v1/auth/me')).json()).data;
async function context(browser){const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:375,height:900},locale:'ru-RU'});await ctx.route('https://telegram.org/**',r=>r.fulfill({contentType:'application/javascript',body:'window.Telegram={};'}));return ctx;}
async function login(page,email){await page.getByLabel('Почта',{exact:true}).fill(email);await page.getByLabel(/^Пароль/).fill(password);await page.getByRole('button',{name:'Войти',exact:true}).last().click();}
for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
 const browser=await engine.launch({headless:true,...(name==='chromium'?{args:['--no-sandbox']}:{})});const contexts=[];
 try{
  const ctx=await context(browser);contexts.push(ctx);const page=await ctx.newPage();const email=`independent-${name}-${Date.now()}-${seq++}@example.test`;
  await page.goto(base+'/settings');await page.locator('section[aria-label="Аккаунт"][aria-busy="false"]').waitFor();await page.getByRole('button',{name:'Войти',exact:true}).click();await page.getByRole('button',{name:'Регистрация',exact:true}).click();
  await page.getByLabel('Почта',{exact:true}).fill(email);await page.getByLabel(/^Пароль/).fill(password);
  const issued=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/register');await page.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();assert.equal((await issued).status(),202);
  await page.getByText('Проверьте почту',{exact:true}).waitFor();assert.equal((await account(email)).length,0);assert.equal((await me(ctx)).authenticated,false);
  await page.goto(capture(email));await page.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).waitFor();let confirms=0;page.on('request',r=>{if(new URL(r.url()).pathname==='/api/v1/auth/register/confirm')confirms++;});
  assert.equal((await account(email)).length,0);await page.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).evaluate(button=>{button.click();button.click();});await page.getByRole('heading',{name:'Почта подтверждена',exact:true}).waitFor();
  assert.equal(confirms,1);assert.equal((await account(email)).length,1);assert((await account(email))[0].email_verified_at);assert.equal((await me(ctx)).email_verified,true);
  results.push({engine:name,title:'settings real202 creates no account until explicit same-cookie proof201 exactly once',status:'passed'});
  const issuing=await context(browser),foreign=await context(browser);contexts.push(issuing,foreign);const otherEmail=`cross-${name}-${Date.now()}-${seq++}@example.test`;
  const response=await issuing.request.post(base+'/api/v1/auth/register',{headers:{Origin:base},data:{email:otherEmail,password}});assert.equal(response.status(),202);const link=capture(otherEmail),cross=await foreign.newPage();await cross.goto(link);
  await cross.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await cross.getByLabel('Пароль при регистрации',{exact:true}).waitFor();assert.equal((await account(otherEmail)).length,0);
  await cross.getByLabel('Пароль при регистрации',{exact:true}).fill(password);await cross.getByRole('button',{name:'Подтвердить регистрацию',exact:true}).click();await cross.getByRole('heading',{name:'Почта подтверждена',exact:true}).waitFor();
  assert.equal((await me(foreign)).authenticated,true);assert.equal((await me(issuing)).authenticated,false);
  const original=await issuing.newPage();await original.goto(base+'/settings');await original.getByRole('button',{name:'Войти',exact:true}).click();await login(original,otherEmail);await original.getByText(otherEmail,{exact:true}).waitFor();assert.equal((await me(issuing)).email_verified,true);
  results.push({engine:name,title:'foreign browser requires original password and original PWA still needs ordinary login',status:'passed'});
  // Reuse a real password account as a legacy NULL-verified fixture; no new credential bypass.
  await pool.query('UPDATE account SET email_verified_at=NULL WHERE email=$1',[email]);await pool.query("UPDATE email_verification_admission SET created_at=clock_timestamp()-interval '61 seconds'");await page.goto(base+'/settings');await page.getByText('Почта не подтверждена',{exact:true}).waitFor();
  const sent=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/auth/email-verification/send');await page.getByRole('button',{name:'Отправить письмо подтверждения',exact:true}).click();assert.equal((await sent).status(),202);
  const legacy=await context(browser);contexts.push(legacy);const legacyPage=await legacy.newPage();await legacyPage.goto(capture(email));await legacyPage.getByLabel('Почта',{exact:true}).waitFor();await login(legacyPage,email);
  await legacyPage.getByRole('button',{name:'Подтвердить адрес',exact:true}).waitFor();assert.equal((await me(legacy)).email_verified,false);await legacyPage.getByRole('button',{name:'Подтвердить адрес',exact:true}).click();await legacyPage.getByRole('heading',{name:'Почта подтверждена',exact:true}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.getByText('Почта подтверждена',{exact:true}).waitFor();assert.equal((await me(ctx)).email_verified,true);
  results.push({engine:name,title:'legacy verification preserves token across inline login and refreshes the original PWA on focus',status:'passed'});
  // Accepted erase retains checked anonymous continuation, while the account remains erasing.
  await page.locator('main summary').click();await page.getByRole('button',{name:'Удалить аккаунт и данные',exact:false}).click();await page.getByRole('button',{name:'Да, удалить всё',exact:true}).click();
  await page.getByRole('button',{name:'Продолжить без аккаунта',exact:true}).waitFor();await page.reload();
  const recovery=page.getByRole('button',{name:/Продолжить без аккаунта|Выйти на этом устройстве|Сбросить.*вход/}).first();await recovery.waitFor({timeout:5000});await recovery.click();
  await page.getByRole('status').filter({hasText:/Вы продолжаете без аккаунта|Вы вышли на этом устройстве/}).waitFor();assert.equal((await me(ctx)).authenticated,false);assert.equal((await account(email))[0].status,'erasing');
  results.push({engine:name,title:'reload after erasure retains checked anonymous recovery without canceling server erasure',status:'passed'});
 }finally{for(const ctx of contexts)await ctx.close();await browser.close();}
}
await pool.end();writeFileSync(folder+'/real-flow-results.json',JSON.stringify(results,null,2));console.log(JSON.stringify({passed:results.length,results}));
