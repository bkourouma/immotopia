#!/usr/bin/env node
/**
 * Mesure du chunk d'entrée (REFONTE_UI_UX.md §8.1).
 *
 * Ce script existe parce que la mesure à la main s'est révélée peu fiable : le
 * build produit six fichiers nommés `index-<hash>.js`, et rien dans leur nom ne
 * dit lequel le navigateur charge en premier. Seul `index.html` le dit. Une
 * mesure prise sur le mauvais fichier se compare mal à la précédente, et la
 * dérive passe inaperçue — c'est exactement ce qui est arrivé entre le Lot 1 et
 * le Lot 2, pour 798 o.
 *
 * Ce qui est mesuré ici est le **chemin critique** : le module d'entrée plus
 * tout ce que le document précharge (`modulepreload`), car le navigateur les
 * demande avant le premier rendu. Le budget du §8.1 porte sur cet ensemble, pas
 * sur le seul fichier d'entrée.
 *
 * Usage :
 *   node scripts/measure-entry.mjs [--json] [--budget 226304]
 */

import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD_DIR = join(WEB_ROOT, 'build');

/**
 * Plafond du §8.1. Dépassement = sortie en échec.
 * Relevé de 225 280 à 226 304 o (+1 Kio) le 2026-09-29 : la marge n'était plus que de 58 o
 * et l'entrée de menu « Assistant IA » (super-admin) suffisait à la dépasser.
 * Relevé de 226 304 à 227 328 o (+1 Kio) le 2026-10-02, sur décision explicite de l'utilisateur :
 * les entrées de menu et routes du pack patrimoine (vagues B et C) dépassaient le plafond de 135 o.
 * Relevé de 227 328 à 228 352 o (+1 Kio) le 2026-10-16, sur décision explicite de l'utilisateur :
 * l'entrée de menu et la route de l'écran « Signatures » (spec 044, lot S5) dépassaient le plafond de 6 o.
 * Relevé de 228 352 à 229 376 o (+1 Kio) le 2026-10-18, sur décision explicite de l'utilisateur :
 * l'onglet « Prélèvements » (spec 042 P4) et la pastille de l'onglet « Paiements » (spec 047)
 * dépassaient le plafond de 42 o.
 * Relevé de 229 376 à 230 400 o (+1 Kio) le 2026-10-19, sur décision du superviseur :
 * la cloche de notifications, l'icône Messagerie et leurs entrées de menu (lot 3) ne laissaient que 269 o de marge.
 * Relevé de 230 400 à 231 424 o (+1 Kio) le 2026-11-10, sur décision du superviseur (PR de sécurité n°205) :
 * la redirection de connexion normalisée et la purge des données locales (expiration de session, changement de compte) dépassaient le plafond de 165 o.
 * Relevé de 231 424 à 234 496 o (+3 Kio) le 2026-11-11, sur demande de l'utilisateur (mise à jour groupée des dépendances, PR Dependabot n°212) :
 * antd 6.7, Radix et TanStack Query faisaient passer l'entrée à 234 199 o, soit 2 775 o au-dessus du plafond.
 * Relevé de 234 496 à 236 544 o (+2 Kio) le 2026-11-15, sur accord de l'utilisateur (aide interne, PR n°222) :
 * les routes /aide et « Avis sur l'aide » et la référence au runtime d'aide dans la table de préchargement des
 * routes portaient l'entrée à 235 720 o, après regroupement du socle d'aide en un seul chunk (-491 o).
 * Relevé de 236 544 à 240 640 o (+4 Kio) le 2026-12-18, sur décision explicite de l'utilisateur
 * (React Router 7, PR Dependabot n°275) : le routeur de la version 7 pèse environ 6 Ko de plus et portait
 * l'entrée à 240 149 o, soit 3 605 o au-dessus du plafond. Les essais d'allègement du build (alias vers le
 * paquet de production, annotations `@__PURE__`) s'arrêtaient à 237 593 o, encore au-dessus, au prix d'une
 * retouche du code tiers à la volée : non retenus.
 */
const DEFAULT_BUDGET = 240_640;

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const budgetArg = args.indexOf('--budget');
const budget = budgetArg >= 0 ? Number(args[budgetArg + 1]) : DEFAULT_BUDGET;

const indexHtml = join(BUILD_DIR, 'index.html');
if (!existsSync(indexHtml)) {
  console.error(`Aucun build trouvé : ${indexHtml} est absent. Lancez d'abord \`npm run build\`.`);
  process.exit(2);
}

const html = readFileSync(indexHtml, 'utf8');

/** Le module d'entrée, tel que le document le déclare. */
const entryMatch = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/);
if (!entryMatch) {
  console.error("index.html ne déclare aucun script de type module : structure de build inattendue.");
  process.exit(2);
}

/** Tout ce que le document demande avant le premier rendu. */
const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)].map(m => m[1]);
const stylesheets = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m => m[1]);

function measure(urlPath) {
  const file = join(BUILD_DIR, urlPath.replace(/^\//, ''));
  if (!existsSync(file)) return null;
  const bytes = readFileSync(file);
  return { path: urlPath, raw: bytes.length, gzip: gzipSync(bytes).length };
}

const entry = measure(entryMatch[1]);
const preloaded = preloads.map(measure).filter(Boolean);
const styles = stylesheets.map(measure).filter(Boolean);

const criticalJs = [entry, ...preloaded];
const totalJsGzip = criticalJs.reduce((sum, f) => sum + f.gzip, 0);
const totalCssGzip = styles.reduce((sum, f) => sum + f.gzip, 0);

if (asJson) {
  console.log(JSON.stringify({ entry, preloaded, styles, totalJsGzip, totalCssGzip, budget }, null, 2));
} else {
  console.log('Chemin critique — ce que le navigateur demande avant le premier rendu\n');
  console.log(`  entrée      ${entry.path}`);
  console.log(`              ${entry.raw.toLocaleString('fr-FR')} o brut · ${entry.gzip.toLocaleString('fr-FR')} o gzip`);
  for (const f of preloaded) {
    console.log(`  préchargé   ${f.path} · ${f.gzip.toLocaleString('fr-FR')} o gzip`);
  }
  for (const f of styles) {
    console.log(`  style       ${f.path} · ${f.gzip.toLocaleString('fr-FR')} o gzip`);
  }
  console.log('');
  console.log(`  JS critique ${totalJsGzip.toLocaleString('fr-FR')} o gzip (${criticalJs.length} fichier(s))`);
  console.log(`  CSS         ${totalCssGzip.toLocaleString('fr-FR')} o gzip`);
  console.log('');
  const marge = budget - totalJsGzip;
  console.log(`  budget §8.1 ${budget.toLocaleString('fr-FR')} o — ${marge >= 0 ? `marge ${marge.toLocaleString('fr-FR')} o` : `DÉPASSÉ de ${(-marge).toLocaleString('fr-FR')} o`}`);
}

process.exit(totalJsGzip > budget ? 1 : 0);
