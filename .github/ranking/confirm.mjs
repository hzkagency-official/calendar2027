import {readFile, appendFile} from 'node:fs/promises';
import {planContainers, loadContainer} from './official17.mjs';
const event=JSON.parse(await readFile(new URL('./event.json',import.meta.url),'utf8'));
const begin=Date.parse(event.start), stop=Date.parse(event.end)+1000, now=Date.now();
const send=(body)=>fetch(event.site+'/api/final17',{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
  headers:{'content-type':'application/json',authorization:'Bearer '+process.env.FINAL17_RECEIPT_KEY},body:JSON.stringify(body)});
const result=async status=>{
  console.log('Final check:',status);
  if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,'phase='+status+'\n');
};
async function main(){
  if(now<stop && process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'){await result('live');return}
  const ranking=await fetch(event.site+'/ranking.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!ranking.ok)throw Error('Ranking unavailable: '+ranking.status);
  const snapshot=await ranking.json();if(snapshot.event.key!==event.key)throw Error('Different event');
  if(snapshot.phase==='final'){await result('final');return}
  const dateForPlan=now<stop?now:stop-1;
  const project=new URL(event.official).pathname.split('/')[1];
  const refs=await fetch('https://webcdn.17app.co/campaign/projects/'+project+'/references.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!refs.ok)throw Error('Official calendar unavailable: '+refs.status);
  const days=planContainers(event,await refs.json(),dateForPlan).filter(x=>x.start+86400000<=now);
  const receipt=[];
  for(const day of days){
    const rows=await loadContainer(day.id);
    if(!rows.length)throw Error('Empty closed daily container');
    receipt.push({...day,end:day.start+86400000,rows});
  }
  console.log('Closed daily containers read:',days.length);
  if(now<stop){
    const probe=await send({});
    if(probe.status!==425)throw Error('Final-only route preflight: HTTP '+probe.status);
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
