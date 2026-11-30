# Jeu de données du tournage — Horizon Immobilier

Données fictives pour les 12 vidéos des Matinales de l'Immobilier Digital
(10/12/2026). Cahier des charges : [SPEC.md](SPEC.md).

## Usage

Sur l'instance de démo uniquement (`api-demo` 8800, base dédiée) :

```bash
npm run db:seed:demo-tournage -w @immotopia/api
```

Prérequis sur la base : migrations appliquées, `npm run db:seed:rbac`,
`npm run db:seed:catalog` (sinon « Offre non commercialisée » à la création de
l'abonnement), et `DIRECT_DEBIT_IBAN_KEY` définie (sinon les mandats de
prélèvement de la location sont ignorés et la partie syndic s'arrête). L'API
qui sert la démo doit tourner avec la **même** clé, faute de quoi les IBAN
sont illisibles à l'écran. Si le `.env` de la démo n'en a pas, la passer en
variable de processus au seed et au serveur (elle l'emporte sur le `.env`) :
sur ce poste, `.claude/worktrees/seed-tournage.cmd` et
`api-demo-tournage.cmd` (configuration `api-demo-tournage` de
`.claude/launch.json`) la lisent dans `tournage-env.cmd`, hors Git. Pour les signatures de contrats, une conversion
DOCX vers PDF (`DOCX_PDF_CONVERTER`) est utile ; sans elle, ce sont des états des
lieux qui sont signés.

Le script refuse la production et toute base non locale. Il est idempotent : il
vide toutes les données de l'agence `7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b01`
(et d'elle seule) puis les recrée. Aucun envoi sortant (SMTP, SMS, WhatsApp,
signature en mode `log`). Dates relatives à 2026-12-01.

## Comptes (mot de passe commun : `Horizon@2026`)

| Compte                                       | Rôle                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| `aicha.traore@horizon-immobilier.example.ci` | Gestionnaire, administratrice                                           |
| `mariam.kone@example.ci`                     | Portail propriétaire de Mme Koné                                        |
| `serge.kouassi@example.ci`                   | Compte prêt : portail locataire actif dès la création du bail en direct |

Portails copropriétaires de la Résidence Les Palmiers (mot de passe commun :
`Palmiers2026!`) : `ibrahim.diallo@example.ci` (B12, P04),
`esther.yao@example.ci` (A03, P01), `mamadou.soro@example.ci` (A08, P02),
`fatoumata.ouattara@example.ci` (A06, P06), `karim.dosso@example.ci` (B01, P07).

Mots de passe valables sur l'instance de démo uniquement.

## Ce que chaque vidéo trouve à l'écran

- **Vidéo 2, bail** : bien « F3 Riviera 3 — app. 204 » LIBRE ; contacts M. et
  Mme Kouassi sans bail. Signatures : 1 EDL signé par les deux parties, des
  demandes complète, partielle et envoyée (contrats ou EDL selon la conversion PDF).
- **Vidéo 3, état des lieux** : bail de M. Yao Koffi (F2 Danga) : EDL d'entrée
  finalisé et signé (4 pièces, 4 photos), EDL de sortie en brouillon avec porte de
  placard cassée, mur taché, une clé manquante, 2 photos, dépôt de garantie collecté.
- **Vidéo 4, loyers** : 17 baux actifs, échéances générées ; décembre dû ;
  M. Soro en retard de 18 jours (novembre, pénalité à calculer en direct) ; Mme
  Cissé en retard avec pénalité calculée ; M. Gbané en paiement partiel avec un
  lien de paiement actif ; quittances de novembre.
- **Vidéo 5, propriétaire** : Mme Koné (3 biens, 2 baux, honoraires 8 %),
  novembre encaissé (720 000 F) ; relevés de juin à octobre générés et reversés,
  novembre NON généré ; portail actif ; accès partagé en lecture seule pour
  Me N'Guessan avec 3 consultations.
- **Vidéo 6, prélèvement** : créancier configuré, 12 mandats actifs, 1 mandat en
  attente de signature (M. Gbané), remises d'octobre et de novembre réglées,
  remise de décembre à préparer en direct. Fichier de retour d'exemple (11
  réglés, 1 rejet) : `fichiers/retour-banque-decembre-2026.csv`.

## Limites

- Illustrations de biens et photos d'états des lieux GÉNÉRÉES (images simples,
  pas de vraies photos).
- Le fichier de retour banque n'est valable que si la remise de décembre est la
  prochaine créée (références `PRL-2026-NNNN-RRR`) ; relancer le seed le régénère.
- La pénalité de M. Soro dépend de la date réelle du serveur (calcul à la volée).
- Le paiement en ligne est en mode simulateur : il faut que le serveur l'autorise.
- Les fichiers d'upload d'une exécution précédente (illustrations des biens)
  ne sont pas supprimés au nettoyage.
