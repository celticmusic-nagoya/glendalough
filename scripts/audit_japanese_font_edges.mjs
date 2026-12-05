import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch();
const url='http://127.0.0.1:8765/head/glendalough/';
const results=[];
try{
 for(const mode of ['deadline','pointer','keyboard','hero-error','font-error','fragment']){
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',hasTouch:true});
  const requests=[];
  let releaseHero,releaseFont;
  const hold=new Promise(r=>releaseHero=r);
  const fontHold=new Promise(r=>releaseFont=r);
  page.on('request',r=>{if(r.url().includes('fonts.googleapis.com')&&r.url().includes('family=Noto+Serif+JP'))requests.push(r.url())});
  try{
   if(['deadline','pointer','keyboard'].includes(mode))await page.route('**/hero2-mobile-q76.webp',async route=>{await hold;await route.continue()});
   if(mode==='deadline')await page.route(/fonts\.googleapis\.com\/css2\?family=Noto\+Serif\+JP/,async route=>{await fontHold;await route.continue()});
   if(mode==='hero-error')await page.route('**/hero2-mobile-q76.webp',route=>route.abort());
   if(mode==='font-error')await page.route(/fonts\.googleapis\.com\/css2\?family=Noto\+Serif\+JP/,route=>route.abort());
   await page.goto(url+(mode==='fragment'?'#live':''),{waitUntil:'domcontentloaded'});
   const state=()=>page.evaluate(()=>{
    const font=[...document.querySelectorAll('link[rel=stylesheet]')].filter(e=>e.href.includes('family=Noto+Serif+JP'));
    const timing=performance.getEntriesByType('resource').find(e=>e.name.includes('family=Noto+Serif+JP'));
    const hero=document.querySelector('.hero-background img');
    const heading=document.querySelector('#live');
    const header=document.querySelector('#header');
    const title=document.querySelector('#hero-title');
    return {now:performance.now(),fontCount:font.length,fontMedia:font[0]?.media,fontStart:timing?.startTime,heroComplete:hero.complete,heroWidth:hero.naturalWidth,loaded:[...document.fonts].filter(f=>f.family.includes('Noto Serif JP')&&f.status==='loaded').length,overflow:document.documentElement.scrollWidth-innerWidth,titleVisible:!!title.getClientRects().length&&getComputedStyle(title).visibility==='visible'&&Number(getComputedStyle(title).opacity)>0,sectionTop:heading.getBoundingClientRect().top,headerBottom:header.getBoundingClientRect().bottom,hash:location.hash};
   });
   if(['pointer','keyboard'].includes(mode)){
    const before=await state();assert.equal(before.fontCount,0,'Font already requested before early interaction');
    if(mode==='pointer')await page.mouse.click(10,100);
    else await page.keyboard.press('Tab');
   }
   await page.waitForFunction(()=>[...document.querySelectorAll('link[rel=stylesheet]')].some(e=>e.href.includes('family=Noto+Serif+JP')),{},{timeout:5500});
   const trigger=await state();
   if(['deadline','pointer','keyboard'].includes(mode)){
    assert(!trigger.heroComplete,'Held image completed unexpectedly');
    if(mode==='deadline')assert(trigger.now>=2850&&trigger.now<=4300,'Deadline outside tolerance');
    else assert(trigger.now<3000,'Interaction did not accelerate scheduling');
   }
   if(mode==='deadline'){
    assert.equal(trigger.loaded,0,'Fallback screenshot must precede JP font loading');
    const cdp=await page.context().newCDPSession(page);
    const capture=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await writeFile('font-experiment/fallback-before-font.png',Buffer.from(capture.data,'base64'));
    releaseFont();
   }
   releaseHero();
   if(mode!=='font-error'){
    await page.waitForFunction(()=>[...document.fonts].some(f=>f.family.includes('Noto Serif JP')&&f.status==='loaded'),{},{timeout:30000});
    await page.evaluate(()=>document.fonts.ready);
   }
   await page.waitForTimeout(350);
   const final=await state();
   assert.equal(final.fontCount,1);assert.equal(requests.length,1);assert(final.overflow<=1&&final.titleVisible);
   if(mode!=='font-error')assert(final.fontMedia==='all'&&final.loaded>0);
   if(mode==='font-error')assert.equal(final.loaded,0);
   if(mode==='hero-error')assert.equal(final.heroWidth,0);
   if(mode==='fragment')assert(final.hash==='#live'&&final.sectionTop>=final.headerBottom-2&&final.sectionTop<=final.headerBottom+160,'Late font displaced direct anchor '+JSON.stringify(final));
   if(mode==='deadline'||mode==='font-error')await page.screenshot({path:'font-experiment/'+mode+'-final.png',animations:'disabled'});
   const record={mode,trigger,final,requests:requests.length};results.push(record);console.log('FONT_EDGE '+JSON.stringify(record));
  }finally{releaseHero();releaseFont();await page.close()}
 }
 await writeFile('font-experiment/edge-report.json',JSON.stringify(results,null,2));
}finally{await browser.close()}
