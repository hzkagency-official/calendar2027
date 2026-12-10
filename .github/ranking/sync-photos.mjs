import {createHash} from 'node:crypto';
import {officialPhoto} from './profile-photo.mjs';
import {syncPresence} from './presence.mjs';

const origin='https://calendar2027.hazukiagency-info.chatgpt.site';
const secret=process.env.PROFILE_WRITE_KEY;
if(!secret)throw Error('Missing profile writer');
const headers={authorization:'Bearer '+secret};
const response=await fetch(origin+'/api/profile-targets',{headers,redirect:'error',signal:AbortSignal.timeout(20000)});
if(!response.ok)throw Error('Cannot read profile targets: HTTP '+response.status);
const targets=await response.json();
try { await syncPresence(origin, headers, targets); }
catch (error) { console.error(error.message); process.exitCode = 1; }
let refreshed=0, unchanged=0, failures=0;
async function update(member){
  const observed=Date.now();
  const {bytes,mime}=await officialPhoto(member,member.sourceId);
  const hash=createHash('sha256').update(bytes).digest('hex');
  if(hash===member.hash){unchanged++;return;}
  const url=origin+'/profile-photo/'+encodeURIComponent(member.id);
  const res=await fetch(url,{method:'PUT',headers:{...headers,'content-type':mime,'x-photo-sha256':hash,
    'x-photo-observed':String(observed),'x-profile-id':member.sourceId},body:bytes,redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw Error('Photo publish HTTP '+res.status);
  refreshed++;
}
for(let i=0;i<targets.length;i+=3){
  const results=await Promise.allSettled(targets.slice(i,i+3).map(update));
  for(const [j,r] of results.entries())if(r.status==='rejected'){console.error('Profile update unavailable:',targets[i+j].id);failures++;}
}
console.log(JSON.stringify({checked:targets.length,refreshed,unchanged,failures}));
if(failures)process.exitCode=1;
