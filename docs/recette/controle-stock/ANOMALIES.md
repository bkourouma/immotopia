# Anomalies - recette Contrôle de stock (16/12/2026)

## STK-01 (mineur, corrigée) - Aucune borne de longueur sur articles et lieux

- Reproduire : POST /tenants/:t/finance/stock/items avec label de 5 000 caractères ou reference de 300 caractères.
- Constaté : 201, la ligne géante casse la mise en page du tableau Paramétrage (une référence de 300 R sort de la colonne).
- Attendu : 400 avec message de borne.
- Cause racine : `packages/api/src/lib/finance/schemas-stock-referentiel.ts` (createStockItemSchema, updateStockItemSchema, createStockLocationSchema, updateStockLocationSchema) sans `.max()`.
- Correctif : bornes référence 100, désignation 200, unité 30, famille 100, libellé de lieu 200 (schéma) ; `maxLength` correspondants sur les champs de `apps/web/src/pages/finance/StockReferentiel.tsx`. Rejoué : 400 "La désignation de l'article fait au plus 200 caractères.".
- Statut : corrigée. Données de test déjà créées désactivées et renommées.

## STK-02 (mineur, corrigée) - Message d'alerte d'écart d'inventaire trompeur

- Reproduire : inventaire dont l'écart dépasse 5 % de la valeur comptée mais reste sous le seuil en montant (13 000 FCFA, seuil 100 000 FCFA). Onglet Contrôle.
- Constaté : "écart de 13 000 FCFA (seuil 100 000 FCFA)" sous le titre "au-dessus du seuil".
- Attendu : citer le seuil qui a réellement déclenché l'alerte.
- Cause racine : `stock-inventaire.ts` (~l.1700) déclenche sur montant OU pourcentage, `stock-alertes-lecture.ts` (ALERT_TEXTS.COUNT_VARIANCE) ne cite que le montant.
- Correctif : `amountHit` est inscrit dans `details` de l'alerte ; le message cite "soit 11,6 % de la valeur comptée (seuil 5 %)" quand seul le pourcentage a joué. Test ajouté dans `__tests__/unit/stock-alertes.test.ts`. Les alertes déjà levées (sans `amountHit`) gardent l'ancien libellé.
- Statut : corrigée.

## STK-03 (cosmétique, restante) - Traductions EN approximatives

- "Lieu" rendu par "Venue" (écrans stock, filtres) ; l'aide du paramétrage rend "Le poste proposé à la sortie" par "On cost line suggested on issue" ; les montants des messages d'alerte restent au format fr-FR ("13 000 FCFA") en EN/AR (`formatAlertAmount`, stock-alertes-lecture.ts:55).
- Cause : catalogues i18n (hors périmètre de modification) et format figé en fr-FR.
- Statut : restante, à traiter avec le lot i18n.

## STK-04 (environnement) - Limite de débit globale partagée

- Constaté : après les recettes parallèles, toutes les requêtes passent en 429 "Trop de requêtes" pendant ~12 minutes (limite globale 1 000 requêtes / 15 min par IP, `middleware/rate-limit-middleware.ts` globalApiRateLimiter, clé = IP donc partagée entre les 6 lots). L'API redémarre aussi à chaque modification de fichier par un autre lot (ECONNREFUSED passagers).
- Statut : non corrigé (environnement) ; à signaler au chef de lot.

## Observations sans correctif (hypothèses métier)

- H1 : l'unicité de la référence d'article est sensible à la casse (RS-CIM-001 et rs-cim-001 coexistent). Option prudente : ne rien changer (index unique (tenantId, reference) en base, une normalisation exigerait une migration/reprise de données). Alternative : comparer en insensible à la casse dans `createStockItemTx` (stock-referentiel.ts:166-190).
- H2 : une réception sans prix ni ligne de facture entre à valeur 0 (source NONE) et lève RECEIPT_UNVALUED ; c'est le comportement A8-R3 de la spec, pas une anomalie.
- H3 : le chef de chantier (rôle TENANT_SITE_MANAGER) a STOCK_COUNT sans STOCK_VIEW : il peut ouvrir un inventaire mais pas lire le stock (403 partout). Conforme au seed, mais l'écran "Comptages terrain" lui reste le seul usage ; à valider métier.
- H4 : le coût moyen dérive de moins de 1 FCFA par sortie (valeur arrondie au franc, coût recalculé = valeur/quantité) : accepté.
