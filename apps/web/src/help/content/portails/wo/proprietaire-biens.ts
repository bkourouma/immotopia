import type { HelpEntry } from '../../../types';

/** Zone « proprietaire-biens » du module « portails » (wo) : bien, bail, revenu, échéance ak paiement yu propriétaire bi. */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------- Accueil
  {
    id: 'portails.proprietaire.accueil',
    kind: 'page',
    title: 'Accueil portail propriétaire bi',
    summary:
      'Sa tableau de bord bu propriétaire : fi sa bien yi tollu, sa revenu yi, échéance yi ci topp, paiement yi ñu mujj jot ak incident yu mujj yi. Mooy écran bi ngay jëkk a xool ngir topp sa patrimoine bi nga dénk agence bi.',
    purpose:
      'Portail bi dafay may nga topp sa bien yi te doo woo agence bi. Chiffre yi, ci bien, bail ak paiement yi agence bi enregistrer ci sa tur lañu bawoo : bien yi ñu boole ci yaw rekk ngay gis.',
    steps: [
      {
        title: 'Xool fi sa bien yi tollu',
        detail:
          "Carte yi ci kaw dañuy lim sa bien yi, yi ñu luwe, yi disponible walla yi ci maintenance, ak taux d'occupation bi."
      },
      {
        title: 'Xool sa revenu yi',
        detail:
          'Carte « Revenu weer wii », « Revenu at mii » ak « Revenu weer wi weesu » dañuy boole paiement yi ñu jot.'
      },
      {
        title: 'Waajal paiement yi ci topp',
        detail: 'Carte « Paiement yiy ñëw » dafay lim 5 échéance yi ci topp yu ñu war a fey.'
      },
      {
        title: 'Saytu li ñu jot',
        detail:
          'Carte « Paiement yu yàggul » dafay lim 5 paiement yu mujj yi ñu jot, « Ticket de maintenance yu yàggul » di lim 5 incident yu mujj yi.'
      },
      {
        title: 'Yeesal',
        detail: 'Bouton « Yeesal » dafay yeesal donnée yépp yi ci écran bi.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : dara lu nga ci def du soppi sa bien yi, sa bail yi walla sa paiement yi.',
      'Montant yi, xaalis bi ñu jot ci locataire yi lañu. Waxuñu li la agence bi delloo ba noppi.'
    ],
    faq: [
      {
        q: 'Lu tax benn bien nekkul ci sama tableau de bord ?',
        a: 'Bien yi agence bi boole ci yaw rekk ñooy feeñ : bien yi nga moom, bien yi ci mandat de gestion bu dox, walla bien yi ñu luwe ci bail bu lay wone ni propriétaire. Su amee bien bu ci manque, jokkool ak sa agence.'
      },
      {
        q: 'Ndax dépôt de garantie bi dafa bokk ci revenu yi ?',
        a: 'Déedéet. Dépôt de garantie, xaalis bu ñu denc ci turu locataire bi la : duñu ko mës a lim ci sa revenu. Écran « Dépôt de garantie yi » ngay toppe.'
      },
      {
        q: 'Am chiffre bu baaxul. Lan laa war a def ?',
        a: 'Yaw ci sa bopp mënuloo ko jubbanti : jokkool ak sa agence, moom mooy yor donnée yu sa bail yi ak sa paiement yi.'
      }
    ],
    permissions: {
      roles: ['Propriétaire'],
      note: 'Écran bu portail propriétaire bi. Dafay wane bien yi agence bi boole ci sa compte rekk.'
    },
    related: [
      { label: 'Sama propriété yi', helpId: 'portails.proprietaire.biens' },
      { label: 'Revenu yi', helpId: 'portails.proprietaire.revenus' },
      { label: 'Échéance yi', helpId: 'portails.proprietaire.echeances' },
      { label: 'Paiement yi', helpId: 'portails.proprietaire.paiements' }
    ],
    keywords: [
      'tableau de bord',
      'accueil',
      'propriétaire',
      'portefeuille',
      'revenus',
      'occupation',
      'portail',
      'kër',
      'xaalis'
    ],
    tour: {
      autoStart: true,
      steps: [
        {
          target: 'proprietaire-portefeuille',
          title: 'Sa bien yépp ci benn xool',
          description:
            'Carte bii dafay lim bien yépp yi ñu boole ci yaw. Ci wet gi, dinga gis ñaata ñoo ci ñu luwe, ñaata ñoo disponible walla ñu nekk ci maintenance.'
        },
        {
          target: 'proprietaire-occupation',
          title: "Taux d'occupation bi",
          description: 'Mooy wàll ci sa bien yi am bail bu dox. Lu gëna jege 100 %, sa bien yu amul kenn gëna néew.'
        },
        {
          target: 'proprietaire-revenus-mois',
          title: 'Sa revenu yu weer wi',
          description:
            'Montant bii dafay boole paiement loyer yi ñu jot weer wii ci sa bien yi. Dépôt de garantie bi bokku ci.'
        },
        {
          target: 'proprietaire-prochains-paiements',
          title: 'Échéance yi ci topp',
          description:
            'Lii mooy 5 échéance yi ci topp yu ñu war a fey, ak bien bi, locataire bi ak date bi. Détail bu mat baa ngi ci « Échéance yi ».'
        },
        {
          target: 'proprietaire-paiements-recents',
          title: 'Paiement yi ñu mujj jot',
          description:
            'Ligne bu nekk paiement bu antu la, ak montant bi, méthode bi ak date bi. Historique bi yépp a ngi ci « Paiement yi ».'
        }
      ]
    }
  },
  {
    id: 'portails.proprietaire.accueil.portefeuille',
    kind: 'section',
    title: 'Indicateur yu sa portefeuille',
    summary:
      "Juróomi carte ñoo tënk fi sa bien yi tollu : total bi, yi ñu luwe, yi disponible walla yi ci maintenance, ak taux d'occupation bi.",
    howToRead: {
      notes: [
        'Total propriété yi : bien yépp yi agence bi boole ci yaw.',
        'Yi ñu luwe : bien yi am bail actif. Bail bi mooy dëggal : bien bu ñu bind « Loué » waaye amul bail actif, duñu ko lim ni ñu luwe na ko.',
        'En maintenance : bien yi amul bail actif te seen statut di « En révision ».',
        'Disponible : bien yi amul bail actif, te nekkuñu ci maintenance, jaayuñu leen, archivéwuñu leen te duñu brouillon.',
        "Taux d'occupation : limu bien yi ñu luwe, séddale ko ci total bi, ci pourcentage ak benn décimale (ci misaal 66,7 %).",
        'Bien bu ñu jaay, bu archivé walla bu brouillon dañu koy lim ci total bi waaye du ci ñetti carte yeneen yi : kon seen somme mën na gëna néew total bi.'
      ]
    },
    faq: [
      {
        q: 'Lu tax « Yi ñu luwe » ak « Disponible » matuñu total bi ?',
        a: 'Bien yi ci maintenance, yi ñu jaay, yi archivé walla yi brouillon, dañu leen di lim ci seen wàll walla duñu leen lim dara. « Total propriété yi » rekk a leen boole ñoom ñépp.'
      },
      {
        q: 'Sama bien lañu luwe waaye mingi feeñ ni disponible. Lu tax ?',
        a: 'Écran bi ci bail bi lay wékku : su amul bail actif bu ñu boole ak bien bi, duñu ko lim ni ñu luwe na ko. Laajal sa agence mu saytu bail bi.'
      },
      {
        q: 'Fan laa mën a gise limu sama bien yi ?',
        a: 'Ubbil « Sama propriété yi » ci menu bi.'
      }
    ],
    related: [{ label: 'Sama propriété yi', helpId: 'portails.proprietaire.biens' }],
    keywords: ['total', 'louées', 'disponibles', 'maintenance', 'taux', 'occupation', 'portefeuille', 'yi ñu luwe']
  },
  {
    id: 'portails.proprietaire.accueil.revenus',
    kind: 'section',
    title: 'Indicateur yu revenu',
    summary: 'Ñetti carte ñoo boole loyer yi ñu jot ci sa bien yi : weer wii, at mii ak weer wi weesu.',
    howToRead: {
      notes: [
        'Revenu weer wii : paiement yu antu yi seen date nekk ci weer wii ñu nekk.',
        'Revenu at mii : paiement yu antu yi dale ko ci 1er janvier ci at mii ñu nekk.',
        'Revenu weer wi weesu : paiement yu antu yu weer wi weesu.',
        'Paiement yi ñu jëfandikoo ngir def dépôt de garantie, duñu leen lim : du revenu.',
        'Lii montant yi locataire yi fey lañu, ni ñu ko enregistrer. Waxuñu li la agence bi delloo.'
      ]
    },
    faq: [
      {
        q: 'Benn paiement ci weer wi nekkul ci « Revenu weer wii ». Lu tax ?',
        a: 'Paiement yu antu rekk lañuy lim, ci date bi ñu antoo. Paiement bu ngi xaar validation, limaguñu ko.'
      },
      {
        q: 'Fan laa mën a gise détail bi ci weer wu nekk ak ci bien bu nekk ?',
        a: 'Ubbil « Revenu yi » ci menu bi : dinga fa fekk graphique bu weer wu nekk ak tableau bu propriété bu nekk.'
      },
      {
        q: 'Lu tax revenu yu at yi weesu nekkuñu fii ?',
        a: 'Écran bii dafay wane ñetti période yu mujj yi rekk. Écran « Revenu yi » dafay joxe total bi dale ko ci ndoorte li ak weer yi ci juróomi at yi mujj.'
      }
    ],
    related: [{ label: 'Revenu yi', helpId: 'portails.proprietaire.revenus' }],
    keywords: ['revenus', 'loyers encaissés', 'mois', 'année', 'revenu', 'weer', 'at']
  },
  {
    id: 'portails.proprietaire.accueil.prochains-paiements',
    kind: 'section',
    title: 'Paiement yiy ñëw',
    summary: '5 échéance loyer yi ci topp yu ñu war a fey ci sa bien yi, li dale ci bi gëna jege ba bi gëna sore.',
    howToRead: {
      notes: [
        'Ligne bu nekk dafay wane montant échéance bi, statut bi « Li ñu war a fey », bien bi, locataire bi, période bi (at-weer) ak date échéance bi.',
        'Montant bi mooy total échéance bi : loyer, charge yi, yeneen frais ak pénalité su amee.',
        'Échéance yi « Li ñu war a fey » yu seen date weesagul rekk ñooy feeñ fii. Échéance bu en retard walla bu ñu fey ci benn wàll ba noppi du ci lim bi : mingi ci écran « Échéance yi ».',
        '« Amul benn échéance buy ñëw » dafay feeñ su fekkee amul benn.'
      ]
    },
    faq: [
      {
        q: 'Fan laa mën a gise échéance yi en retard ?',
        a: 'Ci « Échéance yi » : carte « En retard » dafay lim leen te tableau bi dafay may nga filtrer ci statut boobu.'
      },
      {
        q: 'Ndax lim bii dafay wane lu ëpp 5 échéance ?',
        a: 'Déedéet, 5 yi gëna jege rekk. Ngir lim bu mat, ubbil « Échéance yi ».'
      },
      {
        q: 'Ndax montant bi mooy li ma war a jot ?',
        a: 'Déedéet, mooy li locataire bi war a fey ci échéance bi. Boolewul li agence bi di delloo.'
      }
    ],
    related: [{ label: 'Échéance yi', helpId: 'portails.proprietaire.echeances' }],
    keywords: ['échéances à venir', 'loyer à payer', 'prochaine échéance', 'échéance', 'loyer', 'fey']
  },
  {
    id: 'portails.proprietaire.accueil.paiements-recents',
    kind: 'section',
    title: 'Paiement yu yàggul',
    summary: '5 paiement loyer yu mujj yi ñu jot ci sa bien yi, li dale ci bi gëna bees ba bi gëna yàgg.',
    howToRead: {
      notes: [
        'Ligne bu nekk dafay wane montant bi, méthode bi (Espèces, Virement bancaire, Chèque, Mobile Money, Prélèvement bancaire, Carte walla Leneen), bien bi, locataire bi ak date bi.',
        'Paiement yu antu rekk ñoo ci lim bi, dépôt de garantie bokku ci.',
        '« Amul benn paiement bu yàggul » dafay feeñ su fekkee amul benn.'
      ]
    },
    faq: [
      {
        q: 'Fan laa mën a gise paiement yépp ?',
        a: 'Ci écran « Paiement yi » : dafay joxe recherche, filtre, export ak détail paiement bu nekk.'
      },
      {
        q: 'Benn paiement bu locataire bi def nekkul fii. Lu tax ?',
        a: 'Xëy na mingi xaar validation bu agence bi. Dafay feeñ fii su ñu ko enregistrer ni antu na.'
      },
      {
        q: 'Lu tax date bi dafay ànd ak bés bi yépp ?',
        a: 'Mooy date bi paiement bi antu, ñu bind ko ci mbind mu mat.'
      }
    ],
    related: [{ label: 'Paiement yi', helpId: 'portails.proprietaire.paiements' }],
    keywords: ['paiements reçus', 'derniers paiements', 'encaissements', 'paiement yu yàggul']
  },
  {
    id: 'portails.proprietaire.accueil.incidents',
    kind: 'section',
    title: 'Ticket de maintenance yu yàggul',
    summary: '5 incident yu mujj yi ñu déclarer ci sa bien yi, li dale ci bi gëna bees ba bi gëna yàgg.',
    howToRead: {
      notes: [
        'Ligne bu nekk dafay wane titre ticket bi, statut bi, bien bi mu soxal ak date bi ñu ko sosee.',
        'Statut « En cours » ak « Résolu » dañu leen traduire. Yeneen statut mën nañu feeñ ni leen système bi enregistrer.',
        '« Amul benn ticket bu yàggul » dafay feeñ su fekkee amul benn.'
      ]
    },
    faq: [
      {
        q: 'Fan laa mën a gise détail benn incident ?',
        a: 'Ci écran « Maintenance » bu portail bi, di lim incident yépp yu sa bien yi.'
      },
      {
        q: 'Ndax mën naa déclarer ab incident ci écran bii ?',
        a: 'Déedéet, carte bii xool rekk nga ci mën.'
      },
      {
        q: 'Ñaata incident lañuy wane ?',
        a: '5 yi gëna bees, statut yépp boole ci.'
      }
    ],
    related: [{ label: 'Maintenance', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['maintenance', 'incident', 'ticket', 'réparation', 'defar', 'jafe-jafe']
  },

  // ------------------------------------------------------------------ Biens
  {
    id: 'portails.proprietaire.biens',
    kind: 'page',
    title: 'Sama propriété yi',
    summary:
      'Limu sa bien yi ci ay carte, ak seen statut, seen type ak, su amee, bail actif bi. Écran bii dafay may nga seet ab bien te ubbi fiche bi.',
    purpose:
      'Foofu ngay gise bien yépp yi agence bi boole ci yaw : bien yi nga moom, bien yi ci mandat de gestion bu dox, walla bien yi ñu luwe ci bail bu nga nekk propriétaire.',
    steps: [
      {
        title: 'Jàng carte yi ci kaw',
        detail: 'Dañuy lim sa bien yépp, lu recherche bi di doon bu mu doon.'
      },
      {
        title: 'Seet ab bien',
        detail:
          'Bindal ci « Seetal » ab wàll ci adresse bi walla ci turu locataire bi. Filtre « Statut », « Type de propriété » ak « Mode de transaction » dañuy gëna xatal lim bi.'
      },
      { title: 'Ubbil fiche bi', detail: 'Bësal « Xoolal détail yi » ci suufu carte bien bi.' },
      {
        title: 'Dellu ci lim bi yépp',
        detail: 'Jëfandikool « Faral critère yi » su fekkee amul benn bien bu méngoo.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : mënuloo yokk, soppi walla far ab bien.',
      'Carte yi 12 ci 12 lañuy feeñ, ak pagination ngir gis yi ci topp.'
    ],
    faq: [
      {
        q: 'Lu tax bien bu ñu bind « Loué » di feeñ « Disponible » ?',
        a: 'Carte bi ci bail bi lay wékku : bien bu amul bail actif dafay feeñ « Disponible », doonte statut bi ñu enregistrer « Loué » la.'
      },
      {
        q: 'Naka laa mën a yokke walla jubbanti ab bien ?',
        a: 'Mënuloo ko def fii. Jokkool ak sa agence, moom mooy yor fiche bien bu nekk.'
      },
      {
        q: 'Fan laa mën a gise loyer ak paiement yu benn bien ?',
        a: 'Ubbil fiche bi : onglet « Bail actif » ak « Statistique revenu yi » dañu leen di detailler.'
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Dafay wane bien yi ñu boole ci sa compte rekk.' },
    related: [
      { label: 'Fiche ab bien', helpId: 'portails.proprietaire.bien-detail' },
      { label: 'Sama bail yi', helpId: 'portails.proprietaire.baux' }
    ],
    keywords: ['biens', 'propriétés', 'immeubles', 'logements', 'patrimoine', 'cartes', 'kër']
  },
  {
    id: 'portails.proprietaire.biens.indicateurs',
    kind: 'section',
    title: 'Indicateur yu sa bien yi',
    summary: 'Ñeenti carte ñoo lim sa bien yi : total bi, yi ñu luwe, yi disponible walla yi ci maintenance.',
    howToRead: {
      notes: [
        'Total : sa bien yépp, boole ci yi recherche bi nëbb.',
        'Yi ñu luwe : bien yi am bail actif.',
        'Disponible : bien yi amul bail actif, te nekkuñu ci maintenance, jaayuñu leen, archivéwuñu leen te duñu brouillon.',
        'En maintenance : bien yi amul bail actif te seen statut di « En révision ».',
        'Bien bu ñu jaay, bu archivé walla bu brouillon dañu koy lim ci total bi rekk.'
      ]
    },
    faq: [
      {
        q: 'Lu tax total bi gëna bari somme yeneen carte yi ?',
        a: 'Bien bu ñu jaay, bu archivé walla bu brouillon dañu koy lim ci total bi rekk.'
      },
      {
        q: 'Kañ lañuy lim ab bien ci « Disponible » ?',
        a: 'Su amul bail actif te nekkul ci maintenance, jaayuñu ko, archivéwuñu ko te du brouillon.'
      },
      {
        q: 'Ndax total bi dafay soppeeku su ma bindee recherche ?',
        a: 'Déedéet : total bi dafay lim sa bien yépp, boole ci yi recherche bi nëbb.'
      }
    ],
    related: [{ label: 'Indicateur yu accueil', helpId: 'portails.proprietaire.accueil.portefeuille' }],
    keywords: ['total', 'louées', 'disponibles', 'maintenance', 'yi ñu luwe']
  },
  {
    id: 'portails.proprietaire.biens.liste',
    kind: 'section',
    title: 'Carte yu sa bien yi',
    summary:
      'Benn carte ci bien bu nekk, ak adresse bi, statut bi, type bi, mode de transaction yi ak bail actif bi. Recherche bi ak filtre yi ñu ngi ci kaw.',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: 'Brouillon', description: 'Agence bi mingi waajal bien bi.' },
        {
          value: 'UNDER_REVIEW',
          label: 'En révision',
          description: 'Agence bi mingi saytu bien bi.'
        },
        { value: 'AVAILABLE', label: 'Disponible', description: 'Bien bi amul kenn te mën nañu ko luwe.' },
        { value: 'RESERVED', label: 'Réservé', description: 'Bien bi réservé nañu ko.' },
        { value: 'UNDER_OFFER', label: 'Sous offre', description: 'Am na offre bu dox ci bien bi.' },
        { value: 'RENTED', label: 'Loué', description: 'Bien bi luwe nañu ko.' },
        { value: 'SOLD', label: 'Jaay nañu ko', description: 'Bien bi jaay nañu ko.' },
        { value: 'ARCHIVED', label: 'Archivé', description: 'Bien bi actifatul.' }
      ],
      notes: [
        'Type bien yi : Appartement, Kër / Villa, Studio, Duplex / Triplex, Néeg / Colocation, Bureau, Boutique / Commercial, Entrepôt / Industriel, Terrain, Immeuble, Parking / Box, Lot programme neuf.',
        'Mode de transaction yi : Njaay, Location, Location courte durée.',
        'Cadre « Bail actif » dafay joxe locataire bi ak loyer weer wu nekk. Su amul bail actif, bien bu disponible dafay wane « Propriété disponible ».',
        'Filtre « Statut » dafay wékku ci statut bi ñu enregistrer ci bien bi, fekk carte bi mingi wane « Disponible » ci bien bu ñu bind « Loué » te amul bail actif.',
        'Critère yu recherche bi : adresse ak turu locataire bi, statut, type de propriété ak mode de transaction.'
      ]
    },
    faq: [
      {
        q: 'Naka laa mën a fekke ab bien bu leer ?',
        a: 'Bindal ab wàll ci adresseam walla turu locataire bi ci « Seetal ».'
      },
      {
        q: 'Lan la « Xoolal détail yi » di def ?',
        a: 'Dafay ubbi fiche bien bi yépp, ak onglet yi.'
      },
      {
        q: 'Lu tax ab carte amul loyer ?',
        a: 'Loyer bi ci bail actif bi lay bawoo. Su amul bail actif ci bien bi, benn loyer du feeñ.'
      }
    ],
    related: [{ label: 'Fiche ab bien', helpId: 'portails.proprietaire.bien-detail' }],
    keywords: ['carte', 'recherche', 'filtre', 'statut du bien', 'type de bien', 'seet']
  },

  // ------------------------------------------------------------ Fiche d'un bien
  {
    id: 'portails.proprietaire.bien-detail',
    kind: 'page',
    title: 'Fiche ab bien',
    summary:
      'Fiche bu mat bu benn ci sa bien yi, ci juróomi onglet : information yi, bail actif bi, historique bail yi, statistique revenu yi ak historique de maintenance.',
    purpose:
      'Foofu ngay toppe benn bien : ku ci dëkk, li muy indi ak li ci xew. Chiffre yi, ci bail ak paiement yi agence bi enregistrer lañu bawoo.',
    steps: [
      { title: 'Tànnal benn onglet', detail: 'Onglet bi nga mujj ubbi, adresse page bi dafay denc ko.' },
      {
        title: 'Jàng bail actif bi',
        detail: 'Onglet « Bail actif » dafay joxe locataire bi, date yi, loyer bi ak charge yi.'
      },
      {
        title: 'Xool revenu yi',
        detail: 'Onglet « Statistique revenu yi » dafay joxe total bi ñu jot, weer wii ñu nekk ak moyenne weer wu nekk.'
      },
      { title: 'Dellu ci lim bi', detail: 'Bouton « Dellul » dafay delloo la ci « Sama propriété yi ».' }
    ],
    consequences: ['Écran bii xool rekk nga ci mën : mënuloo ci soppi dara.'],
    faq: [
      {
        q: 'Lu tax onglet « Bail actif » bi amul dara ?',
        a: 'Bien bi amul bail bu dox. Bail yi jeex ñu ngi ci « Historique bail yi ».'
      },
      {
        q: 'Fan laa mën a gise photo ak document yu bien bi ?',
        a: 'Écran bii du leen wane. Document yu sa bail yi, ñu ngi ci écran « Document yi » bu portail bi.'
      },
      {
        q: 'Message « Amuloo sañ-sañ » dafa feeñ. Lu tax ?',
        a: 'Bien bi booleeluñu ko ci sa compte. Jokkool ak sa agence.'
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Bien yi ñu boole ci sa compte rekk a ko mën a ubbi.' },
    related: [
      { label: 'Sama propriété yi', helpId: 'portails.proprietaire.biens' },
      { label: 'Document yi', helpId: 'portails.proprietaire.documents' }
    ],
    keywords: ['fiche', 'détail du bien', 'bien', 'onglets', 'kër']
  },
  {
    id: 'portails.proprietaire.bien-detail.informations',
    kind: 'section',
    title: 'Information propriété bi',
    summary: 'Li bien bi di : adresse, type, statut, mode de transaction ak description.',
    howToRead: {
      notes: [
        'Statut : Brouillon, Ñu ngi koy saytu, Disponible, Réservé, Sous offre, Loué, Jaay nañu ko walla Archivé. Statut bi ñu enregistrer la, mën na wuute ak bu carte bi ci « Sama propriété yi ».',
        'Mode de transaction yi : Njaay, Location, Location courte durée.',
        'Titre bien bi mingi feeñ ci kaw page bi, ci suufu bouton « Dellul ».'
      ]
    },
    faq: [
      {
        q: 'Lu tax statut bi wuute ak bu carte bi ?',
        a: 'Fii statut bi ñu enregistrer lañuy wane, te mën na wuute ak bu carte bi ci « Sama propriété yi ».'
      },
      {
        q: 'Yan statut la ab bien mën a am ?',
        a: 'Brouillon, Ñu ngi koy saytu, Disponible, Réservé, Sous offre, Loué, Jaay nañu ko walla Archivé.'
      },
      { q: 'Fan laa mën a gise titre bien bi ?', a: 'Ci kaw page bi, ci suufu bouton « Dellul ».' }
    ],
    related: [{ label: 'Carte yu sa bien yi', helpId: 'portails.proprietaire.biens.liste' }],
    keywords: ['adresse', 'type', 'description', 'caractéristiques', 'information']
  },
  {
    id: 'portails.proprietaire.bien-detail.bail-actif',
    kind: 'section',
    title: 'Bail actif bu bien bi',
    summary: 'Bail bi dox ci bien bii : locataire principal, date yi, loyer, charge yi ak co-locataire yi.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Actif', description: 'Bail bi mingi dox.' },
        { value: 'SUSPENDED', label: 'Suspendu', description: 'Agence bi dafa taxawal bail bi ci jamono.' },
        { value: 'DRAFT', label: 'Brouillon', description: 'Bail bi waajal nañu ko waaye doxagul.' }
      ],
      notes: [
        '« Non définie » ci palaasu date jeexal dafay tekki ne amul date jeexal bu ñu enregistrer.',
        'Loyer weer wu nekk ak Charges, montant yu bail bi lañu, ci FCFA.',
        'Co-locataire yi, su amee, ñu ngi leen lim ci suufu tableau bi.'
      ]
    },
    faq: [
      {
        q: 'Lan la « Non définie » di tekki ci palaasu date jeexal bi ?',
        a: 'Amul benn date jeexal bu ñu enregistrer ci bail bii.'
      },
      { q: 'Fan laa mën a gise co-locataire yi ?', a: 'Ci suufu tableau bi, su bail bi amee ay co-locataire.' },
      {
        q: 'Ci ban unité lañu bind montant yi ?',
        a: 'Ci FCFA : « Loyer weer wu nekk » ak « Charges » montant yu bail bi lañu.'
      }
    ],
    related: [{ label: 'Fiche ab bail', helpId: 'portails.proprietaire.bail-detail' }],
    keywords: ['bail en cours', 'locataire', 'loyer', 'charges', 'co-locataires', 'bail']
  },
  {
    id: 'portails.proprietaire.bien-detail.historique-baux',
    kind: 'section',
    title: 'Historique bail yu bien bi',
    summary: 'Bail yu yàgg yu bien bii, ak locataire bi, période bi ak loyer bi. Mën nga seet ci turu locataire bi.',
    howToRead: {
      notes: [
        'Bail yi jeex rekk lañuy lim, ak statut « Jeex na ».',
        'Ligne bu nekk dafay wane locataire bi, période bi « Dale ko ci … ba … » ak loyer weer wu nekk.',
        'Su amul date jeexal, dafay feeñ « N/A ».'
      ]
    },
    faq: [
      { q: 'Yan bail ñooy feeñ fii ?', a: 'Bail yi jeex rekk, ak statut « Jeex na ».' },
      {
        q: 'Lu tax « N/A » nekk ci palaasu date jeexal bi ?',
        a: 'Amul benn date jeexal bu ñu enregistrer ci bail bii.'
      },
      {
        q: 'Naka laa mën a fekke ab locataire bu yàgg ?',
        a: 'Jëfandikool recherche bi ci turu locataire bi, bi nekk ci wàll wii.'
      }
    ],
    related: [{ label: 'Sama bail yi', helpId: 'portails.proprietaire.baux' }],
    keywords: ['anciens baux', 'locataires précédents', 'historique', 'bail yu yàgg']
  },
  {
    id: 'portails.proprietaire.bien-detail.revenus',
    kind: 'section',
    title: 'Statistique revenu yu bien bi',
    summary:
      'Ñetti chiffre ci loyer yi ñu jot ci bien bii : total bi ñu jot, weer wii ñu nekk ak moyenne weer wu nekk.',
    howToRead: {
      notes: [
        'Total bi ñu jot : paiement yu antu yépp ci bien bii dale ko ci ndoorte li, dépôt de garantie bokku ci.',
        'Weer wii : paiement yu antu yu weer wii ñu nekk.',
        'Moyenne weer wu nekk : total bi ñu jot, séddale ko ci limu weer yi weesu dale ko ci paiement bu njëkk bi (ci période yu 30 fan, du wàññeeku benn weer).',
        'Lii xaalis bi ñu jot ci locataire bi la, du reversement yu agence bi.'
      ]
    },
    faq: [
      {
        q: 'Lu tax moyenne bi néew ?',
        a: 'Dafay séddale total bi ci weer yépp dale ko ci paiement bu njëkk bi, boole ci weer yu amul paiement.'
      },
      {
        q: 'Ndax dépôt de garantie bi dañu koy lim ?',
        a: 'Déedéet, duñu ko mës a lim ci revenu yi.'
      },
      {
        q: 'Fan laa mën a gise revenu yu sama bien yépp ?',
        a: 'Ci écran « Revenu yi » ci menu bi.'
      }
    ],
    related: [{ label: 'Revenu yi', helpId: 'portails.proprietaire.revenus' }],
    keywords: ['total reçu', 'moyenne mensuelle', 'revenus du bien', 'revenu', 'weer']
  },
  {
    id: 'portails.proprietaire.bien-detail.maintenance',
    kind: 'section',
    title: 'Historique de maintenance bu bien bi',
    summary:
      'Incident yi ñu déclarer ci bien bii, li dale ci bi gëna bees ba bi gëna yàgg, ak recherche ci titre, catégorie walla statut.',
    howToRead: {
      notes: [
        'Ligne bu nekk dafay wane titre bi, statut bi, catégorie bi, priorité bi ak date bi ñu ko sosee.',
        'Statut bi, catégorie bi ak priorité bi dañuy feeñ ni leen système bi enregistrer, te duñu leen traduire.',
        'Ticket « RESOLVED » dafay feeñ ci vert, yeneen yi ci bleu.'
      ]
    },
    faq: [
      {
        q: 'Lan la ligne bu nekk di wane ?',
        a: 'Titre bi, statut bi, catégorie bi, priorité bi ak date bi ñu sosee incident bi.'
      },
      {
        q: 'Lu tax yenn baat yi traduirewuñu leen ?',
        a: 'Statut bi, catégorie bi ak priorité bi dañuy feeñ ni leen système bi enregistrer, te duñu leen traduire.'
      },
      {
        q: 'Naka laa mën a fekke benn incident bu leer ?',
        a: 'Seetal ci titre, catégorie walla statut ; incident yi li dale ci bi gëna bees ba bi gëna yàgg lañu leen toftale.'
      }
    ],
    related: [{ label: 'Maintenance', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['incidents', 'réparations', 'tickets', 'travaux', 'maintenance', 'liggéey']
  },

  // ------------------------------------------------------------------- Baux
  {
    id: 'portails.proprietaire.baux',
    kind: 'page',
    title: 'Sama bail yi',
    summary:
      'Limu contrat de location yu sa bien yi, ak locataire bi, période bi ak loyer bi. Dafay may nga fekk ab bail te ubbi fiche bi.',
    purpose:
      'Bail bu nekk dafay lonkale benn ci sa bien yi ak ab locataire. Foofu ngay gise bail yépp yu sa bien yi, lu seen statut di doon, ak ñetti compteur yi ci kaw.',
    steps: [
      {
        title: 'Jàng compteur yi',
        detail: 'Bail actif, yi jeex ak yi suspendu, bail yépp boole ci, lu recherche bi di doon.'
      },
      {
        title: 'Seet ab bail',
        detail:
          'Bindal bien bi walla locataire bi ci « Seetal ». Filtre « Statut », « Propriété » ak « Début bail bi » dañuy gëna xatal lim bi.'
      },
      { title: 'Ubbil fiche bi', detail: 'Bësal « Xoolal détail yi » ci ndijooru ligne bi.' }
    ],
    consequences: ['Écran bii xool rekk nga ci mën : mënuloo sos, soppi walla résilier ab bail.'],
    faq: [
      {
        q: 'Ana bail bu sama bien bi ?',
        a: 'Su bail bi nekkul fii, agence bi enregistreragul ko ci bien boobu. Jokkool ak ñoom.'
      },
      {
        q: 'Lan la « Non définie » di tekki ?',
        a: 'Bail bi amul date jeexal bu ñu enregistrer.'
      },
      {
        q: 'Ndax mën naa soppi loyer bi ?',
        a: 'Déedéet. Agence bi rekk a mën a soppi ab bail.'
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Dafay wane bail yu sa bien yi rekk.' },
    related: [
      { label: 'Fiche ab bail', helpId: 'portails.proprietaire.bail-detail' },
      { label: 'Sama propriété yi', helpId: 'portails.proprietaire.biens' }
    ],
    keywords: ['baux', 'contrats de location', 'locataires', 'loyer', 'bail']
  },
  {
    id: 'portails.proprietaire.baux.indicateurs',
    kind: 'section',
    title: 'Compteur yu bail',
    summary: 'Ñetti carte ñoo lim sa bail yi ci seen statut : actif, jeex ak suspendu.',
    howToRead: {
      notes: [
        'Bail actif yi : bail yiy dox.',
        'Bail yi jeex : bail yi àgg ci seen jeexital.',
        'Bail suspendu yi : bail yi agence bi taxawal ci jamono.',
        'Compteur yi dañuy lim sa bail yépp, boole ci yi recherche bi nëbb. Bail yi neenal nañu leen walla yi brouillon, limuñu leen fii, waaye ñu ngi ci lim bi.'
      ]
    },
    faq: [
      {
        q: 'Lu tax bail bu ñu neenal du lim ci carte yii ?',
        a: 'Bail yi neenal nañu leen walla yi brouillon, limuñu leen fii, waaye ñu ngi ci lim bi.'
      },
      {
        q: 'Ndax recherche bi dafay soppi compteur yi ?',
        a: 'Déedéet : dañuy lim sa bail yépp, boole ci yi recherche bi nëbb.'
      },
      { q: 'Lan la « Bail suspendu yi » di tekki ?', a: 'Bail yi agence bi taxawal ci jamono lañu.' }
    ],
    related: [{ label: 'Limu bail yi', helpId: 'portails.proprietaire.baux.liste' }],
    keywords: ['baux actifs', 'baux terminés', 'baux suspendus', 'bail']
  },
  {
    id: 'portails.proprietaire.baux.liste',
    kind: 'section',
    title: 'Limu bail yi',
    summary: 'Ligne bu nekk ab bail la : bien bi, statut bi, locataire bi, date yi ak loyer weer wu nekk.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Actif', description: 'Bail bi mingi dox.' },
        { value: 'ENDED', label: 'Jeex na', description: 'Bail bi àgg na ci jeexitalam.' },
        { value: 'SUSPENDED', label: 'Suspendu', description: 'Agence bi dafa taxawal bail bi ci jamono.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Neenal nañu bail bi.' },
        { value: 'DRAFT', label: 'Brouillon', description: 'Bail bi waajal nañu ko waaye doxagul.' }
      ],
      notes: [
        'Ligne bu nekk dafay wane « Locataire : … », « Dale ko ci … ba … » (walla « Non définie ») ak « Loyer : … / weer ».',
        'Filtre yi : « Statut » (Actif, Jeex na, Suspendu, Neenal nañu ko), « Propriété » ak « Début bail bi » (ab période ci ay date).',
        'Bail yi li dale ci bi gëna bees ba bi gëna yàgg lañu leen toftale, ci seen date tàmbali.'
      ]
    },
    faq: [
      {
        q: 'Naka laa mën a gise bail yiy dox rekk ?',
        a: 'Tànnal « Actif » ci filtre « Statut ».'
      },
      {
        q: 'Ñaari bail am benn adresse. Naka laa leen di ràññee ?',
        a: 'Jëfandikool filtre « Propriété » bi, mooy ràññee bien bu nekk, doonte ñaari lot ci benn immeuble ñoo bokk adresse.'
      },
      {
        q: 'Fan laa mën a gise détail paiement yu ab bail ?',
        a: 'Bësal « Xoolal détail yi » ba noppi ubbil onglet « Historique paiement yi ».'
      }
    ],
    related: [{ label: 'Fiche ab bail', helpId: 'portails.proprietaire.bail-detail' }],
    keywords: ['liste', 'recherche', 'filtre', 'statut du bail', 'limu bail']
  },

  // ------------------------------------------------------------ Fiche d'un bail
  {
    id: 'portails.proprietaire.bail-detail',
    kind: 'page',
    title: 'Fiche ab bail',
    summary:
      'Fiche bu mat bu ab bail, ci juróom-benni onglet : information yi, locataire yi, échéance yi, historique paiement yi, solde ak dépôt de garantie.',
    purpose:
      'Foofu ngay toppe ab contrat de location : li locataire bi war a fey, li mu fey ak dépôt de garantie bi. Chiffre yi, ci échéance ak paiement yi agence bi enregistrer lañu bawoo.',
    steps: [
      {
        title: 'Jàng information yi',
        detail: 'Onglet « Information » dafay joxe numéro bi, date yi, loyer bi, charge yi ak dépôt de garantie bi.'
      },
      {
        title: 'Xool li ñu war a fey',
        detail:
          'Onglet « Échéance yi » dafay lim calendrier bi. Onglet « Solde » dafay tënk total bi ñu war a fey, total bi ñu fey ak reste à payer.'
      },
      {
        title: 'Saytu paiement yi',
        detail: 'Onglet « Historique paiement yi » dafay wane paiement bu antu bu nekk ak échéance yi mu fey.'
      },
      {
        title: 'Saytu dépôt bi',
        detail: 'Onglet « Dépôt de garantie » dafay joxe montant cible, montant détenu ak montant bi ñu delloo.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : dara lu nga ci def du soppi bail bi, échéance yi walla paiement yi.'
    ],
    faq: [
      {
        q: 'Lu tax « Reste à payer » gëna néew total échéance yi ?',
        a: 'Dafay lim échéance yi seen date agsi rekk. Échéance yiy ñëw dañu leen wane ci seen wàll ci ab cadre bu bleu.'
      },
      {
        q: 'Onglet « Dépôt de garantie » bi amul dara. Lu tax ?',
        a: 'Amul benn dépôt bu ñu enregistrer ci bail bii. Jokkool ak agence bi su fekkee yaakaaroon nga benn.'
      },
      {
        q: 'Ndax mën nañu soppi turi locataire yi ?',
        a: 'Déedéet. Agence bi rekk a leen mën a soppi.'
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Bail yu sa bien yi rekk nga ci mën a ubbi.' },
    related: [
      { label: 'Sama bail yi', helpId: 'portails.proprietaire.baux' },
      { label: 'Dépôt de garantie yi', helpId: 'portails.proprietaire.cautions' }
    ],
    keywords: ['fiche du bail', 'contrat', 'solde', 'échéancier', 'onglets', 'bail']
  },
  {
    id: 'portails.proprietaire.bail-detail.informations',
    kind: 'section',
    title: 'Information bail bi',
    summary: 'Condition yu bail bi : bien, numéro, date, loyer, charge, dépôt de garantie ak statut.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Actif', description: 'Bail bi mingi dox.' },
        { value: 'ENDED', label: 'Jeex na', description: 'Bail bi àgg na ci jeexitalam.' },
        { value: 'SUSPENDED', label: 'Suspendu', description: 'Agence bi dafa taxawal bail bi ci jamono.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Neenal nañu bail bi.' },
        { value: 'DRAFT', label: 'Brouillon', description: 'Bail bi waajal nañu ko waaye doxagul.' }
      ],
      notes: [
        '« Non définie » ci palaasu date jeexal dafay tekki ne amul date jeexal bu ñu enregistrer.',
        '« Dépôt de garantie » bi ñu wane fii mooy montant bi bail bi waaje. Xaalis bi ñu fey dëgg, ci onglet « Dépôt de garantie » ngay jàng.'
      ]
    },
    faq: [
      {
        q: 'Ndax « Dépôt de garantie » bi ñu wane mooy xaalis bi ma fey ?',
        a: 'Déedéet : mooy montant bi bail bi waaje. Xaalis bi ñu fey dëgg, ci onglet « Dépôt de garantie » ngay jàng.'
      },
      {
        q: 'Lan la « Non définie » di tekki ci palaasu date jeexal bi ?',
        a: 'Amul benn date jeexal bu ñu enregistrer ci bail bii.'
      },
      { q: 'Yan statut la ab bail mën a am ?', a: 'Actif, Jeex na, Suspendu, Neenal nañu ko walla Brouillon.' }
    ],
    keywords: ['numéro de bail', 'loyer mensuel', 'charges', 'dates', 'bail']
  },
  {
    id: 'portails.proprietaire.bail-detail.locataires',
    kind: 'section',
    title: 'Locataire yu bail bi',
    summary: 'Locataire principal bi (tur ak e-mail) ak, su amee, co-locataire yi.',
    howToRead: {
      notes: [
        'Cadre « Co-locataire yi » du feeñ lu dul su bail bi amee ay co-locataire.',
        'Tur wi ak e-mail bi rekk lañuy wane.'
      ]
    },
    faq: [
      { q: 'Yan information lañuy gis ci locataire bi ?', a: 'Tur wi ak e-mail bi rekk lañuy wane.' },
      {
        q: 'Lu tax cadre « Co-locataire yi » nekkul ?',
        a: 'Du feeñ lu dul su bail bi amee ay co-locataire.'
      },
      {
        q: 'Fan laa mën a gise échéance yi ak dépôt de garantie bu bail bii ?',
        a: 'Ci yeneen wàll yu fiche bail bi : calendrier échéance yi ak onglet « Dépôt de garantie ».'
      }
    ],
    keywords: ['locataire principal', 'co-locataires', 'e-mail']
  },
  {
    id: 'portails.proprietaire.bail-detail.echeances',
    kind: 'table',
    title: 'Calendrier échéance yu bail bi',
    summary:
      'Échéance yépp yu bail bi, li dale ci bi gëna bees ba bi gëna yàgg, ak montant dû, montant bi ñu fey ak statut bi.',
    howToRead: {
      columns: [
        { key: 'period', label: 'Période', description: 'Weer wi mu soxal, ñu bind ko at-weer (ci misaal 2026-11).' },
        { key: 'due_date', label: "Date d'échéance", description: 'Date bi gëna mujj ngir fey échéance bi.' },
        {
          key: 'amount',
          label: 'Montant',
          description: 'Total échéance bi : loyer, charge yi, yeneen frais ak pénalité su amee.'
        },
        {
          key: 'amount_paid',
          label: 'Payé',
          description: 'Xaalis bi ñu enregistrer ba noppi ni fey nañu ko ci échéance bii.'
        },
        { key: 'status', label: 'Statut', description: 'Fi échéance bi tollu.' }
      ],
      statuses: [
        { value: 'DRAFT', label: 'Brouillon', description: 'Échéance bi waajal nañu ko waaye jotagul ñu koy fey.' },
        { value: 'DUE', label: 'Li ñu war a fey', description: 'Échéance bi war nañu ko fey.' },
        { value: 'PARTIAL', label: 'Partiel', description: 'Benn wàll rekk lañu fey.' },
        { value: 'PAID', label: 'Payé', description: 'Échéance bi fey nañu ko ba mu mat.' },
        { value: 'OVERDUE', label: 'En retard', description: 'Date bi weesu na te dese na montant bu ñu war a fey.' }
      ],
      notes: ['Tableau bi dafay joxe recherche ci période, filtre ak export.']
    },
    faq: [
      {
        q: 'Lu tax « Payé » gëna néew « Montant » ?',
        a: 'Locataire bi benn wàll rekk la fey. Li ci des war nañu ko fey ba leegi.'
      },
      {
        q: 'Fu pénalité bi di bawoo ?',
        a: 'Agence bi moo koy yokk su ñu yeexee fey, te mingi ci biir « Montant ».'
      },
      {
        q: 'Naka laa mën a exporter calendrier bi ?',
        a: "Jëfandikool bouton d'export bi ci kaw tableau bi."
      }
    ],
    related: [{ label: 'Échéance yu sa bail yépp', helpId: 'portails.proprietaire.echeances' }],
    keywords: ['échéancier', 'calendrier', 'loyers dus', 'retards', 'échéance']
  },
  {
    id: 'portails.proprietaire.bail-detail.paiements',
    kind: 'section',
    title: 'Historique paiement yu bail bi',
    summary: 'Paiement yu antu yu bail bii, li dale ci bi gëna bees ba bi gëna yàgg, ak échéance yi ñu fey ba mu mat.',
    howToRead: {
      notes: [
        'Ligne bu nekk dafay wane montant bi, méthode bi (Espèces, Virement bancaire, Chèque, Mobile Money, Prélèvement bancaire, Carte walla Leneen) ak date bi.',
        '« Allocations : » dafay wane ci yan échéance lañu dugal paiement bi, ci anam wii « période (montant) ».',
        'Recherche ci méthode ak ci date a ngi ci kaw lim bi.'
      ]
    },
    faq: [
      {
        q: 'Lan mooy allocation ?',
        a: 'Mooy wàll ci paiement bi ñu dugal ci ab échéance. Benn paiement mën na fey ay échéance yu bari.'
      },
      {
        q: 'Ndax paiement bu ngi xaar mingi feeñ fii ?',
        a: 'Déedéet, paiement yu antu rekk lañuy lim.'
      },
      {
        q: 'Fan laa mën a gise paiement yu sama bail yépp ?',
        a: 'Ci écran « Paiement yi ».'
      }
    ],
    related: [{ label: 'Paiement yi', helpId: 'portails.proprietaire.paiements' }],
    keywords: ['paiements du bail', 'allocations', 'règlements', 'paiement']
  },
  {
    id: 'portails.proprietaire.bail-detail.solde',
    kind: 'section',
    title: 'Solde bail bi',
    summary: 'Ñetti montant ngir xam fi bail bi tollu : total bi ñu war a fey, total bi ñu fey ak reste à payer.',
    howToRead: {
      notes: [
        'Total bi ñu war a fey : échéance yépp yu bail bi, yu ñu fey ak yu ñu feyul, lu dul échéance yi ñu neenal ak brouillon yi ñu feyul. Échéance yiy ñëw ñu ngi ci biir.',
        'Total bi ñu fey : li paiement yu antu yi fey ci bail bi yépp.',
        'Reste à payer : li des ci fey ci échéance yi seen date agsi. Dafay nekk vert su tollee ci zéro.',
        'Cadre « Échéance yiy ñëw (fey gi jotagul) » dafay joxe montant échéance yiy ñëw yi ñu feyagul ba mu mat. Bokkul ci reste à payer.',
        'Cadre « Montant bi ñuy xaar ñu fey ko » dafay feeñ su reste à payer weesoo zéro.'
      ]
    },
    faq: [
      {
        q: 'Reste à payer mingi ci zéro waaye locataire bi ba leegi am na loyer yu mu war a fey ?',
        a: 'Xëy na échéance yiy ñëw la : dañu leen wane ci seen wàll, te su seen date agsee lañu leen di laaj.'
      },
      {
        q: 'Ndax agence bi dafay delloo montant yii ?',
        a: 'Déedéet, dañuy wane li dox diggante locataire bi ak bail bi, du reversement yi ñuy jox propriétaire bi.'
      },
      {
        q: 'Ndax total bi ñu fey dafa boole dépôt de garantie bi ?',
        a: 'Déedéet, dépôt bi ci onglet « Dépôt de garantie » ngay jàng.'
      }
    ],
    keywords: ['solde', 'total dû', 'total payé', 'reste à payer', 'impayés', 'li des']
  },
  {
    id: 'portails.proprietaire.bail-detail.depot',
    kind: 'section',
    title: 'Dépôt de garantie bu bail bi',
    summary:
      'Dépôt de garantie bu bail bii : montant cible, montant détenu, montant bi ñu delloo ak historique mouvement yi.',
    howToRead: {
      notes: [
        'Montant cible : dépôt bi bail bi waaje.',
        'Montant détenu : solde dépôt bi leegi, maanaam li ñu collecte, dindi ci li ñu delloo walla li ñu confisquer.',
        'Montant bi ñu delloo : xaalis bi ñu delloo locataire bi ba noppi.',
        'Historique mouvement yi : type Collecte, Détention, Libération, Remboursement, Retenue définitive ak Ajustement, ak montant, date ak note su amee. Cadre bi du feeñ lu dul su amee ay mouvement.'
      ]
    },
    faq: [
      {
        q: 'Ndax dépôt bi revenu la ?',
        a: 'Déedéet, xaalis bu ñu denc ci turu locataire bi la. Du dugg ci benn total revenu.'
      },
      {
        q: 'Fan laa mën a gise sama dépôt yépp ?',
        a: 'Ci écran « Dépôt de garantie yi » bu portail bi.'
      },
      {
        q: 'Dara feeñul. Lu tax ?',
        a: 'Amul benn dépôt bu ñu enregistrer ci bail bii : « Dencuñu benn dépôt de garantie ».'
      }
    ],
    related: [{ label: 'Dépôt de garantie yi', helpId: 'portails.proprietaire.cautions' }],
    keywords: ['caution', 'dépôt de garantie', 'remboursement', 'confiscation']
  },

  // ---------------------------------------------------------------- Revenus
  {
    id: 'portails.proprietaire.revenus',
    kind: 'page',
    title: 'Revenu yi',
    summary:
      'Analyse loyer yi ñu jot ci sa bien yi : ñeenti total, graphique bu weer wu nekk ak tableau bu propriété bu nekk.',
    purpose:
      'Foofu ngay gise ñaata sa bien yi indil, weer wu nekk ak bien bu nekk. Chiffre yi dañuy boole paiement yu antu yi agence bi enregistrer.',
    steps: [
      { title: 'Jàng total yi', detail: 'Ñeenti carte yi ajuwuñu ci filtre yi.' },
      {
        title: 'Tànnal ab at',
        detail: 'Filtre « At (revenu weer wu nekk) » dafay soppi graphique bu weer wu nekk.'
      },
      {
        title: 'Tànnal ab période',
        detail: 'Filtre « Période » dafay yamale graphique bi ak tableau « Revenu propriété bu nekk » ci date yooyu.'
      },
      {
        title: 'Méngale sa bien yi',
        detail: 'Tableau bi dafay toftale revenu yi ci propriété bu nekk, ak limu paiement yi.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën.',
      'Dépôt de garantie, duñu ko mës a lim ci revenu yi.',
      'Lii xaalis bi ñu jot ci locataire yi la, du reversement yu agence bi.'
    ],
    faq: [
      {
        q: 'Lu tax graphique bu weer wu nekk du soppeeku su ma tànnee ab période ?',
        a: 'Graphique bu weer wu nekk at bi nga tànn rekk lay topp. Période bi dafay dox ci graphique ak tableau bu propriété bu nekk.'
      },
      {
        q: 'Lu tax sama total bu weer wi wuute ak sama virement ?',
        a: 'Chiffre yii, xaalis bi ñu jot lañu. Virement bu agence bi mën na topp yeneen règle, te écran bii du ko wane.'
      },
      {
        q: 'Ndax mën nañu exporter tableau bi ?',
        a: "Waaw, ak bouton d'export bi ci kaw tableau bi."
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Dafay wane revenu yu sa bien yi rekk.' },
    related: [
      { label: 'Paiement yi', helpId: 'portails.proprietaire.paiements' },
      { label: 'Rapport yi', helpId: 'portails.proprietaire.rapports' }
    ],
    keywords: ['revenus', 'loyers', 'graphique', 'rentabilité', 'encaissements', 'revenu', 'xaalis']
  },
  {
    id: 'portails.proprietaire.revenus.indicateurs',
    kind: 'section',
    title: 'Total revenu yi',
    summary: 'Ñeenti carte ñoo tënk sa revenu : weer wii, at mii, jamono yépp ak moyenne weer wu nekk.',
    howToRead: {
      notes: [
        'Weer wii : paiement yu antu yu weer wii ñu nekk.',
        'At mii : paiement yu antu yi dale ko ci 1er janvier.',
        'Jamono yépp : paiement yu antu yépp ci sa bien yi.',
        'Moyenne weer wu nekk : total bi dale ko ci ndoorte li, séddale ko ci limu weer yi weesu dale ko ci paiement bu njëkk bi (ci période yu 30 fan, du wàññeeku benn weer).',
        'Dépôt de garantie, limuñu ko. Carte yi duñu soppeeku ak filtre yi.'
      ]
    },
    faq: [
      {
        q: 'Lu tax moyenne weer wu nekk di wàññeeku su ma amul paiement ?',
        a: 'Total bi dañu koy séddale ci limu weer yu di yokk weer wu nekk, doonte amul paiement.'
      },
      {
        q: 'Ndax total yii dañuy soppeeku ak filtre « Période » ?',
        a: 'Déedéet, saa su nekk sa bien yépp ak date yépp lañuy boole.'
      },
      {
        q: 'Ana total at mi weesu ?',
        a: 'Tànnal at bi nga bëgg ci filtre « At (revenu weer wu nekk) » ngir gis weeram yi.'
      }
    ],
    keywords: ['ce mois', 'cette année', 'tous les temps', 'moyenne mensuelle', 'weer wii', 'at mii']
  },
  {
    id: 'portails.proprietaire.revenus.filtres',
    kind: 'section',
    title: 'Filtre yu revenu yi',
    summary: 'Ñaari tànneef : ab période ci date ngir revenu propriété bu nekk, ak ab at ngir revenu weer wu nekk.',
    howToRead: {
      notes: [
        'Période : ñaari date (bés/weer/at). Dafay yamale tableau bi ak graphique « Revenu propriété bu nekk », ci date bi paiement yi antu.',
        'At (revenu weer wu nekk) : at mii ñu nekk ak ñeenti at yi ko jiitu. Moom lay dox graphique « Revenu weer wu nekk ».',
        'Soppi ab filtre dafay yeesal écran bi.'
      ]
    },
    faq: [
      {
        q: 'Ci lan la filtre « Période » di dox ?',
        a: 'Ci tableau bi ak graphique « Revenu propriété bu nekk », ci date bi paiement yi antu. Du dox ci graphique « Revenu weer wu nekk ».'
      },
      { q: 'Yan at laa mën a tànn ?', a: 'At mii ñu nekk ak ñeenti at yi ko jiitu.' },
      { q: 'Lan mooy xew su ma soppee ab filtre ?', a: 'Écran bi dafay yeesaat ak tànneef bu bees bi.' }
    ],
    keywords: ['filtres', 'période', 'année', 'filtre', 'at']
  },
  {
    id: 'portails.proprietaire.revenus.graphique',
    kind: 'section',
    title: 'Graphique revenu yu weer wu nekk',
    summary: 'Ab courbe bu sa revenu weer wu nekk ci at bi nga tànn. 12 weer yépp a ngi ci, ba ci yi amul paiement.',
    howToRead: {
      notes: [
        'Ci suuf : weer yu at mi. Ci càmmooñ : montant yi ci FCFA.',
        'Yóbbul souris bi ci ab point (walla nga laal ko) ngir gis montant weer wi ni mu mel dëgg.',
        'Courbe bi dafay boole paiement yu antu yu weer wu nekk, dépôt de garantie bokku ci.',
        'Weer wu amul paiement, 0 FCFA la.'
      ]
    },
    faq: [
      {
        q: 'Naka laa mën a gise at beneen ?',
        a: 'Soppil valeur filtre « At (revenu weer wu nekk) ».'
      },
      {
        q: 'Courbe bi dafa tàlli. Lu tax ?',
        a: 'Amul benn paiement bu antu bu ñu enregistrer ci at bi nga tànn.'
      },
      {
        q: 'Ndax filtre « Période » dafay dox fii ?',
        a: 'Déedéet, graphique bii at bi rekk lay topp.'
      }
    ],
    keywords: ['courbe', 'graphique', 'mois', 'évolution', 'weer']
  },
  {
    id: 'portails.proprietaire.revenus.par-bien',
    kind: 'section',
    title: 'Graphique revenu yu propriété bu nekk',
    summary: 'Ab histogramme bu méngale revenu yu sa bien bu nekk ci période bi nga tànn.',
    howToRead: {
      notes: [
        'Benn barre ci bien bu nekk : kawewaayam mooy total paiement yu antu yu bien bi.',
        'Su fekkee tànnoo période, graphique bi dafay boole date yépp.',
        'Tableau bi ci suuf dafay joxe chiffre yooyu ak limu paiement yi.'
      ]
    },
    faq: [
      { q: 'Lan la kawewaayu ab barre di wane ?', a: 'Total paiement yu antu yu bien bi.' },
      { q: 'Lan la graphique bi di wane su ma tànnul période ?', a: 'Dafay boole date yépp.' },
      { q: 'Fan laa mën a gise limu paiement yu bien bu nekk ?', a: 'Ci tableau bi ci suufu graphique bi.' }
    ],
    keywords: ['histogramme', 'comparaison', 'par bien', 'méngale']
  },
  {
    id: 'portails.proprietaire.revenus.tableau',
    kind: 'table',
    title: 'Tableau revenu yu propriété bu nekk',
    summary: 'Revenu bi ak limu paiement yu bien bu nekk ci période bi nga tànn.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Propriété', description: 'Bien bi mu soxal, ñu ràññee ko ci adresseam.' },
        { key: 'revenue', label: 'Revenu yi', description: 'Somme paiement yu antu yu bien bi, ci FCFA.' },
        {
          key: 'paymentCount',
          label: 'Nombre de paiements',
          description: 'Ñaata paiement lañu jot ci bien bii.'
        }
      ],
      notes: [
        'Recherche bi ci turu propriété bi lay dox.',
        'Bien yi jot lu néew benn paiement ci période bi rekk ñooy feeñ.'
      ]
    },
    faq: [
      {
        q: 'Benn bien nekkul ci tableau bi. Lu tax ?',
        a: 'Jotul benn paiement bu antu ci période bi nga tànn.'
      },
      {
        q: 'Ndax mën nañu exporter tableau bii ?',
        a: "Waaw, ak bouton d'export bi ci kaw tableau bi."
      },
      {
        q: 'Naka laa mën a soppe période bi ?',
        a: 'Jëfandikool filtre « Période » bi ci carte « Filtre yi ».'
      }
    ],
    keywords: ['revenus par bien', 'paiements par bien', 'export', 'revenu propriété']
  },

  // -------------------------------------------------------------- Échéances
  {
    id: 'portails.proprietaire.echeances',
    kind: 'page',
    title: 'Échéance yi',
    summary: 'Suivi échéance loyer yu sa bail yépp : ay compteur, ñaari montant ak tableau bu am recherche ak filtre.',
    purpose:
      'Échéance mooy xaalis bi ab locataire war a fey ci date bu ñu dogal. Foofu ngay gise yan lañu fey, yan ñu war a fey walla yan ñoo en retard.',
    steps: [
      {
        title: 'Jàng compteur yi',
        detail: 'Dañuy boole échéance yépp yi méngoo ak sa recherche ak sa filtre yi.'
      },
      {
        title: 'Seet',
        detail: 'Jëfandikool « Seetal » (bien, locataire…), ba noppi filtre « Statut », « Propriété » ak « Période ».'
      },
      {
        title: 'Xool détail ab ligne',
        detail: 'Ci suufu montant bi, « Payé » ak « pénalité ci biir » dañuy leeral li ñu fey.'
      },
      { title: 'Exporter', detail: "Jëfandikool bouton d'export bi ci kaw tableau bi." }
    ],
    consequences: ['Écran bii xool rekk nga ci mën : mënuloo encaisser walla soppi ab échéance.'],
    faq: [
      {
        q: 'Lu tax échéance « Li ñu war a fey » di bokk ci « En retard » ?',
        a: 'Échéance bu seen date weesu te feyuñu ko ba mu mat, dañu koy lim ni en retard, doonte étiquette ligne bi dafay wéy di « Li ñu war a fey ».'
      },
      {
        q: 'Ci lan la filtre « Période » di dox ?',
        a: 'Ci date échéance bi, du ci date paiement bi.'
      },
      {
        q: 'Ab locataire fey na waaye échéance bi mingi « En retard » ?',
        a: 'Xëy na paiement bi mingi xaar validation bu agence bi. Jokkool ak ñoom su yàggee.'
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Dafay wane échéance yu sa bail yi rekk.' },
    related: [
      { label: 'Paiement yi', helpId: 'portails.proprietaire.paiements' },
      { label: 'Sama bail yi', helpId: 'portails.proprietaire.baux' }
    ],
    keywords: ['échéances', 'loyers à payer', 'retards', 'impayés', 'échéancier', 'échéance', 'fey']
  },
  {
    id: 'portails.proprietaire.echeances.indicateurs',
    kind: 'section',
    title: 'Compteur yu échéance',
    summary: 'Ñeenti carte ñoo lim sa échéance yi : total bi, yi ñu war a fey, yi en retard ak yi ñu fey.',
    howToRead: {
      notes: [
        'Total : échéance yépp yi méngoo ak recherche bi ak filtre yi.',
        'Li ñu war a fey : échéance yi ñu war a fey te seen date weesagul.',
        'En retard : échéance yi en retard, ak yi ñu war a fey te seen date weesu.',
        'Yi ñu fey : échéance yi ñu fey ba mu mat.',
        'Échéance bu ñu fey ci benn wàll dañu koy lim ci « Total » rekk.',
        'Chiffre yi ligne yépp yi méngoo lañuy boole, du page bi ñu wane rekk.'
      ]
    },
    faq: [
      {
        q: 'Lu tax échéance bu ñu fey ci benn wàll du feeñ ci « Li ñu war a fey » ?',
        a: 'Échéance bu ñu fey ci benn wàll dañu koy lim ci « Total » rekk.'
      },
      {
        q: 'Ndax échéance bu seen date weesu « En retard » la ?',
        a: 'Waaw : « En retard » dafay lim itam échéance yi ñu war a fey te seen date weesu.'
      },
      {
        q: 'Ndax chiffre yi page bi ñu wane rekk lañuy boole ?',
        a: 'Déedéet : ligne yépp yi méngoo ak recherche bi ak filtre yi lañuy boole.'
      }
    ],
    keywords: ['total', 'à payer', 'en retard', 'payées', 'yi ñu fey']
  },
  {
    id: 'portails.proprietaire.echeances.montants',
    kind: 'section',
    title: 'Montant yu échéance',
    summary: 'Ñaari carte ñoo joxe montant yi : total échéance yi ak li des ci fey.',
    howToRead: {
      notes: [
        'Montant total : somme montant yu échéance yépp yi méngoo (loyer, charge, yeneen frais ak pénalité).',
        'Montant dû : li des ci fey ci échéance yi ñu war a fey, yi en retard walla yi partiel. Échéance yiy ñëw ñu ngi ci biir.',
        'Montant yi recherche bi ak filtre yi lañuy topp.'
      ]
    },
    faq: [
      {
        q: 'Montant dû bi ëpp na sama retard yi. Lu tax ?',
        a: 'Dafa boole itam échéance yiy ñëw yi ñu feyul, du yi en retard rekk.'
      },
      {
        q: 'Ndax pénalité yi ñu ngi ci biir ?',
        a: 'Waaw, ñu ngi ci montant échéance bu nekk.'
      },
      {
        q: 'Ndax montant bii mooy li ma war a jot ?',
        a: 'Déedéet, mooy li locataire yi war a fey.'
      }
    ],
    keywords: ['montant total', 'montant dû', 'pénalités']
  },
  {
    id: 'portails.proprietaire.echeances.tableau',
    kind: 'table',
    title: 'Limu échéance yi',
    summary:
      'Benn ligne ci échéance bu nekk, li dale ci bi gëna bees ba bi gëna yàgg, ak bien bi, locataire bi, période bi, montant bi ak statut bi.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Propriété', description: 'Titre bien bi walla, su amul, adresseam.' },
        { key: 'tenantName', label: 'Locataire', description: 'Locataire principal bu bail bi.' },
        { key: 'period', label: 'Période', description: 'Weer wi mu soxal, ñu bind ko weer/at.' },
        { key: 'dueDate', label: "Date d'échéance", description: 'Date bi gëna mujj ngir fey.' },
        {
          key: 'amount',
          label: 'Montant',
          description: 'Total échéance bi, ak ci suufam li ñu fey ba noppi ak wàllu pénalité bi.'
        },
        {
          key: 'penaltyAmount',
          label: 'Pénalité',
          description: 'Pénalité bi ñu yokk su ñu yeexee fey, walla ab tiret su amul.'
        },
        { key: 'status', label: 'Statut', description: 'Fi échéance bi tollu.' }
      ],
      statuses: [
        { value: 'DRAFT', label: 'Brouillon', description: 'Échéance bi waajal nañu ko waaye jotagul ñu koy fey.' },
        { value: 'DUE', label: 'Li ñu war a fey', description: 'Échéance bi war nañu ko fey.' },
        { value: 'PARTIAL', label: 'Partiel', description: 'Benn wàll rekk lañu fey.' },
        { value: 'PAID', label: 'Payé', description: 'Échéance bi fey nañu ko ba mu mat.' },
        { value: 'OVERDUE', label: 'En retard', description: 'Date bi weesu na te dese na montant bu ñu war a fey.' }
      ],
      notes: [
        'Statut bi dañu koy waññ ci paiement yu antu yi : su ñu feyee yépp, « Payé » ; su ñu feyee benn wàll, « Partiel ».',
        'Filtre « Période » ci date échéance bi lay dox. Recherche bi ci bien bi ak locataire bi lay dox.',
        'Mënuloo trier tableau bi ci colonne.'
      ]
    },
    faq: [
      {
        q: 'Naka laa mën a gise retard yi rekk ?',
        a: 'Tànnal « En retard » ci filtre « Statut ».'
      },
      {
        q: 'Lan la « pénalité ci biir » di tekki ?',
        a: 'Mooy wàll ci montant bi di pénalité bu retard.'
      },
      {
        q: 'Naka laa mën a exporter lim bi ?',
        a: "Ak bouton d'export bi. Dafay jël ligne yépp yi méngoo ak sa filtre yi, du page bi ñu wane rekk."
      }
    ],
    related: [{ label: 'Paiement yi', helpId: 'portails.proprietaire.paiements.tableau' }],
    keywords: ['échéances', 'tableau', 'retard', 'pénalité', 'statut', 'échéance']
  },

  // -------------------------------------------------------------- Paiements
  {
    id: 'portails.proprietaire.paiements',
    kind: 'page',
    title: 'Paiement yi',
    summary:
      'Historique paiement loyer yi ñu jot ci sa bien yi : ñeenti compteur ak tableau bu am recherche, filtre ak détail paiement bu nekk.',
    purpose:
      'Foofu ngay fekkaat paiement bu antu bu nekk, ak locataire bi, méthode bi ak date bi, te mën nga gis yan échéance la fey.',
    steps: [
      { title: 'Jàng compteur yi', detail: 'Dañuy topp recherche bi ak filtre yi nga tànn.' },
      {
        title: 'Seet ab paiement',
        detail:
          'Jëfandikool « Seetal » (bien, locataire, référence…), ba noppi « Propriété », « Méthode » ak « Période ».'
      },
      { title: 'Ubbi détail bi', detail: 'Bësal « Détail » ci ndijooru ligne bi.' },
      { title: 'Exporter', detail: "Jëfandikool bouton d'export bi ci kaw tableau bi." }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : mënuloo enregistrer, soppi walla neenal ab paiement.',
      'Paiement yu antu rekk lañuy lim. Paiement yi nekk dépôt de garantie bokkuñu ci.'
    ],
    faq: [
      {
        q: 'Lu tax « Weer wii » ak « At mii » di wane ab lim te du ab montant ?',
        a: 'Ñaari carte yii paiement lañuy lim. Montant total bi, carte « Montant total » a ko joxe.'
      },
      {
        q: 'Gisuma benn paiement.',
        a: 'Xëy na mingi xaar validation ba leegi, walla ñu boole ko ci ab dépôt de garantie. Ci ñaari anam yooyu du feeñ fii.'
      },
      {
        q: 'Ndax montant yii ñooy li ma agence bi delloo ?',
        a: 'Déedéet, paiement yi ñu jot ci locataire yi lañu. Reversement yi duñu leen wane fii.'
      }
    ],
    permissions: { roles: ['Propriétaire'], note: 'Dafay wane paiement yu sa bail yi rekk.' },
    related: [
      { label: 'Échéance yi', helpId: 'portails.proprietaire.echeances' },
      { label: 'Revenu yi', helpId: 'portails.proprietaire.revenus' }
    ],
    keywords: ['paiements', 'encaissements', 'loyers reçus', 'mobile money', 'historique', 'paiement']
  },
  {
    id: 'portails.proprietaire.paiements.indicateurs',
    kind: 'section',
    title: 'Compteur yu paiement',
    summary: 'Ñeenti carte ñoo tënk sa paiement yi : seen lim, seen montant total, ak ñaata ñoo am weer wii ak at mii.',
    howToRead: {
      notes: [
        'Total : limu paiement yi méngoo ak recherche bi ak filtre yi.',
        'Montant total : somme paiement yooyu, ci FCFA.',
        'Weer wii : limu paiement yi seen date nekk ci weer wii ñu nekk.',
        'At mii : limu paiement yi seen date nekk ci at mii ñu nekk.',
        '« Weer wii » ak « At mii » ab limu paiement lañu, du ab montant.',
        'Chiffre yi ligne yépp yi méngoo lañuy boole, du page bi ñu wane rekk.'
      ]
    },
    faq: [
      {
        q: 'Ndax « Weer wii » ab montant la ?',
        a: 'Déedéet : « Weer wii » ak « At mii » ab limu paiement lañu, du ab montant.'
      },
      {
        q: 'Lan la carte « Total » di lim ?',
        a: 'Limu paiement yi méngoo ak recherche bi ak filtre yi.'
      },
      {
        q: 'Ndax chiffre yi page bi ñu wane rekk lañuy boole ?',
        a: 'Déedéet : ligne yépp yi méngoo lañuy boole. Montant total bi ci FCFA lañu ko bind.'
      }
    ],
    keywords: ['total', 'montant total', 'ce mois', 'cette année', 'weer wii', 'at mii']
  },
  {
    id: 'portails.proprietaire.paiements.tableau',
    kind: 'table',
    title: 'Historique paiement yi',
    summary:
      'Benn ligne ci paiement bu antu bu nekk, li dale ci bi gëna bees ba bi gëna yàgg, ak bien bi, locataire bi, montant bi, date bi, méthode bi ak statut bi.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Propriété', description: 'Titre bien bi walla, su amul, adresseam.' },
        { key: 'tenantName', label: 'Locataire', description: 'Locataire principal bu bail bi.' },
        { key: 'amount', label: 'Montant', description: 'Xaalis bi ñu jot, ci FCFA.' },
        {
          key: 'date',
          label: 'Date',
          description: 'Date ak waxtu wi paiement bi antu (bés/weer/at ak waxtu).'
        },
        {
          key: 'method',
          label: 'Méthode',
          description: 'Mobile Money, Prélèvement bancaire, Virement bancaire, Espèces, Chèque walla Carte bancaire.'
        },
        { key: 'status', label: 'Statut', description: 'Fi paiement bi tollu.' },
        { key: 'actions', label: 'Action yi', description: 'Bouton « Détail » dafay ubbi palanteeru paiement bi.' }
      ],
      statuses: [
        { value: 'SUCCESS', label: 'Antu na', description: 'Paiement bi enregistrer nañu ko ni jot nañu ko.' }
      ],
      notes: [
        'Paiement yu antu rekk lañuy lim : paiement yi ñuy xaar, yi antuwul walla yi ñu neenal duñu feeñ fii.',
        'Filtre yi : « Propriété », « Méthode » ak « Période » (date). Recherche bi ci bien bi, locataire bi ak référence bi lay dox.',
        'Mënuloo trier tableau bi ci colonne.'
      ]
    },
    faq: [
      {
        q: 'Naka laa mën a gise paiement yi jaar ci Mobile Money ?',
        a: 'Tànnal « Mobile Money » ci filtre « Méthode ».'
      },
      {
        q: 'Lan la « Détail » di def ?',
        a: 'Dafay ubbi ab palanteer bu wane information paiement bi ak échéance yi mu fey.'
      },
      {
        q: 'Naka laa mën a exporter lim bi ?',
        a: "Ak bouton d'export bi. Dafay jël ligne yépp yi méngoo ak sa filtre yi, du page bi ñu wane rekk."
      }
    ],
    related: [{ label: 'Détail ab paiement', helpId: 'portails.proprietaire.paiements.detail' }],
    keywords: ['paiements', 'historique', 'méthode', 'mobile money', 'export', 'paiement']
  },
  {
    id: 'portails.proprietaire.paiements.detail',
    kind: 'section',
    title: 'Détail ab paiement',
    summary: 'Palanteeru « Détail paiement bi » : information paiement bi ak échéance yi mu fey.',
    howToRead: {
      notes: [
        'Information paiement bi : Montant, Statut, Méthode, Date, Propriété.',
        'Su ñu defee paiement bi en ligne walla ci Mobile Money, yeneen ligne mën nañu ci yokk : « ID Transaction PSP » ak « Référence PSP » (référence yu prestataire de paiement bi joxe) ak « Opérateur Mobile Money ». Duñu feeñ lu dul su information bi amee.',
        'Allocation ci échéance yi : ab tableau dafay wane, ci échéance bu ñu fey bu nekk, période bi, propriété bi ak montant alloué.',
        '« Gisuñu benn allocation ci paiement bii. » dafay feeñ su fekkee dugaluñu paiement bi ci benn échéance.'
      ]
    },
    faq: [
      {
        q: 'Ndax benn paiement mën na fey ay échéance yu bari ?',
        a: "Waaw. Ligne bu nekk ci tableau d'allocation bi dafay joxe wàll bi ñu dugal ci ab échéance."
      },
      {
        q: 'Lan la référence bu prestataire bi di jariñ ?',
        a: 'Dafay may agence bi mu fekk paiement bi fa opérateur bi su amee laaj.'
      },
      {
        q: 'Ndax mën nañu soppi paiement bi ?',
        a: 'Déedéet, palanteer bi xool rekk nga ci mën. Tëj ko ak croix bi ci kaw ci ndijoor.'
      }
    ],
    related: [{ label: 'Historique paiement yi', helpId: 'portails.proprietaire.paiements.tableau' }],
    keywords: ['détails du paiement', 'allocations', 'référence', 'opérateur', 'détail paiement']
  },
  {
    id: 'portails.proprietaire.paiements.allocations',
    kind: 'table',
    title: 'Allocation ci échéance yi',
    summary: 'Échéance yi ab paiement fey, ak montant bi ñu dugal ci bu nekk.',
    howToRead: {
      columns: [
        { key: 'installment', label: 'Échéance', description: 'Période bi ñu fey, ñu bind ko « Échéance weer/at ».' },
        { key: 'property', label: 'Propriété', description: 'Bien bi échéance bii soxal.' },
        {
          key: 'amount',
          label: 'Montant alloué',
          description: 'Wàll ci paiement bi ñu dugal ci échéance bii, ci FCFA.'
        }
      ],
      notes: ['Somme montant alloué yi méngoo na ak montant paiement bi su ñu ko dugalee yépp.']
    },
    faq: [
      {
        q: 'Lu tax somme bi gëna néew paiement bi ?',
        a: 'Xëy na am na benn wàll ci paiement bi ñu dugalagul ci ab échéance.'
      },
      {
        q: 'Fan laa mën a gise statut échéance bu nekk ?',
        a: 'Ci écran « Échéance yi » walla onglet « Échéance yi » ci fiche bail bi.'
      },
      {
        q: 'Ndax mën nañu exporter tableau bii ?',
        a: "Waaw, ak bouton d'export bi ci kaw tableau bi."
      }
    ],
    keywords: ['allocations', 'échéances réglées', 'affectation', 'allocation']
  }
];

export default entries;
