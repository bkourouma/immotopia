# Anomalies - Notifications et messagerie internes

## MSG-01 - Sens du texte d'un message arabe en interface française (cosmétique) - CORRIGÉE

- Reproduire : envoyer « مرحبا ! » seul dans une conversation en interface FR.
- Constaté : bulle en direction LTR héritée de la page : ponctuation et alignement à contresens pour un message arabe.
- Attendu : direction déduite du contenu (dir="auto").
- Cause : apps/web/src/components/messaging/MessageThread.tsx:65 (aucun attribut dir sur le corps utilisateur).
- Correctif : `dir="auto"` sur le corps du message. Vérifié dans le DOM (3 éléments dir=auto).

## NOT-01 - Accord « 1 non lues » (cosmétique) - RESTANTE

- aria-label de la cloche et de l'icône Messagerie : « Notifications (1 non lues) ».
- Cause : apps/web/src/components/notifications/NotificationBell.tsx:120 et HeaderActions.tsx:66 : un seul texte pour tous les nombres.
- Piste : clé de pluriel dans les catalogues (interdits de modification dans ce lot) ; à traiter avec le lot i18n.

## NOT-02 - Annuaire : homonyme équipe / client (mineur, donnée) - RESTANTE

- « Nadège Tapé » apparaît deux fois (Équipe et Client) dans la recherche de nouvelle conversation ; l'étiquette suffit à les distinguer. Pas de correctif.

## Écarts au périmètre de la spec 011 (non livrés, non corrigés : fonctionnalités entières)

Décision prudente : ne rien construire, signaler. Le wiki (lignes 817-829) et le code décrivent le périmètre livré, plus restreint que spec.md :

- Notifications : statut ARCHIVED, priorité visuelle, archivage et suppression, filtres par type, actions groupées, expiration/purge, préférences utilisateur par type et canal.
- Messagerie : pièces jointes (types/taille), accusés de lecture par message, archivage de conversation, suppression de message.
- Temps réel : polling 30 s (conforme à l'hypothèse de la spec).
  Le quickstart.md et le GUIDE_UTILISATEUR.md décrivent des routes et écrans absents (PATCH .../read, /stats, /mark-all-read, onglets Archivées) : à réécrire ou à marquer obsolètes.
