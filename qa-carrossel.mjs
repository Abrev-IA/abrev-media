import {login,listApprovedArts,downloadArt} from './art_runner.mjs';
import {writeFile} from 'node:fs/promises';
const base='https://abrev-cockpit.administradorabrev.workers.dev/api/workflows';
const cookie=await login();
const read=async id=>{const r=await fetch(base+'/'+id,{headers:{cookie}});if(!r.ok)throw Error('consulta '+r.status);return r.json()};
const original=await read('53658915-4dac-4bbe-af11-d7634b2638e6');
if(original.run.fileName)throw Error('Briefing usa um anexo que precisa ser preservado.');
const form=new FormData();form.set('flowKey','conteudo');form.set('payload',JSON.stringify(original.run.payload));
const created=await fetch(base,{method:'POST',headers:{cookie},body:form});const data=await created.json();
if(!created.ok)throw Error(JSON.stringify({error:data.error,questions:data.questions}));
const id=data.run.id;console.log('Protocolo: '+id);
const start=await fetch(base+'/'+id,{method:'PATCH',headers:{cookie,'content-type':'application/json',accept:'application/x-ndjson'},body:JSON.stringify({action:'start'})});
await start.text();
const detail=await read(id);
console.log('Estado: '+detail.run.status);
for(const e of detail.events.slice(-5))console.log(e.eventType+' '+e.detail.slice(0,280));
const arts=await listApprovedArts(cookie,id);if(!arts.length)throw Error('PNG aprovado ausente');
if(arts.length!==3)throw Error('Quantidade de páginas: '+arts.length);
for(const a of arts){
 const b=a.meta.brand;if(!b||!a.meta.approved||!a.meta.logoProvenance)throw Error('Comprovante incompleto');
 const dark=b.photoVeil||['navy','teal'].includes(b.background);
 if(b.variant!==(dark?'branco':'colorido')||a.meta.logoProvenance.fileId!==b.fileId)throw Error('Variante incorreta');
 console.log('PAGINA '+JSON.stringify({pagina:a.title,tema:b.background,veu:b.photoVeil,logo:b.variant,id:a.artifactId}));
 await downloadArt(cookie,id,a.artifactId,a.artifactId+'.png');
}
