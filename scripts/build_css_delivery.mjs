import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
function compactCSS(css) {
  let result='', pending=false, quote='';
  for(let i=0;i<css.length;i++){
    const ch=css[i], next=css[i+1];
    if(quote){
      result+=ch;
      if(ch==='\\' && next!==undefined) result+=css[++i];
      else if(ch===quote) quote='';
      continue;
    }
    if(ch==='/' && next==='*'){
      const end=css.indexOf('*/',i+2);
      if(end<0) throw Error('Unclosed CSS comment');
      const before=css.slice(css.lastIndexOf('\n',i)+1,i);
      const after=css.slice(end+2,css.indexOf('\n',end+2)<0?css.length:css.indexOf('\n',end+2));
      if(before.trim()||after.trim()) throw Error('Inline comment: review source before building');
      i=end+1;pending=true;continue;
    }
    if(ch==='\\') throw Error('Unquoted escape: review source before building');
    if(/\s/.test(ch)){pending=true;continue;}
    if(pending && result && !/[{};]/.test(ch) && !/[{};]/.test(result.at(-1))) result+=' ';
    pending=false;
    result+=ch;
    if(ch==='"'||ch==="'") quote=ch;
  }
  if(quote) throw Error('Unclosed string');
  return result+'\n';
}
const source=await readFile('style.css','utf8');
const generated=compactCSS(source);
if(process.argv.includes('--write')) await writeFile('style.min.css',generated);
else if(await readFile('style.min.css','utf8')!==generated) throw Error('Stale CSS delivery file: run node scripts/build_css_delivery.mjs --write');
const hash=x=>createHash('sha256').update(x).digest('hex');
console.log('CSS_DELIVERY '+JSON.stringify({sourceBytes:Buffer.byteLength(source),deliveryBytes:Buffer.byteLength(generated),sourceSHA256:hash(source),deliverySHA256:hash(generated)}));
export {compactCSS};
