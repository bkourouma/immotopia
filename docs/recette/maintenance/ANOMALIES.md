# Anomalies — Module MAINTENANCE / INCIDENTS (recette du 16/12/2026)

Environnement : agence « Test — Pack Agence · 3 ans » (52 tickets après la recette), compte admin de pack.
Gravité : Haute / Moyenne / Basse. État : Corrigée, Restante, Hypothèse.

Le module est globalement solide : 100 % des contrôles d'état (transitions, droits, fichiers, isolation) passent.
Parcours joués : déclaration par l'interface, commentaire, assignation, résolution avec notes, prestataires
(création, doublon, désactivation, suppression), pièces jointes, rôles non autorisés (403), FR/EN/AR.

| Id  | Gravité | Étapes                                                                     | Attendu         | Obtenu                                                                      | État                                                                                                                                                                                                      |
| --- | ------- | -------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Basse   | Créer un prestataire avec le téléphone `abc!!` (formulaire ou API)         | Refus           | Prestataire créé avec un téléphone invalide                                 | Corrigée : `types/maintenance-types.ts` (chiffres, espaces, +, -, ., parenthèses, 6 à 30 caractères, vide accepté) et règle du formulaire `Vendors.tsx`. Test : `maintenance-vendor-phone.test.ts` (9/9). |
| M2  | Basse   | `POST /maintenance/tenant/tickets` avec une catégorie ou priorité inconnue | Message lisible | « Valeurs autorisées: PLUMBING, ELECTRICITY, AC, OTHER » (codes techniques) | Corrigée pour la création et la modification de ticket (libellés français). Non corrigée dans `utils/tenant-portal-validators.ts` (portail locataire, lignes 153 et 159).                                 |

## Restantes / observations

| Id  | Gravité | Constat                                                                                                                                                                                                               | Décision                                                  |
| --- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| M3  | Basse   | Le statut inconnu renvoie « Valeur invalide. Attendu : DECLARED, IN_PROGRESS, … » (message générique du schéma Zod).                                                                                                  | Non traité (erreur de développeur, pas d'écran concerné). |
| M4  | Basse   | Les spécialités des prestataires de démonstration sont des clés techniques (`plumbing`, `water_heater`…) alors que le formulaire demande du texte libre (« Plomberie »).                                              | Défaut des données de démonstration, non traité.          |
| M5  | Info    | Un ticket peut être résolu sans notes de résolution (champ facultatif).                                                                                                                                               | Hypothèse : on garde le facultatif.                       |
| M6  | Info    | Le sélecteur de bien du formulaire de ticket recherche sur l'adresse/référence ; non vérifié sur le titre seul.                                                                                                       | Non traité.                                               |
| M7  | Info    | Portails locataire et propriétaire non rejoués dans le navigateur (comptes `TenantClient` non fournis) ; couverts par les suites `maintenance.tenant-portal-visibility` et `maintenance.attachment-files` existantes. | À rejouer par le lot portails.                            |

## Hypothèses métier

- Résolution sans notes autorisée.
- Un prestataire désactivé ou assigné à un ticket actif ne peut pas être supprimé (règle existante, conservée).
