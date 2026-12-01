import {login,listApprovedArts,downloadArt} from './art_runner.mjs';
import {writeFile} from 'node:fs/promises';
const base='https://abrev-cockpit.administradorabrev.workers.dev/api/workflows';
const cookie=await login();
const read=async id=>{const r=await fetch(base+'/'+id,{headers:{cookie}});if(!r.ok)throw Error('consulta '+r.status);return r.json()};
const day=process.argv[2],story=day==='01',expected='lima';
const sourceId=story?'c9e333ab-e8af-40da-969b-574cbfdce149':'0b5b2410-c196-4b52-9b2e-172b92bbe3c2';
const original=await read(sourceId);
console.log('ORIGEM',sourceId,original.run.status,original.run.payload[2],original.run.fileName||'sem anexo');
for(const e of original.events.filter(e=>['COPY_PLAN_RETURNED','VISUAL_VERDICT'].includes(e.eventType)).slice(-3))console.log('HISTÓRICO',e.detail.slice(0,220));
original.run.payload[8]=day+'/12/2026';
original.run.payload[2]=story?'Story':'Capa de reel';
const form=new FormData();form.set('flowKey','conteudo');form.set('payload',JSON.stringify(original.run.payload));
if(original.run.fileName){
 const name=original.run.fileName.split(/[\\/]/).pop();
 const index=await fetch('https://raw.githubusercontent.com/Abrev-IA/abrev-media/main/banco_runner/index.json').then(r=>r.json());
 if(index.some(x=>x.arquivo===name&&x.adequada!==false)){
 const res=await fetch('https://raw.githubusercontent.com/Abrev-IA/abrev-media/main/banco_runner/'+encodeURIComponent(name));
 if(!res.ok)throw Error('Foto indisponível');form.set('file',await res.blob(),name);
 }else console.log('Prévia com a seleção de mídia do banco autorizado do cockpit.');
}
const created=await fetch(base,{method:'POST',headers:{cookie},body:form});const data=await created.json();
if(!created.ok)throw Error(JSON.stringify({error:data.error,questions:data.questions}));
const id=data.run.id;console.log('Protocolo: '+id);
const start=await fetch(base+'/'+id,{method:'PATCH',headers:{cookie,'content-type':'application/json',accept:'application/x-ndjson'},body:JSON.stringify({action:'start'})});
await start.text();
const detail=await read(id);
console.log('Estado: '+detail.run.status);
for(const e of detail.events.slice(-5))console.log(e.eventType+' '+e.detail.slice(0,280));
const selection=detail.events.find(e=>e.eventType==='PUBLICATION_BACKGROUND');
if(!selection?.detail.includes('publicação: '+expected+'.'))throw Error('Fundo ausente no protocolo');
console.log(selection.detail);
const arts=await listApprovedArts(cookie,id);if(!arts.length)throw Error('PNG aprovado ausente');
if(arts.length!==1)throw Error('Quantidade de páginas: '+arts.length);
for(const a of arts){
 const b=a.meta.brand;if(!b||!a.meta.approved||!a.meta.logoProvenance)throw Error('Comprovante incompleto');
 if(a.meta.publicationBackground?.date!=='2026-12-'+day||a.meta.publicationBackground?.source!=='campo 8'||b.background!==expected||(story&&b.photoVeil))throw Error('Fundo incorreto');
 const dark=['navy','teal'].includes(b.background);
 if(b.variant!==(dark?'branco':'colorido')||a.meta.logoProvenance.fileId!==b.fileId)throw Error('Variante incorreta');
 console.log('PAGINA '+JSON.stringify({pagina:a.title,tema:b.background,veu:b.photoVeil,logo:b.variant,id:a.artifactId}));
 await downloadArt(cookie,id,a.artifactId,day+'-12.png');
}
