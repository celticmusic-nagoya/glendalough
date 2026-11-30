import {chromium} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const source=await readFile('index.html','utf8');
const base=await readFile('baseline/index.html','utf8');
const block=source.match(/  <!-- Static-page Japanese subset\.[\s\S]*?<\/style>/);
assert(block);
assert.equal(source.replace('\n'+block[0],''),base,'Unrelated HTML changed');
const fontURL=block[0].match(/src:url\("(https:\/\/fonts\.gstatic\.com\/[^"]+)"\)/)?.[1];
assert(fontURL);
const response=await fetch(fontURL,{signal:AbortSignal.timeout(30000)});
assert(response.ok);
const bytes=Buffer.from(await response.arrayBuffer());
assert.equal(bytes.length,189124);
assert.equal(createHash('sha256').update(bytes).digest('hex'),'32ecd9f4245d06f4e1697ad4c027a0f9896f2f4ee592aa75c37b12783b2f3710');
const report=[];
for(const width of [390,1440]){
  const results={};
  for(const variant of width===390?['base','candidate','blocked']:['blocked','candidate','base']){
    const browser=await chromium.launch();
    try{
      const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
      const responses=[],failures=[];
      const fontRequest=u=>/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);
      page.on('response',r=>{if(fontRequest(r.url()))responses.push({url:r.url(),status:r.status(),type:r.request().resourceType()})});
      page.on('requestfailed',r=>{if(fontRequest(r.url()))failures.push({url:r.url(),error:r.failure()?.errorText})});
      if(variant==='blocked')await page.route(fontURL,route=>route.abort('blockedbyclient'));
      const url='http://127.0.0.1:'+(variant==='base'?8765:8766)+'/glendalough/';
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>[...document.querySelectorAll('link[rel=stylesheet]')].every(l=>l.media!=='print'),{},{timeout:30000});
      await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.loading!=='lazy').map(i=>i.decode()))});
      const state=await page.evaluate(()=>{
        const selectors=['#hero-title','.hero-japanese','#about .lead','#music .music-card-content','#live .live-event-info','#contact .form-group label'];
        return {width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,fonts:[...document.fonts].map(f=>({family:f.family,status:f.status})),nodes:selectors.flatMap(sel=>[...document.querySelectorAll(sel)].map(e=>{const r=e.getBoundingClientRect(),q=document.createRange();q.selectNodeContents(e);return {text:e.textContent,rect:[r.x,r.y,r.width,r.height],lines:[...q.getClientRects()].map(b=>[b.x,b.y,b.width,b.height])}}))};
      });
      assert.equal(state.width,width);
      const alias=state.fonts.filter(f=>f.family.includes('Noto Serif JP Static'));
      if(variant==='candidate')assert(alias.some(f=>f.status==='loaded'),'Alias did not load');
      if(variant==='blocked')assert(alias.some(f=>f.status==='error')&&failures.some(f=>f.url===fontURL),'Forced failure was not exercised');
      const initialRequests=responses.length;
      await page.screenshot({path:'font-candidate/'+width+'-'+variant+'-hero.png',animations:'disabled'});
      const rare='髙﨑齋邊邉龍龜鷹鷲櫻澤濱嶋壽鬱薔薇鯨鶴藍梟藤瀧翠榊彌';
      await page.locator('#name').fill(rare.slice(0,4));
      await page.locator('#email').fill('qa@example.invalid');
      await page.locator('#event-type').selectOption('other');
      await page.locator('#message').fill(rare);
      await page.evaluate(async text=>{const field=document.querySelector('#message'),s=getComputedStyle(field),e=document.createElement('span');e.id='qa-font-probe';e.textContent=text;e.style.cssText='position:absolute;opacity:0;white-space:nowrap;pointer-events:none';for(const p of ['fontFamily','fontWeight','fontStyle','fontSize'])e.style[p]=s[p];document.body.append(e);await document.fonts.ready},rare);
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');await cdp.send('CSS.enable');
      const {root}=await cdp.send('DOM.getDocument');
      const used={};
      for(const selector of ['.hero-japanese','#about .lead','#qa-font-probe']){
        const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
        used[selector]=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
        assert(used[selector].some(f=>f.isCustomFont&&f.familyName.includes('Noto Serif JP')),'Japanese fallback absent '+selector);
      }
      assert(await page.locator('#contact form').evaluate(f=>f.checkValidity()));
      assert.equal(await page.locator('#message').inputValue(),rare);
      await page.locator('#message').scrollIntoViewIfNeeded();
      await page.screenshot({path:'font-candidate/'+width+'-'+variant+'-input.png',animations:'disabled'});
      results[variant]={state,initialRequests,afterInput:responses.length,used,failures};
    }finally{await browser.close()}
  }
  const a=results.base;
  for(const name of ['candidate','blocked']){
    const b=results[name];
    assert.equal(a.state.nodes.length,b.state.nodes.length);
    let max=0;
    for(let i=0;i<a.state.nodes.length;i++){
      const x=a.state.nodes[i],y=b.state.nodes[i];
      assert.equal(x.text,y.text);
      assert.equal(x.lines.length,y.lines.length,'Line count mismatch');
      max=Math.max(max,...x.rect.map((v,k)=>Math.abs(v-y.rect[k])),...x.lines.flatMap((line,j)=>line.map((v,k)=>Math.abs(v-y.lines[j][k]))));
    }
    assert(max<=1,'Static typography difference '+max);
    assert(Math.abs(a.state.height-b.state.height)<=1,'Page height differs');
    if(name==='candidate')assert(b.initialRequests<=a.initialRequests-20,'Font fanout did not decrease');
    const result={width,variant:name,requests:[a.initialRequests,b.initialRequests],afterInput:[a.afterInput,b.afterInput],maxGeometryDiff:max,height:[a.state.height,b.state.height],usedFonts:b.used,formValid:true,forcedFailure:name==='blocked'};
    console.log('PRODUCTION_FONT '+JSON.stringify(result));
    report.push(result);
  }
  await writeFile('font-candidate/'+width+'-raw.json',JSON.stringify(results,null,2));
}
await writeFile('font-candidate/summary.json',JSON.stringify(report,null,2));
