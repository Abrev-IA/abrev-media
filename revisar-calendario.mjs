import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {login} from './art_runner.mjs';
const base=process.env.COCKPIT_BASE,cookie=await login();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
try {
 const page=await browser.newPage();
 const sep=cookie.indexOf('=');await page.setCookie({name:cookie.slice(0,sep),value:cookie.slice(sep+1),url:base,httpOnly:true,secure:true});
 await page.goto(base+'/calendario',{waitUntil:'domcontentloaded'});
 for (const [day,format] of [['02','Carrossel'],['02','Stories'],['03','Reel']]){
  const sel='.cal-day[aria-label="2026-12-'+day+'"] .cal-card';await page.waitForSelector(sel+' .cal-review-open',{timeout:60000});
  const cards=await page.$$(sel);let verified=false;
  for(const card of cards){if(!(await card.$eval('.cal-card-body small',e=>e.textContent)).startsWith(format))continue;
   await (await card.$('.cal-review-open')).click();await page.waitForSelector('dialog[open] img');await page.$eval('dialog[open] img',e=>e.decode());
   if(format==='Carrossel'){const first=await page.$eval('dialog img',e=>e.src);await page.keyboard.press('ArrowRight');await page.waitForFunction(s=>document.querySelector('dialog img')?.src!==s,{},first);await page.$eval('dialog img',e=>e.decode());}
   await page.keyboard.press('Escape');await page.waitForSelector('dialog[open]',{hidden:true});verified=true;break;
  }assert(verified);console.log(day,format,'revisão conferida');
 }
}finally{await browser.close();}
