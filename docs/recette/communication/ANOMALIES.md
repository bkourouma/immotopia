# Anomalies - module Communication (recette du 16/12/2026)

## COM-01 - Erreur 500 avec détail Prisma et chemin serveur (majeur, sécurité) - CORRIGÉE

- Reproduire : PATCH /api/tenants/:id/email-notifications/CUSTOM avec `{"enabled":"abc"}`.
- Constaté : 500, message = requête Prisma complète et chemin `D:\APP\...\email-notification-config-service.ts:171`.
- Attendu : 400 sans détail interne.
- Cause : controllers/email-notification-config-controller.ts (updateHandler/resetHandler) renvoie `error.message` brut ; aucune validation du booléen.
- Correctif : validation de `enabled` (400) et message générique en 500. Rejoué : 400 `Valeur « enabled » invalide`.
- Reste : ce contrôleur garde son `try/catch` historique (AGENTS.md demande `asyncHandler`) ; refonte non faite pour rester minimal.

## COM-02 - Journal plateforme (super-admin) inaccessible sans filtre agence (majeur) - CORRIGÉE

- Reproduire : connecté super-admin, GET /api/admin/notifications (et /:id).
- Constaté : 400 « Tenant ID requis. » ; seule la forme ?tenantId= fonctionnait. L'écran /admin/notifications ne peut donc pas lister toutes les agences.
- Cause : platformNotificationRoutes monté sur `/api` après des routeurs d'agence dont le `requireTenantAccess` nu intercepte la requête (app.ts, ancien montage ligne 388).
- Correctif : montage déplacé juste après `/api/admin` dans packages/api/src/app.ts. Rejoué : total 2 074, détail 200, admin d'agence 403.

## COM-03 - Corps d'e-mail personnalisé sans limite de taille (mineur) - CORRIGÉE

- 2 000 000 caractères acceptés et stockés. Correctif : plafond 100 000 (`EMAIL_BODY_MAX_LENGTH`) dans services/email-notification-config-service.ts, 400 « Corps trop long ».

## COM-04 - LEASE_ACTIVATED ignore le gabarit personnalisé (majeur) - CORRIGÉE (non rejouée en live)

- Constaté : l'e-mail d'activation de bail utilise toujours `getLeaseActivatedTemplate` et un sujet fixe ; le sujet/corps saisis dans « Notifications email » n'ont aucun effet (les autres événements métier les honorent). L'activation n'est pas non plus journalisée (volontaire : lien de mot de passe).
- Cause : services/rental-lease-service.ts (bloc `emailService.sendEmail`, ~l.634).
- Correctif : si une personnalisation existe, rendu via le nouvel helper `renderTemplateOverrides` (services/email-service.ts) avec les variables annoncées (contactName, leaseLabel, propertyAddress, leaseStartDate, leaseEndDate, rentAmount, agencyName) ; pour un compte neuf le lien « Définir mon mot de passe » est ajouté pour ne pas le perdre. Non rejoué : exige de créer/activer un bail.

## COM-05 - Variables manquantes dans l'éditeur de modèles (mineur) - CORRIGÉE

- 31 types (syndic, patrimoine, prélèvements, paiement mobile, accès externes) n'avaient AUCUNE variable proposée (panneau vide) et 12 types (paiements, dépôt, retard) ne proposaient pas `{{leaseNumber}}` pourtant présent dans leur sujet par défaut.
- Cause : apps/web/src/constants/email-notification-events.ts (VARIABLES_BY_EVENT_KEY incomplet). Correctif : entrées ajoutées d'après les variables des gabarits par défaut.

## COM-06 - Textes en français non traduisibles dans l'éditeur e-mail (cosmétique) - CORRIGÉE

- Placeholder du sujet, aide du corps et placeholder HTML en dur (EmailNotificationsUnifiedPage.tsx). Passés par `t()` avec la syntaxe `{{...}}` injectée en valeur. Catalogues à mettre à jour par le chef de lot.

## COM-07 - Libellés WhatsApp groupe sans accents (cosmétique) - RESTANTE

- WhatsAppGroupMessagePage.tsx : « inserent », « Evitez d inclure les espaces a l interieur », « configuree ». Non corrigé : modifier la clé française casse les traductions EN/AR tant que les catalogues (interdits) ne sont pas mis à jour.

## COM-08 - Écart avec la spec : pas de gestion de modèles ni d'aperçu (majeur, produit) - RESTANTE

- La spec 010 prévoit modèles/règles, aperçu, envois planifiés, préférences destinataires ; l'UI ne propose que l'activation et la personnalisation par type, sans aperçu rendu. Décision produit.

## COM-09 - E-mails métier non rendus dans la langue du destinataire (majeur) - RESTANTE

- Constaté par lecture du code : maintenance, paiements, dépôts, activation de bail n'appellent pas la langue préférée du destinataire (`resolveLanguage`) ; le rendu suit la langue de la requête de l'agent qui déclenche l'action (`currentLanguage()`). Un locataire arabophone reçoit l'e-mail dans la langue de l'admin. Les e-mails de vérification/mot de passe, eux, la respectent.
- Piste : transmettre `language` (préférence de l'utilisateur destinataire) à chaque `sendXxx` / template. Transverse, hors périmètre d'un correctif minimal.

## COM-10 - 10 types de notification configurables mais jamais envoyés (majeur, produit) - RESTANTE

- PAYMENT_RECEIVED, PAYMENT_CONFIRMED, APPOINTMENT_REMINDER, DOCUMENT_EXPIRING, DEAL_CREATED, DEAL_STAGE_CHANGED, PROPERTY_PUBLISHED, INVITATION, PASSWORD_RESET, CUSTOM : aucun émetteur (les commentaires du code disent « si un flux dédié est ajouté »). L'interface propose pourtant interrupteur et modèle, trompeurs (le document EMAIL-NOTIFICATIONS-TRIGGERS-ET-TESTS.md annonce DEAL_CREATED et PROPERTY_PUBLISHED comme déclenchés). Piste : brancher les flux ou masquer ces lignes.

## COM-11 - Corps rendu non conservé dans le journal (constat, conception)

- Le journal ne garde que « titre + Message envoyé par e-mail. » (volontaire, évite de copier tokens et données). La vérification du corps rendu doit se faire hors journal ; la plupart des e-mails ne sont pas rejouables.

## Hypothèses métier

- H1 : WhatsApp (écriture) exige COMMUNICATION_VIEW alors que l'e-mail exige TENANT_SETTINGS_EDIT ; un agent peut donc modifier les modèles WhatsApp mais pas e-mail. Laissé tel quel (documenté dans communication-rbac-middleware.ts).
- H2 : ids/agences étrangers : 403 sur l'URL d'une autre agence, 404 pour un id étranger sur sa propre agence (convention de l'application).
- H3 : plafond de corps fixé à 100 000 caractères (réversible, constante).
