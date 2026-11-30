import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';

const url='http://127.0.0.1:8765/glendalough/';
const browser=await chromium.launch();
try{
 for(const width of [390,1440]){
  const height=900,dir='visual-audit/'+width;
  await mkdir(dir,{recursive:true});
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'});
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});
  assert(response?.ok());
  await page.evaluate(async()=>{
   await document.fonts.ready;
   for(const i of document.images)i.loading='eager';
   await Promise.all([...document.images].map(i=>i.decode()));
  });
  await page.screenshot({path:dir+'/hero-viewport.png',animations:'disabled'});
  const cta=page.locator('#works .works-next a[href="#contact"]');
  await cta.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const hit=await cta.evaluate(e=>{const r=e.getBoundingClientRect();return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),color:getComputedStyle(e).color}});
  assert(hit.hit&&hit.rect.height>=44);
  await page.screenshot({path:dir+'/booking-viewport.png',animations:'disabled'});
  // The reconstructed editorial overview excludes the fixed navigation only.
  // Save the real unmodified hero and booking viewports separately above.
  await page.addStyleTag({content:'html{scroll-behavior:auto!important;overflow-anchor:none!important}.header,.skip-link{visibility:hidden!important}'});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  const geometry=await page.evaluate(()=>{
   const rect=e=>{const b=e.getBoundingClientRect();return {top:b.top+scrollY,bottom:b.bottom+scrollY,left:b.left,right:b.right}};
   return {height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth,sections:[...document.querySelectorAll('main>section[id],footer')].map(e=>({id:e.id||'footer',...rect(e)})),cta:rect(document.querySelector('#works .works-next a[href="#contact"]'))};
  });
  assert.equal(geometry.width,width);
  assert.equal(geometry.sections.length,10);
  const tiles=[];
  for(let target=0;target<geometry.height;target+=height){
   const actual=await page.evaluate(async y=>{scrollTo({top:y,behavior:'instant'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return scrollY},target);
   assert(actual<=target&&target-actual<height,'Unexpected scroll position '+actual+' / '+target);
   const file='tile-'+String(tiles.length).padStart(3,'0')+'.png';
   await page.screenshot({path:dir+'/'+file,animations:'disabled'});
   tiles.push({file,target,actual});
  }
  const after=await page.evaluate(()=>({height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth}));
  assert.deepEqual(after,{height:geometry.height,width:geometry.width});
  await writeFile(dir+'/geometry.json',JSON.stringify({width,height,geometry,tiles,hit},null,2));
  console.log('VIEWPORT_CAPTURE '+JSON.stringify({width,documentHeight:geometry.height,tileCount:tiles.length,cta:hit,sections:geometry.sections.map(s=>({id:s.id,height:s.bottom-s.top}))}));
  await page.close();
 }
}finally{await browser.close()}
