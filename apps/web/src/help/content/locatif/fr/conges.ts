import type { HelpEntry } from '../../../types';

/** Zone « conges » du module « locatif » (fr) : registre, onglet du bail, saisie, suites, renouvellement professionnel, préavis en ligne. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.conges.registre',
    kind: 'page',
    title: 'Congés et préavis',
    summary:
      'Le registre liste tous les congés, préavis et demandes de renouvellement de l’agence, tous baux confondus. Un clic sur « Ouvrir le bail » mène à l’onglet « Congés et préavis » du bail.',
    purpose:
      'Il garde la preuve de chaque démarche (qui a notifié quoi, quand, avec quelle date d’effet) et montre ceux qui attendent une décision. On y consulte seulement : un congé se saisit depuis la fiche du bail.',
    howToRead: {
      columns: [
        { key: 'lease', label: 'Bail', description: 'Numéro du bail.' },
        { key: 'property', label: 'Bien', description: 'Titre du bien.' },
        { key: 'renter', label: 'Locataire', description: 'Locataire principal.' },
        {
          key: 'kind',
          label: 'Nature',
          description:
            '« Congé du bailleur », « Préavis du locataire », « Demande de renouvellement », « Réponse du bailleur à la demande de renouvellement » ou « Lettre de demande de résiliation ».'
        },
        { key: 'status', label: 'Statut', description: 'Voir les statuts ci-dessous.' },
        {
          key: 'requestedEffectiveDate',
          label: 'Date d’effet demandée',
          description: 'Date souhaitée par la partie qui notifie.'
        },
        {
          key: 'effectiveDate',
          label: 'Date d’effet retenue',
          description: 'Date calculée par l’application. « Aucune » pour un congé tardif : le bail sera reconduit.'
        },
        { key: 'isLate', label: 'Tardif', description: 'Étiquette rouge quand la démarche est hors délai.' },
        { key: 'receivedAt', label: 'Reçu le', description: 'Date de réception.' },
        { key: 'createdAt', label: 'Créé le', description: 'Date de saisie dans l’application.' },
        { key: 'documentsCount', label: 'Pièces', description: 'Nombre de pièces rattachées.' }
      ],
      statuses: [
        { value: 'DRAFT', label: 'Brouillon', description: 'Saisi, pas encore notifié.' },
        { value: 'NOTIFIED', label: 'Notifié', description: 'Remis à l’autre partie, en attente de sa date d’effet.' },
        {
          value: 'CONTESTED',
          label: 'Contesté',
          description: 'Une contestation est enregistrée : le système n’applique rien seul.'
        },
        { value: 'WITHDRAWN', label: 'Retiré', description: 'Abandonné, sans effet.' },
        { value: 'EFFECTIVE', label: 'Effectif', description: 'Appliqué au bail.' }
      ],
      notes: [
        'Filtres : recherche « Numéro de bail, bien, locataire… », « Nature », « Statut » et « Créé entre le ». Le tableau s’exporte.'
      ]
    },
    consequences: ['Consulter le registre ne modifie rien.'],
    faq: [
      {
        q: 'Comment enregistrer un congé ?',
        a: 'Ouvrez le bail, onglet « Congés et préavis », puis « Nouveau congé ou préavis ».'
      },
      {
        q: 'Que veut dire « Aucune » dans « Date d’effet retenue » ?',
        a: 'Le congé est tardif : la date limite est passée, le bail sera reconduit.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Voir le registre demande « Voir les baux ».' },
    related: [
      { label: 'Onglet « Congés et préavis »', helpId: 'locatif.conges.onglet' },
      { label: 'Enregistrer un congé ou un préavis', helpId: 'locatif.conges.nouveau' },
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' }
    ],
    keywords: ['congé', 'préavis', 'registre', 'résiliation', 'notification', 'renouvellement']
  },
  {
    id: 'locatif.conges.onglet',
    kind: 'section',
    title: 'Onglet « Congés et préavis » de la fiche du bail',
    summary:
      'L’onglet liste les congés et préavis du bail, chacun avec son statut, ses dates et ses actions. « Nouveau congé ou préavis » en crée un.',
    howToRead: {
      notes: [
        'Chaque ligne montre la nature, le statut, l’étiquette « Tardif » si besoin, le « Motif », la « Date d’effet retenue » et la « Remise » (mode, date d’envoi, date de réception, ou « Pas encore remis »).',
        '« Afficher le détail » ouvre la chronologie (« Congé créé », « Notifié », « Contesté », « Retiré », « Devenu effectif ») et les jalons : « Date d’effet retenue », « Fin du délai de contestation », « Date limite d’occupation ».',
        'Selon la nature, des boutons génèrent le courrier : « Congé pour reprise », « Notification de non-renouvellement », « Accusé de réception du préavis », « Réponse à la demande de renouvellement », « Lettre de demande de résiliation ».',
        'Sous la liste figure la carte « Remise en location anticipée ».'
      ]
    },
    steps: [
      { title: 'Créer', detail: 'Cliquez sur « Nouveau congé ou préavis » (voir la fiche de saisie).' },
      { title: 'Notifier', detail: 'Sur un brouillon, « Modifier » ou « Notifier ».' },
      {
        title: 'Suivre',
        detail: '« Enregistrer une contestation », « Rendre effectif » ou « Retirer » selon le statut.'
      }
    ],
    consequences: [
      'Ce que fait le système seul : à la date d’effet, un congé « Notifié » et non tardif est appliqué par la tâche quotidienne (bail « Terminé », dossier de sortie ouvert, gestionnaire prévenu).',
      'Ce qui reste à la main : tout congé « Contesté » ou « Tardif », à rendre effectif ou à retirer vous-même. Le système vous rappelle chaque semaine ceux dont la date est atteinte.',
      '« Notifier » enregistre la remise : aucun e-mail n’est envoyé au locataire ou au propriétaire.'
    ],
    faq: [
      {
        q: 'Je ne peux pas créer de congé. Pourquoi ?',
        a: 'Il faut le droit « Modifier les baux ». Un bail clos est en lecture seule.'
      },
      {
        q: 'Quand peut-on retirer un congé ?',
        a: 'Tant qu’il est « Brouillon », « Notifié » ou « Contesté ». Un motif est demandé.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Voir demande « Voir les baux ». Créer et agir demandent « Modifier les baux ».'
    },
    related: [
      { label: 'Enregistrer un congé ou un préavis', helpId: 'locatif.conges.nouveau' },
      { label: 'Notifier, contester, retirer, rendre effectif', helpId: 'locatif.conges.suites' },
      { label: 'Remise en location anticipée', helpId: 'locatif.sorties.relocation' },
      { label: 'Congés et préavis (registre)', helpId: 'locatif.conges.registre' }
    ],
    keywords: ['congé', 'préavis', 'notifier', 'contestation', 'retirer', 'date d’effet']
  },
  {
    id: 'locatif.conges.nouveau',
    kind: 'section',
    title: 'Enregistrer un congé ou un préavis',
    summary:
      'Le formulaire « Nouveau congé ou préavis » consigne la démarche : nature, motif, remise, date d’effet. Il contrôle le délai sans jamais refuser la saisie.',
    howToRead: {
      notes: [
        '« Nature » : congé du bailleur, préavis du locataire, demande de renouvellement, réponse du bailleur ou lettre de demande de résiliation.',
        '« Motif » : liste propre au type de bail. En habitation, pour un congé du bailleur : « Reprise pour occupation », « Manquement du locataire », « Motif grave et légitime » et « Vente ». En professionnel : « Refus avec indemnité d’éviction », « Démolition et reconstruction », « Motif grave et légitime », « Manquement du locataire ».',
        'Une « Reprise pour occupation » demande le « Bénéficiaire de la reprise » et son « Lien avec le bailleur ».',
        'Le motif « Vente » est accepté mais signalé : la vente de l’immeuble n’est pas un motif pour s’opposer à la reconduction d’un bail d’habitation.',
        '« Mode de remise » : « Commissaire de justice (huissier) », « Remise en main propre contre décharge », « Lettre recommandée avec accusé de réception », « Courriel accepté » ou « Portail », avec « Date d’envoi » et « Date de réception ».',
        '« Date d’effet demandée », puis l’application affiche « Date d’effet retenue », « Fin du délai de contestation » et « Date limite d’occupation après la reprise ».'
      ]
    },
    steps: [
      { title: 'Choisir la nature et le motif' },
      {
        title: 'Renseigner la remise',
        detail: 'Mode, date d’envoi et date de réception : la réception sert au calcul du délai.'
      },
      { title: 'Indiquer la date d’effet demandée' },
      { title: 'Lire les avertissements', detail: 'Ils citent l’article en cause.' },
      { title: 'Cliquer sur « Enregistrer »', detail: 'Le congé est créé en « Brouillon ».' },
      {
        title: 'Déposer la preuve',
        detail: 'Dans l’onglet « Pièces du bail », catégorie « Preuve de remise » ou « Accusé de réception ».'
      }
    ],
    consequences: [
      'Un congé du bailleur notifié trop tard est accepté, marqué « Tardif » : « Congé hors délai : le bail sera reconduit ». Il n’a alors aucune date d’effet.',
      'Un préavis du locataire plus court que le minimum est accepté, marqué « Tardif », et la date de départ est repoussée à la fin du préavis.',
      'En habitation, la contestation court 30 jours après la notification ; en professionnel, jusqu’à la date d’effet.',
      'Ces règles et articles sont une aide, pas un conseil juridique : faites-les valider par un commissaire de justice ou un avocat.'
    ],
    faq: [
      {
        q: 'Pourquoi mon motif n’est-il pas proposé ?',
        a: 'La liste dépend du type de bail et de la nature. Vérifiez le type dans l’onglet « Fin de bail ».'
      },
      {
        q: 'Le congé est-il refusé s’il est hors délai ?',
        a: 'Non : il est enregistré avec un avertissement, et le bail sera reconduit.'
      },
      {
        q: 'Où est le délai de préavis ?',
        a: 'Le préavis vient du bail, sinon des réglages de l’agence : 3 mois en habitation, 6 en professionnel à l’origine.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [
      { label: 'Notifier, contester, retirer, rendre effectif', helpId: 'locatif.conges.suites' },
      { label: 'Renouvellement d’un bail professionnel', helpId: 'locatif.conges.renouvellement' },
      { label: 'Onglet « Congés et préavis »', helpId: 'locatif.conges.onglet' }
    ],
    keywords: ['nouveau congé', 'reprise', 'motif', 'remise', 'tardif', 'préavis du locataire', 'huissier']
  },
  {
    id: 'locatif.conges.suites',
    kind: 'section',
    title: 'Notifier, contester, retirer, rendre effectif',
    summary:
      'Quatre actions font avancer un congé : « Notifier », « Enregistrer une contestation », « Retirer » et « Rendre effectif ». Un congé non tardif et non contesté s’applique aussi tout seul à sa date d’effet.',
    steps: [
      { title: 'Notifier', detail: 'Fixez le « Mode de remise », la « Date d’envoi » et la « Date de réception ».' },
      {
        title: 'Enregistrer une contestation',
        detail: 'Indiquez la « Date de la contestation » et une « Note » (obligatoire).'
      },
      { title: 'Retirer', detail: 'Saisissez le « Motif du retrait » (obligatoire).' },
      {
        title: 'Rendre effectif',
        detail: 'Une « Date d’effet » (obligatoire si le congé est tardif) et la case « Ouvrir le dossier de sortie ».'
      }
    ],
    consequences: [
      'Rendre un congé effectif résilie le bail : les échéances futures sont annulées et le prorata est calculé.',
      'Le système seul : chaque jour, un congé « Notifié », non tardif et dont la date d’effet est atteinte est rendu effectif, le dossier de sortie s’ouvre et le gestionnaire est prévenu.',
      'À la main : un congé « Contesté » ou « Tardif » n’a aucun effet automatique. Le système rappelle chaque semaine au gestionnaire de décider.',
      'Tant qu’un congé ou un préavis est en cours, la reconduction tacite du bail est suspendue.',
      'Ces règles sont une aide, pas un conseil juridique : faites valider une contestation par un commissaire de justice ou un avocat.'
    ],
    faq: [
      {
        q: 'Peut-on rendre effectif un congé contesté ?',
        a: 'Oui, à la main, une fois votre décision prise.'
      },
      {
        q: 'Que devient le bien ?',
        a: 'Il ne redevient « Disponible » qu’à la remise des clés, pas à la date d’effet.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [
      { label: 'Dossier de sortie', helpId: 'locatif.sorties.onglet' },
      { label: 'Onglet « Congés et préavis »', helpId: 'locatif.conges.onglet' }
    ],
    keywords: ['rendre effectif', 'contester', 'retirer', 'effet du congé', 'bail terminé']
  },
  {
    id: 'locatif.conges.renouvellement',
    kind: 'section',
    title: 'Renouvellement d’un bail professionnel',
    summary:
      'Dans un bail professionnel, c’est le locataire qui demande le renouvellement, puis le bailleur répond. Les deux démarches se saisissent comme des congés.',
    howToRead: {
      notes: [
        'Nature « Demande de renouvellement » : la demande doit arriver au plus tard 3 mois avant le terme, sinon « Le droit au renouvellement est perdu ».',
        'Nature « Réponse du bailleur à la demande de renouvellement » : choisissez la « Demande de renouvellement concernée », le motif (« Renouvellement accepté », « Renouvellement accepté à de nouvelles conditions », « Renouvellement refusé », « Refus avec indemnité d’éviction »…), « Loyer proposé » et « Durée proposée (mois) ».',
        'La réponse doit partir au plus tard 1 mois avant le terme, sinon le bailleur est réputé avoir accepté le principe du renouvellement.',
        'Dans « Fins de bail », l’action attendue devient « Demande de renouvellement attendue du preneur avant le … », puis « Répondre à la demande avant le … ».'
      ]
    },
    consequences: [
      'Rendre effective une réponse acceptée applique le renouvellement du bail.',
      'Une réponse « Renouvellement refusé » ou « acceptée à de nouvelles conditions » bloque la reconduction automatique : le gestionnaire est alerté.',
      'Délais et articles sont une aide, pas un conseil juridique : faites-les valider par un commissaire de justice ou un avocat.'
    ],
    faq: [
      {
        q: 'La demande est arrivée en retard. Que faire ?',
        a: 'Elle est enregistrée avec un avertissement. La décision reste à vous, avec l’avis d’un juriste.'
      },
      {
        q: 'Et pour un bail d’habitation ?',
        a: 'Le suivi par demande et réponse vaut pour le professionnel. En habitation, le bail est reconduit sauf congé motivé et dans les délais du bailleur.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [
      { label: 'Enregistrer un congé ou un préavis', helpId: 'locatif.conges.nouveau' },
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' }
    ],
    keywords: ['bail professionnel', 'renouvellement', 'preneur', 'indemnité d’éviction', 'OHADA']
  },
  {
    id: 'locatif.conges.preavis-en-ligne',
    kind: 'section',
    title: 'Préavis en ligne du locataire (portail)',
    summary:
      'Le locataire peut donner son préavis depuis son portail, écran « Mon départ ». Le préavis arrive déjà notifié dans le registre de l’agence.',
    steps: [
      {
        title: 'Le locataire choisit sa « Date de départ souhaitée »',
        detail: 'Au plus tôt demain, avec un motif et une pièce jointe facultatifs.'
      },
      {
        title: 'Il confirme',
        detail:
          'Il lit « Cet envoi engage votre départ » et coche « Je confirme vouloir quitter le logement à cette date ».'
      },
      {
        title: 'Vous le recevez',
        detail: 'Le préavis apparaît dans l’onglet « Congés et préavis » du bail avec le mode de remise « Portail ».'
      }
    ],
    consequences: [
      'Un accusé de réception est généré pour le locataire, et les gestionnaires reçoivent la notification « Préavis du locataire reçu ».',
      'Si la date demandée respecte le préavis, le système l’applique seul à la date d’effet. Sinon le préavis est « Tardif » : la date est repoussée et vous le rendez effectif à la main.',
      'Un seul préavis à la fois. Le portail devient en lecture seule quand le bail n’est plus actif.'
    ],
    faq: [
      {
        q: 'Le locataire voit-il la date retenue ?',
        a: 'Oui, comme « Date d’effet retenue », avec le statut : « En préparation », « Reçu », « Contesté », « Retiré » ou « Pris en compte ».'
      }
    ],
    related: [
      { label: 'Onglet « Congés et préavis »', helpId: 'locatif.conges.onglet' },
      { label: 'Mon départ (portail locataire)', helpId: 'locatif.sorties.mon-depart' }
    ],
    keywords: ['portail locataire', 'préavis en ligne', 'mon départ', 'accusé de réception']
  }
];

export default entries;
