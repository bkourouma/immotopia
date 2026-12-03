const { chromium } = require('playwright');
const fs=require('fs');
const WEB='http://localhost:3300', T='7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b01', S='7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b21';
const SP=require('path').join(__dirname,'.etat');
fs.mkdirSync(SP,{recursive:true});
const ACC={gestionnaire:['aicha.traore@horizon-immobilier.example.ci','Horizon@2026'],proprietaire:['mariam.kone@example.ci','Horizon@2026'],locataire:['serge.kouassi@example.ci','Horizon@2026'],'copro-diallo':['ibrahim.diallo@example.ci','Palmiers2026!'],'copro-yao':['esther.yao@example.ci','Palmiers2026!']};
async function open(compte,mobile){
  const b=await chromium.launch();
  const sf=SP+'/state-'+compte+(mobile?'M':'D')+'.json'; const hasState=compte!=='public'&&fs.existsSync(sf);
  const ctx=await b.newContext({locale:'fr-FR',...(hasState?{storageState:sf}:{}),...(mobile?{viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900},deviceScaleFactor:1.5})});
  const p=await ctx.newPage(); p.setDefaultTimeout(15000);
  if(compte==='public') return {b,ctx,p};
  if(hasState){ await p.goto(WEB+'/dashboard'); await p.waitForTimeout(2500); if(!/login/.test(p.url())) return {b,ctx,p}; }
  for(let k=0;k<3;k++){ await p.goto(WEB+'/login'); if(await p.waitForSelector('#email',{timeout:15000}).catch(()=>null)) break; }
  await p.fill('#email',ACC[compte][0]); await p.fill('#password',ACC[compte][1]);
  await p.click('button[type=submit]'); await p.waitForTimeout(4000); await ctx.storageState({path:sf});
  return {b,ctx,p};
}
async function settle(p,ms=1500){
  await p.waitForLoadState('networkidle').catch(()=>{});
  await p.waitForTimeout(ms);
  await p.waitForFunction(()=>!document.querySelector('.ant-spin-spinning,.ant-skeleton-active,.ant-skeleton'),null,{timeout:8000}).catch(()=>{});
  await p.evaluate(()=>document.querySelectorAll('.ant-message,.ant-notification').forEach(e=>e.remove())).catch(()=>{});
}
module.exports={ACC,open,settle,WEB,T,S,SP,chromium};
module.exports.api=async(p,u)=>p.evaluate(async u=>{const r=await fetch('http://localhost:8800/api'+u,{credentials:'include'});let t=await r.text();try{return JSON.parse(t)}catch{return t}},u);
module.exports.closeTour=async p=>{for(let i=0;i<4;i++){const x=p.locator('.ant-popover:visible .anticon-close, .ant-tour .ant-tour-close, [class*=tour] button[aria-label=Close]').first(); if(await x.count()&&await x.isVisible().catch(()=>false)){await x.click().catch(()=>{});await p.waitForTimeout(300)}else break}};
module.exports.pick=async(p,label,text)=>{ // ant select by form label
  const sel=p.locator('.ant-form-item',{has:p.locator('label',{hasText:label})}).locator('.ant-select').first();
  await sel.click(); await p.keyboard.type(text.slice(0,12)); await p.waitForTimeout(1200);
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option',{hasText:text}).first().click(); await p.waitForTimeout(400);
};
