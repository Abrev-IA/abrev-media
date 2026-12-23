import test from "node:test";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { buscarImagem, lerIndice } from "./image_bank.mjs";

const curadas = (await lerIndice()).filter((i) => i.curadoria === "E23");

test("fotos da curadoria E23 têm arquivo, autor, licença e hash do original", async () => {
  assert.equal(curadas.length, 23);
  for (const i of curadas) {
    assert.ok((await stat(new URL(`./banco_runner/${i.arquivo}`, import.meta.url))).size > 20000, i.arquivo);
    assert.ok(i.credito && i.origem && i.fonte && /^[0-9a-f]{64}$/.test(i.sha256Original), i.arquivo);
  }
});

test("foto com restrição não sai quando o pedido ou o título cita o assunto vetado", async () => {
  const todas = (await lerIndice()).map((i) => i.arquivo);
  const so = (nome) => ({ excluir: todas.filter((a) => a !== nome) });
  const fita = "ap-6169036.jpg"; // aprovada só para o fim da entrega
  assert.equal((await buscarImagem("fita, lacre, entrega", so(fita)))?.meta.arquivo, fita);
  assert.equal(await buscarImagem("fita, devolução", so(fita)), null);
  assert.equal(await buscarImagem("fita, lacre", { ...so(fita), contexto: "07/01 · Carrossel · Devoluções no varejo" }), null);
});

test("fotos da curadoria são escolhidas para os temas que o Alan indicou", async () => {
  const curada = (q) => buscarImagem(q, { excluir: [] }).then((r) => r?.meta);
  for (const q of ["celular, etiqueta, codigo, coleta, postagem", "fita, caixa, devolucao, dificuldade", "embalagem, retornavel, reuso"])
    assert.equal((await curada(q))?.curadoria, "E23", q);
});
