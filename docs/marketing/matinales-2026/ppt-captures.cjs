#!/usr/bin/env node
// Captures complémentaires de la présentation PowerPoint (début des processus).
// Même prérequis que capture.cjs : instance de démo lancée, NODE_PATH vers Playwright.
"use strict";
const path = require("path");
const L = require("./_lib.cjs");
const OUT = path.join(__dirname, "captures");
const SY = `/tenant/${L.T}/syndics/${L.S}`;

async function main() {
  const { b, p } = await L.open("gestionnaire", false);
  const go = async (u, ms) => { await p.goto(L.WEB + u); await L.settle(p, ms); await L.closeTour(p); };
  const shot = (f) => p.screenshot({ path: path.join(OUT, f) });

  await go(`/tenant/${L.T}/properties`, 2500); await shot("p-biens.png");
  const biens = await L.api(p, `/tenants/${L.T}/properties?search=Riviera&limit=20`);
  const liste = biens?.data?.properties || biens?.data || biens?.properties || [];
  const f3 = (Array.isArray(liste) ? liste : []).find((x) => /204/.test(x.title || x.name || ""));
  if (f3) { await go(`/tenant/${L.T}/properties/${f3.id}`, 3000); await shot("p-bien-fiche.png");
    await p.getByRole("tab", { name: "Mandat de gestion" }).click(); await L.settle(p, 2000); await shot("p-mandat-gestion.png"); }
  else console.log("F3 introuvable", JSON.stringify(biens).slice(0, 300));
  await go(`/tenant/${L.T}/finance/owner-accounts`, 2500); await shot("p-proprietaires.png");
  await go(`${SY}/lots`, 2500); await shot("s-lots.png");
  await b.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
