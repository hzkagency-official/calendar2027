import {readFile, appendFile} from 'node:fs/promises';
import {planContainers, loadContainer, validateCoverage} from './official17.mjs';
import {request} from './request.mjs';
const event=JSON.parse(await readFile(new URL('./event.json',import.meta.url),'utf8'));
const begin=Date.parse(event.start), stop=Date.parse(event.end)+1000, now=Date.now();
const send=(body,route='final17')=>request(event.site+'/api/'+route,{method:'POST',
  headers:{'content-type':'application/json',authorization:'Bearer '+process.env.FINAL17_RECEIPT_KEY},body:JSON.stringify(body)});
const result=async status=>{
  console.log('Final check:',status);
  if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,'phase='+status+'\n');
};
async function main(){
  if(now<begin){await result('upcoming');return}
  const ranking=await request(event.site+'/ranking.json',{cache:'no-store'});
  if(!ranking.ok)throw Error('Ranking unavailable: '+ranking.status);
  const snapshot=await ranking.json();if(snapshot.event.key!==event.key)throw Error('Different event');
  if(snapshot.phase==='final'){await result('final');return}
  const dateForPlan=now<stop?now:stop-1;
  const project=new URL(event.official).pathname.split('/')[1];
  const url='https://webcdn.17app.co/campaign/projects/'+project+'/references.json';
  const refs=await request(url,{cache:'no-store'}).catch(()=>null);
  let days;
  if(refs?.ok){
    days=planContainers(event,await refs.json(),dateForPlan);
  } else {
    // A closed event requires a fresh official date mapping before settlement.
    if(now>=stop || (refs && ![408,500,502,503,504].includes(refs.status)))throw Error('Official calendar unavailable');
    const saved=JSON.parse(await readFile(new URL('./dates.json',import.meta.url),'utf8'));
    if(saved.event!==event.key || saved.source!==url)throw Error('Wrong cached calendar');
    days=saved.dates.filter(d=>d.start<=dateForPlan);
    validateCoverage(event,days,dateForPlan);
    console.log('Official calendar unavailable; using verified dates to read fresh scores');
  }
  const receipt=[];
  for(const day of days){
    const rows=await loadContainer(day.id,async url=>{
      const response=await request(url,{cache:'no-store'});
      if(!response.ok)throw Error('Official daily read failed: HTTP '+response.status);
      return response.json();
    });
    if(!rows.length && day.start+86400000<=now)throw Error('Empty closed daily container');
    receipt.push({...day,end:day.start+86400000,rows});
  }
  console.log('Official daily containers read:',days.length);
  if(now<stop){
    if(Date.now()>=stop){await result('checking');return}
    const update=await send({event:event.key,observedAt:new Date().toISOString(),days:receipt},'daily17');
    if(!update.ok)throw Error('Daily update failed: HTTP '+update.status);
    if(process.env.GITHUB_EVENT_NAME==='workflow_dispatch' && (await send({})).status!==425)throw Error('Final-only preflight failed');
    await result('live');return;
  }
  if(receipt.length!==(stop-begin)/86400000)throw Error('Missing closed day');
  const res=await send({event:event.key,observedAt:new Date().toISOString(),days:receipt});
  if(!res.ok)throw Error('Final verification unavailable: HTTP '+res.status);
  const phase=await res.text();
  if(!['final','checking'].includes(phase))throw Error('Unknown status');
  if(phase==='final'){
    const verified=await fetch(event.site+'/ranking.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    const data=await verified.json();
    if(!verified.ok||data.phase!=='final'||data.event.key!==event.key)throw Error('Final readback pending');
  }
  await result(phase);
}
await main();
