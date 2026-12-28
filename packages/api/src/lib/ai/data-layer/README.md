# Couche de données de l'assistant

Une entité du registre = une vue PostgreSQL du schéma `assistant_read`, la seule chose que le
rôle `immotopia_assistant_reader` peut lire. On déclare ; le SQL est généré.

| Fichier               | Rôle                                                                 |
| --------------------- | -------------------------------------------------------------------- |
| `types.ts`            | Vocabulaire du registre                                              |
| `modules/<module>.ts` | Entités et exclusions d'un module : **le seul à modifier**           |
| `exclusions.ts`       | Modèles jamais lus, avec le motif (décision de sécurité)             |
| `protected-fields.ts` | Champs interdits, lignes et champs réservés (décision de sécurité)   |
| `check-registry.ts`   | Refuse un registre dangereux ou faux                                 |
| `generate-views.ts`   | Registre → SQL (vues, mise en service du rôle)                       |
| `registry.ts`         | Registre assemblé, `findEntity`, `canReadEntity`, `readableEntities` |

## Déclarer une entité

Tout modèle Prisma est exposé par une vue ou exclu avec un motif : un modèle nouveau fait échouer le test du
registre, qui dit quoi faire. `pending` ne sert qu'au cours d'un travail et doit être vide à la livraison.

Dans `modules/<module>.ts`, ajouter l'entité à `entities` :

```ts
{
  name: 'leases', // snake_case, 40 caractères au plus
  model: 'RentalLease',
  label: 'Baux', // français = clé de traduction
  description: 'Baux de l’agence, terminés compris.',
  tenantPath: 'tenant_id', // le champ d'agence du modèle, ou un chemin obligatoire : 'lot.syndicate.tenantId'
  feature: 'RENTAL', // module d'abonnement de la route équivalente
  permissions: ['RENTAL_LEASES_VIEW'], // celle(s) de la route qui montre déjà ces données
  currency: { field: 'currency' }, // ou { fixed: 'XOF', reason: '…' } si le modèle n'a pas de devise
  where: [{ field: 'status', op: 'ne', value: 'CANCELED' }],
  columns: [
    { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
    { name: 'property_id', field: 'property_id', type: 'string', label: 'Identifiant du bien' },
    { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
    { name: 'renter_name', compute: { op: 'clientName', client: 'primaryRenter' }, type: 'string', label: 'Locataire' },
    { name: 'rent', field: 'rent_amount', type: 'currency', label: 'Loyer' },
    {
      name: 'monthly_total',
      type: 'currency',
      label: 'Total mensuel',
      compute: { op: 'add', args: [{ field: 'rent_amount' }, { field: 'service_charge_amount' }] }
    }
  ],
  relations: [
    { name: 'property', view: 'properties', localColumn: 'property_id', remoteColumn: 'id', cardinality: 'many-to-one' }
  ],
  recordPath: '/rental/leases/{id}' // sous /tenant/<agence>
}
```

La permission d'une route se lit dans `../gateway/catalog.generated.json`. Si elle y est nulle, la
chercher dans le middleware de la route ; ne jamais en inventer une.

## Règles

- **Agence.** Le champ d'agence du modèle s'il en a un, sinon une suite de relations obligatoires.
  Une agence nulle n'est jamais visible. Attention : `LotTenantAssignment.tenantId` désigne le
  locataire, pas l'agence.
- **Montants.** Type `currency` et devise de l'entité obligatoires. La colonne `currency` est ajoutée
  par le générateur (FCFA devient XOF) : ne pas la déclarer. Un pourcentage ou une quantité est un
  `number` ; si le contrôle le prend pour un montant, écrire `notMoney: 'motif'`.
- **Colonnes qui ne s'additionnent pas.** `additive: false` sur un nombre ou un montant dont la valeur revient sur
  plusieurs lignes, ou qui n'est qu'un relevé : voir « Ce qui ne s'additionne pas ».
- **Dates.** `date` pour un jour, `datetime` pour un instant (heure UTC). Un champ `@db.Date` est un `date`.
- **Énumérations.** `values: [{ code: 'DRAFT', label: 'Brouillon' }, …]`, une ligne par valeur du schéma.
  Garder le commentaire `@i18n-keys label description` : il fait entrer les textes au catalogue.
  Sur un champ texte qui tient un code, le type `enum` est permis aussi : voir « Textes et statuts calculés ».
- **Listes** (`String[]`, énumérations) : type `string`, valeurs séparées par une virgule. `Json` : jamais.
- **Filtres.** `where` accepte un chemin de relations, d'une étape ou plus :
  `{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }`. Pièges : `ne` et `notIn` écartent aussi
  les lignes où le champ est nul, donc celles dont une relation facultative est vide ; `isNull` à travers une
  relation est vrai aussi quand la ligne liée manque ou est à une autre agence.
- **Copropriétés en liquidation.** Toute vue rattachée à une copropriété, même par une relation, les écarte. Les
  vues qui les gardent sont dans `LIQUIDATION_EXEMPTIONS` (`protected-fields.ts`), avec leur motif.
- **Clients.** `compute: { op: 'clientName', client: 'primaryRenter' }`, jamais `primaryRenter.user.fullName` :
  un client sans nom de compte porte celui de sa fiche CRM, comme à l'écran.
- **Personnes.** `createdBy.fullName`, ou `memberName: 'createdByUserId'` quand le champ n'a pas de
  relation : le nom n'apparaît que si la personne est (ou a été) membre de l'agence.
- **Jointures.** `field: 'relation.champ'` suit des relations vers-un, chacune filtrée sur l'agence.
  Pour lister des enfants, déclarer l'entité enfant et une `relation` ; pour un total, voir plus bas.
- **Lignes réservées.** `rowRestriction: { permission, orWhen? }` ; le contrôle dit quand elle est
  obligatoire (patrimoine personnel, caisses, tickets de maintenance). Les lignes masquées ne sont pas
  signalées à l'utilisateur : le dire dans la `description` de la vue.
- **Champs réservés.** Si un champ exige une permission de plus, déclarer une seconde vue avec cette
  permission plutôt que de durcir la vue de tous : `stock_balances` et `stock_balance_values`.
- **Pour le compte d'un tiers.** Reversements, honoraires, comptes rendus : `thirdPartyManagement: true`.
- **Mise à jour avant lecture.** Honoraires, retenues, comptes de tiers et écritures ne sont complets qu'après
  `syncAllOwnerAccounts`. Toute vue qui lit l'un de ces modèles (`FRESHNESS_MODELS`), même par une jointure, un
  filtre ou un total, déclare `freshness: 'OWNER_ACCOUNTS'`. Le registre le dit ; c'est l'appelant qui lance la
  mise à jour avant de lire. Une vue que cette fonction ne change jamais (fournisseurs, employés…) ne la déclare
  pas : elle est dans `FRESHNESS_EXEMPTIONS`, avec le motif lu dans le code.
- **Impayés et retards.** Un statut « en retard » n'inclut pas toujours une échéance échue et payée en partie : la
  `description` donne le filtre juste (échéance passée et reste dû > 0), vérifié dans le code de l'écran.
- **Doute** sur une donnée ou une permission : poser la question avant de livrer ; ne pas exposer en attendant.

Les vues pivot ont un seul propriétaire ; les autres modules les visent par une relation :
`properties`, `contacts`, `clients` → `properties-crm` ; `agency_members` (clé `user_id`) → `administration`.

## Ce qui ne s'additionne pas

`additive: false` interdit SUM et AVG sur la colonne ; lire, comparer, MIN et MAX restent justes. Le contrôle l'exige
dans deux cas :

- la valeur est lue (champ, calcul ou total) à travers une relation vers-un **sans unicité** : deux employés peuvent
  partager un compte de tiers, dont le solde compterait deux fois ;
- le champ est un solde après mouvement (`balanceAfter`, `quantityAfter`…).

```ts
{ name: 'balance', field: 'thirdPartyAccount.balance', type: 'currency', label: 'Solde', additive: false }
repeated(money('balance', 'thirdPartyAccount.balance', 'Solde')) // même chose, avec les raccourcis des modules
```

La `description` de la vue dit où lire le total juste (`third_party_accounts`, filtré sur `kind`). Une colonne de
parent qui s'additionne quand même va dans `ADDITIVE_PARENT_VALUES`, avec son motif : les tantièmes d'un vote, uniques
par lot dans une résolution.

## Totaliser des lignes enfants

`sumOf` et `countOf` s'emploient dans `compute`, seuls ou dans un calcul. Sans enfant, ils valent 0.

```ts
{
  name: 'outstanding',
  type: 'currency',
  label: 'Reste dû',
  compute: {
    op: 'subtract',
    args: [
      { field: 'amountInclTax' },
      { op: 'sumOf', relation: 'payments', field: 'amount', where: [{ field: 'status', op: 'eq', value: 'POSTED' }] }
    ]
  }
}
{ name: 'payment_count', type: 'number', label: 'Nombre de règlements', compute: { op: 'countOf', relation: 'payments' } }
```

- `relation` : une relation vers-plusieurs, éventuellement après des relations vers-un
  (`chartOfAccount.journalLines`). Jamais deux niveaux d'enfants.
- `field` : un champ de l'enfant, sans point. Facultatif pour `countOf` (avec lui, les lignes où il est
  nul ne comptent pas).
- `where` : filtres de l'enfant (`payment.validatedAt` permis), et `notExists` (ci-dessous).
- **Droit de lire le total.** Une vue du modèle enfant doit montrer ces lignes et ce champ avec les droits
  de la vue qui totalise ; sinon le total en dirait plus que le détail. Seule exception, décidée dans
  `protected-fields.ts` (`CHILD_SUM_GRANTS`) : le solde net de trésorerie, jamais le total des entrées ou des sorties seul.
- **Devise.** Si l'enfant porte sa propre devise, écrire `currencyReason: 'pourquoi elle est la même'`.

## Textes et statuts calculés

```ts
// Nom d'un client. Sans `client` : la ligne est elle-même un client (vue `clients`).
{ name: 'owner_name', type: 'string', label: 'Propriétaire', compute: { op: 'clientName', client: 'lease.ownerClient' } }
// Texte avant un séparateur d'UN caractère : 'CASH@<uuid>' donne 'CASH', 'CASH' reste 'CASH'.
{ name: 'method', type: 'enum', label: 'Mode de paiement', values: METHODS,
  compute: { op: 'before', field: 'method', separator: '@' } }
// Code tenu dans un texte libre : 'PENDING:ACCEPTED' n'est pas dans la liste, donc nul.
{ name: 'merge_mode', field: 'mergeMode', type: 'enum', label: 'Cumul', unlisted: 'NULL',
  values: [{ code: 'ADD', label: 'Ajout' }, { code: 'REPLACE', label: 'Remplacement' }] }
// Statut recalculé : la première règle dont toutes les conditions sont vraies.
{ name: 'status', type: 'enum', label: 'Statut', values: STATUSES,
  compute: { op: 'firstMatch', rules: [
    { when: [{ op: 'gte', left: { field: 'amount_paid' }, right: { field: 'amount_rent' } }], then: 'PAID' },
    { when: [{ field: 'due_date', op: 'beforeToday' }], then: 'OVERDUE' },
    { when: [{ field: 'status', op: 'isNotNull' }], then: 'DUE' }
  ] } }
```

- **Valeur hors liste.** Une vraie énumération du schéma n'en a pas : le contrôle exige toutes ses valeurs. Sur
  un texte (champ ou `before`), rien ne la garantit : la valeur sort telle quelle, sans libellé, et ne répond à
  aucun filtre sur les codes connus. Avec `unlisted: 'NULL'`, elle sort nulle.
- **`firstMatch`.** Colonne `enum` seulement. Conditions : un filtre, `beforeToday` (jour strictement passé, en
  UTC), `beforeNow` (instant passé : une échéance à minuit est donc dépassée dès le jour même), ou `gt` / `gte` entre deux calculs, sans somme d'enfants. Aucune règle vraie : nul. Finir par une règle
  `isNotNull` plutôt que par une valeur par défaut, sinon une ligne liée illisible recevrait un statut.
- **`before`** suit les règles du champ lu : un champ interdit ou réservé le reste.

## Biens

Toute vue de `Property`, et tout bien lu par une relation, suit la liste de l'application (biens de
l'agence, biens de clients sous mandat actif, biens de clients de l'agence encore sans mandat), sans les
annonces publiques. La règle est écrite dans le générateur : **rien à déclarer, rien à désactiver**.

```ts
{ name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' }, // libellé
{ name: 'property_address', field: 'property.address', type: 'string', label: 'Adresse du bien' } // règle stricte
```

Référence, titre, type de détention et devise restent lisibles sur une ligne de l'agence (un bail) quand le
bien lui est rattaché mais n'est plus dans la liste (mandat révoqué) ; les autres champs sont alors vides.
Une jointure interne vers `properties` perdrait ces baux : préférer `property_reference`. Le bail d'un bien sans
agence dont le mandat est révoqué reste lui aussi listé, sans référence de bien : c'est voulu, et dit dans `rental_leases`.

## Ouvrir des lignes par l'absence d'une autre

`notExists` s'emploie dans `rowRestriction.orWhen` et dans le `where` d'un total. Il ne filtre que sur les
champs directs de la relation. Quantités de stock, lisibles avec `STOCK_VIEW` sauf les lieux en comptage :

```ts
permissions: ['STOCK_VIEW'],
rowRestriction: {
  permission: 'STOCK_COUNT_VALIDATE',
  orWhen: [{ op: 'notExists', relation: 'location.counts', where: [{ field: 'status', op: 'eq', value: 'DRAFT' }] }]
}
```

Pour `StockBalance` et `StockMovement`, la relation et le filtre sont imposés tels quels ; exiger
`STOCK_COUNT_VALIDATE` dans `permissions` reste accepté. Les valeurs exigent toujours `STOCK_VALUES_VIEW`.

Le contrôle refuse les deux écritures qui ouvriraient des lignes par défaut : `isNull` à travers une relation (vrai
aussi quand la ligne liée manque), et `notExists` avec `ne` ou `notIn` sur un champ facultatif (un champ vide passerait
pour une absence).

## Exclure un modèle

L'ajouter à `exclusions` du module, avec un motif qui explique pourquoi un
utilisateur n'y perd rien : `RentBillingRun: 'Trace technique du lancement mensuel : les échéances disent tout.'`

## Vérifier

Depuis `packages/api` :

```bash
npm run assistant:views -- provision          # après chaque vue ajoutée ou retirée
npm run assistant:views -- migration <AAAAMMJJhhmmss_nom>   # après tout changement de vue : voir « Mise en base »
npx jest --runTestsByPath __tests__/unit/ai.data-layer.registry.test.ts __tests__/unit/ai.data-layer.views.test.ts --runInBand
npm run assistant:views -- views vues.sql     # SQL complet, à relire ou à essayer
```

Trois suites éprouvent les vues sur PostgreSQL (`npm run test:isolation`, base dédiée `DATABASE_URL_TEST`) :

- `isolation-assistant-views` : les règles, vue par vue, et le lecteur réel ;
- `isolation-assistant-registry` : toutes les vues, sur deux agences remplies d'après le schéma Prisma. Une vue nouvelle y
  est éprouvée sans rien ajouter ; une vue restée vide fait échouer la suite ;
- `assistant-amounts` : les montants calculés, comparés à la fonction de l'application qui les affiche.

Si le rôle partagé a un autre mot de passe sur ce serveur, ne pas le changer : les deux tests qui se connectent avec
lui sont ignorés avec un message. En CI, c'est un échec.

**Fuseau.** Les vues comparent en jour UTC (`beforeToday`), l'application en jour local du serveur. Les deux s'accordent
parce que l'API tourne en UTC, comme les tests ; sous un autre fuseau, un statut pourrait différer d'un jour.

Le message d'erreur nomme la vue, la colonne et la règle. Ne pas assouplir `check-registry.ts`,
`protected-fields.ts` ou `exclusions.ts` pour faire passer un module.

## Mise en base

`migration` écrit une migration entière : elle supprime toutes les vues du schéma, puis recrée celles du
registre et accorde la lecture au rôle s'il existe. Sans le rôle, elle passe aussi.
`scripts/provision-assistant-reader.sql`, lancé en administrateur après les migrations, crée le rôle et ses réglages.
Étapes sur un serveur : `docs/workflows/RUNBOOK.md`, « Activer la lecture SQL de l'assistant ».

- Le lecteur refuse tout si le rôle peut lire autre chose que les vues du registre du code en service.
  Entre la migration et le démarrage du nouveau code, la lecture SQL est donc indisponible.
- Le script de mise en service retire aussi au rôle les tables temporaires. Ce droit vient de `PUBLIC` : il est
  retiré à tous, puis laissé en leur nom aux rôles qui l'avaient. Il faut le rejouer après une restauration
  (une sauvegarde ne garde pas les droits) ; un rôle créé ensuite n'a plus ce droit d'office.
- Tant que ce droit est ouvert au rôle, le lecteur répond 503 : l'assistant reste fermé, il ne lit rien.

### Changer une colonne lue par une vue

PostgreSQL refuse de supprimer ou de retyper une telle colonne, et la migration échoue. Marche à suivre :

1. modifier `schema.prisma` et le module du registre ;
2. `npx prisma migrate dev --create-only --name <nom>` : écrit la migration sans l'appliquer ;
3. `npm run assistant:views -- migration <AAAAMMJJhhmmss_nom>` : même dossier. Les vues sont retirées avant les
   changements de tables et recréées après. La commande peut être relancée ;
4. `npm run assistant:views -- provision`, puis appliquer la migration et jouer les suites ci-dessus.

Renommer un champ Prisma sans changer la colonne (`@map`) ne touche pas aux vues ; ajouter une colonne non plus.
Ne jamais modifier une migration déjà appliquée : en créer une nouvelle.

## Lire

`readAssistantSql(tenantId, sql, signal, { userId, permissions })`. Avant chaque lecture, vérifier
`canReadEntity` pour **chaque** vue citée. Sans le dernier argument, les lignes réservées restent
invisibles. La requête ne doit jamais pouvoir appeler `set_config` : les variables de session portent
l'agence. Seules les fonctions d'une liste blanche sont donc acceptables.
