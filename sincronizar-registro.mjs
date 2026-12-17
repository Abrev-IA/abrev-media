import {googleEditorial} from './google-editorial.mjs';
import {reconciliar} from './registro-mestre.mjs';

async function trello(path){
  const {TRELLO_KEY:key,TRELLO_TOKEN:token}=process.env;
  if(!key||!token)throw Error('Acesso ao Trello indisponível');
  const r=await fetch('https://api.trello.com/1/'+path,{
    headers:{Authorization:`OAuth oauth_consumer_key="${key}", oauth_token="${token}"`},
    redirect:'error',signal:AbortSignal.timeout(15000)
  });
  if(!r.ok)throw Error('Trello HTTP '+r.status);
  const data=await r.json();
  if(!Array.isArray(data)||data.length>=1000)throw Error('Lote incompleto. Conferir paginação do Trello');
  return data;
}

const escrever=process.env.E26_ESCRITA==='true'&&process.env.GITHUB_ACTIONS==='true'
  &&process.env.GITHUB_REF==='refs/heads/main'&&process.env.GITHUB_REPOSITORY==='Abrev-IA/abrev-media';
const api=escrever?await googleEditorial('spreadsheets'):undefined;
const cards=await trello('boards/6ad43ecb6c7bed6dd663915a/cards/all?fields=name,desc&limit=1000');
const result=await reconciliar(api,cards,id=>trello('cards/'+id+'/actions?filter=commentCard&limit=1000'),escrever);
console.log('E26',result,'cartões lidos',cards.length);
if(result.pendentes)console.warn('::warning::E26 há confirmações sem título, ID ou data comprovada. Conferir no Trello.');
