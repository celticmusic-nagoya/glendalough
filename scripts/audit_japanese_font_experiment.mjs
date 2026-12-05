import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch();
const rows=[];
const url=side=>'http://127.0.0.1:8765/'+side+'/glendalough/';
try{
 for(let pair=1;pair<=6;pair++){
  for(const side of pair%2?['base','head']:['head','base']){
   const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
   try{
    const page=await context.newPage(),cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750,connectionType:'cellular3g'});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    await page.addInitScript(()=>{
     window.__fontAudit={lcp:[],shifts:[]};
     new PerformanceObserver(list=>list.getEntries().forEach(e=>window.__fontAudit.lcp.push({time:e.startTime,url:e.url}))).observe({type:'largest-contentful-paint',buffered:true});
     new PerformanceObserver(list=>list.getEntries().forEach(e=>{if(!e.hadRecentInput)window.__fontAudit.shifts.push({time:e.startTime,value:e.value})})).observe({type:'layout-shift',buffered:true});
    });
    const res=await page.goto(url(side),{waitUntil:'domcontentloaded',timeout:45000});assert(res?.ok());
    await page.waitForTimeout(12000);
    const data=await page.evaluate(async()=>{
      const img=document.querySelector('.hero-background img');
      const fontLink=[...document.querySelectorAll('link[rel=stylesheet]')].find(e=>e.href.includes('family=Noto+Serif+JP'));
      const fonts=[...document.fonts].filter(f=>f.family.replace(/["']/g,'')==='Noto Serif JP');
      const rs=performance.getEntriesByType('resource');
      const jp=rs.find(e=>e.name.includes('family=Noto+Serif+JP'));
      const hero=rs.find(e=>e.name===img.currentSrc);
      const r=img.getBoundingClientRect();
      return {lcp:window.__fontAudit.lcp.at(-1),fontStart:jp?.startTime,fontEnd:jp?.responseEnd,heroStart:hero?.startTime,heroEnd:hero?.responseEnd,fontMedia:fontLink?.media,fontFaces:fonts.length,loadedFaces:fonts.filter(f=>f.status==='loaded').length,fontStatus:document.fonts.status,shifts:window.__fontAudit.shifts,cls:window.__fontAudit.shifts.reduce((sum,e)=>sum+e.value,0),paints:performance.getEntriesByType('paint').map(e=>({name:e.name,time:e.startTime})),height:document.documentElement.scrollHeight,overflow:document.documentElement.scrollWidth-innerWidth,hero:img.currentSrc,rect:{w:r.width,h:r.height}};
    });
    assert(data.lcp?.url===data.hero,'Hero not LCP');assert(data.fontMedia==='all'&&data.loadedFaces>0&&data.fontStatus==='loaded','External Japanese font did not settle');
    assert(data.overflow<=1);
    if(side==='head')assert(data.fontStart>data.heroStart,'Font request not deferred');
    const row={pair,side,...data};rows.push(row);console.log('FONT_PAIR '+JSON.stringify(row));
    if(pair===1)await page.screenshot({path:'font-experiment/'+side+'.png',animations:'disabled'});
   }finally{await context.close()}
  }
 }
 const med=a=>{const s=a.slice().sort((a,b)=>a-b);return (s[2]+s[3])/2};
 const summary=Object.fromEntries(['base','head'].map(side=>{const a=rows.filter(r=>r.side===side);return [side,{lcp:a.map(r=>r.lcp.time),medianLcp:med(a.map(r=>r.lcp.time)),medianCLS:med(a.map(r=>r.cls)),maxCLS:Math.max(...a.map(r=>r.cls)),medianFontStart:med(a.map(r=>r.fontStart))}]}));
 const deltas=Array.from({length:6},(_,i)=>{const b=rows.find(r=>r.pair===i+1&&r.side==='base'),h=rows.find(r=>r.pair===i+1&&r.side==='head');assert.deepEqual(h.rect,b.rect);assert(Math.abs(h.height-b.height)<=2,'Final font layout differs');return h.lcp.time-b.lcp.time});
 const report={summary,deltas,gate:{improvedPairs:deltas.filter(x=>x<=-100).length,medianGain:summary.base.medianLcp-summary.head.medianLcp,pass:deltas.filter(x=>x<=-100).length>=5&&summary.base.medianLcp-summary.head.medianLcp>=150&&summary.head.maxCLS<=.1&&summary.head.medianCLS<=summary.base.medianCLS+.01}};
 console.log('FONT_EXPERIMENT '+JSON.stringify(report));await writeFile('font-experiment/report.json',JSON.stringify({report,rows},null,2));
 assert(report.gate.pass,'Repeat speed/layout gate failed');
 // Verify the desktop and no-JS paths retain the same family.
 for(const scenario of [{width:1440,js:true},{width:390,js:false}]){
  const page=await browser.newPage({viewport:{width:scenario.width,height:900},javaScriptEnabled:scenario.js});
  try{
   await page.goto(url('head'),{waitUntil:'load'});await page.waitForTimeout(2000);
   const result=await page.evaluate(async()=>{await document.fonts.ready;return {faces:[...document.fonts].filter(f=>f.family.includes('Noto Serif JP')&&f.status==='loaded').length,overflow:document.documentElement.scrollWidth-innerWidth}});
   assert(result.faces>0&&result.overflow<=1);console.log('FONT_FALLBACK '+JSON.stringify({...scenario,...result}));
  }finally{await page.close()}
 }
}finally{await browser.close()}
