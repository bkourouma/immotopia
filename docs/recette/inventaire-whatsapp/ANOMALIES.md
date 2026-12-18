# Anomalies - Inventaire WhatsApp (spec 041)

Recette du 16/12/2026. Bilan : le cycle du bot, les droits, l'isolation et les quotas sont conformes à la spec. Les anomalies relevées sont toutes dans l'interface web (aucune dans le moteur, le webhook ni les routes). Quatre corrigées, deux cosmétiques restantes (hors territoire ou sans enjeu).

## WA-01 - Simulateur : le fil ne défile pas vers le dernier message

- Gravité : mineur (le simulateur est l'outil de recette, la réponse du bot semblait absente)
- Reproduire : onglet Simulateur, envoyer « AIDE » ou une photo. Le fil (zone de 420 px) reste en haut sur les plus anciens messages ; la réponse du bot, arrivée en bas, est invisible tant qu'on ne défile pas à la main.
- Constaté : scrollTop = 0 après envoi, avec une conversation longue. Attendu : le fil descend au dernier message.
- Cause racine : `apps/web/src/components/finance/stock/whatsapp/WhatsappSimulator.tsx` (zone `maxHeight: 420, overflowY: auto`) sans aucun défilement automatique.
- Statut : corrigée. Correctif : référence sur la zone et `scrollTop = scrollHeight` à chaque nouveau dernier message. Vérifié au navigateur (haut + hauteur visible = hauteur totale après envoi).

## WA-02 - Simulateur : expéditeur vide et saisie désactivée sur lien direct

- Gravité : majeur pour la recette (simulateur inutilisable tant qu'on ne choisit pas l'expéditeur à la main), mineur en usage courant
- Reproduire : ouvrir directement `/finance/stock/whatsapp?onglet=simulateur` (lien direct, favori, lien d'aide).
- Constaté : le champ « Expéditeur » est vide ; « Écrire un message », « Envoyer » et « Envoyer une photo » sont désactivés. Attendu : la première inscription non révoquée est choisie d'office.
- Cause racine : `WhatsappSimulator.tsx` : `useState(ordered[0]?.id)` n'est évalué qu'au premier rendu, avant l'arrivée de `registrations.data` (la page passe `registrations.data ?? []`).
- Statut : corrigée. Correctif : effet qui pose le premier expéditeur dès que la liste arrive si aucun n'est choisi. Vérifié au navigateur (saisie active en lien direct).

## WA-03 - Fil d'Ariane : segments `whatsapp` et `comptages-terrain` en français quelle que soit la langue

- Gravité : mineur
- Reproduire : passer l'application en arabe, ouvrir /finance/stock/whatsapp ou /finance/stock/comptages-terrain.
- Constaté : fil d'Ariane « Whatsapp » et « Comptages terrain » (retombée sur le segment d'URL), le reste en arabe. Attendu : « واتساب » et « الجرد الميداني ».
- Cause racine : `apps/web/src/navigation/route-labels.ts` n'avait pas les segments du lot 041. Fichier partagé (navigation) hors du territoire strict, correctif minimal de 2 lignes avec des clés déjà présentes dans les catalogues (« Comptages terrain », « WhatsApp »).
- Statut : corrigée. Vérifié en arabe : « المالية / المخزون / واتساب » ; test de navigation relancé (48 PASS).

## WA-04 - « Modifier les chantiers » : message de refus affichant un UUID

- Gravité : mineur
- Reproduire : une inscription porte un chantier qui est ensuite clos ; ouvrir « Modifier les chantiers » et enregistrer sans rien changer.
- Constaté : « Chantiers non éligibles : 8628b1dd-a944-48f4-aed7-f6f2857104cb ». Attendu : le nom du chantier.
- Cause racine : `RegistrationDialogs.tsx` : `refusedSiteNames(data, chantiers.data)` cherche le nom dans la liste des chantiers ÉLIGIBLES, qui ne contient justement plus le chantier clos.
- Statut : corrigée. Correctif : la recherche inclut aussi les chantiers de l'inscription. Test ajouté dans `stock-whatsapp.test.tsx` (« nomme le chantier refusé même s'il n'est plus dans la liste des chantiers éligibles »). Vérifié au navigateur : « Chantiers non éligibles : RECETTE-WA Chantier 3 ».

## WA-05 - Carte « Passerelle » : badge « Mode recette » tronqué

- Gravité : cosmétique
- Constaté : en transport `log`, le libellé « Mode recette : aucun message n'est envoyé, utilisez le simulateur » est coupé à droite du badge (`white-space: nowrap` d'antd). Visible seulement en recette ; en production (`meta`) le libellé est court.
- Cause racine : `WhatsappOverviewCards.tsx` utilise `StatusTag` (`components/primitives/StatusTag.tsx`, composant partagé sans prop de style).
- Statut : restante (hors territoire, sans enjeu métier). Piste : autoriser le retour à la ligne dans `StatusTag`, ou afficher ce libellé long dans un `Alert`.

## WA-06 - Avertissements antd dans la console

- Gravité : cosmétique
- Constaté : `Drawer width is deprecated` (tiroir de preuve et conversations), `Space direction is deprecated`, `List is deprecated`. Communs à l'application (déprécations antd 6), pas propres au lot.
- Statut : restante, à traiter dans une passe globale de migration antd.

## Observations sans anomalie (comportements conformes mais à connaître)

- O1. « 5 sacs de plus » est lu comme 5 (le texte après le nombre est une unité libre, non contrôlée contre l'unité de l'article) : conforme à W4-R7, mais un chef peut croire ajouter 5 au lieu de fixer 5. Voir H2.
- O2. Le simulateur d'un numéro libre ne garde son fil qu'en mémoire du processus : un redémarrage de l'API le vide (conçu, W7).
- O3. Aucune inscription ne peut valider un comptage : la validation (STOCK_COUNT_VALIDATE) reste à l'administrateur ; le magasinier reçoit 403 (règle du lot 040).
- O4. L'API partagée (8830) redémarre à chaque modification de fichier par un autre lot : mon instance de recette (8831) est lancée sans surveillance de fichiers pour rester stable.

## Hypothèses métier

- H1. Agence sans l'option EXT_INVENTAIRE_WHATSAPP : en `warn` (cas de la recette) quota de secours ; en `enforce` les écrans restent ouverts à l'administrateur (quota 0, « Option non souscrite. Le bot refuse les photos ») et seul le bot refuse (M06b). La demande « route et menu refusés » n'est pas dans la spec (W11-R4) : appliqué l'option la plus prudente, ne rien changer. Option alternative : refuser les routes `/finance/stock/whatsapp/*` par `featureGate` ; fichiers `routes/finance-stock-whatsapp-routes.ts` et `lib/stock-whatsapp/quota.ts`.
- H2. Unité libre après la quantité corrigée (« 5 sacs de plus » = 5) : conservé tel que spécifié ; option : refuser les textes contenant plus d'un mot, `lib/stock-whatsapp/engine/commands.ts:60`.
