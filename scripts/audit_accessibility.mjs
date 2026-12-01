import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
const require=createRequire(import.meta.url);
const axePath=require.resolve('axe-core/axe.min.js');
const base=process.env.AUDIT_URL || 'http://127.0.0.1:8765/glendalough/';
const pages=['','en/','events/christmas-2026-24.html','events/christmas-2026-25.html'];
await mkdir('audit',{recursive:true});
const browser=await chromium.launch();
const summary=[];
try {
  if(process.env.AUDIT_URL===undefined) {
// Check the real published artist site before linking to it.
{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  try {
    const page=await context.newPage();
    const response=await page.goto('https://celticmusic-nagoya.github.io/yuki-vael/',{waitUntil:'domcontentloaded',timeout:45000});
    if(!response?.ok()) throw Error('Yuki Vael live page unavailable');
    const catalog=await page.locator('#catalog').evaluate(e=>JSON.parse(e.textContent));
    if(catalog.length<7 || !catalog.every(t=>t.credit==='by Yuki Vael')) throw Error('Artist catalog incomplete');
    for(const t of catalog){
      const u=new URL(t.file,page.url());
      if(u.origin!==new URL(page.url()).origin) throw Error('Unexpected media origin');
      const res=await context.request.get(u.href,{timeout:45000});
      if(!res.ok()) throw Error('Media unavailable: '+t.id);
      const bytes=await res.body();
      const {createHash}=await import('node:crypto');
      if(bytes.length!==t.bytes || createHash('sha256').update(bytes).digest('hex')!==t.sha256) throw Error('Media integrity mismatch: '+t.id);
      await res.dispose();
    }
    // Verify the reciprocal destinations against the real published artist page.
    for(const site of ['glendalough','banna-beag']){
      const expected='https://celticmusic-nagoya.github.io/'+site+'/';
      if(await page.locator('a[href="'+expected+'"]').count()<1) throw Error('Artist outbound link missing: '+site);
    }
    const related=await context.newPage();
    try{
      const bb=await related.goto('https://celticmusic-nagoya.github.io/banna-beag/',{waitUntil:'domcontentloaded',timeout:45000});
      if(!bb?.ok()||await related.locator('footer a[href="https://celticmusic-nagoya.github.io/yuki-vael/"]').count()!==1) throw Error('Published Banna Beag reciprocal link missing');
      console.log('BANNA_BEAG_LIVE_RECIPROCAL_PASS');
    }finally{await related.close();}
    await page.locator('#featured-play').click();
    await page.waitForFunction(()=>{const a=document.querySelector('#audio');return a&&!a.paused&&a.currentTime>0.1&&a.readyState>=2},{},{timeout:20000});
    await page.locator('#audio').evaluate(a=>a.pause());
    console.log('YUKI_VAEL_LIVE_SMOKE_PASS tracks='+catalog.length+' playback=PASS');
  } finally {await context.close();}
}

  }
  for(const width of [390,1440]){
    for(const path of pages){
      const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
      const response=await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded'});
      if(!response?.ok()) throw Error('Page unavailable: '+path);
      if(path===''||path==='en/') {
        const selector=(path===''?'footer ':'')+'a[href="https://celticmusic-nagoya.github.io/yuki-vael/"]';
        if(await page.locator(selector).count()!==1) throw Error('Local reciprocal link missing: '+path);
      }
      await page.evaluate(async()=>{await document.fonts.ready;for(const i of document.images)i.loading='eager';await Promise.allSettled([...document.images].map(i=>i.decode()));});
      await page.addScriptTag({path:axePath});
      const key=(path||'home').replace(/[^a-z0-9-]/gi,'-')+'-'+width;
      const scan=async state=>{
        const result=await page.evaluate(async()=>window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
        const data={key,state,url:page.url(),version:result.testEngine.version,passes:result.passes.length,incomplete:result.incomplete.map(r=>({id:r.id,description:r.description,nodes:r.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),violations:result.violations.map(r=>({id:r.id,impact:r.impact,help:r.help,nodes:r.nodes.map(n=>({target:n.target,html:n.html,summary:n.failureSummary}))}))};
        summary.push({key,state,passes:data.passes,violations:data.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.length})),incomplete:data.incomplete.map(v=>({id:v.id,nodes:v.nodes.length}))});
        if(!path){
          const contrast=result.incomplete.find(r=>r.id==='color-contrast');
          const sections=await page.evaluate(targets=>{
            const grouped={};
            for(const target of targets){
              let el=null;
              try{if(target.length===1&&typeof target[0]==='string')el=document.querySelector(target[0])}catch{}
              const section=el?.closest('section[id]')?.id||'outside-sections';
              (grouped[section]??=[]).push({target:target.join(' '),text:el?.textContent.trim().slice(0,72)||''});
            }
            return grouped;
          },contrast?.nodes.map(n=>n.target)||[]);
          console.log('AXE_INCOMPLETE_BY_SECTION '+JSON.stringify({key,state,counts:Object.fromEntries(Object.entries(sections).map(([id,n])=>[id,n.length])),booking:[...(sections.performance||[]),...(sections.works||[])]}));
          await writeFile('audit/contrast-sections-'+key+'-'+state+'.json',JSON.stringify(sections,null,2));
        }
        await writeFile('audit/axe-'+key+'-'+state+'.json',JSON.stringify(data,null,2));
      };
      await scan('default');
      if(!path && width===390){
        await page.locator('#menuButton').click();
        await scan('menu-open');
        await page.keyboard.press('Escape');
      }
      await page.close();
    }
  }
} finally {await browser.close();}
await writeFile('audit/axe-summary.json',JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary));
