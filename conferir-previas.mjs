import {login} from './art_runner.mjs';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
const base=process.env.COCKPIT_BASE,cookie=await login();
async function diagnose(){const headers={authorization:'OAuth oauth_consumer_key="'+process.env.TRELLO_KEY+'", oauth_token="'+process.env.TRELLO_TOKEN+'"'};
 const r=await fetch('https://api.trello.com/1/boards/6ad43ecb6c7bed6dd663915a/cards?fields=id&attachments=true&attachment_fields=url,name,previews',{headers});
 const cards=await r.json();for(const c of cards){const a=c.attachments?.find(x=>x.id==='6b0f6b3607d12eaf36813010');if(!a)continue;
 console.log('Dimensões Trello',a.previews.map(p=>[p.width,p.height,p.scaled]));
 for(const value of [a.url,...a.previews.filter(p=>Math.max(p.width,p.height)===600).map(p=>p.url)]){
 const initial=new URL(value);console.log('Anexo',initial.hostname,initial.pathname.split('/').slice(0,3));for(const host of ['api.trello.com','trello.com']){
 let url=new URL(initial.pathname,'https://'+host);
 for(let i=0;i<4;i++){const res=await fetch(url,{headers:['api.trello.com','trello.com'].includes(url.hostname)&&url.pathname===initial.pathname?headers:{},redirect:'manual'});console.log('Resposta Trello',url.hostname,res.status,res.headers.get('content-type'));await res.body?.cancel();if(!res.headers.has('location'))break;url=new URL(res.headers.get('location'),url);if(url.protocol!=='https:')break;}
 }} }}
await diagnose();
const prefix='/api/calendario/arte/';
for(const id of ['6b0f6b3607d12eaf36813010','6b0f6b3cbc71ebfc79c17709','6b0f6b41e9c1892cf0a0b68c','6b0f70e423ef677f00010db4']){
 const r=await fetch(base+prefix+id,{headers:{cookie}});console.log(id,r.status,r.headers.get('content-type'),r.headers.get('cache-control'));
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, max-age=300');
 if(id.endsWith('db4')){assert.match(r.headers.get('content-type'),/^video\//);await r.body.cancel();}
 else{assert.match(r.headers.get('content-type'),/^image\/(webp|jpeg|png)/);assert((await r.arrayBuffer()).byteLength>100);}
}
const guest=await fetch(base+prefix+'6b0f6b3607d12eaf36813010');assert.equal(guest.status,401);
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox'],headless:true});
try{
 const page=await browser.newPage();await page.setViewport({width:1800,height:1100});
 const sep=cookie.indexOf('=');await page.setCookie({name:cookie.slice(0,sep),value:cookie.slice(sep+1),url:base,httpOnly:true,secure:true});
 await page.goto(base+'/calendario',{waitUntil:'domcontentloaded'});let total=0;
 for(const day of ['02','03']){
  const target='.cal-day[aria-label="2026-12-'+day+'"]';await page.waitForSelector(target+' .cal-card',{timeout:90000});
  const cards=await page.$$(target+' .cal-card');
  for(const c of cards){
   const img=await c.$('img');if(!img)continue;await img.scrollIntoView();await img.evaluate(el=>el.decode());const row=await c.evaluate(el=>{const i=el.querySelector('img');return {formato:el.querySelector('.cal-card-body small').innerText,titulo:el.querySelector('strong').innerText,src:i.getAttribute('src'),width:i.naturalWidth,height:i.naturalHeight,fit:getComputedStyle(i).objectFit,ratio:getComputedStyle(i).aspectRatio}});console.log(day,row);
   if(row.formato.startsWith('Stories')){assert(row.height>row.width);assert.equal(row.fit,'contain');assert.equal(row.ratio,'9 / 16');}
   total++;
  }
  await (await page.$(target)).screenshot({path:'calendario-'+day+'.png'});
 }
 assert(total>=4,'A programação precisa exibir as quatro imagens.');
}finally{await browser.close();}
