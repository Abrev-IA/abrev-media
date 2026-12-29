#!/usr/bin/env node
// Publisher autônomo: lê o calendário no Trello e publica no Instagram.
//
// Para cada card na lista "Agendado" com due <= agora:
//   baixa os anexos de mídia → re-hospeda (GitHub/jsDelivr) → publica no IG
//   (formato detectado: 1 vídeo=reel, 1 imagem=imagem, vários=carrossel) →
//   move o card para "Publicado" (ou "Erro") e comenta o resultado.
//
// Card de STORY é exceção: reconhecido pelo nome ("· Stories ·"), publica cada anexo
// como uma story separada, na ordem, e nunca manda legenda — o desc desse card é
// briefing interno. Story entrou aqui porque o agendamento do Business Suite nunca
// funcionou nesta conta (8 falhas em novembro/2026); pela API funciona.
//
// Env (.env local ou secrets do GitHub Actions):
//   IG_ACCESS_TOKEN, IG_USER_ID                  (publicação no IG)
//   GITHUB_TOKEN, MEDIA_REPO, MEDIA_BRANCH       (host de mídia)
//   TRELLO_KEY, TRELLO_TOKEN                     (API do Trello)
//   TRELLO_LIST_AGENDADO / _PUBLICADO / _ERRO    (ids das listas; há defaults)
//
// Uso:
//   node --env-file=.env publisher.mjs            # publica de verdade
//   node --env-file=.env publisher.mjs --dry-run  # só mostra o que faria

import { writeFile, mkdtemp, rm, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { uploadMedia, deleteMedia } from "./media_host.mjs";
import { publishImage, publishReel, publishStory, publishCarousel } from "./ig_publish.mjs";
import { ETIQUETA_OBJECAO } from "./calendario_regras.mjs";

const T = "https://api.trello.com/1";
const IG = "https://graph.instagram.com/v23.0";

const LISTS = {
  agendado: process.env.TRELLO_LIST_AGENDADO || "6ad43edadd2cc201e4b79182",
  publicado: process.env.TRELLO_LIST_PUBLICADO || "6ad43edb9afef04caf753a9b",
  erro: process.env.TRELLO_LIST_ERRO || "6ad43edce846312907225b94",
};

function tauth() {
  const key = process.env.TRELLO_KEY, token = process.env.TRELLO_TOKEN;
  if (!key || !token) throw new Error("TRELLO_KEY/TRELLO_TOKEN ausentes (.env).");
  return { key, token };
}

async function trello(path, { method = "GET", params = {} } = {}) {
  const { key, token } = tauth();
  const qs = new URLSearchParams({ ...params, key, token });
  const res = await fetch(`${T}${path}?${qs}`, { method });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Trello ${method} ${path} ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

// Baixa um anexo do Trello (precisa do header OAuth para uploads privados).
async function downloadAttachment(att, dir) {
  const { key, token } = tauth();
  const res = await fetch(att.url, {
    headers: { Authorization: `OAuth oauth_consumer_key="${key}", oauth_token="${token}"` },
  });
  if (!res.ok) throw new Error(`download anexo ${att.name} ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const safe = (att.name || "midia").replace(/[^\w.\-]/g, "_");
  const file = join(dir, `${att.id}-${safe}`);
  await writeFile(file, buf);
  return file;
}

function isVideo(att) {
  return (att.mimeType || "").startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(att.name || "");
}
function isImage(att) {
  return (att.mimeType || "").startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(att.name || "");
}

async function igPermalink(mediaId) {
  const { token } = { token: process.env.IG_ACCESS_TOKEN };
  const res = await fetch(`${IG}/${mediaId}?fields=permalink&access_token=${token}`);
  const j = await res.json().catch(() => ({}));
  return j.permalink || `(media_id ${mediaId})`;
}

// O quadro nomeia todo card de apoio como "DD/MM · Stories · ...". É essa convenção
// que marca o card, e não o desc: o desc é briefing e muda de card para card.
// LinkedIn via Make (cenário "ABREV - publicar no LinkedIn"): enquanto a API própria do
// LinkedIn não é liberada, o post vai para um webhook do Make, que publica na página da
// ABREV com a conexão já aprovada dele. O módulo do Make publica UMA imagem; num carrossel
// vai a capa. Sem LINKEDIN_WEBHOOK_URL, o passo é pulado.
//
// O texto do LinkedIn usa o "little text format": ( ) [ ] { } < > @ | ~ _ * \ são reservados
// e, sem escape, cortam o post. Hashtag vira o elemento {hashtag|\#|tag}.
function textoLinkedIn(t) {
  return String(t || "")
    .replace(/[\\|{}@[\]()<>*_~]/g, (c) => "\\" + c)
    .replace(/#([\p{L}\p{N}_]+)/gu, (_, tag) => `{hashtag|\\#|${tag}}`);
}

// Carrossel no LinkedIn. O módulo pronto do Make só publica UMA imagem; para várias, o
// cenário "ABREV - LinkedIn API (carrossel)" é um intermediário: recebe {method, path,
// body}, chama a API do LinkedIn com a conexão aprovada do Make e devolve status,
// uploadUrl, image e postId. O envio do arquivo para o uploadUrl é feito daqui (testado
// em 25/11/2026: o LinkedIn aceita sem cabeçalho de autorização, HTTP 201).
const ORG_LINKEDIN = "urn:li:organization:144984084";

async function linkedinApi(method, path, body) {
  const r = await fetch(process.env.LINKEDIN_API_URL, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, path, body: body ? JSON.stringify(body) : "" }) });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { throw new Error(`intermediário do Make respondeu "${txt.slice(0, 80)}"`); }
  if (!/^2\d\d$/.test(String(j.status))) throw new Error(`LinkedIn ${j.status}: ${j.erro || "sem detalhe"}`);
  return j;
}

async function postLinkedInCarrossel(caption, urls) {
  const imagens = [];
  for (const url of urls) {
    const ini = await linkedinApi("POST", "/rest/images?action=initializeUpload", { initializeUploadRequest: { owner: ORG_LINKEDIN } });
    const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
    const up = await fetch(ini.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: bytes });
    if (!up.ok) throw new Error(`envio da imagem ao LinkedIn: HTTP ${up.status}`);
    imagens.push(ini.image);
  }
  await new Promise((res) => setTimeout(res, 8000)); // o LinkedIn processa as imagens
  const content = imagens.length > 1
    ? { multiImage: { images: imagens.map((id) => ({ id, altText: "Arte ABREV" })) } }
    : { media: { id: imagens[0] } };
  const post = await linkedinApi("POST", "/rest/posts", {
    author: ORG_LINKEDIN, commentary: textoLinkedIn(caption), visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    content, lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
  });
  return `LinkedIn: publicado (${imagens.length} imagem(ns)) ${post.postId || ""}`.trim();
}

async function postLinkedIn(card, caption, imagemUrl) {
  const url = process.env.LINKEDIN_WEBHOOK_URL;
  if (!url) return "LinkedIn: pulado (LINKEDIN_WEBHOOK_URL ausente)";
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tipo: "imagem", texto: textoLinkedIn(caption), imagem_url: imagemUrl,
      documento_url: "", titulo: (card.name || "").split("·").pop().trim(), card_id: card.id, data: card.due }) });
  if (!r.ok) throw new Error(`LinkedIn (Make) recusou: HTTP ${r.status}`);
  // O Make responde "Accepted" e roda o cenário em seguida, baixando a imagem pela URL.
  // Espera antes de a imagem temporária ser apagada no finally.
  await new Promise((res) => setTimeout(res, 90000));
  return "LinkedIn: enviado ao Make";
}

// A legenda é a descrição até o primeiro marcador ([VISUAL], [RASCUNHO]...). O resto é
// anotação interna e não pode ir ao ar.
function legenda(desc) {
  const linhas = String(desc || "").split(/\r?\n/);
  const i = linhas.findIndex((l) => /^\s*\[[A-ZÁÉÍÓÚÇ]+\]/.test(l));
  return (i < 0 ? linhas : linhas.slice(0, i)).join("\n").trim();
}

// ESTADO POR CANAL (Manual de Marketing, 09/12/2026). Cada canal concluído vira uma linha
// "[CANAL] instagram publicado <ids> <quando>" no fim do desc. Assim:
//   - sucesso parcial (Instagram foi, LinkedIn falhou) NÃO move o card para Publicado;
//   - a retomada refaz só o canal pendente, sem repostar no Instagram;
//   - a linha do Instagram é gravada ANTES de tentar o LinkedIn, para que uma queda no
//     meio não leve a um segundo post igual.
// As linhas começam com "[", então legenda() nunca as manda ao ar.
export const MAX_TENTATIVAS_CANAL = 3;
export function estadoCanais(desc) {
  const est = {};
  for (const m of String(desc || "").matchAll(/^\[CANAL\] (instagram|linkedin) (publicado|falhou|dispensado)(?: (.*))?$/gm)) {
    const [, canal, estado, resto = ""] = m;
    const atual = est[canal] || { tentativas: 0 };
    if (estado === "falhou") est[canal] = { ...atual, estado: atual.estado === "publicado" ? "publicado" : "falhou", tentativas: atual.tentativas + 1, detalhe: resto };
    else est[canal] = { ...atual, estado, detalhe: resto };
  }
  return est;
}
export function comLinhaCanal(desc, canal, estado, detalhe = "") {
  const linha = `[CANAL] ${canal} ${estado}${detalhe ? " " + String(detalhe).replace(/\s+/g, " ").slice(0, 300) : ""}`;
  return String(desc || "").replace(/\s+$/, "") + "\n" + linha;
}
// O LinkedIn entra só em card de imagem fora do agendamento do Cockpit (como antes).
export function canaisDoCard({ story, temImagem, agendamentoCockpit }) {
  return story || !temImagem || agendamentoCockpit ? ["instagram"] : ["instagram", "linkedin"];
}

// PAUSA DO INSTAGRAM (29/12/2026). A Meta desabilitou a @abrev_org. Com INSTAGRAM_PAUSADO=true
// (publish.yml) nada é enviado ao Instagram: card que também vai ao LinkedIn sai só lá e grava
// "[CANAL] instagram dispensado"; card só de Instagram vai para Erro, e não fica vencido em
// Agendado, para não sair tudo de uma vez quando a pausa acabar.
export function instagramPausado() {
  return process.env.INSTAGRAM_PAUSADO === "true";
}

async function gravarCanal(card, canal, estado, detalhe) {
  const { key, token } = tauth();
  const atual = await trello(`/cards/${card.id}`, { params: { fields: "desc" } });
  const desc = comLinhaCanal(atual.desc, canal, estado, detalhe);
  const res = await fetch(`${T}/cards/${card.id}?${new URLSearchParams({ key, token })}`, {
    method: "PUT", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ desc }),
  });
  if (!res.ok) throw new Error(`Trello: não gravou o estado do canal ${canal} (HTTP ${res.status})`);
  card.desc = desc;
}

// B1 (Cockpit, 12/12/2026): quando uma peça é substituída, a versão nova entra no MESMO card
// e os anexos antigos ficam listados em "[SUBSTITUIDA] id,id" no desc. Eles nunca vão ao ar.
export function anexosSubstituidos(desc) {
  const ids = new Set();
  for (const m of String(desc || "").matchAll(/^\[SUBSTITUIDA\] ([a-f0-9,]+)\s*$/gim)) m[1].split(",").filter(Boolean).forEach((i) => ids.add(i));
  return ids;
}
export function midiaVigente(card, ehMidia) {
  const fora = anexosSubstituidos(card.desc);
  return (card.attachments || []).filter((a) => a.isUpload && ehMidia(a) && !fora.has(a.id));
}

// Nome do anexo do agendamento do Cockpit: "01-abrev.jpg"; a versão do B1 leva o protocolo ("01-abrev-abcdef12.png").
export function nomeDaPrevia(name, index) {
  return new RegExp("^" + String(index + 1).padStart(2, "0") + "-abrev(?:-[a-z0-9]{1,16})?\\.(?:jpg|png)$").test(String(name || ""));
}

// RELEITURA ANTES DE CADA CANAL (E29, 12/12/2026). Entre a coleta da lista e o envio, alguém
// pode ter suspendido a peça (Ajustar), aberto uma substituição, trocado a data ou os anexos.
// O card é lido de novo antes do Instagram e antes do LinkedIn; mudou, não publica.
export class Segurado extends Error {}
function pendenteSubstituicao(desc) {
  let estado = null;
  for (const m of String(desc || "").matchAll(/^\[SUBSTITUICAO\] (pendente|concluida|reagendar|cancelada) /gm)) estado = m[1];
  return estado === "pendente";
}
export function reagendarPendente(desc) {
  let ultimo = null;
  for (const m of String(desc || "").matchAll(/^\[SUBSTITUICAO\] (pendente|concluida|reagendar|cancelada) \S+(?: (\S+))?/gm)) ultimo = m;
  if (!ultimo || ultimo[1] !== "reagendar") return null;
  const t = Date.parse(ultimo[2] || "");
  return Number.isFinite(t) ? t : Infinity;
}
export function motivoParaSegurar(original, atual) {
  if (atual.idList && original.idList && atual.idList !== original.idList) return "o card saiu de Agendado";
  if ((atual.labels || []).some((l) => (l.name || "").trim().toLowerCase() === ETIQUETA_OBJECAO.toLowerCase())) return `etiqueta "${ETIQUETA_OBJECAO}"`;
  if (pendenteSubstituicao(atual.desc)) return "substituição em andamento no Cockpit";
  // E29 (3ª conferência): versão nova chegou com o horário vencido ("reagendar"). Mesmo sem a
  // etiqueta, só vai ao ar depois que a data for trocada para depois desse fechamento.
  const reag = reagendarPendente(atual.desc);
  if (reag && !(Date.parse(atual.due || "") > reag)) return "substituição aguardando nova data";
  if (String(atual.due || "") !== String(original.due || "")) return "a data mudou";
  const ids = (c) => midiaVigente(c, (a) => isVideo(a) || isImage(a)).map((a) => a.id).sort().join(",");
  if (ids(atual) !== ids(original)) return "os anexos mudaram";
  return null;
}
async function conferirAntes(card, canal) {
  const atual = await trello(`/cards/${card.id}`, { params: { fields: "desc,due,idList,labels", attachments: "true", attachment_fields: "name,mimeType,isUpload" } });
  const motivo = motivoParaSegurar(card, atual);
  if (motivo) throw new Segurado(`Segurado antes do ${canal}: ${motivo}.`);
  // B1.6: quem decide o que falta publicar é o desc relido agora, não o da coleta da lista.
  return atual;
}

function isStoryCard(card) {
  return /·\s*stories\s*·/i.test(card.name || "");
}

function cockpitSchedule(card) {
  const desc = card.desc || "";
  if (!/^\[AGENDAMENTOCOCKPIT\]\s*$/m.test(desc)) return null;
  // Protocolo do Cockpit (UUID) ou do B1 (run_...). "Prêvia" é a grafia gravada pela revisão 117.
  const proof = /^\[AGENDAMENTOCOCKPIT\]\r?\nProtocolo: [A-Za-z0-9_-]{8,64}\r?\nPr[eéê]via: [a-f0-9]{64}\r?\nRede: Instagram\r?\nArte SHA-256: ([a-f0-9]{64}(?:,[a-f0-9]{64}){0,9})\s*$/m.exec(desc);
  if (!proof) throw new Error("Comprovante do agendamento do Cockpit incompleto.");
  return proof[1].split(",");
}

async function publishCard(card) {
  const hashes = cockpitSchedule(card);
  const media = midiaVigente(card, (a) => isVideo(a) || isImage(a))
    .sort((a, b) => hashes ? String(a.name).localeCompare(String(b.name)) : (a.pos || 0) - (b.pos || 0));
  if (!media.length) throw new Error("card sem anexo de mídia");
  if (hashes && (hashes.length !== media.length || media.some((attachment,index) =>
    !nomeDaPrevia(attachment.name, index) || !isImage(attachment)
  ))) throw new Error("Os anexos do agendamento do Cockpit divergem da prévia.");
  const story = isStoryCard(card);
  const caption = story ? "" : legenda(card.desc);

  const dir = await mkdtemp(join(tmpdir(), "abrev-pub-"));
  const hosted = [];
  try {
    for (const [index, m] of media.entries()) {
      const file = await downloadAttachment(m, dir);
      if (hashes && createHash("sha256").update(await readFile(file)).digest("hex") !== hashes[index]) {
        throw new Error("A arte agendada diverge dos bytes da prévia aprovada.");
      }
      const up = await uploadMedia(file, m.name);
      hosted.push({ up, video: isVideo(m) });
    }
    const imgs = hosted.filter((h) => !h.video);
    const canais = canaisDoCard({ story, temImagem: imgs.length > 0, agendamentoCockpit: !!hashes });
    const resultado = { canais, ids: [], linkedin: null, linkedinFalhou: false };

    const pausado = instagramPausado();
    if (pausado && !canais.includes("linkedin")) throw new Error("Instagram em pausa (conta desabilitada); este card só sai no Instagram. Nada foi publicado.");
    if (pausado && !process.env.LINKEDIN_API_URL && !process.env.LINKEDIN_WEBHOOK_URL) throw new Error("Instagram em pausa e LinkedIn sem configuração. Nada foi publicado.");

    // B1.6: o estado dos canais vem do card relido, para uma rodada concorrente não repostar.
    const est = estadoCanais((await conferirAntes(card, "Instagram")).desc);
    if (est.instagram?.estado === "publicado") {
      resultado.ids = est.instagram.detalhe.split(" ")[0].split(",").filter(Boolean);
      console.log(`  Instagram já publicado antes (${resultado.ids.join(",")}) — retomando só o que falta.`);
    } else if (est.instagram?.estado === "dispensado") {
      console.log("  Instagram dispensado antes — só o que falta.");
    } else if (pausado) {
      await gravarCanal(card, "instagram", "dispensado", `conta desabilitada ${new Date().toISOString()}`);
    } else {
      // Story: cada anexo é uma story própria, publicada na ordem do card. Não é
      // carrossel — o Instagram não tem carrossel de story, tem sequência.
      // Card de reel traz o vídeo E a capa; havendo vídeo, sai reel e a 1ª imagem vira capa.
      const video = hosted.find((h) => h.video);
      const capa = hosted.find((h) => !h.video);
      if (story) {
        for (const h of hosted) resultado.ids.push(await publishStory(h.video ? { videoUrl: h.up.cdnUrl } : { imageUrl: h.up.cdnUrl }));
      } else {
        resultado.ids = video
          ? [await publishReel({ videoUrl: video.up.cdnUrl, caption, coverUrl: capa?.up.cdnUrl })]
          : hosted.length === 1
            ? [await publishImage({ imageUrl: hosted[0].up.cdnUrl, caption })]
            : [await publishCarousel({ items: hosted.map((h) => h.up.cdnUrl), caption })];
      }
      await gravarCanal(card, "instagram", "publicado", `${resultado.ids.join(",")} ${new Date().toISOString()}`);
    }

    if (!canais.includes("linkedin")) {
      resultado.linkedin = hashes ? "LinkedIn: fora do agendamento" : story ? null : "LinkedIn: pulado (só vídeo)";
    } else {
      const li = estadoCanais((await conferirAntes(card, "LinkedIn")).desc).linkedin;
      if (li?.estado === "publicado" || li?.estado === "dispensado") {
        resultado.linkedin = `LinkedIn: ${li.estado} antes`;
        return resultado;
      }
      try {
        resultado.linkedin = process.env.LINKEDIN_API_URL
          ? await postLinkedInCarrossel(caption, imgs.map((h) => h.up.cdnUrl))
          : await postLinkedIn(card, caption, imgs[0].up.cdnUrl);
        // Sem webhook configurado o canal não existe aqui: é dispensado, não pendente.
        await gravarCanal(card, "linkedin", /pulado/.test(resultado.linkedin) ? "dispensado" : "publicado", resultado.linkedin);
      } catch (e) {
        resultado.linkedin = `LinkedIn: FALHOU (${e.message})`;
        resultado.linkedinFalhou = true;
        await gravarCanal(card, "linkedin", "falhou", `${new Date().toISOString()} ${e.message}`).catch(() => {});
      }
    }
    return resultado;
  } finally {
    for (const h of hosted) await deleteMedia(h.up.path, h.up.sha).catch(() => {});
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function run(dry) {
  const cards = await trello(`/lists/${LISTS.agendado}/cards`, {
    params: { fields: "name,desc,due,labels,idList", attachments: "true", attachment_fields: "url,name,mimeType,bytes,isUpload,pos" },
  });
  const now = Date.now();
  // OBJEÇÃO TARDIA. Com aprovação tácita, alguém pode discordar depois que a pauta já foi
  // para Agendado. Basta pôr a etiqueta de objeção no card: o publisher não a publica, sem
  // ninguém precisar arrastar card de volta. É a última trava antes do ar.
  const objetado = (c) => (c.labels || []).some((l) => (l.name || "").trim().toLowerCase() === ETIQUETA_OBJECAO.toLowerCase());
  const segurados = cards.filter(objetado);
  for (const c of segurados) console.log(`SEGURADO (objeção "${ETIQUETA_OBJECAO}"): ${c.name}`);
  const due = cards.filter((c) => !objetado(c) && c.due && new Date(c.due).getTime() <= now);
  console.log(`${cards.length} card(s) em Agendado; ${due.length} vencido(s); ${segurados.length} segurado(s) por objeção.`);

  for (const card of due) {
    const n = card.name || card.id;
    const media = midiaVigente(card, (a) => isVideo(a) || isImage(a));
    const fmt = isStoryCard(card)
      ? `story x${media.length}`
      : media.some(isVideo) ? (media.length > 1 ? "reel com capa" : "reel")
      : media.length > 1 ? "carrossel" : media.length === 1 ? "imagem" : "SEM MÍDIA";
    if (dry) { console.log(`DRY: publicaria "${n}" (${fmt}, ${media.length} anexo(s))`); continue; }
    try {
      const r = await publishCard(card);
      // Story não tem permalink público; igPermalink cai no fallback de media_id.
      const permalink = (await Promise.all(r.ids.map(igPermalink))).join(" · ") || "Instagram: não publicado (em pausa)";
      if (r.linkedinFalhou) {
        // Sucesso parcial: o card NÃO vai para Publicado. Fica em Agendado e a próxima
        // rodada (15 min) refaz só o LinkedIn; esgotadas as tentativas, vai para Erro.
        const tent = estadoCanais(card.desc).linkedin?.tentativas || 1;
        const esgotou = tent >= MAX_TENTATIVAS_CANAL;
        if (esgotou) await trello(`/cards/${card.id}`, { method: "PUT", params: { idList: LISTS.erro } });
        await trello(`/cards/${card.id}/actions/comments`, { method: "POST", params: { text:
          `⚠️ Publicação parcial. ${r.ids.length ? `Instagram: publicado (${permalink})` : permalink}. ${r.linkedin} — tentativa ${tent}/${MAX_TENTATIVAS_CANAL}. ` +
          (esgotou ? "Card movido para Erro. Ao devolvê-lo para Agendado, só o LinkedIn é refeito (o Instagram não é repostado)."
                   : "O card continua em Agendado e a próxima rodada refaz só o LinkedIn.") } });
        console.log(`PARCIAL: "${n}" -> ${permalink} | ${r.linkedin} (${tent}/${MAX_TENTATIVAS_CANAL})`);
        continue;
      }
      await trello(`/cards/${card.id}`, { method: "PUT", params: { idList: LISTS.publicado } });
      await trello(`/cards/${card.id}/actions/comments`, { method: "POST", params: { text: `✅ Publicado automaticamente: ${permalink}${r.linkedin ? `
${r.linkedin}` : ""}` } });
      console.log(`OK: "${n}" -> ${permalink}${r.linkedin ? ` | ${r.linkedin}` : ""}`);
    } catch (e) {
      if (e instanceof Segurado) {
        // Não é erro: a peça foi suspensa ou mudou. Fica onde está; a próxima rodada confere de novo.
        await trello(`/cards/${card.id}/actions/comments`, { method: "POST", params: { text: `⏸️ ${e.message} Nada foi publicado neste canal.` } }).catch(() => {});
        console.log(`SEGURADO: "${n}": ${e.message}`);
        continue;
      }
      await trello(`/cards/${card.id}`, { method: "PUT", params: { idList: LISTS.erro } }).catch(() => {});
      await trello(`/cards/${card.id}/actions/comments`, { method: "POST", params: { text: `❌ Falha ao publicar: ${e.message}` } }).catch(() => {});
      console.error(`ERRO: "${n}": ${e.message}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.includes("--dry-run")).catch((e) => {
    console.error("FATAL:", e.message);
    process.exit(1);
  });
}
