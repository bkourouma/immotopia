#!/usr/bin/env node
/**
 * Présentation PowerPoint des Matinales (gestion locative et syndic).
 *
 * Une diapositive par étape : à gauche la vraie capture de l'application, à
 * droite le processus, sa description et l'étape en cours. Les processus de
 * chaque module suivent l'ordre du métier (presentation.json).
 *
 *   node docs/marketing/matinales-2026/presentation.cjs
 *
 * Sortie : visuels/ImmoTopia-Matinales-2026.pptx (ignoré par Git).
 * pptxgenjs n'est pas une dépendance du dépôt : le passer par NODE_PATH s'il
 * n'est pas résolu (voir README.md).
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip"); // dépendance de pptxgenjs

const ICI = __dirname;
const CAPTURES = path.join(ICI, "captures");
const SORTIE = path.join(ICI, "visuels", "ImmoTopia-Matinales-2026.pptx");

const THEME = {
  name: "ImmoTopia Matinales",
  headFontFace: "Calibri",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "0E1530", lt1: "FFFFFF", dk2: "1A2244", lt2: "C3CBE6",
    accent1: "F28C28", accent2: "5B5BF0", accent3: "2E3A6B", accent4: "8A94B8",
    accent5: "22C55E", accent6: "E5E7EB", hlink: "5B5BF0", folHlink: "8A94B8",
  },
};
const H = THEME.colors;

/** Largeur et hauteur d'un PNG, lues dans son en-tête. */
function taillePng(fichier) {
  const b = fs.readFileSync(fichier);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

function construire() {
  const donnees = JSON.parse(fs.readFileSync(path.join(ICI, "presentation.json"), "utf8"));
  const plans = JSON.parse(fs.readFileSync(path.join(ICI, "plans.json"), "utf8"));
  // Texte, mode et URL déjà rédigés pour les vidéos, réutilisés par défaut.
  const parCapture = {};
  for (const v of plans) for (const p of v.plans) if (p.capture && !parCapture[p.capture]) parCapture[p.capture] = p;

  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE"; // 13,333 × 7,5 pouces
  pres.title = donnees.titre;
  pres.author = "ImmoTopia";
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  // Couleurs en hexadécimal : le rendu ne dépend pas d'un post-traitement du thème.
  const C = { background1: H.lt1, background2: H.lt2, accent1: H.accent1, accent2: H.accent2, accent4: H.accent4 };

  // Zones de texte communes (zones de texte simples : l'alignement des espaces
  // réservés n'est pas respecté partout).
  const Z = {
    processus: { x: 8.75, y: 1.2, w: 4.1, h: 1.35, fontSize: 30, bold: true, align: "left", color: C.background1, valign: "bottom", margin: 0, fit: "shrink", isTextBox: true, objectName: "processus" },
    description: { x: 8.75, y: 2.7, w: 4.1, h: 1.3, fontSize: 15, color: C.background2, valign: "top", margin: 0, isTextBox: true, objectName: "description" },
    module: { x: 0.7, y: 2.3, w: 5.2, h: 1.6, fontSize: 44, bold: true, align: "left", color: C.background1, valign: "bottom", margin: 0, isTextBox: true, objectName: "module" },
    accroche: { x: 0.7, y: 4.1, w: 5.0, h: 1.4, fontSize: 18, color: C.background2, valign: "top", margin: 0, isTextBox: true, objectName: "accroche" },
    titre: { x: 0.9, y: 2.2, w: 11.5, h: 2.0, fontSize: 48, bold: true, align: "left", color: C.background1, valign: "bottom", margin: 0, isTextBox: true, objectName: "titre" },
    sous: { x: 0.9, y: 4.4, w: 11.5, h: 1.2, fontSize: 22, color: C.background2, valign: "top", margin: 0, isTextBox: true, objectName: "sous" },
  };

  const pied = [
    { text: { text: "ImmoTopia", options: { x: 8.75, y: 6.85, w: 1.2, h: 0.3, fontSize: 12, bold: true, color: C.accent1, margin: 0 } } },
    { text: { text: "immotopia.cloud", options: { x: 9.95, y: 6.85, w: 2, h: 0.3, fontSize: 12, color: C.background2, margin: 0 } } },
  ];
  pres.defineSlideMaster({
    title: "ETAPE",
    background: { color: H.dk1 },
    objects: [
      { rect: { x: 8.3, y: 0, w: 5.033, h: 7.5, fill: { color: H.dk2 } } },
      ...pied,
    ],
    slideNumber: { x: 12.3, y: 6.85, w: 0.55, h: 0.3, fontSize: 11, color: H.accent4, align: "right" },
  });
  pres.defineSlideMaster({
    title: "SECTION",
    background: { color: H.dk1 },
    objects: [
      { text: { text: "ImmoTopia · immotopia.cloud", options: { x: 0.7, y: 6.85, w: 4, h: 0.3, fontSize: 12, color: H.accent4, margin: 0 } } },
    ],
    slideNumber: { x: 12.3, y: 6.85, w: 0.55, h: 0.3, fontSize: 11, color: H.accent4, align: "right" },
  });
  pres.defineSlideMaster({
    title: "COUVERTURE",
    background: { color: H.dk1 },
    objects: [
    ],
  });

  // ── Couverture
  const couv = pres.addSlide({ masterName: "COUVERTURE" });
  couv.addText([{ text: "Immo", options: { color: C.background1 } }, { text: "Topia", options: { color: C.accent1 } }], { x: 0.9, y: 0.8, w: 4, h: 0.7, fontSize: 32, bold: true, margin: 0, isTextBox: true, objectName: "logo" });
  couv.addText(donnees.titre, { ...Z.titre, align: "left" });
  couv.addText([{ text: donnees.sousTitre, options: { breakLine: true } }, { text: donnees.date, options: { fontSize: 16, color: C.accent1 } }], { ...Z.sous, align: "left" });

  for (const [mi, module] of donnees.modules.entries()) {
    pres.addSection({ title: module.nom });
    const total = module.processus.length;

    // ── Intercalaire : la suite des processus du module, dans l'ordre
    const sec = pres.addSlide({ masterName: "SECTION", sectionTitle: module.nom });
    sec.addText(`Module ${mi + 1}`.toUpperCase(), { x: 0.7, y: 1.7, w: 4, h: 0.4, fontSize: 14, bold: true, charSpacing: 3, color: C.accent1, margin: 0, isTextBox: true, objectName: "module-numero" });
    sec.addText(module.nom, { ...Z.module, align: "left" });
    sec.addText(module.accroche, { ...Z.accroche, align: "left" });
    const pas = Math.min(0.72, 5.8 / total);
    module.processus.forEach((pr, i) => {
      const y = 0.85 + i * pas;
      sec.addShape(pres.ShapeType.ellipse, { x: 6.6, y: y + 0.06, w: 0.48, h: 0.48, fill: { color: C.accent2 }, line: { color: C.accent2 }, objectName: `numero-${i + 1}` });
      sec.addText(String(i + 1), { x: 6.6, y: y + 0.06, w: 0.48, h: 0.48, fontSize: 16, bold: true, color: C.background1, align: "center", valign: "middle", margin: 0, isTextBox: true });
      if (i < total - 1) sec.addShape(pres.ShapeType.line, { x: 6.84, y: y + 0.54, w: 0, h: pas - 0.48, line: { color: H.accent3, width: 1.5 } });
      sec.addText([
        { text: pr.titre, options: { bold: true, color: C.background1, fontSize: 18, breakLine: true } },
        { text: `${pr.etapes.length} étape${pr.etapes.length > 1 ? "s" : ""}`, options: { color: C.accent4, fontSize: 12 } },
      ], { x: 7.3, y, w: 5.4, h: 0.6, valign: "middle", margin: 0, isTextBox: true, objectName: `processus-${i + 1}` });
    });

    // ── Une diapositive par étape
    module.processus.forEach((pr, pi) => {
      pr.etapes.forEach((et, ei) => {
        const ref = parCapture[et.capture] || {};
        const texte = et.texte || ref.etape;
        const mode = et.mode || ref.mode || "navigateur";
        const url = et.url || ref.url || "app.immotopia.cloud";
        const fichier = path.join(CAPTURES, et.capture);
        if (!fs.existsSync(fichier)) throw new Error(`Capture absente : ${et.capture}`);
        if (!texte) throw new Error(`Texte d'étape absent : ${et.capture}`);
        const t = taillePng(fichier);

        const s = pres.addSlide({ masterName: "ETAPE", sectionTitle: module.nom });
        s.addNotes(`${module.nom} — ${pr.titre} — étape ${ei + 1} sur ${pr.etapes.length} : ${texte}`);

        // Capture à gauche
        if (mode === "telephone") {
          const hImg = 6.1, wImg = hImg * (t.w / t.h);
          const x = 0.5 + (7.8 - wImg) / 2, y = (7.5 - hImg) / 2;
          s.addShape(pres.ShapeType.roundRect, { x: x - 0.14, y: y - 0.14, w: wImg + 0.28, h: hImg + 0.28, rectRadius: 0.35, fill: { color: "05080F" }, line: { color: H.accent3, width: 1.5 }, shadow: { type: "outer", blur: 12, offset: 4, angle: 90, color: "000000", opacity: 0.45 }, objectName: "telephone" });
          s.addImage({ path: fichier, x, y, w: wImg, h: hImg, rounding: false, altText: texte, objectName: "capture" });
        } else {
          const wImg = 7.6, hPleine = wImg * (t.h / t.w), part = et.hauteur || 1;
          const hImg = hPleine * part, barre = 0.36;
          const x = 0.5, y = (7.5 - (hImg + barre)) / 2;
          s.addShape(pres.ShapeType.roundRect, { x, y, w: wImg, h: hImg + barre, rectRadius: 0.1, fill: { color: "FFFFFF" }, line: { color: "FFFFFF" }, shadow: { type: "outer", blur: 14, offset: 5, angle: 90, color: "000000", opacity: 0.45 }, objectName: "navigateur" });
          ["FF5F57", "FEBC2E", "28C840"].forEach((c, k) => s.addShape(pres.ShapeType.ellipse, { x: x + 0.16 + k * 0.2, y: y + 0.12, w: 0.12, h: 0.12, fill: { color: c }, line: { color: c } }));
          s.addShape(pres.ShapeType.roundRect, { x: x + 0.85, y: y + 0.07, w: wImg - 1.0, h: 0.22, rectRadius: 0.11, fill: { color: "F1F3F8" }, line: { color: "F1F3F8" } });
          s.addText(url, { x: x + 1.0, y: y + 0.07, w: wImg - 1.3, h: 0.22, fontSize: 10, color: "4B5563", valign: "middle", margin: 0, isTextBox: true, objectName: "adresse" });
          const img = { path: fichier, x, y: y + barre, w: wImg, h: hImg, altText: texte, objectName: "capture" };
          if (part < 1) img.sizing = { type: "crop", w: wImg, h: hImg, x: 0, y: 0 };
          if (part < 1) img.h = hPleine;
          s.addImage(img);
        }

        // Panneau de droite
        s.addShape(pres.ShapeType.roundRect, { x: 8.75, y: 0.6, w: 1.55, h: 0.4, rectRadius: 0.08, fill: { color: C.accent2 }, line: { color: C.accent2 }, objectName: "pastille" });
        s.addText(`Processus ${pi + 1}`, { x: 8.75, y: 0.6, w: 1.55, h: 0.4, fontSize: 13, bold: true, color: C.background1, align: "center", valign: "middle", margin: 0, isTextBox: true });
        s.addText(module.nom.toUpperCase(), { x: 10.45, y: 0.6, w: 2.5, h: 0.4, fontSize: 12, charSpacing: 2, color: C.background2, valign: "middle", margin: 0, isTextBox: true, objectName: "module" });
        s.addText(pr.titre, { ...Z.processus, align: "left" });
        s.addText(pr.description, { ...Z.description, align: "left" });

        // Avancement : un point par étape du processus
        const n = pr.etapes.length, d = 0.2, ecart = Math.min(0.42, 4.1 / n);
        for (let k = 0; k < n; k++) {
          const fait = k < ei, courant = k === ei;
          s.addShape(pres.ShapeType.ellipse, {
            x: 8.75 + k * ecart, y: 4.3, w: d, h: d,
            fill: { color: courant ? H.accent1 : fait ? H.accent4 : H.dk2 },
            line: { color: courant ? H.accent1 : H.accent4, width: 1.25 },
            objectName: `avancement-${k + 1}`,
          });
        }

        s.addShape(pres.ShapeType.roundRect, { x: 8.75, y: 4.75, w: 4.1, h: 1.8, rectRadius: 0.12, fill: { color: H.dk1 }, line: { color: H.accent3, width: 1 }, objectName: "carte-etape" });
        s.addText(`ÉTAPE ${ei + 1} SUR ${n}`, { x: 9.0, y: 4.92, w: 3.6, h: 0.3, fontSize: 12, bold: true, charSpacing: 2, color: C.accent1, margin: 0, isTextBox: true, objectName: "etape-numero" });
        s.addText(texte, { x: 9.0, y: 5.25, w: 3.65, h: 1.15, fontSize: 19, bold: true, color: C.background1, valign: "top", margin: 0, isTextBox: true, fit: "shrink", objectName: "etape" });
      });
    });
  }

  // ── Conclusion
  pres.addSection({ title: "Conclusion" });
  const fin = pres.addSlide({ masterName: "COUVERTURE", sectionTitle: "Conclusion" });
  fin.addText([{ text: "Immo", options: { color: C.background1 } }, { text: "Topia", options: { color: C.accent1 } }], { x: 0.9, y: 0.8, w: 4, h: 0.7, fontSize: 32, bold: true, margin: 0, isTextBox: true, objectName: "logo" });
  fin.addText("Moins d'administratif, plus de temps pour vos clients", { ...Z.titre, align: "left" });
  fin.addText([{ text: "Merci — place aux questions", options: { breakLine: true } }, { text: "immotopia.cloud", options: { fontSize: 18, color: C.accent1 } }], { ...Z.sous, align: "left" });

  return pres;
}

async function main() {
  const pres = construire();
  fs.mkdirSync(path.dirname(SORTIE), { recursive: true });
  // pptxgenjs écrit des entrées de dossier dans l'archive, que certains services
  // de stockage refusent d'ouvrir : on les retire.
  // (zip.remove d'un dossier supprimerait aussi son contenu : on recopie les fichiers seuls.)
  const source = await JSZip.loadAsync(await pres.write({ outputType: "nodebuffer" }));
  const zip = new JSZip();
  for (const [chemin, entree] of Object.entries(source.files)) {
    if (!entree.dir) zip.file(chemin, await entree.async("nodebuffer"), { createFolders: false });
  }
  fs.writeFileSync(SORTIE, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  const n = Object.keys(zip.files).length;
  if (n < 10) throw new Error(`Archive incomplète (${n} fichiers)`);
  console.log(`Présentation écrite : ${SORTIE}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
