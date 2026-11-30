# Jeu de données du tournage — Matinales de l'Immobilier Digital (10/12/2026)

Données fictives pour filmer 12 vidéos démo (gestion locative + syndic) sur
l'instance de démo figée (`api-demo` 8800 / `web-demo` 3300, base dédiée).
Les captures d'écran sont réelles : chaque écran cité ci-dessous doit
s'afficher rempli, cohérent et sans erreur.

Point d'entrée : `prisma/seeds/seed-demo-tournage.ts`
(script npm `db:seed:demo-tournage` dans `packages/api/package.json`).

## Principes

- **Agence dédiée**, identifiant fixe : `TENANT_ID = '7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b01'`,
  nom « Horizon Immobilier », Abidjan, devise FCFA, langue fr.
  Abonnement actif avec les packs nécessaires à la gestion locative et au
  syndic, y compris l'option AG en direct / visio et les quotas de
  signatures suffisants (voir `src/lib/subscription/catalog.ts`).
- **Idempotent** : relancer le script remet le jeu de données dans le même état
  (suppression puis recréation des données de cette agence seulement, par
  identifiants fixes ou marqueur `[seed:tournage]`). Ne jamais toucher une
  autre agence.
- **Refuse la production** : réutiliser `assert-not-production.ts`.
- **Aucun envoi sortant** : neutraliser SMTP/SMS/WhatsApp avant tout import de
  service, comme `seed-demo-locative.ts`.
- **Services de l'application d'abord** (`createLease`, `generateInstallments`,
  `allocatePayment`…) quand ils existent ; écriture Prisma directe sinon, en
  respectant les invariants (comptes de lot, quittances, écritures
  équilibrées).
- **Dates** relatives à `TODAY = 2026-12-01` (constante, pas `new Date()`), pour
  que les retards et la grille de suivi soient identiques à chaque passage.
- Montants en FCFA entiers. Noms ivoiriens. E-mails en `@example.ci`,
  téléphones fictifs `+225 07 00 00 00 xx`.
- Comptes de connexion : mots de passe de test écrits en clair dans
  `tournage/README.md` (instance de démo uniquement).

## Personnages et comptes

| Personnage          | Rôle                                                | Compte                                       |
| ------------------- | --------------------------------------------------- | -------------------------------------------- |
| Aïcha Traoré        | Gestionnaire, admin de l'agence                     | `aicha.traore@horizon-immobilier.example.ci` |
| Mme Mariam Koné     | Propriétaire de 3 appartements à Cocody             | portail propriétaire                         |
| M. Serge Kouassi    | Locataire F3 Riviera 3, app. 204                    | portail locataire                            |
| Mme Adjoua Kouassi  | Colocataire solidaire                               | contact                                      |
| M. Ibrahim Diallo   | Copropriétaire lot B12, Les Palmiers                | portail copropriétaire                       |
| Mme Esther Yao      | Présidente du conseil syndical, lots A03 + pouvoirs | portail copropriétaire                       |
| Me Kouamé N'Guessan | Notaire de Mme Koné (accès partagé)                 | contact                                      |

## Partie A — Gestion locative (fichier `tournage/locatif.ts`)

Biens de Mme Koné : « F3 Riviera 3 — app. 204 », « F2 Cocody Danga — app. 12 »,
« F4 Deux-Plateaux — villa 7 ». Plus 3 autres propriétaires et ~8 biens pour
que les listes ne soient pas vides.

1. **Bail à créer pendant le tournage (vidéo 2)** : le bien F3 Riviera 3 doit
   être LIBRE ; contacts M. et Mme Kouassi existants, sans bail. Loyer prévu
   250 000, charges 25 000, dépôt 500 000 (rien à créer, seulement les
   pré-requis). Prévoir aussi UN bail de démonstration déjà signé
   électroniquement (demande de signature terminée, PDF scellé si possible)
   et UNE demande partiellement signée, pour les compteurs de l'écran
   Signatures.
2. **État des lieux (vidéo 3)** : sur un autre bail terminé ou en cours de
   sortie (locataire « M. Yao Koffi », F2 Danga) : EDL d'entrée finalisé et
   signé (salon, cuisine, chambre, salle d'eau), EDL de sortie avec 2
   dégradations (porte de placard cassée, mur taché) et 1 clé manquante, prêt
   pour « Comparer » et « Proposer les retenues » ; dépôt de garantie collecté.
   Photos : images PNG/JPG générées simples si aucune photo réelle (à signaler).
3. **Loyers (vidéo 4)** : ~10 baux actifs. Échéances générées. Décembre 2026
   dû pour la plupart ; un locataire en retard de 18 jours (novembre impayé)
   avec pénalité calculable ; quelques paiements mobile money encaissés et
   affectés avec quittances. Un lien de paiement en ligne actif sur une
   échéance.
4. **Propriétaire (vidéo 5)** : Mme Koné avec 2 baux actifs sur ses biens
   (F4 Deux-Plateaux + un autre), honoraires de gestion 8 %, loyers de novembre
   encaissés (total ~720 000 sur ses biens), relevé de novembre PRÊT À
   GÉNÉRER (ne pas le générer) et un relevé d'octobre déjà généré et reversé.
   Compte portail propriétaire actif. Un accès partagé en lecture seule pour
   Me N'Guessan avec quelques consultations au journal.
5. **Prélèvement (vidéo 6)** : créancier de l'agence configuré ; mandats
   actifs sur ~12 baux (IBAN fictifs valides au contrôle), un mandat en
   attente de signature (M. Kouassi n'a pas encore de bail : prendre un autre
   locataire) ; une remise d'octobre réglée ; la remise de décembre NON
   préparée (préparée en direct). Préparer à côté, dans
   `tournage/fichiers/`, un fichier de retour banque d'exemple (11 réglés,
   1 rejet « provision insuffisante ») correspondant au format accepté par
   l'import, si ce format est déterminable.

## Partie B — Syndic (fichier `tournage/syndic.ts`)

Copropriété « Résidence Les Palmiers », Cocody, 40 lots (bâtiments A et B :
appartements ; parkings ; 2 commerces), total 10 000 tantièmes. Plan
SYSCOHADA chargé. Logo facultatif.

1. **Appels de charges (vidéo 7)** : budget 2026 approuvé et réalisé ;
   budget 2027 de 48 000 000 (gardiennage, électricité parties communes,
   ascenseur, entretien, fonds travaux) au statut BROUILLON (approuvé en
   direct) ; programmation trimestrielle 2026 avec appels T1→T4 émis ;
   recouvrement ~70 % : grille de suivi mensuel avec vert, orange, rouge.
2. **Recouvrement (vidéo 8)** : 8 appels en retard ; pénalités et relances
   historiques sur quelques lots ; un copropriétaire en difficulté sans
   échéancier (créé en direct) ; réglages du paiement déclaré ACTIVÉS avec un
   numéro de réception Orange Money ; une déclaration de M. Diallo (lot B12,
   150 000) EN ATTENTE de vérification avec capture du SMS jointe (image
   générée d'un SMS Orange Money plausible, dans `tournage/fichiers/`) ;
   ~10 appels soldés SANS quittance (pour « Générer les quittances
   manquantes ») et des quittances existantes ailleurs ; une avance sur un
   lot ; un paiement en ligne passé.
3. **AG (vidéo 9)** : AG 2026 passée, close, avec PV ; AG ordinaire du
   15/01/2027 PLANIFIÉE, ordre du jour 4 points, résolutions
   « Approbation des comptes 2026 » (art. 24) et « Rénovation de l'ascenseur,
   18 000 000 FCFA » (art. 25), 3 pouvoirs (dont Mme Yao mandataire de 2 lots),
   convocation non encore envoyée ; comptes portail des copropriétaires
   prévus pour 5 figurants.
4. **Comptabilité (vidéo 10)** : journaux banque/caisse/charges, écritures
   2026 cohérentes avec appels et paiements (balance équilibrée), quelques
   écritures verrouillées ; fonds de roulement et fonds travaux avec soldes et
   mouvements ; incident « Fuite colonne d'eau, bâtiment B » avec prestataire
   et coût 350 000 imputé ; un reversement mobile money vers la banque.
5. **Mandats de prélèvement de lots (fin vidéo 6)** : compte de prélèvement du
   syndicat ; ~10 mandats de lots actifs ; une remise de charges T4 réglée.

## Contrat entre les deux fichiers

```ts
// tournage/common.ts (partie A) exporte :
export const TENANT_ID: string;
export const TODAY: Date; // 2026-12-01
export async function seedTournageCommon(prisma): Promise<{ tenantId: string; managerUserId: string }>;
// tournage/locatif.ts (partie A)
export async function seedTournageLocatif(prisma, ctx: { tenantId: string; managerUserId: string }): Promise<void>;
// tournage/syndic.ts (partie B)
export async function seedTournageSyndic(prisma, ctx: { tenantId: string; managerUserId: string }): Promise<void>;
```

`seed-demo-tournage.ts` (partie A) appelle common → locatif → syndic, puis
affiche un résumé (comptes, compteurs par écran).
