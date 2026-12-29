// Simulação ponta a ponta do publicador com Instagram, LinkedIn e Trello falsos.
// Roda com: node --test --experimental-test-module-mocks publisher-canais.sim.test.mjs
import test, { mock } from "node:test";
import assert from "node:assert/strict";

const posts = { ig: 0, li: 0 };
let liFalha = true;
mock.module("./ig_publish.mjs", { namedExports: {
  publishImage: async () => { posts.ig++; return "IG" + posts.ig; },
  publishCarousel: async () => { posts.ig++; return "IG" + posts.ig; },
  publishReel: async () => { posts.ig++; return "IG" + posts.ig; },
  publishStory: async () => { posts.ig++; return "IG" + posts.ig; },
} });
mock.module("./media_host.mjs", { namedExports: {
  uploadMedia: async (f, n) => ({ cdnUrl: "https://cdn.test/" + n, path: n, sha: "x" }),
  deleteMedia: async () => {},
} });

const LIST = { agendado: "6ad43edadd2cc201e4b79182", publicado: "6ad43edb9afef04caf753a9b", erro: "6ad43edce846312907225b94" };
const card = { id: "C1", name: "15/12 · Carrossel · Teste", due: "2026-12-01T22:00:00Z", labels: [], idList: LIST.agendado, comentarios: [],
  desc: "Legenda.\n[VISUAL] x\n[ACERVO] BIB_006 | A99 " + "a".repeat(64),
  attachments: [{ id: "A1", isUpload: true, name: "01.png", url: "https://trello.test/a1", mimeType: "image/png", bytes: 3, pos: 1 }] };

process.env.TRELLO_KEY = "k"; process.env.TRELLO_TOKEN = "t"; process.env.IG_ACCESS_TOKEN = "i";
process.env.LINKEDIN_API_URL = "https://make.test/li";
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, Math.min(ms, 5), ...a);
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(url); const m = opt.method || "GET";
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (u.host === "api.trello.com") {
    const p = u.pathname.replace("/1", "");
    if (p === `/lists/${LIST.agendado}/cards`) return json(card.idList === LIST.agendado ? [structuredClone(card)] : []);
    if (p === "/cards/C1" && m === "GET") return json(structuredClone(card));
    if (p === "/cards/C1" && m === "PUT") {
      if (opt.body) card.desc = new URLSearchParams(String(opt.body)).get("desc");
      if (u.searchParams.get("idList")) card.idList = u.searchParams.get("idList");
      return json({});
    }
    if (p === "/cards/C1/actions/comments") { card.comentarios.push(u.searchParams.get("text")); return json({}); }
  }
  if (u.host === "trello.test") return new Response(new Uint8Array([1, 2, 3]));
  if (u.host === "make.test") {
    const b = JSON.parse(opt.body);
    if (liFalha) return json({ status: 500, erro: "fora do ar" });
    if (b.path.startsWith("/rest/images")) return json({ status: 200, uploadUrl: "https://li.test/up", image: "urn:img" });
    posts.li++; return json({ status: 201, postId: "urn:post" });
  }
  if (u.host === "cdn.test") return new Response(new Uint8Array([1]));
  if (u.host === "li.test") return new Response("", { status: 201 });
  if (u.host === "graph.instagram.com") return json({ permalink: "https://instagram.com/p/x" });
  throw new Error("fetch inesperado: " + url);
};

const { run } = await import("./publisher.mjs");

test("LinkedIn falha 3x: Instagram sai uma vez só, card não vai para Publicado", async () => {
  await run(false);
  assert.equal(posts.ig, 1); assert.equal(card.idList, LIST.agendado);
  assert.match(card.comentarios.at(-1), /Publicação parcial.*tentativa 1\/3/);
  await run(false);
  assert.equal(posts.ig, 1); assert.equal(card.idList, LIST.agendado);
  await run(false);
  assert.equal(posts.ig, 1); assert.equal(card.idList, LIST.erro);
  assert.match(card.comentarios.at(-1), /tentativa 3\/3.*movido para Erro/);
  assert.match(card.desc, /^Legenda\./);
});

test("devolvido para Agendado com o LinkedIn de volta: refaz só o LinkedIn", async () => {
  card.idList = LIST.agendado; liFalha = false;
  await run(false);
  assert.equal(posts.ig, 1, "não repostou no Instagram");
  assert.equal(posts.li, 1);
  assert.equal(card.idList, LIST.publicado);
  assert.match(card.comentarios.at(-1), /✅ Publicado automaticamente.*\n.*LinkedIn: publicado/s);
});

test("releitura: card suspenso (Ajustar) entre a coleta e o envio não publica nem vai para Erro", async () => {
  const antes = posts.ig;
  card.idList = LIST.agendado; card.desc = "Legenda nova.\n[VISUAL] y"; card.comentarios = [];
  const { motivoParaSegurar } = await import("./publisher.mjs");
  assert.match(motivoParaSegurar(card, { ...card, labels: [{ name: "Ajustar" }] }), /Ajustar/);
  assert.match(motivoParaSegurar(card, { ...card, desc: card.desc + "\n[SUBSTITUICAO] pendente run_1 Design X" }), /substituição/);
  assert.match(motivoParaSegurar(card, { ...card, due: "2026-12-30T22:00:00Z" }), /data/);
  assert.equal(motivoParaSegurar(card, structuredClone(card)), null);
  // simula a etiqueta entrando depois da coleta da lista
  const getOriginal = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    if (u.host === "api.trello.com" && u.pathname === "/1/cards/C1" && (opt.method || "GET") === "GET")
      return new Response(JSON.stringify({ ...structuredClone(card), labels: [{ name: "Ajustar" }] }));
    return getOriginal(url, opt);
  };
  try { await run(false); } finally { globalThis.fetch = getOriginal; }
  assert.equal(posts.ig, antes);
  assert.equal(card.idList, LIST.agendado);
  assert.match(card.comentarios.at(-1), /Segurado antes do Instagram: etiqueta "Ajustar"/);
});

test("B1.6: outra rodada publicou o Instagram depois da coleta; o estado vem do card relido e não reposta", async () => {
  const antesIg = posts.ig, antesLi = posts.li;
  card.idList = LIST.agendado; card.labels = []; card.comentarios = []; liFalha = false;
  card.desc = "Legenda.\n[VISUAL] z";
  const getOriginal = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    if (u.host === "api.trello.com" && u.pathname === "/1/cards/C1" && (opt.method || "GET") === "GET" && !/\[CANAL\] instagram/.test(card.desc))
      card.desc += "\n[CANAL] instagram publicado IG99 2026-12-13T00:00:00Z"; // a rodada concorrente gravou agora
    return getOriginal(url, opt);
  };
  try { await run(false); } finally { globalThis.fetch = getOriginal; }
  assert.equal(posts.ig, antesIg, "não reposta no Instagram");
  assert.equal(posts.li, antesLi + 1);
  assert.equal(card.idList, LIST.publicado);
});

test("Instagram em pausa: sai só no LinkedIn; falha do LinkedIn refaz só ele", async () => {
  const antesIg = posts.ig, antesLi = posts.li;
  process.env.INSTAGRAM_PAUSADO = "true";
  try {
    card.idList = LIST.agendado; card.labels = []; card.comentarios = []; card.desc = "Legenda.\n[VISUAL] w"; liFalha = true;
    await run(false);
    assert.equal(card.idList, LIST.agendado);
    assert.match(card.comentarios.at(-1), /Instagram: não publicado \(em pausa\)/);
    liFalha = false;
    await run(false);
    assert.equal(posts.ig, antesIg); assert.equal(posts.li, antesLi + 1);
    assert.equal(card.idList, LIST.publicado);
    assert.equal(card.desc.match(/\[CANAL\] instagram dispensado/g).length, 1);
  } finally { delete process.env.INSTAGRAM_PAUSADO; }
});

test("Instagram em pausa: Stories vai para Erro sem publicar nada", async () => {
  const antesIg = posts.ig, antesLi = posts.li, nome = card.name;
  process.env.INSTAGRAM_PAUSADO = "true";
  try {
    card.idList = LIST.agendado; card.name = "15/12 · Stories · Teste"; card.desc = "x\n[VISUAL] w";
    await run(false);
    assert.equal(posts.ig, antesIg); assert.equal(posts.li, antesLi);
    assert.equal(card.idList, LIST.erro);
    assert.match(card.comentarios.at(-1), /Instagram em pausa/);
  } finally { delete process.env.INSTAGRAM_PAUSADO; card.name = nome; }
});
