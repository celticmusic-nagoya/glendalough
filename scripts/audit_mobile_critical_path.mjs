import { chromium } from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const local='http://127.0.0.1:8765/glendalough/';
const live='https://celticmusic-nagoya.github.io/glendalough/';
const browser=await chromium.launch();
const rows=[];
await mkdir('critical-path',{recursive:true});
try{
 for(let pair=1;pair<=3;pair++){
  const order=pair%2?['local','font-control','live']:['live','font-control','local'];
  for(const mode of order){
   const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
   try{
    const page=await context.newPage(), cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750,connectionType:'cellular3g'});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    if(mode==='font-control')await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//,route=>route.abort());
    const net=new Map();
    cdp.on('Network.requestWillBeSent',e=>net.set(e.requestId,{url:e.request.url,type:e.type,start:e.timestamp}));
    cdp.on('Network.responseReceived',e=>{const x=net.get(e.requestId);if(x)Object.assign(x,{status:e.response.status,response:e.timestamp,mime:e.response.mimeType})});
    cdp.on('Network.loadingFinished',e=>{const x=net.get(e.requestId);if(x)Object.assign(x,{end:e.timestamp,bytes:e.encodedDataLength})});
    cdp.on('Network.loadingFailed',e=>{const x=net.get(e.requestId);if(x)x.error=e.errorText});
    await page.addInitScript(()=>{
     window.__critical={lcp:[],long:[],shift:[]};
     const observe=(type,fn)=>{try{new PerformanceObserver(list=>list.getEntries().forEach(fn)).observe({type,buffered:true})}catch{}};
     observe('largest-contentful-paint',e=>window.__critical.lcp.push({time:e.startTime,render:e.renderTime,load:e.loadTime,size:e.size,url:e.url,element:e.element?.tagName}));
     observe('longtask',e=>window.__critical.long.push({time:e.startTime,duration:e.duration}));
     observe('layout-shift',e=>{if(!e.hadRecentInput)window.__critical.shift.push({time:e.startTime,value:e.value})});
    });
    const response=await page.goto(mode==='live'?live:local,{waitUntil:'domcontentloaded',timeout:45000});
    assert(response?.ok(),'Navigation failed '+mode);
    await page.waitForFunction(()=>document.querySelector('.hero-background img')?.naturalWidth>0,{},{timeout:30000});
    // Fixed observation interval after navigation; no scrolling or user input.
    await page.waitForTimeout(10000);
    const result=await page.evaluate(()=>{
     const hero=document.querySelector('.hero-background img');
     const nav=performance.getEntriesByType('navigation')[0];
     const resources=performance.getEntriesByType('resource').map(e=>({url:e.name,initiator:e.initiatorType,start:e.startTime,end:e.responseEnd,transfer:e.transferSize,duration:e.duration}));
     return {lcp:window.__critical.lcp,paints:performance.getEntriesByType('paint').map(e=>({name:e.name,time:e.startTime})),long:window.__critical.long,shift:window.__critical.shift,resources,hero:hero.currentSrc,heroWidth:hero.naturalWidth,fonts:document.fonts.status,nav:{responseStart:nav.responseStart,responseEnd:nav.responseEnd,domContentLoaded:nav.domContentLoadedEventEnd},height:document.documentElement.scrollHeight};
    });
    const lcp=result.lcp.at(-1);
    assert(lcp&&Number.isFinite(lcp.time),'No LCP observed '+mode);
    const network=[...net.values()];
    const beforeLcp=result.resources.filter(x=>x.start<lcp.time);
    const record={pair,mode,status:response.status(),lcp:lcp.time,lcpElement:lcp.element,lcpURL:lcp.url,hero:result.hero,heroWidth:result.heroWidth,paints:result.paints,nav:result.nav,fonts:result.fonts,longBeforeLcp:result.long.filter(x=>x.time<lcp.time),beforeLcp,network,height:result.height};
    rows.push(record);
    await writeFile('critical-path/'+pair+'-'+mode+'.json',JSON.stringify(record,null,2));
    console.log('CRITICAL_PATH '+JSON.stringify({pair,mode,lcp:record.lcp,lcpURL:record.lcpURL,hero:record.hero,fonts:record.fonts,nav:record.nav,paints:record.paints,resourceCount:beforeLcp.length,resources:beforeLcp.filter(x=>x.url.includes('hero2-')||x.url.includes('style.min.css')||x.url.includes('fonts.googleapis.com')),longBeforeLcp:record.longBeforeLcp}));
   }finally{await context.close()}
  }
 }
 const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const summary=Object.fromEntries(['local','font-control','live'].map(mode=>{const a=rows.filter(r=>r.mode===mode).map(r=>r.lcp);return [mode,{samples:a,median:median(a)}]}));
 console.log('CRITICAL_PATH_SUMMARY '+JSON.stringify(summary));
 await writeFile('critical-path/summary.json',JSON.stringify(summary,null,2));
}finally{await browser.close()}
