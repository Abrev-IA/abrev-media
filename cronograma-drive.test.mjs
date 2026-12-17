import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarioDoMes,interpretar} from './especiais-drive.mjs';
import {especiaisDoMes} from './calendario_regras.mjs';
const head=['','Publicar em','Mês','Dia da semana','Encaixe na régua','Campanha / data','Pauta sugestiva','Formato','Hora • BRT','Ação no feed','Observação de programação'];
const row=['',new Date('2027-01-05'),,,, 'Campanha','Novo enfoque','Estático',new Date('1899-12-30T19:00:00Z'),'Substitui post regular','Saudação institucional: dispensa respaldo técnico.'];
test('E25 aceita alteração sem criar dispensa por observação livre',()=>{
 const [l]=interpretar([head,row]);
 assert.equal(l.pautaSugestiva,'Novo enfoque');
 assert.equal(l.dispensaLastro,false);
});
test('E25 bloqueia duplicação, ano, cabeçalho, hora ou ação inválidos',()=>{
 for(const rows of [[head,row,row],[row],[head],...[ [1,new Date('2028-01-05')],[8,new Date('2027-01-01')],[9,'?'] ].map(([i,v])=>[head,row.with(i,v)])])
  assert.throws(()=>interpretar(rows));
});
test('E25 falha no Drive gera aviso sem expor o corpo e mantém a reserva',async()=>{
 let warning;
 const result=await calendarioDoMes(2026,12,async()=>{throw Error('Google HTTP 403')},s=>warning=s);
 assert.match(warning,/403/);
 assert.deepEqual(result,especiaisDoMes(2026,12));
});
test('E25 não estende a cobertura',async()=>{
 assert.equal(await calendarioDoMes(2028,1,()=>assert.fail()),null);
});
