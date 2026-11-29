import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {compactCSS} from './build_css_delivery.mjs';
const source=await readFile('style.css','utf8');
const delivery=await readFile('style.min.css','utf8');
const browser=await chromium.launch();
try{
  const page=await browser.newPage();
  const parsed=await page.evaluate(({source,delivery})=>{
    const read=css=>{const sheet=new CSSStyleSheet();sheet.replaceSync(css);return [...sheet.cssRules].map(r=>r.cssText);};
    return {source:read(source),delivery:read(delivery)};
  },{source,delivery});
  assert.equal(parsed.source.length,parsed.delivery.length);
  assert(parsed.source.length>100);
  // Canonical browser serialization preserves quoted strings and parsed declarations.
  // Whitespace-only differences in multiline custom properties are normalized.
  const normalize=rules=>rules.map(r=>compactCSS(r));
  assert.deepEqual(normalize(parsed.source),normalize(parsed.delivery));
  console.log('CSSOM_EQUIVALENCE '+JSON.stringify({topLevelRules:parsed.source.length,match:true}));
} finally {await browser.close();}
