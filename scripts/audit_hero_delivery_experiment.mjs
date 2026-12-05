import { chromium } from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const quality=JSON.parse(await readFile('hero-experiment/quality.json','utf8'));
const browser=await chromium.launch();
const rows=[];
try{
 for(let pair=1;pair<=6;pair++){
  for(const side of pair%2?['base','head']:['head','base']){
   const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
   try{
    const page=await context.newPage(),cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750,connectionType:'cellular3g'});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    await page.addInitScript(()=>{
      window.__heroPerf={lcp:[],shift:[]};
      new PerformanceObserver(list=>list.getEntries().forEach(e=>window.__heroPerf.lcp.push({time:e.startTime,url:e.url,element:e.element?.tagName}))).observe({type:'largest-contentful-paint',buffered:true});
      new PerformanceObserver(list=>list.getEntries().forEach(e=>{if(!e.hadRecentInput)window.__heroPerf.shift.push({time:e.startTime,value:e.value})})).observe({type:'layout-shift',buffered:true});
    });
    const url='http://127.0.0.1:8765/'+side+'/glendalough/';
    const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
    assert(response?.ok());
    await page.waitForFunction(()=>document.querySelector('.hero-background img')?.naturalWidth>0,{},{timeout:30000});
    await page.waitForTimeout(10000);
    const rec=await page.evaluate(()=>{
      const hero=document.querySelector('.hero-background img'),rect=hero.getBoundingClientRect();
      const timing=performance.getEntriesByName(hero.currentSrc).find(e=>e.entryType==='resource');
      const lcp=window.__heroPerf.lcp.at(-1);
      return {lcp,hero:hero.currentSrc,width:hero.naturalWidth,height:hero.naturalHeight,rect:{x:rect.x,y:rect.y,w:rect.width,h:rect.height},transfer:timing?.transferSize,encoded:timing?.encodedBodySize,resourceDuration:timing?.duration,paints:performance.getEntriesByType('paint').map(e=>({name:e.name,time:e.startTime})),shifts:window.__heroPerf.shift,documentHeight:document.documentElement.scrollHeight,fonts:document.fonts.status};
    });
    assert(rec.lcp?.url===rec.hero,'Hero is not LCP');
    assert.equal(rec.width,768);assert.equal(rec.height,853);
    assert.equal(rec.encoded,side==='base'?quality.source_bytes:quality.selected.bytes);
    const row={pair,side,...rec};rows.push(row);
    console.log('HERO_PAIR '+JSON.stringify(row));
    if(pair===1){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:'hero-experiment/'+side+'-viewport.png',animations:'disabled'});}
   }finally{await context.close()}
  }
 }
 const median=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[2]+s[3])/2};
 const summary=Object.fromEntries(['base','head'].map(side=>{const a=rows.filter(x=>x.side===side);return [side,{lcp:a.map(x=>x.lcp.time),medianLcp:median(a.map(x=>x.lcp.time)),medianResourceDuration:median(a.map(x=>x.resourceDuration)),encoded:a[0].encoded}]}));
 const deltas=Array.from({length:6},(_,i)=>{const b=rows.find(x=>x.pair===i+1&&x.side==='base'),h=rows.find(x=>x.pair===i+1&&x.side==='head');assert.deepEqual(h.rect,b.rect,'Hero geometry changed');return h.lcp.time-b.lcp.time});
 const improved=deltas.filter(d=>d<=-100).length;
 const medianGain=summary.base.medianLcp-summary.head.medianLcp;
 const gate={improvedPairs:improved,medianGainMs:medianGain,pass:improved>=5&&medianGain>=150};
 const report={summary,deltas,quality:quality.selected,gate};
 console.log('HERO_EXPERIMENT '+JSON.stringify(report));
 await writeFile('hero-experiment/summary.json',JSON.stringify(report,null,2));
 await writeFile('hero-experiment/rows.json',JSON.stringify(rows,null,2));
 assert(gate.pass,'Repeat performance gate not met');
}finally{await browser.close()}
