# Scenario de recette - Signature electronique (spec 044)

Agence « Pack Agence 3 ans » (e5c77e8c-...). API http://localhost:8830, web http://localhost:3330. SIGNATURE_PROVIDER=log, SMS desactive.
Donnees prefixees RECETTE-SIG. Methode : API (curl, cookie jar) pour les etapes sans ecran, navigateur pour les ecrans.
Harnais : jeton et code connus poses par un script jetable (le lien et le code ne sont ni journalises ni lisibles en base).
Legende : PASS / FAIL / NT (non teste).

## A. Envoi et contexte

1. Contexte bail / mandat / etat des lieux / mandat de vente : signataires proposes, canSend, smsAvailable=false. PASS (200).
2. Contexte d'un mandat deja signe : 200 canSend=false + motif ; envoi -> 409. PASS.
3. Contexte d'un compromis non brouillon : 400 explicite. PASS.
4. Envoi bail DOCX : 503 « conversion Word non activee » (environnement). PASS (message clair) ; bail PDF : 201, 3 signataires (WhatsApp consenti, e-mail accents/apostrophe/N tilde, sur place). PASS.
5. Envoi mandat de gestion (e-mail + sur place), sequentiel, parallele. PASS.
6. Envoi etat des lieux finalise (2 signataires sur place) / mandat de vente. PASS.
7. Doublon d'envoi pour la meme cible : 409. PASS. Bouton « Envoyer pour signature » desactive dans la fiche bail tant qu'une demande est en cours. PASS.
8. Cas limites signataires : e-mail vide/invalide 400 ; nom 1 caractere 400 ; SMS sans contact CRM 400 ; SMS avec contact : 400 « SMS non disponible sur ce serveur » ; WhatsApp sans consentement 400 ; expiresInDays 31 : 400. PASS.
9. Compromis de vente (prestataire requis) : NT (aucun compromis en brouillon dans l'agence).

## B. Page publique /signer/:token

10. Jeton inconnu / mal forme : 404 uniforme « Lien invalide ou expire ». PASS.
11. Lecture du PDF dans la page (viseur) + lien de telechargement ; en-tetes Cache-Control no-store. PASS.
12. Demande de code (UI « Recevoir le code ») : message d'envoi + decompte renvoi 30 s. PASS.
13. Mauvais code : 400 SIGNATURE_OTP_INVALID, essais restants 4..0 ; verrouillage apres 5 ; message UI « Code incorrect ou expire. Essais restants : 4 ». PASS.
14. Code expire : refuse (invalide ou expire). PASS. Renvoi du code remet les essais a zero. PASS.
15. Signer sans consentement : 400. Nom 1 ou 121 caracteres : 400. PNG invalide : 400. Cle inconnue : 400. Motif > 1000 : 400. PASS.
16. Signature saisie (nom) puis page : statut signataire SIGNED, canSign=false ; jeton reutilise pour signer : 404. PASS.
17. Signature sur place : code refuse (400), mode saisi refuse (400), dessinee acceptee (UI : canevas + case + bouton) ; modale agent dans la fiche bail. PASS.
18. Refus avec motif (accents) : DECLINED ; jeton ensuite 404. PASS.
19. Ordre sequentiel : 2e signataire refuse « pas encore votre tour » (409) pour code et signature ; apres signature du 1er, le 2e recoit un nouveau lien (ancien jeton invalide). PASS.
20. Signature d'une demande annulee / expiree : 404 uniforme. PASS.

## C. Scellement et PDF

21. Derniere signature -> COMPLETED + SEALED, chaine intacte, hash source = SHA-256 du PDF source telecharge, hash scelle = SHA-256 du PDF scelle. PASS.
22. PDF scelle (mandat, bail, etat des lieux) : contenu d'origine conserve, page « Signatures », page « Certificat de signature » (reference, dates UTC, canal, role, mode, empreinte du consentement, noms avec accents/N tilde/apostrophe). PASS. IP tronquee fausse pour IPv6 compressee : voir SIG-01 (corrigee).
23. Bail : signed_at et signature_request_id poses ; mandat de gestion : signed_at pose. PASS.

## D. Liste agence /tenant/:id/signatures

24. Liste, compteurs par statut, clic compteur -> filtre (URL ?status=), tri, pagination 25/page. PASS.
25. Tiroir de detail : type, statut, dates, signataires masques, historique, « Piste de preuve intacte ». PASS. Motif de refus non affiche : SIG-04.
26. Relancer (UI) : evenement REMINDER_SENT ; 2e relance < 10 min : 429. PASS. Relance sequentielle : un seul signataire. PASS.
27. Annuler (liste et fiche bail avec confirmation) : CANCELED, liens 404, relancer/annuler ensuite 409. PASS.
28. Telechargement source/scelle (Content-Disposition, no-store). PASS (le titre perd le tiret long : nom de fichier « couverte Adjame », cosmetique non corrige).

## E. Automatismes

29. Rappel auto J-3 (expiration ramenee a 2 j 20 h, job execute) : REMINDER_AUTO, 2e passage 0 (idempotent). PASS.
30. Expiration auto : EXPIRED, evenement EXPIRED, jeton 404 (notification emetteur : echec SMTP du script jetable, hors application). PASS.
31. Annulation a la revocation du mandat de gestion et a la modification d'un champ imprime du mandat de vente (SOURCE_CHANGED) ; enregistrer une simple note n'annule rien. PASS.
32. Suppression d'un etat des lieux / modification du bail apres envoi / regeneration du contrat : NT.
33. Quota SIGNATURES_MENSUELLES (limite 20 du pack, mode warn) : au plafond -> 409 QUOTA_EXCEEDED (le mode warn n'applique le quota de secours que sans plafond souscrit ; un plafond souscrit reste applique). PASS. Compteur remis a sa valeur reelle apres le test.

## F. Securite

34. Webhook /api/public/signature-provider/yousign : sans signature, signature invalide, mauvais content-type : 401 ; idempotence / signature valide : NT (Yousign non configure).
35. Isolation : agence 6 mois -> demande d'une autre agence 404, fichier 404, liste vide, contexte bail d'une autre agence 404, creation sur bail d'une autre agence 404, annulation 404 ; tenantId etranger 403. PASS. Un jeton public ne donne que son document. PASS.
36. Permissions par role : agent (mandats seulement : liste/compteurs filtres par type, bail 403 en lecture/creation/relance/fichier), comptable (baux et etats des lieux lisibles ; creation/relance 403 ; mandats 403), manager (acces complet). PASS. Role sans aucun droit : NT (aucun compte).

## G. FR / EN / AR

37. Liste en FR/EN/AR : RTL actif en AR (dir=rtl), libelles traduits ; « Relancer » mal traduit : SIG-02. Page publique en AR : textes et dir=rtl OK (titre du document reste en francais, langue de la demande). Page publique EN : NT. Langue remise en FR. PASS.
38. Console : seulement des avertissements de depreciation antd (Space, Drawer, List, Alert) ; reseau sans 4xx/5xx inattendu hors erreurs provoquees. PASS.

## NT recapitulatif

Compromis (prestataire requis), mandat de prelevement et code avant consultation, SMS reel, webhook valide/idempotence, suppression d'un etat des lieux, regeneration du contrat apres envoi, mandat de gestion signature « onglet Mandats » (modale MandateSignatures), role sans droit, page publique EN, signature « document modifie apres envoi » cote public.
