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
- **Colonnes qui ne s'additionnent pas.** `totals` sur un nombre ou un montant dont la somme serait fausse : voir
  « Ce qui ne s'additionne pas ».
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

Sans `totals`, une colonne numérique s'additionne et se moyenne. Lire, comparer, compter, MIN et MAX sont toujours justes.

| `totals`       | Raccourci     | SUM         | AVG         | Pour quoi                                                                                                      |
| -------------- | ------------- | ----------- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| `NEVER`        | `noTotal`     | refusé      | refusé      | valeur partagée par plusieurs lignes (compte de tiers), solde après mouvement, année, numéro d'ordre           |
| `PER_SNAPSHOT` | `perSnapshot` | photo fixée | photo fixée | état à une date ou d'un lot : inventaire, arriérés d'un relevé, estimation, relevé d'avancement, alerte        |
| `AVERAGE_ONLY` | `averageOnly` | refusé      | accepté     | pourcentage, taux, niveau, jours de retard, prix unitaire, contenu d'une caisse, loyer avant ou après révision |

**Quantité × prix unitaire.** SUM et AVG d’un produit sont permis quand un facteur s’additionne (sans `totals`, ou
`PER_SNAPSHOT` avec photo fixée) et que les autres sont `AVERAGE_ONLY` ou constants, dans la même ligne ou par une
jointure vers-un ; de même pour le quotient d’un tel facteur par un `AVERAGE_ONLY`. Le facteur qui s’additionne ne
doit pas être répété par la jointure.

**Nature des colonnes du résultat.** `query_data` marque chaque nombre ou montant dont le total serait faux
(`totals: 'AVERAGE_ONLY' | 'NEVER'` sur la colonne du tableau). `pivot_analysis` et `chart_analysis` refusent alors la
somme ; la moyenne reste permise sur `AVERAGE_ONLY`, et minimum, maximum et compte toujours. Un graphique d’une ligne
par point reste permis, sauf parts, carte de proportions et séries empilées. Colonne sans marque (tableaux anciens
compris) : additionnable.

**Photo fixée** : la requête fixe CHAQUE colonne de `snapshot.columns` de la vue, par une égalité à une valeur
(`period = '2026-03'`, dans le AND de tête du WHERE) ou par la colonne elle-même dans le GROUP BY. Ni `IN` de
plusieurs valeurs, ni intervalle, ni OR, ni fonction de la colonne. Sinon le moteur refuse et cite ces colonnes, puis
`snapshot.current`, la colonne qui porte la situation actuelle.

```ts
snapshot: { columns: ['count_id'] }, // lignes d'inventaire : un article une seule fois par inventaire
snapshot: { columns: ['id'], current: 'property_current_values.current_value' }, // estimations
perSnapshot(num('counted_quantity', 'countedQuantity', 'Quantité comptée'))
```

Le contrôle exige `totals` quand le schéma ou le nom le dit : relation vers-un **sans unicité** (deux employés peuvent
partager un compte de tiers), champ `…After`, taux, niveau, durée, prix unitaire, année, numéro. Le reste se juge en
lisant le code qui écrit la colonne ; le test du registre fige la liste.

Il exige aussi qu'une **contrainte d'unicité** du schéma contienne les colonnes de la photo : sans elle, une photo
pourrait compter deux fois la même chose. Un bien peut être estimé deux fois le même jour, un chantier relevé deux
fois : la date ne suffit pas, la photo est la ligne (`id`), et le total juste est dans la colonne de valeur actuelle.

La `description` de la vue dit où lire le total juste (`third_party_accounts`, filtré sur `kind`). Une colonne de
parent qui s'additionne quand même va dans `ADDITIVE_PARENT_VALUES`, avec son motif : les tantièmes d'un vote, uniques
par lot dans une résolution.

**Montants à plusieurs versions** (`site_budgets.initial_total`, `syndic_budgets.total_amount`) : ils s'additionnent, sur
un statut que la description donne. `supplier_invoices.outstanding_before_retention` porte ce nom parce qu'elle ne
retranche pas la retenue de garantie détenue : la description dit comment obtenir le reste à payer de l'écran.

### À l'intérieur d'un groupe : `within`

`within(colonne, ['kind'], 'montant_comparable')` : la colonne ne s'additionne et ne se moyenne que si chaque
colonne citée est égalée à une constante dans le WHERE de tête ou groupée (même mécanisme que `PER_SNAPSHOT`, avec
lequel il se cumule). Pour les sens opposés (`direction`), les périodicités (`billing_frequency`), les types mêlés
(`kind`, `movement_type`), des unités différentes (`item_id`) ou des valeurs répétées (`resolution_id`). Les
colonnes citées sont dans la même vue, donc lisibles avec les mêmes droits ; `comparable` (`colonne` ou
`vue.colonne`) n'est cité dans le refus qu'à qui peut le lire. Un tableau croisé ou un graphique n'additionne
une telle colonne que si la colonne citée y est constante, ou en axe. Quantité × prix unitaire reste un montant :
il ne porte pas le `within` de la quantité.

L'expression `{ op: 'weighted', field, rules }` donne la colonne qui s'additionne à la place : montant signé
(`signed_amount`) ou équivalent mensuel, sans arrondi.

### Ligne « Total » automatique : `totalFilters`

Une liste n'a pas de ligne « Total » si la requête écrit un LIMIT ou un OFFSET. Une vue où certaines lignes ne
comptent pas (en attente, échouées, annulées, brouillons) déclare `totalFilters: ['status']` : pas de total tant
que le WHERE de tête ne fixe pas ces colonnes. `totalFilters: []` : jamais (aucune colonne ne permet d'écarter les
pièces annulées). La `description` dit quels statuts comptent.

Un SUM ou un AVG sur une telle vue, sans que le WHERE ni le GROUP BY ne lise l'une de ces colonnes, passe mais
porte un avertissement (au modèle et à l'utilisateur), un seul par vue.

### Somme multipliée par une moyenne

`SUM(quantité) * AVG(prix)` est refusé, sous-requêtes comprises : écrire `SUM(quantité * prix)`.

## Dernière ligne liée

`latestOf` rend un champ de la ligne enfant la plus récente : valeur actuelle, dernier inventaire, dernier reversement.
Une ligne par parent, donc la colonne s'additionne (sauf si le champ est lui-même un taux). Sans enfant : nul.

```ts
{
  name: 'last_counted_value',
  type: 'currency',
  label: 'Valeur comptée au dernier inventaire',
  compute: {
    op: 'latestOf',
    relation: 'counts',
    field: 'countedValue',
    orderBy: ['countedAt', 'createdAt'],
    where: [{ field: 'status', op: 'eq', value: 'VALIDATED' }]
  }
}
```

- `orderBy` : champs de l'enfant jamais vides, tous décroissants ; `id` est ajouté pour départager. Reprendre
  l'ordre de l'écran.
- `where` : comme pour une somme, plus `{ field, op: 'beforeNow' }` pour écarter ce qui est daté dans le futur.
- Tout type de colonne, seul ou dans un `coalesce` de plusieurs `latestOf` (la première renseignée).
- **Droits** : les mêmes que pour une somme, ci-dessous. Toutes les lignes candidates doivent être lisibles avec les
  droits de la vue, sinon la « dernière » en révélerait une.
- **Devise** : `currency: { field: 'currency', latest: true }` donne aux montants la devise de cette ligne ; ils doivent
  alors tous en venir. `field` sert quand il n'y a pas de ligne.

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
- `where` : filtres de l'enfant (`payment.validatedAt` permis), `beforeNow` et `notExists` (ci-dessous).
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
utilisateur n'y perd rien : `LeaseInspectionPhoto: 'Noms et chemins de fichiers ; l’état des lieux lui-même suffit.'`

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
- Tant que ce droit est ouvert au rôle, le lecteur répond 503 : la lecture SQL reste fermée.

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
