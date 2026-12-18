# Anomalies - Signature electronique (spec 044), recette du 16/12/2026

| Id     | Gravite                     | Statut                                     |
| ------ | --------------------------- | ------------------------------------------ |
| SIG-01 | mineur                      | corrigee                                   |
| SIG-02 | cosmetique                  | restante (catalogues i18n hors territoire) |
| SIG-03 | information (environnement) | non applicable                             |
| SIG-04 | mineur (observation)        | restante                                   |

## SIG-01 - Troncature IPv6 fausse pour une adresse compressee (preuve de signature)

- Reproduire : signer depuis une IPv6 compressee (en local `::1`) puis ouvrir le certificat du PDF scelle.
- Constate : « Adresse IP (tronquee) : 1::/48 » (`::1`) ; `2001:db8::1` donnait `2001:db8:1::/48` (le `1` n'est pas le 3e groupe).
- Attendu : prefixe /48 reel (`::/48`, `2001:db8:0::/48`).
- Cause : `truncateIp` (packages/api/src/lib/signature/evidence.ts) faisait `split(':').filter(Boolean)` et perdait la position des groupes nuls.
- Correctif : developpement du `::` en 8 groupes avant de prendre les 3 premiers (`expandIpv6`). Test ajoute dans `__tests__/unit/signature-core.test.ts` (24/24 PASS).

## SIG-02 - Libelle « Relancer » mal traduit en EN et AR

- Constate : bouton de la liste Signatures = « Re-run » (EN) et « اعادة التشغيل » (AR, « redemarrer »).
- Attendu : « Remind » / « تذكير ».
- Cause : la cle FR « Relancer » est partagee et son entree de catalogue est generique (apps/web/src/i18n/locales/*, interdit de modification pour ce lot).
- Piste : retoucher les entrees en/ar de « Relancer » ou utiliser un texte FR distinct (« Relancer les signataires ») avec traductions.

## SIG-03 - Lien et code introuvables dans le journal (environnement)

- Le brief annonce lien et code dans `.recette-api.log` : faux, par conception (`provider/log.ts` ne journalise que canal et agence ; jeton et code sont hachés en base). Contournement : un script jetable (hors depot) qui pose un jeton connu (hash) et un code connu (HMAC) sur un signataire. Aucun defaut applicatif.
- `DOCX_PDF_CONVERTER=disabled` dans cet environnement : l'envoi d'un bail dont le contrat est un DOCX repond 503 « La conversion des documents Word en PDF n'est pas activee » (message clair). Contournement : un contrat PDF (RECETTE-SIG) insere pour le bail BAIL-2026-0001.

## SIG-04 - Motif de refus absent du tiroir de detail

- Constate : apres un refus avec motif, le tiroir n'affiche que « Signature refusee · <nom> » ; le motif n'est visible nulle part cote agence.
- Attendu (hypothese) : motif visible par l'agence. Non corrige : exige de decider si le motif (texte libre du signataire) entre dans le DTO/evenement.
