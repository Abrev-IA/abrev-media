// Regras do calendário da ABREV — fonte única.
//
// O agendar.mjs usa estas tabelas para pôr data e hora nas pautas aprovadas, e o
// calendario_feed.mjs as publica junto do calendário, para o cockpit mostrar a regra que
// gerou cada mês. Estavam espalhadas (no código e num .md) e por isso já divergiram uma
// vez: o carrossel mudou de 12h30 para 19h entre outubro e novembro sem ninguém atualizar
// a documentação. Mudou a regra? Muda aqui, e as duas pontas acompanham.

// Horário de Brasília. Prática medida nos `due` de novembro/2026.
export const HORARIO_PECA = { "reel+card": "19:00", reel: "19:00", carrossel: "19:00", estatico: "19:00", newsletter: "08:00", comemorativo: "10:00" };

// Story de apoio. 12h30 é o story que ANTECIPA o carrossel das 19h — por isso difere.
export const HORARIO_STORY = { "reel+card": "19:00", reel: "19:00", carrossel: "12:30", estatico: "12:30", newsletter: "08:00" };

// Régua aprovada em 09/12/2026 (Manual de Marketing, seção 01): a hora do Story depende do
// DIA DA SEMANA, não do formato. Terça 12h30 (antecipa o carrossel das 19h); quinta 19h
// (junto do carrossel, no espaço que era do Reel); newsletter 8h. Outro dia: tabela acima.
export function horarioStory(diaSemana, apoio) {
  if (apoio === "newsletter") return HORARIO_STORY.newsletter;
  if (diaSemana === 2) return "12:30";
  if (diaSemana === 4) return "19:00";
  return HORARIO_STORY[apoio] || null;
}

// ---------------------------------------------------------------------------
// Datas especiais e campanhas: RETRATO versionado da aba "Calendário" da planilha oficial
// (calendario_especiais.json, com fileId e modifiedTime). A planilha governa as exceções do
// feed: "substitui" ocupa o espaço regular do dia; "extra" acrescenta uma única peça.
// No período coberto, feriado fora da planilha NÃO gera saudação automática.
import { readFileSync } from "node:fs";
export const ESPECIAIS = JSON.parse(readFileSync(new URL("./calendario_especiais.json", import.meta.url), "utf8"));

// Saudações institucionais da planilha (dispensam lastro). Enquanto a rota editorial do
// Cockpit não lê os campos da planilha, o texto é o institucional já aprovado (os mesmos
// de COMEMORACOES), sem passar pelo planejador; a A99 audita a ARTE na rotina de artes.
const SAUDACOES = { "Natal": "12-25", "Feliz Ano-Novo": "01-01", "Dia do Trabalho": "05-01" };
export function saudacaoInstitucional(campanha) {
  const m = COMEMORACOES[SAUDACOES[campanha]];
  return m ? { tema: m.tema, legenda: m.legenda, visual: m.visual } : null;
}

export function dentroDaCobertura(dataIso) {
  return dataIso >= ESPECIAIS.cobertura.de && dataIso <= ESPECIAIS.cobertura.ate;
}

// Linhas do mês. Lança se o mês não estiver inteiramente coberto pelo retrato: melhor o mês
// ficar pendente do que montar a pauta sem conferir a planilha.
export function especiaisDoMes(ano, mes) {
  const dd = n => String(n).padStart(2, "0");
  const ini = ano + "-" + dd(mes) + "-01", fim = ano + "-" + dd(mes) + "-" + dd(new Date(Date.UTC(ano, mes, 0)).getUTCDate());
  if (!dentroDaCobertura(ini) || !dentroDaCobertura(fim)) return null;
  return ESPECIAIS.linhas.filter(l => l.data.startsWith(ano + "-" + dd(mes) + "-"))
    .map(l => ({ ...l, dia: Number(l.data.slice(8, 10)) }));
}

function mensagemInstitucional(tema, legenda) {
  return {
    tema,
    legenda,
    visual: "Composição tipográfica com a paleta e o logo oficial da ABREV. Texto da arte: " + tema,
  };
}

const COMEMORACOES = {
  "01-01": {
    tema: "Feliz Ano Novo!",
    legenda: "A ABREV deseja um feliz ano novo a quem faz o varejo e a logística reversa acontecerem. Que seja um ano de boas parcerias, aprendizado e novas conquistas.",
    visual: "Composição tipográfica com a paleta e o logo oficial da ABREV. Texto da arte: Feliz Ano Novo!",
  },
  "12-25": {
    tema: "Feliz Natal!",
    legenda: "A ABREV deseja um Feliz Natal a associados, parceiros e profissionais do varejo e da logística reversa. Que seja um tempo de descanso e bons encontros.",
    visual: "Composição tipográfica com a paleta e o logo oficial da ABREV. Texto da arte: Feliz Natal!",
  },
  "04-21": mensagemInstitucional("Tiradentes", "Neste 21 de abril, a ABREV relembra Tiradentes e convida à reflexão sobre cidadania e participação na vida pública."),
  "05-01": mensagemInstitucional("Dia do Trabalho", "A ABREV homenageia quem trabalha no varejo e na logística reversa. Nosso reconhecimento a quem atende, coleta, transporta, faz a triagem e ajuda a dar destino aos produtos devolvidos."),
  "09-07": mensagemInstitucional("Independência do Brasil", "Neste 7 de setembro, a ABREV celebra a Independência do Brasil e reconhece quem trabalha todos os dias para construir um país mais justo e colaborativo."),
  "10-12": mensagemInstitucional("Nossa Senhora Aparecida", "Neste 12 de outubro, a ABREV deseja um feriado de paz a quem celebra Nossa Senhora Aparecida e a todas as famílias."),
  "11-02": mensagemInstitucional("Dia de Finados", "Neste Dia de Finados, a ABREV se solidariza com quem sente saudade e deseja serenidade a todas as famílias."),
  "11-15": mensagemInstitucional("Proclamação da República", "Neste 15 de novembro, a ABREV relembra a Proclamação da República e a importância da participação cidadã."),
  "11-20": mensagemInstitucional("Dia da Consciência Negra", "A ABREV reconhece a contribuição da população negra para a história, a cultura e o trabalho no Brasil. A igualdade racial e o combate ao racismo exigem compromisso todos os dias."),
};

const PAIXAO_DE_CRISTO = mensagemInstitucional("Paixão de Cristo", "Nesta Sexta-feira Santa, a ABREV deseja um dia de paz e reflexão a quem celebra a data e a todas as famílias.");
export const FERIADOS_FIXOS = Object.keys(COMEMORACOES).sort();
const DIA = 86400000;

// Páscoa gregoriana (Meeus/Jones/Butcher), calculada em UTC.
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(ano, mes - 1, dia);
}

export function mmdd(d) {
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function datasMoveis(ano) {
  const domingo = pascoa(ano);
  return {
    paixaoDeCristo: mmdd(new Date(domingo - 2 * DIA)),
    pontosFacultativos: [-48, -47, 60].map(dias => mmdd(new Date(domingo + dias * DIA))),
  };
}

export function publicacaoComemorativa(ano, mes, dia) {
  const dd = n => String(n).padStart(2, "0");
  const data = dd(mes) + "-" + dd(dia);
  if (dentroDaCobertura(ano + "-" + data)) return null; // a planilha governa este período
  const mensagem = COMEMORACOES[data] ?? (data === datasMoveis(ano).paixaoDeCristo ? PAIXAO_DE_CRISTO : null);
  return mensagem ? { ...mensagem, dia, formato: "Comemorativo", data: ano + "-" + data } : null;
}

export function comemorativaDoCartao(card) {
  const marcador = /^\[COMEMORATIVA\] (20\d\d)-(\d\d)-(\d\d)$/m.exec(card.desc || "");
  if (!marcador) return null;
  const [ano, mes, dia] = marcador.slice(1).map(Number);
  const pauta = publicacaoComemorativa(ano, mes, dia); // null no período da planilha: o card antigo não é mais agendado
  const nome = marcador[3] + "/" + marcador[2] + " · Comemorativo · " + pauta?.tema;
  const legenda = card.desc.split(/\r?\n\s*\[/)[0].trim();
  const visual = /^\[VISUAL\] (.+)$/m.exec(card.desc)?.[1]?.trim();
  if (!pauta || card.name !== nome || legenda !== pauta.legenda || visual !== pauta.visual) return null;
  return pauta;
}

// ADERÊNCIA AO VAREJO BRASILEIRO (regra do Alan, 12/12/2026: a esteira se corrige sozinha,
// sem revisão humana de pauta). A A99 aprovou em jan/2027 temas sobre Reino Unido, EUA com
// dados de 2018 e Panamá. Pauta sobre mercado estrangeiro só passa se fizer a ponte com o
// Brasil no próprio tema; dado com ano a mais de 3 anos do mês da peça não passa.
const ESTRANGEIROS = /\b(reino unido|ingl[ae]\w*|britanic\w*|europ\w*|uniao europeia|estados unidos|eua|norte-american\w*|american[oa]s?|chin[ae]\w*|india|indian[oa]s?|japa\w*|panam\w*|mexic\w*|argentin\w*|chile|chilen\w*|colombi\w*|canad\w*|aleman\w*|alema[oe]s?|franca|frances\w*|espanh\w*|portugal|portugues[ae]s?|italia\w*|suec\w*|australi\w*|asia\w*|africa\w*|latino-american\w*|america latina|internaciona\w*|global|mundial|exterior|exporta\w*)\b/;
const BRASIL = /\b(brasil|brasileir[oa]s?)\b/;
const semAcento = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export function motivoSemAderencia(tema, ano) {
  const t = String(tema || ""), n = semAcento(t);
  if (ESTRANGEIROS.test(n) && !BRASIL.test(n)) return `tema sobre mercado estrangeiro sem ponte com o varejo brasileiro: "${t}"`;
  for (const m of t.matchAll(/\b(19\d{2}|20\d{2})\b/g)) if (Number(ano) - Number(m[1]) > 3) return `dado antigo (${m[1]}) no tema: "${t}"`;
  return null;
}

export const BRT_PARA_UTC = 3; // Brasília não tem horário de verão desde 2019

// APROVAÇÃO TÁCITA (decisão do Alan, 22/11/2026): sem manifestação, a pauta está aprovada.
// O e-mail do dia 20 não pede aval — avisa o que vai ao ar e abre prazo para objeção.
//
// O PRAZO É O QUE TORNA ISSO SEGURO. Sem ele, "silêncio aprova" vira "aprovado no instante
// em que o card existe", e ninguém teria tempo de se manifestar. Pautas do mês M ficam
// aprovadas a partir deste dia do mês M-1.
export const PRAZO_OBJECAO_DIA = 25;

// Quem discorda, responde o e-mail; quem lê a resposta marca o card com esta etiqueta. Ela
// segura a peça em DOIS pontos: o agendamento não a agenda, e o publisher não a publica
// mesmo que já esteja em Agendado — então objeção tardia também é respeitada.
export const ETIQUETA_OBJECAO = "Ajustar";

// Atalho opcional: card com esta etiqueta é agendado antes do prazo acabar.
export const ETIQUETA_APROVADO = "Aprovado";

// Texto legível das regras, para quem abrir o calendário daqui a três meses saber como
// ele foi montado. É conteúdo, não código: pode ser editado à vontade.
export const REGRAS = {
  atualizado_em: "2026-12-10",
  cadencia: "Régua de 09/12/2026: terça carrossel 19h com Story 12h30; quinta carrossel 19h com Story 19h (no lugar do Reel); 2ª e 4ª sextas newsletter e Story 8h.",
  feriados_comemorativos: "No período coberto pela planilha de datas especiais (dez/2026 a dez/2027), feriado fora da planilha não gera saudação. A planilha diz o que substitui um post regular e o que é publicação extra. Fora desse período vale a lista institucional antiga.",
  planilha: "Retrato em calendario_especiais.json (fileId " + ESPECIAIS.fonte.fileId + ", versão " + ESPECIAIS.fonte.modifiedTime + ").",
  horarios_brt: {
    "Comemorativo": HORARIO_PECA.comemorativo,
    "Carrossel": HORARIO_PECA.carrossel,
    "Reel": HORARIO_PECA.reel,
    "Reel+Card": HORARIO_PECA["reel+card"],
    "Newsletter": HORARIO_PECA.newsletter,
    "Estático (datas especiais)": "hora da planilha",
    "Stories de apoio — terça": "12:30",
    "Stories de apoio — quinta": "19:00",
    "Stories de apoio a Carrossel": HORARIO_STORY.carrossel,
    "Stories de apoio a Reel": HORARIO_STORY.reel,
    "Stories de apoio a Newsletter": HORARIO_STORY.newsletter,
  },
  ciclo: [
    "Dia 12 — cronograma.mjs cria as pautas do mês seguinte em Rascunho, SEM data.",
    "Dias 15 a 20 — art_routine.mjs gera as artes e anexa aos cards.",
    "Dia 20 — aprovacao.mjs envia o cronograma por e-mail, como AVISO: o que vai ao ar no mês seguinte.",
    "Até o dia 25 — quem discordar de alguma pauta responde o e-mail; a pauta recebe a etiqueta \"Ajustar\".",
    "Dia 25 — sem manifestação, o mês está aprovado (aprovação tácita).",
    "agendar.mjs — a partir do dia 25, põe data e hora pela tabela acima e move para Agendado.",
    "publisher.mjs — publica no horário e move para Publicado.",
  ],
  convencao_do_card: "Título \"DD/MM · Formato · Tema\". Legenda até o primeiro marcador; depois vêm [RASCUNHO], [VISUAL] e notas internas, que nunca são publicadas.",
  aprovacao: "Tácita: sem manifestação até o dia 25, a pauta do mês seguinte está aprovada. O e-mail do dia 20 serve para quem quiser discordar.",
  travas: [
    "Card sem data em Rascunho não publica: é a trava do cronograma.",
    "Antes do dia 25, nada do mês seguinte é agendado — o prazo de manifestação está aberto.",
    "Card com a etiqueta \"Ajustar\" não é agendado nem publicado, em nenhuma etapa.",
    "Story só vai se o post do mesmo dia for — exceto a que anuncia a newsletter.",
  ],
  limites: [
    "Enquete e caixa de perguntas em story não são publicáveis pela API: ficam no app.",
    "LinkedIn ainda não publica automaticamente: aguarda aprovação do app pelo LinkedIn.",
  ],
};
