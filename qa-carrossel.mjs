import {login,listApprovedArts,downloadArt} from './art_runner.mjs';
import {writeFile} from 'node:fs/promises';
const base='https://abrev-cockpit.administradorabrev.workers.dev/api/workflows';
const cookie=await login();
const read=async id=>{const r=await fetch(base+'/'+id,{headers:{cookie}});if(!r.ok)throw Error('consulta '+r.status);return r.json()};
const d=await read('c9e333ab-e8af-40da-969b-574cbfdce149');for(const [k,v] of Object.entries(d.run.payload))console.log('CAMPO',k,String(v).slice(0,4000));