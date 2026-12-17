import {appendFile,mkdir} from "node:fs/promises";
import read from "read-excel-file/node";
import {createHash} from "node:crypto";
import {ESPECIAIS, especiaisDoMes, saudacaoInstitucional} from "./calendario_regras.mjs";
import {googleEditorial} from "./google-editorial.mjs";

const id=ESPECIAIS.fonte.fileId;
const header=["Publicar em","Mês","Dia da semana","Encaixe na régua","Campanha / data","Pauta sugestiva","Formato","Hora • BRT","Ação no feed","Observação de programação"];
const txt=v=>String(v??"").trim();
class ErroCalendario extends Error {}
function check(ok,motivo){if(!ok)throw new ErroCalendario(motivo);}
export function interpretar(rows) {
  const h=rows.findIndex(r=>txt(r[1])===header[0]);
  check(h>=0 && header.every((key,i)=>txt(rows[h][i+1])===key),"cabeçalho ausente ou alterado");
  const linhas=[], datas=new Set();
  for (let i=h+1;i<rows.length;i++) {
    const r=rows[i], linha="linha "+(i+1)+" — ";
    const [,date,,,,nome,tema,formato,horaBr,action,obs]=r;
    // As notas de rodapé são células mescladas, sem campanha ou pauta.
    if(!r.slice(2).some(txt) && (!txt(date)||typeof date==="string"&&!/^\d/.test(date))) continue;
    check(date instanceof Date && date.getUTCHours()===0 && horaBr instanceof Date && Number.isFinite(+horaBr),linha+"data ou hora inválida");
    const data=date.toISOString().slice(0,10), hora=horaBr.toISOString().slice(11,16);
    const campanha=txt(nome), pautaSugestiva=txt(tema), observacao=txt(obs);
    const acao=new Map([["Substitui post regular","substitui"],["Publicação extra","extra"]]).get(txt(action));
    check(!datas.has(data),linha+"data repetida");
    check(data>=ESPECIAIS.cobertura.de && data<=ESPECIAIS.cobertura.ate,linha+"fora da cobertura");
    check(campanha && pautaSugestiva,linha+"campanha ou pauta ausente");
    check(["Carrossel","Estático"].includes(formato),linha+"formato inválido");
    check(acao,linha+"ação inválida");
    check(hora===(acao==="extra"?"10:00":"19:00") && !horaBr.getUTCSeconds(),linha+"hora incompatível com a ação");
    const dispensaLastro=!!saudacaoInstitucional(campanha) &&
      ESPECIAIS.linhas.some(l=>l.data===data && l.campanha===campanha && l.dispensaLastro) &&
      observacao.includes("Saudação institucional: dispensa respaldo técnico.");
    linhas.push({data,campanha,pautaSugestiva,formato,hora,acao,observacao,dispensaLastro});
    datas.add(data);
  }
  check(linhas.length>0,"aba sem datas");
  return linhas;
}

export async function baixarCalendario(){
  const get=await googleEditorial("drive.readonly");
  const meta=await (await get(id+"?fields=modifiedTime,md5Checksum,size&supportsAllDrives=true")).json();
  if(!(Number(meta.size)>0 && Number(meta.size)<=4*1024*1024))throw Error("Tamanho inválido");
  const bytes=Buffer.from(await (await get(id+"?alt=media&supportsAllDrives=true")).arrayBuffer());
  if(createHash("md5").update(bytes).digest("hex")!==meta.md5Checksum)throw Error("Versão divergente");
  return {bytes,modifiedTime:meta.modifiedTime};
}
async function registrar(evento){
  const dir=new URL("./calendario/",import.meta.url);
  await mkdir(dir,{recursive:true});
  await appendFile(new URL("e25-reserva.jsonl",dir),JSON.stringify(evento)+"\n");
}

export async function calendarioDoMes(ano,mes,baixar=baixarCalendario,log=console.warn,
  {ler=read,gravar=registrar}={}){

  const reserva=especiaisDoMes(ano,mes);
  if(reserva===null)return null;
  let rows,modifiedTime;
  try{
    const file=await baixar();
    modifiedTime=new Date(file.modifiedTime).toISOString();
    rows=await ler(file.bytes,{sheet:"Calendário"});
  }catch(e){
    const aviso=/^Google HTTP (403|404)/.test(e.message)?e.message.slice(0,15):"Drive ou XLSX indisponível";
    log("::warning::E25 "+aviso+"; usando reserva "+ESPECIAIS.fonte.modifiedTime);
    return reserva;
  }
  let linhas;
  try {
    linhas=interpretar(rows);
  } catch (e) {
    const motivo=e instanceof ErroCalendario ? e.message : "estrutura de linha inválida";
    const evento={quando:new Date().toISOString(),ano,mes,arquivo:id,modifiedTime,motivo,reserva:ESPECIAIS.fonte.modifiedTime};
    log(`::warning::E25 RESERVA ATIVADA — Calendário ${mes}/${ano}, ${motivo}. Usando calendario_especiais.json de ${evento.reserva}.`);
    try { await gravar(evento); }
    catch { log("::warning::E25 falhou ao registrar em calendario/e25-reserva.jsonl. Mantida a reserva."); }
    return reserva;
  }
  console.log("E25 Drive "+id+"@"+modifiedTime+" · "+linhas.length+" datas");
  return linhas.filter(l=>l.data.startsWith(ano+"-"+String(mes).padStart(2,"0")+"-"))
    .map(l=>({...l,dia:Number(l.data.slice(-2)),fonte:id+"@"+modifiedTime}));
}
