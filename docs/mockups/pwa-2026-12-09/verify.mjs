const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
const base=process.env.PWA_BASE??'http://127.0.0.1:4203/docs/mockups/pwa-2026-12-09/';
const folder=process.env.PWA_ARTIFACTS??path.join(process.cwd(),'docs/mockups/pwa-2026-12-09');
mkdirSync(folder,{recursive:true});
const screens=['install','ios','home','reminders','permission','settings','notifications','balance','return','denied','unsupported','telegram','offline','account','email'];
const records=[]; const network=[];
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({locale:'ru-RU',viewport:{width:375,height:900},deviceScaleFactor:1});
await page.goto(base+'?screen=install&presentation=1');await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:folder+'/mobile-install.png',fullPage:true});
console.log('First screen: '+folder+'/mobile-install.png');
for(const width of[320,375,1280]){
  await page.setViewportSize({width,height:900});
  for(const screen of screens){
    const errors=[];const listener=e=>errors.push(e.message);page.on('pageerror',listener);
    await page.goto(base+`?screen=${screen}&presentation=1`,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${screen}/${width} overflow`);
    assert.equal(await page.locator('.phone').count(),1);
    const targets=await page.locator('.phone a,.phone button,.phone select,.phone input:not([type=checkbox]),.phone .preference label').evaluateAll(els=>els.filter(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height).map(e=>({text:e.getAttribute('aria-label')||e.textContent.trim(),w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})));
    assert.deepEqual(targets.filter(e=>e.w<43.9||e.h<43.9),[],`${screen}/${width} touch targets`);
    assert.deepEqual(errors,[],`${screen}/${width} errors`);page.off('pageerror',listener);
    if(width===375&&['ios','home','reminders','permission','settings','notifications','balance','denied','email'].includes(screen))await page.screenshot({path:folder+`/mobile-${screen}.png`,fullPage:true});
    records.push({engine:'chromium',screen,width,noOverflow:true,touchTargets44:true,noPageErrors:true});
  }
}
await page.setViewportSize({width:1280,height:1000});await page.goto(base+'?screen=overview',{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overview1280overflow');await page.screenshot({path:folder+'/desktop-overview.png',fullPage:true});
await page.setViewportSize({width:375,height:900});await page.goto(base+'?screen=install&presentation=1');await page.getByRole('link',{name:'Как добавить',exact:true}).click();await page.getByRole('link',{name:'Посмотреть иконку',exact:true}).click();await page.getByRole('button',{name:'Выбрать светлую иконку',exact:true}).click();assert.match(await page.locator('.home-tile--focus img').getAttribute('src'),/light/);await page.getByRole('link',{name:'Открыть приложение · пример',exact:true}).click();await page.locator('input[data-field=lunchTime]').fill('13:00');await page.getByRole('link',{name:'Включить уведомления',exact:true}).click();await page.getByRole('button',{name:'Разрешить · пример',exact:true}).click();assert.equal(await page.locator('input[data-field=lunchTime]').inputValue(),'13:00');await page.getByRole('button',{name:'Пауза до завтра',exact:true}).click();await page.getByText('Пример: пауза до завтра',{exact:true}).waitFor();await page.getByRole('button',{name:'Отключить все напоминания',exact:true}).click();await page.getByText('Пример: уведомления отключены',{exact:true}).waitFor();
await page.goto(base+'?screen=notifications&presentation=1');for(const budget of['unknown','zero','pro','known']){await page.locator(`[data-budget=${budget}]`).click();const text=await page.locator('.lock-screen').innerText();if(budget==='unknown')assert(!text.includes('3 бесплатные'));if(budget==='zero')assert(text.includes('закончились'));if(budget==='pro')assert.equal(await page.locator('.notification').count(),1);if(budget==='known')assert(text.includes('3 бесплатные'));await page.screenshot({path:folder+`/mobile-notifications-${budget}.png`,fullPage:true});}
await page.locator('[data-meal=dinner]').click();await page.getByText('Что сейчас на ужин?',{exact:true}).waitFor();await page.screenshot({path:folder+'/mobile-notifications-dinner.png',fullPage:true});
await page.goto(base+'?screen=balance&presentation=1');for(const budget of['zero','unknown','pro']){await page.locator(`[data-budget=${budget}]`).click();await page.screenshot({path:folder+`/mobile-balance-${budget}.png`,fullPage:true});}
await page.goto(base+'?screen=account&presentation=1');await page.locator('input[type=password]').fill('test-only-password');await page.getByRole('button',{name:'Продолжить · пример',exact:true}).click();assert(new URL(page.url()).searchParams.get('screen')==='email');await page.getByRole('button',{name:'Проверить подтверждение · пример',exact:true}).click();await page.getByRole('heading',{name:'Почта подтверждена.',exact:true}).waitFor();
await page.goto(base+'?screen=permission&presentation=1');await page.getByRole('button',{name:'Не разрешать · пример',exact:true}).click();assert.equal(new URL(page.url()).searchParams.get('screen'),'denied');await page.getByRole('link',{name:'Посмотреть настройки макета',exact:true}).click();await page.getByText('Пример: разрешение iPhone отключено',{exact:true}).waitFor();await page.getByRole('button',{name:'Разрешение в настройках iPhone',exact:true}).click();assert.equal(new URL(page.url()).searchParams.get('screen'),'denied');await page.keyboard.press('Tab');assert(await page.locator(':focus-visible').count()>0);
await browser.close();
const wb=await webkit.launch({headless:true});const wp=await wb.newPage({locale:'ru-RU',viewport:{width:375,height:900}});for(const screen of screens){await wp.goto(base+`?screen=${screen}&presentation=1`,{waitUntil:'load'});assert.equal(await wp.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`webkit/${screen}overflow`);const boxes=await wp.locator('.phone a,.phone button,.phone select,.phone input:not([type=checkbox]),.phone .preference label').evaluateAll(els=>els.filter(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height).map(e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})));assert.deepEqual(boxes.filter(e=>e.w<43.9||e.h<43.9),[],`webkit/${screen}targets`);records.push({engine:'webkit',screen,width:375,noOverflow:true});}await wb.close();
writeFileSync(process.env.PWA_RESULTS??path.join(folder,'browser-results.json'),JSON.stringify({records,flows:['install','lunch and dinner previews','home icon choice','opt-in simulation','preferences persist in memory','pause and off','known unknown zero Pro notification variants','optional email simulation','denied continuation'],limits:['Synthetic static prototype; no OS permission requests, Web Push subscription/delivery, authentication, email, service worker, installation or physical iPhone test.']},null,2));
console.log(JSON.stringify({profiles:records.length,flows:9,status:'PASS'}));
process.exit(0);
