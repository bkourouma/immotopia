# Générateur de documents : ajouter une définition

Le catalogue est écrit en code : une définition décrit les étapes (entités à choisir,
champs à saisir), le préremplissage et le gabarit. Le front est générique et ne change pas.

## Pas à pas

1. Ouvrir le fichier de la catégorie dans `definitions/` (`locatif.ts`, `travaux.ts`, ...).
   Une NOUVELLE catégorie demande un fichier, une ligne dans `definitions/index.ts` et un
   libellé dans `categories.ts`.
2. Ajouter la définition à la liste exportée du fichier.
3. Lancer `npx jest __tests__/unit/document-generator-definitions.test.ts` depuis `packages/api`.

## Définition `engine` (rendu PDF + DOCX par le moteur)

```ts
{
  key: 'ma-lettre', categoryKey: 'locatif', label: 'Ma lettre', description: '…', keywords: ['lettre'],
  requiredPermission: 'RENTAL_DOCUMENTS_GENERATE', formats: ['pdf', 'docx'], source: 'engine',
  steps: [
    { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
    { kind: 'form', key: 'form', label: 'Lettre', fields: [
      { key: 'date', label: 'Date', type: 'date', required: true, prefill: 'today' } ] }
  ],
  template: { title: 'Ma lettre', sections: [{ blocks: [{ type: 'paragraph', text: 'Le {{values.date | date}}' }] }] }
}
```

## Définition `builtin-docx-template`

Délègue au service DOCX existant : `source: 'builtin-docx-template'`, `formats: ['docx']` et
`builtin: { docType, leaseStepKey, params? }`. `leaseStepKey` désigne l'étape `lease` ;
`params` associe un champ du formulaire à un paramètre du service (`startDate`, `endDate`...).

## Règles

- Clé unique en kebab-case ; permission RBAC existante (`requiredPermission`).
- `prefill` : uniquement les chemins de `SUPPORTED_PREFILL_PATHS` (`prefill.ts`).
- Valeurs d'options stables. Le moteur affiche la VALEUR d'un select, pas son libellé :
  si le texte est imprimé tel quel, prendre le libellé français comme valeur.
- Un champ `showIf` référence un champ de la même définition.
- Une étape entité facultative non renseignée n'existe pas dans le contexte : protéger les
  lignes qui en dépendent par `showIf: { path: 'vendor.id', filled: true }`.

## Gabarit

- Variables : `{{chemin}}` ou `{{chemin | filtre}}`, évaluées sur `values`, `number`, `title` et
  le contexte (`today`, `agency`, `property`, `lease`, `vendor`...). Introuvable : « — ».
- Filtres : `date`, `money`, `upper`, `list` (« a, b et c »), `default:texte` (texte brut, sans variable).
- Conditions (`showIf`) : `equals`, `notEquals`, `filled`, `includes`, `all`, `any`, `not`.
- Blocs : `paragraph`, `list`, `keyValue`, `table` ; puis `signatures` et `closing`.
- Un multiselect s'imprime dans un paragraphe avec `{{values.x | list}}`.

## Tester

`assertValidDefinitions(ALL_DEFINITIONS)` contrôle le catalogue ; le test de rendu
(`__tests__/unit/document-generator-definitions.test.ts`) produit le PDF et le DOCX avec des
valeurs réalistes : en ajouter un par nouvelle définition `engine`.

## Traduction

Le texte français est la clé de traduction : `toPublicDef` passe libellés, descriptions,
mots-clés et options par `t()`. `npm run i18n:extract` n'extrait PAS les textes des définitions
(ce ne sont pas des appels `t('…')` littéraux) : les ajouter à la main dans les catalogues en/ar
(voir `docs/architecture/i18n.md`). Les textes des gabarits sont rendus tels qu’écrits (français).
