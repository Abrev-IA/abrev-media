import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { paginasDoCard } from "./arte_local.mjs";

const card = (texto) => ({ name: '19/01 · Stories · apoio ao Carrossel "X"', desc: texto + "\n\n[VISUAL] gráfico\n[ACERVO] BIB_019 | A99 abc" });

test("story do cronograma leva o dado, não só o gancho", () => {
  const [p] = paginasDoCard(card("Você sabia? Com tecnologia, 96% do estoque devolvido pode ser desviado de aterros. #ABREV #Reversa"), { formato: "story" });
  assert.match(p.quote, /96% do estoque/);
  assert.equal(`${p.title} ${p.highlight}`.trim(), "Você sabia?");
  assert.doesNotMatch(JSON.stringify(p), /#|BIB_/);
});

test("story de uma frase continua só com a manchete", () => {
  const [p] = paginasDoCard(card("Pós-Natal é hora de organizar as trocas e devoluções! #ABREV"), { formato: "story" });
  assert.equal(p.quote, undefined);
  assert.doesNotMatch(p.highlight, /#/);
});

test("símbolo da marca d'água é transparente (sem placa atrás do logo)", async () => {
  const png = await readFile(new URL("./template_social/icon_transp.png", import.meta.url));
  assert.equal(png[25], 6, "PNG com canal alfa");
  const { inflateSync } = await import("node:zlib");
  let pos = 8; const idat = [];
  while (pos < png.length) { const n = png.readUInt32BE(pos), t = png.toString("ascii", pos + 4, pos + 8); if (t === "IDAT") idat.push(png.subarray(pos + 8, pos + 8 + n)); pos += 12 + n; }
  assert.equal(inflateSync(Buffer.concat(idat))[4], 0, "canto superior esquerdo transparente");
});
