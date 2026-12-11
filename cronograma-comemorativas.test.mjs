import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {comemorativaDoCartao, publicacaoComemorativa, horarioStory, especiaisDoMes, ESPECIAIS} from './calendario_regras.mjs';

// Régua aprovada em 09/12/2026 (Manual de Marketing, seção 01) + planilha de datas especiais.
const cronograma=fileURLToPath(new URL('./cronograma.mjs',import.meta.url));
function plano(mes,ano) {
  return execFileSync(process.execPath,[cronograma,'--plano','--mes='+mes,'--ano='+ano],{encoding:'utf8'});
}

test('aceite do Alan: 24 e 31/12/2026 com um único estático, sem saudação em 25/12 e 01/01',()=>{
  const dezembro=plano(12,2026),janeiro=plano(1,2027);
  assert.match(dezembro,/24\/12 · Estático · Natal/);
  assert.match(dezembro,/31\/12 · Estático · Feliz Ano-Novo/);
  assert.doesNotMatch(dezembro,/25\/12 · (Comemorativo|Estático)/);
  assert.doesNotMatch(janeiro,/01\/01 ·/);
  assert.equal(publicacaoComemorativa(2026,12,25),null);
  assert.equal(publicacaoComemorativa(2027,1,1),null);
});

test('quinta passa a ter carrossel no espaço do Reel; terça continua carrossel',()=>{
  const janeiro=plano(1,2027);
  assert.doesNotMatch(janeiro,/Reel/);
  for (const dia of ['07','14','21','28']) assert.match(janeiro,new RegExp(dia+'/01 · Carrossel'));
  for (const dia of ['12','19','26']) assert.match(janeiro,new RegExp(dia+'/01 · Carrossel'));
});

test('a planilha substitui o regular (05/01, 30/03) e acrescenta extra (15/03 às 10h)',()=>{
  const janeiro=plano(1,2027),marco=plano(3,2027);
  assert.match(janeiro,/05\/01 · Carrossel · Pós-Natal e pós-festas/);
  assert.equal((janeiro.match(/05\/01 ·/g)||[]).length,1);
  assert.match(marco,/15\/03 · Carrossel · Dia Nacional do Consumidor/);
  assert.match(marco,/30\/03 · Carrossel · Dia Internacional do Lixo Zero/);
  assert.equal((marco.match(/30\/03 ·/g)||[]).length,1);
  // a data comercial antiga não duplica a campanha da planilha
  assert.doesNotMatch(marco,/Newsletter · Dia do Consumidor/);
  const extra=especiaisDoMes(2027,3).find(l=>l.dia===15);
  assert.equal(extra.acao,'extra'); assert.equal(extra.hora,'10:00');
});

test('newsletter na 2ª e na 4ª sexta continua, inclusive com o 01/01 numa sexta',()=>{
  const janeiro=plano(1,2027);
  assert.match(janeiro,/08\/01 · Newsletter/);
  assert.match(janeiro,/22\/01 · Newsletter/);
  assert.doesNotMatch(janeiro,/15\/01 · Newsletter|29\/01 · Newsletter/);
});

test('Story pela hora do dia da semana: terça 12h30, quinta 19h, newsletter 8h',()=>{
  assert.equal(horarioStory(2,'carrossel'),'12:30');
  assert.equal(horarioStory(4,'carrossel'),'19:00');
  assert.equal(horarioStory(4,'estatico'),'19:00');
  assert.equal(horarioStory(5,'newsletter'),'08:00');
});

test('mês fora da cobertura da planilha fica pendente, não monta com a regra antiga',()=>{
  assert.equal(ESPECIAIS.fonte.fileId,'1srQ9bazNbuEHf4xLJ9xvp7U2Dy2sgKGE');
  assert.equal(especiaisDoMes(2028,1),null);
  assert.throws(()=>plano(1,2028),/não cobre 01\/2028/);
});

test('fora do período da planilha a lista institucional antiga ainda valida os cards antigos',()=>{
  const pauta=publicacaoComemorativa(2028,12,25);
  assert.equal(pauta.tema,'Feliz Natal!');
  const card={name:'25/12 · Comemorativo · Feliz Natal!',desc:pauta.legenda+'\n[VISUAL] '+pauta.visual+'\n[COMEMORATIVA] '+pauta.data};
  assert.deepEqual(comemorativaDoCartao(card),pauta);
  // o card de 25/12/2026 que já existe no quadro deixa de ser agendável
  const antigo={...card,desc:card.desc.replace('2028-12-25','2026-12-25')};
  assert.equal(comemorativaDoCartao(antigo),null);
});

test('saudação da planilha usa o texto institucional aprovado e não tem Stories',async()=>{
  const {saudacaoInstitucional}=await import('./calendario_regras.mjs');
  assert.equal(saudacaoInstitucional('Natal').tema,'Feliz Natal!');
  assert.equal(saudacaoInstitucional('Feliz Ano-Novo').tema,'Feliz Ano Novo!');
  assert.equal(saudacaoInstitucional('Dia do Trabalho').tema,'Dia do Trabalho');
  assert.equal(saudacaoInstitucional('Campanha inventada'),null);
});
