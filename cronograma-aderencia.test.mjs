import assert from "node:assert/strict";
import test from "node:test";
import { motivoSemAderencia } from "./calendario_regras.mjs";

test("aderência: estrangeiro sem ponte com o Brasil e dado antigo ficam pendentes", () => {
  assert.match(motivoSemAderencia("Como a alta taxa de devoluções no e-commerce do Reino Unido impacta a operação?", 2027), /estrangeiro/);
  assert.match(motivoSemAderencia("Qual o impacto financeiro das devoluções no varejo dos Estados Unidos em 2018?", 2027), /estrangeiro|antigo/);
  assert.match(motivoSemAderencia("Como o Panamá pode se tornar um hub regional para logística reversa na América Latina?", 2027), /estrangeiro/);
  assert.match(motivoSemAderencia("Devoluções no varejo em 2019: o que mudou", 2027), /dado antigo \(2019\)/);
  assert.equal(motivoSemAderencia("O que o varejo brasileiro aprende com a reversa da Suécia", 2027), null);
  assert.equal(motivoSemAderencia("Quais fatores motivam o retorno BORIS no varejo omnichannel brasileiro?", 2027), null);
  assert.equal(motivoSemAderencia("Como a tecnologia pode reduzir o impacto ambiental das devoluções no varejo?", 2027), null);
  assert.match(motivoSemAderencia("Como a Índia está estruturando a logística para pequenas exportadoras?", 2027), /estrangeiro/);
  assert.match(motivoSemAderencia("Quais são as preferências dos consumidores australianos nas devoluções?", 2027), /estrangeiro/);
  assert.equal(motivoSemAderencia("Como criar uma experiência de devoluções atraente no e-commerce?", 2027), null);
  assert.equal(motivoSemAderencia("Tendências da reversa para 2025", 2027), null);
});
