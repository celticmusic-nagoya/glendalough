import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const browser=await chromium.launch();
const url='http://127.0.0.1:8765/glendalough/';
const rows=[];
await mkdir('hero-integration',{recursive:true});
try{
 for(const width of [320,390,600,601,900,901,1440]){
  const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:2,reducedMotion:'reduce'});
  const requests=[];
  page.on('request',r=>{if(/hero2-(mobile|1280|1920)/.test(r.url()))requests.push(r.url())});
  try{
   const res=await page.goto(url,{waitUntil:'load'});
   assert(res?.ok());
   const actual=await page.evaluate(async()=>{
    await document.fonts.ready;
    const img=document.querySelector('.hero-background img');await img.decode();
    const hero=new URL(img.currentSrc).pathname.split('/').at(-1);
    const links=[...document.querySelectorAll('link[rel=preload][as=image]')].filter(e=>matchMedia(e.media).matches).map(e=>new URL(e.href).pathname.split('/').at(-1));
    const timing=performance.getEntriesByName(img.currentSrc).filter(e=>e.entryType==='resource');
    const r=img.getBoundingClientRect();
    return {hero,links,width:img.naturalWidth,height:img.naturalHeight,encoded:timing[0]?.encodedBodySize,resourceEntries:timing.length,rect:{w:r.width,h:r.height},overflow:document.documentElement.scrollWidth-innerWidth};
   });
   const expected=width<=600?'hero2-mobile-q76.webp':width<=900?'hero2-1280.webp':'hero2-1920.webp';
   assert.equal(actual.hero,expected);
   assert.deepEqual(actual.links,[expected]);
   assert.equal(actual.resourceEntries,1);
   assert.equal(requests.length,1,JSON.stringify(requests));
   assert(actual.rect.w>0&&actual.rect.h>0&&actual.overflow<=1);
   if(width<=600){assert.equal(actual.encoded,70390);assert.equal(actual.width,768);assert.equal(actual.height,853)}
   const row={...actual,viewportWidth:width,requests:requests.length};rows.push(row);
   console.log('HERO_INTEGRATION '+JSON.stringify(row));
   if([390,1440].includes(width))await page.screenshot({path:'hero-integration/'+width+'.png',animations:'disabled'});
  }finally{await page.close()}
 }
 await writeFile('hero-integration/report.json',JSON.stringify(rows,null,2));
}finally{await browser.close()}
