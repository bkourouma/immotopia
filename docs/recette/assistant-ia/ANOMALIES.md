# Anomalies : Assistant IA et crédits IA

## IA-01 Crédits IA (spec 028) non implémentés

- Gravité : majeur (écart de périmètre, pas un défaut de code)
- Reproduire : GET /api/tenants/:id/ai/credits ou /api/admin/ai-billing/usage -> 404 ; aucun modèle AiCredit dans schema.prisma ; `GET /ai/status` sans `credits`.
- Constaté : seuls existent le mesurage fournisseur (assistantProviderUsage, /platform/ai-settings/usage) et les limiteurs de débit.
- Attendu (spec 028) : solde, décompte, 402 AI_CREDITS_EXHAUSTED, recharges, packs, plafonds.
- Cause : spec 028 « spécification seule » (décision du 29/09/2026).
- Statut : restante (chantier de plusieurs lots, hors correction de recette).

## IA-02 Historique : cartes de résultats non rejouées

- Gravité : mineur, à confirmer (peut être voulu)
- Reproduire : conversation « bail Kouassi », GET /ai/conversations/:id -> `result: []` ; seuls les artefacts sont conservés.
- Confirmé à l'écran (16/12) : après rechargement de ?c=<id>, la question et la réponse texte reviennent, le bouton « Ouvrir : Prix des biens » (artefact) aussi, mais les 10 cartes de biens ont disparu.
- Cause : voulu par la conception. `PersistedResult` (packages/api/src/lib/ai/conversations.ts:38) ne conserve que les événements `artifact` et `prepared_alert` ; les événements `property_results` / `lease_results` ne sont pas stockés (données volatiles, pas de copie de données métier dans l'historique), et le front (apps/web/src/hooks/useCopilotChat.ts:205-221) ne rejoue que ces deux types.
- Statut : restante, non corrigée volontairement (choisir de stocker les cartes est une décision produit : option prudente = ne rien stocker). Option : persister un instantané (id + libellé) des cartes, ou les recharger à l'ouverture.

## IA-03 Observation (faux fournisseur)

- « Combien de baux actifs ? » : le faux fournisseur annonce 10 baux (plafond d'affichage) alors que l'outil renvoie `total` 40. Limite du faux fournisseur ; non corrigée.

## IA-04 Historique : le document généré n'est plus proposé au téléchargement

- Gravité : mineur
- Reproduire : « Prépare le relevé de compte du bail BAIL-2026-0054 du 2026-09-01 au 2026-11-30 », Confirmer et générer (RLV-202612-0037, bouton Télécharger), puis recharger ?c=<id>.
- Constaté : la conversation restaurée affiche seulement « Je vous propose le relevé ... », sans la carte de proposition ni la carte du document généré ; le document reste dans le module Documents.
- Attendu : retrouver le lien de téléchargement depuis la conversation.
- Cause : les cartes de proposition/exécution ne sont pas persistées (même mécanisme que IA-02, packages/api/src/lib/ai/conversations.ts:38).
- Statut : restante (nécessite un nouveau type de résultat persisté, décision produit).

## IA-05 Supprimer une autre conversation referme la conversation ouverte

- Gravité : mineur
- Reproduire : ouvrir la conversation A, menu « ... » de la conversation B, Supprimer, confirmer.
- Constaté : l'URL perd ?c= et l'écran revient à l'état vide alors que A n'est pas supprimée.
- Attendu : A reste affichée.
- Cause : apps/web/src/components/copilot/ConversationHistory.tsx (onOk de la modale de suppression) appelait `onSelect(null)` sans condition.
- Statut : corrigée (`if (remove.id === activeId) onSelect(null)`), test `ne referme pas la conversation ouverte quand on en supprime une autre`.

## IA-06 Renommer : la touche Entrée ne valide pas

- Gravité : cosmétique (ergonomie)
- Reproduire : Renommer, saisir un titre, appuyer sur Entrée : rien n'est enregistré, la modale reste ouverte.
- Cause : champ `Input` sans `onPressEnter` (ConversationHistory.tsx).
- Statut : corrigée (`submitRename` partagée entre le bouton et Entrée), test `valide le renommage avec la touche Entrée`.

## IA-07 RTL : compteur de caractères lu à l'envers

- Gravité : cosmétique
- Reproduire : langue arabe, zone de saisie : le compteur s'affiche « 4000 / 0 » au lieu de « 0 / 4000 ».
- Cause : texte « n / max » rendu dans un contexte RTL (apps/web/src/components/copilot/CopilotComposer.tsx:216-222).
- Statut : corrigée (`dir="ltr"` sur le compteur), non revérifiée visuellement en arabe après correctif (HMR ; EN vérifié : attribut dir=ltr présent).

## Observations non corrigées

- Étiquettes de l'axe X du graphique « Prix des biens » qui se chevauchent dans le panneau à 800 px (cosmétique).
- Avertissements de dépréciation antd dans la console (Select suffixIcon, Drawer width, Alert message) : dette de bibliothèque, non propre à l'assistant.
- Un bien de recette (PROP-20261216-3222-0014) référence une image absente du disque (404, ERR_BLOCKED_BY_ORB) : donnée de recette d'un autre lot.
- Le faux fournisseur ne déclenche aucun outil pour « échéances non soldées de novembre » ni pour « combien de biens occupés » (réponse = liste de biens).

## Piège d'environnement

- Tout fichier .ts créé sous packages/api/src redémarre l'API pour tous les lots : placer les scripts jetables hors de src.
