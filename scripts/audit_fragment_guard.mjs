import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';

const url='http://127.0.0.1:8765/glendalough/';
const report=[];
const browser=await chromium.launch({args:['--disable-back-forward-cache']});
await mkdir('visual-audit',{recursive:true});
async function install(page){
  await page.addInitScript(()=>{
    if(!document.fonts || !location.pathname.endsWith('/glendalough/'))return;
    // Defer only the app's explicit FontFaceSet.ready continuation.
    // Actual font loading and native fragment navigation are left intact.
    const native=Object.getOwnPropertyDescriptor(FontFaceSet.prototype,'ready').get;
    let release;
    const gate=new Promise(resolve=>{release=resolve});
    const state={calls:[],events:[],release,nativeReady:()=>native.call(document.fonts)};
    Object.defineProperty(document.fonts,'ready',{configurable:true,get:()=>gate});
    Object.defineProperty(window,'__fragmentAudit',{value:state});
    const scroll=Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView=function(options){
      state.calls.push({id:this.id,options,top:this.getBoundingClientRect().top});
      return scroll.call(this,options);
    };
    for(const type of ['wheel','pointerdown','touchstart','keydown','hashchange']){
      addEventListener(type,e=>state.events.push({type,trusted:e.isTrusted}),{passive:true,capture:true});
    }
  });
}
async function prepare(page){
  await page.evaluate(async()=>{
    await window.__fragmentAudit.nativeReady();
    await document.querySelector('.hero-background img').decode();
    scrollTo({top:0,behavior:'instant'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });
  const before=await page.evaluate(()=>({top:document.querySelector('#gallery').getBoundingClientRect().top,header:document.querySelector('.header').getBoundingClientRect().bottom,hash:location.hash,calls:window.__fragmentAudit.calls.length}));
  assert(before.top>before.header+160,'Test did not create displaced fragment');
  assert.equal(before.hash,'#gallery');
  assert.equal(before.calls,0,'Correction already ran before gate release');
  return before;
}
async function finish(page){
  return page.evaluate(async()=>{
    const state=window.__fragmentAudit;
    state.release();
    for(let i=0;i<8;i++)await new Promise(requestAnimationFrame);
    return {calls:state.calls,events:state.events,hash:location.hash,top:document.querySelector('#gallery').getBoundingClientRect().top,header:document.querySelector('.header').getBoundingClientRect().bottom,type:performance.getEntriesByType('navigation')[0]?.type,scrollY};
  });
}
try{
  for(const width of [390,600]){
    for(const scenario of ['positive','wheel','pointer','keyboard','touch','hashchange','back_forward']){
      const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce',hasTouch:scenario==='touch'});
      try{
        await install(page);
        const response=await page.goto(url+'#gallery',{waitUntil:'load'});
        assert(response?.ok());
        if(scenario==='back_forward'){
          await page.goto(url+'events/christmas-2026-24.html',{waitUntil:'load'});
          await page.goBack({waitUntil:'load'});
          assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0]?.type),'back_forward');
        }
        const before=await prepare(page);
        if(scenario==='wheel')await page.mouse.wheel(0,150);
        if(scenario==='pointer')await page.mouse.click(12,200);
        if(scenario==='keyboard')await page.keyboard.press('ArrowDown');
        if(scenario==='touch')await page.touchscreen.tap(12,200);
        if(scenario==='hashchange')await page.evaluate(()=>{location.hash='#about'});
        const expected={wheel:'wheel',pointer:'pointerdown',keyboard:'keydown',touch:'touchstart',hashchange:'hashchange'}[scenario];
        if(expected)await page.waitForFunction(type=>window.__fragmentAudit.events.some(e=>e.type===type&&e.trusted),expected,{timeout:5000});
        const after=await finish(page);
        const row={width,scenario,before,after};report.push(row);
        console.log('FRAGMENT_GUARD '+JSON.stringify(row));
        if(scenario==='positive'){
          assert.equal(after.calls.length,1,'Displaced fragment must correct exactly once');
          assert.equal(after.calls[0].id,'gallery');
          assert.equal(after.calls[0].options.behavior,'instant');
          assert(after.top>=after.header-2&&after.top<=after.header+160,'Correction failed to restore visibility');
        }else{
          assert.equal(after.calls.length,0,'Correction overrode interaction/history: '+scenario);
          if(scenario==='hashchange')assert.equal(after.hash,'#about');
          else assert(after.top>after.header+160,'Unexpected jump back to gallery: '+scenario);
        }
      }finally{await page.close()}
    }
  }
}finally{
  await writeFile('visual-audit/fragment-guard.json',JSON.stringify(report,null,2));
  await browser.close();
}
assert.equal(report.length,14);
