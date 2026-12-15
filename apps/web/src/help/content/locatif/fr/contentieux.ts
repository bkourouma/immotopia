import type { HelpEntry } from '../../../types';

/** Zone « contentieux » du module « locatif » (fr) : dossiers d’impayés et d’expulsion (déguerpissement), intervenants, indemnité d’occupation. */
const LEGAL_AID =
  'Les délais et articles cités sont une aide, pas un conseil juridique : faites-les valider par un commissaire de justice ou un avocat avant d’agir.';

const entries: HelpEntry[] = [
  {
    id: 'locatif.contentieux.liste',
    kind: 'page',
    title: 'Contentieux et expulsions',
    summary:
      'Cet écran suit les procédures d’impayé et d’expulsion (déguerpissement) : une ligne par dossier, avec sa phase, sa prochaine échéance et la créance en jeu.',
    purpose:
      'Une expulsion suppose une décision de justice exécutée par un commissaire de justice. L’application prépare le dossier, calcule les dates, suit les étapes et archive les actes reçus. Elle n’encourage aucune voie de fait : aucune étape ne propose de couper l’eau ou l’électricité, ni de changer la serrure.',
    howToRead: {
      columns: [
        { key: 'reference', label: 'Référence', description: 'Numéro du dossier, de la forme CTX-année-numéro.' },
        { key: 'lease', label: 'Bail, bien et locataire', description: 'Le bail concerné, avec lien vers sa fiche.' },
        {
          key: 'reason',
          label: 'Motif',
          description:
            '« Loyers impayés », « Maintien dans les lieux après la fin du bail », « Autre manquement du locataire » ou « Abandon des lieux ».'
        },
        {
          key: 'phase',
          label: 'Phase et étape',
          description:
            '« Phase amiable », « Préparation », « Phase judiciaire », « Exécution » ou « Clôture », et l’étape en cours.'
        },
        { key: 'nextDeadline', label: 'Prochaine échéance', description: 'Date de la prochaine étape ou audience.' },
        {
          key: 'claim',
          label: 'Créance courante',
          description: 'Montant dû en ce moment : loyers, charges, pénalités, indemnités d’occupation et frais.'
        },
        {
          key: 'consent',
          label: 'Accord du propriétaire',
          description: '« Accord non requis », « Accord du propriétaire en attente », « accordé » ou « refusé ».'
        },
        { key: 'status', label: 'Statut', description: 'Ouvert ou clos.' }
      ],
      notes: [
        'En tête : « Dossiers ouverts » et « Créance en contentieux ».',
        'Filtres : recherche « Référence, bail, bien ou locataire », « Statut » (« Ouverts », « Clôturés », « Tous »), « Toutes les phases » et « Tous les motifs ».'
      ]
    },
    consequences: [
      'Un dossier s’ouvre depuis l’onglet « Contentieux » d’un bail ou depuis le tableau « Fins de bail ».',
      LEGAL_AID
    ],
    faq: [
      {
        q: 'Je ne vois pas cet écran. Pourquoi ?',
        a: 'Il demande le droit « Consulter les contentieux locatifs ». Demandez-le à l’administrateur de votre agence.'
      },
      {
        q: 'Que veut dire « Accord du propriétaire en attente » ?',
        a: 'Le propriétaire n’a pas encore autorisé la phase judiciaire. Tant que son accord n’est pas enregistré, cette phase est bloquée.'
      },
      {
        q: 'L’application expulse-t-elle le locataire ?',
        a: 'Non. Elle suit la procédure menée par un commissaire de justice et ne propose aucune démarche de fait.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Consulter demande « Consulter les contentieux locatifs ». Ouvrir et suivre un dossier demande « Gérer les contentieux locatifs ».'
    },
    related: [
      { label: 'Onglet « Contentieux » du bail', helpId: 'locatif.contentieux.onglet' },
      { label: 'Fiche d’un dossier', helpId: 'locatif.contentieux.dossier' },
      { label: 'Intervenants juridiques', helpId: 'locatif.contentieux.intervenants' }
    ],
    keywords: ['expulsion', 'déguerpissement', 'impayés', 'huissier', 'commissaire de justice', 'procédure', 'tribunal']
  },
  {
    id: 'locatif.contentieux.onglet',
    kind: 'section',
    title: 'Onglet « Contentieux » et ouverture d’un dossier',
    summary:
      'L’onglet liste les dossiers du bail et permet d’en ouvrir un. Le rappel en haut dit qu’une expulsion suppose une décision de justice exécutée par un commissaire de justice.',
    steps: [
      { title: 'Cliquer sur « Ouvrir un dossier contentieux »' },
      {
        title: 'Choisir le « Motif »',
        detail:
          '« Loyers impayés », « Maintien dans les lieux après la fin du bail », « Autre manquement du locataire » ou « Abandon des lieux ».'
      },
      {
        title: 'Piste de procédure (facultatif)',
        detail:
          '« Bail d’habitation », « Bail professionnel » ou « Abandon des lieux » : par défaut, elle suit le motif et le type de bail.'
      },
      {
        title: 'Choisir les intervenants (facultatif)',
        detail: '« Commissaire de justice (huissier) » et « Avocat », pris dans l’annuaire.'
      },
      { title: 'Cliquer sur « Ouvrir le dossier »', detail: 'La fiche du dossier s’ouvre.' }
    ],
    consequences: [
      'Un seul dossier ouvert par bail et par motif : sinon « Un dossier est déjà ouvert pour ce bail et ce motif ».',
      'Un bail clos est en lecture seule.',
      LEGAL_AID
    ],
    faq: [
      {
        q: 'Le bouton est grisé. Pourquoi ?',
        a: 'Il faut le droit « Gérer les contentieux locatifs », et un bail non clos.'
      },
      {
        q: 'La liste des intervenants est vide.',
        a: 'Ajoutez-les d’abord dans « Intervenants juridiques », ou choisissez-les plus tard.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Gérer les contentieux locatifs ».' },
    related: [{ label: 'Contentieux et expulsions', helpId: 'locatif.contentieux.liste' }],
    keywords: ['ouvrir un dossier', 'contentieux', 'impayé', 'maintien dans les lieux']
  },
  {
    id: 'locatif.contentieux.dossier',
    kind: 'page',
    title: 'Fiche d’un dossier contentieux',
    summary:
      'La fiche réunit le bail, la créance, l’accord du propriétaire, les intervenants, les étapes, les audiences, les frais, l’échéancier amiable, les pièces et le journal du dossier. Sous le titre figure le mot « Déguerpissement ».',
    purpose:
      'C’est l’écran de travail de la procédure. Toutes vos actions y sont datées au journal ; les actes reçus (acte signifié, décision de justice) s’y archivent comme pièces.',
    howToRead: {
      notes: [
        'Carte « Créance » : « Loyers », « Charges », « Pénalités », « Indemnités d’occupation », « Frais » et « Total », « À l’ouverture » et « Courante ». Suivi seul : aucune écriture comptable.',
        '« Intervenants et provision » : « Tribunal », « Numéro de rôle », « Provision demandée » et « Provision reçue ».',
        'Un dossier clos affiche « Dossier clos » et son issue : « Réglé à l’amiable », « Échéancier respecté », « Départ volontaire », « Expulsion exécutée », « Demande rejetée », « Procédure abandonnée » ou « Créance irrécouvrable ».'
      ]
    },
    steps: [
      { title: 'Lire la phase et l’étape en cours' },
      { title: 'Faire avancer les étapes', detail: 'Voir la fiche « Phases et étapes ».' },
      { title: 'Renseigner audiences, frais, échéancier' },
      {
        title: 'Cliquer sur « Clore le dossier »',
        detail: 'Choisissez l’« Issue du dossier », le sort du dossier de sortie et une note de clôture.'
      }
    ],
    consequences: [
      'Clore un dossier le rend en lecture seule. Selon l’issue, un dossier de sortie est ouvert ou terminé.',
      'Un bail ne peut pas être clos tant qu’un dossier contentieux est ouvert.',
      LEGAL_AID
    ],
    faq: [
      {
        q: 'Pourquoi tout est-il en lecture seule ?',
        a: 'Le dossier est clos, ou vous n’avez pas le droit « Gérer les contentieux locatifs ».'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Voir demande « Consulter les contentieux locatifs ». Agir demande « Gérer les contentieux locatifs ».'
    },
    related: [
      { label: 'Phases et étapes', helpId: 'locatif.contentieux.dossier.etapes' },
      { label: 'Audiences', helpId: 'locatif.contentieux.dossier.audiences' },
      { label: 'Frais de procédure', helpId: 'locatif.contentieux.dossier.frais' },
      { label: 'Échéancier amiable', helpId: 'locatif.contentieux.dossier.echeancier' },
      { label: 'Accord du propriétaire', helpId: 'locatif.contentieux.dossier.accord' }
    ],
    keywords: ['dossier', 'procédure', 'créance', 'clore', 'issue', 'journal']
  },
  {
    id: 'locatif.contentieux.dossier.etapes',
    kind: 'section',
    title: 'Phases et étapes de la procédure',
    summary:
      'Les étapes suivent le référentiel légal choisi à l’ouverture : amiable, préparation, judiciaire, exécution, clôture. Chaque étape calcule ses délais et cite sa base légale.',
    howToRead: {
      statuses: [
        { value: 'TODO', label: 'À faire', description: 'Pas commencée.' },
        { value: 'IN_PROGRESS', label: 'En cours', description: 'Commencée.' },
        { value: 'DONE', label: 'Fait', description: 'Terminée.' },
        {
          value: 'NOT_APPLICABLE',
          label: 'Sans objet',
          description: 'Seules les étapes « Facultative » peuvent l’être.'
        }
      ],
      notes: [
        'Habitation, d’après le référentiel : mise en demeure de payer, protocole d’accord (facultatif), accord du propriétaire, lettre de demande de résiliation (contestation 30 jours), transmission au commissaire de justice ou à l’avocat, saisine du juge et audiences, décision, délai de grâce (3 mois au plus), commandement de libérer (8 jours au moins après la signification), libération ou expulsion, biens laissés (2 mois), clôture.',
        'Chaque étape affiche « Base légale » et « Échéance » quand elle est calculée.'
      ]
    },
    steps: [
      { title: 'Cliquer sur « Démarrer » ou « Saisir les données »' },
      {
        title: 'Saisir les dates',
        detail:
          'Par exemple « Date de signification du commandement » : la libération ne peut pas être datée à moins de 8 jours après.'
      },
      { title: 'Cliquer sur « Marquer fait »' },
      { title: 'Ajouter une pièce', detail: 'Acte signifié, décision de justice, accusé de réception…' }
    ],
    consequences: [
      'Un délai de grâce de plus de 3 mois est refusé.',
      'Les étapes de phase judiciaire et d’exécution sont bloquées tant que l’accord du propriétaire n’est pas accordé.',
      'Des documents se génèrent selon l’étape : « Mise en demeure de payer », « Demande de résiliation », « Protocole d’échéancier », « Engagement de libération », « Bordereau de transmission », « Fiche de suivi du dossier ». Certains portent « Modèle à faire relire par un juriste avant diffusion ».',
      'Le système seul : la tâche quotidienne rappelle au gestionnaire toute échéance d’étape dans les 3 jours ou dépassée, et la fin d’un délai de grâce.',
      'L’application ne rédige pas les actes du commissaire de justice (assignation, commandement, procès-verbal) : il les établit, vous les archivez.',
      LEGAL_AID
    ],
    faq: [
      {
        q: 'Pourquoi ne puis-je pas démarrer l’étape judiciaire ?',
        a: 'L’accord du propriétaire est en attente ou refusé.'
      },
      {
        q: 'Que faire des actes reçus ?',
        a: 'Déposez-les avec « Ajouter une pièce » ; ils sont conservés avec le dossier.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Gérer les contentieux locatifs ».' },
    related: [
      { label: 'Fiche d’un dossier', helpId: 'locatif.contentieux.dossier' },
      { label: 'Accord du propriétaire', helpId: 'locatif.contentieux.dossier.accord' }
    ],
    keywords: ['étapes', 'phases', 'mise en demeure', 'commandement', 'délai de grâce', 'référé', 'expulsion']
  },
  {
    id: 'locatif.contentieux.dossier.audiences',
    kind: 'section',
    title: 'Audiences du dossier',
    summary: 'Le tableau liste les audiences avec leur date, leur tribunal, leur objet et leur résultat.',
    howToRead: {
      columns: [
        { key: 'scheduledAt', label: 'Date et heure', description: 'Jour et heure de l’audience.' },
        { key: 'court', label: 'Tribunal', description: 'Juridiction.' },
        { key: 'chamber', label: 'Chambre', description: 'Chambre saisie.' },
        { key: 'purpose', label: 'Objet', description: 'Raison de l’audience.' },
        { key: 'result', label: 'Résultat', description: '« À venir », « Renvoyée », « Jugée » ou « Radiée ».' },
        { key: 'resultNote', label: 'Note', description: 'Précision sur le résultat.' }
      ]
    },
    steps: [
      { title: 'Cliquer sur « Ajouter une audience »' },
      {
        title: 'Après l’audience, « Enregistrer le résultat »',
        detail: 'Ou « Renvoyer » pour la reporter, ou « Modifier la date ».'
      }
    ],
    consequences: ['Le système seul : un rappel part au gestionnaire environ 3 jours avant chaque audience à venir.'],
    faq: [
      {
        q: 'Que fait « Renvoyer » ?',
        a: 'Il enregistre la nouvelle date et garde le lien avec l’audience d’origine (« Renvoi de l’audience du … »).'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Gérer les contentieux locatifs ».' },
    related: [{ label: 'Fiche d’un dossier', helpId: 'locatif.contentieux.dossier' }],
    keywords: ['audience', 'renvoi', 'tribunal', 'jugement']
  },
  {
    id: 'locatif.contentieux.dossier.frais',
    kind: 'section',
    title: 'Frais de procédure',
    summary:
      'Le tableau suit les frais engagés : commissaire de justice, avocat, greffe, garde des biens. Pour chacun, qui l’a avancé et s’il est à récupérer sur le locataire.',
    howToRead: {
      columns: [
        {
          key: 'nature',
          label: 'Nature',
          description:
            '« Frais de commissaire de justice », « Honoraires d’avocat », « Frais de justice », « Frais de garde des biens » ou « Autre frais ».'
        },
        { key: 'label', label: 'Libellé', description: 'Description saisie.' },
        { key: 'amount', label: 'Montant', description: 'Montant en FCFA.' },
        { key: 'incurredOn', label: 'Date', description: 'Date du frais.' },
        { key: 'advancedBy', label: 'Avancé par', description: '« Agence » ou « Propriétaire ».' },
        { key: 'recoverable', label: 'À récupérer sur le locataire', description: 'Oui ou non.' },
        { key: 'recovered', label: 'Récupéré', description: 'Montant déjà récupéré.' },
        { key: 'receipt', label: 'Justificatif', description: '« Joint » ou « Absent ».' }
      ],
      notes: ['En tête : « Engagés », « À récupérer sur le locataire » et « Récupérés ».']
    },
    steps: [
      { title: 'Cliquer sur « Ajouter un frais »' },
      { title: 'Joindre le justificatif', detail: 'Pièce de catégorie « Justificatif de frais ».' }
    ],
    consequences: [
      'Suivi seul : aucune écriture comptable, aucune facture, aucun mouvement de trésorerie.',
      'Les frais à récupérer s’ajoutent à la créance courante du dossier.',
      'Aucun barème n’est appliqué : saisissez les montants réels.'
    ],
    faq: [{ q: 'Peut-on supprimer un frais ?', a: 'Oui, avec « Supprimer » ; il est retiré du dossier.' }],
    permissions: { feature: 'RENTAL', note: 'Demande « Gérer les contentieux locatifs ».' },
    related: [{ label: 'Fiche d’un dossier', helpId: 'locatif.contentieux.dossier' }],
    keywords: ['frais', 'honoraires', 'huissier', 'avocat', 'récupérer', 'garde des biens']
  },
  {
    id: 'locatif.contentieux.dossier.echeancier',
    kind: 'section',
    title: 'Échéancier amiable',
    summary:
      'L’échéancier consigne un protocole d’accord : des échéances de remboursement signées avec le locataire, suivies une à une.',
    steps: [
      {
        title: 'Cliquer sur « Créer un échéancier »',
        detail:
          'Indiquez « Date de début », « Délai de tolérance (jours) » de 0 à 60 et les échéances (dates croissantes).'
      },
      {
        title: 'Enregistrer la signature',
        detail: '« Enregistrer la signature » garde la date de signature du protocole.'
      }
    ],
    consequences: [
      'Le système seul : chaque jour, les paiements du bail reçus depuis le début sont imputés aux échéances dans l’ordre. Une échéance « En retard » au-delà du délai de tolérance rompt l’échéancier : « Rupture signalée », avec notification au gestionnaire dans l’application.',
      'Toutes les échéances soldées achèvent l’échéancier (« Respecté »).',
      '« Annuler le plan » arrête le suivi des échéances à venir.'
    ],
    faq: [
      {
        q: 'Où voir les échéances ?',
        a: 'Colonnes « Échéance », « Montant », « Payé » et « Statut » : « À venir », « Payée », « Payée en partie », « En retard ».'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Gérer les contentieux locatifs ».' },
    related: [{ label: 'Décompte final', helpId: 'locatif.sorties.decompte' }],
    keywords: ['échéancier', 'protocole d’accord', 'plan de paiement', 'rupture', 'amiable']
  },
  {
    id: 'locatif.contentieux.dossier.accord',
    kind: 'section',
    title: 'Accord du propriétaire',
    summary:
      'Avant la phase judiciaire, le propriétaire doit donner son accord. Vous l’enregistrez ici, ou lui-même le donne depuis son portail.',
    steps: [
      { title: 'Cliquer sur « Enregistrer l’accord du propriétaire »' },
      {
        title: 'Choisir la « Décision »',
        detail: '« Accord accordé » ou « Accord refusé », avec la « Date », une « Pièce justificative » et une note.'
      }
    ],
    consequences: [
      'La phase judiciaire est bloquée tant que l’accord n’est pas accordé.',
      'Portail propriétaire, écran « Procédures en cours » : « Donner mon accord » ou « Refuser », avec une note. La mention « via le portail propriétaire » est conservée.',
      'Un refus signifie que l’agence ne poursuit pas la procédure devant le tribunal.',
      'Un dossier sans propriétaire enregistré affiche « Accord non requis ».'
    ],
    faq: [
      {
        q: 'Que voit le propriétaire ?',
        a: 'L’étape en cours, la prochaine date, la créance, les frais récupérables, les audiences, et une fiche de suivi à télécharger.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Gérer les contentieux locatifs ».' },
    related: [{ label: 'Phases et étapes', helpId: 'locatif.contentieux.dossier.etapes' }],
    keywords: ['accord', 'propriétaire', 'consentement', 'portail propriétaire', 'poursuite']
  },
  {
    id: 'locatif.contentieux.intervenants',
    kind: 'page',
    title: 'Intervenants juridiques',
    summary:
      'L’annuaire de l’agence : commissaires de justice (huissiers), avocats et autres intervenants que vous choisissez dans vos dossiers.',
    howToRead: {
      columns: [
        { key: 'name', label: 'Étude ou cabinet', description: 'Nom de l’étude ou du cabinet.' },
        {
          key: 'kind',
          label: 'Type',
          description: '« Commissaire de justice (huissier) », « Avocat » ou « Autre intervenant ».'
        },
        { key: 'contactName', label: 'Contact', description: 'Personne à joindre.' },
        { key: 'jurisdiction', label: 'Ressort', description: 'Zone d’intervention.' },
        { key: 'phone', label: 'Téléphone', description: 'Numéro.' },
        { key: 'email', label: 'E-mail', description: 'Adresse.' },
        { key: 'openCases', label: 'Dossiers ouverts', description: 'Dossiers ouverts qui l’utilisent.' },
        { key: 'status', label: 'Statut', description: '« Actif » ou « Inactif ».' }
      ]
    },
    steps: [
      { title: 'Cliquer sur « Ajouter un intervenant »' },
      { title: 'Désactiver un intervenant', detail: '« Désactiver » le retire des choix ; « Réactiver » le remet.' }
    ],
    consequences: ['Désactiver n’efface rien : les dossiers existants le gardent.'],
    faq: [
      {
        q: 'Peut-on filtrer ?',
        a: 'Oui : « Tous les types », « Actifs », « Inactifs », « Tous » et la recherche « Rechercher un intervenant ».'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Voir demande « Consulter les contentieux locatifs ». Ajouter et modifier demandent « Gérer les contentieux locatifs ».'
    },
    related: [{ label: 'Contentieux et expulsions', helpId: 'locatif.contentieux.liste' }],
    keywords: ['huissier', 'commissaire de justice', 'avocat', 'annuaire', 'étude']
  },
  {
    id: 'locatif.contentieux.indemnite',
    kind: 'section',
    title: 'Indemnité d’occupation',
    summary:
      'Quand le locataire reste après la fin du bail, vous pouvez activer une indemnité d’occupation du montant du dernier loyer. Elle est facturée comme un loyer.',
    steps: [
      {
        title: 'Cliquer sur « Activer l’indemnité d’occupation »',
        detail:
          'Précisez le « Montant mensuel » (loyer hors charges à la fin du bail) et une « Date de départ (facultative) ».'
      },
      { title: 'Au départ du locataire, « Arrêter l’indemnité d’occupation »' }
    ],
    consequences: [
      'Jamais automatique : seule votre activation la déclenche, sur un bail terminé dont les clés ne sont pas rendues.',
      'Le système seul, une fois activée : chaque mois entamé, il génère une échéance libellée « Indemnité d’occupation », avec les mêmes honoraires et le même reversement qu’un loyer. Des périodes non facturées s’affichent pour que vous les facturiez à la main.',
      'Le jour de la remise des clés ou de l’arrêt n’est pas facturé. Les échéances déjà émises restent dues.'
    ],
    faq: [{ q: 'Où voir les échéances ?', a: 'Avec « Voir les échéances du bail ».' }],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [{ label: 'Onglet « Fin de bail »', helpId: 'locatif.finsdebail.onglet' }],
    keywords: ['indemnité d’occupation', 'maintien dans les lieux', 'loyer après fin de bail']
  }
];

export default entries;
