#!/usr/bin/env node
/**
 * Compose les visuels « écran partagé » des vidéos des Matinales.
 *
 * Lit `plans.json` (une entrée par vidéo, une ligne par plan), injecte chaque
 * plan dans `gabarit.html` et enregistre une image 1920 × 1080 par plan dans
 * `visuels/vNN-PP.png`. Les captures de l'application sont lues dans
 * `captures/` (produites par `capture.cjs`).
 *
 *   node docs/marketing/matinales-2026/compose.cjs [numéro de vidéo]
 *
 * Playwright n'est pas une dépendance du dépôt : passer son chemin par
 * NODE_PATH (voir README.md).
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const ICI = __dirname;
const SORTIE = path.join(ICI, "visuels");
const CAPTURES = path.join(ICI, "captures");

async function main() {
  const filtre = process.argv[2] ? Number(process.argv[2]) : null;
  const videos = JSON.parse(fs.readFileSync(path.join(ICI, "plans.json"), "utf8"));
  fs.mkdirSync(SORTIE, { recursive: true });

  const navigateur = await chromium.launch();
  const page = await navigateur.newPage({ viewport: { width: 1920, height: 1080 } });
  const gabarit = pathToFileURL(path.join(ICI, "gabarit.html")).href;
  let total = 0;
  const manquantes = [];

  for (const v of videos) {
    if (filtre && v.numero !== filtre) continue;
    for (const [i, plan] of v.plans.entries()) {
      let capture = null;
      if (plan.capture) {
        const fichier = path.join(CAPTURES, plan.capture);
        if (fs.existsSync(fichier)) capture = pathToFileURL(fichier).href;
        else manquantes.push(plan.capture);
      }
      const donnees = {
        numero: v.numero,
        pack: v.pack,
        titre: v.titre,
        description: v.description,
        etape: plan.etape,
        mode: plan.mode || (plan.capture ? "navigateur" : "accroche"),
        url: plan.url,
        premier: i === 0,
        capture,
      };
      await page.addInitScript((d) => { window.PLAN = d; }, donnees);
      await page.goto(gabarit);
      await page.waitForLoadState("load");
      const nom = `v${String(v.numero).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}.png`;
      await page.screenshot({ path: path.join(SORTIE, nom) });
      total += 1;
    }
  }
  await navigateur.close();
  console.log(`${total} visuel(s) écrits dans ${SORTIE}`);
  if (manquantes.length) console.log(`Captures manquantes : ${manquantes.join(", ")}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
