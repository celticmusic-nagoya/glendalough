import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';

const url='http://127.0.0.1:8765/glendalough/';
const browser=await chromium.launch();
const failures=[];
try{
 // Check direct links before the eager QA walk.
 for(const width of [320,390,600]){
  for(const id of ['about','music','music-video','live','performance','works','gallery','contact']){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   try{
    const response=await page.goto(url+'#'+id,{waitUntil:'load'});
    assert(response?.ok());
    await page.evaluate(()=>document.fonts.ready);
    // Observe the settled fragment position, without test-driven re-scrolling.
    await page.evaluate(async id=>{
      await document.querySelector('.hero-background img').decode();
      const target=document.getElementById(id);
      let previous='',stable=0;
      for(let i=0;i<90;i++){
        await new Promise(r=>requestAnimationFrame(r));
        const key=[Math.round(target.getBoundingClientRect().top*10),Math.round(scrollY*10),document.documentElement.scrollHeight].join(':');
        stable=key===previous?stable+1:0;previous=key;
        if(stable>=5)return;
      }
      throw Error('Fragment position did not settle: '+id);
    },id);
    const report=await page.evaluate(id=>{
     const target=document.getElementById(id),header=document.querySelector('.header');
     if(!target)throw Error('Missing target '+id);
     const rect=target.getBoundingClientRect(),head=header.getBoundingClientRect();
     return {id,width:innerWidth,top:rect.top,bottom:rect.bottom,headerBottom:head.bottom,scrollY,documentHeight:document.documentElement.scrollHeight,overflow:document.documentElement.scrollWidth-innerWidth};
    },id);
    console.log('COLD_DEEP_LINK '+JSON.stringify(report));
    if(!(report.overflow<=0&&report.top>=report.headerBottom-2&&report.top<450&&report.bottom>report.headerBottom))failures.push('Cold deep link displaced: '+JSON.stringify(report));
   }finally{await page.close()}
  }
 }
 // Rendered-background contrast: sample the actual photograph/gradient under text.
 // Range rectangles bound glyph positions; the minimum over every pixel is a conservative
 // bound, not an exact glyph-mask test. Keep text shadows out of the bound.
 for(const width of [320,390,600,768,1280,1440,1920]){
  const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
  try{
   const response=await page.goto(url,{waitUntil:'domcontentloaded'});
   assert(response?.ok());
   await page.evaluate(async()=>{await document.fonts.ready;await document.querySelector('.hero-background img').decode();scrollTo({top:0,behavior:'instant'});});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const selector='.header .nav a,.hero-eyebrow,#hero-title,.hero-copy,.hero-japanese,.hero-actions a,.hero-actions a span,.hero-scroll span';
   const rows=await page.evaluate(selector=>{
    const result=[];
    for(const el of document.querySelectorAll(selector)){
     const style=getComputedStyle(el);
     if(style.visibility!=='visible'||style.display==='none'||!el.getClientRects().length)continue;
     const direct=[...el.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());
     for(const n of direct){
      const range=document.createRange();range.selectNodeContents(n);
      const rects=[...range.getClientRects()].map(r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom})).filter(r=>r.right>r.left&&r.bottom>r.top);
      if(!rects.length)continue;
      let opacity=1;for(let a=el;a;a=a.parentElement)opacity*=Number(getComputedStyle(a).opacity);
      result.push({text:n.textContent.trim(),color:style.color,fontSize:parseFloat(style.fontSize),fontWeight:parseFloat(style.fontWeight),opacity,decorative:!!el.closest('[aria-hidden="true"]'),rects});
     }
    }
    return result;
   },selector);
   assert(rows.length>=7,'Missing hero text');
   await page.screenshot({path:'visual-audit/hero-contrast-'+width+'-original.png',animations:'disabled'});
   const hide=await page.addStyleTag({content:selector.split(',').map(s=>s.trim()).join(',')+'{-webkit-text-fill-color:transparent!important;text-shadow:none!important}'});
   const buffer=await page.screenshot({path:'visual-audit/hero-contrast-'+width+'-background.png',animations:'disabled'});
   await hide.evaluate(el=>el.remove());
   const samples=await page.evaluate(async({rows,encoded})=>{
    const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);
    const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    return rows.map(row=>{
     const m=row.color.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
     if(!m)throw Error('Unsupported foreground '+row.color);
     const fg=m.slice(1,4).map(Number),alpha=(m[4]===undefined?1:Number(m[4]))*row.opacity;
     const threshold=row.fontSize>=24||(row.fontSize>=18.667&&row.fontWeight>=700)?3:4.5;
     let pixels=0,below=0,min=Infinity,minAt=null;
     for(const r of row.rects){
      for(let y=Math.max(0,Math.floor(r.top));y<Math.min(canvas.height,Math.ceil(r.bottom));y++){
       for(let x=Math.max(0,Math.floor(r.left));x<Math.min(canvas.width,Math.ceil(r.right));x++){
        const i=4*(y*canvas.width+x),bg=[data[i],data[i+1],data[i+2]],actual=fg.map((v,j)=>alpha*v+(1-alpha)*bg[j]);
        const a=lum(actual),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        pixels++;if(ratio<threshold)below++;
        if(ratio<min){min=ratio;minAt={x,y,bg}}
       }
      }
     }
     return {...row,threshold,pixels,below,minimum:pixels?min:null,minAt,status:!pixels?'NOT_VISIBLE':below?'REVIEW':'BOUND_PASS'};
    });
   },{rows,encoded:buffer.toString('base64')});
   assert(samples.every(r=>r.pixels>0&&Number.isFinite(r.minimum)),'Unmeasured text rectangle');
   const report={width,method:'Conservative text-range background sampling, device scale 1, default state, no shadows; REVIEW is not a glyph-level WCAG failure.',samples};
   await writeFile('visual-audit/hero-contrast-'+width+'.json',JSON.stringify(report,null,2));
   // Retain full review evidence even when the localized correction fails.
   if(!samples.every(r=>r.status==='BOUND_PASS'))failures.push('Hero text contrast bound below target at '+width+': '+JSON.stringify(samples.filter(r=>r.status!=='BOUND_PASS').map(r=>({text:r.text,minimum:r.minimum,threshold:r.threshold}))));

   console.log('HERO_CONTRAST '+JSON.stringify({width,checked:samples.length,review:samples.filter(r=>r.status==='REVIEW').map(r=>({text:r.text,minimum:r.minimum,threshold:r.threshold,below:r.below,pixels:r.pixels})),minimum:Math.min(...samples.map(r=>r.minimum))}));
  }finally{await page.close()}
 }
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
 await writeFile('visual-audit/acceptance.json',JSON.stringify({failures},null,2));
 assert.equal(failures.length,0,failures.join('\n'));
}finally{await browser.close()}
