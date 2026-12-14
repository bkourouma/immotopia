# Spec 053 — Plan de réalisation

Date : 2026-12-14
Branche : `orch/2026-12-14-fin-de-bail` (base `main` à `3681340d`)
Voir : [spec.md](spec.md), [data-model.md](data-model.md), [contracts.md](contracts.md).

Ce plan remplace le tableau « Découpage proposé » de spec.md (lots 0 à 10) par dix lots
**à propriété de fichiers exclusive**. Le regroupement change, pas le périmètre :
serveur et écrans d'un même domaine vont au même lot, pour qu'un lot ne dépende jamais d'un
fichier tenu par un lot parallèle.

## 1. Vagues

| Vague | Lots en parallèle | Démarre quand                   | Durée relative |
| ----- | ----------------- | ------------------------------- | -------------- |
| A     | 0 seul            | tout de suite                   | la plus longue |
| B     | 1, 2, 3, 4, 5     | lot 0 relu, migration appliquée | moyenne        |
| C     | 6, 7, 8           | vague B terminée et relue       | moyenne        |
| D     | 9 seul            | vague C terminée                | courte         |

Pourquoi ce découpage :

- **Le lot 0 pose tous les fichiers partagés** (schéma, `app.ts`, `index.ts`, `App.tsx`, menu,
  fiche du bail, registres de notifications, générateur de documents existant, portails
  existants) et les **contrats appelables** dont les autres lots ont besoin entre eux
  (`openLeaseExitTx`, `setRelistingAvailability`, `getLeaseEndingSettings`,
  `generateLeaseEndingDocument` en signature, `assertLeaseWritable`, calculateurs purs). Après
  lui, aucun lot n'ouvre un fichier qu'un autre lot ouvre.
- **Les lots 1 à 5 ne se lisent qu'à travers le schéma et ces contrats** : le générateur de
  documents (lot 5) construit ses contextes à partir des tables `lease_notices`, `lease_exits`,
  `legal_cases` posées au lot 0, sans attendre les écrans qui les remplissent.
- **Les lots 6, 7, 8 lisent ce que la vague B a produit** (sortie terminée, dossiers clos,
  congés) et ne peuvent pas être testés avant.
- **Lot 9 seul** : les catalogues i18n, `ai:catalog` et le classeur sont des fichiers uniques
  que tous les lots alimenteraient sinon en même temps (mémoire « chef-orchestre » : i18n,
  catalogue et classeur dans un lot final).

Mémoire du poste : cinq agents qui lancent des suites de tests en même temps saturent la
machine. En vague B, le code s'écrit en parallèle mais les suites se lancent **une à la
fois** (le Pilote donne la main) ; chaque agent joue d'abord ses seuls fichiers de test.

## 2. Règles communes à tous les lots

Chaque consigne d'agent reprend mot pour mot :

- Interdits : toute commande git qui modifie l'arbre ou l'index (`stash`, `checkout`, `reset`,
  `restore`, `add`, `commit`) ; lancer d'autres agents ; toucher un fichier hors de la liste
  « Fichiers » de son lot. Un fichier qui manque à la liste se demande au Pilote. Si un travail
  semble revenu en arrière, s'arrêter et le signaler, ne pas le refaire.
- Jest, un seul fichier, **chemin avant l'option** :
  `( cd packages/api && npx jest __tests__/unit/<fichier>.test.ts --selectProjects api )`,
  vérifié d'abord avec `--listTests` (une seule ligne attendue). Vitest :
  `( cd apps/web && npx vitest run src/__tests__/<chemin>.test.tsx )`.
- Typage : `npm run typecheck -w @immotopia/api` et `-w @immotopia/web` ; aucune erreur nouvelle
  dans un fichier propre (le backend en compte environ 160 préexistantes : comparer avant et
  après sur les fichiers touchés).
- Textes affichés : français dans `t('…')` (web `i18n/t.ts`, API `i18n/index.ts`), propriétés
  logiques (`ms-`, `me-`, `margin-inline-start`, `align: 'end'`). **Aucun catalogue de
  traduction modifié avant le lot 9** ; pas de `npm run i18n:extract` avant le lot 9.
- Messages d'erreur des services : texte français brut dans l'erreur typée, traduit par
  `errorHandler`.
- Isolation : `tenantId` dans chaque `where`, `assertBelongsToTenant` sur tout identifiant
  reçu, `getPropertyForTenant` pour un bien, `select` explicite sur `User`, fichiers privés par
  `lib/files/private-files.ts`, réseau web par `utils/api-client`.
- Contrôleurs : `asyncHandler`, schéma zod `.strict().parse()` en tête, erreurs typées.

---

## 3. Lot 0 — Fondations et câblage (vague A, seul)

**Dépendances** : aucune. **Critères couverts** : 10 (pièces déposées), base de 12.

### 3.1 Fichiers

API créés :

| Fichier                                                                                                                                                                                                                                                                                                                           | État à la fin du lot 0                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/api/prisma/migrations/20261214090000_fin_de_bail_expulsion/migration.sql`                                                                                                                                                                                                                                               | complet (data-model.md §7)                                                                                                                    |
| `src/lib/lease-endings/lease-term-reference.ts`, `procedure-reference.ts`                                                                                                                                                                                                                                                         | complets                                                                                                                                      |
| `src/lib/lease-endings/term-dates.ts`, `notice-checks.ts`, `situation.ts`, `legal-deadlines.ts`                                                                                                                                                                                                                                   | complets, purs                                                                                                                                |
| `src/lib/lease-endings/lease-guards.ts`, `settings.ts`, `exit-open.ts`, `relisting.ts`                                                                                                                                                                                                                                            | complets                                                                                                                                      |
| `src/lib/lease-endings/attachments.ts`                                                                                                                                                                                                                                                                                            | complet (dépôt, liste, téléchargement, modification)                                                                                          |
| `src/lib/lease-endings/documents/generate.ts`                                                                                                                                                                                                                                                                                     | **signature** `generateLeaseEndingDocument(input): Promise<{ document; signatureRequestId }>` qui lève `NOT_IMPLEMENTED` ; propriété du lot 5 |
| `src/lib/lease-endings/documents/context.ts`                                                                                                                                                                                                                                                                                      | signature `buildLeaseEndingContext(tenantId, docType, source)` qui lève `NOT_IMPLEMENTED` ; lot 5                                             |
| `src/lib/documents/docx-lease-ending-content.ts`                                                                                                                                                                                                                                                                                  | un contenu minimal par type (titre + variables communes) ; lot 5 l'écrit                                                                      |
| `src/lib/signature/sources/rental-document.ts`                                                                                                                                                                                                                                                                                    | source `RENTAL_DOCUMENT` dont `load` lève `NOT_IMPLEMENTED` ; lot 5                                                                           |
| `src/lib/lease-endings/terms/process-lease-terms.ts`, `alerts/send-lease-ending-alerts.ts`, `alerts/weekly-digest.ts`                                                                                                                                                                                                             | passes vides `async () => ({ count: 0 })` ; lot 1                                                                                             |
| `src/lib/lease-endings/notices/apply-effective-notices.ts`                                                                                                                                                                                                                                                                        | passe vide ; lot 2                                                                                                                            |
| `src/lib/lease-endings/legal/occupancy-indemnity.ts`, `legal/payment-plan-tracking.ts`, `legal/legal-reminders.ts`                                                                                                                                                                                                                | passes vides ; lot 3                                                                                                                          |
| `src/lib/lease-endings/exit/deposit-refund-alerts.ts`                                                                                                                                                                                                                                                                             | passe vide ; lot 4                                                                                                                            |
| `src/lib/lease-endings/archive/retention.ts`                                                                                                                                                                                                                                                                                      | passe vide ; lot 6                                                                                                                            |
| `src/jobs/lease-endings-job.ts`                                                                                                                                                                                                                                                                                                   | complet : cron `0 6 * * *` UTC, `withJobLock`, boucle d'agences RENTAL, ordre des passes (contracts.md §9)                                    |
| `src/routes/lease-endings-routes.ts`, `lease-notices-routes.ts`, `lease-exit-routes.ts`, `legal-cases-routes.ts`, `lease-attachments-routes.ts`, `lease-ending-documents-routes.ts`, `lease-archive-routes.ts`, `lease-endings-insights-routes.ts`, `tenant-portal-lease-ending-routes.ts`, `owner-portal-lease-ending-routes.ts` | **complets et figés** : toutes les routes de contracts.md avec leurs gardes                                                                   |
| `src/controllers/lease-attachments-controller.ts`                                                                                                                                                                                                                                                                                 | complet                                                                                                                                       |
| `src/controllers/lease-endings-controller.ts` (lot 1), `lease-notices-controller.ts` (2), `legal-cases-controller.ts` (3), `lease-exit-controller.ts` (4), `lease-ending-documents-controller.ts` (5), `lease-archive-controller.ts` (6), `portal-lease-ending-controller.ts` (7), `lease-endings-insights-controller.ts` (8)     | un handler par route, enveloppé dans `asyncHandler`, qui lève `AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED')`                  |
| `src/lib/ai/tools/lease-endings-tools.ts`                                                                                                                                                                                                                                                                                         | `export const leaseEndingTools: CopilotToolDefinition[] = []` ; lot 8                                                                         |

API modifiés (le lot 0 est le **dernier** à les toucher dans le chantier, sauf mention) :

| Fichier                                                                                                                                                                                                                                                                                                                                                                              | Modification                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prisma/schema.prisma`                                                                                                                                                                                                                                                                                                                                                               | data-model.md §3 à §5                                                                                                                                                                                                                                                                                                    |
| `prisma/seeds/rental-permissions-seed.ts`                                                                                                                                                                                                                                                                                                                                            | 3 droits ; `RENTAL_LITIGATION_VIEW` dans `ACCOUNTANT_RENTAL_READ_PERMISSION_KEYS` (l.11)                                                                                                                                                                                                                                 |
| `src/middleware/rental-rbac-middleware.ts`                                                                                                                                                                                                                                                                                                                                           | `requireLitigationView`, `requireLitigationManage`, `requireLeasesArchive`                                                                                                                                                                                                                                               |
| `src/middleware/rate-limit-middleware.ts`                                                                                                                                                                                                                                                                                                                                            | `tenantPortalNoticeLimiter` (5 par heure et par compte)                                                                                                                                                                                                                                                                  |
| `src/app.ts`                                                                                                                                                                                                                                                                                                                                                                         | montage des 8 routeurs d'agence (`app.use('/api', …)`, à côté de l.390) et des 2 routeurs de portail (à côté de l.347-348)                                                                                                                                                                                               |
| `src/index.ts`                                                                                                                                                                                                                                                                                                                                                                       | `startLeaseEndingsJob()` à côté de `startDocumentExpiryAlertJob()` (l.72)                                                                                                                                                                                                                                                |
| `src/lib/notification-markers.ts`                                                                                                                                                                                                                                                                                                                                                    | `MARKER_KIND` : `leaseEndingThreshold`, `leaseEndingOverdueWeekly`, `leaseNoticeDeadline`, `depositRefundDue`, `legalDeadline`, `leaseEndingDigest`                                                                                                                                                                      |
| `src/constants/email-notification-keys.ts` (l.26, l.210), `email-notification-default-templates.ts` (l.195), `whatsapp-notification-keys.ts`, `whatsapp-notification-default-templates.ts` (l.26), `notification-key-features.ts` (l.29), `src/types/communication-types.ts`, `src/utils/communication-validators.ts`, `src/services/whatsapp-notification-config-service.ts` (l.18) | clés de contracts.md §6 ; **correction 4** : gabarit `LEASE_ENDING_SOON` réécrit pour le propriétaire ; gabarit WhatsApp `LEASE_ENDING_SOON` (locataire) réécrit avec `{{nextStep}}`                                                                                                                                     |
| `src/services/document-generation-service.ts`                                                                                                                                                                                                                                                                                                                                        | préfixes de numérotation (`generateDocumentNumber` l.19) ; correspondance `RENEWAL_ADDENDUM`/`LEASE_AMENDMENT` → `LEASE_ADDENDUM` (l.337) ; `regenerateDocument` (l.458) : 409 sur `origin = UPLOADED`, types 053 délégués à `generateLeaseEndingDocument` ; garde `assertLeaseWritable` dans `generateDocument` (l.206) |
| `src/controllers/document-generation-controller.ts` (l.19)                                                                                                                                                                                                                                                                                                                           | enum zod élargi, types 053 refusés en 400 sur `/api/v1/documents/generate`                                                                                                                                                                                                                                               |
| `src/controllers/document-template-controller.ts` (l.48, l.249)                                                                                                                                                                                                                                                                                                                      | enum zod élargi                                                                                                                                                                                                                                                                                                          |
| `src/services/document-context-builder.ts` (l.1082)                                                                                                                                                                                                                                                                                                                                  | `buildDocumentContext` : types 053 délégués à `buildLeaseEndingContext` ; reçu et avis d'une échéance `kind = OCCUPANCY_INDEMNITY` titrés « Indemnité d'occupation » (H9)                                                                                                                                                |
| `src/lib/documents/docx-standard-templates.ts`                                                                                                                                                                                                                                                                                                                                       | 20 entrées `STANDARD_TEMPLATES` (union `StandardTemplateInfo.docType` élargie) pointant vers `docx-lease-ending-content.ts`                                                                                                                                                                                              |
| `src/services/default-document-templates-seeding.ts` (l.60)                                                                                                                                                                                                                                                                                                                          | 20 entrées `DEFAULT_TEMPLATES`                                                                                                                                                                                                                                                                                           |
| `src/config/env.ts` (l.278)                                                                                                                                                                                                                                                                                                                                                          | `RENTAL_DOCUMENT` dans `SIGNATURE_DOCUMENT_KINDS`                                                                                                                                                                                                                                                                        |
| `src/lib/signature/sources/register.ts`                                                                                                                                                                                                                                                                                                                                              | import de `./rental-document`                                                                                                                                                                                                                                                                                            |
| `src/services/rental-document-service.ts` (l.380-430)                                                                                                                                                                                                                                                                                                                                | liste et lecture : documents à `legal_case_id` exclus sans `RENTAL_LITIGATION_VIEW` (paramètre `canViewLitigation` passé par le contrôleur)                                                                                                                                                                              |
| `src/controllers/rental-document-controller.ts`                                                                                                                                                                                                                                                                                                                                      | calcule `canViewLitigation` par `hasPermission`                                                                                                                                                                                                                                                                          |
| `src/services/tenant-portal-service.ts` (l.580, l.1926-1990)                                                                                                                                                                                                                                                                                                                         | filtre `visible_to_tenant = true`                                                                                                                                                                                                                                                                                        |
| `src/services/owner-portal-service.ts` (l.2501, l.2560)                                                                                                                                                                                                                                                                                                                              | filtre `visible_to_owner = true`                                                                                                                                                                                                                                                                                         |
| `src/services/rental-deposit-service.ts`, `src/services/rental-installment-service.ts` (génération, suppression), `src/lib/lease-inspections/service.ts` (l.246, l.492, l.536), `src/services/rental-penalty-service.ts` (ajustement)                                                                                                                                                | une ligne `assertLeaseWritable` en tête de chaque écriture liée à un bail                                                                                                                                                                                                                                                |
| `src/lib/ai/contracts.ts` (l.41), `src/lib/ai/tools/registry.ts` (l.46-97)                                                                                                                                                                                                                                                                                                           | noms `lease_endings`, `legal_case_status` ; `...leaseEndingTools` dans `ALL_TOOLS`                                                                                                                                                                                                                                       |

Tests créés ou modifiés au lot 0 : data-model.md §9 (sauf l'isolation, lot 6, et
`portal-no-disk-paths`, lot 7), plus :
`__tests__/unit/lease-endings.reference.test.ts` (référentiels : chaque version complète,
chaque étape a un `legalRef`, schémas zod valides), `lease-endings.term-dates.test.ts`,
`lease-endings.notice-checks.test.ts` (critère 5 au niveau du calcul),
`lease-endings.situation.test.ts`, `lease-endings.legal-deadlines.test.ts` (8 jours, grâce

> 3 mois refusée), `lease-attachments.test.ts` (critère 10 : autre agence 404, sans
> `RENTAL_LITIGATION_VIEW` 404, type réel vérifié, chemin hors statique),
> `portal-documents-visibility.test.ts` (une pièce non visible n'apparaît dans aucun portail),
> `docx-standard-templates.test.ts` et `default-document-templates-seeding.test.ts` mis à jour,
> `lease-endings.job.test.ts` (ordre des passes, une passe qui échoue n'arrête pas les autres).

Web créés :

| Fichier (`apps/web/src/`)                                                                                                                                                                                                                                                                  | État                                                                                     | Propriétaire après le lot 0 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------- |
| `services/lease-endings-service.ts`, `lease-notices-service.ts`, `legal-cases-service.ts`, `lease-exit-service.ts`, `lease-attachments-service.ts`, `lease-ending-documents-service.ts`, `lease-archive-service.ts`, `lease-endings-insights-service.ts`, `portal-lease-ending-service.ts` | **complets** : types et appels de contracts.md, `api-client`                             | figés (écart = Pilote)      |
| `components/rental/lease-endings/LeaseAttachmentsPanel.tsx`, `AttachmentUploadModal.tsx`                                                                                                                                                                                                   | complets                                                                                 | lot 0                       |
| `components/rental/lease-endings/GenerateLeaseDocumentButton.tsx`                                                                                                                                                                                                                          | complet (modale des champs `extra` de contracts.md §5.2, erreur 501 affichée proprement) | lot 0                       |
| `components/rental/lease-endings/LeaseEndingTab.tsx`, `LeaseEndingsDashboardBlock.tsx`                                                                                                                                                                                                     | squelette `StateBlock`                                                                   | lot 1                       |
| `components/rental/lease-endings/LeaseNoticesTab.tsx`                                                                                                                                                                                                                                      | squelette                                                                                | lot 2                       |
| `components/rental/lease-endings/LeaseLegalCasesTab.tsx`, `OccupancyIndemnityCard.tsx`                                                                                                                                                                                                     | squelette                                                                                | lot 3                       |
| `components/rental/lease-endings/LeaseExitTab.tsx`                                                                                                                                                                                                                                         | squelette                                                                                | lot 4                       |
| `components/rental/lease-endings/LeaseClosureBanner.tsx`                                                                                                                                                                                                                                   | squelette (rien affiché)                                                                 | lot 6                       |
| `components/rental/lease-endings/EarlyRelistingCard.tsx`                                                                                                                                                                                                                                   | squelette                                                                                | lot 8                       |
| `pages/rental/LeaseEndingsPage.tsx`, `pages/settings/LeaseEndingSettingsPage.tsx`                                                                                                                                                                                                          | squelette                                                                                | lot 1                       |
| `pages/rental/LeaseNoticesRegisterPage.tsx`                                                                                                                                                                                                                                                | squelette                                                                                | lot 2                       |
| `pages/rental/LegalCasesPage.tsx`, `LegalCaseDetailPage.tsx`, `LegalPartnersPage.tsx`                                                                                                                                                                                                      | squelette                                                                                | lot 3                       |
| `pages/rental/LeaseExitsPage.tsx`                                                                                                                                                                                                                                                          | squelette                                                                                | lot 4                       |
| `pages/rental/LeaseRetentionPage.tsx`                                                                                                                                                                                                                                                      | squelette                                                                                | lot 6                       |
| `pages/TenantPortal/LeaseEnding.tsx`, `pages/OwnerPortal/LeaseEndings.tsx`, `pages/OwnerPortal/LegalCases.tsx`, `pages/OwnerPortal/LegalCaseDetail.tsx`                                                                                                                                    | squelette                                                                                | lot 7                       |
| `pages/rental/LeaseEndingsCalendarPage.tsx`, `LeaseEndingsIndicatorsPage.tsx`                                                                                                                                                                                                              | squelette                                                                                | lot 8                       |

Web modifiés (dernière fois dans le chantier) :

| Fichier (`apps/web/src/`)                                            | Modification                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `App.tsx` (lazy l.585-589, routes l.1169-1189, portails l.1490-1530) | 13 pages lazy et leurs routes : `rental/lease-endings`, `rental/lease-endings/calendar`, `rental/lease-endings/indicators`, `rental/notices`, `rental/exits`, `rental/legal-cases`, `rental/legal-cases/:caseId`, `rental/legal-partners`, `rental/lease-retention`, `settings/fin-de-bail` ; `/tenant/lease-ending` ; `/owner/lease-endings`, `/owner/legal-cases`, `/owner/legal-cases/:caseId`                                                                              |
| `navigation/model.tsx` (l.326-333, l.751, l.782-895)                 | `baux` devient un groupe (comme `encaisser`) : Tous les baux, Fins de bail, Congés et préavis, Sorties, Contentieux et expulsions (sous-titre « déguerpissement »), Intervenants juridiques, Calendrier des échéances, Indicateurs ; entrée de réglages « Fin de bail » ; portail propriétaire « Fins de bail » et « Procédures » ; portail locataire « Mon départ »                                                                                                           |
| `navigation/menu-catalog.ts` (l.152)                                 | `MENU_REQUIREMENTS` des clés nouvelles (Contentieux et Intervenants : `RENTAL_LITIGATION_VIEW` ; les autres : `RENTAL_LEASES_VIEW`)                                                                                                                                                                                                                                                                                                                                            |
| `constants/permissions-labels.ts` (l.218-300)                        | libellés des 3 droits                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `pages/rental/LeaseDetailPage.tsx`                                   | `bailClos = Boolean(lease.closed_at)` ; `peutModifier` (l.61) devient `… && !bailClos` ; sélecteur de statut (l.307-321) désactivé si clos ; `<LeaseClosureBanner>` sous l'en-tête ; onglets ajoutés à `allTabItems` (l.545-660) : `ending` (`LeaseEndingTab` + `OccupancyIndemnityCard`), `notices` (`LeaseNoticesTab` + `EarlyRelistingCard`), `exit`, `legal` (filtré sur `RENTAL_LITIGATION_VIEW`, l.662), `attachments` ; chaque enfant reçoit `readOnly={!peutModifier}` |
| `pages/rental/lease-detail-tabs.ts`                                  | `LEASE_KEEP_MOUNTED_TABS` + `exit` ; préfixes `cng.`, `ctx.`, `pcs.`                                                                                                                                                                                                                                                                                                                                                                                                           |
| `pages/Dashboard.tsx` (après la rangée de tuiles, l.757)             | `{rentalOk && <Suspense><LeaseEndingsDashboardBlock tenantId={tenantId} /></Suspense>}` (composant lazy)                                                                                                                                                                                                                                                                                                                                                                       |
| `services/rental-service.ts` (l.88, l.202)                           | `RentalLease` : `lease_type`, `renewal_mode`, `closed_at`, `archived_at`, `retention_until`, `keys_returned_at`, `relisting_available_from` ; `LeaseFilters` : `endFrom`, `endTo`, `archived`, `sort`, `order`                                                                                                                                                                                                                                                                 |
| `pages/documents/DocumentTemplates.tsx` (l.40)                       | 20 types et leurs libellés dans `DOC_TYPES`                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Tests web : `__tests__/constants/permissions-labels-assignable.test.ts`,
`__tests__/rental/LeaseDetailPage.readonly.test.tsx` (bail clos : sélecteur désactivé, onglets
en lecture seule), `__tests__/rental/LeaseAttachmentsPanel.test.tsx`,
`__tests__/navigation/menu-lease-endings.test.ts`.

### 3.2 Commandes

```bash
( cd packages/api && npx prisma validate && npx prisma migrate dev --create-only --name fin_de_bail_expulsion )
# compléter migration.sql (data-model.md §7), puis :
( cd packages/api && npx prisma migrate dev && npx prisma generate )
( cd packages/api && npx jest __tests__/unit/schema-tenant-coverage.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/routes-inventory.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/route-features.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/rbac-accountant-rental-read.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/role-menu-permission-keys.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/env-signature-kinds.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/lease-endings --selectProjects api )   # vérifier --listTests
npm run typecheck && npm run check:architecture
( cd apps/web && npx vitest run src/__tests__/constants/permissions-labels-assignable.test.ts )
```

Sortie attendue du lot 0 : application qui démarre, menus et onglets visibles, chaque écran
nouveau affiche « Bientôt disponible », chaque route nouvelle répond 501 sauf les pièces
déposées, les tests de garde verts.

---

## 4. Lot 1 — Fins de bail, tâche d'échéance, alertes, corrections 1 à 4 (vague B)

**Dépendances** : lot 0. **Critères** : 1, 2, 3, 4, 6 (partie « Terminé le jour dit »),
11 (filtre « Archivés » de la liste).

### 4.1 Fichiers (exclusifs)

API : `src/controllers/lease-endings-controller.ts`, `src/services/lease-endings-service.ts`
(créé), `src/lib/lease-endings/terms/process-lease-terms.ts`,
`src/lib/lease-endings/alerts/send-lease-ending-alerts.ts`, `alerts/weekly-digest.ts`,
`src/lib/lease-endings/lease-endings-schemas.ts` (créé), `src/services/rental-lease-service.ts`,
`src/lib/lease-lifecycle/service.ts`, `src/controllers/lease-lifecycle-controller.ts`,
`src/controllers/rental-controller.ts`, `src/lib/rental/lease-list-filters.ts`,
`src/lib/patrimoine/notifications.ts`, tests `__tests__/unit/lease-lifecycle*.test.ts`
existants (attentes à ajuster) et créés `__tests__/unit/lease-endings.list.test.ts`,
`lease-endings.process-terms.test.ts`, `lease-endings.alerts.test.ts`,
`lease-lifecycle.053-corrections.test.ts`.

Web : `pages/rental/LeaseEndingsPage.tsx`, `pages/settings/LeaseEndingSettingsPage.tsx`,
`components/rental/lease-endings/LeaseEndingTab.tsx`, `LeaseEndingsDashboardBlock.tsx`,
`LeaseEndingTermsForm.tsx`, `BulkRenewalModeModal.tsx` (créés),
`pages/rental/LeaseFormPage.tsx`, `pages/rental/Leases.tsx`,
`components/rental/LeaseLifecyclePanel.tsx`, `services/lease-lifecycle-service.ts`, tests
`__tests__/rental/LeaseEndingsPage.test.tsx`, `__tests__/rental/Leases.term-column.test.tsx`.

### 4.2 Accroches dans l'existant

| Sujet                                    | Où                                                                                                                                                  | Changement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H2, nouveaux baux                        | `rental-lease-service.ts:267-294` (`createLease`, données du bail)                                                                                  | `lease_type` déduit du bien si absent (règle de `document-generation-service.ts:141-159`) ; `renewal_mode` prérempli `TACIT` en habitation, `EXPRESS_AGREEMENT` en professionnel, laissé modifiable ; `duration_months` calculé                                                                                                                                                                                                                                                                                                                               |
| **H1 sans casser H39**                   | `lib/lease-lifecycle/service.ts:634` (`renewLease`) ; contrôle de chevauchement l.665 → `period-overlap.ts:20-51`                                   | la reconduction tacite appelle `renewLease` (même transaction, même `assertNoLeaseOverlapTx`, mêmes échéances l.795-828, événement `RENEWAL` avec `details.mode = 'TACIT'`) ; un `ConflictError` de chevauchement est rattrapé dans `process-lease-terms.ts` → `auto_renewal_blocked_reason = 'OVERLAP'`, bail laissé « Échu, à régulariser », alerte. La règle H39 de `updateLease` (`rental-lease-service.ts:992`) n'est **pas** contournée : la reconduction ne passe jamais par `updateLease` et le contrôle de chevauchement reste celui de `renewLease` |
| **H3**                                   | `process-lease-terms.ts`                                                                                                                            | baux `EXPRESS_AGREEMENT`, `NON_RENEWABLE`, `renewal_mode = null` ou reconduction désactivée : aucune écriture de statut, aucune échéance (les échéances sont bornées par `end_date` dans `renewLease` seulement) ; situation `OVERDUE` calculée ; alerte hebdomadaire. Jamais `ENDED` sans fait enregistré                                                                                                                                                                                                                                                    |
| **Correction 1 + H4**                    | `service.ts:1045-1053` (`endedNow`)                                                                                                                 | inchangé pour une fin passée ; pour une fin future, le bail reste `ACTIVE` et `process-lease-terms.ts` le passe `ENDED` le jour dit (bail porteur d'un événement `TERMINATION` dont `end_date ≤ aujourd'hui`), avec `syncLotActivationsTx` comme l.1055                                                                                                                                                                                                                                                                                                       |
| **H4, bien libéré à la remise des clés** | `service.ts:1094-1129` (libération du bien après résiliation)                                                                                       | la remise à `AVAILABLE` n'a lieu que si `input.keysReturnedAt` est fourni (champ ajouté au schéma de résiliation) ; sinon le bien reste occupé et le bail est « Maintien dans les lieux » jusqu'à la remise des clés (lot 4)                                                                                                                                                                                                                                                                                                                                  |
| **Correction 2**                         | `rental-lease-service.ts:1121-1270` (`updateLeaseStatus`, transitions l.1140, libération l.1225-1254)                                               | `ENDED` posé à la main = appel de `terminateLease` (événement, échéances annulées, prorata, solde de tout compte lisible par `getFinalSettlement`) ; même règle H4 pour le bien                                                                                                                                                                                                                                                                                                                                                                               |
| **Correction 3**                         | `service.ts:118` (`isTerminated`) et refus l.637                                                                                                    | une seule règle : un bail est « terminé » s'il porte un `TERMINATION` **ou** `status = ENDED` ; le renouvellement d'un bail terminé suit la même règle quelle que soit la façon dont il l'a été. Le cas du bail adjacent (BUG-2026-11-05-001) reste hors chantier                                                                                                                                                                                                                                                                                             |
| **Correction 4**                         | `lib/patrimoine/notifications.ts:80` et `:452-568` (`alertExpiringLeases`) ; gabarit réécrit au lot 0                                               | les agences qui ont `RENTAL` reçoivent les alertes 053 (paliers H13) ; `alertExpiringLeases` saute leurs baux pour éviter un double envoi au propriétaire. Horaire : le cron patrimoine reste `0 7 * * *` (`document-expiry-alert-job.ts:137`), conforme à `docs/fonctionnalites/sous-fonctionnalites.md:144` ; l'alerte de fin de bail y est documentée au lot 9                                                                                                                                                                                             |
| **H12, consentement**                    | `lib/patrimoine/notification-channels.ts:246` (`planChannels`), `:285` (`deliverOnBestChannel`) ; destinataires propriétaire `notifications.ts:105` | locataire : contact CRM par `TenantClient.details.crmContactId`, `consentEmail` / `consentWhatsapp` ; sans consentement ni canal, aucune marque posée et rien ne part                                                                                                                                                                                                                                                                                                                                                                                         |
| Lecture seule                            | `lease-guards.ts`                                                                                                                                   | `assertLeaseWritable` en tête de `updateLease`, `updateLeaseStatus`, `deleteLease`, co-locataires, `reviseRent`, `renewLease`, `recordAmendment`, `terminateLease`                                                                                                                                                                                                                                                                                                                                                                                            |
| Correction 6 (serveur)                   | `service.ts:896` (`recordAmendment`)                                                                                                                | après l'événement, appel de `generateLeaseEndingDocument({ docType: 'LEASE_AMENDMENT', leaseEventId })` ; un 501 du lot 5 non livré est journalisé, l'avenant reste enregistré                                                                                                                                                                                                                                                                                                                                                                                |
| Renouvellement exprès complété           | `service.ts:634`, `lease-lifecycle-controller.ts`                                                                                                   | `generateAddendum`, `sendForSignature` (contracts.md §1.8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Liste des baux                           | `rental-controller.ts:104`, `rental-lease-service.ts:860-946`, `lease-list-filters.ts`                                                              | `endFrom`, `endTo`, `archived`, `sort=endDate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Ne pas changer la signature exportée de `terminateLease`, `renewLease` ni `getFinalSettlement` :
les lots 2, 3 et 4 les appellent pendant la même vague (champs d'entrée **ajoutés**
seulement, facultatifs).

### 4.3 Tests

```bash
( cd packages/api && npx jest __tests__/unit/lease-endings.process-terms.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/lease-endings.list.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/lease-endings.alerts.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/lease-lifecycle --selectProjects api )   # vérifier --listTests
( cd apps/web && npx vitest run src/__tests__/rental/LeaseEndingsPage.test.tsx )
```

Cas obligatoires : bail à 45 jours visible sur « 60 jours » avec jours restants, reconduction
et date limite (1) ; filtre reconduction et mêmes lignes à l'export (2) ; reconduction le
lendemain du terme, événement, échéances, notification (3) ; « Sur accord exprès » échu en
tête quelle que soit la période, sans échéance (4) ; chevauchement → `OVERLAP` ; résiliation
future → `ENDED` le jour dit, bien non libéré (6) ; une alerte par palier et par terme ;
consentement absent = aucun envoi.

---

## 5. Lot 2 — Congés, préavis et registre (vague B)

**Dépendances** : lot 0 ; appelle `terminateLease` et `renewLease` (lot 1, signatures figées)
et `openLeaseExitTx` (lot 0). **Critère** : 5.

Fichiers : API `src/controllers/lease-notices-controller.ts`,
`src/services/lease-notices-service.ts`, `src/lib/lease-endings/notices/notice-schemas.ts`,
`src/lib/lease-endings/notices/apply-effective-notices.ts`, tests
`__tests__/unit/lease-notices.service.test.ts`, `lease-notices.apply-effective.test.ts`.
Web `pages/rental/LeaseNoticesRegisterPage.tsx`,
`components/rental/lease-endings/LeaseNoticesTab.tsx`, `NoticeFormModal.tsx`,
`NoticeTimeline.tsx`, tests `__tests__/rental/LeaseNoticesTab.test.tsx`.

Points d'attention :

- **Effet d'un congé** : `terminateLease` ouvre sa propre transaction ; l'enchaînement est
  idempotent (si un `TERMINATION` existe déjà pour la date d'effet, il est réutilisé), puis le
  congé passe `EFFECTIVE` et la sortie s'ouvre par `openLeaseExitTx`.
- **Congé tardif** (critère 5) : enregistré, `isLate = true`, avertissement qui cite
  l'article ; il ne bloque pas la reconduction tacite (lot 1 lit `isLate`).
- Motif `SALE` en habitation : avertissement art. 439, sans refus.
- Boutons « Générer » : `GenerateLeaseDocumentButton` (lot 0) avec les types 5, 6, 7, 8, 15.

```bash
( cd packages/api && npx jest __tests__/unit/lease-notices --selectProjects api )   # vérifier --listTests
( cd apps/web && npx vitest run src/__tests__/rental/LeaseNoticesTab.test.tsx )
```

---

## 6. Lot 3 — Contentieux, intervenants, échéancier, indemnité d'occupation (vague B)

**Dépendances** : lot 0. **Critères** : 8, une part de 12.

Fichiers : API `src/controllers/legal-cases-controller.ts`,
`src/services/legal-cases-service.ts`, `legal-partners-service.ts`,
`payment-plans-service.ts` (créés), `src/lib/lease-endings/legal/claim.ts`,
`legal/case-reference.ts`, `legal/legal-schemas.ts` (créés),
`legal/occupancy-indemnity.ts`, `legal/payment-plan-tracking.ts`, `legal/legal-reminders.ts`,
tests `__tests__/unit/legal-cases.service.test.ts`, `legal-cases.occupancy-indemnity.test.ts`,
`legal-cases.payment-plan.test.ts`, `legal-partners.test.ts`.
Web `pages/rental/LegalCasesPage.tsx`, `LegalCaseDetailPage.tsx`, `LegalPartnersPage.tsx`,
`components/rental/lease-endings/LeaseLegalCasesTab.tsx`, `OccupancyIndemnityCard.tsx`,
`OpenLegalCaseModal.tsx`, `LegalStepPanel.tsx`, `LegalHearingsPanel.tsx`,
`LegalCostsPanel.tsx`, `PaymentPlanPanel.tsx`, `pages/rental/InstallmentDetailPage.tsx`
(bouton « Ouvrir un dossier contentieux » sur une échéance impayée), tests
`__tests__/rental/LegalCaseDetailPage.test.tsx`.

Points d'attention :

- **H7** : bail avec `owner_client_id` → `ownerConsentStatus = PENDING` ; première étape
  `JUDICIAL` refusée (409 `LEGAL_CONSENT_REQUIRED`) tant que l'accord n'est pas `GRANTED`.
- **Critère 8** : `computeStepDueDate` et `assertStepData` (lot 0) — signification du
  commandement → libération ≥ +8 jours ; délai de grâce > 3 mois → 400.
- **Pas de voie de fait** : l'écran du dossier affiche en permanence le rappel « Une expulsion
  suppose une décision de justice exécutée par un commissaire de justice. » ; aucune action ne
  propose coupure, changement de serrure ou retrait de biens avant le procès-verbal.
- **Référence** `CTX-AAAA-NNNN` : `pg_advisory_xact_lock` par agence (`lib/ai/advisory-lock.ts`
  pour le motif), puis `max + 1`, unique `(tenantId, reference)`.
- **H9** : règles d'échéance de data-model.md §4.3 ; écriture par lignes `RentalInstallment`
  et `RentalInstallmentItem`, puis `recalculateInstallmentStatuses` (appel, sans modifier
  `rental-installment-service.ts`).
- Créance courante = échéances non soldées du bail (loyers, charges, pénalités, indemnités) +
  frais à récupérer non récupérés.

```bash
( cd packages/api && npx jest __tests__/unit/legal-cases --selectProjects api )   # vérifier --listTests
( cd packages/api && npx jest __tests__/unit/legal-partners.test.ts --selectProjects api )
( cd apps/web && npx vitest run src/__tests__/rental/LegalCaseDetailPage.test.tsx )
```

---

## 7. Lot 4 — Dossier de sortie (vague B)

**Dépendances** : lot 0 ; appelle `getFinalSettlement` (lot 1, signature figée),
`createDepositMovement` (service de dépôt), `setRelistingAvailability` et `openLeaseExitTx`
(lot 0). **Critères** : 6 (partie « Disponible à la remise des clés »), 7.

Fichiers : API `src/controllers/lease-exit-controller.ts`, `src/services/lease-exit-service.ts`,
`src/lib/lease-endings/exit/keys-handover.ts`, `exit/final-statement.ts`,
`exit/exit-schemas.ts` (créés), `exit/deposit-refund-alerts.ts`, tests
`__tests__/unit/lease-exit.service.test.ts`, `lease-exit.keys-handover.test.ts`,
`lease-exit.deposit-alerts.test.ts`.
Web `pages/rental/LeaseExitsPage.tsx`, `components/rental/lease-endings/LeaseExitTab.tsx`,
`ExitStepCard.tsx`, `KeysHandoverModal.tsx`, `FinalStatementCard.tsx`,
`DepositRefundModal.tsx`, tests `__tests__/rental/LeaseExitTab.test.tsx`.

Points d'attention :

- **H4** : la remise des clés pose `RentalLease.keys_returned_at`, arrête l'indemnité
  d'occupation, puis **après commit** remet le bien `AVAILABLE` par `updatePropertyStatus`
  (`services/property-status-service.ts:104`) si aucun autre bail actif ne l'occupe — même
  tolérance que `lease-lifecycle/service.ts:1110-1127`.
- **Critère 7** : `depositRefundDeadline = keysReturnedAt + 1 mois` ; alerte
  `depositRefundAlertDays` avant, tant que `held_amount > 0`.
- Étape 4 : lien vers l'état des lieux existant ; étape `DONE` seulement si `FINALIZED`.
- Étape 8 : attestation si solde nul ; sinon deux actions, « Reconnaissance de dette » (type 16)
  ou « Ouvrir un dossier contentieux » (navigation vers la modale du lot 3, sans appel serveur
  croisé).
- **Correction 5** : **non réalisable dans ce lot** tant que la PR #278 n'est pas fusionnée
  (vérifié : absente de `main` au 14/12). `final-statement.ts` lit `getFinalSettlement` et
  prérempli les mouvements ; quand #278 sera fusionnée, un lot court « 4b » reliera le décompte
  arrêté aux mouvements de dépôt créés par #278, dans ce seul fichier.

```bash
( cd packages/api && npx jest __tests__/unit/lease-exit --selectProjects api )   # vérifier --listTests
( cd apps/web && npx vitest run src/__tests__/rental/LeaseExitTab.test.tsx )
```

---

## 8. Lot 5 — Dix-huit modèles, fiche de suivi, avenant (vague B)

**Dépendances** : lot 0 (tables et signatures). Aucun écran : les boutons sont ceux du lot 0.
**Critère** : 9 ; correction 6 (côté modèle).

Fichiers : `src/lib/lease-endings/documents/generate.ts`, `documents/context.ts`,
`documents/bulk.ts`, `documents/doc-type-registry.ts` (créé : source requise, champs `extra`,
`legalRef`, `reviewRequired`, visibilité de data-model.md §6),
`src/lib/documents/docx-lease-ending-content.ts`, `src/lib/signature/sources/rental-document.ts`,
`src/controllers/lease-ending-documents-controller.ts`, tests
`__tests__/unit/lease-ending-documents.generate.test.ts`,
`lease-ending-documents.contexts.test.ts`, `signature-source-rental-document.test.ts`.

Points d'attention :

- Chaque modèle porte la mention de l'article qu'il applique ; les modèles 5, 6, 14, 15, 16 et
  17 portent en pied « Modèle à faire relire par un juriste avant diffusion » tant que la
  relecture n'est pas faite (research.md, point 6).
- Contexte commun : `withCommonContext` existant (agence, logo) + variables du bail ; les
  variables exigées par `validateContext` (AGENCE_NOM, LOCATAIRE_NOM, BAIL_NUMERO,
  BAIL_LOYER_MENSUEL) sont toujours fournies.
- Les documents ne rédigent aucun acte du commissaire de justice ; le bordereau (18) liste les
  pièces choisies et le décompte de la créance.
- Rendu par `renderDocx` existant, numérotation par `generateDocumentNumber` (préfixes posés au
  lot 0), écriture d'un `RentalDocument` rattaché au bail et à la source.
- Critère 9 vérifié par un test qui génère **les 20 types** sur un jeu de données complet.

```bash
( cd packages/api && npx jest __tests__/unit/lease-ending-documents --selectProjects api )   # vérifier --listTests
( cd packages/api && npx jest __tests__/unit/docx-standard-templates.test.ts --selectProjects api )
```

---

## 9. Lot 6 — Clôture, archivage, réouverture, export, isolation (vague C)

**Dépendances** : lots 1, 3, 4. **Critères** : 11, 12.

Fichiers : API `src/controllers/lease-archive-controller.ts`,
`src/services/lease-archive-service.ts`, `src/lib/lease-endings/archive/closure-check.ts`,
`archive/dossier-export.ts`, `archive/dossier-summary-pdf.ts` (créés), `archive/retention.ts`,
tests `__tests__/unit/lease-archive.service.test.ts`, `lease-archive.dossier-export.test.ts`,
`__tests__/integration/isolation.test.ts` (cas 053 ajoutés).
Web `components/rental/lease-endings/LeaseClosureBanner.tsx`, `CloseLeaseModal.tsx`,
`ReopenLeaseModal.tsx`, `pages/rental/LeaseRetentionPage.tsx`, tests
`__tests__/rental/LeaseClosureBanner.test.tsx`.

Points d'attention :

- **Lecture seule d'un bail clos** : déjà câblée (lot 0 : `lease-guards.ts`, services
  annexes, `LeaseDetailPage.tsx:61` et `:307-321` ; lot 1 : services du bail). Ce lot ajoute un
  test transversal : chaque route d'écriture qui touche un bail clos répond 409 `LEASE_CLOSED`.
- **Réouverture** : `RENTAL_LEASES_ARCHIVE` + `TENANT_SETTINGS_EDIT` (administrateur
  seulement, le gestionnaire n'a pas `TENANT_SETTINGS_EDIT`), motif obligatoire, journal
  d'audit.
- **Export** : flux `archiver`, aucun fichier temporaire public ; pièces de procédure omises
  sans `RENTAL_LITIGATION_VIEW` ; sommaire avec empreintes.
- **Isolation (critère 12)** : `npm run test:isolation` (base `DATABASE_URL_TEST`) — une agence
  ne lit ni n'écrit les baux, congés, sorties, dossiers, intervenants, pièces et exports d'une
  autre.

```bash
( cd packages/api && npx jest __tests__/unit/lease-archive --selectProjects api )   # vérifier --listTests
( cd packages/api && npm run test:isolation )
( cd apps/web && npx vitest run src/__tests__/rental/LeaseClosureBanner.test.tsx )
```

---

## 10. Lot 7 — Portails propriétaire et locataire (vague C)

**Dépendances** : lots 1 à 5. **Critères** : H14, 10 et 12 côté portail.

Fichiers : API `src/controllers/portal-lease-ending-controller.ts`,
`src/services/portal-lease-ending-service.ts` (créé), tests
`__tests__/unit/portal-lease-ending.tenant.test.ts`, `portal-lease-ending.owner.test.ts`,
`__tests__/api/portal-no-disk-paths.test.ts` (cas ajoutés).
Web `pages/TenantPortal/LeaseEnding.tsx`, `pages/OwnerPortal/LeaseEndings.tsx`,
`LegalCases.tsx`, `LegalCaseDetail.tsx`, tests `__tests__/portals/LeaseEnding.test.tsx`.

Points d'attention :

- Préavis en ligne : congé `TENANT_NOTICE` créé par `lease-notices-service` (appel), accusé de
  réception généré par le lot 5, gestionnaire notifié.
- Portail en lecture seule (bail terminé) : la garde centrale de `tenant-portal-access.ts`
  refuse déjà les écritures ; le GET reste servi (attestation téléchargeable).
- Propriétaire : périmètre `req.ownerPortal.propertyIds` ; aucune coordonnée d'intervenant,
  aucune note interne, aucun journal.

```bash
( cd packages/api && npx jest __tests__/unit/portal-lease-ending --selectProjects api )   # vérifier --listTests
( cd packages/api && npx jest __tests__/api/portal-no-disk-paths.test.ts --selectProjects api )
( cd apps/web && npx vitest run src/__tests__/portals/LeaseEnding.test.tsx )
```

---

## 11. Lot 8 — Calendrier, indicateurs, remise en location anticipée, assistant (vague C)

**Dépendances** : lots 1, 2, 3, 4.

Fichiers : API `src/controllers/lease-endings-insights-controller.ts`,
`src/services/lease-endings-insights-service.ts`, `src/lib/lease-endings/insights/ics.ts`
(créés), `src/lib/ai/tools/lease-endings-tools.ts`, tests
`__tests__/unit/lease-endings.insights.test.ts`, `lease-endings.ics.test.ts`,
`ai-tools.lease-endings.test.ts`.
Web `pages/rental/LeaseEndingsCalendarPage.tsx`, `LeaseEndingsIndicatorsPage.tsx`,
`components/rental/lease-endings/EarlyRelistingCard.tsx`, tests
`__tests__/rental/LeaseEndingsCalendarPage.test.tsx`.

Points d'attention : ICS sans nom de locataire ; indicateurs de contentieux masqués sans
`RENTAL_LITIGATION_VIEW` ; outils de l'assistant en lecture seule, contrôlés par
`additionalPermissions`. La rédaction d'un courrier par l'assistant (J4) réutilise
`propose_rental_document` **sans le modifier** : extension laissée à une itération suivante
(fichiers `propose-rental-document.ts` et `execute-rental-document.ts` hors chantier).

```bash
( cd packages/api && npx jest __tests__/unit/lease-endings.insights.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/lease-endings.ics.test.ts --selectProjects api )
( cd packages/api && npx jest __tests__/unit/ai-tools.lease-endings.test.ts --selectProjects api )
```

---

## 12. Lot 9 — Traductions, catalogue, classeur, aide, documentation (vague D, seul)

**Dépendances** : tous. **Critère** : 13.

Fichiers : `apps/web/src/i18n/locales/*`, `packages/api/src/i18n/locales/*` (par
`npm run i18n:extract -w @immotopia/web` et `-w @immotopia/api`, puis traductions en et ar
écrites), catalogue de l'assistant (`npm run ai:catalog -w @immotopia/api`),
`docs/fonctionnalites/ImmoTopia_Wiki_Fonctionnalites.xlsx` puis `npm run wiki:export`,
`docs/fonctionnalites/sous-fonctionnalites.md` (généré), `apps/web/src/help/content/locatif/*`
(fiches « Fins de bail », « Congés », « Sortie », « Contentieux », hors catalogues i18n selon
ADR-009), `docs/architecture/DATA_MODELS.md` (section spec 053), `docs/governance/SECURITY.md`
(§5 pièces déposées, portails), `docs/architecture/adr/ADR-010-referentiel-procedure-versionne.md`
(créé), `specs/053-fin-de-bail-expulsion/spec.md` (statut), `docs/workflows/HANDOFF.md`.

Contrôles :

```bash
npm run wiki:check
( cd apps/web && npx vitest run src/i18n )
npm run typecheck && npm run lint && npm run check:architecture
```

Vérification d'affichage de droite à gauche des écrans nouveaux (arabe) : recette au
navigateur, après le lot, sur l'instance de démonstration (`api-demo` 8800, `web-demo` 3300).

---

## 13. Table de propriété (contrôle d'exclusivité)

Un fichier = un lot. Les fichiers touchés par le lot 0 et absents des lots 1 à 9 sont figés
après lui. Fichiers existants modifiés **hors lot 0** et leur unique propriétaire :

| Fichier existant                                             | Lot |
| ------------------------------------------------------------ | --- |
| `packages/api/src/services/rental-lease-service.ts`          | 1   |
| `packages/api/src/lib/lease-lifecycle/service.ts`            | 1   |
| `packages/api/src/controllers/lease-lifecycle-controller.ts` | 1   |
| `packages/api/src/controllers/rental-controller.ts`          | 1   |
| `packages/api/src/lib/rental/lease-list-filters.ts`          | 1   |
| `packages/api/src/lib/patrimoine/notifications.ts`           | 1   |
| `apps/web/src/pages/rental/LeaseFormPage.tsx`                | 1   |
| `apps/web/src/pages/rental/Leases.tsx`                       | 1   |
| `apps/web/src/components/rental/LeaseLifecyclePanel.tsx`     | 1   |
| `apps/web/src/services/lease-lifecycle-service.ts`           | 1   |
| `apps/web/src/pages/rental/InstallmentDetailPage.tsx`        | 3   |
| `packages/api/__tests__/integration/isolation.test.ts`       | 6   |
| `packages/api/__tests__/api/portal-no-disk-paths.test.ts`    | 7   |
| catalogues i18n, classeur, aide, docs                        | 9   |

Les quatre fichiers de §8 (`docx-standard-templates.ts`, `default-document-templates-seeding.ts`,
`document-context-builder.ts`, `document-generation-service.ts`) sont touchés **une fois**, au
lot 0 ; le lot 5 n'écrit que dans des fichiers nouveaux qu'ils importent.

## 14. Couverture des critères d'acceptation

| Critère | Lot(s) | Preuve                                                                        |
| ------- | ------ | ----------------------------------------------------------------------------- |
| 1       | 1      | `lease-endings.list.test.ts`                                                  |
| 2       | 1      | `lease-endings.list.test.ts` + `LeaseEndingsPage.test.tsx` (export)           |
| 3       | 1      | `lease-endings.process-terms.test.ts`                                         |
| 4       | 1      | `lease-endings.process-terms.test.ts`, `lease-endings.list.test.ts`           |
| 5       | 0, 2   | `lease-endings.notice-checks.test.ts`, `lease-notices.service.test.ts`        |
| 6       | 1, 4   | `lease-lifecycle.053-corrections.test.ts`, `lease-exit.keys-handover.test.ts` |
| 7       | 4      | `lease-exit.deposit-alerts.test.ts`                                           |
| 8       | 0, 3   | `lease-endings.legal-deadlines.test.ts`, `legal-cases.service.test.ts`        |
| 9       | 5      | `lease-ending-documents.generate.test.ts` (20 types)                          |
| 10      | 0      | `lease-attachments.test.ts`, `portal-documents-visibility.test.ts`            |
| 11      | 1, 6   | `lease-archive.service.test.ts`, `lease-archive.dossier-export.test.ts`       |
| 12      | 6      | `npm run test:isolation`                                                      |
| 13      | 9      | catalogues complets, recette RTL                                              |

## 15. Après le lot 9

Relecture de code (`/audit`), audit de sécurité (routes nouvelles, fichiers déposés, portails,
export ZIP), recette au navigateur sur l'instance de démonstration, puis PR. Aucune fusion ni
déploiement sans accord explicite. Au déploiement : la migration s'applique par
`prisma migrate deploy` ; aucun `db:seed` n'est nécessaire (droits posés par la migration).

## 16. Questions ouvertes

Techniques :

- **T1.** Tri sur colonnes calculées : calcul en mémoire plafonné à 5 000 baux candidats. Une
  agence au-delà devra filtrer ; à mesurer sur la plus grosse base de démonstration.
- **T2.** `terminateLease` ouvre sa propre transaction : l'effet d'un congé n'est pas
  atomique avec le passage du congé à `EFFECTIVE` (rattrapage idempotent prévu, lot 2).
- **T3.** Les gabarits WhatsApp réécrits (`LEASE_ENDING_SOON`) devront peut-être être
  réapprouvés chez Meta ; d'ici là, l'e-mail seul part.
- **T4.** `RENTAL_DOCUMENT` comme source de signature : vérifier au lot 5 que le noyau de la
  spec 044 accepte une source dont le PDF vient d'un `RentalDocument` déjà rendu.

Métier (option prudente appliquée, à valider) :

- **Q1. Réglages de fin de bail** : écriture réservée à `RENTAL_LEASES_ARCHIVE` (pas à tout
  `RENTAL_LEASES_EDIT`), parce qu'ils pilotent la reconduction automatique et la conservation.
- **Q2. Réouverture** : administrateur seulement (`RENTAL_LEASES_ARCHIVE` + `TENANT_SETTINGS_EDIT`).
- **Q3. Reprise des baux déjà terminés** : `keys_returned_at` réputé à la sortie connue (sinon
  ils apparaîtraient tous en maintien dans les lieux). Réversible : une colonne, aucun bien
  touché.
- **Q4. Indemnité d'occupation** : traitée comme un loyer pour les honoraires et le reversement
  au propriétaire (`charge_type = RENT`).
- **Q5. Délais par défaut du type « Autre »** : 3 mois pour chaque partie, aucun texte ne le
  fixant.
- **Q6. Congé arrivé à sa date d'effet** : rendu effectif par la tâche s'il est notifié, non
  tardif et non contesté (lecture de H4 : le congé notifié est le fait enregistré). Un congé
  contesté attend une décision humaine.
- **Q7. Double alerte propriétaire** : l'alerte patrimoine à 30 jours est coupée pour les baux
  des agences qui ont la gestion locative, remplacée par les paliers 053.
- **Q8.** H5 et H13 restent des hypothèses appliquées (spec.md).
