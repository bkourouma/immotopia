# Générateur de documents

Le Générateur de documents produit des documents immobiliers (bail, quittance,
état des lieux, mise en demeure, mandat, etc.) à partir des données de l'agence.
Il est accessible par le menu « Générateur de documents », à la route web
`/tenant/:tenantId/document-generator`. L'API est montée sous
`/api/tenants/:tenantId/document-generator/*` (catalogue, préremplissage,
génération, historique).

## Fonctionnement

- Le catalogue est écrit **en code** : `packages/api/src/services/document-generator/`.
  Chaque type est une définition TypeScript qui décrit les étapes (entités à choisir,
  champs à saisir), le préremplissage et le gabarit.
- Le catalogue compte **241 types** répartis en **12 catégories** (location, vente,
  gestion, copropriété, travaux, administratif, financier, juridique, états des lieux,
  promotion, assurance, diagnostics). Les formats sont le PDF et le DOCX, selon le type.
- Le front est générique : il affiche le catalogue, l'assistant pas-à-pas et l'historique
  sans logique propre à chaque type.
- Chaque génération est enregistrée dans l'historique (modèle `GeneratedDocument`).
- **Annulation** : un document s'annule (statut `VOID`, `DELETE` sur l'historique). La ligne
  et le fichier ne sont jamais supprimés physiquement ; l'opération est idempotente.
- **Droits** : l'accès au module exige `DOCUMENT_GENERATOR_USE`. Chaque type exige en plus sa
  propre permission (`requiredPermission`), re-vérifiée côté serveur à la génération.
  La permission du module ne suffit jamais seule.

## Ajouter un type

Le guide complet est dans
[`packages/api/src/services/document-generator/README.md`](../../packages/api/src/services/document-generator/README.md),
à lire d'abord. En résumé :

1. Ouvrir le fichier de la catégorie dans `definitions/` (une nouvelle catégorie demande
   un fichier, une ligne dans `definitions/index.ts` et un libellé dans `categories.ts`).
2. Écrire la définition (étapes, champs, gabarit) et l'ajouter à la liste exportée.
3. Préremplir uniquement avec des chemins présents dans `SUPPORTED_PREFILL_PATHS`
   (`prefill.ts`).
4. Lancer le test du catalogue depuis `packages/api` :
   `npx jest __tests__/unit/document-generator-definitions.test.ts`.
5. Traduire : les libellés, descriptions, mots-clés, options, étapes et champs passent
   par `t()` dans `toPublicDef`, mais `npm run i18n:extract` ne les voit pas. Ajouter les
   textes à la main dans `packages/api/src/i18n/locales/en.json` et `ar.json` (voir
   [docs/architecture/i18n.md](../architecture/i18n.md)). Si une catégorie est ajoutée,
   mettre à jour aussi le classeur des fonctionnalités (voir
   [docs/fonctionnalites/README.md](../fonctionnalites/README.md)).

## Traduction

Le texte français est la clé de traduction. Les libellés et options du catalogue sont
traduits au moment de servir le catalogue. Les **gabarits** (corps des documents) restent
en français, tels qu'écrits dans la définition.

Les textes publics du catalogue (environ 5 100 chaînes) sont dans les catalogues API en et ar,
mais `npm run i18n:extract` ne les voit pas : il les range parmi les traductions non
référencées. **Ne jamais lancer `--prune` sur le catalogue API** sans avoir vérifié ce qu'il
retire, sous peine de perdre les traductions du générateur.

## Limites connues

- **Montants non calculés** : les montants saisis par l'utilisateur sont repris tels quels.
  L'application ne calcule ni ne recalcule aucun total, aucune TVA, aucune indexation, et
  la validation ne contrôle pas l'arithmétique entre les champs.
- **Gabarits en français seulement** : pas de version anglaise ni arabe du corps des documents.
- **Arabe non rendu** : le PDF remplace les caractères arabes par « ? ». Le DOCX n'a
  aucun traitement de droite à gauche (à vérifier avant tout usage en arabe).
- **Devise non convertie** : aucun taux de change. Un montant est formaté avec des espaces
  pour les milliers, une virgule pour les décimales, puis le code de devise trouvé dans le
  contexte (`currency`, `agency.currency` ou `lease.currency`). Sans devise, seul le nombre
  est affiché. Le format exact selon les pays reste à vérifier.
- **Mise en page simple** : pas d'éditeur de gabarit ni de mise en page propre à l'agence.
  Le PDF affiche l'en-tête de l'agence avec son logo et un pied de page numéroté. Le DOCX
  affiche l'en-tête de l'agence en texte seul (logo non inséré), un pied de page avec le
  nom de l'émetteur, le numéro et la pagination.
- **Valeur juridique indicative** : les modèles ne remplacent pas un conseil juridique. Une
  mention de valeur indicative figure dans plusieurs gabarits (à vérifier type par type) ; un
  juriste doit les relire avant signature.
