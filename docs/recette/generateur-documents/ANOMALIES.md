# Anomalies - Générateur de documents (recette du 16/12/2026)

Agence « Test - Pack Agence 3 ans » (e5c77e8c-...), base jetable, API 8830, web 3330.

## GEN-01 - La génération échoue en 500 : numérotation impossible (BLOQUANT) - CORRIGÉE

- Reproduire : `POST /api/tenants/:tid/document-generator/generate` pour n'importe quel type de la catégorie engine, ou assistant jusqu'à « Générer le document ».
- Constaté : 500 « L'opération n'a pas pu être enregistrée ». Log : `Raw query failed. Code 42883 : la fonction pg_catalog.substring(text, bigint) n'existe pas`.
- Attendu : 201 avec numéro `DG-AAAA-NNNN`.
- Cause : `nextGeneratedNumber` (packages/api/src/services/document-generator/generated-document-service.ts:~80) passait `prefix.length + 1` en paramètre Prisma ; Prisma le lie en bigint, et `substring(text FROM bigint)` n'existe pas dans PostgreSQL. Les tests unitaires mockent `$queryRaw`, d'où l'absence de détection.
- Correctif : `CAST(<position> AS integer)` dans les deux `substring`. Test de régression ajouté (document-generator-service.test.ts : « type la position de `substring` en entier »). Rejoué : 270 générations, numéros DG-2026-0001 à 0270 sans trou ni doublon.

## GEN-02 - Catalogue figé dans l'ancienne langue après un changement de langue (mineur) - CORRIGÉE

- Reproduire : ouvrir l'onglet Historique en FR, passer en EN/AR par le sélecteur de langue.
- Constaté : colonnes et textes de l'interface traduits, mais la colonne « Type » (et les libellés du catalogue/assistant) restent en français jusqu'au rechargement de la page.
- Attendu : libellés du catalogue dans la langue choisie sans rechargement.
- Cause : la clé react-query du catalogue ne portait pas la langue ; le serveur traduit le catalogue (Accept-Language) et `staleTime` = référence.
- Correctif : `language: i18next.language` dans la clé, dans DocumentGeneratorPage.tsx et DocumentGeneratorWizardPage.tsx. Tests catalogue + navigation : 23/23. Non rejoué dans le navigateur après correctif (le changement de langue écrit la préférence du compte partagé entre lots ; je l'avais déjà rétablie en FR).

## GEN-03 - Montants sans devise hors des documents liés à un bail (majeur) - PARTIELLEMENT CORRIGÉE (balayage 2)

- Balayage 2 : le modèle `Tenant` ne porte pas de devise (aucune migration créée) ; le bail porte `currency`. Correctif : `prefill` renvoie `currency` (devise du bail choisi, franc CFA affiché « FCFA » quel que soit son code XOF/CFA, GNF ou autre conservés) ; le champ montant de l'assistant (suffixe, plus d'« FCFA » figé) et le récapitulatif l'utilisent ; les documents (`lease.currency`) impriment la même forme (« 310 000 FCFA » au lieu de « XOF »). Sans bail choisi : aucune devise n'est inventée (documents sans devise, champ en FCFA par défaut) - hypothèse prudente, voir « Hypothèses métier ».
- Fichiers : prefill.ts (`displayCurrency`, `computePrefill`), types.ts, FieldRenderer.tsx, GeneratorWizard.tsx, RecapStep.tsx, wizard-logic.ts, document-generator-service.ts, types/document-generator.ts. Tests : document-generator-recette2.test.ts, document-generator-fields.test.tsx, document-generator-wizard-logic.test.ts.
- Reste : agence sans bail (compromis de vente, facture...) toujours sans devise imprimée.

### Constat initial (recette 1)

- Constaté : compromis de vente, facture, etc. affichent « 150 000 » sans devise ; les documents avec bail affichent « XOF » ; l'adornment des champs montant du formulaire est toujours « FCFA » (FieldRenderer.tsx:105), le récapitulatif mélange « 310 000 XOF » et « 310 000 FCFA ».
- Cause : le contexte (`buildGeneratorContext`, prefill.ts:~373) n'expose pas `agency.currency` ; l'agence n'a pas de devise portée par le modèle Tenant. Limite déjà documentée (README « Devise non convertie »).
- Piste : exposer une devise d'agence (pays -> XOF / GNF) ; hypothèse prudente retenue : ne rien inventer. L'adornment « FCFA » est faux pour une agence guinéenne (GNF).

## GEN-04 - Arabe : PDF remplace les caractères arabes par « ? », DOCX sans sens RTL (majeur pour les utilisateurs arabes) - CORRIGÉE (balayage 2)

- Correctif PDF (engine/pdf-renderer.ts) : tout texte passe par une `TextFace` (lib/signature/seal-text, déjà utilisée par les autres PDF arabes) ; quand un texte hors WinAnsi est imprimé (saisie arabe, nom d'agence arabe), la police Noto Sans Arabic est embarquée (sous-ensemble) : lettres liées, ordre bidirectionnel, ligne arabe alignée à droite, texte logique conservé (ActualText) ; en-tête et pied de page équivalents réécrits avec la même face (`drawUnicodeHeader`, `drawUnicodeFooters`) ; pas de justification mot à mot d'une ligne arabe ; cases à cocher imprimées « [ ] » (GEN-11). Sans texte arabe, rendu inchangé (police standard, en-tête commun).
- Correctif DOCX (engine/docx-renderer.ts) : paragraphe arabe `w:bidi`, segments arabes `w:rtl` + `w:rFonts cs` + `szCs`, `w:lang bidi="ar-SA"`, pied de page idem ; un paragraphe français contenant un mot arabe reste LTR.
- Tests : document-generator-engine.test.ts (2 nouveaux). Vérifié sur 12 types en AR (PDF + DOCX).
- Non fait (décision produit, voir GEN-12) : traduction du texte fixe des gabarits.

### Constat initial (recette 1)

- Reproduire : saisir « أبيدجان - مرحبا » dans un champ texte, générer en PDF puis DOCX.
- Constaté : PDF : « Fait à ??????? - ????? ?? Ça va » ; DOCX : texte arabe conservé mais pas de `w:bidi` / rtl. Corps des gabarits toujours en français quelle que soit la langue de l'interface.
- Cause : engine/pdf-renderer.ts (Helvetica/WinAnsi, `sanitizeForPdf`). Piste : réutiliser lib/documents/pdf-arabic.ts (déjà utilisé par statement-pdf-ar.ts).

## GEN-05 - Le fichier d'un document annulé est identique à l'original, sans marque « ANNULÉ » (mineur) - RESTANTE (conforme à la spec, à arbitrer)

- Constaté : après annulation (statut VOID, numéro conservé, ligne grisée avec étiquette « Annulé » dans l'historique), `GET .../download` renvoie 200 et le fichier d'origine, indistinguable d'un document valable une fois téléchargé.
- Attendu (brief) : non téléchargeable ou marqué. La spec/confirmation UI dit explicitement « restera téléchargeable ».
- Option prudente et réversible : filigrane « ANNULÉ » apposé au téléchargement (PDF) ; non fait (choix métier, DOCX plus lourd).
- Pas de champ « motif » d'annulation : la spec n'en prévoit pas (DELETE sans corps). Signalé.

## GEN-06 - Documents bail/quittance Word (builtin) sans numéro DG imprimé (cosmétique) - CORRIGÉE (balayage 2)

- Correctif : `stampGeneratedNumber` (builtin-delegate.ts) écrit, après réservation du numéro DG, une COPIE du DOCX dans le stockage des documents générés avec « N° DG-AAAA-NNNN » en tête du corps ; l'historique pointe sur la copie ; le fichier du RentalDocument (numérotation du bail) n'est jamais modifié. Si la structure du DOCX est inattendue, l'original est référencé comme avant. Test : document-generator-recette2.test.ts. Vérifié : 4 types DOCX délégués, numéro présent.

### Constat initial (recette 1)

- Constaté : bail d'habitation, bail commercial, quittance, relevé de loyer (4 types délégués au service DOCX existant) n'impriment pas `DG-AAAA-NNNN` (ils portent leur propre référence bail), contrairement aux 237 types engine.
- Cause : engine/builtin-delegate.ts (gabarits DOCX existants, hors territoire).

## GEN-07 - Un locataire client sans lien avec le bail est accepté (mineur) - CORRIGÉE (balayage 2)

- Correctif : `linkPartiesToLease` (definitions/index.ts) donne `dependsOn: 'lease'` à toute étape `tenantClient` ou `owner` placée APRÈS un bail obligatoire (une quarantaine de types juridiques, locatifs, états des lieux) ; l'assistant exige alors le bail d'abord, la liste est filtrée aux parties du bail (`listEntities` : `leaseId` pour tenantClient/owner) et `areLinked` rejette un locataire étranger au bail (400 « Ces éléments ne sont pas liés entre eux »). Bail facultatif ou placé après : rien n'est imposé. Test : document-generator-recette2.test.ts. Vérifié en réel (prefill 400 / 200).

### Constat initial (recette 1)

- Constaté : mise en demeure (mise-en-demeure-payer-loyers) générée avec `tenantClient` = Salimata Kouadio pour le bail BAIL-2026-0051 d'Estelle Fofana (201). Seule la paire bien/bail est contrôlée (`dependsOn` -> `areLinked`).
- Cause : entity-resolvers.ts:653-658 ne contrôle que les étapes avec `dependsOn` ; les étapes `tenantClient`/`contact` n'en portent pas. Document juridique pouvant mélanger partie et bail.
- Piste : `dependsOn: 'lease'` sur les étapes tenantClient des types locatifs/juridiques (définitions = hors territoire).

## GEN-08 - Messages d'erreur : titre non texte (nit) - CORRIGÉE (balayage 2)

- Correctif : generateHandler distingue « Titre invalide. » (non texte) de « ne doit pas dépasser 200 caractères ». Vérifié en réel.
- Constat initial : `title: ['a']` renvoie « Le titre ne doit pas dépasser 200 caractères » au lieu de « Titre invalide » (document-generator-controller.ts:~156).

## GEN-09 - Avertissements console antd `InputNumber addonAfter` déprécié (cosmétique) - CORRIGÉE (balayage 2)

- Cause réelle : le `addonAfter: 'FCFA'` de FieldRenderer.tsx (pas `montantSaisiProps`, qui ne porte que formatter/parser). Correctif : `suffix` (devise du bail, FCFA par défaut). Tests fields : 19/19. Non rejoué dans la console du navigateur (balayage sans navigateur) : à confirmer à l'oeil.

## GEN-10 - `attestation-mandat` : le « Numéro de mandat » saisi n'est jamais imprimé (mineur) - CORRIGÉE

- Trouvé par un contrôle systématique « champ du formulaire jamais référencé par le gabarit » sur les 237 définitions engine : seul cas réel (les autres champs listés sont des cases qui pilotent des `showIf`).
- Correctif : paragraphe « Référence du mandat : {{values.numeroMandat}}. » (conditionnel) dans definitions/administratif.ts.

## GEN-11 - Case à cocher « ☐ » remplacée par « ? » dans le PDF de l'offre d'achat (mineur) - CORRIGÉE

- `sale-offre-achat` : « Le vendeur déclare : ☐ accepter l'offre ☐ refuser... » sortait « ? accepter l'offre ? refuser... » en PDF (U+2610 hors WinAnsi, absent aussi de la police arabe). Détecté par la comparaison du nombre de « ? » PDF / DOCX.
- Correctif : le moteur PDF imprime « [ ] » / « [x] » pour ☐ ☑ ☒ (le DOCX garde le glyphe). Aucun autre caractère hors WinAnsi dans les définitions (hors accents combinants d'un utilitaire de mots-clés).

## GEN-12 - Gabarits uniquement en français quelle que soit la langue (décision produit) - RESTANTE

- Générer avec `Accept-Language: en` ou `ar` : libellés d'erreur et catalogue traduits, mais le texte fixe du document reste français (limite documentée du README). Le rendu des saisies en arabe est correct (GEN-04). Traduire les 237 gabarits relève d'une décision produit (langue du document par type ? par agence ?).

## GEN-13 - Le titre saisi n'apparaît pas dans les 4 DOCX délégués (cosmétique) - RESTANTE

- bail d'habitation, bail commercial, quittance, relevé : le titre n'est enregistré que dans l'historique ; le document garde le titre du service DOCX existant (hors territoire).

## GEN-05 - inchangée : filigrane « ANNULÉ » non réalisé (décision produit ouverte, consigne).

## Observations hors territoire (gabarits / catalogue)

- Aucune. Balayage PDF des 241 types : 0 placeholder `{{...}}`, 0 `undefined`/`null`/`NaN`, 0 mojibake, en-tête agence présent partout. Les « montants totaux » sont saisis, jamais calculés (limite documentée).

## Hypothèses métier

- Annulation : pas de motif ni de filigrane (spec). Devise : aucune devise par défaut inventée.
- Balayage 2 : devise = celle du bail ; XOF/CFA/FCFA affichés « FCFA » (convention des écrans locatifs, option réversible : `displayCurrency` dans prefill.ts:~180) ; sans bail, pas de devise imprimée.
- GEN-07 : la règle « locataire / bailleur client lié au bail » s'applique à tous les types dont le bail est obligatoire (règle générique dans `linkPartiesToLease`, retirable en une ligne) ; un bailleur absent du bail n'est pas contrôlé.
- GEN-06 : la copie estampillée du DOCX délégué remplace, pour l'historique et le téléchargement, le fichier du RentalDocument (qui reste intact et référencé par `rentalDocumentId`).
