#!/usr/bin/env node
// cronograma.mjs — PASSO 00 do ciclo: monta o cronograma editorial do mês seguinte como
// cartões na lista "Rascunho" do quadro Calendário ABREV.
//
// É o passo que faltava. A rotina de artes (art_routine), o e-mail de aprovação
// (aprovacao) e o publicador (publisher) todos LEEM a lista Rascunho; nenhum deles
// escrevia um cartão. Sem este passo o ciclo do mês seguinte simplesmente não começa:
// no dia 15 a rotina de artes acha só os cards do mês corrente, já prontos, e no dia 20
// o disparo de aprovação morre em "nenhuma pauta de <mês> na lista Rascunho".
//
// Duas camadas, de propósito separadas:
//   1) CALENDÁRIO — determinístico, sem IA. Calcula os slots do mês: que dia, que
//      formato, que data comercial. É a parte que não pode variar de execução para
//      execução, então não passa por modelo nenhum.
//   2) EDITORIAL — tema, legenda, palavras visuais e a legenda do Stories de apoio.
//      Consulta notas oficiais, exige aprovação A99 e guarda o parecer no cockpit.
//
// Para cada peça cria DOIS cartões, como o mês de novembro fez à mão: a peça e o
// Stories de apoio. Nenhum deles recebe `due` — `due` é o que o publicador usa para
// decidir que venceu, e quem põe data é a etapa de aprovação, ao mover para "Agendado".
// Cartão sem data em Rascunho é a trava que impede este script de publicar nada.
//
// Env: TRELLO_KEY, TRELLO_TOKEN. COCKPIT_USER, COCKPIT_PASSWORD. Opcionais:
//      TRELLO_LIST_RASCUNHO, CRONOGRAMA_MES (1-12), CRONOGRAMA_ANO.
//
// Uso: node --env-file=.env cronograma.mjs --dry-run   # mostra o plano, não escreve
//      node --env-file=.env cronograma.mjs             # cria os cartões
//      node cronograma.mjs --modelo                    # só gera o JSON do mês p/ preencher
//      node --env-file=.env cronograma.mjs --mes=12 --ano=2026

import { datasMoveis, FERIADOS_FIXOS, mmdd, publicacaoComemorativa, especiaisDoMes, ESPECIAIS, saudacaoInstitucional, motivoSemAderencia } from "./calendario_regras.mjs";
import { calendarioDoMes } from "./especiais-drive.mjs";
import { login } from "./art_runner.mjs";
import { lerRegistro } from "./registro-mestre.mjs";
import { pathToFileURL } from "node:url";
import { writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const T = "https://api.trello.com/1";
const LIST_RASCUNHO = process.env.TRELLO_LIST_RASCUNHO || "6ad43ed930b50a2b6519bdf7";
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// ---------------------------------------------------------------------------
// 1) CALENDÁRIO
// ---------------------------------------------------------------------------

// Cadência observada em novembro/2026, que é o mês que a equipe montou à mão:
// terça carrossel, quinta reel, newsletter na 2ª e na 4ª sexta. Mantida igual de
// propósito — o calendário novo não deve inventar ritmo diferente do que a associação
// já pratica.
// Régua aprovada em 09/12/2026: quinta passa a ter CARROSSEL às 19h, no espaço do Reel. A
// volta do Reel recorrente depende de nova decisão, depois da curadoria do banco de mídia.
const CADENCIA = { 2: "Carrossel", 4: "Carrossel" }; // getDay(): 0=dom ... 2=ter, 4=qui
const SEXTAS_NEWSLETTER = [2, 4];               // 2ª e 4ª sexta-feira do mês

// As vésperas ficam fora da cadência regular, assim como feriados e pontos facultativos.
const DIAS_MORTOS = ["12-24", "12-31"];

function feriados(ano) {
  const { paixaoDeCristo, pontosFacultativos } = datasMoveis(ano);
  return new Set([...FERIADOS_FIXOS, paixaoDeCristo, ...pontosFacultativos, ...DIAS_MORTOS]);
}

// Datas comerciais que mexem com reversa. Não mudam o FORMATO do slot — entram como
// gancho editorial, para a peça daquele dia falar do que o varejo está vivendo.
function datasComerciais(ano, mes) {
  const marcas = new Map();
  const põe = (dia, nome) => { if (dia >= 1) marcas.set(dia, nome); };
  const enesimo = (semana, diaSemana) => {           // n-ésimo <diaSemana> do mês
    const primeiro = new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay();
    return 1 + ((diaSemana - primeiro + 7) % 7) + (semana - 1) * 7;
  };
  if (mes === 1) { põe(5, "onda de trocas pós-Natal"); põe(20, "volta às aulas"); }
  if (mes === 3) põe(15, "Dia do Consumidor");
  if (mes === 5) põe(enesimo(2, 0), "Dia das Mães");
  if (mes === 6) põe(12, "Dia dos Namorados");
  if (mes === 8) põe(enesimo(2, 0), "Dia dos Pais");
  if (mes === 10) põe(12, "Dia das Crianças");
  if (mes === 11) {
    const blackFriday = enesimo(4, 4) + 1;           // sexta depois da 4ª quinta
    põe(blackFriday, "Black Friday");
    põe(blackFriday + 3, "Cyber Monday");
  }
  if (mes === 12) põe(26, "início das trocas de Natal");
  return marcas;
}

// Monta os slots do mês: um por peça, já com formato e gancho comercial.
// Devolve { slots, perdidos } — `perdidos` são os dias de cadência que caíram em feriado
// ou dia morto e por isso não viraram peça.
//
// Slot que cai em feriado é DESCARTADO, não remanejado. A tentação é empurrar para o dia
// útil vizinho, mas isso põe reel na quarta e carrossel na segunda: o ritmo que o público
// reconhece (terça e quinta) vale mais do que fechar a conta de peças do mês. Em dezembro
// de 2026 o remanejamento criava peça em 23/12 e 30/12, véspera de Natal e de réveillon,
// a semana mais morta do calendário do varejo.
export function montarSlots(ano, mes, especiais) {
  const fer = feriados(ano);
  const comerciais = datasComerciais(ano, mes);
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const ocupados = new Set();
  const slots = [];
  const perdidos = [];

  let sextas = 0;
  for (let dia = 1; dia <= ultimo; dia++) {
    const d = new Date(Date.UTC(ano, mes - 1, dia));
    const semana = d.getUTCDay();
    let formato = CADENCIA[semana] || null;
    if (semana === 5) {
      sextas++;
      if (SEXTAS_NEWSLETTER.includes(sextas)) formato = "Newsletter";
    }
    const comemorativa = publicacaoComemorativa(ano, mes, dia);
    if (comemorativa) {
      ocupados.add(dia);
      slots.push({ dia, formato: comemorativa.formato, gancho: null, comemorativa });
      continue;
    }
    if (!formato) continue;
    if (fer.has(mmdd(d))) { perdidos.push({ dia, formato }); continue; }
    ocupados.add(dia);
    slots.push({ dia, formato, gancho: null });
  }

  // Datas comerciais. Duas situações:
  //  - o dia está livre e não encosta em nenhuma peça: ganha slot próprio. É o caso da
  //    Cyber Monday, que cai na segunda — e é exatamente o que a equipe fez à mão em
  //    30/11/2026. Sem esta passada o gerador perderia a peça mais importante do mês.
  //  - o dia é feriado, fim de semana ou vizinho de uma peça: o gancho GRUDA na peça mais
  //    próxima em vez de criar uma terceira peça em três dias seguidos. As saudações
  //    comemorativas têm slots próprios e ficam fora dessa combinação.
  const diasEspeciais = new Set(((especiais === undefined ? especiaisDoMes(ano, mes) : especiais) || []).map((l) => l.dia));
  for (const [dia, nome] of [...comerciais].sort((a, b) => a[0] - b[0])) {
    if (dia > ultimo) continue;
    if (diasEspeciais.has(dia)) continue; // a planilha já cuida dessa data
    const d = new Date(Date.UTC(ano, mes - 1, dia));
    // No período da planilha, peça fora da régua só nasce da planilha ("extra"): a data
    // comercial vira só gancho de uma peça regular vizinha.
    const proprio = !(especiais === undefined ? especiaisDoMes(ano, mes) : especiais)
      && !ocupados.has(dia) && !fer.has(mmdd(d)) && ![0, 6].includes(d.getUTCDay())
      && !ocupados.has(dia - 1) && !ocupados.has(dia + 1);
    if (proprio) {
      ocupados.add(dia);
      slots.push({ dia, formato: "Carrossel", gancho: nome });
      continue;
    }
    const antes = slots.filter((s) => !s.comemorativa && s.dia <= dia).sort((a, b) => b.dia - a.dia)[0];
    const depois = slots.filter((s) => !s.comemorativa && s.dia >= dia).sort((a, b) => a.dia - b.dia)[0];
    const alvo = antes && !antes.gancho ? antes : depois && !depois.gancho ? depois : null;
    if (alvo) alvo.gancho = nome;
  }

  // Datas especiais da planilha oficial (retrato versionado). "substitui" ocupa o espaço
  // regular do dia, mesmo que o dia esteja entre os mortos (24/12 e 31/12 de 2026);
  // "extra" acrescenta uma única peça, sem Stories de apoio (Stories seguem a régua própria).
  // A pauta é sugestiva: vai ao M01 como campanha e gancho; o M01 pode ajustar o enfoque.
  const esp = especiais === undefined ? especiaisDoMes(ano, mes) : especiais;
  if (esp === null && ano * 100 + mes >= 202612) {
    // Mês sem retrato da planilha: pendente, não monta com regra antiga.
    throw new Error(`a planilha de datas especiais não cobre ${String(mes).padStart(2, "0")}/${ano} — atualize calendario_especiais.json antes de montar o mês.`);
  }
  for (const linha of esp || []) {
    const especial = { ...linha, fonte: linha.fonte ?? ESPECIAIS.fonte.fileId + "@" + ESPECIAIS.fonte.modifiedTime };
    const slot = { dia: linha.dia, formato: linha.formato, gancho: linha.campanha, especial };
    if (linha.acao === "substitui") {
      const i = slots.findIndex((s) => s.dia === linha.dia);
      if (i >= 0) slots.splice(i, 1);
      const j = perdidos.findIndex((p) => p.dia === linha.dia);
      if (j >= 0) perdidos.splice(j, 1);
    }
    slots.push(slot);
  }

  slots.sort((a, b) => a.dia - b.dia);
  return { slots, perdidos };
}

// ---------------------------------------------------------------------------
// 2) EDITORIAL
// ---------------------------------------------------------------------------

async function editorialOficial(slots, ano, mes, pendentes = [], jaNoMes = []) {
  if (!slots.length) return [];
  const historico = await historicoEditorial();
  const cookie = await login();
  const base = process.env.COCKPIT_BASE || "https://abrev-cockpit.administradorabrev.workers.dev";
  const pecas = [];
  // AUTOCORREÇÃO (regra do Alan, 12/12/2026: ninguém revisa pauta). Pauta reprovada pelas
  // travas locais (repetição no mês, histórico, aderência ao varejo brasileiro) volta ao
  // Cockpit até 2 vezes, com o tema recusado em "anteriores" e um gancho dizendo o porquê.
  // Só depois disso fica pendente.
  const TENTATIVAS = 3;
  for (let index = 0; index < slots.length; index += 1) {
    const recusados = [];
    let aceita = null, ultimoMotivo = "";
    for (let tentativa = 1; tentativa <= TENTATIVAS && !aceita; tentativa += 1) {
      const slot = paraEditorial(slots[index]);
      if (recusados.length) {
        // Acervo com pouco material nacional: se o documento for de outro país, a pauta vira
        // comparação explícita com o Brasil (o tema precisa citar o varejo brasileiro).
        const ponte = recusados.some((r) => /estrangeiro/.test(r.motivo))
          ? " Se o documento disponível for de outro país, faça a pauta como lição para o varejo brasileiro: o tema deve citar o Brasil e dizer o que o varejo brasileiro aprende com aquele dado."
          : "";
        slot.gancho = [slot.gancho, "Pauta para o varejo BRASILEIRO, com dado recente." + ponte + " Não repita nem reformule: " + recusados.map((r) => `"${r.tema}" (${r.motivo})`).join("; ")].filter(Boolean).join(" — ");
      }
      const response = await fetch(new URL("/api/editorial/monthly",base), {
        method:"POST", headers:{cookie,"content-type":"application/json"},
        body:JSON.stringify({slots:[slot],ano,mes,anteriores:[...jaNoMes, ...pecas.map(p=>p.tema), ...recusados.map((r)=>r.tema)]})
      });
      const data = await response.json().catch(()=>({error:"O cockpit interrompeu o parecer (HTTP "+response.status+")."}));
      const dispensa = !!slots[index].especial?.dispensaLastro;
      if (!response.ok || !Array.isArray(data.pecas) || data.pecas.some(p=>(!dispensa&&!/^BIB_\d+$/.test(p.bib))||!/^[a-f0-9]{64}$/.test(p.prova))) {
        // Sem lastro, sem aprovação da A99 ou queda do cockpit: pede outra pauta para o mesmo dia.
        // O critério da A99 não muda; esgotadas as tentativas, a peça fica pendente.
        ultimoMotivo = String(data.error || "Pauta sem parecer A99 e nota oficial.").slice(0, 400);
        console.log(`Pauta de ${slots[index].dia}/${mes} sem aprovação (tentativa ${tentativa}/${TENTATIVAS}): ${ultimoMotivo.slice(0, 200)}`);
        if (![409, 502, 503, 504].includes(response.status)) break;
        continue;
      }
      // Travas locais. Trocar título ou formato não basta (Manual).
      const motivo = (() => {
        const repetida = data.pecas.find((p) => pecas.some((q) => temaParecido(p.tema, q.tema)) || jaNoMes.some((t) => temaParecido(p.tema, t)));
        if (repetida) return [repetida.tema, "tema repetido no mês"];
        for (const p of data.pecas) { const m = motivoSemAderencia(p.tema, ano); if (m) return [p.tema, m]; }
        for (const p of data.pecas) { const h = temaNoHistorico(p.tema, historico); if (h) return [p.tema, `tema já usado em ${h.data} (${h.canal}): "${h.tema}"`]; }
        return null;
      })();
      if (motivo) {
        recusados.push({ tema: motivo[0], motivo: motivo[1].split(":")[0] });
        ultimoMotivo = motivo[1] === "tema repetido no mês" ? `tema repetido no mês: "${motivo[0]}"` : motivo[1];
        console.log(`Pauta de ${slots[index].dia}/${mes} recusada (tentativa ${tentativa}/${TENTATIVAS}): ${ultimoMotivo.slice(0, 200)}`);
        continue;
      }
      aceita = data.pecas;
    }
    if (!aceita) {
      pendentes.push({ slot: slots[index], motivo: ultimoMotivo });
      console.log(`Pauta de ${slots[index].dia}/${mes} PENDENTE: ${ultimoMotivo.slice(0, 200)}`);
      continue;
    }
    pecas.push(...aceita);
    for (const item of aceita) console.log(`Pauta de ${item.dia}/${mes} aprovada pelo A99 · ${item.bib} · ${item.prova}`);
  }
  return pecas;
}

// O que vai ao planejamento (M01) por slot. Campos da planilha seguem o contrato combinado
// com o Cockpit (/api/editorial/monthly): campanha, pautaSugestiva, acao, observacao,
// dispensaLastro. O gancho repete campanha + pauta para a rota que ainda não lê os campos novos.
function paraEditorial(slot) {
  const { especial, ...base } = slot;
  if (!especial) return base;
  return { ...base, gancho: especial.campanha + " — pauta sugestiva: " + especial.pautaSugestiva,
    campanha: especial.campanha, pautaSugestiva: especial.pautaSugestiva, acao: especial.acao,
    observacao: especial.observacao, dispensaLastro: !!especial.dispensaLastro, hora: especial.hora };
}

const PALAVRAS_VAZIAS = new Set("a o as os de da do das dos e em no na nos nas para por com que um uma ao à".split(" "));
function palavras(t) {
  return new Set(String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !PALAVRAS_VAZIAS.has(w)).map((w) => w.replace(/s$/, "")));
}
// Retrato do Registro Mestre de Publicações (calendario/historico_publicacoes.json).
// Reserva da montagem mensal. A conciliação só trabalha sobre o Registro real.
export const HISTORICO = (() => {
  try {
    return JSON.parse(readFileSync(new URL("./calendario/historico_publicacoes.json", import.meta.url), "utf8")).temas || [];
  } catch { return []; }
})();

export async function historicoEditorial(ler = lerRegistro, avisar = console.warn) {
  try {
    const {historico, rows} = await ler();
    console.log(`E26 Registro Mestre · ${rows.length} publicações · ${historico.length} temas`);
    return historico;
  } catch (err) {
    const motivo = /^Google HTTP [0-9]{3}/.exec(err?.message)?.[0] || "leitura ou estrutura indisponível";
    avisar(`::warning::E26 REGISTRO MESTRE — ${motivo}. Reserva calendario/historico_publicacoes.json (${HISTORICO.length} temas).`);
    if (!HISTORICO.length) throw Error("E26 sem histórico online e sem reserva local válida");
    return HISTORICO;
  }
}

export function temaNoHistorico(tema, historico = HISTORICO) {
  return historico.find((h) => temaParecido(tema, h.tema)) || null;
}

export function temaParecido(a, b) {
  const A = palavras(a), B = palavras(b);
  if (!A.size || !B.size) return false;
  const comum = [...A].filter((w) => B.has(w)).length;
  return comum / Math.min(A.size, B.size) >= 0.6;
}

function tauth() {
  const key = process.env.TRELLO_KEY, token = process.env.TRELLO_TOKEN;
  if (!key || !token) throw new Error("TRELLO_KEY/TRELLO_TOKEN ausentes (.env).");
  return { key, token };
}

async function trello(path, params = {}, method = "GET") {
  const { key, token } = tauth();
  const qs = new URLSearchParams({ ...params, key, token });
  const res = await fetch(`${T}${path}?${qs}`, { method });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Trello ${method} ${path} ${res.status}: ${JSON.stringify(j)}`);
  return j;
}

const dd = (n) => String(n).padStart(2, "0");

// A descrição tem contrato com os outros scripts: `legendaDoCard` (art_routine e
// aprovacao) corta no primeiro marcador entre colchetes, então a legenda vem primeiro e
// tudo que é controle interno vem depois. `palavrasVisuais` procura a linha [VISUAL].
function montarDesc(peça, hoje, especial) {
  return [
    peça.legenda.trim(),
    "",
    `[VISUAL] ${peça.visual.trim()}`,
    peça.bib ? `[ACERVO] ${peça.bib} | A99 ${peça.prova}` : "[ACERVO] dispensado (saudação institucional) | A99 audita a arte",
    ...(especial ? [
      `[ESPECIAL] ${especial.data} | ${especial.campanha} | ${especial.acao} | planilha ${especial.fonte}`,
      `[HORARIO] ${especial.hora}`,
    ] : []),
    `[RASCUNHO] Pauta gerada automaticamente em ${hoje}. Mantido em Rascunho; não autoriza nem dispara publicação.`,
  ].join("\n");
}

async function criarCartao(nome, desc) {
  return trello("/cards", { idList: LIST_RASCUNHO, name: nome, desc, pos: "bottom" }, "POST");
}

// ---------------------------------------------------------------------------
// EXECUÇÃO
// ---------------------------------------------------------------------------

async function run({ somenteFontes, dryRun, refazer, modelo, plano, dias, mes, ano }) {
  if (somenteFontes && (!dryRun || dias?.length || modelo || plano)) throw Error("Use --somente-fontes apenas com --dry-run, sem filtros de dias, plano ou modelo.");
  let jaNoMes = [];
  let { slots, perdidos } = montarSlots(ano, mes, await calendarioDoMes(ano, mes));
  if (dias?.length) {
    slots = slots.filter((s) => dias.includes(s.dia));
    const faltam = dias.filter((d) => !slots.some((s) => s.dia === d));
    if (faltam.length) throw new Error(`--dias: ${faltam.join(", ")} não é peça do calendário de ${mes}/${ano}.`);
    const existentes = await trello(`/lists/${LIST_RASCUNHO}/cards`, { fields: "name" });
    slots = slots.filter((s) => {
      const ja = existentes.some((c) => c.name.startsWith(`${dd(s.dia)}/${dd(mes)} · `) && !/· Stories ·/.test(c.name) && !/· Comemorativo ·/.test(c.name));
      if (ja) console.log(`  ${dd(s.dia)}/${dd(mes)} já tem peça em Rascunho — não duplico.`);
      return !ja;
    });
    if (!slots.length) { console.log("Nada a criar."); return; }
    // Refazendo dias soltos: os temas já montados no mês também contam como repetição.
    jaNoMes = existentes.filter((c) => new RegExp(`^\\d{2}/${dd(mes)} · (?!Stories|Comemorativo)`).test(c.name)).map((c) => c.name.split(" · ").slice(2).join(" · "));
    refazer = true; // os dias pedidos não passam pelo filtro "mês já montado"
  }
  console.log(`${MESES[mes - 1]}/${ano}: ${slots.length} slot(s) no calendário.`);
  for (const s of slots) {
    console.log(`  ${dd(s.dia)}/${dd(mes)} · ${s.formato}${s.gancho ? ` · ${s.gancho}` : ""}`);
  }
  for (const p of perdidos) {
    console.log(`  (${dd(p.dia)}/${dd(mes)} · ${p.formato} não entra: feriado ou véspera)`);
  }
  if (!slots.length) throw new Error("o mês não rendeu nenhum slot — confira o calendário de feriados.");

  if (somenteFontes) {
    await historicoEditorial();
    console.log("DRY-RUN fontes · calendário montado sem solicitar parecer A99 ou criar cartões.");
    return;
  }
  if (plano) return;

  if (modelo) {
    const dir = join(AQUI, "cronograma");
    await mkdir(dir, { recursive: true });
    const arquivo = join(dir, `${ano}-${dd(mes)}.json`);
    const esqueleto = {
      mes, ano,
      pecas: slots.map((s) => ({
        dia: s.dia, formato: s.formato, gancho: s.gancho,
        tema: s.comemorativa?.tema || "", legenda: s.comemorativa?.legenda || "", visual: s.comemorativa?.visual || "", stories: "",
      })),
    };
    await writeFile(arquivo, JSON.stringify(esqueleto, null, 2) + "\n");
    console.log(`\nmodelo escrito em ${arquivo} — preencha tema/legenda/visual/stories.`);
    return;
  }

  // Preserve a pauta existente do mês e complete só os cumprimentos ausentes.
  if (!dryRun) {
    const existentes = await trello(`/lists/${LIST_RASCUNHO}/cards`, { fields: "name" });
    const doMes = existentes.filter((c) => new RegExp(`^\\d{2}\\/${dd(mes)}\\s*·`).test(c.name));
    if (doMes.length && !refazer) slots = slots.filter(slot => slot.comemorativa);
    if (slots.some(slot => slot.comemorativa)) {
      const list = await trello("/lists/" + LIST_RASCUNHO, { fields: "idBoard" });
      if (!list.idBoard) throw Error("Não foi possível conferir os cards comemorativos existentes.");
      const cards = await trello("/boards/" + list.idBoard + "/cards", { fields: "name,desc,due", filter: "all", limit: "1000" });
      if (!Array.isArray(cards) || cards.length >= 1000) throw Error("Histórico insuficiente para evitar cards comemorativos duplicados.");
      slots = slots.filter(slot => !slot.comemorativa || !cards.some(card =>
        (card.desc || "").split(/\r?\n/).includes("[COMEMORATIVA] " + slot.comemorativa.data) ||
        (card.name === dd(slot.dia) + "/" + dd(mes) + " · Comemorativo · " + slot.comemorativa.tema &&
          String(card.due || "").slice(0, 10) === slot.comemorativa.data)));
    }
    if (!slots.length) { console.log("Nenhuma pauta nova para criar."); return; }
  }

  const saudacao = (slot) => !!slot.especial?.dispensaLastro;
  const pendentes = [];
  const pecas = await editorialOficial(slots.filter(slot => !slot.comemorativa && !saudacao(slot)), ano, mes, pendentes, jaNoMes);
  // Peça pendente sai do lote; as demais seguem. Ela volta depois com --dias=<dia>.
  slots = slots.filter((s) => !pendentes.some((p) => p.slot.dia === s.dia));
  for (const slot of slots) if (slot.comemorativa) pecas.push(slot.comemorativa);
  for (const slot of slots.filter(saudacao)) {
    const texto = saudacaoInstitucional(slot.especial.campanha);
    if (!texto) throw new Error(`saudação "${slot.especial.campanha}" sem texto institucional aprovado — o dia ${dd(slot.dia)} fica pendente; nada foi criado.`);
    pecas.push({ ...texto, dia: slot.dia, bib: null, prova: null, stories: "" });
  }

  const porDia = new Map(pecas.map((p) => [Number(p.dia), p]));
  const faltando = slots.filter((s) => !porDia.has(s.dia));
  if (faltando.length) {
    throw new Error(`a pauta não cobre ${faltando.map((s) => dd(s.dia)).join(", ")} — nada foi criado.`);
  }

  // Campo vazio é pior que pauta ausente. Um tema em branco monta o título
  // "01/12 · Carrossel · ", que a regex do aprovacao.mjs NÃO casa — o cartão existiria no
  // quadro e ficaria invisível para o e-mail do dia 20, que é o pior resultado possível:
  // falha silenciosa num passo que ninguém revisita. É exatamente o estado do esqueleto
  // que --modelo escreve e ninguém preencheu.
  const vazios = ["tema", "legenda", "visual", "stories"];
  const incompletos = slots
    .map((s) => ({ s, falta: vazios.filter((c) => !((s.comemorativa || s.especial?.acao === "extra" || s.especial?.dispensaLastro) && c === "stories") && !String(porDia.get(s.dia)[c] || "").trim()) }))
    .filter((x) => x.falta.length);
  if (incompletos.length) {
    throw new Error(
      "pauta incompleta — nada foi criado:\n" +
      incompletos.map((x) => `  ${dd(x.s.dia)}/${dd(mes)} sem ${x.falta.join(", ")}`).join("\n"),
    );
  }

  const hoje = new Date().toLocaleDateString("pt-BR");
  let criados = 0;

  for (const slot of slots) {
    const p = porDia.get(slot.dia);
    const tema = String(p.tema).replace(/·/g, "-").trim();
    const titulo = `${dd(slot.dia)}/${dd(mes)} · ${slot.formato} · ${tema}`;
    if (slot.comemorativa) {
      const desc = [p.legenda, "", "[VISUAL] " + p.visual, "[COMEMORATIVA] " + p.data,
        "[RASCUNHO] Pauta gerada automaticamente. A arte deve passar pela auditoria do Cockpit."].join("\n");
      if (!dryRun) { await criarCartao(titulo, desc); criados++; }
      console.log((dryRun ? "DRY: " : "OK: ") + titulo);
      continue;
    }
    const tituloStories = `${dd(slot.dia)}/${dd(mes)} · Stories · apoio ${slot.formato === "Newsletter" ? "à" : "ao"} ${slot.formato} "${tema}"`;
    const descStories = montarDesc({ ...p, legenda: p.stories }, hoje);
    // Publicação extra da planilha não tem Stories: os Stories seguem a régua própria.
    // Saudação institucional também não (como as comemorativas antigas).
    const comStories = slot.especial?.acao !== "extra" && !slot.especial?.dispensaLastro;

    if (dryRun) {
      console.log(`\nDRY: ${titulo} · ${p.bib || "saudação institucional"}${p.prova ? " · A99 " + p.prova : ""}`);
      console.log(`     ${String(p.legenda).replace(/\n+/g, " ").slice(0, 120)}...`);
      console.log(`     [VISUAL] ${p.visual}`);
      if (slot.especial) console.log(`     [ESPECIAL] ${slot.especial.acao} · ${slot.especial.hora} · planilha ${slot.especial.fonte}`);
      if (comStories) console.log(`DRY: ${tituloStories}`);
      continue;
    }
    await criarCartao(titulo, montarDesc(p, hoje, slot.especial));
    if (comStories) await criarCartao(tituloStories, descStories);
    criados += comStories ? 2 : 1;
    console.log(`OK: ${titulo}`);

  }

  if (pendentes.length) {
    console.log(`\n${pendentes.length} peça(s) PENDENTE(S) — sem aprovação do A99 ou sem lastro. Refazer depois com --dias=${pendentes.map((p) => p.slot.dia).join(",")}:`);
    for (const p of pendentes) console.log(`  ${dd(p.slot.dia)}/${dd(mes)} · ${p.slot.formato} — ${p.motivo}`);
    process.exitCode = 1; // a execução fica vermelha no GitHub: alguém precisa olhar
  }
  console.log(dryRun
    ? `\n[DRY-RUN] ${slots.reduce((total, slot) => total + (slot.comemorativa || slot.especial?.acao === "extra" || slot.especial?.dispensaLastro ? 1 : 2), 0)} cartão(ões) seriam criados. Nada foi escrito no Trello.`
    : `\n${criados} cartão(ões) criados em Rascunho.`);

}

const args = process.argv.slice(2);
const arg = (n) => {
  const a = args.find((x) => x.startsWith(`--${n}=`));
  return a ? Number(a.split("=")[1]) : null;
};
// Sem --mes, o alvo é o mês SEGUINTE: o cronograma é montado antes do dia 15, para a
// rotina de artes encontrar os cards prontos quando rodar.
const hoje = new Date();
const proximo = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run({
  somenteFontes: args.includes("--somente-fontes"),
  dryRun: args.includes("--dry-run"),
  refazer: args.includes("--refazer"),
  modelo: args.includes("--modelo"),
  plano: args.includes("--plano"),
  // --dias=24,31: cria só esses dias (reconciliação de um mês já montado). Não duplica:
  // pula o dia que já tem peça de feed com o mesmo DD/MM.
  dias: (args.find((x) => x.startsWith("--dias=")) || "").slice(7).split(",").filter(Boolean).map(Number),
  mes: arg("mes") || Number(process.env.CRONOGRAMA_MES) || proximo.getMonth() + 1,
  ano: arg("ano") || Number(process.env.CRONOGRAMA_ANO) || proximo.getFullYear(),
}).catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
