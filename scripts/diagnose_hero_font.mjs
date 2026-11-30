import {chromium} from 'playwright';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const order=process.env.DIAGNOSTIC_ORDER||'forward';
assert(['forward','reverse'].includes(order));
const dir='hero-diagnostics';
await mkdir(dir,{recursive:true});
const url='http://127.0.0.1:8765/glendalough/';
const conditions=['normal','fonts-blocked','hero-scale-disabled'];
const profiles=order==='forward'?[390,1440]:[1440,390];
const report=[];
for(const width of profiles){
  // Every sample gets a new browser process and empty profile.
  // Independent runners reverse condition order; this reduces, but does not eliminate,
  // cold operating-system and runner contention confounding.
  const sequence=order==='forward'?conditions:[...conditions].reverse();
  for(const condition of sequence){
    const browser=await chromium.launch();
    try{
      const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'no-preference'});
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:width===390?4:1});
      const requests=[], failures=[];
      const externalFont=u=>/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);
      page.on('response',response=>{if(externalFont(response.url()))requests.push({url:response.url(),status:response.status(),kind:response.request().resourceType()})});
      page.on('requestfailed',request=>{if(externalFont(request.url()))failures.push({url:request.url(),error:request.failure()?.errorText})});
      // Route in every condition so that browser HTTP caching behavior is consistent.
      await page.route('**/*',route=>condition==='fonts-blocked'&&externalFont(route.request().url())?route.abort('blockedbyclient'):route.continue());
      await page.addInitScript(({condition})=>{
        const state={lcp:[],tasks:[],shifts:[],fontEvents:[],paint:[]};
        Object.defineProperty(window,'__heroDiagnostics',{value:state});
        const observe=(type,fn)=>{try{new PerformanceObserver(list=>{for(const e of list.getEntries())fn(e)}).observe({type,buffered:true})}catch(e){state[type+'Error']=String(e)}};
        observe('largest-contentful-paint',e=>state.lcp.push({time:e.startTime,renderTime:e.renderTime,loadTime:e.loadTime,size:e.size,url:e.url,element:e.element?.tagName,id:e.element?.id}));
        observe('longtask',e=>state.tasks.push({start:e.startTime,duration:e.duration}));
        observe('layout-shift',e=>{if(!e.hadRecentInput)state.shifts.push({time:e.startTime,value:e.value})});
        observe('paint',e=>state.paint.push({name:e.name,time:e.startTime}));
        for(const name of ['loading','loadingdone','loadingerror'])document.fonts.addEventListener(name,e=>state.fontEvents.push({name,time:performance.now(),faces:[...e.fontfaces].map(f=>({family:f.family,status:f.status}))}));
        if(condition==='hero-scale-disabled'){
          // Diagnostic only. Apply before the first body layout, without altering disk sources.
          const add=()=>{const style=document.createElement('style');style.textContent='.hero-background{transform:none!important;animation:none!important}';document.documentElement.append(style)};
          if(document.documentElement)add();else{const observer=new MutationObserver(()=>{if(document.documentElement){observer.disconnect();add()}});observer.observe(document,{childList:true})}
        }
      },{condition});
      const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
      assert(response?.ok());
      // Observe a fixed navigation-age window. Do not let slow fonts prolong one condition's window.
      await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,Math.max(0,6500-performance.now()))));
      const perf=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
      const data=await page.evaluate(()=>{
        const state=window.__heroDiagnostics;
        const hero=document.querySelector('.hero-background'),img=hero.querySelector('img');
        const nav=performance.getEntriesByType('navigation')[0];
        const resource=performance.getEntriesByType('resource').filter(e=>/fonts\.(googleapis|gstatic)\.com|hero2-(mobile|1280|1920)\.webp/.test(e.name)).map(e=>({url:e.name,initiator:e.initiatorType,start:e.startTime,end:e.responseEnd,duration:e.duration,transferSize:e.transferSize}));
        return {...state,observedUntil:performance.now(),navigation:{domContentLoaded:nav.domContentLoadedEventEnd,responseEnd:nav.responseEnd},fontStatus:document.fonts.status,loadedFaces:[...document.fonts].filter(f=>f.status==='loaded').map(f=>({family:f.family,weight:f.weight})),resource,hero:{source:img.currentSrc,decoded:img.complete&&img.naturalWidth>0,transform:getComputedStyle(hero).transform,rect:{width:hero.getBoundingClientRect().width,height:hero.getBoundingClientRect().height}},documentWidth:document.documentElement.scrollWidth};
      });
      // Verify the intervention and the hero, rather than infer from scores alone.
      assert(data.hero.decoded,'Hero did not decode within observation window');
      assert.equal(data.documentWidth,width,'Unexpected horizontal overflow');
      if(condition==='hero-scale-disabled')assert.equal(data.hero.transform,'none');
      if(condition==='fonts-blocked')assert.equal(requests.filter(x=>x.status>=200&&x.status<300).length,0);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const {root}=await cdp.send('DOM.getDocument');
      const usedFonts={};
      for(const selector of ['#hero-title','.hero-japanese','.hero-copy']){
        const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
        assert(nodeId);
        usedFonts[selector]=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
      }
      const row={order,width,condition,position:report.length+1,browser:browser.version(),cpuRate:width===390?4:1,observedUntil:data.observedUntil,lcp:data.lcp.at(-1)?.time??null,lcpElement:data.lcp.at(-1)?.element??null,fcp:data.paint.find(x=>x.name==='first-contentful-paint')?.time??null,longTaskCount:data.tasks.length,blockingProxy:data.tasks.reduce((s,x)=>s+Math.max(0,x.duration-50),0),layoutMs:1000*(perf.LayoutDuration??0),recalcMs:1000*(perf.RecalcStyleDuration??0),scriptMs:1000*(perf.ScriptDuration??0),clsSum:data.shifts.reduce((s,x)=>s+x.value,0),fontResponses:requests.length,fontFailures:failures.length,loadedFaces:data.loadedFaces.length,fontStatus:data.fontStatus,usedFonts,hero:data.hero};
      const stem=width+'-'+condition;
      await writeFile(dir+'/'+stem+'.json',JSON.stringify({row,requests,failures,data,perf},null,2));
      await page.screenshot({path:dir+'/'+stem+'.png',animations:'disabled'});
      report.push(row);
      console.log('HERO_FONT_DIAGNOSTIC '+JSON.stringify(row));
    }finally{await browser.close()}
  }
}
assert.equal(report.length,6);
await writeFile(dir+'/summary.json',JSON.stringify(report,null,2));
const publicReceipt={};
for(const path of ['index.html','style.min.css']){
  try{
    const res=await fetch('https://celticmusic-nagoya.github.io/glendalough/'+(path==='index.html'?'':path),{signal:AbortSignal.timeout(20000),cache:'no-store'});
    const remote=Buffer.from(await res.arrayBuffer()),local=await readFile(path);
    const hash=x=>createHash('sha256').update(x).digest('hex');
    publicReceipt[path]={status:res.status,match:remote.equals(local),remoteSha256:hash(remote),localSha256:hash(local)};
  }catch(e){publicReceipt[path]={error:String(e)}}
}
await writeFile(dir+'/public-delivery.json',JSON.stringify(publicReceipt,null,2));
console.log('PUBLIC_DELIVERY '+JSON.stringify(publicReceipt));
