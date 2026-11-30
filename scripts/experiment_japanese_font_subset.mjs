import {chromium} from 'playwright';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='/tmp/font-experiment/glendalough',out='font-experiment',url='http://127.0.0.1:8765/glendalough/';
const original=await readFile('index.html','utf8');
const fontURL='https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@400..700&display=swap';
assert.equal(original.split(fontURL).length,3);
const browser=await chromium.launch();
try{
  // Extract only public static page text and visible input hints. Never send user-entered values.
  const extract=await browser.newPage();
  await extract.route('**/*',route=>route.abort());
  await extract.setContent(original,{waitUntil:'domcontentloaded'});
  const publicText=await extract.evaluate(()=>{
    const copy=document.body.cloneNode(true);
    copy.querySelectorAll('script,style,noscript').forEach(e=>e.remove());
    return copy.textContent+[...copy.querySelectorAll('[placeholder],[aria-label],[alt]')].map(e=>['placeholder','aria-label','alt'].map(a=>e.getAttribute(a)||'').join('')).join('');
  });
  await extract.close();
  const chars=[...new Set([...publicText,...Array.from({length:95},(_,i)=>String.fromCharCode(32+i)),...'メニューを開くメニューを閉じる閉じる ×'])].filter(c=>!(/[\u0000-\u001f\u007f]/.test(c))).sort().join('');
  const subsetURL=fontURL+'&text='+encodeURIComponent(chars);
  const ua=await (async()=>{const p=await browser.newPage();const u=await p.evaluate(()=>navigator.userAgent);await p.close();return u})();
  const response=await fetch(subsetURL,{headers:{'User-Agent':ua},signal:AbortSignal.timeout(30000)});
  assert(response.ok,'Google Fonts subset request failed: '+response.status);
  const remoteCSS=await response.text();
  assert(remoteCSS.includes('Noto Serif JP')&&remoteCSS.includes('@font-face'),'Unexpected subset response');
  const sources=[...new Set([...remoteCSS.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(m=>m[1]))];
  assert(sources.length>0&&sources.length<=4,'Unexpected subset font count '+sources.length);
  await mkdir(root+'/experiment-fonts',{recursive:true});
  let localCSS=remoteCSS;const inventory=[];
  for(const [i,source] of sources.entries()){
    const res=await fetch(source,{signal:AbortSignal.timeout(30000)});
    assert(res.ok);
    const bytes=Buffer.from(await res.arrayBuffer());
    const magic=bytes.subarray(0,4).toString();
    assert.equal(magic,'wOF2','Expected WOFF2');
    const name='subset-'+i+'.woff2';
    await writeFile(root+'/experiment-fonts/'+name,bytes);
    localCSS=localCSS.split(source).join('./'+name);
    inventory.push({bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),source});
  }
  await writeFile(root+'/experiment-fonts/noto.css',localCSS);
  await writeFile(root+'/candidate.html',original.split(fontURL).join('experiment-fonts/noto.css'));
  // A second, safer experimental configuration retains the original full Google Fonts
  // stylesheet, but prefers the static subset only for its known unicode range.
  const ranges=[...chars].map(c=>'U+'+c.codePointAt(0).toString(16).toUpperCase()).join(',');
  const aliasCSS=localCSS.replace(/font-family:\s*['"]?Noto Serif JP['"]?\s*;/g,'font-family: "Noto Serif JP Static";').replace(/@font-face\s*\{/g,'@font-face {\n  unicode-range: '+ranges+';');
  assert(aliasCSS.includes('font-family: "Noto Serif JP Static";'));
  await writeFile(root+'/experiment-fonts/noto-static.css',aliasCSS);
  const fallbackHead='<link rel="stylesheet" href="experiment-fonts/noto-static.css" media="print" onload="this.media=\'all\'"><noscript><link rel="stylesheet" href="experiment-fonts/noto-static.css"></noscript><style>:root{--serif:"Noto Serif JP Static","Noto Serif JP",serif;--editorial:"Cormorant Garamond","Noto Serif JP Static","Noto Serif JP",serif}</style>';
  assert.equal(original.split('</head>').length,2);
  await writeFile(root+'/fallback.html',original.replace('</head>',fallbackHead+'</head>'));
  // Record the exact required characters and downloaded source URLs for the release gate.
  await writeFile(out+'/required-characters.json',JSON.stringify([...chars].map(c=>c.codePointAt(0))));
  await writeFile(out+'/source-css.txt',remoteCSS);
  // Keep only receipts and screenshots as artifacts, not font binaries.
  await writeFile(out+'/subset-receipt.json',JSON.stringify({characters:[...chars].length,urlLength:subsetURL.length,inventory,scope:'Static home page only; arbitrary user-entered glyphs not certified; license/version review needed before production.'},null,2));
  console.log('SUBSET_RECEIPT '+JSON.stringify({characters:[...chars].length,urlLength:subsetURL.length,files:inventory.length,bytes:inventory.reduce((s,x)=>s+x.bytes,0)}));
  const report=[];
  for(const width of [390,1440]){
    const results={};
    for(const variant of width===390?['base','subset']:['subset','base']){
      const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
      const fonts=[];
      page.on('response',r=>{if(/fonts\.(googleapis|gstatic)\.com|experiment-fonts/.test(r.url()))fonts.push({url:r.url(),status:r.status(),type:r.request().resourceType()})});
      const res=await page.goto(url+(variant==='subset'?'candidate.html':''),{waitUntil:'domcontentloaded'});
      assert(res.ok());
      await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.loading!=='lazy').map(i=>i.decode()))});
      const data=await page.evaluate(()=>{
        const selectors=['#hero-title','.hero-japanese','#about .lead','#music .music-card-content','#live .live-event-info','#contact .form-group label','#gallery .section-intro'];
        const nodes=selectors.flatMap(sel=>[...document.querySelectorAll(sel)].map(e=>{const r=e.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(e);return {sel,text:e.textContent.trim(),rect:[r.x,r.y,r.width,r.height],lines:[...range.getClientRects()].map(b=>[b.x,b.y,b.width,b.height])}}));
        return {nodes,height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth,loaded:[...document.fonts].filter(f=>f.status==='loaded').map(f=>({family:f.family,weight:f.weight})),fontStatus:document.fonts.status};
      });
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');await cdp.send('CSS.enable');
      const {root:dom}=await cdp.send('DOM.getDocument');const used={};
      for(const selector of ['#hero-title','.hero-japanese','#about .lead','#contact .form-group label']){
        const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:dom.nodeId,selector});
        assert(nodeId);
        used[selector]=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
      }
      await page.screenshot({path:out+'/'+width+'-'+variant+'-hero.png',animations:'disabled'});
      results[variant]={data,fonts,used};
      await page.close();
    }
    const a=results.base,b=results.subset;
    assert.equal(a.data.nodes.length,b.data.nodes.length);
    assert.equal(a.data.width,width);assert.equal(b.data.width,width);
    const geometry=a.data.nodes.map((n,i)=>{
      const m=b.data.nodes[i];assert.equal(n.text,m.text);assert.equal(n.sel,m.sel);
      const diff=Math.max(...n.rect.map((x,j)=>Math.abs(x-m.rect[j])));
      const lineDiff=n.lines.length===m.lines.length?Math.max(0,...n.lines.flatMap((v,k)=>v.map((x,j)=>Math.abs(x-m.lines[k][j])))):null;
      return {selector:n.sel,rectDiff:diff,lineDiff};
    });
    const summary={width,baseHeight:a.data.height,subsetHeight:b.data.height,baseRequests:a.fonts.length,subsetRequests:b.fonts.length,baseLoaded:a.data.loaded.length,subsetLoaded:b.data.loaded.length,baseFonts:a.used,subsetFonts:b.used,geometryPass:geometry.every(x=>x.rectDiff<=1&&x.lineDiff!==null&&x.lineDiff<=1),maxRectDiff:Math.max(...geometry.map(x=>x.rectDiff)),lineCountChanged:geometry.filter(x=>x.lineDiff===null).length};
    report.push(summary);
    await writeFile(out+'/'+width+'-comparison.json',JSON.stringify({summary,geometry,results},null,2));
    console.log('SUBSET_COMPARISON '+JSON.stringify(summary));
  }
  await writeFile(out+'/summary.json',JSON.stringify(report,null,2));
  // Do not adopt a subset-only font for a free-text form. Test arbitrary characters
  // absent from the static text and compare the actual glyph provider against full Noto.
  const missing=[...'髙﨑齋邊邉龍龜鷹鷲櫻澤濱嶋壽鬱薔薇鯨鶴藍梟藤瀧翠榊彌'].filter(c=>!chars.includes(c)).join('');
  assert([...missing].length>=8,'Insufficient unseen Japanese characters');
  const fallbackReport=[];
  for(const width of [390,1440]){
    const outcomes={};
    for(const variant of width===390?['base','fallback']:['fallback','base']){
      const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
      const responses=[];
      page.on('response',r=>{if(/fonts\.(googleapis|gstatic)\.com|experiment-fonts/.test(r.url()))responses.push({url:r.url(),status:r.status()})});
      await page.addInitScript(()=>{
        const evidence={tasks:[],lcp:[]};window.__fontExperiment=evidence;
        for(const [type,fn] of [['longtask',e=>evidence.tasks.push(e.duration)],['largest-contentful-paint',e=>evidence.lcp.push(e.startTime)]]){
          try{new PerformanceObserver(list=>list.getEntries().forEach(fn)).observe({type,buffered:true})}catch{}
        }
      });
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:width===390?4:1});
      const nav=await page.goto(url+(variant==='fallback'?'fallback.html':''),{waitUntil:'domcontentloaded'});
      assert(nav.ok());
      await page.waitForFunction(()=>[...document.querySelectorAll('link[rel=stylesheet]')].every(l=>l.media!=='print'),{},{timeout:20000});
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>setTimeout(r,Math.max(0,6500-performance.now())))});
      const before=await page.evaluate(()=>({height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth,fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family),observed:performance.now(),performance:window.__fontExperiment,staticNodes:[...document.querySelectorAll('#hero-title,.hero-japanese,#about .lead,#music .music-card-content,#contact label')].map(e=>{const r=e.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(e);return {text:e.textContent,rect:[r.x,r.y,r.width,r.height],lines:[...range.getClientRects()].map(b=>[b.x,b.y,b.width,b.height])}})}));
      const metrics=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
      const initialRequests=responses.length;
      assert.equal(before.width,width);
      if(variant==='fallback')assert(before.fonts.some(f=>f.includes('Noto Serif JP Static')),'Static alias was not loaded');
      // Fill only dummy values; do not dispatch any submit event or network request to Formspree.
      await page.locator('#name').fill(missing.slice(0,4));
      await page.locator('#email').fill('qa@example.invalid');
      await page.locator('#event-type').selectOption('other');
      await page.locator('#message').fill(missing);
      await page.evaluate(async text=>{
        const textarea=document.querySelector('#message'),cs=getComputedStyle(textarea);
        const probe=document.createElement('span');
        probe.id='font-fallback-probe';
        probe.textContent=text;
        probe.style.cssText='position:absolute;left:0;top:0;opacity:0;pointer-events:none;white-space:nowrap';
        for(const p of ['fontFamily','fontWeight','fontSize','fontStyle'])probe.style[p]=cs[p];
        document.body.append(probe);
        await document.fonts.ready;
      },missing);
      await cdp.send('DOM.enable');await cdp.send('CSS.enable');
      const {root:dom}=await cdp.send('DOM.getDocument');
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:dom.nodeId,selector:'#font-fallback-probe'});
      const used=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
      const form=await page.evaluate(()=>({valid:document.querySelector('#contact form').checkValidity(),message:document.querySelector('#message').value,font:getComputedStyle(document.querySelector('#message')).fontFamily}));
      assert(form.valid&&form.message===missing);
      assert(used.length>0,'No glyph evidence');
      await page.locator('#message').scrollIntoViewIfNeeded();
      await page.screenshot({path:out+'/'+width+'-'+variant+'-input.png',animations:'disabled'});
      outcomes[variant]={before,initialRequests,afterRequests:responses.length,used,form,layoutMs:metrics.LayoutDuration*1000,recalcMs:metrics.RecalcStyleDuration*1000};
      await page.close();
    }
    const a=outcomes.base,b=outcomes.fallback;
    const sameGeometry=JSON.stringify(a.before.staticNodes)===JSON.stringify(b.before.staticNodes);
    const sameGlyphProvider=JSON.stringify(a.used)===JSON.stringify(b.used);
    const result={width,unseenCharacters:[...missing].length,initialRequests:[a.initialRequests,b.initialRequests],requestsAfterInput:[a.afterRequests,b.afterRequests],height:[a.before.height,b.before.height],sameGeometry,sameGlyphProvider,usedFonts:[a.used,b.used],layoutMs:[a.layoutMs,b.layoutMs],recalcMs:[a.recalcMs,b.recalcMs],observedLCP:[a.before.performance.lcp.at(-1)??null,b.before.performance.lcp.at(-1)??null],blockingProxy:[a,b].map(x=>x.before.performance.tasks.reduce((s,t)=>s+Math.max(0,t-50),0)),formValid:[a.form.valid,b.form.valid]};
    fallbackReport.push(result);
    await writeFile(out+'/'+width+'-safe-fallback.json',JSON.stringify({result,outcomes},null,2));
    console.log('SAFE_FALLBACK '+JSON.stringify(result));
  }
  await writeFile(out+'/safe-fallback-summary.json',JSON.stringify(fallbackReport,null,2));

}finally{await browser.close()}
