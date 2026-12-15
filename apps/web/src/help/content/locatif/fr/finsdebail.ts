import type { HelpEntry } from '../../../types';

/** Zone « finsdebail » du module « locatif » (fr) : tableau des fins de bail, onglet du bail, réglages, calendrier et indicateurs. */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------------------
  // Tableau « Fins de bail »
  // ---------------------------------------------------------------------------
  {
    id: 'locatif.finsdebail.liste',
    kind: 'page',
    title: 'Fins de bail',
    summary:
      'Cet écran liste les baux qui arrivent à échéance sur une période et dit, pour chacun, ce que vous devez faire et avant quelle date. Les baux échus non traités s’affichent toujours, quelle que soit la période.',
    purpose:
      'Il remplace le suivi à la main des dates de fin. Vous voyez d’un coup d’œil les baux qui seront reconduits tout seuls, ceux qui demandent une décision et ceux qui ont dépassé leur terme. Il se trouve dans le menu « Baux », sous « Fins de bail ».',
    howToRead: {
      notes: [
        'Les six compteurs en tête sont cliquables : « Échus à régulariser », « Action requise avant le terme », « Reconduction tacite prévue », « Congés et préavis en cours », « Sorties en cours » et « En contentieux ». Un clic filtre le tableau, un second clic retire le filtre.',
        'La période par défaut est « 90 jours ». Avec « Dates libres », renseignez « Du » et « Au » : sans les deux dates, le tableau reste vide.',
        'Si la sélection est trop large, l’écran demande de réduire la période ou d’ajouter un filtre.',
        'Le bloc « Fins de bail » du tableau de bord reprend les mêmes compteurs, avec le lien « Voir toutes les fins de bail ».'
      ]
    },
    steps: [
      {
        title: 'Choisir la période',
        detail:
          '« 30 jours », « 60 jours », « 90 jours », « Trimestre en cours », « Trimestre suivant », « Année » ou « Dates libres ».'
      },
      { title: 'Lire les compteurs', detail: 'Cliquez sur un compteur pour ne garder que les baux concernés.' },
      {
        title: 'Affiner',
        detail:
          'Filtres « Reconduction », « Type », « Situation », « Propriétaire : tous », « Bien : tous », « Gestionnaire : tous », ou recherche « N° de bail, bien, locataire, propriétaire… ».'
      },
      {
        title: 'Agir sur un bail',
        detail:
          'Le bouton « Actions pour le bail » ouvre un menu : « Ouvrir le bail », « Renouveler », « Enregistrer un congé », « Enregistrer un préavis reçu », « Ouvrir le dossier de sortie », « Ouvrir un dossier contentieux », « Générer le courrier ». Chaque choix ouvre l’onglet correspondant de la fiche du bail.'
      },
      {
        title: 'Traiter plusieurs baux',
        detail:
          'Cochez les baux, puis « Qualifier la reconduction » (voir la fiche « Qualifier la reconduction ») ou « Générer les avis d’échéance de la sélection » : jusqu’à 500 baux à la fois, le résultat indique les avis générés et les échecs avec leur raison. « Tout désélectionner » vide la sélection.'
      },
      {
        title: 'Exporter',
        detail: 'Le bouton d’export du tableau produit tout le résultat filtré, pas seulement la page affichée.'
      }
    ],
    consequences: [
      'Consulter l’écran ne modifie rien.',
      'Ce que fait le système seul, chaque jour : il reconduit les baux « Tacite » arrivés à terme (même durée, même loyer, nouvelles échéances) sauf congé ou préavis en cours, réglage coupé ou chevauchement avec un autre bail du bien ; il envoie les alertes aux paliers réglés ; il passe à « Terminé » un bail dont la date d’effet d’un congé est atteinte.',
      'Ce qui reste à la main : un bail « Sur accord exprès », « Non renouvelable » ou « À préciser » qui dépasse son terme reste « Actif », est marqué « Échu, à régulariser » et ne reçoit aucun nouveau loyer. À vous de le renouveler, de notifier un congé ou de le terminer.',
      'Les articles et délais cités par l’application sont une aide à la décision, pas un conseil juridique : faites-les valider par un commissaire de justice ou un avocat avant d’agir.'
    ],
    faq: [
      {
        q: 'Un bail n’apparaît pas dans la liste. Pourquoi ?',
        a: 'Son terme est hors de la période choisie, ou un filtre le masque. Un bail sans date de fin porte la situation « Durée indéterminée ». Essayez « Année » ou retirez les filtres.'
      },
      {
        q: 'Que veut dire « Échu, à régulariser » ?',
        a: 'Le terme est dépassé et aucune décision n’est enregistrée. Renouvelez le bail, notifiez un congé ou terminez-le : l’application ne le fait pas à votre place.'
      },
      {
        q: 'Je ne vois pas les cases à cocher ni « Renouveler ». Pourquoi ?',
        a: 'Elles demandent le droit « Modifier les baux ». Demandez-le à l’administrateur de votre agence.'
      },
      {
        q: 'Où est « Ouvrir un dossier contentieux » ?',
        a: 'Ce choix n’apparaît qu’avec le droit « Consulter les contentieux locatifs ».'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Voir l’écran demande « Voir les baux ». Les cases à cocher, « Renouveler », « Enregistrer un congé », « Enregistrer un préavis reçu » et « Générer le courrier » demandent « Modifier les baux ».'
    },
    related: [
      { label: 'Le tableau des fins de bail', helpId: 'locatif.finsdebail.liste.tableau' },
      { label: 'Qualifier la reconduction', helpId: 'locatif.finsdebail.liste.qualification' },
      { label: 'Onglet « Fin de bail » de la fiche', helpId: 'locatif.finsdebail.onglet' },
      { label: 'Calendrier des échéances', helpId: 'locatif.finsdebail.calendrier' },
      { label: 'Indicateurs de fin de bail', helpId: 'locatif.finsdebail.indicateurs' },
      { label: 'Réglages de fin de bail', helpId: 'locatif.finsdebail.reglages' }
    ],
    keywords: [
      'fin de bail',
      'échéance',
      'terme',
      'reconduction',
      'tacite reconduction',
      'baux qui se terminent',
      'bail échu',
      'renouvellement',
      'date limite'
    ]
  },
  {
    id: 'locatif.finsdebail.liste.tableau',
    kind: 'table',
    title: 'Tableau des fins de bail',
    summary:
      'Une ligne par bail, avec son terme, ce qu’il faut faire, la date limite pour le faire et la situation du bail. Un clic sur l’en-tête d’une colonne trie le tableau.',
    howToRead: {
      columns: [
        {
          key: 'leaseNumber',
          label: 'Bail et bien',
          description: 'Numéro du bail (lien vers la fiche) et titre du bien.'
        },
        { key: 'renter', label: 'Locataire', description: 'Locataire principal.' },
        { key: 'owner', label: 'Propriétaire', description: 'Propriétaire du bien.' },
        { key: 'leaseType', label: 'Type', description: '« Habitation », « Professionnel » ou « Autre ».' },
        { key: 'endDate', label: 'Terme', description: 'Date de fin prévue au bail.' },
        {
          key: 'daysRemaining',
          label: 'Jours restants',
          description: 'Nombre de jours avant le terme. En rouge, « … jours de retard » quand le terme est dépassé.'
        },
        {
          key: 'renewalMode',
          label: 'Reconduction',
          description: '« Tacite », « Sur accord exprès », « Non renouvelable » ou « À préciser ».'
        },
        {
          key: 'noticeDeadline',
          label: 'Date limite de congé',
          description:
            'Dernier jour pour notifier un congé sans que le bail soit reconduit : le terme moins le délai de préavis.'
        },
        {
          key: 'expectedAction',
          label: 'Action attendue',
          description:
            'Ce que vous devez faire, avec sa date limite : « Notifier le congé avant le … », « Sera reconduit le … », « Décider : renouveler ou donner congé », « Demande de renouvellement attendue du preneur avant le … », « Répondre à la demande avant le … », « Organiser la sortie », « Régulariser » ou « Reconduction à préciser ».'
        },
        { key: 'situation', label: 'Situation', description: 'Où en est le bail face à sa fin (voir les statuts).' },
        { key: 'balanceDue', label: 'Solde dû', description: 'Montant que le locataire doit encore sur ce bail.' },
        { key: 'manager', label: 'Gestionnaire', description: 'Gestionnaire du bail.' },
        { key: 'actions', label: 'Actions', description: 'Menu des actions possibles sur le bail.' }
      ],
      statuses: [
        { value: 'UPCOMING', label: 'À venir', description: 'Le terme est à venir et rien n’est décidé.' },
        {
          value: 'TACIT_RENEWAL_PLANNED',
          label: 'Reconduction tacite prévue',
          description: 'Le bail sera reconduit seul au terme : reconduction « Tacite », aucun blocage.'
        },
        {
          value: 'NOTICE_IN_PROGRESS',
          label: 'Congé en cours',
          description:
            'Un congé ou un préavis notifié (ou contesté) attend sa date d’effet, ou une résiliation est datée dans le futur.'
        },
        {
          value: 'OVERDUE',
          label: 'Échu, à régulariser',
          description: 'Le terme est dépassé et aucune décision n’est enregistrée. Aucun loyer nouveau n’est généré.'
        },
        {
          value: 'ENDED',
          label: 'Terminé',
          description: 'Le bail est terminé et les clés sont rendues.'
        },
        {
          value: 'HOLDING_OVER',
          label: 'Maintien dans les lieux',
          description: 'Le bail est terminé mais la remise des clés n’est pas enregistrée.'
        },
        {
          value: 'EXIT_IN_PROGRESS',
          label: 'Sortie en cours',
          description: 'Les clés sont rendues et le dossier de sortie reste ouvert.'
        },
        {
          value: 'IN_LITIGATION',
          label: 'En contentieux',
          description: 'Un dossier contentieux est ouvert sur ce bail.'
        },
        { value: 'CLOSED', label: 'Clos', description: 'Le bail est clos : il est en lecture seule.' },
        { value: 'OPEN_ENDED', label: 'Durée indéterminée', description: 'Le bail n’a pas de date de fin.' }
      ],
      notes: [
        'Quand plusieurs situations s’appliquent, la plus avancée l’emporte : « Clos », puis « En contentieux », « Sortie en cours », « Maintien dans les lieux », « Terminé », « Congé en cours », « Échu, à régulariser ».',
        'La colonne « Date limite de congé » n’est pas triable ; « Action attendue » se trie par sa date limite.',
        'Les baux cochés peuvent recevoir l’action groupée « Générer les avis d’échéance de la sélection » (500 baux au plus) : le résultat liste les avis générés et les échecs avec leur raison.'
      ]
    },
    consequences: ['Le tableau est calculé à chaque ouverture : aucune situation n’est enregistrée dans le bail.'],
    faq: [
      {
        q: 'Que faire d’un bail « Reconduction à préciser » ?',
        a: 'Indiquez son mode de reconduction dans l’onglet « Fin de bail » du bail, ou qualifiez plusieurs baux à la fois avec « Qualifier la reconduction ».'
      },
      {
        q: 'Pourquoi « Action attendue » vaut-elle « Décider : renouveler ou donner congé » ?',
        a: 'Le bail est « Sur accord exprès », ou sa reconduction tacite est bloquée. La date limite est celle du congé : sans décision, il ne sera pas reconduit seul.'
      },
      {
        q: 'Le solde dû est-il à jour ?',
        a: 'Il reprend le solde du bail au moment où vous ouvrez l’écran.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Voir le tableau demande « Voir les baux ».' },
    related: [{ label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' }],
    keywords: [
      'colonnes',
      'situation',
      'action attendue',
      'jours restants',
      'solde dû',
      'date limite de congé',
      'export'
    ]
  },
  {
    id: 'locatif.finsdebail.liste.qualification',
    kind: 'section',
    title: 'Qualifier la reconduction de plusieurs baux',
    summary:
      'Les baux saisis avant cette fonction ont une reconduction « À préciser ». Cette fenêtre fixe le mode de reconduction de tous les baux cochés en une seule fois.',
    purpose:
      'L’application n’invente rien sur vos anciens baux : c’est vous qui dites si un bail est reconduit seul (« Tacite »), seulement sur accord (« Sur accord exprès ») ou jamais (« Non renouvelable »). Tant que ce n’est pas fait, l’action attendue reste « Reconduction à préciser ».',
    steps: [
      { title: 'Cocher les baux', detail: 'Cochez les lignes du tableau, ou la case d’en-tête pour la page entière.' },
      {
        title: 'Cliquer sur « Qualifier la reconduction »',
        detail: 'La barre « Actions groupées » apparaît dès qu’un bail est coché.'
      },
      {
        title: 'Choisir le « Mode de reconduction »',
        detail:
          '« Tacite », « Sur accord exprès » ou « Non renouvelable ». Vous pouvez ajouter une « Durée de reconduction (mois), facultative ».'
      },
      {
        title: 'Cliquer sur « Appliquer »',
        detail: 'Le résultat indique le nombre de baux mis à jour et ceux qui sont ignorés, avec la raison.'
      }
    ],
    consequences: [
      'Jusqu’à 500 baux à la fois.',
      'Un bail introuvable, clos ou non actif est ignoré, sans bloquer les autres.',
      'Choisir « Tacite » autorise la reconduction automatique de ces baux à leur terme, si le réglage d’agence est actif.'
    ],
    faq: [
      {
        q: 'Que choisir pour un bail d’habitation ?',
        a: 'La loi reconduit un bail d’habitation même si le contrat dit le contraire, au profit du locataire de bonne foi : « Tacite » est le choix proposé par défaut. Faites valider votre choix par un commissaire de justice ou un avocat.'
      },
      {
        q: 'Et pour un bail professionnel ?',
        a: 'Le choix proposé par défaut est « Sur accord exprès » : c’est au locataire de demander le renouvellement dans les délais.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' },
      { label: 'Onglet « Fin de bail » de la fiche', helpId: 'locatif.finsdebail.onglet' }
    ],
    keywords: ['à préciser', 'qualifier', 'reconduction', 'baux existants', 'en masse', 'actions groupées']
  },

  // ---------------------------------------------------------------------------
  // Onglet « Fin de bail » de la fiche du bail
  // ---------------------------------------------------------------------------
  {
    id: 'locatif.finsdebail.onglet',
    kind: 'section',
    title: 'Onglet « Fin de bail » de la fiche du bail',
    summary:
      'Cet onglet réunit la durée du bail, son mode de reconduction, les préavis et la situation du terme. Il sert à qualifier un bail et à consigner la décision du propriétaire.',
    purpose:
      'C’est ici que vous dites comment le bail se termine ou se prolonge. L’application en tire la date limite de congé et l’action attendue du tableau « Fins de bail ».',
    howToRead: {
      notes: [
        'Carte « Situation du terme » : « Situation », « Action attendue », « Jours restants », « Date limite de congé », « Reconductions déjà faites », « Remise des clés » et « Référentiel légal ». Pour un bail professionnel s’ajoutent « Date limite de demande de renouvellement » et « Date limite de réponse du bailleur ».',
        'Carte « Durée et fin du bail » : « Type de bail », « Durée (mois) », « Reconduction », « Durée de chaque reconduction (mois) », « Préavis du bailleur (mois) », « Préavis du locataire (mois) ». Pour un bail professionnel : « Clause résolutoire de plein droit » et « Début d’exploitation ».',
        'Carte « Instruction du propriétaire » : « Renouveler », « Reprendre » ou « Laisser l’agence décider », avec une note facultative. Le propriétaire peut aussi la donner depuis son portail.',
        'Un avertissement s’affiche si un préavis ou une durée de reconduction est sous le minimum légal. Il cite l’article et ne bloque pas l’enregistrement, pour les contrats anciens.',
        'Sous ces cartes, la carte « Indemnité d’occupation » : voir sa fiche.'
      ]
    },
    steps: [
      {
        title: 'Vérifier le type de bail',
        detail: 'Il choisit les délais par défaut. Vide, il est déduit du type de bien.'
      },
      { title: 'Choisir la « Reconduction »', detail: '« Tacite », « Sur accord exprès » ou « Non renouvelable ».' },
      { title: 'Régler les préavis', detail: 'Laissez « Valeur par défaut » pour reprendre les réglages de l’agence.' },
      { title: 'Cliquer sur « Enregistrer »', detail: 'Le bouton s’active dès qu’un champ change.' }
    ],
    consequences: [
      'La durée se calcule depuis les dates du bail ; sans date de fin, le bail est à « Durée indéterminée ».',
      'Ce que fait le système seul : à la date de fin d’un bail « Tacite », la tâche quotidienne le reconduit pour la même durée au même loyer, génère les échéances et prévient le gestionnaire.',
      'Ce qui reste à la main : renouveler un bail « Sur accord exprès », notifier un congé, qualifier un bail « À préciser ».',
      'Délais et articles légaux sont une aide, pas un conseil juridique : faites-les valider par un commissaire de justice ou un avocat.'
    ],
    faq: [
      {
        q: 'Pourquoi le bouton « Enregistrer » est-il grisé ?',
        a: 'Aucun champ n’a changé, ou vous n’avez pas le droit « Modifier les baux » : l’onglet est alors en lecture seule.'
      },
      {
        q: 'À quoi sert l’instruction du propriétaire ?',
        a: 'Elle garde la décision du propriétaire pour ce terme. Avec « Reprendre » sur un bail tacite, l’action attendue devient de notifier le congé avant la date limite : le bail n’est plus annoncé comme reconduit.'
      },
      {
        q: 'Que se passe-t-il pour un bail « Non renouvelable » ?',
        a: 'L’action attendue est « Organiser la sortie ». Aucune reconduction automatique n’est faite.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Voir l’onglet demande « Voir les baux ». Modifier ses champs demande « Modifier les baux ».'
    },
    related: [
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' },
      { label: 'Réglages de fin de bail', helpId: 'locatif.finsdebail.reglages' },
      { label: 'Indemnité d’occupation', helpId: 'locatif.contentieux.indemnite' },
      { label: 'Les onglets de la fiche', helpId: 'locatif.baux.fiche.onglets' }
    ],
    keywords: [
      'durée du bail',
      'reconduction',
      'préavis',
      'tacite',
      'clause résolutoire',
      'instruction du propriétaire',
      'type de bail'
    ]
  },

  // ---------------------------------------------------------------------------
  // Réglages
  // ---------------------------------------------------------------------------
  {
    id: 'locatif.finsdebail.reglages',
    kind: 'page',
    title: 'Réglages de fin de bail',
    summary:
      'Cet écran fixe, pour toute l’agence, la reconduction automatique, les alertes, la durée de conservation et les préavis par défaut. Il se trouve dans les réglages de l’agence, sous « Fin de bail ».',
    howToRead: {
      notes: [
        '« Reconduction tacite automatique » : quand elle est active, les baux « Tacite » arrivés à terme sont reconduits sans action du gestionnaire. Coupée, ils restent « Échu, à régulariser » et le gestionnaire est alerté.',
        '« Paliers d’alerte avant le terme » : de 1 à 10 valeurs distinctes entre 0 et 365 jours (0 = le jour même). Valeurs d’origine : 120, 90, 60, 30, 7 jours avant le terme et le jour même.',
        '« Alerte hebdomadaire des baux échus » : un rappel par semaine au gestionnaire tant que le bail est échu ou en maintien dans les lieux.',
        '« Alerte avant la date limite de congé » : de 0 à 120 jours avant (15 à l’origine), une fois par terme.',
        '« Alerter le locataire » et « Alerter le propriétaire » : activent l’envoi de l’avis d’échéance à chacun. Le locataire le reçoit par e-mail ou WhatsApp selon ses consentements ; sans consentement, rien ne part.',
        '« Récapitulatif hebdomadaire » et « Jour du récapitulatif » : un e-mail par gestionnaire, le jour choisi (lundi à l’origine), qui liste les baux échus ou à échéance sous 90 jours en attente de décision. Pas d’e-mail quand la liste est vide.',
        '« Durée de conservation » : 1 à 50 ans après la clôture (10 à l’origine). « Délai de mise en demeure » : 1 à 90 jours (8 à l’origine). « Alerte avant la restitution du dépôt » : 0 à 30 jours (7 à l’origine).',
        '« Préavis par défaut (en mois) » : un préavis « Bailleur » et un préavis « Locataire » pour « Habitation », « Professionnel » et « Autre », appliqués quand le bail ne fixe pas le sien (de 0 à 60 mois).'
      ]
    },
    steps: [
      { title: 'Régler la reconduction', detail: 'Activez ou coupez « Reconduction tacite automatique ».' },
      {
        title: 'Régler les alertes',
        detail: 'Ajoutez ou retirez des paliers avec « Ajouter un palier », puis choisissez qui est alerté.'
      },
      {
        title: 'Régler conservation et préavis',
        detail: 'Complétez « Dossier de sortie et conservation » et « Préavis par défaut (en mois) ».'
      },
      { title: 'Cliquer sur « Enregistrer »', detail: 'Le message « Réglages enregistrés » confirme l’enregistrement.' }
    ],
    consequences: [
      'Chaque alerte part une seule fois par palier, par terme et par destinataire. Un bail reconduit change de terme : ses alertes repartent.',
      'Un préavis réglé sous le minimum légal reste enregistrable : un avertissement cite l’article.',
      'Les réglages s’appliquent aux baux à venir comme aux baux en cours.',
      'Aucun de ces réglages ne supprime un bail ou un document.'
    ],
    faq: [
      {
        q: 'Je ne peux pas modifier les réglages. Pourquoi ?',
        a: 'Seuls les profils qui peuvent « Clore, archiver et rouvrir les baux » les modifient. Les autres les voient en lecture seule.'
      },
      {
        q: 'Que veut dire « Valeurs par défaut » en haut de l’écran ?',
        a: 'Votre agence n’a encore rien enregistré : ce sont les valeurs d’origine.'
      },
      {
        q: 'Le locataire est-il toujours prévenu ?',
        a: 'Non. L’avis d’échéance part par e-mail ou WhatsApp seulement si le locataire a un contact enregistré et a donné son consentement.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'L’écran demande le droit « Clore, archiver et rouvrir les baux ».'
    },
    related: [
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' },
      { label: 'Onglet « Fin de bail » de la fiche', helpId: 'locatif.finsdebail.onglet' },
      { label: 'Conservation des baux', helpId: 'locatif.cloture.conservation' }
    ],
    keywords: [
      'réglages',
      'alertes',
      'paliers',
      'conservation',
      'préavis par défaut',
      'reconduction automatique',
      'récapitulatif'
    ]
  },

  // ---------------------------------------------------------------------------
  // Calendrier
  // ---------------------------------------------------------------------------
  {
    id: 'locatif.finsdebail.calendrier',
    kind: 'page',
    title: 'Calendrier des échéances',
    summary:
      'Le calendrier place sur un mois les termes de bail, les dates limites de congé, les restitutions de dépôt et, avec le droit voulu, les audiences. Vous pouvez en exporter une partie vers votre agenda.',
    howToRead: {
      notes: [
        'Types d’échéances : « Terme du bail et effet des congés », « Date limite de congé », « Renouvellement (demande ou réponse) », « Restitution du dépôt », « Sortie (remise des clés, état des lieux) », « Audiences » et « Échéances de procédure ».',
        'Les types « Audiences » et « Échéances de procédure » n’apparaissent qu’avec le droit « Consulter les contentieux locatifs ».',
        'Les liens « Voir le tableau des fins de bail » et « Voir les indicateurs » sont en haut de page.'
      ]
    },
    steps: [
      {
        title: 'Choisir le mois',
        detail: 'Utilisez les flèches « Mois précédent » et « Mois suivant », ou « Aujourd’hui ».'
      },
      { title: 'Filtrer', detail: 'Le menu « Types d’échéances » limite l’affichage aux types choisis.' },
      {
        title: 'Exporter',
        detail:
          '« Exporter vers mon agenda (.ics) » télécharge le fichier « fins-de-bail.ics » du mois et des types affichés.'
      }
    ],
    consequences: [
      'Le fichier contient les échéances des baux (numéro du bail et bien), sans nom de locataire ni détail de contentieux.',
      'Les audiences et échéances de procédure ne sont jamais exportées : sans autre type affiché, le bouton est grisé.',
      'C’est un fichier à importer dans votre agenda : il ne se met pas à jour tout seul.'
    ],
    faq: [
      {
        q: 'Le calendrier est vide. Est-ce normal ?',
        a: 'Le message « Aucune échéance sur ce mois » signifie qu’aucune échéance ne tombe sur ce mois pour les types choisis. Changez de mois ou de types.'
      },
      {
        q: 'Pourquoi je ne vois pas les audiences ?',
        a: 'Elles demandent le droit « Consulter les contentieux locatifs ».'
      },
      {
        q: 'Puis-je envoyer le calendrier à un collègue ?',
        a: 'Le fichier .ics ne contient ni locataire ni contentieux : vous pouvez le partager, mais gardez-le au sein de l’agence.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Voir le calendrier demande « Voir les baux ».' },
    related: [
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' },
      { label: 'Indicateurs de fin de bail', helpId: 'locatif.finsdebail.indicateurs' }
    ],
    keywords: ['calendrier', 'agenda', 'ics', 'échéances', 'audiences', 'dates limites', 'export']
  },

  // ---------------------------------------------------------------------------
  // Indicateurs
  // ---------------------------------------------------------------------------
  {
    id: 'locatif.finsdebail.indicateurs',
    kind: 'page',
    title: 'Indicateurs de fin de bail',
    summary:
      'Cet écran résume en chiffres les risques de loyers à venir, la vacance prévue, le sort des dépôts et, avec le droit voulu, le coût des procédures. Chaque compteur de « À suivre » ouvre le tableau des fins de bail.',
    howToRead: {
      notes: [
        '« Loyers à risque à 90 jours » : loyers des baux qui arrivent à échéance sous 90 jours.',
        '« Taux de renouvellement sur 12 mois » : baux reconduits parmi ceux arrivés à terme sur les 12 derniers mois.',
        '« Vacance prévue à 90 jours » : nombre de jours sans locataire attendus ; « Aucune vacance prévue » quand il n’y en a pas.',
        '« Délai moyen de restitution du dépôt » : jours entre la remise des clés et la restitution du dépôt, sur les 12 derniers mois.',
        'Bloc « Procédures », réservé au droit « Consulter les contentieux locatifs » : « Dossiers ouverts par étape », « Créance en contentieux », « Durée moyenne d’une procédure » et « Coût moyen d’une procédure » (sur les dossiers clos des 12 derniers mois).',
        '« Pas assez de données » s’affiche quand l’historique est trop court pour calculer un chiffre.',
        'Bloc « À suivre » : les six compteurs du tableau pour 90 jours ; un clic ouvre le tableau déjà filtré.'
      ]
    },
    consequences: ['Ces chiffres sont calculés à l’ouverture de l’écran. Ils ne modifient rien.'],
    faq: [
      {
        q: 'Pourquoi le bloc « Procédures » est-il absent ?',
        a: 'Il demande le droit « Consulter les contentieux locatifs ».'
      },
      {
        q: 'Que signifie « Pas assez de données » ?',
        a: 'Aucun bail ou dossier clos ne permet encore de calculer cette moyenne sur 12 mois.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Voir l’écran demande « Voir les baux ».' },
    related: [
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' },
      { label: 'Calendrier des échéances', helpId: 'locatif.finsdebail.calendrier' }
    ],
    keywords: ['indicateurs', 'taux de renouvellement', 'vacance', 'loyers à risque', 'statistiques', 'créance']
  }
];

export default entries;
