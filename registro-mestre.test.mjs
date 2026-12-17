import test from 'node:test';
import assert from 'node:assert/strict';
import {reconciliar,interpretarRegistro,planejar} from './registro-mestre.mjs';
import {temaNoHistorico} from './cronograma.mjs';
const header=['Data','Canal','Formato','Tema','Pergunta central','Documentos do acervo (BIB/PESQ)','Card no Trello','ID no canal','Origem do registro','Observações'];
const agenda=[['Data','Hora','Formato','Tema','Estado no Trello',...header.slice(4,7)],
 ['21/12/2026','','Estático','Como reduzir a fila da triagem','agendado'],
 ['24/12/2026','','Estático','Feliz Natal!','rascunho']];
const pub=[header,['15/12/2026','Instagram','Reel','Custo de devolução no varejo'],
 ['15/12/2026','Instagram','Stories','apoio ao Reel']];
const card={id:'a'.repeat(24),name:'16/12 · Reel · Embalagem e retorno',
 desc:'[ACERVO] BIB_024 | A99\n[CANAL] instagram publicado 123,124 2026-12-17T01:00:00Z\n[CANAL] linkedin publicado LinkedIn: publicado (1 imagem) urn:li:share:567'};
const comments=async()=>[{date:'2026-12-17T04:00:00Z',data:{text:'LinkedIn: publicado (1 imagem) urn:li:share:567'}}];
function mock(){
 const rows=structuredClone(pub);
 let writes=0;
 return {rows,count:()=>writes,api:async(path,body)=>{
  if(!body)return Response.json({valueRanges:[{values:rows},{values:agenda}]});
  assert.match(path,/Publica%C3%A7%C3%B5es.*:append\?valueInputOption=RAW/);
  writes++;
  rows.push(...body.values);
  return Response.json({updates:{updatedRows:body.values.length}});
 }};
}
test('histórico vivo aplica a trava também na agenda e exclui apoio e saudações',()=>{
 const {historico:h}=interpretarRegistro(pub,agenda);
 assert.equal(h.length,2);
 for(const t of [pub[1],agenda[1]])assert.ok(temaNoHistorico(t[3],h));
});
test('falha fechada em aba ausente, data inválida ou cabeçalho trocado',()=>{
 for(const r of [undefined,[header],[header,['31/02/2026','Instagram','Reel','Tema']],[['x'],pub[1]]])
  assert.throws(()=>interpretarRegistro(r,agenda));
});
test('simulação padrão não envia POST',async()=>{
 const m=mock();
 assert.equal((await reconciliar(m.api,[card],comments)).linhas,2);
 assert.equal(m.count(),0);
});
test('escrita em memória, horário de Brasília por canal, releitura e repetição',async()=>{
 const m=mock();
 for(const n of [2,0])assert.equal((await reconciliar(m.api,[card,card],comments,true)).linhas,n);
 assert.equal(m.count(),1);
 assert.deepEqual(m.rows.slice(-2).map(r=>[r[0],r[1],r[5]]),[['16/12/2026','Instagram','BIB_024'],['17/12/2026','LinkedIn','BIB_024']]);
});
test('linha manual numérica protege contra duplicação de URN e falha parcial',async()=>{
 const {values}=await planejar([['','LinkedIn','','','','','', '567']],[card],comments);
 assert.equal(values.length,1);
 assert.equal(values[0][1],'Instagram');
});
test('não infere sucesso nem data pelo agendamento',async()=>{
 const r=await planejar([],[{...card,desc:card.desc.replace('instagram publicado','instagram falhou')}],async()=>[]);
 assert.equal(r.pendentes,1);
 assert.equal(r.values.length,0);
});
test('mudança concorrente impede append',async()=>{
 const m=mock();
 await assert.rejects(reconciliar(m.api,[card],async()=>{m.rows.push(pub[1]);return comments()},true),/mudou/);
 assert.equal(m.count(),0);
});
test('resposta perdida após append não duplica na tentativa seguinte',async()=>{
 const m=mock();
 await assert.rejects(reconciliar(async(p,b)=>{const r=await m.api(p,b);if(b)throw Error('timeout');return r},[card],comments,true),/timeout/);
 assert.equal((await reconciliar(m.api,[card],comments,true)).linhas,0);
 assert.equal(m.count(),1);
});

import {lerRegistro} from './registro-mestre.mjs';
test('E26 Sheets desativado permite exportação real apenas para leitura',async()=>{
 const falha=async()=>{throw Object.assign(Error('indisponível'),{status:403,reason:'SERVICE_DISABLED'})};
 const dados=interpretarRegistro(pub,agenda);
 const deps={autenticar:async()=>falha,alternativa:async()=>dados};
 assert.equal(await lerRegistro(undefined,deps),dados);
 await assert.rejects(lerRegistro(falha,deps),/indisponível/);
 await assert.rejects(reconciliar(undefined,[card],comments,true),/cliente Sheets/);
});
test('E26 não contorna negação de acesso nem usa reserva local para conciliar',async()=>{
 const autenticar=async()=>async()=>{throw Object.assign(Error('negado'),{status:403})};
 await assert.rejects(lerRegistro(undefined,{autenticar,alternativa:async()=>assert.fail()}),/negado/);
});

import {diagnostico403} from './google-editorial.mjs';
test('403 expõe apenas status e reason conhecidos, sem corpo nem metadados',()=>{
 const data={error:{status:'PERMISSION_DENIED',message:'privado',details:[
   {metadata:{consumer:'privado'},reason:'SERVICE_DISABLED'}]}};
 assert.deepEqual(diagnostico403(data),{status:'PERMISSION_DENIED',reason:'SERVICE_DISABLED'});
 assert.deepEqual(diagnostico403({error:{status:'privado',reason:'privado',details:[null]}}),
   {status:'UNKNOWN',reason:'UNKNOWN'});
 assert.equal(diagnostico403({error:{errors:[{reason:'forbidden'}]}}).reason,'forbidden');
});
