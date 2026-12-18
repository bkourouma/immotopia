# Scénario de recette - module Communication (spec 010)

Agence : « Test - Pack Agence 3 ans » (e5c77e8c-2c0b-4704-8725-7e8d22fe3222), admin agence-3ans@packs.immotopia.test.
Base jetable immotopia_recette_modules ; e-mail neutralisé (tout envoi finit en FAILED / ESOCKET dans le journal, c'est attendu).
Date d'exécution : 16/12/2026. Légende : PASS / FAIL / NON TESTÉ.

Périmètre réel constaté : il n'existe PAS de module « modèles de communication » avec création/suppression de modèles ni aperçu
(le cahier des charges initial parlait de règles/templates ; le code ne garde que 60 types de notification e-mail et 34 types WhatsApp
dont on personnalise le sujet/corps, l'activation, avec « réinitialisation »). Les étapes création/suppression/aperçu sont donc SANS OBJET.

## A. Notifications e-mail (/communication/email-notifications)

| #   | Étape                                                                                                  | Attendu                                                         | Résultat                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A1  | Ouvrir la page                                                                                         | 60 lignes, filtres Destinataire/Activer/Événement, pas d'erreur | PASS (60 résultats, UI)                                                                      |
| A2  | Modifier une ligne (UI) : sujet « RECETTE-COM ticket {{ticketTitle}} éàç مرحبا <b>x</b> », Enregistrer | 200, valeur relue identique (UTF-8, arabe)                      | PASS (GET : sujet identique)                                                                 |
| A3  | Corps enregistré = corps par défaut                                                                    | corps relu conforme, `href="{{validationUrl}}"` conservé        | PASS (seul `<tbody>` ajouté par l'assainisseur)                                              |
| A4  | Activer/désactiver (API)                                                                               | persistant                                                      | PASS (CUSTOM, PAYMENT_CONFIRMED)                                                             |
| A5  | Réinitialiser                                                                                          | override supprimé, 200                                          | PASS (API) ; confirmation UI NON TESTÉ (pane masqué)                                         |
| A6  | Clé inconnue PATCH/reset                                                                               | 400                                                             | PASS                                                                                         |
| A7  | `enabled:"abc"`                                                                                        | 400                                                             | FAIL puis corrigé : 500 avec requête Prisma et chemin serveur (COM-01) ; 400 après correctif |
| A8  | Corps XSS (script, onerror, javascript:)                                                               | assaini                                                         | PASS (`<p>Hi</p><a>l</a>`)                                                                   |
| A9  | Sujet avec CRLF (injection d'en-tête)                                                                  | espaces                                                         | PASS                                                                                         |
| A10 | Sujet 600 car.                                                                                         | tronqué à 500                                                   | PASS                                                                                         |
| A11 | Corps 200 000 / 2 000 000 car.                                                                         | refus 400                                                       | FAIL puis corrigé : accepté en 200 (COM-03) ; 400 « Corps trop long » après correctif        |
| A12 | Variables proposées pour chaque événement                                                              | chips non vides, couvrent les variables du gabarit              | FAIL puis corrigé (COM-05)                                                                   |
| A13 | Textes de l'écran traduits                                                                             | aucun texte français en dur                                     | FAIL puis corrigé (COM-06 placeholders)                                                      |
| A14 | Aperçu avec rendu des variables                                                                        | -                                                               | SANS OBJET (fonction absente, voir COM-08)                                                   |

## B. Notifications WhatsApp (/communication/whatsapp-notifications) - API

| #   | Étape                                            | Résultat                                                                  |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------- |
| B1  | Liste (34 types)                                 | PASS                                                                      |
| B2  | PATCH enabled:"abc"                              | PASS (400 VALIDATION_ERROR)                                               |
| B3  | PATCH bodyOverride arabe/accents, puis reset     | PASS (le « ???? » vu en console vient de curl sous Windows, pas de l'API) |
| B4  | bodyOverride 4001 car.                           | PASS (400)                                                                |
| B5  | Clé e-mail-seulement (PAYMENT_RECEIVED)          | PASS (400 clé invalide)                                                   |
| B6  | Envoi de test : numéro vide / fournisseur absent | PASS (400 « Numero requis » / « fournisseur non configuré »)              |
| B7  | Envoi réel de test                               | NON TESTÉ : fournisseur neutralisé                                        |

## C. Message de groupe WhatsApp

| #   | Étape                                                                       | Résultat                                                                                                              |
| --- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| C1  | Page affichée, compteur de caractères, confirmation « Envoyer au groupe ? » | PASS (UI)                                                                                                             |
| C2  | Envoi pour une agence non autorisée (API, JSON et multipart)                | PASS (403 « groupe non disponible pour votre agence »)                                                                |
| C3  | Envoi depuis l'UI                                                           | NON TESTÉ : l'API redémarrait (ERR_CONNECTION_REFUSED, redémarrages ts-node-dev dus aux autres lots) ; couvert par C2 |
| C4  | Invitation groupe send-all                                                  | PASS (403 même motif)                                                                                                 |
| C5  | Libellés sans accents (« inserent », « configuree », « Evitez d inclure »)  | FAIL cosmétique, restante (COM-07)                                                                                    |

## D. Événements métier -> journal

| #   | Étape                                                               | Résultat                                                                                                                                                 |
| --- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Changer le statut d'un ticket (DECLARED -> IN_PROGRESS)             | PASS : entrée MAINTENANCE_TICKET_STATUS_CHANGED_TENANT, canal EMAIL, destinataire Yacouba Bamba, statut FAILED (ESOCKET attendu), titre rendu sans jeton |
| D2  | Sujet personnalisé appliqué à l'e-mail                              | PASS : « RECETTE-COM ticket <titre réel> ... » dans le journal                                                                                           |
| D3  | Balayage des 1 026 entrées : jeton `{{`, `undefined`, `null`, `NaN` | PASS (0 occurrence)                                                                                                                                      |
| D4  | Corps rendu consultable dans le journal                             | NON APPLICABLE : par conception le corps journalisé est « Titre / Message envoyé par e-mail. » (jamais le HTML)                                          |
| D5  | Rendu de toutes les variables des gabarits par défaut               | PASS par analyse : variables de chaque gabarit comparées aux déclarations ; `{{x}}` inconnu rendu vide (pas de jeton visible)                            |
| D6  | Activation de bail : gabarit personnalisé honoré                    | FAIL puis corrigé en code (COM-04) ; non rejoué en live (création de bail) -> NON TESTÉ                                                                  |
| D7  | Langue du destinataire                                              | FAIL, restante (COM-09)                                                                                                                                  |
| D8  | Types jamais envoyés (10 clés sans émetteur)                        | FAIL, restante (COM-10)                                                                                                                                  |

## E. Journal d'envois (/notifications-journal) et plateforme

| #   | Étape                                                                                   | Résultat                                                                                                          |
| --- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| E1  | Liste, 20 par page, total 1 019 à 1 026                                                 | PASS (UI + API)                                                                                                   |
| E2  | Filtres status/channel/q/dates, page 2, pageSize 5                                      | PASS (q BAIL-2026-0054 = 6 ; q zzzz = 0 ; SENT = 0)                                                               |
| E3  | Validation : date impossible, pageSize 101, page 0, canal FAX, tenantId dans la requête | PASS (400 chacun)                                                                                                 |
| E4  | Détail                                                                                  | PASS ; id inexistant -> 404                                                                                       |
| E5  | Renvoyer (UI)                                                                           | PASS (POST resend 200 puis rechargement de liste) ; message « non rejouable » pour une ligne sans corps rejouable |
| E6  | /api/admin/notifications (super-admin) sans tenantId                                    | FAIL puis corrigé : 400 « Tenant ID requis. » (COM-02) ; 200 après correctif, total 2 074 toutes agences          |
| E7  | Détail plateforme, filtre tenantId                                                      | PASS                                                                                                              |
| E8  | Admin d'agence sur la route plateforme                                                  | PASS (403 PLATFORM_TENANTS_VIEW)                                                                                  |

## F. Permissions

| Rôle                                                                                                                   | Résultat                                               |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Admin agence : tout                                                                                                    | PASS                                                   |
| TENANT_AGENT (agent@agence-mali.com) : lit e-mail et WhatsApp (200), PATCH e-mail 403, PATCH WhatsApp 200, journal 403 | PASS selon le code ; note d'incohérence (hypothèse H1) |
| STOREKEEPER / ACCOUNTANT (Promoteur) : lecture e-mail 200, tout le reste 403                                           | PASS                                                   |
| Locataire (portail) sur la route agence                                                                                | PASS (403 accès tenant)                                |
| Sans session                                                                                                           | PASS (401)                                             |

## G. Isolation entre agences

| Étape                                                                      | Résultat                               |
| -------------------------------------------------------------------------- | -------------------------------------- |
| Liste e-mail/WhatsApp/journal d'une autre agence                           | PASS (403 « pas d'accès à ce tenant ») |
| Id de notification d'une autre agence sur sa propre URL (détail et resend) | PASS (404)                             |
| tenantId inexistant                                                        | PASS (403)                             |

## H. Transverse

| Étape                         | Résultat                                                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Console / réseau              | Seules erreurs : ERR_CONNECTION_REFUSED pendant les redémarrages de l'API par les autres lots ; Drawer `width` déprécié et `useForm` non connecté (antd, hors module)                                                               |
| RTL / arabe en navigateur     | NON TESTÉ : le profil de navigateur et la session sont partagés avec 5 autres lots ; changer de langue/compte les aurait cassés. Contrôle statique : aucune marge physique (ml-, marginLeft...) dans pages/components communication |
| FR/EN/AR du rendu des e-mails | NON TESTÉ (voir COM-09)                                                                                                                                                                                                             |
