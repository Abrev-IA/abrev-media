import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {comemorativaDoCartao, publicacaoComemorativa} from './calendario_regras.mjs';

const cronograma=fileURLToPath(new URL('./cronograma.mjs',import.meta.url));
function plano(mes,ano) {
  return execFileSync(process.execPath,[cronograma,'--plano','--mes='+mes,'--ano='+ano],{encoding:'utf8'});
}
test('Natal e Ano Novo entram como peças próprias, inclusive no fim de semana',()=>{
  const dezembro=plano(12,2027),janeiro=plano(1,2028);
  assert.equal((dezembro.match(/25\/12 · Comemorativo/g)||[]).length,1);
  assert.equal((janeiro.match(/01\/01 · Comemorativo/g)||[]).length,1);
  assert.doesNotMatch(dezembro,/31\/12 · Comemorativo/);
});

test('os dez feriados nacionais têm uma única pauta cada no plano de 2027',()=>{
  const esperado=[
    '01/01','26/03','21/04','01/05','07/09',
    '12/10','02/11','15/11','20/11','25/12',
  ];
  const ano=Array.from({length:12},(_,i)=>plano(i+1,2027)).join('\n');
  const datas=[...ano.matchAll(/(\d\d\/\d\d) · Comemorativo/g)].map(match=>match[1]);
  assert.deepEqual(datas,esperado);
});

test('Paixão de Cristo muda conforme o ano e os pontos facultativos não geram cards',()=>{
  assert.equal(publicacaoComemorativa(2026,4,3)?.tema,'Paixão de Cristo');
  assert.equal(publicacaoComemorativa(2027,3,26)?.tema,'Paixão de Cristo');
  assert.equal(publicacaoComemorativa(2028,4,14)?.tema,'Paixão de Cristo');
  assert.equal(publicacaoComemorativa(2027,4,3),null);
  assert.equal(publicacaoComemorativa(2027,2,9),null); // Carnaval
  assert.equal(publicacaoComemorativa(2027,5,27),null); // Corpus Christi
});
test('a arte e o agendamento validam texto, formato e data da pauta institucional',()=>{
  const pauta=publicacaoComemorativa(2026,12,25);
  const card={name:'25/12 · Comemorativo · Feliz Natal!',desc:pauta.legenda+'\n[VISUAL] '+pauta.visual+'\n[COMEMORATIVA] '+pauta.data};
  assert.deepEqual(comemorativaDoCartao(card),pauta);
  assert.equal(comemorativaDoCartao({...card,desc:card.desc.replace('Natal a','Natal antecipado a')}),null);
  assert.equal(comemorativaDoCartao({...card,name:card.name.replace('25/12','24/12')}),null);
  assert.equal(publicacaoComemorativa(2026,12,31),null);
});

test('o Ano Novo em uma sexta não desloca a newsletter da segunda e quarta sextas',()=>{
  const janeiro=plano(1,2027);
  assert.match(janeiro,/08\/01 · Newsletter/);
  assert.match(janeiro,/22\/01 · Newsletter/);
  assert.doesNotMatch(janeiro,/15\/01 · Newsletter|29\/01 · Newsletter/);
});
