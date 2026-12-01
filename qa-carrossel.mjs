import {login,listApprovedArts,downloadArt} from './art_runner.mjs';
import {writeFile} from 'node:fs/promises';
const base='https://abrev-cockpit.administradorabrev.workers.dev/api/workflows';
const cookie=await login();
const read=async id=>{const r=await fetch(base+'/'+id,{headers:{cookie}});if(!r.ok)throw Error('consulta '+r.status);return r.json()};
for(const id of ['88315cb0-a836-4c4c-8e73-929ace666df3','5f80627e-b307-4ca5-8e52-c45f4a316198','42f7ba81-233d-4c17-9555-21e89048f491','ee96ecb8-13eb-4107-8c97-bef7605e7a2c']){
const {run,events}=await read(id);console.log('DIAG',JSON.stringify({id,created:run.createdAt,choice:run.payload[7],date:run.payload[8],prefix:run.payload[0].slice(0,90),fmt:run.payload[2],events:events.filter(e=>e.eventType==='PUBLICATION_BACKGROUND').map(e=>e.detail),backgrounds:(await listApprovedArts(cookie,id)).map(a=>a.meta.brand.background)}))}
