# Glossaire de traduction français → wolof

> **Relecture par un locuteur natif OBLIGATOIRE avant toute mise en production.**
>
> Ce glossaire a été rédigé par un agent IA, sans locuteur natif. Il fixe des
> choix communs pour que les traducteurs écrivent tous la même chose ; il ne
> garantit pas que ces choix sont bons. « Sûr » veut dire « attesté ou d'usage
> général », jamais « relu ». Hormis le mot « luwe » (louer), aucune source
> publique consultée ne couvre la location ni la copropriété : ces deux domaines
> sont les premiers à faire relire.

Le glossaire s'adresse aux traducteurs (agents ou humains) des quelque
22 000 textes de l'interface. Fonctionnement des catalogues :
[docs/architecture/i18n.md](../architecture/i18n.md).

## 1. Les cinq règles qui priment

1. **Dans le doute, garder le français.** Un terme français exact vaut mieux
   qu'un mot wolof approximatif, surtout pour l'argent, le droit et la
   comptabilité.
2. **Aucun néologisme.** Ne pas fabriquer un mot par dérivation (`-kat`,
   `-ukaay`, `-aay`…) ni traduire un terme technique mot à mot. Si le mot n'est
   ni dans ce glossaire ni d'usage courant, garder le français.
3. **Un terme, une traduction.** Le tableau de la section 7 s'impose, même si
   une autre tournure semble meilleure : la signaler dans le rapport de lot.
4. **Variables, balises et espaces de bord intacts** (section 5). L'outil
   d'import refuse la ligne sinon.
5. **Signaler ses doutes.** Le fichier de réponse n'a pas de colonne pour cela :
   donner la liste des `id` douteux dans le rapport de lot.

## 2. Orthographe

Référence : orthographe officielle du Sénégal en alphabet latin (travaux du
CLAD ; décret n° 2005-992 du 21 octobre 2005 sur l'orthographe et la séparation
des mots en wolof).

### Lettres et sons

| Règle                                        | Écrire                           | Ne pas écrire              |
| -------------------------------------------- | -------------------------------- | -------------------------- |
| Le son « ou » s'écrit `u`                    | `yokku`, `mu`, `bu bees`         | yokkou, mou, bou bess      |
| `j` seul, jamais « dj » ni « di »            | `jaay`, `jënd`, `jox`            | diay, djaay, dieund, diokh |
| `c` seul, jamais « tch » ni « thi »          | `caabi`, `ceeb`                  | tchaabi, thiabi, thieb     |
| `ñ`, jamais « gn »                           | `ñaata`, `ñépp`                  | gnata, gnepp               |
| `ŋ` pour la nasale vélaire                   | `ŋ` (caractère U+014B)           | n simple, η grec           |
| `x`, jamais « kh »                           | `xaalis`, `xool`, `waxtaan`      | khaliss, khol, wakhtane    |
| `g` seul, même devant `e`, `i`, `ë`          | `gis`, `liggéey`, `ngir`         | guiss, ligueey, nguir      |
| `s` toujours simple                          | `bés`, `seet`                    | bess, sset                 |
| `ë` pour la voyelle centrale                 | `kër`, `dëkk`, `bëgg`, `njëg`    | keur, deuk, beugue, ndieg  |
| `é`, `ó` fermés ; `e`, `o` ouverts           | `néeg`, `jéem`, `yónnee`         | neg, diem, yonnee          |
| `à` : seul accent grave du wolof             | `tànn`, `wàll`                   | tann, wall, tánn           |
| `w` et `y`, jamais « ou », « i » ni « ill »  | `waaw`, `way`                    | ouaou, ouaye               |
| Voyelle longue : lettre doublée              | `xaar`, `boor`, `seet`           | khar, bôr, sêt             |
| Voyelle longue accentuée : accent une fois   | `néeg`, `góor`, `téere`          | néég, góór, téére          |
| Consonne géminée : lettre doublée            | `soppi`, `yokk`, `dellu`, `bëgg` | sopi, yok, delu, beug      |
| Pas de gémination de `f`, `h`, `q`, `s`, `x` | `bés`, `jëf`                     | béss, jëff                 |
| Nasale + consonne : `mb`, `nd`, `ng`, `nj`…  | `mbir`, `ndaje`, `ngir`, `njaay` | m'bir, n'daje, n'diaye     |
| La consonne finale garde sa forme sonore     | `jënd`, `fab`, `njëg`            | jënt, fap, njëk            |

La longueur change le sens : `bor` (dette) et `boor` (bord), `set` (propre) et
`seet` (chercher). Une lettre oubliée est une faute de sens, pas de frappe.

Un mot wolof ne contient jamais `è`, `ê`, `ù`, `ç`, `œ`, `v` ni `z` : si l'un
d'eux apparaît, c'est un mot français conservé, ou une faute. Utiliser les
caractères composés (`é` = U+00E9, et non `e` suivi d'un accent combinant).

### Séparation des mots

- L'article suit le nom et s'en détache : `kër gi`, `facture bi`, `facture yi`.
- Le lien `-u` / `-i` se colle au mot wolof complété : `limu facture yi`,
  `xëtu jëfandikukat`.
- Le possessif `-am` se colle : `këram` (sa maison).
- La négation et l'impératif se collent au verbe : `gisuñu`, `amul`, `tànnal`,
  `tànnleen`.
- L'accompli se détache : `am na` (et non « amna »), `denc nañu`.
- Un redoublement prend un trait d'union : `sañ-sañ`, `ayu-bés`.

Ponctuation : comme en français, y compris l'espace avant `:`, `;`, `?`, `!` et
les guillemets « ». Reprendre celle de la source (`…` reste `…`, `*` reste `*`).

## 3. Style

- **Phrases courtes et courantes**, celles d'un guichet et non d'un manuel. Deux
  phrases simples valent mieux qu'une subordonnée.
- **Ton poli mais direct.** Le wolof n'a pas l'équivalent du vouvoiement : « vous »
  devient `nga`, « votre » devient `sa`. « Veuillez » et « merci de » ne se
  traduisent pas : l'impératif suffit.
- **Ne pas recopier l'accord français.** Le pluriel est porté par l'article, pas
  par le nom : `facture bi` / `facture yi` / `ay facture`. Un mot français
  conservé reste donc **au singulier, sans « s »**. Après un nombre en chiffres,
  rien ne change : `3 facture`. Il n'y a pas non plus de genre.
- **Mot français conservé** : orthographe française intacte (`quittance`, jamais
  « kitãs »), article `bi` (pluriel `yi`), indéfini `ab` (pluriel `ay`). Ne pas
  lui coller de suffixe wolof : pas de « factureu » ni de « bailam ».
- **Expression française figée** : la conserver entière (`avis d'échéance bi`,
  `bon de commande yi`), sans en traduire la moitié.
- **Classe nominale incertaine** (`bi`, `gi`, `wi`, `ji`, `mi`…) : tourner la
  phrase sans article plutôt que de deviner.
- **Majuscules** : une seule, au début du libellé, comme en français. Une clé qui
  commence par une minuscule se traduit avec une minuscule.
- **Longueur** : un bouton, un en-tête de colonne ou une entrée de menu doit
  rester aussi court que le français. Sinon, garder le français.
- **Chiffres, dates, montants** : inchangés (chiffres, `FCFA`, `%`). Ne jamais
  écrire un montant en lettres wolof : le système traditionnel compte en `dërëm`
  (5 francs) et prête à confusion.

### Modèles de phrase

Les mots de ces modèles sont presque tous « sûrs » ; les **phrases** sont toutes
**à valider** par le relecteur, en premier, car elles se répètent des milliers de
fois.

| Cas                         | Règle                                                          | Français                            | Wolof                            |
| --------------------------- | -------------------------------------------------------------- | ----------------------------------- | -------------------------------- |
| Bouton                      | Impératif singulier : `-al` après consonne, `-l` après voyelle | Ajouter un chantier                 | Yokkal ab chantier               |
| Bouton                      | idem                                                           | Enregistrer les modifications       | Dencal coppite yi                |
| Bouton, verbe déjà en `-al` | Ne pas redoubler                                               | Annuler / Confirmer                 | Neenal / Dëggal                  |
| Titre de liste              | `Limu … yi`                                                    | Liste des locataires                | Limu locataire yi                |
| Titre de création           | `… bu bees`                                                    | Nouvelle facture                    | Facture bu bees                  |
| Titre possessif             | `Sama … yi`                                                    | Mes factures                        | Sama facture yi                  |
| Liste vide                  | `Amul benn …`                                                  | Aucune facture                      | Amul benn facture                |
| Confirmation (question)     | `Ndax bëgg nga … ?`                                            | Supprimer cette facture ?           | Ndax bëgg nga far facture bii ?  |
| Succès                      | Accompli : `… nañu …`                                          | Paiement enregistré.                | Denc nañu paiement bi.           |
| Échec                       | `Mënuñu …` (on ne peut pas)                                    | Impossible de charger les factures. | Mënuñu wone facture yi.          |
| Objet introuvable           | `Gisuñu …`                                                     | Facture introuvable.                | Gisuñu facture bi.               |
| Erreur générale             | `Am na njuumte`                                                | Une erreur est survenue. Réessayez. | Am na njuumte. Jéemaatal.        |
| Champ obligatoire           | `Faaw nga …`                                                   | Le montant est obligatoire.         | Faaw nga bind montant bi.        |
| Valeur invalide             | `… baaxul`                                                     | Date invalide                       | Date bi baaxul                   |
| Droit manquant              | `Amuloo sañ-sañu …`                                            | Vous n'avez pas accès à ce module.  | Amuloo sañ-sañu ubbi module bii. |
| Attente                     | Impératif                                                      | Chargement…                         | Xaaral…                          |

Message d'erreur : dire ce qui s'est passé, puis ce qu'il faut faire, sans
accuser l'utilisateur. Confirmation : nommer l'action et l'objet. Si la source
précise une conséquence (suppression définitive, pénalité, envoi au client), la
traduction **doit** la conserver. Si elle ne peut pas être dite clairement en
wolof, laisser toute la phrase en français.

## 4. Ce qui ne se traduit jamais

- Noms propres et marques : ImmoTopia, ImmoCopilot, Alliance Consultants,
  WhatsApp, Orange Money, Wave, Moov, PaySecureHub, Excel, noms de villes et de
  personnes.
- Sigles : PDF, FCFA, XOF, TVA, TTC, HT, OHADA, SYSCOHADA, RCCM, NCC, IBAN, SMS,
  CRM, AG, PV, QR.
- Codes, identifiants et formats : `5711x`, `ACTIVE`, `tenantId`,
  `.xlsx`, `JJ/MM/AAAA`, adresses e-mail, URL, chemins de fichiers.
- Mois et jours de la semaine : l'interface les affiche en français (`dayjs-wo.ts`),
  garder les mêmes dans les textes.

Dans ces cas, et chaque fois que le glossaire dit « garder le français » pour le
texte entier, **recopier le texte français à l'identique** dans la réponse. Une
traduction vide est refusée.

## 5. Règles techniques impératives

### Variables

- `{{x}}` et `{x}` se recopient **à l'identique** : même nom, même nombre
  d'accolades. Les deux formes existent dans les sources (`{{montant}}`, `{max}`).
- Une variable peut changer de place dans la phrase. Ne jamais la traduire,
  la renommer ni en ajouter une.
- **Seule exception** : une variable collée à la fin d'un mot français comme
  marque de pluriel s'omet, puisque le wolof n'accorde pas le nom. Elle
  afficherait sinon un « s » parasite.

| Source                         | Wolof                 |                                                |
| ------------------------------ | --------------------- | ---------------------------------------------- |
| `{{nombre}} chantier{{s}}`     | `{{nombre}} chantier` | `{{s}}` omis, `{{nombre}}` conservé            |
| `{{length}} tâcheron{{value}}` | `{{length}} tâcheron` | le suffixe s'appelle souvent `{{value}}`       |
| `Activer {{value}} ?`          | garder `{{value}}`    | précédé d'une espace : ce n'est pas un suffixe |

- Ne rien coller à une variable : ni `-u`, ni `-al`, ni article.
- Le contenu d'une variable arrive souvent en français : la phrase doit rester
  lisible avec un mot français à cet endroit.

### Balises, espaces, sauts de ligne

- Conserver toutes les balises (`<p>`, `<strong>`, `<1>…</1>`), à l'identique et
  en même nombre.
- Conserver les espaces de début et de fin. Exemple :
  `À restituer au locataire : ` (espace finale) →
  `Li ñu war a delloo locataire bi : ` (espace finale aussi).

### Fichiers de lot

L'outil est `scripts/i18n/batches.mjs` ; son en-tête fait foi.

- Lot reçu, par exemple `wo-rental-001.tsv` : `id<TAB>français<TAB>anglais`.
  L'anglais aide à lever une ambiguïté ; on traduit le français.
- Réponse à écrire à côté : `wo-rental-001.out.tsv`, une ligne par texte,
  `id<TAB>traduction`, exactement **deux** colonnes, en UTF-8, sans en-tête ni
  commentaire.
- Le séparateur est une vraie tabulation, pas des espaces.
- Dans la traduction : `\n` pour un saut de ligne, `\t` pour une tabulation, `\r`
  pour un retour chariot, `\\` pour une barre oblique inverse. Tout autre
  échappement est refusé.
- Ne modifier ni l'`id`, ni le lot source, ni `wo.manifest.json`, ni un catalogue.
- Le même `id` avec deux traductions différentes est refusé.
- **Une ligne absente est acceptée** : le texte reste « à traduire » et s'affiche
  en français. C'est la bonne réponse à un doute sérieux, avec l'`id` signalé
  dans le rapport de lot.

Contrôle sans rien écrire, à faire avant de rendre un lot :

```bash
node scripts/i18n/batches.mjs import --lang=wo --dir=<dossier> --dry
```

Un « suffixe omis » est un avertissement normal. Toute ligne « Refus » se corrige.

## 6. Termes juridiques et comptables gardés en français

Ces termes ont un effet de droit ou une définition comptable précise, et aucun
équivalent wolof usuel n'a été trouvé. Ils restent en français **partout** :
libellés, titres, messages, colonnes.

La glose sert uniquement aux infobulles et aux textes d'aide, quand la source
explique le terme. Elle ne remplace jamais le terme. **Toutes les gloses sont à
valider.** Un tiret signale qu'aucune glose fiable n'est proposée.

### Location et gestion

| Terme gardé en français                     | Glose wolof (infobulle)                                      |
| ------------------------------------------- | ------------------------------------------------------------ |
| bail, contrat de bail, bail commercial      | déggoo bi ci diggante propriétaire bi ak locataire bi        |
| avenant                                     | coppite ci bail bi                                           |
| preneur                                     | —                                                            |
| quittance de loyer                          | kayit wi wane ne fey nga loyer bi                            |
| avis d'échéance                             | bataaxal biy fàttali bés bi nga war a fey                    |
| dépôt de garantie, caution                  | xaalis bi ngay dénk propriétaire bi bala ngay dugg ci kër gi |
| garant                                      | ki lay feyal soo mënul a fey                                 |
| charges, charges locatives                  | li ngay fey te bokkul ci loyer bi                            |
| état des lieux                              | xool ni kër gi mel bala ngay dugg walla bala ngay génn       |
| préavis                                     | yëgle bi ngay def bala ngay génn                             |
| résiliation                                 | dakkal bail bi                                               |
| révision, indexation du loyer               | coppite ci loyer bi                                          |
| pénalité de retard                          | —                                                            |
| mise en demeure                             | —                                                            |
| expulsion, commissaire de justice, huissier | —                                                            |
| mandat de gestion                           | sañ-sañ bi propriétaire bi jox agence bi ngir mu yor këram   |
| mandant, mandataire                         | —                                                            |
| reversement                                 | xaalis bi agence bi di delloo propriétaire bi                |
| honoraires, commission                      | li agence bi di jël ci liggéeyam                             |
| pas-de-porte, droit d'entrée                | —                                                            |

### Copropriété

| Terme gardé en français                  | Glose wolof (infobulle)                       |
| ---------------------------------------- | --------------------------------------------- |
| copropriété, copropriétaire              | immeuble bu ay nit bokk moom                  |
| syndic                                   | ki yor copropriété bi                         |
| conseil syndical                         | —                                             |
| règlement de copropriété                 | —                                             |
| lot                                      | sa wàll ci copropriété bi                     |
| tantièmes, quote-part                    | —                                             |
| appel de charges, appel de fonds         | xaalis bi syndic bi di laaj copropriétaire yi |
| fonds de travaux                         | xaalis bi ñu denc ngir liggéey yi             |
| assemblée générale (AG)                  | ndaje copropriétaire yi                       |
| PV d'AG, compte rendu                    | kayit wi ñu bind li ñu dogal ci ndaje mi      |
| quorum, procuration, pouvoir, résolution | —                                             |
| carnet d'entretien                       | —                                             |
| quitus                                   | —                                             |

### Vente, patrimoine, chantier

| Terme gardé en français                             | Glose wolof (infobulle)               |
| --------------------------------------------------- | ------------------------------------- |
| compromis, acte authentique, acte de vente          | —                                     |
| acquéreur, indivision, notaire                      | —                                     |
| titre foncier, attestation villageoise              | —                                     |
| hypothèque, préemption, séquestre                   | —                                     |
| plus-value                                          | —                                     |
| devis                                               | njëgu liggéey bi, bala ñu koy tàmbali |
| ordre de service, situation de travaux, décompte    | —                                     |
| retenue de garantie, réserve, réception des travaux | —                                     |
| bon de commande, bon de livraison, bon de sortie    | —                                     |

### Comptabilité, caisse, fiscalité

| Terme gardé en français                              | Glose wolof (infobulle)         |
| ---------------------------------------------------- | ------------------------------- |
| facture                                              | kayit wi wane li nga war a fey  |
| avoir, note de crédit                                | —                               |
| acompte, avance                                      | xaalis bi ngay jëkk a fey       |
| encaissement, recette                                | xaalis biy dugg                 |
| décaissement, dépense                                | xaalis biy génn                 |
| bon de caisse, arrêté de caisse                      | —                               |
| rapprochement, rapprochement bancaire                | méngale xaalis bi ak li ñu bind |
| exercice, clôture                                    | —                               |
| écriture, débit, crédit, lettrage, imputation        | —                               |
| journal, grand livre, balance, bilan, plan comptable | —                               |
| amortissement, provision, régularisation             | —                               |
| TVA, TTC, HT, retenue à la source, taxe foncière     | —                               |
| virement, chèque, prélèvement                        | —                               |

## 7. Tableau des termes

**Confiance**

- **sûr** : mot attesté dans une source consultée, ou vocabulaire de base. Pour un
  terme gardé en français, « sûr » signifie que ce choix ne fait courir aucun
  risque de contresens.
- **à valider** : sens, forme ou registre incertain. À utiliser tel quel pour rester
  homogène, et à trancher par le relecteur natif.

**Sources** (section 9) : [M] MediaWiki, [F] Firefox, [J] Janga Wolof, [T] article
TALAf. Sans sigle, aucune source consultée n'atteste le terme.

Un verbe est donné sous sa forme simple, suivi de sa forme de bouton :
`seet → Seetal`.

### Actions et boutons

| Français                  | Wolof retenu        | Confiance | Note                                                             |
| ------------------------- | ------------------- | --------- | ---------------------------------------------------------------- |
| enregistrer               | denc → Dencal       | à valider | Mot sûr (garder, ranger) [J] ; M dit « wattu », F dit « aar »    |
| annuler                   | neenal → Neenal     | sûr       | [M, F]. Aussi pour un document : facture bi ñu neenal            |
| supprimer                 | far → Faral         | sûr       | [M]. Effacer pour de bon                                         |
| retirer                   | dindi → Dindil      | sûr       | Enlever d'une liste, sans détruire                               |
| rechercher                | seet → Seetal       | sûr       | [M, J]                                                           |
| ajouter                   | yokk → Yokkal       | sûr       | [M]                                                              |
| créer                     | sos → Sosal         | sûr       | [M]                                                              |
| modifier                  | soppi → Soppil      | sûr       | [M, F]. Nom : coppite (modification)                             |
| télécharger (recevoir)    | yebbi → Yebbil      | à valider | [M] ; F emploie « yeb ». Ne pas confondre avec la ligne suivante |
| téléverser, joindre       | yeb → Yebal         | à valider | [M]. En cas d'ambiguïté, garder le français                      |
| envoyer                   | yónnee → Yónneel    | sûr       | [M, J]                                                           |
| recevoir                  | jot                 | sûr       | « Reçu » (document) reste en français                            |
| voir, consulter, afficher | xool → Xoolal       | sûr       | [M]. « Montrer » se dit wone                                     |
| ouvrir                    | ubbi → Ubbil        | sûr       | [F, J]                                                           |
| fermer                    | tëj → Tëjal         | sûr       | [F, J]. « Clôturer » (exercice, caisse, AG) reste en français    |
| choisir, sélectionner     | tànn → Tànnal       | sûr       | [M]                                                              |
| saisir, écrire            | bind → Bindal       | sûr       | [M]                                                              |
| confirmer                 | dëggal → Dëggal     | sûr       | [M, F]                                                           |
| valider                   | garder le français  | sûr       | Étape de circuit, distincte de « confirmer »                     |
| accepter, approuver       | nangu → Nangul      | sûr       | [J]                                                              |
| refuser, rejeter          | bañ → Bañal         | sûr       | [J]                                                              |
| vérifier                  | saytu → Saytul      | à valider | Contrôler                                                        |
| payer                     | fey → Feyal         | sûr       | [J]. « fey » signifie aussi éteindre                             |
| rembourser, restituer     | delloo → Dellool    | à valider | Forme de l'impératif à confirmer                                 |
| imprimer                  | móol → Móolal       | à valider | [M]                                                              |
| réessayer                 | jéemaat → Jéemaatal | sûr       | jéem (essayer) + -aat (de nouveau)                               |
| patienter, chargement     | xaar → Xaaral       | sûr       | [J]                                                              |
| continuer                 | wéy → Wéyal         | à valider |                                                                  |
| commencer                 | tàmbali → Tàmbalil  | sûr       | [J]                                                              |
| suivant                   | li ci topp          | à valider | M dit « toftal »                                                 |
| précédent                 | li jiitu            | à valider | jiitu (précéder) [T]                                             |
| retour (navigation)       | dellu → Dellul      | sûr       | [J]. Retour de marchandise : voir section 8                      |
| partager                  | séddoo → Séddool    | à valider |                                                                  |
| exporter, importer        | garder le français  | sûr       |                                                                  |
| filtrer, trier            | garder le français  | sûr       |                                                                  |
| archiver, dupliquer       | garder le français  | sûr       |                                                                  |
| activer, désactiver       | garder le français  | sûr       | Effet sur un compte ou un module : pas d'approximation           |

### Compte et interface

| Français                    | Wolof retenu       | Confiance | Note                                                               |
| --------------------------- | ------------------ | --------- | ------------------------------------------------------------------ |
| connexion, se connecter     | dugg → Duggal      | à valider | [M] « Dugg » (entrer). Connexion réseau : garder le français       |
| déconnexion, se déconnecter | génn → Génnal      | à valider | [M] « Génn » (sortir)                                              |
| mot de passe                | garder le français | sûr       | M et F disent « baatujàll », peu connu du public ; voir section 10 |
| utilisateur                 | jëfandikukat       | sûr       | [M, F]                                                             |
| compte (d'utilisateur)      | garder le français | sûr       | M dit « sàq »                                                      |
| droit, autorisation, accès  | sañ-sañ            | sûr       | [M]                                                                |
| rôle, profil                | garder le français | sûr       |                                                                    |
| tableau de bord             | garder le français | sûr       |                                                                    |
| paramètres                  | garder le français | sûr       | F emprunte aussi le mot (« Parameetar »)                           |
| menu, module, portail       | garder le français | sûr       |                                                                    |
| page                        | xët                | sûr       | [M, F]. Classe w : xët wi, xëtu …                                  |
| liste                       | lim → Limu …       | sûr       | [M]                                                                |
| fichier                     | garder le français | sûr       | M dit « dencukaay », F dit « jukki » : pas d'usage établi          |
| document                    | garder le français | sûr       | « kayit » (papier) réservé aux gloses                              |
| photo, image                | nataal             | sûr       | [J]                                                                |
| message                     | garder le français | sûr       | « bataaxal » : voir courrier                                       |
| courrier, lettre            | bataaxal           | sûr       | [M, J]                                                             |
| e-mail, téléphone           | garder le français | sûr       |                                                                    |
| notification, annonce       | yëgle              | à valider | [F]                                                                |
| aide                        | ndimbal            | sûr       | [M, J]                                                             |
| erreur                      | njuumte            | sûr       | [M, J]                                                             |
| attention, avertissement    | artu               | sûr       | [F]                                                                |
| oui / non                   | Waaw / Déedéet     | sûr       | [F]                                                                |
| langue                      | làkk               | à valider | F dit « lammiñ »                                                   |

### Informations générales

| Français          | Wolof retenu       | Confiance | Note                                                            |
| ----------------- | ------------------ | --------- | --------------------------------------------------------------- |
| nom (d'une chose) | tur                | sûr       | [M]. Classe w : tur wi                                          |
| nom de famille    | sant               | sûr       | [J]                                                             |
| prénom            | tur                | sûr       | « Nom et prénom » : tur ak sant                                 |
| adresse           | garder le français | sûr       | M dit « màkkaan »                                               |
| date              | garder le français | sûr       |                                                                 |
| jour              | bés                | sûr       | [J]                                                             |
| semaine           | ayu-bés            | sûr       | [T]                                                             |
| mois              | weer               | sûr       | [J]                                                             |
| année             | at                 | sûr       | [J]                                                             |
| heure             | waxtu              | sûr       |                                                                 |
| aujourd'hui       | tey                | sûr       | [J]                                                             |
| hier / demain     | démb / ëllëg       | sûr       |                                                                 |
| nombre de …       | ñaata              | à valider | Littéralement « combien ». Dans une colonne : garder « Nombre » |
| numéro, référence | garder le français | sûr       |                                                                 |
| motif, raison     | garder le français | sûr       |                                                                 |
| nouveau           | bu bees            | sûr       | [M, J]                                                          |
| ancien            | bu yàgg            | sûr       | [M]                                                             |
| tous, toutes      | yépp               | sûr       | [M]. Pour des personnes : ñépp                                  |
| aucun             | amul benn          | sûr       | [M]                                                             |
| ou / et / pour    | walla / ak / ngir  | sûr       | [M, T]. « ak » relie des noms ; entre deux phrases : te         |

### Statuts

| Français              | Wolof retenu       | Confiance | Note                                                          |
| --------------------- | ------------------ | --------- | ------------------------------------------------------------- |
| payé                  | fey nañu ko        | sûr       | En étiquette courte, garder « Payé »                          |
| impayé (adjectif)     | bu ñu feyul        | à valider | Loyer bu ñu feyul. Nom (« les impayés ») : garder le français |
| en retard             | garder le français | sûr       | « yéex » dit la lenteur, pas l'échéance dépassée              |
| en attente            | mu ngi xaar        | à valider | En étiquette courte, garder le français                       |
| en cours              | garder le français | sûr       |                                                               |
| terminé               | jeex na            | sûr       | [J]                                                           |
| actif, inactif        | garder le français | sûr       |                                                               |
| brouillon             | garder le français | sûr       |                                                               |
| validé, clôturé, émis | garder le français | sûr       | États à effet comptable                                       |
| obligatoire           | faaw               | à valider | [M] « Faaw nga … » ; voir section 3                           |
| facultatif            | soo bëggee         | à valider | Littéralement « si tu veux »                                  |
| invalide, incorrect   | baaxul             | sûr       | [M]                                                           |
| disponible            | am na              | à valider | Article en stock. Bien à louer : garder « disponible »        |

### Immobilier et location

| Français                     | Wolof retenu       | Confiance | Note                                                                     |
| ---------------------------- | ------------------ | --------- | ------------------------------------------------------------------------ |
| agence                       | garder le français | sûr       |                                                                          |
| bien (immobilier)            | garder le français | sûr       | « moomeel » (propriété) possible en glose, à valider                     |
| maison, logement             | kër                | sûr       | [J]. Classe g : kër gi                                                   |
| chambre, pièce d'habitation  | néeg               | sûr       | [J]                                                                      |
| appartement, immeuble, villa | garder le français | sûr       |                                                                          |
| terrain                      | garder le français | sûr       | « suuf » dit le sol, la terre                                            |
| clé                          | caabi              | sûr       | [J]                                                                      |
| propriétaire                 | garder le français | sûr       | « boroom kër » désigne aussi le chef de famille : ne pas l'employer seul |
| bailleur                     | garder le français | sûr       | Distinct de « propriétaire » dans l'application                          |
| locataire                    | garder le français | sûr       | Glose à valider : ki luwe kër gi                                         |
| louer (prendre en location)  | luwe               | à valider | [J] « luwe » (rent) ; forme et sens (prendre ou donner) à confirmer      |
| location, gestion locative   | garder le français | sûr       |                                                                          |
| bail                         | garder le français | sûr       | Section 6                                                                |
| loyer                        | garder le français | sûr       | Glose à valider : li ngay fey weer wu nekk ngir kër gi                   |
| charges                      | garder le français | sûr       | Section 6                                                                |
| dépôt de garantie            | garder le français | sûr       | Section 6                                                                |
| quittance de loyer           | garder le français | sûr       | Document à valeur de preuve. Section 6                                   |
| avis d'échéance              | garder le français | sûr       | Ce n'est pas une quittance. Section 6                                    |
| échéance                     | garder le français | sûr       | Glose à valider : bés bi ñu war a fey                                    |
| relance                      | garder le français | sûr       | Acte tracé dans le dossier. Glose à valider : fàttali                    |
| rappeler, rappel             | fàttali → Fàttalil | à valider | Rappel simple (tâche, rendez-vous), jamais une relance                   |
| état des lieux               | garder le français | sûr       | Section 6                                                                |
| préavis                      | garder le français | sûr       | Section 6                                                                |
| résiliation                  | garder le français | sûr       | Section 6                                                                |
| renouvellement               | garder le français | sûr       | Effet juridique sur le bail                                              |
| mandat de gestion            | garder le français | sûr       | Section 6                                                                |
| reversement                  | garder le français | sûr       | Section 6                                                                |
| visite (d'un bien)           | garder le français | sûr       |                                                                          |

### Copropriété, CRM et vente

| Français                  | Wolof retenu       | Confiance | Note                                         |
| ------------------------- | ------------------ | --------- | -------------------------------------------- |
| syndic                    | garder le français | sûr       | Section 6                                    |
| copropriété               | garder le français | sûr       | Section 6                                    |
| copropriétaire            | garder le français | sûr       |                                              |
| lot                       | garder le français | sûr       | Section 6                                    |
| appel de charges          | garder le français | sûr       | Section 6                                    |
| assemblée générale        | garder le français | sûr       | Section 6                                    |
| PV d'AG                   | garder le français | sûr       | Section 6                                    |
| vote                      | garder le français | sûr       |                                              |
| réunion                   | ndaje              | sûr       | [J]. Jamais pour l'assemblée générale        |
| client, prospect, contact | garder le français | sûr       | T propose « kiliyaan » / « jëndkat »         |
| affaire, campagne, offre  | garder le français | sûr       | Vocabulaire CRM                              |
| rendez-vous               | garder le français | sûr       |                                              |
| vendre / vente            | jaay / njaay       | sûr       | [J, T]. Acte de vente, compromis : section 6 |
| acheter / achat           | jënd / njënd       | sûr       | [J, T]                                       |
| prix                      | njëg               | sûr       | [J, T]                                       |

### Argent, comptabilité et caisse

| Français               | Wolof retenu       | Confiance | Note                                                              |
| ---------------------- | ------------------ | --------- | ----------------------------------------------------------------- |
| argent                 | xaalis             | sûr       | [J]                                                               |
| dette                  | bor                | sûr       | Langage courant. En comptabilité : garder « dette »               |
| montant, total, solde  | garder le français | sûr       |                                                                   |
| reste à payer          | li des             | à valider | En colonne ou en total : garder le français                       |
| paiement, règlement    | garder le français | sûr       | Le verbe se traduit : fey                                         |
| encaissement           | garder le français | sûr       | Section 6                                                         |
| décaissement           | garder le français | sûr       | Section 6                                                         |
| dépense, recette       | garder le français | sûr       | Section 6                                                         |
| facture                | garder le français | sûr       | Section 6                                                         |
| avoir (note de crédit) | garder le français | sûr       | Jamais le verbe « am »                                            |
| devis                  | garder le français | sûr       | Section 6                                                         |
| reçu                   | garder le français | sûr       |                                                                   |
| rapprochement          | garder le français | sûr       | Section 6                                                         |
| exercice               | garder le français | sûr       | Exercice comptable                                                |
| caisse                 | garder le français | sûr       | « kees » [J] est le même emprunt, mais dit aussi boîte, caissette |
| bon de caisse          | garder le français | sûr       |                                                                   |
| espèces                | garder le français | sûr       | Glose à valider : xaalis ci loxo                                  |
| banque, mobile money   | garder le français | sûr       |                                                                   |
| budget                 | garder le français | sûr       |                                                                   |
| abonnement             | garder le français | sûr       |                                                                   |

### Chantiers et stocks

| Français               | Wolof retenu       | Confiance | Note                                                    |
| ---------------------- | ------------------ | --------- | ------------------------------------------------------- |
| chantier               | garder le français | sûr       | Glose à valider : bérab bi ñuy tabaxe                   |
| construire             | tabax              | sûr       | [J]                                                     |
| travail, travaux       | liggéey            | sûr       | [J]. « Fonds de travaux » reste en français             |
| ouvrier, travailleur   | liggéeykat         | sûr       | [J]                                                     |
| tâcheron, prestataire  | garder le français | sûr       | Statuts contractuels                                    |
| réparer, réparation    | defar              | sûr       | [J]                                                     |
| entretien, maintenance | garder le français | sûr       |                                                         |
| stock                  | garder le français | sûr       |                                                         |
| article, matériau      | garder le français | sûr       |                                                         |
| quantité               | garder le français | sûr       |                                                         |
| compter                | lim                | sûr       | [J]. « Comptage » et « inventaire » restent en français |
| fournisseur            | garder le français | sûr       |                                                         |
| bon de commande        | garder le français | sûr       | Document engageant                                      |
| livraison, réception   | garder le français | sûr       |                                                         |

## 8. Mots français à plusieurs sens

Le texte arrive sans son écran : regarder la colonne anglaise et les lignes
voisines avant de traduire ces mots. Si le sens reste incertain, garder le
français, ce qui ne peut pas créer de contresens.

| Mot      | Sens rencontrés dans l'application                                                   |
| -------- | ------------------------------------------------------------------------------------ |
| remise   | rabais (`Remise (%)`) ; remise des clés ou de fonds ; remise en état                 |
| pièce    | chambre (`néeg`) ; pièce jointe ; pièce comptable ; pièce d'identité                 |
| lot      | lot de copropriété ; lot d'un programme de vente ; lot de chantier ; lot de saisies  |
| charge   | charge locative ; compte de charge ; à la charge de ; prise en charge ; monte-charge |
| avoir    | note de crédit (jamais le verbe)                                                     |
| relevé   | relevé de compte ; relevé de compteur ; « relevé » au sens de constaté               |
| titre    | titre d'un texte ; titre foncier                                                     |
| retour   | navigation (`Dellul`) ; retour de marchandise ; date de retour                       |
| porte    | la porte ; « porte sur » ; pas-de-porte                                              |
| poste    | poste de budget ; poste de travail ; fonction                                        |
| reste    | reste à payer ; « reste » verbe                                                      |
| avance   | avance de loyer ; avance de fonds ; « en avance »                                    |
| reçu     | document (français) ; participe de recevoir (`jot`)                                  |
| compte   | compte d'utilisateur ; compte comptable ; compte rendu                               |
| exercice | exercice comptable ; exercice d'un droit                                             |

## 9. Sources consultées

Consultées le 2 janvier 2027. Elles attestent des mots isolés, pas leur emploi
dans une application immobilière.

- [Règles du décret n° 2005-992, présentées par Au Sénégal](https://au-senegal.com/comment-ecrire-correctement-le-wolof,16261.html)
  — orthographe et séparation des mots.
- **[M]** [MediaWiki en wolof](https://raw.githubusercontent.com/wikimedia/mediawiki/master/languages/i18n/wo.json)
  — interface de Wikipédia.
- **[F]** [Firefox en wolof](https://raw.githubusercontent.com/mozilla-l10n/firefox-l10n/main/wo/toolkit/chrome/global/commonDialogs.properties)
  — boîtes de dialogue et préférences.
- **[J]** [Dictionnaire wolof-anglais Janga Wolof](https://jangawolof.org/dictionary-wolof-to-english/).
- **[T]** [A. Diagne, TALAf 2014](https://aclanthology.org/W14-6510.pdf) —
  traduction en wolof de la terminologie commerciale.
- [Wiktionary, « boroom kër »](https://en.wiktionary.org/wiki/boroom_k%C3%ABr) —
  le sens donné est « chef de famille ».

## 10. Points à trancher par le relecteur ou le commanditaire

1. **Boutons.** Ce glossaire impose l'impératif (`Seetal`, `Soppil`). MediaWiki et
   Firefox emploient le verbe nu (`Seet`, `Soppi`), plus court.
2. **Enregistrer.** `denc`, `wattu` ou `aar` : les deux logiciels consultés ne
   s'accordent pas.
3. **Mot de passe.** Gardé en français ; `baatujàll` est attesté dans deux
   logiciels, mais un utilisateur bloqué à la connexion ne peut pas demander
   d'aide dans l'application.
4. **Locataire, propriétaire, loyer.** Gardés en français faute de source. Un
   relecteur peut connaître un usage établi (autour de `luwe` et de `boroom`).
5. **Télécharger / téléverser.** `yebbi` et `yeb` se ressemblent, et les sources se
   contredisent.
6. **Variante visée.** Le wolof urbain de Dakar, riche en emprunts français, a été
   retenu implicitement. À confirmer.

Une décision prise se reporte dans le tableau de la section 7 **avant** de relancer
des lots ; les textes déjà traduits avec l'ancien terme sont à reprendre.
