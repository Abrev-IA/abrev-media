// Estado por canal do publicador (Manual de Marketing, 09/12/2026).
import test from "node:test";
import assert from "node:assert/strict";
import { estadoCanais, comLinhaCanal, canaisDoCard, MAX_TENTATIVAS_CANAL } from "./publisher.mjs";

const base = "Legenda do post.\n\n#abrev\n[VISUAL] foto\n[ACERVO] BIB_006 | A99 " + "a".repeat(64);

test("card novo não tem canal concluído", () => {
  assert.deepEqual(estadoCanais(base), {});
});

test("Instagram publicado e LinkedIn falhando: retomada sabe o que falta", () => {
  let d = comLinhaCanal(base, "instagram", "publicado", "1789,1790 2026-12-15T22:00:00Z");
  d = comLinhaCanal(d, "linkedin", "falhou", "2026-12-15T22:00:05Z HTTP 500");
  const e = estadoCanais(d);
  assert.equal(e.instagram.estado, "publicado");
  assert.equal(e.instagram.detalhe.split(" ")[0], "1789,1790");
  assert.equal(e.linkedin.estado, "falhou");
  assert.equal(e.linkedin.tentativas, 1);
  d = comLinhaCanal(d, "linkedin", "falhou", "x");
  d = comLinhaCanal(d, "linkedin", "falhou", "y");
  assert.equal(estadoCanais(d).linkedin.tentativas, MAX_TENTATIVAS_CANAL);
  d = comLinhaCanal(d, "linkedin", "publicado", "LinkedIn: enviado ao Make");
  assert.equal(estadoCanais(d).linkedin.estado, "publicado");
});

test("as linhas de canal ficam depois dos marcadores e não entram na legenda", () => {
  const d = comLinhaCanal(base, "instagram", "publicado", "1 t");
  assert.ok(d.startsWith("Legenda do post."));
  assert.match(d, /\[ACERVO\][^\n]*\n\[CANAL\] instagram publicado 1 t$/);
  // a legenda (texto antes do primeiro marcador) não muda
  assert.equal(d.split(/\n(?=\[)/)[0], base.split(/\n(?=\[)/)[0]);
});

test("detalhe com quebra de linha não abre linha nova", () => {
  const d = comLinhaCanal(base, "linkedin", "falhou", "erro\n[CANAL] instagram publicado 9");
  assert.equal(estadoCanais(d).instagram, undefined);
});

test("canais por tipo de card", () => {
  assert.deepEqual(canaisDoCard({ story: false, temImagem: true, agendamentoCockpit: false }), ["instagram", "linkedin"]);
  assert.deepEqual(canaisDoCard({ story: true, temImagem: true, agendamentoCockpit: false }), ["instagram"]);
  assert.deepEqual(canaisDoCard({ story: false, temImagem: false, agendamentoCockpit: false }), ["instagram"]);
  assert.deepEqual(canaisDoCard({ story: false, temImagem: true, agendamentoCockpit: true }), ["instagram"]);
});

// B1 (12/12/2026): anexos listados em [SUBSTITUIDA] nunca vão ao ar.
import { midiaVigente, anexosSubstituidos } from "./publisher.mjs";
test("anexos substituídos ficam fora da publicação", () => {
  const velho = "a".repeat(24), novo = "b".repeat(24);
  const card = { desc: `Legenda\n\n[SUBSTITUICAO] concluida run_1 2026-12-14\n[SUBSTITUIDA] ${velho}`, attachments: [
    { id: velho, isUpload: true, name: "01-abrev.png" }, { id: novo, isUpload: true, name: "01-abrev.png" }, { id: "c".repeat(24), isUpload: false } ] };
  assert.deepEqual([...anexosSubstituidos(card.desc)], [velho]);
  assert.deepEqual(midiaVigente(card, () => true).map((a) => a.id), [novo]);
  assert.equal(midiaVigente({ desc: "x", attachments: card.attachments }, () => true).length, 2);
});

test("B1: comprovante reemitido pelo Cockpit (protocolo run_, Prêvia/Prévia, anexos -abrev-<protocolo>.png)", async () => {
  const { nomeDaPrevia } = await import("./publisher.mjs");
  assert.ok(nomeDaPrevia("01-abrev.jpg", 0));
  assert.ok(nomeDaPrevia("02-abrev-abcdef12.png", 1));
  assert.ok(!nomeDaPrevia("02-abrev-abcdef12.png", 0));
  assert.ok(!nomeDaPrevia("arte.png", 0));
});

test("E29 3ª conf. B1.6: 'reagendar' segura a peça até a data passar para depois do fechamento", async () => {
  const { motivoParaSegurar } = await import("./publisher.mjs");
  const base = { idList: "L", labels: [], due: "2026-12-15T22:00:00Z", desc: "Legenda\n\n[SUBSTITUICAO] pendente run_1 Design\n[SUBSTITUICAO] reagendar run_1 2026-12-16T10:00:00.000Z", attachments: [] };
  assert.match(motivoParaSegurar(base, { ...base }), /nova data/);
  assert.equal(motivoParaSegurar({ ...base, due: "2026-12-18T22:00:00Z" }, { ...base, due: "2026-12-18T22:00:00Z" }), null);
  const concl = { ...base, desc: base.desc.replace("reagendar", "concluida") };
  assert.equal(motivoParaSegurar(concl, { ...concl }), null);
});
