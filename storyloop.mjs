// storyloop — aplica o loop de quatro batidas (risco, pergunta, contrapé, re-gancho) às
// peças curtas da ABREV, sem chamar IA e sem custo de crédito.
//
// Por que existe: a legenda aprovada pelo parecer editorial (A99) NÃO pode ser reescrita aqui
// — `art_routine` compara o texto do card com o parecer byte a byte e bloqueia a peça se
// divergir. Então este módulo não mexe no texto publicado. Ele faz duas coisas que são
// legítimas do lado da arte:
//
//   1. ESCOLHE qual frase da legenda vira o subtítulo gravado na capa do Reel. Antes era
//      cegamente a primeira frase; em peça institucional a primeira frase costuma ser a
//      premissa ("Ninguém escolhe uma loja pela devolução") e o dado — que é o motivo da
//      peça existir — fica na quinta, depois do texto já ter fechado.
//   2. AUDITA a legenda e aponta onde a retenção vaza, para a revisão humana e para o
//      parecer editorial do cockpit.
//
// Regras em .claude/skills/story-loop-abrev/SKILL.md. Nada aqui inventa texto: só seleciona
// e mede o que já foi aprovado.

// Hashtags, marcadores internos e linhas de controle não são narrativa.
function limpar(texto) {
  return String(texto || "")
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l) && !/^\s*\[/.test(l))
    .join(" ")
    .replace(/\s+/g, " ")
    // Na prática as hashtags vêm NA MESMA linha do texto, não numa linha própria (é assim que
    // o parecer editorial escreve), então o filtro de linha acima não as pega. Sem isto elas
    // viram uma "frase morta" em toda peça e sujam o parecer.
    .replace(/(?:\s#[^\s#]+)+\s*$/u, "")
    .trim();
}

// Quebra por frase. O lookbehind cobre ponto, interrogação e exclamação seguidos de espaço;
// o travessão da casa (—) não encerra frase, por isso não entra aqui.
export function frases(texto) {
  return limpar(texto)
    .split(/(?<=[.!?])\s+/)
    .map((f) => f.trim())
    .filter(Boolean);
}

const RE_DADO = /\d+(?:[.,]\d+)?\s*%|\b\d{2,}\b|\bR\$\s*\d/;
const RE_RISCO = /\bperde|perda|custa|custo|deixa de|não volta|frustr|atrito|preju|risco|avari|trava|falha/i;
// Atencao: \b nao casa antes de letra acentuada em JS (e nao e \w), por isso o fecho
// e detectado por delimitador explicito (inicio, espaco ou travessao) e nao por \b.
const RE_FECHO = /(?:^|[\s—-])(?:é o que|por isso|no fim|em resumo|resumindo|ou seja|portanto)\s/i;
const RE_PERGUNTA = /\?$/;

// Nota de cada frase como abertura de loop. Não é estilo: mede o que a skill chama de
// "payload" (dado auditado) e de "risco" (o que se perde), que são as duas coisas que
// seguram quem assiste. O fecho é penalizado porque encerrar é exatamente o que faz sair.
function nota(frase, i, total) {
  let n = 0;
  if (RE_PERGUNTA.test(frase)) n += 3;
  if (RE_DADO.test(frase)) n += 3;
  if (RE_RISCO.test(frase)) n += 2;
  if (i === 0) n += 1;                       // desempate: na dúvida, a abertura do autor
  if (RE_FECHO.test(frase)) n -= 3;
  if (i === total - 1 && total > 2) n -= 1;  // última frase é fecho por posição
  if (frase.length < 25) n -= 2;             // curta demais para carregar contexto
  if (frase.length > 140) n -= 1;            // não cabe gravada na capa
  return n;
}

// A frase da legenda que melhor abre o loop — é o que vai gravado na capa do Reel.
// Empate fica com a primeira: sem motivo claro, respeita a ordem do redator.
export function ganchoDaLegenda(legenda, { max = 120 } = {}) {
  const fs = frases(legenda);
  if (!fs.length) return "";
  let melhor = 0, melhorNota = -Infinity;
  fs.forEach((f, i) => {
    const n = nota(f, i, fs.length);
    if (n > melhorNota) { melhorNota = n; melhor = i; }
  });
  return cortar(fs[melhor], max);
}

// Corta sem partir palavra: prefere uma fronteira de oração (vírgula, ponto e vírgula,
// dois-pontos, travessão) e só depois o último espaço. Gravado na capa do Reel, "devolver
// o val" é pior que uma frase curta.
function cortar(frase, max) {
  if (frase.length <= max) return frase;
  const janela = frase.slice(0, max);
  const clausula = Math.max(janela.lastIndexOf(","), janela.lastIndexOf(";"),
                            janela.lastIndexOf(":"), janela.lastIndexOf("—"));
  const corte = clausula > max * 0.5 ? clausula : janela.lastIndexOf(" ");
  return frase.slice(0, corte > 0 ? corte : max).replace(/[\s,;:—-]+$/, "");
}

// Marca cada frase e diz onde está o dado. Serve à revisão humana: o parecer sai em texto,
// não em nota, porque quem lê precisa saber QUAL frase trocar.
export function auditar(legenda) {
  const fs = frases(legenda);
  const marcas = fs.map((f, i) => {
    if (RE_PERGUNTA.test(f)) return "Q";
    if (RE_DADO.test(f)) return "DADO";
    if (RE_FECHO.test(f)) return "Q-";
    if (RE_RISCO.test(f)) return "RISCO";
    return i === 0 ? "Q" : "MORTA";
  });
  const fecho = marcas.indexOf("Q-");
  const dado = marcas.indexOf("DADO");
  const alertas = [];
  // O defeito nº 1 das peças da ABREV: o número entra depois do texto já ter fechado.
  if (dado >= 0 && fecho >= 0 && dado > fecho)
    alertas.push(`payload na frase ${dado + 1}, depois do fecho (frase ${fecho + 1}) — o dado chega quando o leitor já saiu`);
  if (dado < 0) alertas.push("sem dado auditado no texto — peça de tese, o loop se fecha no risco");
  const mortas = marcas.map((m, i) => (m === "MORTA" ? i + 1 : 0)).filter(Boolean);
  if (mortas.length) alertas.push(`frases sem função no loop: ${mortas.join(", ")}`);
  return { frases: fs, marcas, alertas, gancho: ganchoDaLegenda(legenda) };
}

// ---- CLI ----
// node storyloop.mjs "<legenda>"                     audita um texto
// node storyloop.mjs --mes <cronograma.json>         audita o mês inteiro
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const [a, b] = process.argv.slice(2);
  const relatorio = (titulo, texto) => {
    const r = auditar(texto);
    console.log(`\n── ${titulo}`);
    r.frases.forEach((f, i) => console.log(`  ${String(i + 1).padStart(2)} ${r.marcas[i].padEnd(5)} ${f}`));
    r.alertas.forEach((x) => console.log(`  ⚠ ${x}`));
    console.log(`  gancho: "${r.gancho}"`);
  };
  if (a === "--mes" && b) {
    const { readFile } = await import("node:fs/promises");
    const d = JSON.parse(await readFile(b, "utf8"));
    for (const p of d.pecas || []) {
      if (!p.legenda) continue;
      relatorio(`${String(p.dia).padStart(2, "0")}/${d.mes} · ${p.formato} · ${p.tema}`, p.legenda);
    }
  } else if (a) {
    relatorio("texto", a);
  } else {
    console.log('uso: node storyloop.mjs "<legenda>"  |  node storyloop.mjs --mes <cronograma.json>');
  }
}
