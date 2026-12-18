# Recette Newsletter / Mailing (spec 012)

Agence « Pack Agence 3 ans » (e5c77e8c-2c0b-4704-8725-7e8d22fe3222), admin agence-3ans@packs.immotopia.test.
Date : 16/12/2026. Base jetable `immotopia_recette_modules`. E-mail neutralise : les envois finissent FAILED (ECONNRESET), attendu.
Donnees creees : prefixe `RECETTE-NEWSLETTER`. Methode : API (curl, cookie jar propre) + navigateur (ecrans, pages publiques FR/EN/AR).
Pour les etapes d'envoi reussi (desinscription, pixel), un destinataire `SENT` a ete insere par script Prisma (SMTP indisponible) : consigne PASS (fixture).

Legende : PASS / FAIL (corrige : voir ANOMALIES.md) / NT (non teste, raison).

## 1. Listes

| #    | Etape                                                              | Attendu                                   | Resultat                                                                    |
| ---- | ------------------------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------- |
| 1.1  | POST liste MANUAL, nom avec accents/arabe/em-dash                  | 201, jeton public `lst_...`               | PASS 201                                                                    |
| 1.2  | Meme nom (doublon)                                                 | 409                                       | PASS                                                                        |
| 1.3  | Nom vide / 151 car. / type invalide                                | 400 VALIDATION_ERROR par champ            | PASS                                                                        |
| 1.4  | Nom `<script>alert(1)</script>...`                                 | accepte, affiche en texte inerte          | PASS (liste UI : texte litteral, pas d'execution)                           |
| 1.5  | PATCH renommer + doubleOptIn false ; renommer vers un nom existant | 200 ; 409                                 | PASS                                                                        |
| 1.6  | Liste derivee : ajout manuel / import / from-contacts              | 400                                       | PASS                                                                        |
| 1.7  | Liste derivee : abonnes (recherche) / export                       | destinataires resolus, `DESTINATAIRE`     | PASS                                                                        |
| 1.8  | Liste 101 abonnes : limit=100 page 2, limit=1000, statuts CSV      | pagination correcte, limit plafonne a 100 | PASS                                                                        |
| 1.9  | Recherche `%` (joker LIKE)                                         | echappe, 0 resultat                       | PASS                                                                        |
| 1.10 | Supprimer une liste ayant une campagne planifiee                   | refus                                     | FAIL -> NL-07 corrige (409)                                                 |
| 1.11 | Supprimer une liste (campagnes envoyees)                           | suppression + avertissement sur l'effet   | FAIL -> NL-07 (message de confirmation completee)                           |
| 1.12 | Archivage / duplication de liste                                   | -                                         | NT : fonction absente du produit                                            |
| 1.13 | UI : ouvrir une liste quand l'API est indisponible                 | message d'erreur lisible                  | PASS partiel : toast d'erreur + tableau « Aucun abonne » (cf. NL-10 mineur) |

## 2. Abonnes et CSV

| #    | Etape                                                | Attendu                                                                             | Resultat                       |
| ---- | ---------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------ |
| 2.1  | Ajout manuel (accents, arabe)                        | 201 ACTIVE ; jeton de confirmation non expose                                       | PASS (apres NL-06)             |
| 2.2  | Doublon (casse differente)                           | 409                                                                                 | PASS                           |
| 2.3  | E-mail invalide / vide / `a@b` / absent              | 400                                                                                 | PASS                           |
| 2.4  | Nom `<img onerror>`                                  | stocke, jamais interprete (apercu en iframe sandbox, variables echappees a l'envoi) | PASS                           |
| 2.5  | Import CSV : lignes valides, doublon, invalide, vide | accepted/rejected/duplicateCount/errors                                             | PASS                           |
| 2.6  | Import CSV : nom entre guillemets avec virgule       | « Dupont, Marie » conserve                                                          | FAIL -> NL-01 corrige          |
| 2.7  | Import CSV Excel FR (BOM + `;` + CRLF)               | colonnes reconnues, `;` jamais dans l'adresse                                       | FAIL -> NL-01 corrige          |
| 2.8  | Import sans fichier                                  | 400                                                                                 | PASS                           |
| 2.9  | Export CSV                                           | en-tete, accents/arabe, BOM                                                         | PASS                           |
| 2.10 | Liste admin des abonnes en attente                   | pas de `confirmationToken`                                                          | FAIL -> NL-06 corrige          |
| 2.11 | Import > 5 000 lignes                                | 400                                                                                 | NT (couvert par test existant) |

## 3. Modeles

| #   | Etape                                                                      | Attendu                         | Resultat                            |
| --- | -------------------------------------------------------------------------- | ------------------------------- | ----------------------------------- |
| 3.1 | Creation modele avec `<script>`, `<img onerror>`, `javascript:`, `onclick` | assaini, `{{contenu}}` conserve | PASS                                |
| 3.2 | Doublon de nom / nom vide                                                  | 409 / 400                       | PASS                                |
| 3.3 | Modification (nom)                                                         | 200                             | PASS                                |
| 3.4 | Suppression d'un modele utilise par une campagne planifiee                 | 400                             | PASS                                |
| 3.5 | Duplication de modele ; variables listees dans l'editeur                   | -                               | NT : duplication absente du produit |

## 4. Campagnes

| #    | Etape                                                            | Attendu                                                   | Resultat                                                                                                               |
| ---- | ---------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 4.1  | Creation brouillon ; script/iframe/img/javascript: dans le corps | assaini ; accents/arabe conserves                         | PASS                                                                                                                   |
| 4.2  | Sans objet / sans liste / liste inexistante                      | 400 / 400 / 404                                           | PASS                                                                                                                   |
| 4.3  | Apercu                                                           | variables d'exemple, lien de desinscription               | PASS                                                                                                                   |
| 4.4  | Envoi sans `{{lien_desinscription}}`                             | 400                                                       | PASS                                                                                                                   |
| 4.5  | Envoi (SMTP coupe)                                               | statut FAILED, motif par destinataire, pas de faux succes | PASS (200 + status FAILED)                                                                                             |
| 4.6  | Adresse invalide (`bom1@...;bom`)                                | FAILED INVALID_RECIPIENT                                  | PASS                                                                                                                   |
| 4.7  | Renvoi / modification d'une campagne envoyee                     | 400                                                       | PASS                                                                                                                   |
| 4.8  | Planification passee / date invalide / absente                   | 400                                                       | PASS                                                                                                                   |
| 4.9  | Planification future puis annulation ; re-annulation             | SCHEDULED -> CANCELLED ; 400                              | PASS                                                                                                                   |
| 4.10 | Job de planification (date +70 s)                                | campagne traitee a l'echeance                             | PASS (FAILED, SMTP coupe) ; verrou `job_locks` orphelin apres redemarrages (artefact d'environnement, expire en 5 min) |
| 4.11 | Statistiques : desinscrits                                       | compteur reel                                             | FAIL -> NL-04 corrige                                                                                                  |
| 4.12 | Statistiques d'une campagne en echec dans la liste               | echecs visibles                                           | FAIL -> NL-05 corrige                                                                                                  |
| 4.13 | Journal d'envoi par destinataire dans l'ecran                    | consultable                                               | FAIL -> NL-03 corrige (modale « Journal d'envoi »)                                                                     |
| 4.14 | Jetons de desinscription/ouverture dans `/recipients`            | non exposes                                               | FAIL -> NL-06 corrige                                                                                                  |
| 4.15 | Recherche, filtre statut, pagination (17 campagnes)              | OK                                                        | PASS                                                                                                                   |
| 4.16 | Segmentation d'une liste, expediteur personnalisable             | -                                                         | NT : absents du produit (liste entiere ; expediteur = EMAIL_FROM)                                                      |
| 4.17 | Pied de page avec lien de desinscription obligatoire             | verifie a l'envoi (4.4)                                   | PASS                                                                                                                   |
| 4.18 | Quotas d'abonnement                                              | -                                                         | NT : SUBSCRIPTION_ENFORCEMENT=warn                                                                                     |

## 5. Parcours public

| #    | Etape                                                                      | Attendu                                                      | Resultat                                                     |
| ---- | -------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| 5.1  | Inscription (page /newsletter/subscribe?token=)                            | message neutre, abonne PENDING + jeton en base               | PASS                                                         |
| 5.2  | Meme adresse deux fois / adresse existante                                 | meme reponse (pas d'oracle)                                  | PASS                                                         |
| 5.3  | Nom avec `<b>`                                                             | 400                                                          | PASS                                                         |
| 5.4  | E-mail invalide / jeton liste invalide / sans jeton                        | 400                                                          | PASS                                                         |
| 5.5  | Confirmation (jeton lu en base)                                            | ACTIVE                                                       | PASS                                                         |
| 5.6  | Deuxieme clic / antivirus qui precharge le lien (React StrictMode : 2 GET) | « deja inscrit », pas d'erreur                               | FAIL -> NL-02 corrige                                        |
| 5.7  | Jeton expire puis reinscription                                            | nouveau jeton + e-mail                                       | FAIL -> NL-08 corrige                                        |
| 5.8  | Jeton invalide / absent (confirm, unsubscribe)                             | 400 messages clairs                                          | PASS                                                         |
| 5.9  | Desinscription (page + bouton), repetee                                    | succes idempotent ; statut UNSUBSCRIBED ; compteurs de liste | PASS                                                         |
| 5.10 | Pixel d'ouverture (jeton valide / invalide)                                | GIF 200 ; openedAt                                           | PASS                                                         |
| 5.11 | Limite 10 req/min publique                                                 | 429 avec message traduit                                     | FAIL -> NL-09 corrige                                        |
| 5.12 | Pages publiques FR/EN/AR + RTL                                             | textes traduits, dir=rtl                                     | PASS apres NL-09b (bouton d'inscription non traduit corrige) |

## 6. Permissions et isolation

| #   | Etape                                                                                                                                                                          | Attendu                  | Resultat                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ | ------------------------------------------------------- |
| 6.1 | Sans connexion                                                                                                                                                                 | 401                      | PASS                                                    |
| 6.2 | Agent (TENANT_AGENT, agence Mali) dans son agence                                                                                                                              | 200 (COMMUNICATION_VIEW) | PASS (ecriture identique a la lecture : cf. hypotheses) |
| 6.3 | Agent Mali sur l'agence Pack 3 ans                                                                                                                                             | 403                      | PASS                                                    |
| 6.4 | STOREKEEPER promoteur : lecture et ecriture                                                                                                                                    | 403                      | PASS                                                    |
| 6.5 | Admin Mali avec ids d'une autre agence (liste, abonnes, export, campagne, apercu, destinataires, envoi, modele, suppression, abonne, creation de campagne sur liste etrangere) | 404 / 403                | PASS (12 appels)                                        |
| 6.6 | Inscription publique ne revele pas l'agence                                                                                                                                    | message neutre           | PASS                                                    |

## 7. Interface, langues, console

| #   | Etape                                     | Attendu                                                       | Resultat                                                                                                |
| --- | ----------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 7.1 | Ecrans listes / campagnes / modeles en FR | rendus, aucun 4xx/5xx hors indisponibilite passagere de l'API | PASS                                                                                                    |
| 7.2 | Apercu de campagne                        | iframe sandbox                                                | PASS (code)                                                                                             |
| 7.3 | Interface connectee EN/AR                 | -                                                             | NT : la langue est imposee par la preference serveur de l'utilisateur partage entre lots (non modifiee) |
| 7.4 | Console                                   | pas d'erreur applicative                                      | PASS : seuls avertissements antd deprecies (preexistants)                                               |
