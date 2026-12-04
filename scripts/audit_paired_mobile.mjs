import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const rows=[];
const metrics=['first-contentful-paint','largest-contentful-paint','total-blocking-time','cumulative-layout-shift','speed-index'];
for(let pair=1;pair<=6;pair++)for(const side of ['base','head']){
  const l=JSON.parse(await readFile('paired-audit/'+pair+'-'+side+'.json','utf8'));
  assert(!l.runtimeError,JSON.stringify(l.runtimeError));
  const values=Object.fromEntries(metrics.map(k=>[k,l.audits[k]?.numericValue]));
  assert(Object.values(values).every(Number.isFinite));
  const breakdown=Object.fromEntries((l.audits['mainthread-work-breakdown']?.details?.items||[]).map(x=>[x.group,x.duration]));
  const longTasks=(l.audits['long-tasks']?.details?.items||[]).map(({url,startTime,duration})=>({url,startTime,duration}));
  const forcedReflow=l.audits['forced-reflow-insight']?.details??null;
  const lcp=l.audits['lcp-breakdown-insight']?.details??null;
  rows.push({pair,side,position:(pair%2===1?side==='base':side==='head')?1:2,score:Math.round(l.categories.performance.score*100),metrics:values,breakdown,longTasks,forcedReflow,lcp});
}
const median=a=>{const s=[...a].sort((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2};
const summary={};
for(const side of ['base','head']){
  const r=rows.filter(x=>x.side===side);
  summary[side]={scores:r.map(x=>x.score),medianScore:median(r.map(x=>x.score)),minimumScore:Math.min(...r.map(x=>x.score)),medianMetrics:Object.fromEntries(metrics.map(k=>[k,median(r.map(x=>x.metrics[k]))])),medianLayout:median(r.map(x=>x.breakdown.styleLayout??0)),maxTBT:Math.max(...r.map(x=>x.metrics['total-blocking-time']))};
}
const deltas=Array.from({length:6},(_,i)=>{const a=rows[i*2],b=rows[i*2+1];return {pair:i+1,score:b.score-a.score,lcp:b.metrics['largest-contentful-paint']-a.metrics['largest-contentful-paint'],tbt:b.metrics['total-blocking-time']-a.metrics['total-blocking-time'],layout:(b.breakdown.styleLayout??0)-(a.breakdown.styleLayout??0)}});
const orderEffect={};for(const position of [1,2]){const r=rows.filter(x=>x.position===position);orderEffect[position]={medianScore:median(r.map(x=>x.score)),medianTBT:median(r.map(x=>x.metrics['total-blocking-time']))}}
// Lighthouse trace breakdown and simulated metrics are different measurement domains.
const lcpPhases={};
for(const side of ['base','head']){
  const entries=rows.filter(x=>x.side===side).map(x=>Object.fromEntries((x.lcp?.items?.find(i=>i.type==='table')?.items??[]).filter(i=>Number.isFinite(i.duration)).map(i=>[i.subpart,i.duration])));
  const keys=[...new Set(entries.flatMap(Object.keys))];
  lcpPhases[side]=Object.fromEntries(keys.map(k=>[k,{count:entries.filter(x=>Number.isFinite(x[k])).length,median:median(entries.filter(x=>Number.isFinite(x[k])).map(x=>x[k]))}]));
}
const report={summary,deltas,orderEffect,lcpPhases};
await writeFile('paired-audit/summary.json',JSON.stringify(report,null,2));
await writeFile('paired-audit/diagnostics.json',JSON.stringify(rows,null,2));
console.log('PAIRED_MOBILE '+JSON.stringify(report));
for(const x of rows)console.log('PAIR_DIAGNOSTICS '+JSON.stringify({pair:x.pair,side:x.side,position:x.position,score:x.score,tbt:x.metrics['total-blocking-time'],layout:x.breakdown.styleLayout,longTasks:x.longTasks.slice(0,5)}));
