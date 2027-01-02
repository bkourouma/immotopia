import type { HelpEntry } from '../../../types';

/** Zone « locataire » du module « portails » (wo) : portail bu locataire bi. */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------- Accueil
  {
    id: 'portails.locataire.accueil',
    kind: 'page',
    title: 'Accueil portail locataire bi',
    summary:
      'Sa tableau de bord bu locataire : sa bail, sa retard yi, sa échéance bi ci topp, sa dépôt de garantie, sa paiement yu mujj yi ak sa demande incident yi. Mooy écran bi ngay jëkk a xool ngir xam fi nga tollu.',
    purpose:
      'Portail bi dafay may nga topp sa location te doo woo agence bi : ñaata nga war a fey, kañ, li nga fey ba noppi ak fu sa demande réparation yi tollu. Chiffre yi, ci agence bi yor sa bail lañu bawoo.',
    steps: [
      {
        title: 'Xool retard yi',
        detail: 'Carte « Retard ci échéance yi » dafay lim échéance yi ñu feyul ba noppi te seen date weesu na.'
      },
      {
        title: 'Xool échéance bi ci topp',
        detail:
          'Carte « Échéance bi ci topp » dafay wane échéance bi gëna yàgg ci yi ñu feyul ba noppi, ak li ci des ak date bi.'
      },
      {
        title: 'Feyal',
        detail:
          'Ubbil « Feyal » ci menu bi. Bouton « Feyal en ligne » bu écran bii du feeñ lu dul su sa agence activer paiement en ligne te am nga montant boo war a fey.'
      },
      {
        title: 'Saytul sa paiement yi',
        detail: '5 paiement yu mujj yi antu ñu ngi ci « Paiement yu yàggul ».'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : dara lu nga ci def du soppi sa bail walla sa paiement yi.',
      'Su amee bail yu actif yu bari, carte « Sa bail yi » dafay joxe solde bi ak retard yi ci bail bu nekk, te chiffre yi ci yeneen carte yi, ñoom yépp a ñu boole.'
    ],
    faq: [
      {
        q: 'Lu tax bouton « Feyal en ligne » bi feeñul ?',
        a: 'Du feeñ lu dul su sa agence activer paiement en ligne te am nga montant boo war a fey. Su ko deful, jëfandikool écran « Feyal » ngir xool coordonnée paiement yu agence bi te déclarer sa paiement.'
      },
      {
        q: 'Lan la montant bi ci « Échéance bi ci topp » di tekki ?',
        a: 'Mooy li des ci fey ci échéance bi gëna yàgg ci yi ñu feyul ba noppi. Su fekkee fey nga ci benn wàll, ligne « Reste dû » dafay wane li nga fey ba noppi ci total bi.'
      },
      {
        q: 'Paiement bi ma fekk def du feeñ. Ndax loolu dafa normal ?',
        a: 'Waaw, fi ak agence bi enregistrerul ko. Paiement bu ñu déclarer dafay des « Mu ngi xaar validation » ci écran « Feyal » te du soppi sa solde fi ak validaluñu ko.'
      }
    ],
    related: [
      { label: 'Feyal walla déclarer ab paiement', helpId: 'portails.locataire.paiements' },
      { label: 'Sama bail', helpId: 'portails.locataire.bail' },
      { label: 'Wax ab incident', helpId: 'portails.locataire.incidents' }
    ],
    keywords: [
      'tableau de bord',
      'accueil',
      'solde',
      'retard',
      'loyer',
      'échéance',
      'locataire',
      'portail',
      'fey',
      'bor'
    ],
    tour: {
      autoStart: true,
      steps: [
        {
          target: 'locataire-retard',
          title: 'Sa retard yi',
          description:
            'Chiffre bii dafay lim sa échéance yi nga feyul ba noppi te seen date weesu na. Dafay nekk 0 su fekkee amuloo retard.'
        },
        {
          target: 'locataire-prochaine-echeance',
          title: 'Échéance bi ci topp boo war a fey',
          description:
            'Lii mooy échéance bi gëna yàgg ci yi ñu feyul ba noppi, ak li ci des. Ngir fey ko, ubbil « Feyal » ci menu bi.'
        },
        {
          target: 'locataire-paiements-recents',
          title: 'Saytul li ci génn',
          description: 'Su ñu dëggalee paiement bi ba noppi, dina feeñ ci lim bii ci sa 5 paiement yu mujj.'
        }
      ]
    }
  },
  {
    id: 'portails.locataire.accueil.indicateurs',
    kind: 'section',
    title: 'Indicateur yu accueil',
    summary: 'Ñetti carte ñoo tënk sa situation : échéance yi en retard, échéance bi ci topp ak sa dépôt de garantie.',
    howToRead: {
      notes: [
        'Retard ci échéance yi : limu échéance yi ñu feyul ba noppi te seen date weesu na. Chiffre bi dafay xonk su amee benn rekk.',
        'Échéance bi ci topp : échéance bi gëna yàgg ci yi ñu feyul ba noppi (yiy ñëw, yi ñu fey ci benn wàll walla yi en retard). Montant bi ñu wane mooy li des, date bi ak période bi topp ci. Su ñu feyee benn wàll ba noppi, ligne « Reste dû » dafay wane li ñu fey ci total bi.',
        'Dépôt de garantie : montant bi ñu dugal ba noppi, montant total bi ñuy xaar topp ci (ci misaal 300 000 FCFA / 450 000 FCFA). « Def nañu dépôt bi » dafay feeñ su matee ; « Amul benn dépôt configuré » su fekkee sa bail amul benn dépôt.',
        'Su amatul échéance boo war a fey, carte « Échéance bi ci topp » dafay wane 0 ak « Amul benn échéance buy ñëw ».'
      ]
    },
    faq: [
      {
        q: 'Lu tax échéance buy ñëw mën a lim ni « en retard » ?',
        a: 'Du ko def : échéance yi seen date weesu rekk lañuy lim ni en retard. Échéance bu ñëwagul, ci « Échéance bi ci topp » rekk lay feeñ.'
      },
      {
        q: 'Fan laa xoolee détail sama dépôt de garantie ?',
        a: 'Écran « Dépôt de garantie » bu portail bi dafay joxe montant bi ñu dugal, bi ñu retenu, bi ñu delloo ak historique mouvement yi.'
      },
      {
        q: 'Ndax montant bii dafa boole charge yi ?',
        a: 'Li des dafa aju ci échéance bi yépp ni ko agence bi waaje : loyer, charge yi ak frais yi am su amee. Ubbil « Détail » ci écran « Feyal » ngir xool li ko def.'
      }
    ],
    related: [
      { label: 'Détail dépôt de garantie bi', helpId: 'portails.locataire.caution' },
      { label: 'Échéance yi ak paiement yi', helpId: 'portails.locataire.paiements.echeances' }
    ],
    keywords: ['retard', 'prochaine échéance', 'dépôt de garantie', 'caution', 'reste dû', 'échéance', 'li des']
  },
  {
    id: 'portails.locataire.accueil.bail',
    kind: 'section',
    title: 'Information bail bi (accueil)',
    summary:
      'Lu lay fàttali sa bail : adresse bien bi, loyer weer wu nekk, charge yi, date tàmbali ak jeexal ak statut bi.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Actif', description: 'Sa bail mingi dox.' },
        { value: 'DRAFT', label: 'Brouillon', description: 'Bail bi waajal nañu ko waaye doxagul.' },
        { value: 'SUSPENDED', label: 'Suspendu', description: 'Agence bi taxawal na bail bi ci jamono.' },
        { value: 'ENDED', label: 'Jeex na', description: 'Bail bi àgg na ci jeexitalam.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Neenal nañu bail bi.' }
      ],
      notes: [
        '« Non définie » ci palaasu date jeexal dafay tekki ne sa bail amul date jeexal bu ñu enregistrer.',
        'Su amee bail yu actif yu bari, carte « Sa bail yi » dafay feeñ ci kaw, di joxe ci bail bu nekk numéroam, adresseam, soldeam ak limu échéance yi en retard.'
      ]
    },
    faq: [
      {
        q: 'Fan laa mën a xoole condition yépp yu sama bail ?',
        a: 'Ubbil « Sama bail » ci menu bi : dinga ci fekk numéro bi, partie yi, dépôt bi, fréquence de facturation ak sa document yi.'
      },
      {
        q: 'Am information bu baaxul. Lan laa war a def ?',
        a: 'Yaw ci sa bopp mënuloo ko jubbanti : jokkool ak sa agence, moom mooy yor donnée yu sa bail.'
      },
      {
        q: 'Lan la « Suspendu » di tekki ?',
        a: 'Agence bi dafa taxawal sa bail ci jamono. Mën na ko dekkalaat walla jeexal ko ; laajal ko ci moom.'
      }
    ],
    related: [{ label: 'Sama bail', helpId: 'portails.locataire.bail' }],
    keywords: ['bail', 'adresse', 'loyer mensuel', 'charges', 'statut du bail', 'loyer weer wu nekk', 'kër']
  },
  {
    id: 'portails.locataire.accueil.paiements',
    kind: 'section',
    title: 'Paiement yu yàggul',
    summary: 'Limu sa 5 paiement yu mujj yi antu, ak montant bi, mode paiement bi ak date bi.',
    howToRead: {
      notes: [
        'Paiement yi ñu enregistrer ni antu nañu rekk ñooy feeñ fii ; paiement bu nga déclarer te agence bi validalagul du ci feeñ.',
        'Mode bi ñu ngi koy wane ci wetu montant bi : Espèces, Virement bancaire, Chèque, Mobile Money, Prélèvement bancaire, Carte walla Leneen.',
        'Ngir historique bu mat, ubbil écran « Feyal », onglet « Historique paiement yi ».'
      ]
    },
    faq: [
      {
        q: 'Fey naa waaye sama paiement feeñul.',
        a: 'Su fekkee déclarer nga ko, mingi xaar agence bi validal ko. Dinga ko fekk ci « Sama déclaration yi » ci écran « Feyal ».'
      },
      {
        q: 'Lu tax 5 paiement rekk ?',
        a: 'Écran bii juróomi yi gëna bees rekk lay wane. Historique bu mat baa ngi ci écran « Feyal ».'
      },
      {
        q: 'Fan laa fekk sama quittance ?',
        a: 'Document yi agence bi defar ci sa bail, ñu ngi ci carte « Document yi » ci écran « Sama bail ».'
      }
    ],
    related: [{ label: 'Historique paiement yi', helpId: 'portails.locataire.paiements.historique' }],
    keywords: ['paiements récents', 'derniers paiements', 'historique', 'paiement yu yàggul']
  },
  {
    id: 'portails.locataire.accueil.maintenance',
    kind: 'section',
    title: 'Résumé maintenance',
    summary: 'Limu sa demande incident yi, ci total bi ak ci fu bu nekk tollu.',
    howToRead: {
      notes: [
        'Total : sa demande yépp, boole ci yi ñu neenal.',
        'Yi ubbiku : demande yi nekk ci statut « Déclaré », te kenn jëlagu leen.',
        'En cours : demande yi nekk ci statut « En cours » walla « Assigné ».',
        'Résolus : demande yi nekk ci statut « Résolu ».'
      ]
    },
    faq: [
      {
        q: 'Naka laa mën a sose demande ?',
        a: 'Ubbil « Incident yi » ci menu bi, ba noppi « Demande bu bees ».'
      },
      {
        q: 'Lu tax Total bi gëna bari ñetti yeneen yi boole ?',
        a: 'Demande yi « Neenal nañu ko » ci total bi lañu leen lim waaye duñu ci benn ci ñetti case yeneen yi.'
      },
      {
        q: 'Fan laa mën a toppe benn demande ?',
        a: 'Ci écran « Incident yi » : « Détail » dafay ubbi fiche bi ak commentaire yu agence bi.'
      }
    ],
    related: [{ label: 'Incident yi', helpId: 'portails.locataire.incidents' }],
    keywords: ['maintenance', 'incident', 'réparation', 'ticket', 'panne', 'jafe-jafe']
  },

  // ---------------------------------------------------------------- Mon bail
  {
    id: 'portails.locataire.bail',
    kind: 'page',
    title: 'Sama bail',
    summary:
      'Information yépp yu sa contrat de location : bien bi, date yi, montant yi, nit ñi ci bokk ak sa document yi.',
    purpose:
      'Écran bii dafay wane li agence bi enregistrer ci sa bail. Mën nga ko jàngaat saa yoo bëggee te yebbi sa document yi (contrat, quittance, reçu).',
    steps: [
      {
        title: 'Tànn bail bi',
        detail: 'Su amee bail yu actif yu bari, ab sélecteur ci kaw écran bi dafay may nga jóge ci benn dem ci beneen.'
      },
      {
        title: 'Jàng information yi',
        detail:
          'Carte « Information bail bi » dafay joxe numéro bi, adresse bi, date yi, loyer bi, charge yi ak dépôt de garantie bi.'
      },
      {
        title: 'Xool nit ñi',
        detail:
          'Carte « Locataire principal », « Propriétaire » ak « Co-locataire yi » dañuy fàttali ñan ñoo bokk ci bail bi.'
      },
      {
        title: 'Yebbi ab document',
        detail: 'Ci carte « Document yi », bësal « Yebbil » ci ndijooru document bi nga bëgg.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : mënuloo ci soppi dara. Ngir jubbanti ab information, jokkool ak sa agence.',
      'Document bu bouton « Yebbil » bi gris, amul fichier bu disponible léegi.'
    ],
    faq: [
      {
        q: 'Dama bëgg soppi information ci sama bail.',
        a: 'Agence bi rekk mooy mën a soppi ab bail. Jokkool ak moom.'
      },
      {
        q: 'Lan la « Non définie » di tekki ci date jeexal bi ?',
        a: 'Amul benn date jeexal bu ñu enregistrer ci sa bail.'
      },
      {
        q: 'Gisuma carte « Propriétaire » walla « Co-locataire yi ».',
        a: 'Carte yooyu duñu feeñ lu dul su agence bi enregistrer ab propriétaire walla ay co-locataire ci sa bail.'
      }
    ],
    related: [
      { label: 'Sa document yi', helpId: 'portails.locataire.bail.documents' },
      { label: 'Dépôt de garantie', helpId: 'portails.locataire.caution' }
    ],
    keywords: ['bail', 'contrat', 'location', 'loyer', 'adresse', 'propriétaire', 'co-locataire', 'kër']
  },
  {
    id: 'portails.locataire.bail.informations',
    kind: 'section',
    title: 'Information bail bi',
    summary: 'Donnée yu sa contrat : numéro, adresse, statut, date, loyer, charge, dépôt ak rythme de facturation.',
    howToRead: {
      notes: [
        'Numéro bail bi ak Turu bail bi : tur wi du feeñ lu dul su ñu ko bindee.',
        'Statut : Actif, Brouillon, Suspendu, Jeex na walla Neenal nañu ko.',
        'Bés bi ñu dugg ci kër gi : ab tiret (-) dafay tekki ne amul benn date bu ñu enregistrer.',
        'Loyer weer wu nekk, Charges ak Dépôt de garantie : montant ci FCFA, ni ñu ko dogale ci bail bi.',
        'Fréquence de facturation : Weer wu nekk, Trimestriel, Semestriel walla At mu nekk.',
        'Bésu échéance bi : bés ci weer wi nga war a fey sa échéance, ci misaal « Le 5 de chaque mois ».'
      ]
    },
    faq: [
      {
        q: 'Loyer bi ñu wane, ndax dafa boole charge yi ?',
        a: 'Déedéet : loyer weer wu nekk ak charge yi ñaari ligne yu wuute lañu. Détail échéance bu nekk, ci écran « Feyal » nga koy xoole ak « Détail ».'
      },
      {
        q: 'Lu tax sélecteur bail bi feeñul ?',
        a: 'Du feeñ lu dul su amee bail yu actif yu bari.'
      },
      {
        q: 'Kan moo mën a soppi information yii ?',
        a: 'Agence bi rekk.'
      }
    ],
    related: [{ label: 'Sama bail', helpId: 'portails.locataire.bail' }],
    keywords: [
      'numéro de bail',
      'date de fin',
      "jour d'échéance",
      'fréquence de facturation',
      'dépôt de garantie',
      'bésu échéance'
    ]
  },
  {
    id: 'portails.locataire.bail.parties',
    kind: 'section',
    title: 'Locataire, propriétaire ak co-locataire',
    summary:
      'Nit ñi lëkkaloo ak sa bail : locataire principal bi, propriétaire bi ak co-locataire yi su amee, ak seen adresse e-mail.',
    howToRead: {
      notes: [
        'Locataire principal : ki ñu defal bail bi ci turam. « Binduñu ko » dafay tekki ne turam bi ñàkk na ci dossier bi.',
        'Propriétaire : du feeñ lu dul su ko agence bi enregistrer ci bail bi.',
        'Co-locataire yi : duñu feeñ lu dul su amee.'
      ]
    },
    faq: [
      {
        q: 'Naka lañuy yokke ab co-locataire ?',
        a: 'Mënuloo ko def ci portail bi : jokkool ak sa agence.'
      },
      {
        q: 'Sama tur dañu ko bind ni mu waruloon.',
        a: 'Jokkool ak agence bi ngir ñu jubbanti sa fiche.'
      },
      {
        q: 'Lu tax ñuy gis e-mail propriétaire bi ?',
        a: 'E-mail bi ñu enregistrer ci compte bi, ni mu nekk lañu koy bind ci carte bii, ak turam.'
      }
    ],
    related: [{ label: 'Sama bail', helpId: 'portails.locataire.bail' }],
    keywords: ['colocataire', 'propriétaire', 'locataire principal', 'bailleur', 'boroom kër']
  },
  {
    id: 'portails.locataire.bail.documents',
    kind: 'section',
    title: 'Document bail bi',
    summary: 'Document yu sa bail, ñu leen xaaj ci seen type, ak date bi ñu leen génne ak bouton ngir yebbi leen.',
    howToRead: {
      notes: [
        'Type yi mën a am : Contrat de bail, Avenant, Quittance de loyer, Quittance, Reçu de dépôt, Relevé, Leneen. Chiffre bi ci wetu type bi mooy limu document yi.',
        'Document bu amul titre walla numéro, « Document » lañu koy tudde, topp ci ab code bu gàtt.',
        '« Date bi amul » dafay tekki ne agence bi bindul date bu mu ko génne.',
        'Document yi agence bi neenal duñu leen wane.'
      ]
    },
    steps: [
      {
        title: 'Yebbi',
        detail: 'Bësal « Yebbil » ci ndijooru document bi ; fichier bi dañu koy denc ci sa appareil.'
      }
    ],
    faq: [
      {
        q: 'Bouton « Yebbil » bi dafa gris.',
        a: 'Amul benn fichier bu disponible ci document bii léegi. Jokkool ak sa agence.'
      },
      {
        q: 'Gisuma sama quittance.',
        a: 'Dafay feeñ fii su ko agence bi defaree ci sa bail. Su fi nekkul, laaj ko agence bi.'
      },
      {
        q: 'Ndax mën nañu seet ab document ?',
        a: 'Waaw, ci écran « Document yi » bu portail bi, mën nga seet ci tur, numéro walla type.'
      }
    ],
    related: [{ label: 'Écran Document yi', helpId: 'portails.locataire.documents' }],
    keywords: ['quittance', 'contrat de bail', 'avenant', 'reçu', 'télécharger', 'yebbi']
  },

  // ---------------------------------------------------------------- Payer
  {
    id: 'portails.locataire.paiements',
    kind: 'page',
    title: 'Paiement yi ak échéance yi',
    summary:
      'Écran bi ngay toppe sa échéance loyer yi, di fey en ligne su ko sa agence mayee, di déclarer paiement bu nga def ba noppi, di xool sa historique ak sa relevé.',
    purpose:
      'Échéance mooy xaalis boo war a fey ci benn date bu ñu tànn (loyer, charge, frais). Fii dinga gis li ñu fey, li nga war a fey walla li en retard, te dinga yégal agence bi su nga feyee.',
    steps: [
      {
        title: 'Xool nu ngay feye',
        detail: 'Su ko agence bi configurer, carte « Feyal agence bi » dafay joxe coordonnée paiement yu agence bi.'
      },
      {
        title: 'Tànn nu nga bëgg a feye',
        detail:
          'En ligne : tànnal échéance yi ba noppi « Feyal en ligne » (su disponible). Hors ligne : feyal yaw ci sa bopp, ba noppi bësal « Déclarer ab paiement ».'
      },
      {
        title: 'Topp sa échéance yi',
        detail:
          'Onglet « Échéance yi » dafay lim période bu nekk ak statut bi ; « Détail » dafay ubbi li def échéance bi.'
      },
      {
        title: 'Topp sa déclaration yi',
        detail:
          '« Sama déclaration yi » dafay wane ndax agence bi validal na, bañ na walla jëlagul déclaration bu nekk.'
      },
      {
        title: 'Xoolaat sa paiement yi',
        detail: 'Onglet « Historique paiement yi » ak « Sama relevé » dañuy denc lépp li ñu fey.'
      }
    ],
    consequences: [
      'Bouton « Feyal » bu ab ligne du jël benn xaalis : dafay ubbi formulaire bi ngir déclarer paiement bu nga yónnee ba noppi.',
      'Déclaration du paiement bu ñu validal : sa solde du soppeeku lu dul su ko agence bi validalee.',
      'Paiement en ligne dafay yóbbu la ci xëtu paiement bu sécurisé bu opérateur bi, ba noppi delloosi la ci écran bii, fu bandeau bi di toppe confirmation bi.'
    ],
    faq: [
      {
        q: 'Lan mooy wuute ci « Feyal en ligne » ak « Déclarer ab paiement » ?',
        a: 'Ak « Feyal en ligne », ci xët wu sécurisé wi la agence bi jox ngay feyee. Ak « Déclarer ab paiement », fey nga ba noppi ci beneen anam (Mobile Money, espèces, chèque, virement) te yaa ngi koy xamal agence bi.'
      },
      {
        q: 'Lu tax mënuma tànn ab échéance ?',
        a: 'Échéance yi nekk « Dû », « En retard » walla « Partiel » te lu des am, rekk ngay mën a tànn, te yépp dañu war a bokk ci benn bail.'
      },
      {
        q: 'Sama xaalis dem na waaye sama solde soppeekuwul.',
        a: 'Ngir déclaration, loolu normal la : agence bi dafa war a jëkk a saytu ko. Ngir paiement en ligne, xaaral confirmation bi ñuy wane ci bandeau bi.'
      },
      {
        q: 'Amuma bouton « Feyal en ligne ».',
        a: 'Sa agence activerul ko. Feyal ak coordonnée yi agence bi joxe, ba noppi déclarer sa paiement.'
      }
    ],
    related: [
      { label: 'Limu échéance yi', helpId: 'portails.locataire.paiements.echeances' },
      { label: 'Déclarer ab paiement', helpId: 'portails.locataire.paiements.declaration' },
      { label: 'Sama déclaration yi', helpId: 'portails.locataire.paiements.declarations' },
      { label: 'Accueil portail bi', to: '/tenant' }
    ],
    keywords: [
      'payer',
      'paiement',
      'loyer',
      'échéance',
      'mobile money',
      'orange money',
      'wave',
      'mtn',
      'moov',
      'déclarer',
      'relevé',
      'fey'
    ],
    tour: {
      autoStart: false,
      steps: [
        {
          target: 'paiements-declarer',
          title: 'Déclarer ab paiement',
          description:
            'Su nga feyee ak Mobile Money, espèces, chèque walla virement, bouton bii dafay ubbi formulaire bi ngir yégal agence bi.'
        },
        {
          target: 'paiements-tableau',
          title: 'Sa échéance yi',
          description:
            'Ligne bu nekk ab échéance la. « Feyal » dafay ubbi déclaration bi ngir échéance boobu, « Détail » dafay wane li ko def.'
        },
        {
          target: 'paiements-en-ligne',
          title: 'Feyal en ligne',
          description:
            'Tànnal benn walla ay échéance yu benn bail ci tableau bi : total bi dafay feeñ fii, ba noppi « Feyal en ligne » dafay ubbi xëtu paiement bi.'
        },
        {
          target: 'paiements-declarations',
          title: 'Topp sa déclaration yi',
          description:
            'Ubbil wàll wii ngir xool ndax agence bi validal na sa déclaration, ak ngir neenal ko fi ak mingi xaar.'
        }
      ]
    }
  },
  {
    id: 'portails.locataire.paiements.payer-agence',
    kind: 'section',
    title: 'Feyal agence bi',
    summary:
      'Coordonnée paiement yu agence bi (institution, alias, turu bénéficiaire bi), ak nu ngay def ngir feye ci sa application.',
    purpose:
      'Carte bii du feeñ lu dul su agence bi enregistrer benn compte de réception bu actif. ImmoTopia du générer benn QR te du bindal la benn montant.',
    howToRead: {
      notes: [
        'Institution : turu banque bi walla opérateur bi ; « À scanner avec » dafay lim application yiy jàng QR bi, su amee.',
        'Alias bi nga war a bind : li ngay bind ci sa application. « Copier alias bi » dafa koy copier ngir yaw.',
        'Tur wi bénéficiaire bi war a am : tur wi war a feeñ bala ngay validal. Su wuutee, bul fey.',
        'Motif bi nga mën a copier : li ci ëpp « Loyer » topp ci période bu sa échéance bi gëna yàgg ci yi ñu feyul ; « Copier motif bi » dafa koy copier.'
      ]
    },
    steps: [
      { title: 'Ubbi sa application', detail: 'Ubbil sa application paiement walla sa application banque.' },
      { title: 'Scanner walla bind', detail: 'Scanner QR bi walla nga bind alias bi.' },
      { title: 'Bind montant bi', detail: 'Bindal yaw ci sa bopp montant bi nga war a fey.' },
      { title: 'Saytu tur wi', detail: 'Tur wi feeñ dafa war a méngoo ak tur wi bénéficiaire bi war a am.' },
      {
        title: 'Validal ba noppi déclarer',
        detail: 'Validal paiement bi, ba noppi bësal « Fey naa : déclarer sama paiement » ngir yégal agence bi.'
      }
    ],
    consequences: [
      'Paiement bu gaaw (instantané) mënu ñu ko delloo ginaaw : mënu ñu ko neenal.',
      'Fey fii du yokk xaalis ci sa compte ci boppam : agence bi dafa war a enregistrer sa paiement, looloo tax nga war a déclarer ko.'
    ],
    faq: [
      {
        q: 'Lu tax carte bii feeñul ?',
        a: 'Agence bi enregistrerul benn compte de réception bu actif, walla jàng gi antuwul. Jokkool ak agence bi ngir xam ay coordonnéeam.'
      },
      {
        q: 'Ndax montant bi dañu ko bindal ba noppi ?',
        a: 'Déedéet, yaw ci sa bopp yaay bind montant bi ci sa application.'
      },
      {
        q: 'Tur wi feeñ du wi ñu doon xaar.',
        a: 'Bul fey. Saytul alias bi, ba noppi laaj agence bi mu dëggal ko.'
      }
    ],
    related: [{ label: 'Déclarer ab paiement', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['alias', 'qr', 'coordonnées', 'bénéficiaire', 'motif', 'copier']
  },
  {
    id: 'portails.locataire.paiements.indicateurs',
    kind: 'section',
    title: 'Indicateur yu échéance yi',
    summary: 'Ñeenti chiffre ñoo tënk sa échéance yi : total bi, yi ñu fey, yiy xaar ak yi en retard.',
    howToRead: {
      notes: [
        'Total échéance yi : sa échéance yépp yi ñu facturer, boole ci yi ñu fey ba noppi.',
        'Yi ñu fey : échéance yi ñu fey ba mu mat sëkk.',
        'Mu ngi xaar : échéance yi seen date weesuwul (boole ci yi ñu fey ci benn wàll).',
        'En retard : échéance yi ñu feyul ba noppi te seen date weesu na (boole ci yi ñu fey ci benn wàll).',
        'Échéance bu nekk brouillon (facturaguñu ko) walla bu ñu neenal, fenn lañu ko limul ; ab brouillon bu date bi weesu dañu koy lim ni en retard.',
        'Chiffre yooyu ñu ngi feeñ ci onglet « Échéance yi ».'
      ]
    },
    faq: [
      {
        q: 'Lu tax su ñu boolee ñetti yi mujj du def total bi ?',
        a: 'Chiffre yi échéance lañuy lim, du montant, te échéance bu nekk ci benn ci ñetti case yii rekk lay dugg : Yi ñu fey, Mu ngi xaar walla En retard.'
      },
      {
        q: 'Ndax chiffre yii dañuy topp sama filtre yi ?',
        a: 'Déedéet, dañu aju ci sa échéance yépp, filtre bu mu mën a doon ci tableau bi.'
      },
      {
        q: 'Fan laa xoolee montant yi ?',
        a: 'Ci tableau « Limu échéance yi » : colonne Montant total, Payé ak Solde.'
      }
    ],
    related: [{ label: 'Limu échéance yi', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['total échéances', 'payées', 'en attente', 'en retard', 'yi ñu fey']
  },
  {
    id: 'portails.locataire.paiements.declarations',
    kind: 'section',
    title: 'Sama déclaration yi',
    summary:
      'Limu paiement yi nga déclarer ci agence bi, ak seen statut. Fi ak ab déclaration mingi xaar, mën nga ko neenal.',
    purpose:
      'Déclarer ab paiement dafay xamal agence bi ne fey nga hors ligne. Agence bi dafay saytu, ba noppi validal walla bañ ko. Wàll wi dafay ubbi boppam su amee déclaration buy xaar.',
    howToRead: {
      statuses: [
        {
          value: 'PENDING',
          label: 'Mu ngi xaar validation',
          description: 'Agence bi jëlagul déclaration bi. Sa solde du soppeeku fi ak dogalul.'
        },
        {
          value: 'APPROVED',
          label: 'Validée',
          description: 'Agence bi nangu na paiement bi. Su jubbantee montant bi, « Montant retenu » dafa koy wane.'
        },
        {
          value: 'REJECTED',
          label: 'Bañ nañu ko',
          description: 'Agence bi bañ na déclaration bi ; motif bi ak commentaire bi su amee dañuy feeñ.'
        },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Yaa neenal déclaration bi.' }
      ],
      notes: [
        'Motif yi mën a tax ñu bañ ko : Gisuñu paiement bi, Montant bi méngoowul, Jëfandikoo nañu référence bii ba noppi, Numéro de réception bi baaxul, Leneen.',
        'Carte bu nekk dafay joxe montant bi, date bi ak waxtu paiement bi, référence bi, numéro de réception bi ñu jëfandikoo ak échéance bi mu aju.',
        'Filtre « Filtrer ci statut » dafay may nga gis déclaration yiy xaar, yi ñu validal, yi ñu bañ walla yi ñu neenal rekk ; lim bi dafa xaaj ci xët yu 10.'
      ]
    },
    steps: [
      { title: 'Ubbi wàll wi', detail: 'Bësal « Sama déclaration yi » ngir ubbi ko.' },
      {
        title: 'Filtrer',
        detail: 'Tànnal ab statut ci lim buy wàcc bi su ngay seet déclaration bu nga xam.'
      },
      {
        title: 'Neenal su la soxlaa',
        detail: 'Ci ab déclaration buy xaar, bësal « Neenal déclaration bi » ba noppi dëggal.'
      }
    ],
    consequences: [
      'Mën nga neenal déclaration bi rekk fi ak mingi xaar ; ginaaw loolu, amatul dara lu nga mën a def ci sa wàll.',
      'Neenal du far ligne bi : dina des di feeñ ak statut « Neenal nañu ko ».',
      'Fi ak ab déclaration mingi xaar ci ab échéance, dañuy bañ paiement en ligne bu échéance boobu, ngir bañ ñu fey ko ñaari yoon.'
    ],
    faq: [
      {
        q: 'Ñaata jamono la agence bi di jël ngir validal ?',
        a: 'Aju na ci agence bi : application bi digewul benn délai.'
      },
      {
        q: 'Bañ nañu sama déclaration. Lan laa war a def ?',
        a: 'Jàngal motif bi, jubbanti su la soxlaa (montant, référence), ba noppi déclaraat, walla nga jokkoo ak agence bi.'
      },
      {
        q: 'Lu tax montant retenu bi wuute ak sama montant ?',
        a: 'Agence bi mën na jubbanti montant bi bu muy validal. Ligne « Montant retenu » dafay joxe xaalis bi ñu boole ci compte bi.'
      }
    ],
    related: [{ label: 'Déclarer ab paiement', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['déclaration', 'validation', 'annuler', 'rejetée', 'en attente', 'neenal']
  },
  {
    id: 'portails.locataire.paiements.paiement-en-ligne',
    kind: 'section',
    title: 'Feyal en ligne',
    summary:
      'Tànnal échéance yi nga bëgg a fey, saytu total bi, ba noppi bësal « Feyal en ligne » ngir fey ci xët wu sécurisé wu opérateur paiement bi.',
    purpose:
      'Bloc bii du feeñ lu dul su sa agence activer paiement en ligne. Mingi ci kaw tableau bu onglet « Échéance yi ».',
    steps: [
      {
        title: 'Tànn échéance yi',
        detail: 'Tànnal benn walla ay ligne yoo bëgg a fey. Dañu war a bokk ci benn bail.'
      },
      {
        title: 'Saytu total bi',
        detail: '« Total à payer » ak limu échéance yi nga tànn dañuy yeesal seen bopp.'
      },
      { title: 'Feyal', detail: 'Bësal « Feyal en ligne » : ñu yóbbu la ci xëtu paiement bi.' },
      {
        title: 'Delloosi ci écran bi',
        detail: 'Su nga delsee, ab bandeau dafay topp confirmation bi lu ëpp 1 minute du ko weesu.'
      }
    ],
    howToRead: {
      statuses: [
        { value: 'SUCCESS', label: 'Dëggal nañu paiement bi.', description: 'Enregistrer nañu paiement bi.' },
        {
          value: 'PENDING',
          label: 'Ñu ngi koy dëggal…',
          description:
            'Opérateur bi tontuwagul ; écran bi dafay saytu 3 seconde yu nekk lu ëpp 1 minute du ko weesu, ba noppi bàyyi paiement bi muy xaar confirmation.'
        },
        {
          value: 'REVIEW',
          label: 'Agence bi mu ngi koy saytu.',
          description: 'Agence bi dafa war a saytu paiement bii.'
        },
        {
          value: 'FAILED',
          label: 'Mënuñu def paiement bi.',
          description: 'Bandeau bi dafay wax motif bi su ko opérateur bi joxee.'
        },
        {
          value: 'CANCELED',
          label: 'Neenal nañu paiement bi.',
          description: 'Yaw yaa ko neenal ci xëtu paiement bi.'
        },
        { value: 'EXPIRED', label: 'Jotu fey gi jeex na.', description: 'Faaw ñu tàmbaliwaat paiement bi.' }
      ],
      notes: [
        '« Mode démonstration » dafay wane ne essai la : duñu jël xaalis dëgg.',
        'Su agence bi tëralee frais yoo war a fey, dañuy wax bu leer ne frais yu agrégateur paiement bi mën nañu yokk ci montant bi.',
        'Limu échéance yi ci benn paiement am na dayo ; ab message dafa koy wax su ñu àggee ci dayo bi.'
      ]
    },
    consequences: [
      'Dangay génn ImmoTopia dem ci xëtu opérateur paiement bi ; ginaaw loolu nga delsi ci écran bii.',
      'Su ab paiement en ligne doxee ba noppi ci lu yàggul 15 minute ci benn ci sa échéance yi, ci paiement boobu lañu lay delloo, du def ñaareel bi.',
      'Ab déclaration paiement buy xaar ci benn échéance bi dafay téye paiement en ligne : neenal ko ci « Sama déclaration yi » walla xaaral li agence bi di dogal.'
    ],
    faq: [
      {
        q: 'Bouton « Feyal en ligne » bi dafa des gris.',
        a: 'Tànnuloo benn échéance. Tànnal lu mu néew benn ligne bu ñu mën a fey.'
      },
      {
        q: 'Ndax mën naa feyandoo échéance yu bail yu wuute ?',
        a: 'Déedéet : su nga tànnee benn échéance ba noppi, yu beneen bail dañuy gris.'
      },
      {
        q: 'Sama paiement yàgg na di wane « Ñu ngi koy dëggal… ».',
        a: 'Dina feeñ ci sa historique moom ci boppam saa yu ñu ko dëggalee. Amuloo dara lu nga war a defaat.'
      }
    ],
    related: [{ label: 'Limu échéance yi', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['payer en ligne', 'carte', 'paysecurehub', 'paiement en ligne', 'frais', 'feyal en ligne']
  },
  {
    id: 'portails.locataire.paiements.echeances',
    kind: 'table',
    title: 'Limu échéance yi',
    summary:
      'Ligne bu nekk ab échéance la ci sa bail : période bi, date bi, montant bi, li nga fey, li des ak statut bi.',
    howToRead: {
      columns: [
        { key: 'period', label: 'Période', description: 'Weer wi walla période bi échéance bi ëmb.' },
        {
          key: 'leaseNumber',
          label: 'Bail',
          description: 'Numéro bail bi mu aju. Colonne bii du feeñ lu dul su amee bail yu actif yu bari.'
        },
        { key: 'dueDate', label: "Date d'échéance", description: 'Date bi mujj ngir fey.' },
        {
          key: 'amount',
          label: 'Montant total',
          description: 'Total échéance bi ci FCFA : loyer, charge yi ak frais yi am su amee.'
        },
        { key: 'paid', label: 'Payé', description: 'Xaalis bi ñu fey ba noppi ci échéance bii.' },
        {
          key: 'balance',
          label: 'Solde',
          description: 'Li des ci fey. Xonk la fi ak lu des am, vert su ñu feyee lépp.'
        },
        {
          key: 'status',
          label: 'Statut',
          description:
            'Fu échéance bi tollu. Ab pastille « Déclaration bi mu ngi xaar validation » dafay yokk su fekkee déclarer nga paiement ci ligne bii.'
        },
        {
          key: 'actions',
          label: 'Action yi',
          description:
            '« Feyal » dafay ubbi déclaration paiement (su fekkee mën nañu fey échéance bi rekk) ; « Détail » dafay ubbi li ko def.'
        }
      ],
      statuses: [
        { value: 'PAID', label: 'Payé', description: 'Fey nañu échéance bi ba mu mat sëkk.' },
        { value: 'DUE', label: 'Dû', description: 'Dañu ko war a fey te date bi weesuwul.' },
        { value: 'OVERDUE', label: 'En retard', description: 'Date bi weesu na te feyuñu ko ba noppi.' },
        { value: 'PARTIAL', label: 'Partiel', description: 'Fey nañu ci benn wàll, solde baa ngi des.' },
        { value: 'DRAFT', label: 'Brouillon', description: 'Facturaguñu ko : mënuñu ko fey.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Neenal nañu échéance bi.' }
      ],
      notes: [
        "Recherche bi dafa aju ci période bi ak libellé bi ; filtre yi ñooy Statut ak Date d'échéance. Critère yi dañuy bindu ci adresse xët wi.",
        'Bouton « Exporter » dafay defar fichier bu ëmb échéance yépp yi méngoo ak sa filtre yi, du xët wi feeñ rekk.',
        'Su paiement en ligne disponible, ab case boo mën a tànn dafay feeñ ci ndoorteelu ligne bi ngir échéance yi ñu mën a fey.'
      ]
    },
    steps: [
      { title: 'Seet ab échéance', detail: "Jëfandikool recherche bi walla filtre Statut ak Date d'échéance." },
      {
        title: 'Xool li ko def',
        detail: 'Bësal « Détail » ngir xool loyer bi, charge yi, pénalité yi ak paiement yi ñu jot.'
      },
      {
        title: 'Xamle ab paiement',
        detail: 'Bësal « Feyal » ci ligne bi ngir déclarer paiement bu ñu def ba noppi.'
      }
    ],
    consequences: [
      '« Feyal » du jël benn xaalis : dafay ubbi formulaire déclaration, bu agence bi war a validal.',
      'Xool walla filtrer du soppi dara ci sa dossier.'
    ],
    faq: [
      {
        q: 'Lu tax bouton « Feyal » amul ci yenn ligne yi ?',
        a: 'Du feeñ lu dul ci échéance yi nekk « Dû », « En retard » walla « Partiel » te am solde bu ñu war a fey.'
      },
      {
        q: 'Lan la « Déclaration bi mu ngi xaar validation » di tekki ?',
        a: 'Déclarer nga paiement ci échéance bii te agence bi jëlagu ko. Solde bi du soppeeku fi ak dogalul.'
      },
      {
        q: 'Lu tax ab échéance « Brouillon » di feeñ ?',
        a: 'Agence bi waajal na ko waaye facturagu ko. Mënuñu ko fey ; fi ak date bi weesuwul, duñu ko lim ci indicateur yi.'
      }
    ],
    related: [
      { label: 'Détail ab échéance', helpId: 'portails.locataire.paiements.detail-echeance' },
      { label: 'Déclarer ab paiement', helpId: 'portails.locataire.paiements.declaration' }
    ],
    keywords: ['échéance', 'loyer', 'solde', 'statut', 'payer', 'détails', 'export', 'fey']
  },
  {
    id: 'portails.locataire.paiements.historique',
    kind: 'table',
    title: 'Historique paiement yi',
    summary:
      'Limu sa paiement yi ak sa déclaration yi ñu validalul, dale ci bi gëna bees ba ci bi gëna màgget, ak li ñu joxe ci sa échéance yi.',
    howToRead: {
      columns: [
        {
          key: 'date',
          label: 'Date',
          description:
            'Date paiement bi ; « (déclaration) » dafay wane ab déclaration bu nekkagul paiement bu ñu enregistrer.'
        },
        { key: 'amount', label: 'Montant', description: 'Montant bi ci FCFA.' },
        {
          key: 'method',
          label: 'Méthode',
          description:
            'Espèces, Virement bancaire, Mobile Money, Prélèvement bancaire, Chèque, Carte bancaire walla Leneen.'
        },
        {
          key: 'reference',
          label: 'Référence',
          description: 'Référence transaction bi, su amee ; su amul ab tiret (-).'
        },
        {
          key: 'status',
          label: 'Statut',
          description:
            'Antu na, Mu ngi xaar, Bañ nañu ko, Antuwul walla Neenal nañu ko. Ngir déclaration bu ñu bañ, motif bi dafay feeñ ci suuf.'
        },
        { key: 'allocated', label: 'Alloué', description: 'Wàll wu paiement bi ñu joxe ba noppi ci sa échéance yi.' },
        {
          key: 'unallocated',
          label: 'Non alloué',
          description: 'Wàll wu ñu joxeegul ci benn échéance ; ab montant dafay feeñ ci orange.'
        }
      ],
      statuses: [
        { value: 'SUCCESS', label: 'Antu na', description: 'Paiement bu agence bi enregistrer.' },
        { value: 'PENDING', label: 'Mu ngi xaar', description: 'Déclaration bu ñu jëlagul.' },
        { value: 'REJECTED', label: 'Bañ nañu ko', description: 'Déclaration bu agence bi bañ.' },
        { value: 'FAILED', label: 'Antuwul', description: 'Paiement bu àggul.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Déclaration bu nga neenal.' }
      ],
      notes: [
        'Ubbil ab ligne ak fitt gi ci càmmooñ ngir xool ban échéance lañu joxe paiement bi ; ligne bu amul allocation mënuñu ko ubbi.',
        'Déclaration yi ñu validal duñu leen bind ñaari yoon : paiement bi méngoo ak moom moo leen wuutu.',
        'Ci suufu tableau bi, « Total bi ñu fey (paiement yépp) » dafay boole sa paiement yépp yi antu, filtre am walla amul.',
        'Recherche bi dafa aju ci référence bi ak note yi ; filtre yi ñooy Méthode de paiement ak Date. Bouton « Exporter » dafay génne lim bi yépp bi ñu filtrer.'
      ]
    },
    faq: [
      {
        q: 'Lan la « Non alloué » di tekki ?',
        a: 'Jot nañu paiement bi waaye imputeeguñu ko yépp ci ab échéance. Agence bi mooy ko toppatoo.'
      },
      {
        q: 'Lu tax may gis sama déclaration yi fii ?',
        a: 'Ngir nga mën a denc li nga xamle, fi ak validaluñu leen.'
      },
      {
        q: 'Fan laa fekk kayit wiy wane ne fey naa ?',
        a: 'Quittance yi agence bi defar ñu ngi ci « Sama bail », carte « Document yi ».'
      }
    ],
    related: [{ label: 'Sama déclaration yi', helpId: 'portails.locataire.paiements.declarations' }],
    keywords: ['historique', 'paiements', 'référence', 'alloué', 'total payé', 'paiement']
  },
  {
    id: 'portails.locataire.paiements.releve',
    kind: 'table',
    title: 'Sama relevé',
    summary:
      'Sa compte client, xool rekk : lépp lu ñu la facturer ak lépp lu nga fey, ak solde bi ginaaw ligne bu nekk.',
    purpose:
      'Mooy document bi agence bi di jëfandikoo ci sa compte. Mënuloo ci def benn action, mënuloo ko imprimer, te sa compte rekk lay wane.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Date', description: 'Date mouvement bi.' },
        {
          key: 'nature',
          label: 'Xeet',
          description:
            'Xeetu mouvement bi : Loyer, Règlement, Avance bi ñu jot, Avance bi ñu imputé, Pénalité, Remise, Ajustement, Solde bu njëkk walla Neenal.'
        },
        { key: 'libelle', label: 'Libellé', description: 'Mbind mouvement bi.' },
        { key: 'facture', label: 'Facturé', description: 'Montant bi ligne bii teg ci sa kaw.' },
        { key: 'regle', label: 'Réglé', description: 'Montant bi nga fey ci ligne bii.' },
        { key: 'solde', label: 'Solde après', description: 'Solde sa compte ginaaw bu ligne bii jàll.' }
      ],
      notes: [
        "Ci kaw, ab carte dafay joxe compte bi, « Solde d'ouverture » ak « Solde de clôture ».",
        'Recherche bi dafa aju ci libellé bi ak xeet bi ; filtre yi ñooy Xeet ak Date. « Exporter » dafay génne lim bi.',
        'Su sa profil lëkkaloowul ak compte locataire, écran bi dafay wane « Amul benn compte bu ñu ci boole » ; su amul dara lu ñu wane, « Dencuñu benn mouvement ».'
      ]
    },
    faq: [
      {
        q: 'Lan la « Avance bi ñu imputé » di tekki ?',
        a: 'Avance bu nga joxoon lañu jëfandikoo ngir fey ab échéance.'
      },
      {
        q: 'Ndax mën naa jubbanti ab ligne ?',
        a: 'Déedéet, relevé bi xool rekk nga ci mën. Jokkool ak agence bi su nga gisee njuumte.'
      },
      {
        q: 'Lu tax ab ajustement di feeñ ?',
        a: 'Agence bi yenn saa dafay jubbanti ab compte (remise, correction). Correction bu nekk am na ligne boppam.'
      }
    ],
    related: [{ label: 'Historique paiement yi', helpId: 'portails.locataire.paiements.historique' }],
    keywords: ['relevé', 'compte', 'solde', 'facturé', 'réglé', 'avance']
  },
  {
    id: 'portails.locataire.paiements.detail-echeance',
    kind: 'section',
    title: 'Détail échéance bi',
    summary:
      'Palanteer bi « Détail » ubbi : li def échéance bi, information yi, pénalité yi su amee ak paiement yi ñu jot.',
    howToRead: {
      notes: [
        'Information financière : Loyer, Charges de service, Yeneen frais, Pénalité yi, Total bi ñu war a fey, Montant bi ñu fey ak Reste à payer.',
        "Information : période (weer/at), date d'échéance, statut, numéro bail ak adresse bien bi.",
        'Détail élément yi : ligne bu nekk ci échéance bi (Loyer, Charges de service, Consommation yi, Entretien, Frais de dossier, Yeneen frais) ak montant bi ak total.',
        'Pénalité yi ñu appliquer : montant, bésu retard ak date bi ñu ko appliquer ; tableau bii du feeñ lu dul su amee.',
        'Historique paiement yi : paiement yi ñu jot ci échéance bii, ak wàll wi ñu alloué ; su amul, « Dencuñu benn paiement ci échéance bii ».'
      ]
    },
    faq: [
      {
        q: 'Lu tax total bi ëpp sama loyer ?',
        a: 'Total bi dafa boole charges de service, frais yi am su amee ak pénalité de retard yi su ko laaje.'
      },
      {
        q: 'Fan la pénalité yi di bawoo ?',
        a: 'Agence bi moo leen di teg su amee retard, ni ko sàrti sa bail waxe. Bésu retard yi ak date bi ñu ko appliquer ñu ngi wane.'
      },
      {
        q: 'Sama paiement nekkul ci palanteer bi.',
        a: 'Paiement yi agence bi enregistrer te joxe leen ci échéance bii rekk ñoo ci nekk.'
      }
    ],
    related: [{ label: 'Limu échéance yi', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['détails', 'pénalité', 'composition', 'loyer', 'charges']
  },
  {
    id: 'portails.locataire.paiements.declaration',
    kind: 'section',
    title: 'Déclarer ab paiement',
    summary:
      'Formulaire bi ngir xamal agence bi paiement bu nga def ba noppi (Mobile Money, espèces, chèque, virement, carte...). Du def benn paiement.',
    purpose:
      'Mën nga ubbi formulaire bii ci « Déclarer ab paiement », ci « Feyal » ci ligne échéance (échéance bi ak li des dañu leen bindal ba noppi), walla ci « Fey naa : déclarer sama paiement ».',
    steps: [
      {
        title: 'Tànn bail bi',
        detail: 'Su fekkee rekk am nga bail yu bari te tàmbaliwuloo ci ab échéance.'
      },
      {
        title: 'Tànn mode paiement bi',
        detail: 'Lim bi mode yi sa agence nangu rekk lay wane. Su ñu mayee Mobile Money, moom lañuy jëkk a joxe.'
      },
      {
        title: 'Mobile Money : bind transfert bi',
        detail:
          'Tànnal numéro de réception bu agence bi nga jëfandikoo, opérateur bi, sa numéro (du faaw) ak référence transaction bi nga jot ci SMS.'
      },
      {
        title: 'Bind montant bi ak date bi',
        detail:
          'Montant bu mat ci FCFA, date ak waxtu paiement bi. Date bi mënul a nekk lu ñëwagul, te du weesu 90 bés ci ginaaw.'
      },
      {
        title: 'Yebal capture bi',
        detail:
          'Image JPEG, PNG, WebP walla PDF bu ëppul 5 Mo. Faaw nga yebal ko su ko sa agence laajee. Su lecture automatique disponible, formulaire bi dafay bindal boppam te yaa mën a soppi champ bu nekk.'
      },
      { title: 'Yokkal ab note', detail: 'Du faaw, bu ëppul 500 caractère.' },
      { title: 'Yónneel', detail: 'Bësal « Déclarer paiement bi ».' }
    ],
    consequences: [
      'Déclaration bi dañu koy sos ci « Mu ngi xaar validation » : sa solde du soppeeku fi ak agence bi dogalul.',
      'Dañuy yégal agence bi ci e-mail su fekkee activer nañu notification boobu ci moom.',
      'Référence transaction Mobile Money, benn yoon rekk lañu ko mën a déclarer ; référence bu ñu jëfandikoo ba noppi dañu koy bañ.',
      'Su fekkee am na ba noppi paiement bu ko jege lool, ab message dafa lay xamal ne agence bi dina saytu.',
      'Mën nga neenal déclaration bi fi ak mingi xaar, ci « Sama déclaration yi ».'
    ],
    faq: [
      {
        q: 'Formulaire bi nee na déclaration bi activeruñu ko.',
        a: 'Sa agence activerul déclaration paiement, walla bindul benn numéro de réception : jokkool ak moom.'
      },
      {
        q: 'Ban montant laa mën a déclarer ?',
        a: 'Montant bu mat ci FCFA, bu positif, te weesuwul plafond bu sa agence (5 000 000 FCFA su ñu tëralul leneen). Ngir paiement partiel, soppil montant bi ñu la joxoon.'
      },
      {
        q: 'Dañu bañ référence bi.',
        a: 'Dafa war a am 4 ba 40 caractère (lettre, chiffre, point, tiret). Su ñu ko déclarer ba noppi, saytul ko walla xool « Sama déclaration yi ».'
      },
      {
        q: 'Lecture automatique bi antuwul.',
        a: 'Du la téye : bindal champ yi yaw ci sa bopp.'
      }
    ],
    permissions: {
      note: 'Déclaration bi disponible rekk su ko sa agence activer, te su fekkee Mobile Money la, mu enregistrer lu mu néew benn numéro de réception.'
    },
    related: [
      { label: 'Numéro de réception Mobile Money yi', helpId: 'portails.locataire.paiements.numeros-reception' },
      { label: 'Sama déclaration yi', helpId: 'portails.locataire.paiements.declarations' }
    ],
    keywords: [
      'déclarer',
      'déclaration',
      'mobile money',
      'référence',
      'capture',
      'preuve',
      'orange money',
      'wave',
      'mtn',
      'moov'
    ]
  },
  {
    id: 'portails.locataire.paiements.numeros-reception',
    kind: 'section',
    title: 'Numéro yi ngir fey ci mobile money',
    summary: 'Numéro Mobile Money yu agence bi yi ngay yónnee sa transfert, ak consigne bu agence bi su amee.',
    howToRead: {
      notes: [
        'Numéro bu nekk dafay wane opérateur bi (Orange Money, MTN MoMo, Moov Money, Wave walla Beneen opérateur) ak, su ko agence bi bindee, ab libellé.',
        '« Copier numéro bi » dafay copier numéro bi ak 10 chiffre yi.',
        '« Consigne agence bi » ab texte la bu agence bi bind ni mu ko bëgge, ni mu nekk lañu koy wane.'
      ]
    },
    steps: [
      { title: 'Def transfert bi', detail: 'Jóge ci sa téléphone, yónneel montant bi ci benn ci numéro yii.' },
      { title: 'Bind référence bi', detail: 'Dencal référence transaction bi nga jot ci SMS.' },
      { title: 'Déclarer', detail: 'Ginaaw loolu bindal formulaire bi ci suuf ak numéro bi nga jëfandikoo.' }
    ],
    consequences: [
      'Bloc bii du tàmbali benn paiement : numéro yi rekk la lay jox.',
      'Transfert Mobile Money bu ñu yónnee ci numéro bu jaarul yoon, ImmoTopia mënu ko delloosi.'
    ],
    faq: [
      {
        q: 'Gisuma benn numéro.',
        a: 'Agence bi enregistrerul benn numéro de réception bu actif : jokkool ak moom, walla feyal ci beneen mode.'
      },
      {
        q: 'Ban numéro laa war a tànn ?',
        a: 'Bu mu mën a doon, su fekkee dinga wax ginaaw loolu ci formulaire bi numéro bi nga jëfandikoo dëgg.'
      },
      {
        q: 'Yónnee naa xaalis bi ci numéro bu jaarul yoon.',
        a: 'Jokkool ci saasi ak sa opérateur ak sa agence.'
      }
    ],
    related: [{ label: 'Déclarer ab paiement', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['numéro', 'mobile money', 'orange money', 'wave', 'mtn', 'moov', 'réception']
  },

  // ---------------------------------------------------------------- Dépôt de garantie
  {
    id: 'portails.locataire.caution',
    kind: 'page',
    title: 'Dépôt de garantie',
    summary:
      'Topp sa dépôt de garantie (caution) : montant bi ñuy xaar, li ñu dugal, li ñu retenu, li ñu delloo walla li ñu confisqué, ak historique mouvement bu nekk.',
    purpose:
      'Dépôt de garantie xaalis la bu ñuy dugal su bail bi di tàmbali ngir fey impayé yi walla yàqu yu mën a am. Écran bii dafay may nga saytu li agence bi yor ak li xew.',
    steps: [
      {
        title: 'Tànn bail bi',
        detail: 'Su amee bail yu actif yu bari, ab sélecteur ci kaw écran bi dafay tànn bi nga bëgg a xool dépôtam.'
      },
      {
        title: 'Jàng chiffre yi',
        detail: 'Ñeenti carte yi dañuy joxe montant cible, collecté, retenu ak disponible.'
      },
      {
        title: 'Xool détail bi',
        detail: 'Carte « Détail dépôt bi » dafay wane it montant yi ñu delloo ak yi ñu confisqué.'
      },
      {
        title: 'Jàngaat mouvement yi',
        detail: 'Tableau « Historique mouvement yi » dafay lim dugal, retenue, delloo walla ajustement bu nekk.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : agence bi mooy enregistrer mouvement yi.',
      'Su sa bail amul dépôt bu ñu enregistrer, écran bi dafay wane « Gisuñu benn dépôt de garantie ».'
    ],
    faq: [
      {
        q: 'Lan la « Montant disponible » di tekki ?',
        a: 'Mooy li agence bi yor ba tey : montant bi ñu dajale, wàññi ci li ñu delloo ak li ñu confisqué.'
      },
      {
        q: 'Lan mooy wuute ci « retenu » ak « confisqué » ?',
        a: 'Xaalis bi ñu retenu dañu ko teg ci wàll di xaar ab dogal ; xaalis bi ñu confisqué dañu ko jël ci dépôt bi ba fàww.'
      },
      {
        q: 'Kañ lañu may delloo sama dépôt ?',
        a: 'Agence bi mooy dogal remboursement yi te enregistrer leen ; application bi joxul benn date.'
      }
    ],
    related: [
      { label: 'Historique mouvement yi', helpId: 'portails.locataire.caution.mouvements' },
      { label: 'Sama bail', helpId: 'portails.locataire.bail' }
    ],
    keywords: ['caution', 'dépôt de garantie', 'remboursement', 'retenue', 'garantie', 'delloo']
  },
  {
    id: 'portails.locataire.caution.indicateurs',
    kind: 'section',
    title: 'Montant yu dépôt bi',
    summary: 'Ñeenti carte : montant cible, montant collecté, montant retenu ak montant disponible.',
    howToRead: {
      notes: [
        'Montant cible : dépôt bi ñuy xaar ni ko sa bail waxe.',
        'Montant collecté : li ñu dugal te enregistrer ko ba noppi.',
        'Montant retenu : wàll wi agence bi teg ci wàll (retenue yi ñu génnagul).',
        'Montant disponible : li ñu dajale, wàññi ci li ñu delloo, wàññi ci li ñu confisqué. Dafay xonk su àggee ci zéro.'
      ]
    },
    faq: [
      {
        q: 'Montant collecté bi yées na montant cible bi.',
        a: 'Des na benn wàll ci dépôt bi bu ñu war a dugal. Jegeel agence bi ngir xam nan nga ko feye.'
      },
      {
        q: 'Ndax montant retenu bi dañu ko wàññi ci disponible bi ?',
        a: 'Déedéet : disponible bi li ñu delloo walla li ñu confisqué rekk lay wàññi. Retenue mooy teg ci wàll, jëlaguñu ko ci dépôt bi.'
      },
      {
        q: 'Fan laa xoolee montant yi ñu delloo ak yi ñu confisqué ?',
        a: 'Ci carte « Détail dépôt bi ».'
      }
    ],
    related: [{ label: 'Détail dépôt bi', helpId: 'portails.locataire.caution.details' }],
    keywords: ['montant cible', 'collecté', 'retenu', 'disponible']
  },
  {
    id: 'portails.locataire.caution.details',
    kind: 'section',
    title: 'Détail dépôt bi',
    summary: 'Tënk bu mat ci sa dépôt : bail, devise ak montant yépp, boole ci li ñu delloo ak li ñu confisqué.',
    howToRead: {
      notes: [
        'Numéro bail bi ak Turu bail bi (dañu koy wane su amee rekk), Devise.',
        'Montant cible, collecté, retenu, bi ñu delloo, confisqué ak disponible, ci FCFA (walla devise bail bi).',
        'Delloo nañu ko : li ñu la delloo. Confisqué : li agence bi jël ba fàww.'
      ]
    },
    faq: [
      {
        q: 'Lu tax ñu confisqué benn xaalis ?',
        a: 'Note mouvement bi, ci historique bi, mingi gëna joxe lu waral. Su ko deful, laaj agence bi mu leeral la.'
      },
      {
        q: 'Ndax mën naa weddi ab montant ?',
        a: 'Application bi mayul ñu weddi : jokkool ak agence bi ak information yu écran bii.'
      },
      {
        q: 'Lan la « Devise » ëmb ?',
        a: 'Xeetu xaalis bi ñu dencee dépôt bi, li ci ëpp FCFA la.'
      }
    ],
    related: [{ label: 'Historique mouvement yi', helpId: 'portails.locataire.caution.mouvements' }],
    keywords: ['remboursé', 'confisqué', 'devise', 'détails', 'delloo']
  },
  {
    id: 'portails.locataire.caution.mouvements',
    kind: 'table',
    title: 'Historique mouvement yu dépôt bi',
    summary:
      'Ligne bu nekk ab mouvement la ci sa dépôt de garantie : dugal, retenue, libération, remboursement, retenue définitive walla ajustement.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Date', description: 'Date ak waxtu mouvement bi ; bësal en-tête bi ngir trier.' },
        { key: 'type', label: 'Type', description: 'Xeetu mouvement bi (xoolal type yi ci suuf).' },
        {
          key: 'amount',
          label: 'Montant',
          description:
            'Montant bi, + (vert) jiitu ko ngir dugal walla ajustement, walla - (rouge) ngir yeneen mouvement yi. Mën nga trier.'
        },
        {
          key: 'payment',
          label: 'Paiement associé',
          description: 'Mode ak montant paiement bi lëkkaloo ak mouvement bi, walla ab tiret (-).'
        },
        {
          key: 'installment',
          label: 'Échéance associée',
          description: 'Période échéance bi lëkkaloo, walla ab tiret (-).'
        },
        { key: 'note', label: 'Note', description: 'Commentaire agence bi, walla ab tiret (-).' }
      ],
      statuses: [
        { value: 'COLLECT', label: 'Collecte', description: 'Xaalis bu ñu dugal ci dépôt bi.' },
        { value: 'HOLD', label: 'Mise en retenue', description: 'Xaalis bu agence bi teg ci wàll.' },
        { value: 'RELEASE', label: 'Libération', description: 'Retenue bu ñu dindi.' },
        { value: 'REFUND', label: 'Remboursement', description: 'Xaalis bu ñu delloo locataire bi.' },
        {
          value: 'FORFEIT',
          label: 'Retenue définitive',
          description: 'Xaalis bu agence bi jël ba fàww.'
        },
        { value: 'ADJUSTMENT', label: 'Ajustement', description: 'Jubbanti montant bi ñu dajale.' }
      ],
      notes: [
        'Recherche bi dafa aju ci note bi, paiement bi ak échéance bi ; filtre yi ñooy Type ak Date.',
        'Bouton « Exporter » dafay génne mouvement yépp, ak montant yi ak seen signe.'
      ]
    },
    faq: [
      {
        q: 'Lu tax ñu wane ab ajustement ak signe + ?',
        a: 'Affichage bi dafay jàppe ajustement yi ni li ñu yokk ci dépôt bi. Note ligne bi dafay leeral correction bi.'
      },
      {
        q: 'Gisuma benn mouvement.',
        a: 'Écran bi dafay wane « Dencuñu benn mouvement » fi ak agence bi bindul benn.'
      },
      {
        q: 'Lan la colonne « Paiement associé » di tekki ?',
        a: 'Dafay wane paiement bi dugal xaalis ci dépôt bi, su amee.'
      }
    ],
    related: [{ label: 'Montant yu dépôt bi', helpId: 'portails.locataire.caution.indicateurs' }],
    keywords: ['mouvement', 'collecte', 'retenue', 'remboursement', 'confiscation', 'ajustement']
  },

  // ---------------------------------------------------------------- Incidents
  {
    id: 'portails.locataire.incidents',
    kind: 'page',
    title: 'Incident yi ak maintenance',
    summary:
      'Écran bi ngir wax ab jafe-jafe ci sa kër (fuite, panne, climatisation...) te topp li agence bi di def ci.',
    purpose:
      'Demande bu nekk dafay nekk « ticket » bu agence bi di topp. Yaa ngi koy toppe ci statut bi te di waxtaan ak agence bi ci commentaire yi.',
    steps: [
      {
        title: 'Tànn bail bi',
        detail: 'Su amee bail yu actif yu bari, tànnal bu kër gi mu aju bala ngay sos demande bi.'
      },
      { title: 'Sos ab demande', detail: 'Bësal « Demande bu bees » te bind formulaire bi.' },
      {
        title: 'Topp lim bi',
        detail:
          'Tableau « Limu ticket yi » dafay joxe statut demande bu nekk ; filtrer ci statut, priorité walla catégorie.'
      },
      {
        title: 'Ubbi ab demande',
        detail: '« Détail » dafay wane fiche bi, nataal yi ak commentaire yi ; mën nga ci yokk ab commentaire.'
      }
    ],
    consequences: [
      'Soo sosee ab demande, dañu koy enregistrer ci saasi ; dañuy yégal agence bi ci e-mail su fekkee activer nañu notification boobu ci moom.',
      'Mën nga jot ab e-mail su statut sa demande soppeeku.',
      'Mënuloo soppi walla far ab demande ci portail bi : ngir jubbanti ko, yokkal ab commentaire.'
    ],
    faq: [
      {
        q: 'Ban priorité laa war a tànn ?',
        a: 'Basse, Moyenne, Haute walla Urgente. Priorité bi ñu jëkk a teg mooy Moyenne ; dencal Urgente ngir mbir yu tar (fuite bu réy, courant bu dagg yépp).'
      },
      {
        q: 'Naka laay jubbantee sama demande ?',
        a: 'Ubbil « Détail » te yokk ab commentaire. Mënuñu soppi demande yi ci portail bi.'
      },
      {
        q: 'Kan mooy gis sama demande yi ?',
        a: 'Yaw ak agence bi. Yaw demande yu sa bail bopp rekk ngay gis.'
      },
      {
        q: 'Lan la « Assigné » di tekki ?',
        a: 'Agence bi dafa jox demande bi ab prestataire ; ci chiffre yi dañu koy lim ni « En cours ».'
      }
    ],
    related: [
      { label: 'Demande bu bees', helpId: 'portails.locataire.incidents.nouvelle-demande' },
      { label: 'Limu ticket yi', helpId: 'portails.locataire.incidents.liste' }
    ],
    keywords: [
      'incident',
      'panne',
      'fuite',
      'réparation',
      'maintenance',
      'ticket',
      'plomberie',
      'électricité',
      'climatisation',
      'jafe-jafe'
    ]
  },
  {
    id: 'portails.locataire.incidents.indicateurs',
    kind: 'section',
    title: 'Indicateur yu maintenance',
    summary: 'Ñeenti carte ñooy lim sa demande yi : total bi, yi ubbiku, yi en cours ak yi résolu.',
    howToRead: {
      notes: [
        'Total ticket yi : sa demande yépp, boole ci yi ñu neenal.',
        'Yi ubbiku : statut « Déclaré ».',
        'En cours : statut « En cours » walla « Assigné ».',
        'Résolus : statut « Résolu ».',
        'Chiffre yii duñu topp filtre tableau bi : dañu aju ci sa demande yépp (ngir bail bi nga tànn su amee yu bari).'
      ]
    },
    faq: [
      {
        q: 'Lu tax total bi méngoowul ak ñetti yeneen yi boole ?',
        a: 'Demande yi « Neenal nañu ko » ci total bi rekk lañu leen lim.'
      },
      {
        q: 'Ndax chiffre yi dañuy topp sama filtre ?',
        a: 'Déedéet, dañuy des noonu filtre bu mu mën a doon.'
      },
      {
        q: 'Naka lañuy wàññee « Yi ubbiku » ?',
        a: 'Compteur boobu dafay wàññeeku su agence bi jëlee demande bi : moom mooy soppi statut bi.'
      }
    ],
    related: [{ label: 'Limu ticket yi', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['total tickets', 'ouverts', 'en cours', 'résolus', 'yi ubbiku']
  },
  {
    id: 'portails.locataire.incidents.liste',
    kind: 'table',
    title: 'Limu ticket yi',
    summary:
      'Ligne bu nekk benn ci sa demande maintenance la, ak catégorie bi, priorité bi, statut bi ak bés bi ñu ko sos.',
    howToRead: {
      columns: [
        { key: 'title', label: 'Titre', description: 'Titre bi nga jox demande bi.' },
        { key: 'category', label: 'Catégorie', description: 'Plomberie, Électricité, Climatisation walla Leneen.' },
        { key: 'priority', label: 'Priorité', description: 'Basse, Moyenne, Haute walla Urgente.' },
        { key: 'status', label: 'Statut', description: 'Fu traitement demande bi tollu.' },
        { key: 'created_at', label: 'Bés bi ñu ko sos', description: 'Bés ak waxtu bi ñu ko sos.' },
        { key: 'actions', label: 'Action yi', description: '« Détail » dafay ubbi fiche demande bi.' }
      ],
      statuses: [
        {
          value: 'DECLARED',
          label: 'Déclaré',
          description: 'Enregistrer nañu sa demande, agence bi jëlagu ko.'
        },
        { value: 'ASSIGNED', label: 'Assigné', description: 'Agence bi jox na ko ab prestataire.' },
        { value: 'IN_PROGRESS', label: 'En cours', description: 'Ñu ngi koy toppatoo.' },
        { value: 'RESOLVED', label: 'Résolu', description: 'Jafe-jafe bi toppatoo nañu ko.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Neenal nañu demande bi.' }
      ],
      notes: [
        'Recherche bi dafa aju ci titre bi ak description bi ; filtre yi ñooy Statut, Priorité ak Catégorie.',
        'Demande yi gëna bees ñoo ci kaw.',
        '« Exporter » dafay génne demande yépp yi méngoo ak sa filtre yi.'
      ]
    },
    faq: [
      {
        q: 'Lu tax sama demande des ci « Déclaré » ?',
        a: 'Agence bi toppatoogul ko. Yokkal ab commentaire ci « Détail » ngir fàttali ko.'
      },
      {
        q: 'Fan laay xoolee nataal yi ma yebal ?',
        a: 'Ci « Détail », wàll wu « Pièce jointe yi ».'
      },
      {
        q: 'Ndax mën naa neenal ab demande ?',
        a: 'Du ci portail bi : laaj ko agence bi ci ab commentaire.'
      }
    ],
    related: [{ label: 'Détail ab ticket', helpId: 'portails.locataire.incidents.detail' }],
    keywords: ['tickets', 'demandes', 'statut', 'priorité', 'catégorie']
  },
  {
    id: 'portails.locataire.incidents.nouvelle-demande',
    kind: 'section',
    title: 'Demande de maintenance bu bees',
    summary: 'Formulaire bi ngir wax ab jafe-jafe ci sa kër, ak description ak nataal.',
    steps: [
      { title: 'Joxal titre', detail: "Faaw nga ko def, ci misaal « Fuite d'eau dans la salle de bain »." },
      { title: 'Tànn catégorie bi', detail: 'Faaw : Plomberie, Électricité, Climatisation walla Leneen.' },
      { title: 'Tànn priorité bi', detail: 'Basse, Moyenne (bi ñu jëkk a teg), Haute walla Urgente.' },
      { title: 'Nettali jafe-jafe bi', detail: 'Faaw : nettali ko ci detail.' },
      {
        title: 'Wax barab bi',
        detail: 'Du faaw, bu ëppul 500 caractère (ci misaal « Chambre principale, côté fenêtre »).'
      },
      { title: 'Yokk ay nataal', detail: 'Image rekk, 10 fichier lu ëpp du ko weesu, te bu nekk bu ëppul 5 Mo.' },
      { title: 'Sosal ticket bi', detail: 'Bësal « Sosal ticket bi ».' }
    ],
    consequences: [
      'Dañuy sos demande bi ci saasi ; dina feeñ ci lim bi ak statut « Déclaré ».',
      'Dañuy yégal agence bi ci e-mail su fekkee activer nañu notification boobu ci moom.',
      'Su amee bail yu bari, demande bi dañu koy lëkkale ak bail bi nga tànn ci kaw écran bi.'
    ],
    faq: [
      {
        q: 'Lu tax ñu bañ sama nataal ?',
        a: 'Image rekk lañu nangu, te bu nekk dafa war a yées 5 Mo.'
      },
      {
        q: 'Ndax mën naa yónnee document PDF ?',
        a: 'Déedéet, image rekk.'
      },
      {
        q: 'Ndax mën naa soppi demande bi ginaaw bu ma ko yónnee ?',
        a: 'Déedéet : yokkal ab commentaire ci « Détail ».'
      }
    ],
    related: [{ label: 'Limu ticket yi', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['nouvelle demande', 'créer un ticket', 'photos', 'priorité', 'catégorie', 'nataal']
  },
  {
    id: 'portails.locataire.incidents.detail',
    kind: 'section',
    title: 'Détail ab ticket',
    summary: 'Fiche ab demande : fu mu tollu, description bi, nataal yi ak commentaire yi ñu weccee ak agence bi.',
    howToRead: {
      notes: [
        'Ci kaw : Statut, Priorité, Catégorie, Bés bi ñu ko sos, Propriété, Description ak, su amee, Détail localisation bi.',
        'Pièce jointe yi : sa nataal yi, mën nga leen yebbi ; wàll wi du feeñ lu dul su amee.',
        'Commentaire yi : titre bi dafay wax seen lim. Commentaire agence bi dafa am turu gestionnaire bi walla « Gestionnaire »; sa bos dafa am sa tur walla « Locataire ».'
      ]
    },
    steps: [
      { title: 'Jàng commentaire yi', detail: 'Lim bi dale ko ci bi gëna màgget ba ci bi gëna bees.' },
      { title: 'Bind', detail: 'Bindal sa message ci « Yokkal ab commentaire... ».' },
      {
        title: 'Yónnee',
        detail: 'Bësal « Yokkal ab commentaire » ; bouton bi dafay des gris fi ak champ bi amul dara.'
      }
    ],
    consequences: [
      'Commentaire bu ñu yónnee ba noppi mënatuloo ko soppi walla far ci portail bi.',
      'Dañuy yeesal lim bi ak compteur yi ginaaw bu ñu yónnee.'
    ],
    faq: [
      {
        q: 'Ndax agence bi dina gis sama commentaire ?',
        a: 'Waaw, dañu koy yokk ci ticket bi agence bi di topp.'
      },
      {
        q: 'Ndax mën naa yokk ab nataal ginaaw ?',
        a: 'Du ci palanteer bii : nataal yi, su ngay sos demande bi lañu leen di boole.'
      },
      {
        q: 'Sama commentaire am na njuumte.',
        a: 'Yónneel beneen commentaire ngir jubbanti ko.'
      }
    ],
    related: [{ label: 'Limu ticket yi', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['commentaire', 'ticket', 'pièces jointes', 'photos', 'nataal']
  },

  // ---------------------------------------------------------------- Documents
  {
    id: 'portails.locataire.documents',
    kind: 'page',
    title: 'Document location',
    summary:
      'Document yépp yi ñu defar ci sa bail (contrat, avenant, quittance, reçu de dépôt, relevé), ñu leen xaaj ci type te mën nga leen yebbi.',
    purpose:
      'Fii ngay fekk document yi agence bi defar ci sa bail yi. Dafay am njariñ ngir firndeel sa domicile walla sa paiement yi.',
    steps: [
      {
        title: 'Seet',
        detail: 'Bindal ab tur, numéro walla type ci champ recherche bi (dañu koy wane su amee document rekk).'
      },
      { title: 'Xool type bi', detail: 'Carte bu nekk dafay boole benn type document te wax ñaata lañu.' },
      { title: 'Yebbi', detail: 'Bësal « Yebbil » ci ndijooru document bi nga bëgg.' }
    ],
    consequences: [
      'Écran bi xool rekk nga ci mën : mënuloo ci yokk walla far benn document.',
      'Document yi agence bi neenal duñu leen wane.'
    ],
    faq: [
      {
        q: 'Gisuma sama quittance.',
        a: 'Dafay feeñ fii su ko agence bi defaree. Su ko deful, laaj ko agence bi.'
      },
      {
        q: 'Bouton « Yebbil » bi dafa gris.',
        a: 'Document bi amul fichier bu disponible léegi.'
      },
      {
        q: 'Lan la « Final » walla « Brouillon » di tekki ?',
        a: '« Final » document bu mujj la ; « Brouillon », agence bi dogalagul ci.'
      }
    ],
    related: [{ label: 'Sama bail', helpId: 'portails.locataire.bail' }],
    keywords: ['documents', 'quittance', 'contrat', 'avenant', 'reçu', 'télécharger', 'yebbi']
  },
  {
    id: 'portails.locataire.documents.liste',
    kind: 'section',
    title: 'Document yi ci seen type',
    summary: 'Benn carte ci type document bu nekk, ak limu document yi, seen statut ak date bi ñu leen génne.',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: 'Brouillon', description: 'Document bi mujjagul.' },
        { value: 'FINAL', label: 'Final', description: 'Document bi mujj na.' },
        { value: 'VOID', label: 'Neenal nañu ko', description: 'Document bu ñu neenal : du feeñ ci portail bi.' }
      ],
      notes: [
        'Type yi : Contrat de bail, Avenant, Quittance de loyer, Quittance, Reçu de dépôt, Relevé, Leneen. Chiffre bi ci wetu titre bi mooy limu document yu type boobu.',
        'Document bu amul titre walla numéro, « Document » lañu koy tudde, topp ci ab code bu gàtt.',
        'Recherche bi dafa aju ci tur, numéro ak type. « Amul benn résultat » dafay feeñ su amul lu méngoo, ak anam wu nga mën a fare recherche bi.'
      ]
    },
    faq: [
      {
        q: 'Lu tax recherche bi réer ?',
        a: 'Dañu koy wane rekk su amee lu mu néew benn document.'
      },
      {
        q: 'Ndax fichier bi dafa am benn format saa yu nekk ?',
        a: 'Déedéet : fichier bi dañu koy denc ak formatam bu njëkk (ci misaal PDF walla Word).'
      },
      {
        q: 'Sama document feeñ na ñaari yoon.',
        a: 'Mën na doon ñaari document yu wuute (ci misaal ab quittance ak duplicata bi). Saytul seen numéro ak seen date.'
      }
    ],
    related: [{ label: 'Document yu xëtu Sama bail', helpId: 'portails.locataire.bail.documents' }],
    keywords: ['documents', 'type', 'statut', 'recherche']
  }
];

export default entries;
