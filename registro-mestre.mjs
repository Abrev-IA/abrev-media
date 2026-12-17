import read from 'read-excel-file/node';
import {googleEditorial} from './google-editorial.mjs';

const id='17irBwxfIIxK-wtrrhf8COe2DVlTTCbdKymIHRlrL7Mc';
const pub="'Publicações'!A:J", agenda="'Agenda futura'!A:H";
const fields=['Data','Canal','Formato','Tema','Pergunta central','Documentos do acervo (BIB/PESQ)','Card no Trello','ID no canal','Origem do registro','Observações'];
const future=['Data','Hora','Formato','Tema','Estado no Trello',...fields.slice(4,7)];
const norm=v=>String(v??'').normalize('NFC').trim().toLowerCase();
function check(ok){if(!ok)throw Error('Registro Mestre incompleto ou incompatível. Revisar antes de continuar.')}
function iso(s){
  const [d,m,y]=String(s).split('/'), key=[y,m,d].join('-');
  check(/^\d{4}-\d{2}-\d{2}$/.test(key)&&Number.isFinite(Date.parse(key))&&new Date(key).toISOString().startsWith(key));
  return key;
}
export function interpretarRegistro(publicadas,futuras){
  check(fields.every((v,i)=>publicadas?.[0]?.[i]===v)&&future.every((v,i)=>futuras?.[0]?.[i]===v));
  const historico=[], rows=publicadas.slice(1).filter(r=>r.some(norm));
  check(rows.length);
  for(const [lote,ag] of [[rows,false],[futuras.slice(1),true]]){
    for(const r of lote){
      if(!r.some(norm))continue;
      const situacao=ag?norm(r[4]):'publicado';
      if(ag&&!['rascunho','agendado','agendada','aprovado','aprovada'].includes(situacao)){
        check(['cancelado','cancelada','publicado','publicada','arquivado','arquivada'].includes(situacao));
        continue;
      }
      const data=iso(r[0]), tema=String(r[3]??'').trim();
      check(tema&&norm(r[2])&&(ag||norm(r[1])));
      if((/^stories$/i.test(r[2])&&/^apoio\b/i.test(tema))||/^feliz (natal|ano novo)!?$/i.test(tema)||r[9]==='Comemorativa')continue;
      if(!historico.some(h=>norm(h.tema)===norm(tema)))
        historico.push({data,tema,situacao,canal:ag?'Instagram e LinkedIn':r[1]});
    }
  }
  check(historico.length);
  return {historico,rows};
}
// Apenas leitura. Usa as duas abas da mesma exportação do Google Drive.
export async function registroDrive(get){
  get??=await googleEditorial('drive.readonly');
  const file=await get(id+'/export?mimeType=application%2Fvnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const bytes=Buffer.from(await file.arrayBuffer());
  const tabs=await Promise.all(['Publicações','Agenda futura'].map(async sheet=>{
    const rows=await read(bytes,{sheet});
    for(const row of rows.slice(1)){
      if(row[0] instanceof Date)row[0]=row[0].toISOString().slice(0,10).split('-').reverse().join('/');
      // IDs longos como números podem ter sido arredondados pelo Excel.
      check(row[7]==null||typeof row[7]==='string');
    }
    return rows;
  }));
  const dados=interpretarRegistro(...tabs);
  console.log(`E26 Drive XLSX · ${dados.rows.length} publicações · ${tabs[1].length-1} linhas de agenda · ${dados.historico.length} temas`);
  return dados;
}

export async function lerRegistro(api,{alternativa=registroDrive,autenticar=googleEditorial}={}){
  const somenteLeitura=!api;
  api??=await autenticar('spreadsheets.readonly');
  const qs=new URLSearchParams([['ranges',pub],['ranges',agenda],['valueRenderOption','FORMATTED_VALUE']]);
  let response;
  try { response=await api(id+'/values:batchGet?'+qs); }
  catch(err){
    if(!somenteLeitura || err.status!==403 || err.reason!=='SERVICE_DISABLED')throw err;
    console.warn('::warning::E26 Sheets HTTP 403 SERVICE_DISABLED. Consultando o Registro real pelo Drive, somente leitura.');
    return alternativa();
  }
  const {valueRanges}=await response.json();
  return interpretarRegistro(valueRanges?.[0]?.values,valueRanges?.[1]?.values);
}

const br=t=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo'}).format(new Date(t));
function keys(row){
  const channel=norm(row[1]);
  const ids=String(row[7]??'').split(',').map(x=>x.trim().replace(/^urn:li:(?:share|ugcPost|activity):/,'')).filter(Boolean);
  return [...ids.map(v=>channel+'/id/'+v),...(row[6]?[channel+'/card/'+norm(row[6])]:[])];
}
const seen=rows=>new Set(rows.flatMap(keys));
export async function planejar(rows,cards,comentarios){
  const known=seen(rows),values=[];
  let pendentes=0;
  for(const c of cards){
    check(/^[a-f0-9]{24}$/.test(c.id));
    const desc=String(c.desc||'');
    for(const [,channel,detail] of desc.matchAll(/^\[CANAL\] (instagram|linkedin) publicado(?: ([^\r\n]*))?\r?$/gm)){
      const ig=channel==='instagram';
      const proof=ig?/^(\d+(?:,\d+)*) (\d{4}-\d\d-\d\dT[\d:.]+Z)$/.exec(detail):/\b(urn:li:(?:share|ugcPost|activity):\d+)\b/.exec(detail);
      const row=['',ig?'Instagram':'LinkedIn','','','','',c.id,proof?.[1]??'','Esteira ABREV / Trello',''];
      const ids=keys(row);
      if(ids.some(k=>known.has(k)))continue;
      const title=/^\d{2}\/\d{2}\s*·\s*([^·]+?)\s*·\s*(.+)$/.exec(c.name);
      if(!title||!proof||!title[2].trim()){pendentes++;continue}
      let time=proof[2];
      if(!ig){
        const actions=await comentarios(c.id);
        time=actions.find(a=>{
          const t=a.data?.text||'';
          return /LinkedIn: publicado/i.test(t)&&t.match(/urn:li:(?:share|ugcPost|activity):\d+/g)?.includes(proof[1]);
        })?.date;
      }
      if(!time||!Number.isFinite(Date.parse(time))){pendentes++;continue}
      row[0]=br(time);
      row[2]=title[1].trim();
      row[3]=title[2].trim();
      row[5]=/^\[ACERVO\] ((?:BIB|PESQ)_\d+)\b/m.exec(desc)?.[1]??'';
      if(/^\[(?:COMEMORATIVA\]|ACERVO\] dispensado)/m.test(desc))row[9]='Comemorativa';
      values.push(row);
      ids.forEach(k=>known.add(k));
    }
  }
  return {values,pendentes};
}
export async function reconciliar(api,cards,comentarios,escrever=false){
  if(escrever && !api)throw Error("Escrita exige cliente Sheets");
  const {rows}=await lerRegistro(api);
  const {values,pendentes}=await planejar(rows,cards,comentarios);
  if(escrever&&values.length){
    const fresh=await lerRegistro(api);
    if(JSON.stringify(fresh.rows)!==JSON.stringify(rows))throw Error('Registro mudou durante a conferência');
    const path=id+'/values/'+encodeURIComponent(pub)+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS';
    const result=await (await api(path,{values})).json();
    check(result.updates?.updatedRows===values.length);
    const after=await lerRegistro(api);
    for(const row of values)check(after.rows.filter(r=>r[6]===row[6]&&r[7]===row[7]&&r[1]===row[1]&&r[3]===row[3]).length===1);
  }
  return {modo:escrever?'escrita':'simulação',linhas:values.length,pendentes};
}
