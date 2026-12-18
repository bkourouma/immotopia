# Scénario de recette - Générateur de documents (16/12/2026)

Préconditions : agence « Test - Pack Agence 3 ans » (e5c77e8c-2c0b-4704-8725-7e8d22fe3222), admin agence-3ans@packs.immotopia.test ; API 8830 / web 3330 ; base jetable. Les scripts d'API (login par cookie jar propre) ont servi pour les volumes ; l'interface a été jouée dans le navigateur intégré.
Légende : PASS / FAIL (voir ANOMALIES.md) / NON TESTÉ (raison).

## A. Catalogue (UI)

1. Ouvrir /document-generator : 241 cartes, 12 sections, puces avec compteurs (somme 241). PASS
2. Recherche « resiliation » (sans accent) : 13 résultats, compteurs par catégorie recalculés. PASS
3. Recherche `<b>zz%'"` : état « Aucun résultat » + « Effacer les filtres », pas d'erreur. PASS
4. Filtre par catégorie (puces) : compteurs cohérents avec les sections. PASS (compteurs vérifiés)
5. Rôle sans aucun type (SITE_MANAGER promoteur) : API 200 avec 0 type ; écran « Aucun modèle disponible » : couvert par test vitest, NON TESTÉ dans le navigateur (session partagée, pas de compte dédié).

## B. Assistant (UI, type deposit-refund)

6. Suivant sans bien : « Cette sélection est obligatoire ». PASS
7. Recherche de bien « Bingerville », sélection ; bail filtré par bien (requête `leaseId`/`propertyId`). PASS
8. Étape formulaire : préremplissage (dépôt 310 000, date du jour, lieu) ; Suivant sans champs obligatoires : « Ce champ est obligatoire » x2 (date remise des clés, mode). PASS
9. Saisie date (JJ/MM/AAAA), liste déroulante. PASS
10. Récapitulatif (entités, valeurs, titre 92/200, format PDF/Word). PASS (écart de devise XOF/FCFA : GEN-03)
11. Générer : écran « Document généré », N° DG-2026-0053, Télécharger -> GET download 200. PASS
12. Console : seuls avertissements antd (GEN-09) ; erreurs réseau constatées uniquement pendant les redémarrages de l'API par d'autres lots (ERR_CONNECTION_REFUSED) et un 429 de limitation globale. PASS avec réserve

## C. Validations (API, type deposit-refund)

13. Montant négatif / texte / 1e999, date 30 février, date JJ/MM/AAAA, liste hors options, texte > 500, champ obligatoire blanc, checkbox « true » : 400 avec message par champ. PASS
14. Titre > 200 : 400 ; typeKey absent 400 ; inconnu 404 ; format invalide 400 ; builtin en PDF 400 ; entité inconnue/inexistante/injection : 400 « obligatoire » ; limit=0/1000 : 400 ; page/pageSize invalides : 400. PASS (GEN-08 nit)
15. Champs inconnus ignorés ; HTML/`<script>`/`]]>`/emoji/arabe : 201, DOCX XML valide, texte échappé. PASS (arabe : GEN-04)
16. Montant 99 999 999 999 999 et décimal : 201. PASS

## D. Génération réelle (contenu des fichiers)

17. Échantillon par catégorie, PDF + DOCX (locatif 5, vente 2, gestion 2, travaux 3, administratif 2, financier 3, juridique 2, EDL 2, promotion 2, assurance 2, diagnostics 2, copropriété 4 via l'agence Syndic 6 mois) : en-tête agence, valeurs saisies, numéro, accents corrects, 0 placeholder, 0 undefined/null. PASS
18. Balayage de TOUS les types accessibles en PDF (208 sur 241 avec les données de l'agence) : 201 OK ; seuls écarts = faux positifs de mon script (champs masqués par `showIf`) ; 29 types copropriété non joués dans cette agence (aucune copropriété) -> joués en échantillon dans l'agence Syndic ; intervention-sheet : refus 400 « non liés » attendu (ticket d'un autre bien). PASS
19. Mise en page PDF vérifiée par coordonnées (libellés/valeurs alignés ; l'extraction texte seule donne un faux désalignement). PASS
20. Bail, bail commercial, quittance, relevé (DOCX builtin) : contenu complet, devise XOF/FCFA ; pas de numéro DG (GEN-06). PASS avec réserve

## E. Historique

21. Numérotation : 270 documents, DG-2026-0001 à 0270 consécutifs, sans doublon ; compteur propre à chaque agence (Syndic repart à 0001) ; après annulation du dernier, le suivant prend N+1. PASS (GEN-01 corrigé)
22. Tri : plus récent d'abord. PASS
23. Pagination UI (10/page, page suivante : 0053..0044) et API (25/page, totalPages). PASS
24. Filtre par type : API PASS (rent-receipt = 1, typeKey inconnu = 0) ; interface NON TESTÉ au clic (couvert par vitest).
25. Recherche texte dans l'historique : non prévue par la spec (seuls type et bien). N/A
26. Re-téléchargement : GET download 200, application/pdf|docx, nom DG-AAAA-NNNN.ext, pièce jointe, no-store. PASS
27. Vue mobile (375 px) : cartes, pas de débordement horizontal. PASS

## F. Annulation

28. UI : Annuler -> confirmation « Annuler le document N ? » ; « Conserver » ferme sans effet ; confirmer -> toast, statut « Annulé », ligne grisée, bouton Annuler disparu, Télécharger conservé. PASS
29. API : DELETE 200 {status: VOID, voidedAt} ; second DELETE 200 idempotent (même voidedAt) ; id mal formé ou inconnu : 404. PASS
30. Numéro conservé et jamais réutilisé. PASS
31. Téléchargement d'un document annulé : 200, fichier non marqué. FAIL partiel (GEN-05, conforme à la spec)
32. Motif d'annulation : non prévu. N/A
33. Annulation sans droit `voidPermission` (403) : couvert par test unitaire, NON TESTÉ en réel (aucun agent de l'agence avec GENERATE+VIEW sans VOID ; invitation par e-mail neutralisée).

## G. Permissions et isolation

34. TENANT_AGENT (agence Mali) : catalogue 36 types, perms CRM/PROPERTIES ; type non autorisé : 403. PASS
35. ACCOUNTANT promoteur : 27 types ; STOREKEEPER : 2 types ; SITE_MANAGER : 0 type ; génération d'un type interdit : 403 ; entités `contact` : 403. PASS
36. Compte sans appartenance (visitor) : 403 « pas accès à ce tenant » partout. PASS
37. Isolation : id d'un document de l'agence A sur le chemin de l'agence B : 404 (GET download et DELETE) ; chemin de l'agence A avec le cookie de B : 403. PASS
38. Accès refusé proprement côté UI (StateBlock forbidden sur 403 du catalogue). NON TESTÉ dans le navigateur (couvert par vitest).

## H. FR / EN / AR / RTL

39. Catalogue serveur : 241 types x (libellé, description, étapes, champs) traduits en EN et AR (0 reste de français détecté). PASS
40. UI EN : onglets, en-têtes, statuts (Cancelled/Final), boutons, assistant traduits. PASS ; UI AR : dir=rtl, textes arabes, pagination/dates localisées. PASS
41. Changement de langue à chaud : catalogue resté dans l'ancienne langue. FAIL puis corrigé (GEN-02)
42. Document généré dans la langue choisie : NON SUPPORTÉ (gabarits français uniquement, limite documentée) ; arabe saisi : GEN-04.

## Etat final

Langue du compte rétablie en FR ; onglet fermé. Données de recette : documents DG-2026-0001 à 0270 (agence 3 ans, titres RECETTE-GEN) et 0001-0008 (Syndic 6 mois).

## Balayage 2 (suite de la recette, sans navigateur : API et scripts jetables)

Méthode : scripts Node jetables (hors dépôt) qui, pour chaque type, choisissent des entités liées (bien + bail + locataire du bail, propriétaire, copropriété + copropriétaire, ticket...) via les sélecteurs, préremplissent, complètent les champs visibles (`showIf` compris) avec des valeurs repérables (`RECETTE-GEN`, accents, guillemets, `&`, `<b>`, montants, dates, listes), génèrent en PDF et en DOCX, téléchargent, extraient le texte (PDF : pdftotext + texte logique ActualText ; DOCX : word/document.xml, en-têtes, pieds), contrôlent le XML de chaque DOCX (parseur xmldom), puis comparent. Limiteur global de l'API : générations espacées de 1,1 s, reprise automatique sur 429 (aucun 429 rencontré) et sur redémarrage.
Agences : Pack Agence 3 ans (e5c77e8c-...) pour 212 types ; Pack Syndic 6 mois (493a7516-...) pour les 29 types de copropriété (aucune copropriété dans l'agence 3 ans). Total 241 types.

### I. Balayage complet FR (tableau détaillé : BALAYAGE-2-TABLEAU.md)

43. 241 types joués, PDF et DOCX : 208 types PDF + DOCX, 4 types DOCX seul (bail d'habitation, bail commercial, quittance, relevé de loyer), 29 types copropriété PDF + DOCX = 478 fichiers. Résultat final (après correctifs) : 241/241 ok. PASS
44. Contenu : 0 `{{...}}`, 0 undefined/null/NaN/[object Object], 0 « ? » parasite, en-tête d'agence présent, numéro DG-AAAA-NNNN présent dans le texte, valeurs saisies présentes, XML des 241 DOCX bien formé (0 ko ; 237 PDF et 241 DOCX au total). PASS
45. Écarts signalés par le script, tous expliqués : `building-rules` (contact du gardien imprimé seulement si le thème « Gardiennage » est coché), `lettre-transmission-documents` et `bordereau-envoi` (destinataire libre imprimé seulement sans contact), 4 types DOCX délégués (le titre saisi n'est stocké que dans l'historique). Un champ réellement non imprimé a été trouvé et corrigé (GEN-10).
46. Premier passage (avant correctifs) : 3 défauts réels trouvés, tous corrigés puis rejoués : « ? » à la place de la case à cocher dans `sale-offre-achat` (GEN-11), `numeroMandat` jamais imprimé dans `attestation-mandat` (GEN-10), numéro DG absent des 4 types DOCX délégués (GEN-06).

### J. EN et AR (langue de la requête `Accept-Language` + saisies en anglais ou en arabe)

47. 12 types (10 agence 3 ans dont les 4 DOCX délégués, 2 copropriété) x EN puis AR, PDF et DOCX : tous générés (201), 0 placeholder, numéro DG et agence présents. PASS
48. Gabarits : texte fixe toujours en français quelle que soit la langue de la requête (limite documentée, voir GEN-12 : décision produit). Les libellés d'erreur de l'API suivent bien la langue (ex. « هذه العناصر غير مرتبطة ببعضها. »). PASS (limite)
49. Saisie arabe (« أبيدجان - مرحبا بكم », paragraphes mixtes arabe/français) : PDF avec police Noto Sans Arabic embarquée uniquement quand un texte l'exige, lettres liées, sens droite-gauche, ligne arabe alignée à droite, texte logique conservé (ActualText) ; 0 « ? ». DOCX : `w:bidi` sur le paragraphe arabe, segments `w:rtl`, `w:lang bidi=ar-SA`. PASS (GEN-04 corrigé). Rendu visuel : NON TESTÉ à l'oeil (aucun moteur de rendu PDF disponible sur le poste) ; positions vérifiées par coordonnées (pdf.js) et par le test unitaire.

### K. Correctifs rejoués

50. GEN-07 : `mise-en-demeure-payer-loyers` avec un locataire étranger au bail : prefill 400 « Ces éléments ne sont pas liés entre eux » ; avec le locataire du bail : 200 ; liste `tenantClient?leaseId=` : 1 résultat (le locataire du bail). PASS
51. GEN-08 : `title: ['a']` : 400 « Titre invalide. » ; titre de 250 caractères : 400 « ne doit pas dépasser 200 ». PASS
52. GEN-03 : `prefill` renvoie `currency` (« FCFA » pour un bail en XOF) ; champ montant et récapitulatif utilisent cette devise (tests unitaires web) ; NON TESTÉ dans le navigateur (consigne : sans navigateur).
53. GEN-06 : les 4 DOCX délégués portent « N° DG-2026-NNNN » en tête ; le fichier du RentalDocument d'origine n'est pas modifié (copie). PASS
