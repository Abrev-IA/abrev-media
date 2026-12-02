import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {login} from './art_runner.mjs';
const base=process.env.COCKPIT_BASE,cookie=await login();
async function api(path,init={}){
 const res=await fetch(base+path,{...init,headers:{cookie,origin:base,...init.headers}});
 const body=await res.text();if(!res.ok)throw Error(path+' '+res.status+' '+body.slice(0,350));
 return body;
}
async function start(id){
 const path='/api/workflows/'+id;
 console.log('Protocolo',id);
 await api(path,{method:'PATCH',headers:{'content-type':'application/json',accept:'application/x-ndjson'},body:JSON.stringify({action:'start'})});
 const data=JSON.parse(await api(path));console.log(data.run.status,data.events.at(-1)?.detail);
 return data;
}
async function pdf(){
 const form=new FormData();form.set('flowKey','biblioteca');form.set('payload',JSON.stringify({0:'Inclusão de material na Biblioteca Técnica',96:'importacao',94:'previa'}));form.set('file',new Blob([await fs.readFile('fonte.pdf')],{type:'application/pdf'}),'fonte.pdf');
 const id=JSON.parse(await api('/api/workflows',{method:'POST',body:form})).run.id;
 const path='/api/workflows/'+id+'/source';
 const pages=new FormData();pages.set('sourceHash',JSON.parse(await api(path)).sourceHash);pages.set('page_1',new Blob([await fs.readFile('fonte.jpg')],{type:'image/jpeg'}),'1.jpg');await api(path,{method:'POST',body:pages});
 const data=await start(id);const artifact=data.artifacts.find(a=>a.artifactType==='LIBRARY_PACKAGE_PREVIEW');
 assert(artifact,'Prévia ausente');const pkg=JSON.parse(artifact.content);assert.equal(data.run.approvalDecision,'APROVADO');assert(!('base64' in pkg.source));assert(!data.artifacts.some(a=>a.artifactType==='DRIVE_CATALOG_EVIDENCE'));
 for(const [name,text] of Object.entries({'Nota.md':pkg.note,'Auditoria.md':pkg.audit,'Pacote.json':JSON.stringify(pkg,null,2)}))await fs.writeFile(name,text);
}
async function pesquisa(){
 const question='qual a taxa de devolução no varejo de moda?';
 const reg=JSON.parse(await api('/api/pesquisas/exploratorias',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({assunto:'varejo de moda',pergunta:question})}));
 const original=JSON.parse(await api('/api/workflows/'+reg.protocolo));
 const form=new FormData();form.set('flowKey','biblioteca');form.set('allowDuplicate','true');form.set('payload',JSON.stringify({...original.run.payload,94:'previa'}));
 const registered=JSON.parse(await api('/api/workflows',{method:'POST',body:form}));
 const data=await start(registered.run.id);assert.equal(data.run.approvalDecision,'APROVADO');
 assert.equal(data.run.payload[94],'previa');assert.equal(data.run.payload[96],'exploratoria');
 const save=JSON.parse(await api('/api/workflows/'+data.run.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'save_research'})}));
 assert.equal(save.receipt.state,'PREVIA_SEM_GRAVACAO');
 const detail=JSON.parse(await api('/api/workflows/'+data.run.id));
 const p=JSON.parse(detail.artifacts.find(a=>a.artifactType==='LIBRARY_PACKAGE_PREVIEW').content);assert.equal(p.kind,'PESQ');assert(!p.source);assert(p.audit);
 console.log('Prévia PESQ conferida',p.noteHash,p.auditHash);const answer=data.artifacts.findLast(a=>a.artifactType==='ENTREGAVEL_OPENAI').content;
 await fs.writeFile('Pesquisa.md',answer);
 const refs=JSON.parse(data.run.payload[4].split('\n').at(-1)).filter(d=>d.trecho).map(d=>({id:d.id,markdown:d.nota,caracteres:d.trecho.length}));
 const opened=new Set(refs.map(x=>x.id));for(const id of answer.match(/\b(?:BIB|PESQ)_\d+\b/g)||[])assert(opened.has(id),'ID sem leitura: '+id);
 await fs.writeFile('Fontes.json',JSON.stringify(refs,null,2));console.log(JSON.stringify(refs),answer.slice(0,1500));
}
async function capabilities(){const result=JSON.parse(await api('/api/integrations/drive/library'));console.log('Gravador oficial',JSON.stringify(result));assert.equal(result.protocolVersion,2);assert(result.ready);}
const results=await Promise.allSettled([pdf(),pesquisa(),capabilities()]);for(const r of results)if(r.status==='rejected'){console.error(r.reason);process.exitCode=1;}
