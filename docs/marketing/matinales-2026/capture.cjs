#!/usr/bin/env node
/**
 * Captures réelles de l'application ImmoTopia pour les vidéos des Matinales.
 *
 * Mode d'emploi (instance de démo déjà lancée : web 3300, API 8800) :
 *   NODE_PATH="$LOCALAPPDATA/npm-cache/_npx/e41f203b7505f1fb/node_modules" \
 *     node docs/marketing/matinales-2026/capture.cjs [filtre]
 * Sans argument : toutes les captures, dans l'ordre. Avec un argument : seules
 * celles dont le nom de fichier contient le filtre (ex. "v02", "v07-budget").
 * Les images vont dans docs/marketing/matinales-2026/captures/. Playwright n'est
 * pas une dépendance du dépôt (NODE_PATH ci-dessus). Les écrans qui dépendent
 * d'un état créé en direct (bail Kouassi, relevé de novembre, remise de
 * décembre...) doivent être joués dans l'ordre, sur une base fraîchement
 * rechargée. Les identifiants (comptes de démo) sont ceux du README du jeu de
 * données (packages/api/prisma/seeds/tournage).
 */
"use strict";
const fs=require('fs'), path=require('path');
const L=require('./_lib.cjs');
const {open,settle,T,S,WEB,api,closeTour,pick}=L;
const OUT=path.join(__dirname,'captures');
fs.mkdirSync(OUT,{recursive:true});
const filter=process.argv[2]||'';
const state={}; const sessions={};
async function sess(compte,mobile){
  const k=compte+(mobile?'M':'D');
  if(!sessions[k]){ sessions[k]=await open(compte,mobile); sessions[k].p._compte=compte==='public'?null:compte; sessions[k].p._mobile=mobile; }
  return sessions[k].p;
}
const shot=(p,name,o={})=>p.screenshot({path:path.join(OUT,name),...o});
const dp=async(p,label,v)=>{const i=p.locator('.ant-form-item',{has:p.locator('label',{hasText:label})}).locator('input').first();await i.click();await i.fill(v);await p.keyboard.press('Enter');await p.waitForTimeout(300)};
const num=async(p,label,v)=>{const i=p.locator('.ant-form-item',{has:p.locator('label',{hasText:label})}).locator('input').first();await i.click();await i.fill(v)};
const go=async(p,u)=>{await p.goto(WEB+u);await settle(p);
  if(p._compte && (/\/login/.test(p.url()) || await p.locator('#email').count())){ // session expirée : reconnexion
    await p.fill('#email',L.ACC[p._compte][0]); await p.fill('#password',L.ACC[p._compte][1]); await p.click('button[type=submit]'); await p.waitForTimeout(4000);
    await p.context().storageState({path:L.SP+'/state-'+p._compte+(p._mobile?'M':'D')+'.json'});
    await p.goto(WEB+u); await settle(p); }
  await closeTour(p);await settle(p,300)};
const leases={};
async function leaseId(p,num){ if(!leases[num]){const l=await api(p,`/tenants/${T}/rental/leases?page=1&limit=100`);for(const x of l.data) leases[x.lease_number]=x.id;} return leases[num]; }

async function kouassi(p){ if(state.kouassi) return state.kouassi; const l=await api(p,`/tenants/${T}/rental/leases?page=1&limit=100`); const x=l.data.find(x=>/Riviera 3/.test(x.property?.title||'')); if(x) state.kouassi=x.id; return state.kouassi; }
// ouvre un bail et son onglet, tablist calé en haut de l'écran
async function leaseTab(p,id,label){ await go(p,`/tenant/${T}/rental/leases/${id}`); await p.getByRole('tab',{name:label}).click(); await settle(p,800);
  await p.getByRole('tablist').first().evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(()=>window.scrollBy(0,-20)); await p.waitForTimeout(400); }
const tasks=[];
const task=(f,compte,mobile,fn)=>tasks.push({f,compte,mobile,fn});

task('v01-tableau-de-bord.png','gestionnaire',false,async p=>{
  await go(p,'/dashboard'); const h=p.getByText('Appels de charges').first(); if(await h.count()){await h.scrollIntoViewIfNeeded(); await h.evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(()=>window.scrollBy(0,-80)); await p.waitForTimeout(500);} await shot(p,'v01-tableau-de-bord.png');
});
task('v02-nouveau-bail.png','gestionnaire',false,async p=>{
  if(await kouassi(p)){ console.log('bail Kouassi déjà créé : captures du formulaire conservées'); if(fs.existsSync(path.join(OUT,'v02-nouveau-bail-montants.png'))) return; }
  await go(p,`/tenant/${T}/rental/leases/new`);
  await pick(p,'Propriété','F3 Riviera 3');
  await dp(p,'Date de début','01/12/2026'); await dp(p,'Date de fin','30/11/2027'); await dp(p,"Date d'emménagement",'01/12/2026');
  await p.getByRole('button',{name:'Suivant'}).click(); await settle(p,800);
  await pick(p,'Locataire principal','Serge');
  await shot(p,'v02-nouveau-bail.png');
  await p.getByRole('button',{name:'Suivant'}).click(); await settle(p,800);
  await num(p,'Montant du loyer','250000'); await num(p,'Charges de service','25000'); await num(p,'Dépôt de garantie','500000');
  await p.waitForTimeout(500);
  await shot(p,'v02-nouveau-bail-montants.png');
  await p.getByRole('button',{name:'Suivant'}).click(); await settle(p,800);
  await p.getByRole('button',{name:'Suivant'}).click(); await settle(p,800);
  await p.getByRole('button',{name:'Créer le bail'}).click(); await p.waitForTimeout(5000);
});

const top=async(p,sel,off=84)=>{ await p.locator(sel).first().evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(o=>window.scrollBy(0,-o),off); await p.waitForTimeout(500); };
task('v02-echeances.png','gestionnaire',false,async p=>{
  const id=await kouassi(p); await leaseTab(p,id,'Échéances');
  if(await p.locator('.ant-table-row').count()===0){ await p.getByRole('button',{name:'Générer les échéances'}).click(); await settle(p,2000); }
  await top(p,'.ant-table-thead',150); await shot(p,'v02-echeances.png');
});
task('v02-envoi-signature.png','gestionnaire',false,async p=>{
  const id=await kouassi(p); await leaseTab(p,id,'Signatures');
  await p.getByRole('button',{name:'Envoyer pour signature'}).click(); await settle(p,1500);
  const m=p.locator('.ant-modal');
  await m.getByRole('button',{name:'Ajouter un signataire'}).click(); await p.waitForTimeout(500);
  const ins=m.locator('input:not([role=combobox]):not([type=number])'); const n=await ins.count(); console.log('inputs',n);
  const row=m.locator('.ant-select').nth(4); await row.click(); await p.waitForTimeout(300);
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option').nth(1).click();
  await ins.nth(4).fill('Adjoua Kouassi'); await ins.nth(5).fill('adjoua.kouassi@example.ci');
  await p.waitForTimeout(300); await shot(p,'v02-envoi-signature.png');
});
task('v02-suivi-signatures.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/signatures`);
  await p.getByText('bail BAIL-2026-0008').first().click(); await settle(p,1500);
  await shot(p,'v02-suivi-signatures.png');
});
task('v03-edl-entree.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0002'); await leaseTab(p,id,'États des lieux');
  await p.getByRole('button',{name:'Consulter'}).click(); await settle(p,1500);
  await top(p,'button:has-text("Retour")',90); await shot(p,'v03-edl-entree.png');
  await top(p,'text=Compteurs et clés',90); await shot(p,'_edl-bas.png');
  await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight)); await p.getByText('Signatures').last().scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await shot(p,'v03-edl-signe.png');
});
task('v03-comparaison.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0002'); await leaseTab(p,id,'États des lieux');
  await p.getByRole('button',{name:'Comparer entrée et sortie'}).click(); await settle(p,2000);
  console.log(p.url()); await shot(p,'v03-comparaison.png');
  console.log(await p.locator('button:visible').allInnerTexts());
});
task('v03-retenues.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0002'); await leaseTab(p,id,'États des lieux');
  await p.getByRole('button',{name:'Continuer'}).click(); await settle(p,2000);
  const b=p.getByRole('button',{name:'Proposer depuis les dégradations et manquants'}); await b.scrollIntoViewIfNeeded();
  await b.click(); await settle(p,1500);
  // montants de retenue saisis comme le ferait la gestionnaire
  const rows=p.locator('input[placeholder="Libellé de la retenue"]'); const n=await rows.count();
  for(let i=0;i<n;i++){ const lab=await rows.nth(i).inputValue(); const amt=p.locator('input[aria-label="Montant de la retenue"]').nth(i);
    const v=/Placards/.test(lab)?'45000':/Murs/.test(lab)?'30000':/Clés/.test(lab)?'15000':''; if(v){ await amt.click(); await amt.fill(v); } }
  await b.evaluate(e=>e.scrollIntoView({block:'center'})); await p.waitForTimeout(500);
  await shot(p,'v03-retenues.png');
  // la gestionnaire enregistre puis finalise l'état des lieux de sortie
  await p.getByRole('button',{name:'Enregistrer'}).last().click(); await settle(p,1500);
  await p.getByRole('button',{name:'Finaliser'}).last().click(); await settle(p,800);
  await p.locator('.ant-modal-confirm .ant-btn-primary').last().click(); await settle(p,2500);
});
// Onglet Dépôt : l'application propose d'imputer les retenues de l'EDL finalisé.
task('v03-imputer.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0002'); await leaseTab(p,id,'Dépôt de garantie');
  const btn=p.getByRole('button',{name:'Imputer sur le dépôt'}).first(); await btn.evaluate(e=>e.scrollIntoView({block:'center'})); await p.waitForTimeout(400);
  await shot(p,'v03-imputer.png');
  await btn.click(); await settle(p,800);
  await p.locator('.ant-modal-confirm .ant-btn-primary').last().click(); await settle(p,2500);
});
// Solde : la gestionnaire rembourse le reste au locataire (idempotent).
task('v03-depot.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0002');
  const d=await api(p,`/tenants/${T}/rental/leases/${id}/deposit`); const dep=d.data||d;
  const reste=Number(dep.current_balance);
  if(reste>0){ console.log(await p.evaluate(async([u,b])=>{const r=await fetch('http://localhost:8800/api'+u,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return r.status+' '+(await r.text()).slice(0,160)},[`/tenants/${T}/rental/deposits/${dep.id}/movements`,{type:'REFUND',amount:reste,note:'Solde du dépôt remboursé au locataire'}])); }
  await leaseTab(p,id,'Dépôt de garantie'); await shot(p,'v03-depot.png');
});
task('_vie-bail.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0002'); await leaseTab(p,id,'Vie du bail'); await shot(p,'_vie-bail.png');
});
task('v04-retards.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/rental/installments`);
  await p.getByLabel('En retard uniquement').check().catch(async()=>{ await p.getByText('En retard uniquement').click(); }); await settle(p,2000);
  await shot(p,'v04-retards.png');
});
task('v04-echeance-lien.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0006'); await leaseTab(p,id,'Échéances');
  const b=p.getByRole('button',{name:'Envoyer un lien de paiement'}).first(); await b.scrollIntoViewIfNeeded(); await b.click(); await settle(p,1500);
  await shot(p,'v04-echeance-lien.png');
  // lien à copier : jeton pour la page publique /payer
  const resp=[]; p.on('response',async r=>{ if(r.request().method()==='POST') resp.push(r.url()+' '+(await r.text().catch(()=>'')).slice(0,400)); });
  await p.getByText('Copier le lien').click(); await p.getByRole('button',{name:'Créer le lien'}).click(); await p.waitForTimeout(3000); state.lienTxt=await p.locator('.ant-modal-wrap:visible').innerText().catch(()=>''); const m=(resp.join(' ').match(/"url":"([^"]+)"/)||[])[1]; if(m){ state.payUrl=m; fs.writeFileSync(path.join(L.SP,'payurl.txt'),m); }
  console.log('RESP',resp); await shot(p,'_lien2.png'); console.log(await p.locator('.ant-modal-wrap:visible, .ant-message').allInnerTexts());
});
task('v04-penalite.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0004'); await leaseTab(p,id,'Pénalités');
  await p.getByRole('button',{name:'Calculer les pénalités'}).click(); await settle(p,2500); await p.locator('.ant-message').first().waitFor({state:'detached',timeout:8000}).catch(()=>{}); await settle(p,500);
  await top(p,'[role=tablist]',70); await shot(p,'v04-penalite.png');
});
task('_lien-frais.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0006'); await leaseTab(p,id,'Échéances');
  const resp=[]; p.on('response',async r=>{ if(r.request().method()==='POST') resp.push(r.url()+' '+(await r.text().catch(()=>'')).slice(0,400)); });
  const b=p.getByRole('button',{name:'Envoyer un lien de paiement'}).first(); await b.scrollIntoViewIfNeeded(); await b.click(); await settle(p,1500);
  await p.getByText('Copier le lien').click(); await p.getByRole('button',{name:'Créer le lien'}).click(); await p.waitForTimeout(3000);
  const m=(resp.join(' ').match(/"url":"([^"]+)"/)||[])[1]; console.log('RESP',resp); if(m){ state.payUrl=m; fs.writeFileSync(path.join(L.SP,'payurl.txt'),m); }
});
task('v04-paiement-mobile.png','public',true,async p=>{
  const u=state.payUrl||fs.readFileSync(path.join(L.SP,'payurl.txt'),'utf8');
  await p.goto(u); await settle(p,2500);
  // le bandeau « Mode test / simulé » n'est pas montré à l'écran du tournage
  const hideTest=()=>p.evaluate(()=>document.querySelectorAll('.ant-alert').forEach(e=>{ if(/test|simul/i.test(e.innerText)) e.style.display='none'; }));
  await hideTest(); await shot(p,'v04-paiement-mobile.png'); // le paiement n'est pas validé ici
});
task('v04-echeance-payee.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0006'); await leaseTab(p,id,'Échéances');
  await shot(p,'_ep0.png'); const row=p.locator('.ant-table-row',{hasText:'05/11/2026'}).first(); console.log(await row.innerText()); await row.getByText('Voir').first().click(); await settle(p,2000);
  console.log(p.url()); await shot(p,'v04-echeance-payee.png'); console.log(await p.locator('button:visible').allInnerTexts());
});
task('v04-portail-locataire.png','locataire',true,async p=>{
  await go(p,'/tenant/payments'); console.log(p.url()); await shot(p,'v04-portail-locataire.png');
});
task('v05-releves.png','gestionnaire',false,async p=>{ if(process.env.SKIPGEN){ await go(p,`/tenant/${T}/patrimoine/statements`); await top(p,'text=Historique des relevés',90); await shot(p,'_v05-apres.png'); console.log(await p.locator('.ant-table-row').allInnerTexts()); return; }
  await go(p,`/tenant/${T}/patrimoine/statements`);
  await pick(p,'Propriétaire','Mariam');
  const per=p.locator('.ant-form-item',{has:p.locator('label',{hasText:'Période (YYYY-MM)'})}).locator('input'); await per.fill('2026-11');
  const biens=p.locator('.ant-form-item',{has:p.locator('label',{hasText:'Biens concernés'})}).locator('.ant-select'); await biens.click(); await p.waitForTimeout(800);
  console.log('BIENS',await p.locator('.ant-select-dropdown:visible .ant-select-item-option').allInnerTexts());
  const opts=p.locator('.ant-select-dropdown:visible .ant-select-item-option'); const n=await opts.count(); for(let k=0;k<n;k++){ await opts.nth(k).click(); await p.waitForTimeout(200); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await shot(p,'v05-releves.png');
  await p.getByRole('button',{name:'Générer le relevé'}).click(); await settle(p,3000);
  await top(p,'text=Historique des relevés',90); await shot(p,'_v05-apres.png'); console.log(p.url());
  console.log(await p.locator('.ant-table-row').allInnerTexts());
});
task('v05-releve-detail.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/patrimoine/statements`);
  await p.locator('.ant-table-row',{hasText:'2026-11'}).first().getByRole('button',{name:'Détails'}).click(); await settle(p,2000);
  console.log(p.url()); await shot(p,'v05-releve-detail.png'); console.log(await p.locator('button:visible').allInnerTexts());
});
task('v05-releve-envoi.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/patrimoine/statements`);
  await p.locator('.ant-table-row',{hasText:'2026-11'}).first().getByRole('button',{name:'Détails'}).click(); await settle(p,2000);
  await p.getByRole('button',{name:'Envoyer le rapport du mois'}).click(); await settle(p,1500);
  await shot(p,'v05-releve-envoi.png'); console.log(await p.locator('.ant-modal-wrap:visible, .ant-popover:visible, .ant-message').allInnerTexts());
});
const SY=`/tenant/${T}/syndics/${S}`;
const simple=(f,compte,mobile,pathFn)=>task(f,compte,mobile,async p=>{ await go(p,typeof pathFn==='function'?pathFn():pathFn); await shot(p,f); });
simple('v05-portail-accueil.png','proprietaire',true,'/owner');
simple('v05-portail-compte.png','proprietaire',true,'/owner/account');
simple('v05-acces-partage.png','gestionnaire',false,`/tenant/${T}/patrimoine/external-access`);
simple('v06-syndic-mandats.png','gestionnaire',false,`${SY}/prelevements?tab=mandats`);
simple('v06-syndic-remises.png','gestionnaire',false,`${SY}/prelevements?tab=remises`);
simple('v07-budget.png','gestionnaire',false,`${SY}/budgets`);
simple('v07-programmation.png','gestionnaire',false,`${SY}/programmation`);
simple('v08-echeanciers.png','gestionnaire',false,`${SY}/recouvrement?tab=echeanciers`);
simple('v10-plan.png','gestionnaire',false,`${SY}/comptabilite?tab=plan`);
simple('v10-ecritures.png','gestionnaire',false,`${SY}/comptabilite?tab=ecritures`);
simple('v10-reversement.png','gestionnaire',false,`${SY}/paiements-en-ligne?tab=reversements`);
simple('v10-fonds.png','gestionnaire',false,`${SY}/finances?tab=fonds`);
simple('v10-incident.png','gestionnaire',false,`${SY}/profils-incidents`);
simple('v10-balance.png','gestionnaire',false,`${SY}/comptabilite?tab=balance`);
task('v10-grand-livre.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/comptabilite?tab=grand-livre`);
  const sel=p.locator('.ant-select').first(); await sel.click(); await p.keyboard.type('521'); await p.waitForTimeout(1000);
  console.log(await p.locator('.ant-select-dropdown:visible .ant-select-item-option').allInnerTexts());
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click(); await settle(p,2000);
  await p.evaluate(()=>{document.body.style.zoom='0.68'}); await p.waitForTimeout(800);
  await p.getByText("Solde d'ouverture").first().evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(()=>window.scrollBy(0,-140)); await p.waitForTimeout(500);
  await shot(p,'v10-grand-livre.png');
});
// L'API limite à 1000 requêtes / 15 min (global) et 30 connexions / 15 min : on attend la réinitialisation si le crédit est bas.
async function guard(min=90){
  for(let i=0;i<3;i++){
    const r=await fetch('http://localhost:8800/api/auth/me').catch(()=>null); if(!r) return;
    const rem=+r.headers.get('ratelimit-remaining'), reset=+r.headers.get('ratelimit-reset');
    if(!(rem<min)) return; console.log('attente limite de débit',reset,'s (reste',rem,')'); await new Promise(res=>setTimeout(res,(reset+5)*1000));
  }
}
task('v07-grille-suivi.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/suivi-mensuel`);
  const sel=p.locator('.ant-select').filter({hasText:'Budget prévisionnel'}).first(); await sel.click(); await p.waitForTimeout(600);
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option',{hasText:'Budget prévisionnel 2026'}).first().click(); await settle(p,2500);
  await shot(p,'v07-grille-suivi.png');
});
task('v07-appels.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/charges`); const s=p.locator('input[placeholder^="Période, libellé"]'); await s.fill('B12'); await settle(p,2500);
  await shot(p,'v07-appels.png');
});
task('v08-retards.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/recouvrement?tab=retards`);
  await p.getByRole('button',{name:'Lancer les relances groupées'}).click(); await settle(p,2500);
  await shot(p,'v08-retards.png'); console.log(await p.locator('.ant-modal-wrap:visible button').allInnerTexts());
});
task('v08-verification.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/paiements-en-ligne?tab=declarations`);
  await p.getByRole('button',{name:'Examiner'}).first().click(); await settle(p,2500);
  await shot(p,'v08-verification.png'); console.log(await p.locator('.ant-modal-wrap:visible button, .ant-drawer button').allInnerTexts());
});
task('v08-quittances.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/quittances`);
  await p.getByRole('button',{name:'Générer les quittances manquantes'}).click(); await settle(p,2500);
  await shot(p,'v08-quittances.png'); console.log(await p.locator('.ant-modal-wrap:visible button, .ant-message').allInnerTexts());
});
task('v08-quittances-grille.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/quittances`);
  await p.getByRole('button',{name:'Imprimer les quittances'}).click(); await settle(p,2000);
  await p.getByRole('button',{name:'Trimestre en cours'}).click(); await p.waitForTimeout(800); await p.getByRole('button',{name:'Aperçu'}).click(); await p.waitForTimeout(4000); await settle(p,1500);
  await shot(p,'v08-quittances-grille.png'); console.log(await p.locator('.ant-modal-wrap:visible button, .ant-modal-wrap:visible label').allInnerTexts());
});
task('_lots-probe.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/lots`); await shot(p,'_lots.png'); console.log(await p.locator('button:visible').allInnerTexts());
});
task('v05-acces-journal.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/patrimoine/external-access`); await p.getByRole('button',{name:'Journal'}).first().click(); await settle(p,2000);
  await shot(p,'v05-acces-journal.png');
});
task('v08-declaration-telephone.png','copro-diallo',true,async p=>{
  await go(p,'/copropriete/paiements'); await shot(p,'_decl0.png'); console.log(await p.locator('button:visible').allInnerTexts());
  await p.getByRole('button',{name:/Déclarer un paiement/}).first().click(); await settle(p,2000);
  await shot(p,'v08-declaration-telephone.png'); console.log(await p.locator('.ant-modal-wrap:visible label,.ant-modal-wrap:visible button,.ant-drawer label,.ant-drawer button').allInnerTexts());
});
task('v08-portail-quittance.png','copro-diallo',true,async p=>{
  await go(p,'/copropriete/quittances'); await shot(p,'v08-portail-quittance.png');
});
task('v09-portail-ag.png','copro-yao',true,async p=>{
  await go(p,'/copropriete/assemblees'); await shot(p,'v09-portail-ag.png');
});
task('v08-guichet.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/charges`); await p.getByRole('button',{name:'Enregistrer un paiement'}).click(); await settle(p,2000);
  await shot(p,'v08-guichet.png'); console.log(await p.locator('.ant-modal-wrap:visible label,.ant-modal-wrap:visible button').allInnerTexts());
});
task('v02-pdf-scelle.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0007'); await go(p,`/tenant/${T}/rental/leases/${id}?onglet=documents`); await p.waitForTimeout(1500);
  await top(p,'[role=tablist]',70); await shot(p,'v02-pdf-scelle.png'); console.log(await p.locator('.ant-tabs-tabpane-active button:visible,.ant-tabs-tabpane-active a:visible').allInnerTexts());
});
task('v06-mandat.png','gestionnaire',false,async p=>{
  const id=await leaseId(p,'BAIL-2026-0006'); await go(p,`/tenant/${T}/rental/leases/${id}?onglet=direct-debit`); await p.waitForTimeout(1500);
  await top(p,'[role=tablist]',70); await shot(p,'v06-mandat.png'); console.log(await p.locator('.ant-tabs-tabpane-active button:visible').allInnerTexts());
});
task('_ag-list.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/assemblees`); await shot(p,'_ag-list.png'); console.log(await p.locator('a:visible,button:visible').allInnerTexts());
});
task('v08-declaration-telephone2.png','copro-diallo',true,async p=>{
  await go(p,'/copropriete/appels'); await shot(p,'_decl1.png'); console.log('BTN',await p.locator('button:visible').allInnerTexts());
  const b=p.getByRole('button',{name:"J'ai payé par mobile money"}).first(); await b.click(); await settle(p,2000);
  await shot(p,'v08-declaration-telephone.png'); console.log('MODAL',await p.locator('.ant-modal-wrap:visible label,.ant-modal-wrap:visible button,.ant-drawer label,.ant-drawer button').allInnerTexts());
  const f=path.join(__dirname,'..','..','..','packages','api','prisma','seeds','tournage','fichiers','syndic','sms-orange-money-diallo.png');
  const inp=p.locator('input[type=file]'); if(await inp.count()){ await inp.first().setInputFiles(f); await p.waitForTimeout(8000); await settle(p,1000); await shot(p,'v08-declaration-sms.png'); } else console.log('pas de champ fichier');
});
task('v08-guichet2.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/charges`); await p.getByRole('button',{name:'Enregistrer un paiement'}).first().click(); await settle(p,2000);
  await shot(p,'v08-guichet.png'); console.log(await p.locator('.ant-modal-wrap:visible label,.ant-modal-wrap:visible button').allInnerTexts());
});
task('v10-incident2.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/profils-incidents`); await p.getByRole('tab',{name:'Incidents et imputations'}).click().catch(async()=>{ await p.getByText('Incidents et imputations').first().click(); }); await settle(p,2500);
  await shot(p,'v10-incident.png');
});
task('v07-avis-b12.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/charges`); await p.locator('input[placeholder^="Période, libellé"]').fill('B12'); await settle(p,2500);
  const row=p.locator('.ant-table-row',{hasText:'2026-T4'}).first(); console.log(await row.innerText()); console.log(await row.locator('button').allInnerTexts());
  await row.getByRole('button',{name:/Avis/}).first().click({timeout:8000}).catch(()=>console.log('pas de bouton Avis')); await settle(p,2500); await shot(p,'v07-avis-b12.png');
  console.log(await p.locator('.ant-modal-wrap:visible button,.ant-drawer button').allInnerTexts());
});
task('_ag-detail.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/assemblees`); await p.getByRole('button',{name:'Voir détails'}).first().click(); await settle(p,3000);
  console.log(p.url()); await shot(p,'_ag-detail.png',{fullPage:true}); console.log(await p.locator('button:visible,[role=tab]').allInnerTexts());
});
task('_remise-list.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/rental/direct-debit/remittances`); await shot(p,'_remise-list.png'); console.log(await p.locator('button:visible').allInnerTexts());
});
const agPage=async p=>{ await go(p,`${SY}/assemblees`); await p.getByRole('button',{name:'Voir détails'}).first().click(); await settle(p,3000); await closeTour(p); await p.locator('.ant-popover:visible, .ant-tour:visible').evaluateAll(a=>a.forEach(e=>e.style.display='none')).catch(()=>{}); };
task('v09-convocation.png','gestionnaire',false,async p=>{
  await agPage(p);
  await p.getByText('Ordre du jour',{exact:true}).first().evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(()=>window.scrollBy(0,-90)); await p.waitForTimeout(500); await shot(p,'v09-convocation.png');
  await top(p,'button:has-text("Envoyer les convocations")',200); await p.getByRole('button',{name:'Envoyer les convocations'}).click(); await settle(p,2000);
  await shot(p,'_conv-modal.png'); console.log(await p.locator('.ant-modal-wrap:visible button,.ant-modal-wrap:visible label').allInnerTexts());
});
task('v09-pouvoirs.png','gestionnaire',false,async p=>{
  await agPage(p);
  await p.evaluate(()=>{ window.__clip=[]; navigator.clipboard.writeText=async t=>{window.__clip.push(t)}; });
  await top(p,'text=Participants et liens personnels',90);
  const row=p.locator('.ant-table-row',{hasText:'esther.yao@example.ci'}).first(); await row.scrollIntoViewIfNeeded(); await row.getByRole('button',{name:'Copier le lien'}).click({force:true}); await p.waitForTimeout(2000);
  const clip=await p.evaluate(()=>window.__clip); console.log('CLIP',clip); if(clip&&clip[0]) fs.writeFileSync(path.join(L.SP,'agurl.txt'),clip[0]);
  await shot(p,'v09-pouvoirs.png');
  await top(p,'text=Pouvoirs',90); await shot(p,'v09-pouvoirs-liste.png');
});
task('v09-quorum.png','gestionnaire',false,async p=>{
  await agPage(p); await p.getByRole('button',{name:'Ouvrir la séance'}).click(); await settle(p,1500);
  const ok=p.locator('.ant-popconfirm:visible button.ant-btn-primary,.ant-modal-wrap:visible button.ant-btn-primary'); if(await ok.count()){ await ok.first().click(); await settle(p,2500); }
  const rows=p.locator('.ant-table-row').filter({hasText:/^(A0|A1|B0)/}); const cb=p.locator('.ant-table-tbody .ant-checkbox-input'); const n=Math.min(await cb.count(),12);
  for(let i=0;i<n;i++){ await cb.nth(i).check({force:true}).catch(()=>{}); }
  await p.getByRole('button',{name:'Marquer présents en salle'}).click().catch(()=>console.log('pas de bouton présents')); await settle(p,3000);
  await top(p,'text=Quorum',120); await shot(p,'v09-quorum.png');
});
task('v09-vote-jauges.png','gestionnaire',false,async p=>{
  await agPage(p);
  const card=()=>p.locator('div').filter({has:p.getByText('Résolution 1',{exact:false})}).filter({hasText:'Lot votant'}).last();
  const c=p.locator('.ant-card, div').filter({hasText:/^Résolution 1/}).last();
  const choix=['Pour','Pour','Pour','Contre','Pour','Pour','Abstention','Pour','Pour'];
  const nvote=+(process.env.NVOTE||choix.length);
  for(let i=+(process.env.VSTART||0);i<nvote;i++){
    const sel=p.locator('.ant-select').filter({hasText:/Lot votant|·.*tantièmes/}).first();
    await sel.scrollIntoViewIfNeeded(); await sel.click(); await p.waitForTimeout(500);
    const opts=p.locator('.ant-select-dropdown:visible .ant-select-item-option'); if(!(await opts.count())){ console.log('plus de lot'); break; }
    await opts.nth(i).click(); await p.waitForTimeout(300);
    await p.getByRole('button',{name:choix[i],exact:true}).first().click(); await settle(p,1200);
  }
  await p.getByText('Résolution 1',{exact:false}).first().evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(()=>window.scrollBy(0,-110)); await p.waitForTimeout(600);
  await shot(p,'v09-vote-jauges.png');
});
task('v09-proces-verbal.png','gestionnaire',false,async p=>{
  await agPage(p); await top(p,'button:has-text("Générer compte rendu Word")',200); await shot(p,'v09-proces-verbal.png');
});
task('v08-guichet3.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/charges`); await p.getByRole('button',{name:'Enregistrer un paiement'}).first().click(); await settle(p,1500);
  const m=p.locator('.ant-modal-wrap:visible'); await m.locator('.ant-select').first().click(); await p.keyboard.type('B12'); await p.waitForTimeout(1200);
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option',{hasText:'B12'}).first().click(); await p.waitForTimeout(1500);
  await m.locator('input').nth(1).fill('600000').catch(()=>{}); 
  const cbs=m.locator('.ant-checkbox-input'); if(await cbs.count()>1) await cbs.nth(1).check({force:true}).catch(()=>{});
  await p.waitForTimeout(1500); await shot(p,'v08-guichet.png');
});
task('v10-compte-lot.png','gestionnaire',false,async p=>{
  await go(p,`${SY}/lots`); await p.locator('input[placeholder*="lot" i]').first().fill('B12'); await settle(p,2000);
  const row=p.locator('.ant-table-row',{hasText:/B12/}).first(); console.log('ROW',await row.locator('button,a').allInnerTexts());
  await row.locator('button,a').filter({hasText:/compte/i}).first().click({timeout:5000}); await settle(p,3000);
  console.log(p.url()); await closeTour(p); await p.evaluate(()=>window.scrollTo(0,150)); await p.waitForTimeout(600); await shot(p,'v10-compte-lot.png');
});
task('v07-tableau-de-bord.png','gestionnaire',false,async p=>{
  await go(p,'/dashboard'); const h=p.getByText('Appels de charges').first(); console.log('bloc',await h.count());
  if(await h.count()){ await h.evaluate(e=>e.scrollIntoView({block:'start'})); await p.evaluate(()=>window.scrollBy(0,-90)); await p.waitForTimeout(600); }
  await shot(p,'v07-tableau-de-bord.png'); await shot(p,'v01-tableau-de-bord.png');
});
task('v11-panneau.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/assistant`); await shot(p,'v11-panneau.png'); console.log(p.url(), await p.locator('button:visible,textarea,input').evaluateAll(a=>a.map(e=>e.innerText||e.placeholder||'').slice(0,30)));
});
task('v09-vote-telephone.png','public',true,async p=>{
  const u=fs.readFileSync(path.join(L.SP,'agurl.txt'),'utf8'); await p.goto(u); await settle(p,4000); await shot(p,'v09-vote-telephone.png'); console.log(await p.locator('button:visible').allInnerTexts());
});
simple('v06-mandat-actif.png','gestionnaire',false,`/tenant/${T}/rental/direct-debit`);
task('v06-remise.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/rental/direct-debit/remittances`);
  const ex=p.locator('.ant-table-row',{hasText:'décembre 2026'}).first();
  if(await ex.count()){ await ex.getByText(/PRL-2026-\d+/).first().click(); }
  else { await p.getByRole('button',{name:'Préparer une remise'}).first().click(); await settle(p,1500);
    await p.locator('.ant-modal-wrap:visible').getByRole('button',{name:'Préparer',exact:true}).click(); }
  await p.waitForTimeout(3000); await settle(p,2500); await closeTour(p);
  console.log(p.url());
  // viewport : bandeau d'étapes, boutons, résumé et premières lignes
  await p.locator('.ant-alert').evaluateAll(a=>a.forEach(e=>e.style.display='none')).catch(()=>{});
  await p.locator('.ant-collapse').first().evaluate(e=>e.style.display='none').catch(()=>{});
  await p.evaluate(()=>window.scrollTo(0,110)); await p.waitForTimeout(600);
  await shot(p,'v06-remise.png');
});
task('v06-retour-banque.png','gestionnaire',false,async p=>{
  await go(p,`/tenant/${T}/rental/direct-debit/remittances`);
  await p.getByRole('button',{name:'Importer un retour de la banque'}).click(); await settle(p,1500);
  const f=L.SP+'/retour-banque-decembre-2026.csv';
  await p.locator('input[type=file]').first().setInputFiles(f); await p.waitForTimeout(4000); await settle(p,1500);
  await shot(p,'v06-retour-banque.png'); console.log(await p.locator('.ant-modal-wrap:visible button,.ant-drawer button').allInnerTexts());
});
(async()=>{
  for(const t of tasks){
    if(process.env.ONLY){ if(!process.env.ONLY.split(',').includes(t.f)) continue; } else if(filter && !t.f.includes(filter)) continue;
    await guard();
    try{ const p=await sess(t.compte,t.mobile); await t.fn(p); console.log('OK  ',t.f);}
    catch(e){ console.log('FAIL',t.f,String(e.message).split('\n')[0]); }
  }
  for(const s of Object.values(sessions)) await s.b.close();
})();
