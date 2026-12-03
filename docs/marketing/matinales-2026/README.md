# Démo des Matinales de l'Immobilier Digital (10/12/2026)

Support retenu : une **présentation PowerPoint** (une diapositive par étape,
capture réelle à gauche, processus et étape à droite), les processus de chaque
module rangés dans l'ordre où l'agence les déroule. Les visuels « vidéo »
ci-dessous restent régénérables.

## Présentation PowerPoint

| Fichier             | Rôle                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `presentation.json` | Modules, processus dans l'ordre du métier, étapes (capture, texte, URL affichée)              |
| `presentation.cjs`  | Produit `visuels/ImmoTopia-Matinales-2026.pptx` (pptxgenjs)                                   |
| `ppt-captures.cjs`  | Captures du début des processus (parc, fiche du bien, mandat de gestion, propriétaires, lots) |

```bash
NODE_PATH="<node_modules contenant playwright>" node docs/marketing/matinales-2026/ppt-captures.cjs
node docs/marketing/matinales-2026/presentation.cjs
```

Une étape sans `texte` reprend celui de `plans.json` ; `hauteur` (0 à 1) rogne
le bas d'une capture.

## Visuels « vidéo »

Visuels « écran partagé » des 12 vidéos (gestion locative et syndic) : à
gauche une vraie capture de l'application, à droite le titre de la vidéo, une
description courte et l'étape en cours. Scripts complets : document Claude
« Scripts vidéos démo — Matinales de l'Immobilier Digital ».

| Fichier         | Rôle                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------- |
| `plans.json`    | Les 12 vidéos : titre, description, une ligne par plan (étape, capture, mode, URL affichée) |
| `captures.json` | Les écrans à capturer : compte, route, action avant capture                                 |
| `capture.cjs`   | Produit `captures/*.png` depuis l'instance de démo (Playwright)                             |
| `gabarit.html`  | Mise en page 1920 × 1080 d'un plan                                                          |
| `compose.cjs`   | Produit `visuels/vNN-PP.png` (un PNG par plan)                                              |

`captures/` et `visuels/` sont régénérables et ignorés par Git.

## Refaire les visuels

1. Instance de démo sur la branche, données du tournage chargées
   (`packages/api/prisma/seeds/tournage/README.md`), `api-demo` et `web-demo`
   démarrés (8800 / 3300).
2. Captures, puis composition (Playwright n'est pas une dépendance du dépôt :
   le passer par `NODE_PATH`, ou `npx playwright@1` installé à part) :

```bash
NODE_PATH="<dossier node_modules contenant playwright>" node docs/marketing/matinales-2026/capture.cjs
NODE_PATH="<idem>" node docs/marketing/matinales-2026/compose.cjs      # toutes les vidéos
NODE_PATH="<idem>" node docs/marketing/matinales-2026/compose.cjs 7    # la vidéo 7 seule
```

3. Les captures modifient les données (bail créé, relevé généré, budget
   approuvé…) : relancer le seed du tournage avant de filmer.

Les URL affichées dans la barre du navigateur sont abrégées pour l'image
(`app.immotopia.cloud/...`), elles ne sont pas cliquables.
