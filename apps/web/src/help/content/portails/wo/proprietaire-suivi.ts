import type { HelpEntry } from '../../../types';

/** Zone « proprietaire-suivi » du module « portails » (wo) : portail bu propriétaire bi. */
const entries: HelpEntry[] = [
  // ------------------------------------------------------------ Mon compte
  {
    id: 'portails.proprietaire.compte',
    kind: 'page',
    title: 'Sama compte',
    summary:
      'Compte courant bi la agence bi yoral : li mu la war a fey (walla li nga ko war a fey), li def solde boobu ak reversement yi mu la def. Écran bii xool rekk nga ci mën.',
    purpose:
      'Agence bi mooy encaisser loyer yu sa bien yi, di ci jël honoraires yi ak dépense yi, ba noppi delloo la li des. Écran bii dafay may nga saytu écriture yooyu te doo woo agence bi. Mënuloo ci laaj reversement, mënuloo ci soppi écriture.',
    steps: [
      {
        title: 'Jàng solde bi',
        detail:
          'Phrase bi ci kaw xët wi dafay wax ci ban wàll la solde bi jublu : « Li la agence bi war a fey », « Li nga war a fey agence bi » walla « Sa compte mu ngi à jour ». Montant bi dafay feeñ ci suuf, lu dul su compte bi nekkee à jour.'
      },
      {
        title: 'Xam li def solde bi',
        detail:
          'Carte « Loyer yi ñu encaisser », « Honoraires de gestion », « TVA sur honoraires », « Dépense yi » ak « Reversement yi ñu jot » dañuy wane lu def solde bi.'
      },
      {
        title: 'Xool reversement yi',
        detail: 'Onglet « Reversement yi ñu jot » : xaalis bu nekk bu la agence bi fey.'
      },
      {
        title: 'Xool écriture bu nekk',
        detail: 'Onglet « Détail mouvement yi » : écriture yépp yu compte bi, ak solde bi topp ci bu nekk.'
      },
      {
        title: 'Seet walla exporter',
        detail: 'Jëfandikool recherche bi nekk ci kaw lim bu nekk, walla bouton export bu lim bi.'
      },
      {
        title: 'Yeesal',
        detail: 'Bouton « Yeesal » dafay yebaat compte bi.'
      }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : dara lu nga ci def du soppi sa compte. Agence bi mooy enregistrer écriture yi.',
      'Reversement bu ñu neenal dina des di feeñ, ñu màndargaal ko « Neenal nañu ko », ngir sa historique des mat.'
    ],
    faq: [
      {
        q: 'Lan la « Li nga war a fey agence bi » di tekki ?',
        a: 'Solde bi dafa négatif : honoraires yi ak dépense yi ñu enregistrer ëpp nañu loyer yi ñu la encaisseral. Jokkool ak agence bi ngir xam lu ci topp.'
      },
      {
        q: 'Lu tax yenn carte yi feeñuñu ?',
        a: '« Retenue à la source », « Dépôt de garantie conservé » ak « Yeneen mouvement » duñu feeñ lu dul su seen montant du zéro.'
      },
      {
        q: 'Virement bu ma jot nekkul ci lim bi. Lan laa war a def ?',
        a: 'Reversement yi agence bi enregistrer rekk ñooy feeñ. Laajal agence bi mu enregistrer ko.'
      },
      {
        q: 'Compte bi du yebu.',
        a: 'Bësal « Jéemaatal ». Su message bi delluwaatee, jokkool ak sa agence.'
      }
    ],
    related: [
      { label: 'Solde bi ak carte yi', helpId: 'portails.proprietaire.compte.solde' },
      { label: 'Reversement yi ñu jot', helpId: 'portails.proprietaire.compte.reversements' },
      { label: 'Détail mouvement yi', helpId: 'portails.proprietaire.compte.mouvements' }
    ],
    keywords: [
      'compte',
      'solde',
      'reversement',
      'virement',
      'honoraires',
      'relevé',
      'argent',
      'xaalis',
      'propriétaire',
      'boroom kër',
      'dû',
      'bor'
    ]
  },
  {
    id: 'portails.proprietaire.compte.solde',
    kind: 'section',
    title: 'Solde bi ak indicateur yu compte bi',
    summary:
      'Benn phrase dafay wax kan moo war a fey kan, carte yi topp ci wane li def solde boobu. Carte bu nekk dafay wane benn total ci FCFA.',
    howToRead: {
      columns: [],
      notes: [
        '« Li la agence bi war a fey » : solde bi dafa positif, mooy xaalis bi la agence bi war a delloo. « Li nga war a fey agence bi » : solde bi dafa négatif. « Sa compte mu ngi à jour » : solde bi zéro la.',
        '« Loyer yi ñu encaisser » : loyer yi agence bi jot ngir sa bien yi.',
        '« Honoraires de gestion » ak « TVA sur honoraires » : li agence bi di téye ngir liggéeyam, boole ci taxe bi.',
        '« Dépense yi » : frais yi agence bi fey ngir sa bien yi (ci misaal réparation).',
        '« Reversement yi ñu jot » : xaalis bi agence bi fey ba noppi.',
        '« Retenue à la source » dafay wàññi solde bi ; « Dépôt de garantie conservé » dafay yokk solde bi ; « Yeneen mouvement » dafay boole bépp beneen écriture, ak signe bi mu am. Ñetti carte yooyu duñu feeñ lu dul su seen montant du zéro.'
      ]
    },
    consequences: ['Chiffre yii ay total lañu yu agence bi calculé ; mënuloo leen soppi fii.'],
    faq: [
      {
        q: 'Lu tax solde bi méngoowul ak li ma yaakaaroon ne dinaa ko jot ?',
        a: 'Solde bi dafay boole total yépp : loyer yi ñu encaisser, moins honoraires, taxe, dépense, reversement ak retenue. Xoolaatal détail mouvement yi ngir gis écriture bu nekk.'
      },
      {
        q: 'Fan laa mën a xoole lan la benn dépense di tekki ?',
        a: 'Ci « Détail mouvement yi » : colonne « Libellé » dafay faramfàcce écriture bu nekk, « Bien » di wane bien bi ñuy wax.'
      },
      {
        q: 'Ndax dépôt de garantie bu sama locataire mingi ci sama solde ?',
        a: 'Li agence bi téye rekk (« Dépôt de garantie conservé »). Li ci des dañu koy yoral locataire bi, ñu koy xoole ci écran « Dépôt de garantie yi ».'
      }
    ],
    related: [
      { label: 'Dépôt de garantie yi', helpId: 'portails.proprietaire.cautions' },
      { label: 'Détail mouvement yi', helpId: 'portails.proprietaire.compte.mouvements' }
    ],
    keywords: [
      'solde',
      'honoraires',
      'tva',
      'retenue à la source',
      'dépenses',
      'loyers encaissés',
      'loyer yi ñu encaisser'
    ]
  },
  {
    id: 'portails.proprietaire.compte.reversements',
    kind: 'table',
    title: 'Reversement yi ñu jot',
    summary:
      'Ligne bu nekk mooy xaalis bu la agence bi fey. Tableau bi dafay wane date bi, numéro bi, mode paiement bi, référence bi, montant bi ak su ñu ko neenal.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Date', description: 'Bés bi ñu def reversement bi.' },
        { key: 'number', label: 'Numéro', description: 'Numéro reversement bi, agence bi moo ko jox.' },
        {
          key: 'mode',
          label: 'Mode',
          description: 'Espèces, Virement bancaire, Chèque, Mobile Money walla Leneen.'
        },
        {
          key: 'reference',
          label: 'Référence',
          description:
            'Ci misaal numéro virement walla chèque. Ab tiret (—) dafay tekki ne enregistreruñu benn référence.'
        },
        { key: 'montant', label: 'Montant', description: 'Xaalis bi ñu fey, ci FCFA.' },
        {
          key: 'statut',
          label: 'Statut',
          description:
            'Dara nekku ci ngir reversement bu baax ; « Neenal nañu ko » ngir reversement bu agence bi neenal.'
        }
      ],
      statuses: [
        { value: 'VALIDATED', label: '(amul étiquette)', description: 'Reversement bu baax.' },
        {
          value: 'VOIDED',
          label: 'Neenal nañu ko',
          description: 'Reversement bu agence bi neenal ; mingi des ci historique bi.'
        }
      ],
      notes: ['Ci téléphone, reversement bu nekk dafay feeñ ci carte.']
    },
    steps: [
      { title: 'Seetal', detail: 'Bindal ab numéro walla ab référence ci recherche bi.' },
      { title: 'Filtrer', detail: 'Wàññil lim bi ci Mode, Statut walla Date.' },
      { title: 'Exporter', detail: 'Bouton export bi dafay yebbi lim bi, boole ci filtre yi.' }
    ],
    faq: [
      {
        q: 'Lu tax benn reversement am statut « Neenal nañu ko » ?',
        a: 'Agence bi moo ko neenal ginaaw bi mu ko enregistré, ci misaal ngir jubbanti ab njuumte. Laaj ko détail bi.'
      },
      {
        q: 'Lim bi amul dara.',
        a: '« Defaguñu benn reversement » : agence bi delloogul la dara.'
      },
      {
        q: 'Ndax reversement bu ñu neenal mingi bokk ci sama solde ?',
        a: 'Laajal sa agence ngir wóor : écran bi dafay wane statut bi waaye du faramfàcce njeexitalam ci solde bi.'
      }
    ],
    related: [{ label: 'Sama compte', helpId: 'portails.proprietaire.compte' }],
    keywords: ['reversement', 'virement', 'paiement reçu', 'paiement bu ñu jot', 'versement', 'mobile money', 'chèque']
  },
  {
    id: 'portails.proprietaire.compte.mouvements',
    kind: 'table',
    title: 'Détail mouvement yi',
    summary:
      'Ligne bu nekk mooy ab écriture ci sa compte : loyer bi ñu encaisser, honoraires, dépense, reversement, ak yeneen. Colonne bu mujj bi dafay joxe solde bi topp ci écriture bi.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Date', description: 'Date bu écriture bi.' },
        {
          key: 'type',
          label: 'Type',
          description:
            'Loyer bi ñu encaisser, Honoraires de gestion, TVA sur honoraires, Dépense, Reversement, Neenal, Retenue à la source walla Dépôt de garantie conservé.'
        },
        { key: 'libelle', label: 'Libellé', description: 'Mbind mu écriture bi, agence bi moo ko bind.' },
        {
          key: 'bien',
          label: 'Bien',
          description:
            'Bien bi ñuy wax, walla su amul, numéro bail bi. Ab tiret (—) su fekkee amul benn bu ñu ci lëkkale.'
        },
        {
          key: 'montant',
          label: 'Montant',
          description: 'Signe + dafay jiitu su xaalis bi duggee ci sa compte ; su ci génnee, dafay xonk ak signe moins.'
        },
        { key: 'solde', label: 'Solde après', description: 'Sa solde bi topp ci saa si écriture boobu.' }
      ],
      notes: ['Ci téléphone, mouvement bu nekk dafay feeñ ci carte.']
    },
    steps: [
      { title: 'Seetal', detail: 'Bindal ab libellé, ab bien walla ab numéro bail.' },
      { title: 'Filtrer', detail: 'Wàññil lim bi ci Type, Bien walla Date.' },
      { title: 'Exporter', detail: 'Bouton export bi dafay yebbi lim bi, boole ci filtre yi.' }
    ],
    faq: [
      {
        q: 'Lan la « Neenal » di tekki ?',
        a: 'Agence bi dafa neenal ab écriture bu jiitu. Ñaari ligne yi yépp dañuy des di feeñ ngir denc seen tànk.'
      },
      {
        q: 'Lu tax benn montant xonk ?',
        a: 'Mooy xaalis bu génn ci sa compte (honoraires, dépense, reversement…).'
      },
      {
        q: 'Xamuma li benn libellé di wax.',
        a: 'Agence bi mooy bind libellé bi. Jokkool ak moom, nga wax ko date bi ak montant bi.'
      }
    ],
    related: [{ label: 'Solde bi ak indicateur yi', helpId: 'portails.proprietaire.compte.solde' }],
    keywords: ['mouvement', 'écriture', 'opération', 'loyer encaissé', 'honoraires', 'dépense', 'xaalis']
  },

  // -------------------------------------------------- Dépôts de garantie
  {
    id: 'portails.proprietaire.cautions',
    kind: 'page',
    title: 'Dépôt de garantie yi',
    summary:
      'Toppug dépôt de garantie yi locataire yu sa bien yi dugal : montant bi ñu waaj, li agence bi yor, li ñu téye, ak historique dépôt bu nekk. Écran bii xool rekk nga ci mën.',
    purpose:
      'Dépôt de garantie mooy xaalis bu locataire bi dugal bi muy dugg, agence bi di ko ko yoral. Du ab revenu : du dugg ci sa revenu yi. Fii ngay xoole fu mu tollu.',
    steps: [
      {
        title: 'Jàng total yi',
        detail:
          'Carte « Total » (limu dépôt yi), « Total détenu », « Total retenu » ak « Total libéré » dañuy tënk lépp.'
      },
      {
        title: 'Xool lim bi',
        detail: 'Ligne bu nekk mooy benn dépôt, ak bien bi, locataire bi, montant yi ak statut bi.'
      },
      {
        title: 'Xool historique benn dépôt',
        detail:
          'Bësal « Mouvement yi » : benn palanteer dafay lim opération bu nekk (collecte, retenue, remboursement…).'
      },
      { title: 'Yeesal', detail: 'Bouton « Yeesal » dafay yebaat lim bi.' }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : agence bi mooy saytu dépôt yi.',
      'Dépôt bi du mukk bokk ci sa revenu yi walla ci solde « Sama compte », lu dul li agence bi téye (« Dépôt de garantie conservé »).'
    ],
    faq: [
      {
        q: 'Lu wuutale « Montant détenu » ak « Montant retenu » ?',
        a: '« Détenu » mooy li agence bi di yoral locataire bi (li ñu dajale, moins li ñu delloo ak li ñu confisqué). « Retenu » dafay boole retenue yi nekk ci yoon ak xaalis yi ñu confisqué.'
      },
      {
        q: 'Lu tax statut bi nekk « Mu ngi xaar » ?',
        a: 'Dajalaguñu dara ci dépôt bii.'
      },
      {
        q: 'Gisuma benn dépôt.',
        a: 'Enregistreruñu benn dépôt ngir sa bien yi : écran bi dafay wane « Gisuñu benn dépôt de garantie ».'
      }
    ],
    related: [
      { label: 'Tableau dépôt yi', helpId: 'portails.proprietaire.cautions.tableau' },
      { label: 'Sama compte', helpId: 'portails.proprietaire.compte' }
    ],
    keywords: ['caution', 'dépôt de garantie', 'garantie', 'remboursement', 'retenue', 'locataire', 'xaalis']
  },
  {
    id: 'portails.proprietaire.cautions.indicateurs',
    kind: 'section',
    title: 'Total dépôt de garantie yi',
    summary: 'Ñeenti carte ñoo tënk sa dépôt de garantie yi : seen lim, li ñu yor, li ñu téye ak li ñu libéré.',
    purpose: 'Dañu lay may nga xam ci saa si fu dépôt sa locataire yi tollu, te doo jàng lim bi ligne ak ligne.',
    howToRead: {
      notes: [
        'Total : limu dépôt de garantie yu sa bien yi.',
        'Total détenu : xaalis bi agence bi di yoral locataire yi (li ñu dajale, moins li ñu delloo, moins li ñu confisqué).',
        'Total retenu : retenue yi nekk ci yoon, dolli ci xaalis yi ñu confisqué.',
        'Total libéré : ngir dépôt yi am statut « Delloo nañu ko » walla « Confisqué », montant dépôt bi moins li agence bi di yor ba léegi.',
        'Montant yi ci FCFA lañu, te dañu boole sa dépôt yépp, du xët wi ñu wane rekk.'
      ]
    },
    faq: [
      {
        q: 'Ndax xaalis yii mingi bokk ci sama revenu yi ?',
        a: 'Déedéet. Dépôt de garantie dañu koy yoral locataire bi, du dugg ci sa revenu yi.'
      },
      {
        q: 'Lu tax « Total libéré » zéro ?',
        a: 'Amagul benn ci sa dépôt bu am statut « Delloo nañu ko » walla « Confisqué ».'
      },
      {
        q: 'Fan laa mën a xoole détail dépôt bu nekk ?',
        a: 'Ci lim bi ci suuf : colonne « Montant détenu » ak bouton « Mouvement yi » ñoo joxe détail bi.'
      }
    ],
    related: [{ label: 'Dépôt de garantie yi', helpId: 'portails.proprietaire.cautions' }],
    keywords: ['total détenu', 'total retenu', 'total libéré', 'caution', 'dépôt de garantie']
  },
  {
    id: 'portails.proprietaire.cautions.tableau',
    kind: 'table',
    title: 'Limu dépôt de garantie yi',
    summary:
      'Benn ligne ngir dépôt de garantie bu nekk ci sa bien yi. Dinga ci gis montant bi ñu waaj, li agence bi yor, li mu téye ak fu dépôt bi tollu.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Propriété', description: 'Adresse bien bi ñu luwe.' },
        { key: 'tenantName', label: 'Locataire', description: 'Locataire principal bu bail bi.' },
        { key: 'depositAmount', label: 'Montant dépôt bi', description: 'Montant bi ñu waaj ngir dépôt bii, ci FCFA.' },
        {
          key: 'currentHeldAmount',
          label: 'Montant détenu',
          description: 'Li agence bi di yoral locataire bi : li ñu dajale, moins li ñu delloo, moins li ñu confisqué.'
        },
        {
          key: 'withheldAmount',
          label: 'Montant retenu',
          description:
            'Retenue yi nekk ci yoon, dolli ci xaalis yi ñu confisqué. Zéro ngir dépôt bu mat. Bësal boppu colonne bi ngir tànn toftalante gi.'
        },
        { key: 'status', label: 'Statut', description: 'Fu dépôt bi tollu (xoolal ci suuf).' },
        {
          key: 'actions',
          label: 'Action yi',
          description: '« Mouvement yi » dafay ubbi historique dépôt bi.'
        }
      ],
      statuses: [
        { value: 'PENDING', label: 'Mu ngi xaar', description: 'Dajalaguñu dara.' },
        {
          value: 'COLLECTED',
          label: 'Dajale nañu ko',
          description: 'Encaisser nañu dépôt bi te enregistreruñu benn retenue walla remboursement.'
        },
        { value: 'HELD', label: 'En retenue', description: 'Ab wàll ci dépôt bi dugal nañu ko en retenue.' },
        { value: 'REFUNDED', label: 'Delloo nañu ko', description: 'Delloo nañu locataire bi ab xaalis.' },
        { value: 'FORFEITED', label: 'Confisqué', description: 'Confisqué nañu ab xaalis.' }
      ],
      notes: [
        'Montant yu dépôt bi ñooy dogal statut bi, ci toftalante gii : en retenue, ba noppi delloo, ba noppi confisqué.'
      ]
    },
    steps: [
      { title: 'Ubbil historique bi', detail: 'Bësal « Mouvement yi » ci ligne bi nga bëgg.' },
      { title: 'Exporter', detail: 'Bouton export bi dafay yebbi lim bi.' }
    ],
    faq: [
      {
        q: 'Lu tax dépôt bu am « Delloo nañu ko » di wane montant détenu ba léegi ?',
        a: 'Remboursement bi mën na nekk ab wàll rekk. Montant détenu mooy li agence bi di téye ba léegi.'
      },
      {
        q: 'Kan mooy dogal retenue bi walla remboursement bi ?',
        a: 'Agence bi mooy enregistrer opération yooyu. Yaw xool rekk nga leen di mën fii, mënuloo leen soppi.'
      },
      {
        q: 'Ndax montant yi mingi bokk ci sama revenu yi ?',
        a: 'Déedéet. Dépôt de garantie xaalis la bu ñu yoral locataire bi, du ab revenu.'
      }
    ],
    related: [{ label: 'Historique mouvement yi', helpId: 'portails.proprietaire.cautions.mouvements' }],
    keywords: ['caution', 'dépôt', 'retenue', 'remboursé', 'delloo', 'confisqué', 'détenu']
  },
  {
    id: 'portails.proprietaire.cautions.mouvements',
    kind: 'table',
    title: 'Historique mouvement yu benn dépôt',
    summary:
      'Limu opération yépp yi ñu enregistrer ci benn dépôt de garantie, li gëna bees jiitu. « Mouvement yi » mooy ubbi lim bi.',
    howToRead: {
      columns: [
        {
          key: 'type',
          label: 'Type',
          description: 'Collecte, Mise en retenue, Libération, Remboursement, Retenue définitive walla Ajustement.'
        },
        { key: 'amount', label: 'Montant', description: 'Montant opération bi, ci FCFA.' },
        { key: 'createdAt', label: 'Date', description: 'Date ak waxtu bi ñu ko enregistré.' },
        { key: 'note', label: 'Note', description: 'Commentaire agence bi. Ab tiret (-) su amul.' },
        { key: 'createdBy', label: 'Ki ko sos', description: 'Nit ki ci agence bi enregistré opération bi.' }
      ]
    },
    faq: [
      {
        q: 'Lan la « Libération » di tekki ?',
        a: 'Xaalis bu ñu dugaloon en retenue lañu bàyyi. Libellé boobu ci agence bi la bawoo ; su la wóorul, laaj ko détail bi.'
      },
      {
        q: 'Lu tax palanteer bi amul dara ?',
        a: 'Enregistreruñu benn opération ci dépôt bii : « Gisuñu benn mouvement ».'
      },
      {
        q: 'Ndax mën naa jubbanti ab opération ?',
        a: 'Déedéet, agence bi rekk mooy mën a def loolu.'
      }
    ],
    related: [{ label: 'Limu dépôt yi', helpId: 'portails.proprietaire.cautions.tableau' }],
    keywords: ['mouvement', 'historique', 'collecte', 'retenue', 'remboursement', 'confiscation']
  },

  // -------------------------------------------------- Maintenance
  {
    id: 'portails.proprietaire.incidents',
    kind: 'page',
    title: 'Maintenance',
    summary:
      'Toppug ticket maintenance yi ñu ubbi ci sa bien yi : réparation, panne, liggéey. Dinga gis fu ticket bu nekk tollu ; agence bi mooy liggéey ci.',
    purpose:
      'Su locataire waxee jafe-jafe walla su ko agence bi ubbee, dañuy sos ab ticket. Écran bii dafay yégal la te doo woo agence bi. Mënuloo ci sos ticket, mënuloo ci tontu, mënuloo ko tëj.',
    steps: [
      {
        title: 'Jàng total yi',
        detail:
          '« Total », « Yi ubbiku » (ticket yu ñu déclaré), « En cours » (en cours walla assigné) ak « Résolus » dañuy topp sa filtre yi.'
      },
      {
        title: 'Seet ak filtrer',
        detail: 'Seetal ab titre walla ab propriété, ba noppi filtrer ci Statut, Priorité, Catégorie walla Propriété.'
      },
      { title: 'Ubbil ab ticket', detail: 'Bësal « Détail » ngir xool fiche bu mat bi.' },
      { title: 'Yeesal', detail: 'Bouton « Yeesal » dafay yebaat lim bi.' }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën : mënuloo sos ticket, mënuloo ko soppi.',
      'Fii duñu wane njëgu ticket bi.'
    ],
    faq: [
      {
        q: 'Nan laa mën a waxe ab panne ci sama bien ?',
        a: 'Du ci écran bii : jokkool ak agence bi walla laaj sa locataire mu wax ko ci portail boppam.'
      },
      {
        q: 'Lan la « Yi ubbiku » di lim ?',
        a: 'Ticket yi am statut « Déclaré », te kenn jëlagu leen.'
      },
      {
        q: 'Lu tax total yi di soppi su ma filtrer ?',
        a: 'Dañu leen di calculé ci ticket yi méngoo ak sa filtre yi.'
      }
    ],
    related: [
      { label: 'Tableau ticket yi', helpId: 'portails.proprietaire.incidents.tableau' },
      { label: 'Fiche benn ticket', helpId: 'portails.proprietaire.incidents.detail' }
    ],
    keywords: [
      'maintenance',
      'incident',
      'panne',
      'réparation',
      'ticket',
      'travaux',
      'liggéey',
      'jafe-jafe',
      'plomberie',
      'électricité'
    ]
  },
  {
    id: 'portails.proprietaire.incidents.indicateurs',
    kind: 'section',
    title: 'Total ticket yi',
    summary: 'Ñeenti carte ñooy lim sa ticket maintenance yi : total bi, yi ubbiku, yi en cours ak yi résolus.',
    purpose: 'Dañuy wane ci saa si ñaata ticket ñooy xaar agence bi ak ñaata ñoo jeex.',
    howToRead: {
      notes: [
        'Total : ticket yépp yi méngoo ak recherche bi ak filtre yi.',
        'Yi ubbiku : ticket yi am statut « Déclaré », te kenn jëlagu leen.',
        'En cours : ticket yi ñu nekk di liggéey walla yi ñu assigné ba noppi.',
        'Résolus : ticket yi am statut « Résolu ».',
        'Yeneen statut yi ci « Total » rekk lañu leen di lim.',
        'Chiffre yi dañu leen calculé ci ticket yépp yi méngoo, du ci xët wi ñu wane rekk.'
      ]
    },
    faq: [
      {
        q: 'Lu tax su ñu booloo ñetti carte yi, du yegg ci total bi ?',
        a: 'Ticket bu nekkul déclaré, nekkul en cours, nekkul résolu, ci « Total » rekk lañu koy lim.'
      },
      {
        q: 'Chiffre yi dañuy soppi su ma filtrer. Ndax loolu dafa normal ?',
        a: 'Waaw, carte yi dañuy topp recherche bi ak filtre yi nga tànn.'
      },
      {
        q: 'Fan laa mën a xoole njëgu ticket yi ?',
        a: 'Fenn ci écran bii : duñu wane njëgu ticket bi.'
      }
    ],
    related: [{ label: 'Maintenance', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['ouverts', 'yi ubbiku', 'en cours', 'résolus', 'tickets', 'maintenance']
  },
  {
    id: 'portails.proprietaire.incidents.tableau',
    kind: 'table',
    title: 'Limu ticket yi',
    summary:
      'Ligne bu nekk mooy ab ticket maintenance ci benn ci sa bien yi, ak catégorieam, prioritéam, statutam ak dateam.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Propriété', description: 'Adresse bien bi ñuy wax.' },
        { key: 'title', label: 'Titre', description: 'Tënk jafe-jafe bi.' },
        { key: 'category', label: 'Catégorie', description: 'Plomberie, Électricité, Climatisation walla Leneen.' },
        { key: 'priority', label: 'Priorité', description: 'Basse, Moyenne, Haute walla Urgente.' },
        { key: 'status', label: 'Statut', description: 'Fu ticket bi tollu (xoolal ci suuf).' },
        { key: 'createdAt', label: 'Date', description: 'Date bi ñu sos ticket bi.' },
        { key: 'actions', label: 'Action yi', description: '« Détail » dafay ubbi fiche ticket bi.' }
      ],
      statuses: [
        { value: 'DECLARED', label: 'Déclaré', description: 'Wax nañu jafe-jafe bi, waaye kenn jëlagu ko.' },
        {
          value: 'ASSIGNED',
          label: 'Assigné',
          description: 'Dénk nañu ticket bi ab nit walla ab prestataire.'
        },
        { value: 'IN_PROGRESS', label: 'En cours', description: 'Tàmbali nañu liggéey ci.' },
        { value: 'RESOLVED', label: 'Résolu', description: 'Jafe-jafe bi faju na.' },
        { value: 'CANCELED', label: 'Neenal nañu ko', description: 'Neenal nañu ticket bi.' }
      ],
      notes: ['Ticket yi gëna bees ñooy jiitu.']
    },
    steps: [
      { title: 'Seetal', detail: 'Bindal ab titre walla ab adresse.' },
      { title: 'Filtrer', detail: 'Statut, Priorité, Catégorie walla Propriété.' },
      { title: 'Ubbil', detail: 'Bësal « Détail ».' },
      { title: 'Exporter', detail: 'Bouton export bi dafay yebbi lim bi, boole ci filtre yi.' }
    ],
    faq: [
      {
        q: 'Gisuma ab ticket bu ma xam.',
        a: 'Saytul sa filtre yi. Ticket yu sa bien yi rekk ñooy feeñ.'
      },
      {
        q: 'Kan mooy soppi statut bi ?',
        a: 'Agence bi, ci ni muy liggéeye ci.'
      },
      {
        q: 'Lu tax benn njëg feeñul ?',
        a: 'Duñu wane njëgu maintenance ci écran bii.'
      }
    ],
    related: [{ label: 'Fiche benn ticket', helpId: 'portails.proprietaire.incidents.detail' }],
    keywords: ['ticket', 'panne', 'priorité', 'urgent', 'statut', 'maintenance']
  },
  {
    id: 'portails.proprietaire.incidents.detail',
    kind: 'section',
    title: 'Détail ticket bi',
    summary:
      'Fiche bu mat bu ab ticket : information yi, pièce jointe yi, commentaire yi ak historique statut yi. « Détail » mooy ubbi ko.',
    howToRead: {
      notes: [
        'Information : titre, statut, catégorie, priorité, propriété, date bi ñu ko sos, bérab bi su amee ak description bi.',
        '« Prestataire bi ñu ko dénk » : prestataire bi ñu tànn, ak téléphone bi su ñu ko xamee, su amee benn. « Jëfandikukat bi ñu ko dénk » : nit ki ci agence bi yor ticket bi, walla « Joxaguñu ko kenn ».',
        '« Pièce jointe yi » : fichier yi lëkkaloo ak ticket bi, mën nga leen yebbi.',
        '« Commentaire yi » : message yi ñu weccoo ci ticket bi, ak ki ko bind ak date bi.',
        '« Historique statut yi » : coppite bu nekk, jóge ci statut bu njëkk dem ci bu bees, ak date bi, note bu mën a am ak nit ki.'
      ]
    },
    faq: [
      {
        q: 'Lu tax historique bi di wane ay baat ci anglais (DECLARED, IN_PROGRESS) ?',
        a: 'Historique bi dafay bind statut yi ni leen application bi enregistré : DECLARED = Déclaré, ASSIGNED = Assigné, IN_PROGRESS = En cours, RESOLVED = Résolu, CANCELED = Neenal nañu ko.'
      },
      {
        q: 'Ndax mën naa bind ab commentaire ?',
        a: 'Déedéet, palanteer bii xool rekk nga ci mën.'
      },
      {
        q: 'Fan laa mën a fekk njëgu réparation bi ?',
        a: 'Duñu ko wane fii. Laajal ko agence bi.'
      }
    ],
    related: [{ label: 'Limu ticket yi', helpId: 'portails.proprietaire.incidents.tableau' }],
    keywords: ['ticket', 'détail', 'commentaire', 'pièce jointe', 'historique', 'prestataire']
  },

  // -------------------------------------------------- Documents
  {
    id: 'portails.proprietaire.documents',
    kind: 'page',
    title: 'Document yi',
    summary:
      'Document location yi lëkkaloo ak sa bien yi : contrat de bail, avenant, quittance, reçu de dépôt ak relevé. Mën nga leen seet, filtrer leen ak yebbi leen.',
    purpose:
      'Agence bi mooy defar document yii ngir yor sa bien yi. Fii dinga fekk yi lëkkaloo ak ab bail, ab échéance walla ab paiement ci sa bien yi, te doo leen laaj agence bi.',
    steps: [
      { title: 'Seetal', detail: 'Bindal ab titre walla numéro document.' },
      { title: 'Filtrer', detail: 'Tànnal benn walla ay Type, walla ab Propriété.' },
      {
        title: 'Jàng lim bi',
        detail: 'Document yi ñu ngi ci carte yu ñu xaaj ci type, ak seen statut, bien bi ak date bi ñu ko génne.'
      },
      { title: 'Yebbil', detail: 'Bësal « Yebbil » ci ligne document bi.' },
      { title: 'Wër ci xët yi', detail: 'Su lim bi guddee, jëfandikool pagination bi ci suufu xët wi.' }
    ],
    consequences: [
      'Yebbi dafay denc fichier bi ci sa appareil ; du soppi dara.',
      'Document yu sa bien yi rekk ngay gis. Document yu ñu neenal duñu feeñ.'
    ],
    faq: [
      {
        q: 'Lan la « Brouillon » di tekki ?',
        a: 'Document bi jeexagul. « Final » mooy document bu ñu validé ; document bu ñu neenal duñu ko wane.'
      },
      {
        q: 'Yebbi bi antuwul.',
        a: 'Ab message njuumte dafay feeñ. Jéemaatal, su ko weyee jokkool ak agence bi : mën na am fichier bi enregistreruñu ko.'
      },
      {
        q: 'Fan la document yu sama patrimoine nekk (titre de propriété, plan) ?',
        a: 'Ci fiche benn bien ci « Sama patrimoine », onglet « Document yi », su sa agence activer vue boobu.'
      }
    ],
    related: [{ label: 'Fiche benn bien ci patrimoine bi', helpId: 'portails.proprietaire.patrimoine-detail' }],
    keywords: ['document', 'contrat', 'quittance', 'reçu', 'avenant', 'relevé', 'télécharger', 'yebbi', 'pdf']
  },
  {
    id: 'portails.proprietaire.documents.liste',
    kind: 'section',
    title: 'Document yi ci type',
    summary:
      'Document yu xët wi dañu leen dajale ci type, type bu nekk am carteam ak limu document yi. Ligne bu nekk dafay wane titre bi, statut bi, bien bi ak date bi.',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: 'Brouillon', description: 'Document bu jeexagul.' },
        { value: 'FINAL', label: 'Final', description: 'Document bu ñu validé.' },
        {
          value: 'VOID',
          label: 'Neenal nañu ko',
          description: 'Statut bii am na, waaye document yooyu duñu leen wane ci portail bi.'
        }
      ],
      notes: [
        'Type yi : Contrat de bail, Avenant, Quittance de loyer, Quittance, Reçu de dépôt, Relevé, Leneen.',
        'Chiffre bi ci pastille bi mooy bu xët wi ñu wane, du total bi.',
        '« Émis le » mooy date bi ñu génne document bi ; mën na ñàkk.'
      ]
    },
    faq: [
      {
        q: 'Lu tax benn type nekkul ?',
        a: 'Amul benn document bu type boobu ngir sa bien yi, walla mingi ci beneen xët walla nekkul ci sa filtre yi.'
      },
      {
        q: 'Lu wuutale « Quittance de loyer » ak « Quittance » ?',
        a: 'Ñaari type yu wuute lañu ci application bi. Su la wóorul, ubbil document bi.'
      },
      {
        q: 'Benn document amul titre.',
        a: 'Suko defee écran bi dafay wane numéroam walla ab identifiant bu gàtt.'
      }
    ],
    related: [{ label: 'Document yi', helpId: 'portails.proprietaire.documents' }],
    keywords: ['type de document', 'brouillon', 'final', 'quittance', 'contrat']
  },

  // -------------------------------------------------- Rapports
  {
    id: 'portails.proprietaire.rapports',
    kind: 'page',
    title: 'Rapport yi',
    summary:
      "Ñetti formulaire ngir yebbi ab fichier : ab rapport revenu, ab rapport d'occupation, walla ab export donnée (paiement, échéance, bail).",
    purpose:
      'Fichier yii dañu lay jariñ ci sa comptabilité walla sa dossier yi. Sa bien yi rekk lañuy wax. Yónneewuñu dara kenn : fichier bi ci sa appareil lay yebbikoo.',
    steps: [
      {
        title: 'Tànn formulaire bi',
        detail: "« Rapport revenu yi », « Rapport d'occupation » walla « Export donnée yi »."
      },
      {
        title: 'Feesal case yi',
        detail:
          'Case yi ñu màndargaal ne faaw nga ko, faaw nga ko feesal ; yi ñu bind « soo bëggee » mën nga leen bàyyi ñu des neen.'
      },
      { title: 'Générer', detail: 'Bësal « Générer rapport bi » (walla « Exporter donnée yi »).' },
      {
        title: 'Jël fichier bi',
        detail: 'Navigateur bi dafay yebbi fichier bi ; ab message dafay wax ndax antu na walla antuwul.'
      }
    ],
    consequences: [
      'Générer ab rapport du soppi benn donnée.',
      'Rapport yi dañuy yebbiku te doo leen jëkk a gis : ubbil fichier bi ci li nga yebbi.'
    ],
    faq: [
      {
        q: 'Lu tax jotuma dara ?',
        a: 'Su génération bi antuwul, ab message njuumte dafay feeñ, ci misaal su amul benn bien bu ñu lëkkale ak sa compte.'
      },
      {
        q: 'Ban format laa war a tànn ?',
        a: 'PDF ngir jàng walla imprimer ; CSV walla Excel ngir liggéey ci chiffre yi ci ab tableur.'
      },
      {
        q: 'Ndax rapport yi dañuy am bien yu yeneen propriétaire ?',
        a: 'Déedéet, say bien rekk.'
      }
    ],
    related: [
      { label: 'Rapport revenu yi', helpId: 'portails.proprietaire.rapports.revenus' },
      { label: "Rapport d'occupation", helpId: 'portails.proprietaire.rapports.occupation' },
      { label: 'Export donnée yi', helpId: 'portails.proprietaire.rapports.export' }
    ],
    keywords: ['rapport', 'export', 'pdf', 'excel', 'csv', 'revenus', 'revenu', 'occupation', 'télécharger', 'yebbi']
  },
  {
    id: 'portails.proprietaire.rapports.revenus',
    kind: 'section',
    title: 'Rapport revenu yi',
    summary:
      'Ab fichier buy boole loyer yi ñu encaisser ci période bi nga tànn, ci bien bu nekk ak weer wu nekk. Mën nga ko yebbi ci PDF, CSV walla Excel.',
    howToRead: {
      notes: [
        'Période : faaw nga ko, dale ci bés bi muy tàmbali ba bés bi muy jeex. Paiement yi antu ci période bii rekk lañuy lim.',
        'Propriété : soo bëggee. Su nekkee neen, rapport bi dafay boole sa propriété yépp.',
        'Format : PDF (su tànnuloo dara), CSV walla Excel.',
        'Fichier bi dafay am total revenu yi, limu paiement yi, détail bi ci bien bu nekk ak weer wu nekk.',
        'Dépôt de garantie bu ñu encaisser du ab revenu : duñu ko lim.'
      ]
    },
    steps: [
      { title: 'Période', detail: 'Tànnal date bi muy tàmbali ak date bi muy jeex.' },
      { title: 'Propriété', detail: 'Su la soxlaa, wàññil rapport bi ci benn bien.' },
      { title: 'Format', detail: 'PDF, CSV walla Excel.' },
      { title: 'Générer', detail: 'Bësal « Générer rapport bi ».' }
    ],
    consequences: ['Turu fichier bi mooy « revenue-report » topp ci date bu tey.'],
    faq: [
      {
        q: 'Total bi méngoowul ak sama relevé « Sama compte ».',
        a: 'Rapport bi dafay lim loyer yi ñu encaisser ci période bi, te amu ci honoraires walla dépense. Compte bi moom dafay boole li ñu ciy génne ak reversement yi.'
      },
      {
        q: 'Formulaire bi bañ na dem.',
        a: 'Période bi ak format bi faaw nga leen.'
      },
      {
        q: 'Benn bien bu ma tànn dafay joxe njuumte.',
        a: 'Sa bien yi rekk lañuy nangu ; bien bu nekkul ci sa lim dañu koy jàppe ni ku ñu gisul.'
      }
    ],
    related: [{ label: 'Revenu yi', to: '/owner/revenues' }],
    keywords: ['revenus', 'revenu yi', 'loyers encaissés', 'rapport financier', 'période']
  },
  {
    id: 'portails.proprietaire.rapports.occupation',
    kind: 'section',
    title: "Rapport d'occupation",
    summary:
      "Ab fichier buy wax, ci date bi nga tànn, ban bien lañu luwe woon walla ban moo disponible, ak taux d'occupation bi. Mën nga ko yebbi ci PDF, CSV walla Excel.",
    howToRead: {
      notes: [
        'Date : faaw nga ko, bu tey lañu ciy jëkk a def. Ab bien dafa « Loué » su amoon ab bail bu actif walla bu jeex bu boole date boobu, su ko deful « Disponible ».',
        'Format : PDF (su tànnuloo dara), CSV walla Excel.',
        "Fichier bi dafay joxe limu bien yi, limu yi ñu luwe ak yi disponible, taux d'occupation bi, ak ngir bien bu nekk bail bi dox (numéro, locataire, date)."
      ]
    },
    steps: [
      { title: 'Date', detail: 'Tànnal date bi nga bëgg a xool (bu weesu walla bu tey).' },
      { title: 'Format', detail: 'PDF, CSV walla Excel.' },
      { title: 'Générer', detail: 'Bësal « Générer rapport bi ».' }
    ],
    consequences: ['Rapport bi du wax ci benn propriété rekk : dafay boole sa bien yépp.'],
    faq: [
      {
        q: 'Ndax mën nañu xool occupation bi ci date bu weesu ?',
        a: 'Waaw : tànnal date boobu. Li génn dafay wane bail yu jamono jooja, du ni bien bi mel tey.'
      },
      {
        q: "Nan lañuy calculé taux d'occupation bi ?",
        a: 'Limu bien yi ñu luwe ci date bi, ñu xaaj ko ci limu sa bien yépp.'
      },
      {
        q: 'Lu tax ab bien « Disponible » te am ku ci dëkk ?',
        a: 'Amul benn bail bu actif walla bu jeex bu boole date bi nga tànn. Saytul date bi walla bail bi ak agence bi.'
      }
    ],
    related: [{ label: 'Rapport revenu yi', helpId: 'portails.proprietaire.rapports.revenus' }],
    keywords: ['occupation', "taux d'occupation", 'loué', 'disponible', 'vacance']
  },
  {
    id: 'portails.proprietaire.rapports.export',
    kind: 'section',
    title: 'Export donnée yi',
    summary:
      'Ab fichier CSV walla Excel bu am sa paiement yi, sa échéance yi walla sa bail yi, te mën nga ko wàññi ci période ak ci propriété.',
    howToRead: {
      notes: [
        'Type de données : faaw nga ko, « Paiement yi », « Échéance yi » walla « Bail yi ».',
        'Format : Excel (su tànnuloo dara) walla CSV. Export bii amul PDF.',
        'Période ak Propriété : soo bëggee. Su nekkee neen, export bi dafay boole date yépp ak sa bien yépp.'
      ]
    },
    steps: [
      { title: 'Type de données', detail: 'Paiement yi, Échéance yi walla Bail yi.' },
      { title: 'Format', detail: 'Excel walla CSV.' },
      { title: 'Wàññil', detail: 'Su la soxlaa, tànnal ab période ak ab propriété.' },
      { title: 'Exporter', detail: 'Bësal « Exporter donnée yi ».' }
    ],
    consequences: ['Turu fichier bi ci type bi nga tànn lay jóge, topp ci « export » ak date bu tey.'],
    faq: [
      {
        q: 'Période bi lu muy jariñ ci bail yi ?',
        a: 'War nañu ko wóorlu : écran bi dafay ko joxe ngir ñetti type yi, waaye faramfàcceewuñu njeexitalam ci bail yi.'
      },
      {
        q: 'Ndax mën naa ubbi CSV bi ci Excel ?',
        a: 'Waaw. Tànnal Excel su la gënalee ab fichier bu waajal ba noppi.'
      },
      {
        q: 'Ndax donnée yi ci sama bien yi rekk lañu yem ?',
        a: 'Waaw, saa yu nekk.'
      }
    ],
    related: [
      { label: 'Paiement yi', to: '/owner/payments' },
      { label: 'Échéance yi', to: '/owner/installments' }
    ],
    keywords: ['export', 'excel', 'csv', 'paiements', 'échéances', 'baux', 'données', 'donnée']
  },

  // -------------------------------------------------- Préférences
  {
    id: 'portails.proprietaire.preferences',
    kind: 'page',
    title: 'Préférence yi',
    summary:
      'Benn réglage rekk la fi am ci jamono jii : jot walla bañ a jot newsletter ak communication yu sa agence. Su ci bësee, ci saa si lay enregistré.',
    purpose:
      'Sa agence mën na la bind ngir xibaar, xelal walla offre. Réglage bii dafay wax ndax nangu nga message yooyu. Bokkul ci message yi jëm ci yoriinu sa bien yi.',
    steps: [
      { title: 'Ubbil xët wi', detail: 'Bouton bi dafay wane « Waaw » walla « Déedéet » ci li nga tànn léegi.' },
      {
        title: 'Soppil',
        detail: 'Bësal interrupteur bi ngir jóge ci « Déedéet » dem ci « Waaw », walla ci lu jaarewul noonu.'
      },
      {
        title: 'Saytul',
        detail: 'Ab message dafay dëggal : « Dinga jot newsletter yi. » walla « Dootuloo jot newsletter yi. »'
      }
    ],
    consequences: [
      'Coppite bi ci saa si lay enregistré, amul bouton « Dencal ».',
      'Su nekkee « Waaw », agence bi mën na la boole ci newsletter yi muy yónnee ay propriétaire. Su nekkee « Déedéet », doo ci bokk.',
      'Mën nga soppi sa xalaat saa su la neex.'
    ],
    faq: [
      {
        q: 'Ndax loolu dafay soppi message yi ci sama loyer walla sama bien yi ?',
        a: 'War nañu ko wóorlu : réglage bii newsletter bi rekk lay wax. Du dakkal message yu yoriin bi.'
      },
      {
        q: 'Gisuma dëggal bi.',
        a: 'Su enregistrement bi antuwul, ab message njuumte dafay feeñ. Jéemaatal.'
      },
      {
        q: 'Kan mooy gis li ma tànn ?',
        a: 'Sa agence, mu koy jëfandikoo ngir defar limu ñi muy yónnee.'
      }
    ],
    related: [{ label: 'Jot newsletter bi', helpId: 'portails.proprietaire.preferences.newsletter' }],
    keywords: ['préférences', 'newsletter', 'communications', 'abonnement', 'consentement', 'nangu']
  },
  {
    id: 'portails.proprietaire.preferences.newsletter',
    kind: 'section',
    title: 'Jot newsletter bi',
    summary:
      'Interrupteur « Waaw » / « Déedéet » buy may sa agence mu yónnee la newsletter ak communication (xibaar, xelal, offre).',
    howToRead: {
      notes: ['« Waaw » : nangu nga jot message yooyu. « Déedéet » : bañ nga leen (mooy li mu nekk fi ak tànnoo dara).']
    },
    consequences: [
      'Enregistrement bi ci saa si la, te mën nga dellu ginaaw.',
      'Agence bi mooy denc li nga tànn ; limu ñi muy yónnee newsletter, propriétaire yi wax « Waaw » rekk lañu ciy boole.'
    ],
    faq: [
      {
        q: 'Lan mooy xew su ma waxee « Déedéet » ?',
        a: 'Agence bi dootu la boole ci newsletter yi muy yónnee.'
      },
      {
        q: 'Ñaata message laa war a jot ?',
        a: 'Mingi aju ci sa agence ; écran bi du ko wax.'
      },
      {
        q: 'Ndax mën naa tànn canal bi (e-mail, WhatsApp) ?',
        a: 'Déedéet, réglage bii du ko may.'
      }
    ],
    keywords: ['newsletter', 'consentement', 'e-mail', 'communications', 'nangu']
  },

  // -------------------------------------------------- Patrimoine
  {
    id: 'portails.proprietaire.patrimoine',
    kind: 'page',
    title: 'Sama patrimoine',
    summary:
      'Gis-gis bu yaatu ci sa bien yi : valeur estimée bu sa wàll, plus-value latente, rendement yi ak prêt yi des. Information yi feeñ dañu aju ci li sa agence tànn a la wane.',
    purpose:
      'Écran bii dafay may nga natt li sa bien yi jar ak li ñuy indi. Xool rekk nga ci mën : agence bi mooy bind valorisation, emprunt ak liggéey yi.',
    steps: [
      {
        title: 'Jàng carte yi',
        detail:
          '« Nombre de biens » mingi fi saa yu nekk. « Valeur estimée (sa wàll) », « Plus-value latente » ak « Capital restant dû » dañuy feeñ su leen sa agence activer.'
      },
      {
        title: 'Xool « Sa bien yi »',
        detail:
          'Ligne bu nekk dafay joxe bien bi, sa quote-part, te ni ñu reglee : valorisation, plus-value, rendement, capital restant dû.'
      },
      { title: 'Ubbil ab bien', detail: 'Bësal « Xool détail bi » ngir gis fiche bien bi.' },
      { title: 'Yeesal', detail: 'Bouton « Yeesal » dafay yebaat vue bi.' }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën.',
      'Su agence bi nëbb vue patrimoine bi, écran bi dafay wane « Mënuñu wone vue bi ».'
    ],
    faq: [
      {
        q: 'Lu tax gisuma rendement yi walla prêt yi ?',
        a: 'Sa agence mooy tànn li mu lay wane (valorisation, rendement, emprunt, liggéey, document). Laaj ko mu activer ko.'
      },
      {
        q: 'Lan la « Binduñu ko » di tekki ?',
        a: "Agence bi bindul information bi, ci misaal amul benn valorisation walla benn prix d'acquisition. Du zéro."
      },
      {
        q: 'Lan la « Bien bi yépp » di tekki ci « Quote-part » ?',
        a: 'Bien bi yépp yaa ko moom. Su ko deful, ab pourcentage dafay wane sa wàll.'
      },
      {
        q: 'Nan laa war a jàng « Plus-value latente » ?',
        a: 'Mooy valeur estimée moins coût de revient (njëg bi ñu ko jënd ak dépense yi ñu capitalisé). Encaisseruñu ko fi ak jaayuñu bien bi.'
      }
    ],
    related: [
      { label: 'Tableau « Sa bien yi »', helpId: 'portails.proprietaire.patrimoine.biens' },
      { label: 'Fiche benn bien', helpId: 'portails.proprietaire.patrimoine-detail' }
    ],
    keywords: [
      'patrimoine',
      'valeur',
      'valorisation',
      'plus-value',
      'rendement',
      'emprunt',
      'prêt',
      'quote-part',
      'sa wàll'
    ]
  },
  {
    id: 'portails.proprietaire.patrimoine.indicateurs',
    kind: 'section',
    title: 'Chiffre yu am solo ci patrimoine bi',
    summary:
      'Du weesu ñeenti carte ñoo tënk sa bien yi : seen lim, valeur estimée bu sa wàll, plus-value latente ak capital restant dû. Sa agence mooy tànn yan ngay gis.',
    purpose: 'Dañuy wane ci lu gaaw li sa bien yi jar ak li la des a fey.',
    howToRead: {
      notes: [
        'Nombre de biens : limu bien yi nekk ci sa patrimoine. Carte bii saa yu nekk lay feeñ.',
        'Valeur estimée (sa wàll) : valorisation yu mujj yu sa bien yi, ñu boole leen, bu nekk ci sa quote-part rekk. « Binduñu ko » su amul benn bien bu am valorisation.',
        'Plus-value latente : plus-value yi ñu xam, ñu boole leen, ci sa quote-part rekk. « Binduñu ko » su mënuñu calculé benn.',
        'Capital restant dû : capital bi des ci prêt yi nekk ci yoon, ñu boole ko, ci sa quote-part rekk.',
        'Ñetti carte yu mujj yi duñu feeñ lu dul su leen sa agence activer (valorisation ngir ñaar yu njëkk yi, emprunt ngir bu mujj bi).',
        'Montant yi ci FCFA lañu.'
      ]
    },
    faq: [
      {
        q: 'Lu tax « Nombre de biens » rekk laay gis ?',
        a: 'Sa agence activerul affichage valorisation walla bu emprunt yi. Laaj ko mu def ko.'
      },
      {
        q: 'Lan la « Binduñu ko » di tekki ?',
        a: 'Agence bi bindul information bi, ci misaal amul benn valorisation. Du zéro.'
      },
      {
        q: 'Ndax plus-value latente xaalis la bu ñu jot ?',
        a: 'Déedéet. Ab wuute la bu ñu estimer, duñu ko encaisser lu dul su ñu jaayee bien bi.'
      }
    ],
    related: [{ label: 'Sama patrimoine', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['valeur estimée', 'plus-value latente', 'capital restant dû', 'nombre de biens', 'patrimoine']
  },
  {
    id: 'portails.proprietaire.patrimoine.biens',
    kind: 'table',
    title: 'Sa bien yi (patrimoine)',
    summary:
      'Benn ligne ngir bien bu nekk : sa quote-part, ba noppi, ni sa agence reglee, valorisation bi mujj, plus-value, rendement yi ak capital restant dû.',
    howToRead: {
      columns: [
        { key: 'title', label: 'Bien', description: 'Turu bien bi ak adresseam.' },
        {
          key: 'ownerSharePercent',
          label: 'Quote-part',
          description: 'Sa wàll ci pourcentage, walla « Bien bi yépp » su fekkee yaa moom lépp.'
        },
        {
          key: 'valuation',
          label: 'Valorisation bi mujj',
          description: 'Valeur estimée bi gëna bees ci bien bi, ci FCFA ; ab tiret (—) su amul.'
        },
        {
          key: 'latentCapitalGain',
          label: 'Plus-value latente',
          description: 'Valeur estimée moins coût de revient. « Binduñu ko » su benn ci ñaar yi ñàkkee.'
        },
        {
          key: 'grossYield',
          label: 'Rendement brut',
          description: 'Loyer yu at mi, ñu xaaj ko ci valeur estimée.'
        },
        {
          key: 'netYield',
          label: 'Rendement net',
          description: 'Loyer yu at mi moins charges annuelles, ñu xaaj ko ci valeur estimée.'
        },
        {
          key: 'netNetYield',
          label: 'Rendement net-net',
          description:
            'Loyer yi moins charge yi ak mensualité prêt yu 12 weer yiy ñëw, ñu xaaj ko ci coût de revient. Dafay feeñ rekk su emprunt yi feeñee.'
        },
        {
          key: 'loanSummary',
          label: 'Capital restant dû',
          description: 'Li des a fey ci prêt yu actif yu bien bi.'
        }
      ],
      notes: [
        'Colonne valorisation, rendement ak emprunt duñu feeñ lu dul su leen sa agence activer.',
        'Rendement yi dañu leen calculé ci valeur bien bi yépp ; total yu carte yi ñoom ci sa quote-part lañuy dem.',
        'Rendement bu am « Binduñu ko » dafay tekki ne enregistreruñu benn valeur estimée.'
      ]
    },
    steps: [
      { title: 'Ubbil ab bien', detail: 'Bësal « Xool détail bi » ci cati ligne bi.' },
      { title: 'Exporter', detail: 'Bouton export bi dafay yebbi lim bi.' }
    ],
    faq: [
      {
        q: 'Lu tax sama rendement nekk « Binduñu ko » ?',
        a: 'Su amul valeur estimée, mënuñu calculé rendement bi. Agence bi dafa war a bind ab valorisation.'
      },
      {
        q: 'Ndax rendement bi dafa boole sama quote-part ?',
        a: 'Déedéet, ci bien bi yépp lañu ko calculé. Carte total yi nag, ñoom dañuy topp sa quote-part.'
      },
      {
        q: 'Benn bien ñàkk na ci lim bi.',
        a: 'Bien yi ñu la lëkkaleel rekk ñooy feeñ. Laajal agence bi mu saytu propriété bi.'
      }
    ],
    related: [{ label: 'Sama patrimoine', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['biens', 'bien', 'rendement', 'valorisation', 'plus-value', 'quote-part', 'capital restant dû']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail',
    kind: 'page',
    title: 'Fiche benn bien ci patrimoine bi',
    summary:
      'Lépp lu agence bi enregistrer ci benn ci sa bien yi : sa quote-part, valorisationam, rendementam, empruntam, liggéeyam ak documentam. Bloc yi feeñ dañu aju ci réglage yu sa agence.',
    purpose:
      'Fii ngay toppe valeur ak rentabilité benn bien. Xool rekk nga ci mën : agence bi mooy bind ak yeesal donnée yii.',
    steps: [
      {
        title: 'Saytul sa wàll',
        detail: 'Carte « Quote-part » dafay wax « Bien bi yépp » walla pourcentage bi nga moom.'
      },
      {
        title: 'Jàng valorisation bi ak rendement bi',
        detail: 'Carte « Valorisation » ak « Rendement », su feeñee.'
      },
      {
        title: 'Ubbil ab onglet',
        detail: '« Historique valorisation yi », « Emprunt », « Liggéey yi » walla « Document yi ».'
      },
      { title: 'Yebbil ab document', detail: 'Ci « Document yi », bësal « Yebbil ».' },
      { title: 'Dellul', detail: 'Bouton « Dellul » dafay delloo ci « Sama patrimoine ».' }
    ],
    consequences: [
      'Écran bii xool rekk nga ci mën.',
      'Yebbi ab document dafay ko denc ci sa appareil te du soppi dara.'
    ],
    faq: [
      {
        q: 'Lu tax benn onglet nekkul ?',
        a: 'Sa agence dafa tànn a bañ koo wane, walla amul dara lu ñu wane (historique valorisation yi du feeñ lu dul su amee).'
      },
      {
        q: 'Lan la « Mënuñu wone vue bi » di tekki ?',
        a: 'Agence bi dafa nëbb vue patrimoine bi, walla bien bi du sa bos.'
      },
      {
        q: 'Sama coppite yi jàppuñu leen.',
        a: 'Mënuloo soppi dara fii ; agence bi mooy bind.'
      }
    ],
    related: [{ label: 'Sama patrimoine', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['bien', 'fiche', 'patrimoine', 'valorisation', 'rendement', 'emprunt', 'travaux', 'liggéey']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.quote-part',
    kind: 'section',
    title: 'Quote-part',
    summary: 'Sa wàll ci bien bii : « Bien bi yépp » su fekkee yaa moom lépp, su ko deful ab pourcentage.',
    howToRead: {
      notes: [
        'Wàll wii lañuy jëfandikoo ngir calculé total yu xët « Sama patrimoine » (valeur estimée, plus-value, capital restant dû).',
        'Montant yu fiche benn bien ci bien bi yépp lañuy wax, du ci sa wàll.'
      ]
    },
    faq: [
      { q: 'Sama quote-part baaxul.', a: 'Wax ko agence bi : moom moo koy enregistré.' },
      { q: 'Lan la « Bien bi yépp » di tekki ?', a: 'Yaa moom 100 % ci bien bi.' },
      {
        q: 'Ndax sama revenu yi dañuy méngoo ak wàll wii ?',
        a: 'Laajal sa agence ngir wóor : écran bii du faramfàcce ni ñuy séddoo loyer yi.'
      }
    ],
    keywords: ['quote-part', 'indivision', 'part', 'wàll', 'copropriété']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.valorisation',
    kind: 'section',
    title: 'Valorisation',
    summary:
      "Valeur estimée bi mujj ci bien bi, dateam, prix d'acquisition bi ak plus-value latente bi. Dafay feeñ su sa agence activer valorisation.",
    howToRead: {
      notes: [
        '« Valeur estimée » : valeur bi gëna bees bi ñu enregistré, ci FCFA.',
        '« Valorisée le » : date estimation boobu.',
        "« Prix d'acquisition » : ñaata la bien bi jar bi ñu ko amee ; « Binduñu ko » su ñu ko bindul.",
        "« Plus-value latente » : valeur estimée moins coût de revient. « Binduñu ko » su ñu xamul prix d'acquisition bi."
      ]
    },
    faq: [
      {
        q: 'Lu tax « Dencuñu benn valorisation » ?',
        a: 'Agence bi bindagul benn estimation ngir bien bii.'
      },
      {
        q: 'Ndax plus-value bi dëgg-dëgg gain la ?',
        a: 'Déedéet, dafa « latente » : du nekk gain lu dul su ñu jaayee bien bi ci njëg loolu.'
      },
      {
        q: 'Kan mooy estimer valeur bi ?',
        a: 'Agence bi mooy ko enregistré ; historique bi dafay wane méthode bi (Manuelle, Estimation de marché walla Expertise).'
      }
    ],
    keywords: ['valorisation', 'valeur estimée', 'plus-value', "prix d'acquisition", 'njëg']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.rendement',
    kind: 'section',
    title: 'Rendement',
    summary:
      'Rendement yu bien bi ci pourcentage, ak loyer ak charge yu at mi. Dafay feeñ su sa agence activer rendement yi.',
    howToRead: {
      notes: [
        '« Rendement brut » : loyer yu at mi, ñu xaaj ko ci valeur estimée.',
        '« Rendement net » : (loyer yu at mi moins charges annuelles), ñu xaaj ko ci valeur estimée.',
        '« Rendement net-net » : ginaaw loolu ñu génne itam mensualité prêt yu 12 weer yiy ñëw, ñu méngale ko ak coût de revient. Dafay feeñ rekk su emprunt yi feeñee.',
        '« Loyer bu at mi » : loyer yu bail yu actif yu bien bi, ñu boole leen ci at. « Charges annuelles » : dépense yu at mi.',
        '« Binduñu ko » : mënuñu calculé, ci misaal su amul valeur estimée.'
      ]
    },
    faq: [
      {
        q: 'Lu tax rendement yii di soppi ?',
        a: 'Dañuy topp bail yu actif, charge yi ak valorisation bi mujj bi ñu enregistré.'
      },
      {
        q: 'Sama chiffre yi dañu mel ni yu suufe.',
        a: 'Saytul ak agence bi valeur estimée bi ak charge yi ñu enregistré : ñoom ci seen bopp lañu dugg ci calcul bi.'
      },
      {
        q: 'Ndax rendement dañu koy garantir ?',
        a: 'Déedéet, calcul la bu ñu def ci donnée yi ñu enregistré, du ab dige.'
      }
    ],
    keywords: ['rendement brut', 'rendement net', 'net-net', 'rentabilité', 'loyer annuel', 'loyer bu at mi']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.valorisations',
    kind: 'section',
    title: 'Historique valorisation yi',
    summary:
      'Limu estimation yi toftaloo ci bien bi : date, valeur estimée ak méthode. Onglet bii du feeñ lu dul su amee lu néew benn estimation.',
    howToRead: {
      columns: [
        { key: 'valuatedAt', label: 'Date', description: 'Date estimation bi.' },
        { key: 'estimatedValue', label: 'Valeur estimée', description: 'Valeur estimée ci date boobu, ci FCFA.' },
        { key: 'method', label: 'Méthode', description: 'Manuelle, Estimation de marché walla Expertise.' }
      ]
    },
    faq: [
      { q: 'Ban estimation lañuy jàpp ?', a: 'Bi gëna bees, bi feeñ ci carte « Valorisation ».' },
      {
        q: 'Lan la « Expertise » di tekki ?',
        a: 'Valeur bi ci ab expertise la bawoo, du ci estimation manuelle walla bu marché.'
      },
      { q: 'Ndax mën nañu yokk ab estimation ?', a: 'Du fii : agence bi rekk mooy mën a def loolu.' }
    ],
    keywords: ['historique', 'valorisation', 'expertise', 'estimation']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.emprunts',
    kind: 'section',
    title: 'Emprunt',
    summary:
      'Emprunt yi lëkkaloo ak bien bi : prêteur, capital, capital restant dû, taux, mensualité, date ak statut. Dafay feeñ su sa agence activer emprunt yi.',
    howToRead: {
      columns: [
        { key: 'lender', label: 'Prêteur', description: 'Établissement bi leble xaalis bi.' },
        { key: 'capitalAmount', label: 'Capital emprunté', description: 'Xaalis bi ñu leb ci njëlbeen.' },
        { key: 'remainingCapital', label: 'Capital restant dû', description: 'Li des a fey.' },
        { key: 'interestRate', label: 'Taux', description: "Taux d'intérêt bi, ci pourcentage." },
        { key: 'monthlyPayment', label: 'Mensualité', description: 'Montant bi ñuy fey weer wu nekk.' },
        { key: 'startDate', label: 'Début', description: 'Date bi prêt bi tàmbali.' },
        { key: 'endDate', label: 'Fin', description: 'Date bi ñu ko jàpp ngir mu jeex.' },
        { key: 'status', label: 'Statut', description: 'Actif, Clôturé walla Défaillant.' }
      ],
      statuses: [
        { value: 'ACTIVE', label: 'Actif', description: 'Ñu ngi fey prêt bi ba léegi.' },
        { value: 'CLOSED', label: 'Clôturé', description: 'Prêt bi fey nañu ko ba mu jeex walla jeex na.' },
        { value: 'DEFAULTED', label: 'Défaillant', description: 'Prêt bi dafa am défaut de paiement.' }
      ],
      notes: ['Carte total yi dañuy lim emprunt yi « Actif » rekk.']
    },
    faq: [
      { q: 'Onglet bi nee na « Dencuñu benn emprunt ».', a: 'Agence bi bindul benn prêt ngir bien bii.' },
      {
        q: 'Fan laa mën a xoole total bi ngir sama bien yépp ?',
        a: 'Ci « Sama patrimoine », carte « Capital restant dû ».'
      },
      {
        q: 'Ndax agence bi mooy jël mensualité yi ?',
        a: 'Écran bi du ko wax : dafay bind donnée prêt bi rekk.'
      }
    ],
    keywords: ['emprunt', 'prêt', 'crédit', 'mensualité', 'capital restant dû', 'banque', 'bor']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.travaux',
    kind: 'section',
    title: 'Liggéey yi',
    summary:
      'Programme liggéey yu bien bi : libellé, statut, date ak coût estimé ak coût réel. Dafay feeñ su sa agence activer liggéey yi.',
    howToRead: {
      columns: [
        { key: 'title', label: 'Liggéey yi', description: 'Libellé programme bi.' },
        { key: 'status', label: 'Statut', description: 'Prévu, En cours, Jeex na walla Neenal nañu ko.' },
        {
          key: 'plannedDate',
          label: 'Date bi ñu jàpp',
          description: 'Kañ lañu jàpp liggéey bi ; ab tiret (—) su ñu ko xamul.'
        },
        {
          key: 'completedDate',
          label: 'Date bi muy jeex',
          description: 'Kañ la liggéey bi jeex ; ab tiret (—) su fekkee mingi wéy.'
        },
        {
          key: 'estimatedCost',
          label: 'Coût estimé',
          description: 'Budget bi ñu waaj, ci FCFA, walla « Binduñu ko ».'
        },
        { key: 'actualCost', label: 'Coût réel', description: 'Njëg lu mujj li, ci FCFA, walla « Binduñu ko ».' }
      ],
      statuses: [
        { value: 'PLANNED', label: 'Prévu', description: 'Liggéey bi ñu ngi ko waaj.' },
        { value: 'IN_PROGRESS', label: 'En cours', description: 'Liggéey bi tàmbali na.' },
        { value: 'COMPLETED', label: 'Jeex na', description: 'Liggéey bi jeex na.' },
        { value: 'CANCELLED', label: 'Neenal nañu ko', description: 'Bàyyi nañu liggéey bi.' }
      ]
    },
    steps: [
      { title: 'Seetal', detail: 'Bindal ab libellé ci recherche bi.' },
      { title: 'Filtrer', detail: 'Filtreral ci Statut.' }
    ],
    faq: [
      {
        q: 'Lu tax coût réel nekk « Binduñu ko » ?',
        a: 'Liggéey bi jeexagul walla agence bi bindagul njëg lu mujj li.'
      },
      {
        q: 'Ndax liggéey yii ñooy ticket yu Maintenance yi ?',
        a: 'Déedéet : programme liggéey yu patrimoine lañu, bokkuñu ak ticket yu écran « Maintenance ».'
      },
      { q: 'Onglet bi nee na « Amul benn programme de travaux ».', a: 'Enregistreruñu benn programme ngir bien bii.' }
    ],
    related: [{ label: 'Maintenance', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['travaux', 'liggéey', 'rénovation', 'chantier', 'coût estimé', 'coût réel']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.documents',
    kind: 'section',
    title: 'Document bien bi',
    summary:
      'Pièce yu bien bi : titre de propriété, plan, assurance, ak yeneen. Mën nga yebbi document bu nekk su sa agence activer document yi.',
    howToRead: {
      notes: [
        'Ligne bu nekk dafay wane turu fichier bi, typeam, date bi ñu ko yokk ak, su amee, date bi muy expiré.',
        "Type yi mën a am : Titre de propriété, Arrêté de concession définitive (ACD), Acte notarié, Permis de construire, Plan, Diagnostic technique, Assurance, Document fiscal, Mandat, Procès-verbal d'assemblée, Budget du syndicat, Contrat du syndicat, Règlement de copropriété, Autre."
      ]
    },
    steps: [
      { title: 'Seetal', detail: 'Bindal ab turu fichier walla ab type.' },
      { title: 'Yebbil', detail: 'Bësal « Yebbil ».' }
    ],
    consequences: ['Yebbi dafay denc fichier bi ci sa appareil te du soppi dara.'],
    faq: [
      {
        q: 'Fan la sama quittance ak contrat de bail yi nekk ?',
        a: 'Ci écran « Document yi » bu menu bi : document location lañu.'
      },
      {
        q: 'Lan la « Dina expiré ci » di tekki ?',
        a: 'Date bi ginaaw ga document bi dootul baax, ci misaal ab assurance.'
      },
      { q: 'Mënuma yokk document.', a: 'Loolu dafa normal : agence bi mooy yokk.' }
    ],
    related: [{ label: 'Document location', helpId: 'portails.proprietaire.documents' }],
    keywords: ['documents', 'document', 'titre de propriété', 'acd', 'assurance', 'plan', 'mandat']
  }
];

export default entries;
