import type { HelpEntry } from '../../../types';

/** Zone « cloture » du module « locatif » (fr) : clôture, lecture seule, archivage, réouverture, conservation, export, pièces du bail. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.cloture.clore',
    kind: 'section',
    title: 'Clore un bail',
    summary:
      'Clore un bail le ferme définitivement : plus aucune modification, mais tout reste consultable. C’est la dernière étape après la sortie du locataire.',
    steps: [
      { title: 'Ouvrir le bail terminé', detail: 'Un bandeau dit « Ce bail est terminé mais pas encore clos. »' },
      {
        title: 'Cliquer sur « Clore le bail »',
        detail:
          'La fenêtre dit « Le bail peut être clos. » ou « Le bail ne peut pas encore être clos. » avec la liste des « Blocages ».'
      },
      { title: 'Ajouter une note (facultative)' },
      { title: 'Garder ou décocher « Archiver aussi le bail »', detail: 'Coché par défaut.' },
      { title: 'Confirmer' }
    ],
    consequences: [
      'Conditions : le bail est « Terminé », le dossier de sortie est terminé, aucun dossier contentieux n’est ouvert et le solde du bail est nul.',
      'Si le locataire reste redevable, vous pouvez cocher « Créance déclarée irrécouvrable » à condition que le dernier dossier contentieux se soit clos sur cette issue.',
      'La date de fin de conservation est calculée : date de clôture plus la durée réglée (10 ans à l’origine).',
      'Une fois clos, le bail passe en lecture seule. Le système ne clôt jamais un bail seul : c’est une décision de l’agence.'
    ],
    faq: [
      {
        q: 'Pourquoi « Clore le bail » est-il refusé ?',
        a: 'Un blocage est listé : sortie non terminée, contentieux ouvert, solde non nul, ou bail pas encore « Terminé ».'
      },
      {
        q: 'Qui peut clore un bail ?',
        a: 'Les profils qui ont le droit « Clore, archiver et rouvrir les baux ».'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Clore, archiver et rouvrir les baux ».' },
    related: [
      { label: 'Bail clos, archivage et réouverture', helpId: 'locatif.cloture.lecture-seule' },
      { label: 'Dossier de sortie', helpId: 'locatif.sorties.onglet' }
    ],
    keywords: ['clore', 'clôture', 'fermer le bail', 'solde', 'conservation']
  },
  {
    id: 'locatif.cloture.lecture-seule',
    kind: 'section',
    title: 'Bail clos, archivage et réouverture',
    summary:
      'Un bail clos est en lecture seule et peut être archivé pour disparaître des listes courantes. L’administrateur peut le rouvrir en donnant un motif.',
    howToRead: {
      notes: [
        'Le bandeau « Ce bail est clos : il est en lecture seule. » affiche l’étiquette « Archivé » si besoin, « Clos le … » et « Conservé jusqu’au … ».',
        'Boutons : « Exporter le dossier », « Archiver » ou « Désarchiver », « Rouvrir le bail ».',
        'Dans la liste des baux, le filtre « Archivés » propose « Archivés seulement » ou « Inclure les archivés ». Sans lui, les baux archivés sont masqués ; une recherche les retrouve.'
      ]
    },
    steps: [
      { title: 'Archiver ou désarchiver', detail: 'Boutons « Archiver » et « Désarchiver ».' },
      {
        title: 'Rouvrir',
        detail: 'Cliquez sur « Rouvrir le bail » et renseignez le « Motif de la réouverture » (obligatoire).'
      }
    ],
    consequences: [
      'Archiver ne supprime rien : le bail reste dans la base.',
      'Rouvrir est réservé à l’administrateur de l’agence (droit de clôture et droit de modifier les réglages). Il lève la clôture, l’archivage et la date de conservation.',
      'La réouverture est tracée au journal d’audit, avec son motif.',
      'Tout onglet du bail devient consultable seulement tant qu’il est clos, y compris « Pièces du bail ».'
    ],
    faq: [
      {
        q: 'Je ne retrouve plus un bail dans la liste.',
        a: 'Il est archivé : activez le filtre « Archivés » ou cherchez-le par son numéro.'
      },
      {
        q: 'Je ne vois pas « Rouvrir le bail ».',
        a: 'Il demande le droit de clôture et celui de modifier les réglages de l’agence, donc l’administrateur.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Archiver demande « Clore, archiver et rouvrir les baux ». Rouvrir demande en plus d’être administrateur de l’agence.'
    },
    related: [
      { label: 'Clore un bail', helpId: 'locatif.cloture.clore' },
      { label: 'Conservation des baux', helpId: 'locatif.cloture.conservation' },
      { label: 'Export du dossier', helpId: 'locatif.cloture.export' }
    ],
    keywords: ['archiver', 'désarchiver', 'rouvrir', 'lecture seule', 'bail clos', 'archivés']
  },
  {
    id: 'locatif.cloture.conservation',
    kind: 'page',
    title: 'Conservation des baux',
    summary:
      'Les baux clos sont conservés pendant la durée réglée pour l’agence, sans suppression automatique. Cet écran dit lesquels ont dépassé leur durée de conservation.',
    purpose:
      'Il aide à décider quoi faire d’un dossier ancien. Rien n’est supprimé par l’application : un dossier « Conservation échue » est seulement signalé. L’écran n’a pas d’entrée de menu : il s’ouvre par son adresse « …/rental/lease-retention ».',
    howToRead: {
      columns: [
        { key: 'lease', label: 'Bail', description: 'Numéro du bail.' },
        { key: 'property', label: 'Bien', description: 'Titre du bien.' },
        { key: 'renter', label: 'Locataire', description: 'Locataire principal.' },
        { key: 'closedAt', label: 'Date de clôture', description: 'Jour de la clôture.' },
        {
          key: 'retentionUntil',
          label: 'Fin de conservation',
          description: 'Date jusqu’à laquelle le dossier doit être gardé.'
        },
        {
          key: 'purge',
          label: 'Suppression',
          description: '« Aucune purge automatique », ou « Dossier contentieux ouvert » qui interdit toute suppression.'
        }
      ],
      notes: ['Filtre « Conservation » : « Conservation échue », « À venir » ou « Tous ».']
    },
    steps: [
      { title: 'Filtrer sur « Conservation échue »' },
      {
        title: 'Exporter le dossier',
        detail:
          'Bouton « Exporter le dossier » sur la ligne : archive ZIP à garder hors de l’application si vous décidez de purger à la main.'
      }
    ],
    consequences: [
      'Le système seul : chaque jour, il compte les baux dont la conservation est échue et l’écrit au journal. Aucune notification, aucune suppression.',
      'La durée de 10 ans par défaut se règle dans « Réglages de fin de bail ».',
      'Les durées de conservation légales varient : le cadre légal est présenté comme une aide : faites-le valider par un commissaire de justice ou un avocat avant toute destruction.'
    ],
    faq: [
      {
        q: 'Peut-on supprimer un bail ici ?',
        a: 'Non. L’écran n’a aucune action de suppression.'
      },
      {
        q: 'Je ne vois pas cet écran.',
        a: 'Il demande le droit « Clore, archiver et rouvrir les baux ».'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Clore, archiver et rouvrir les baux ».' },
    related: [
      { label: 'Réglages de fin de bail', helpId: 'locatif.finsdebail.reglages' },
      { label: 'Export du dossier', helpId: 'locatif.cloture.export' }
    ],
    keywords: ['conservation', 'archives', 'dix ans', 'purge', 'durée de conservation', 'conservation échue']
  },
  {
    id: 'locatif.cloture.export',
    kind: 'section',
    title: 'Export du dossier d’un bail clos',
    summary:
      'Le bouton « Exporter le dossier » produit une archive ZIP : un sommaire et les documents du bail, pour garder une copie complète hors de l’application.',
    consequences: [
      'L’archive reprend les fichiers privés du bail. Elle est limitée à 500 Mo et 2 000 fichiers.',
      'Sans le droit « Consulter les contentieux locatifs », les pièces de procédure sont écartées de l’archive.',
      'Les photos des états des lieux ne sont pas incluses.',
      'Chaque export est tracé au journal d’audit.',
      'Un fichier exporté sort de la protection de l’application : conservez-le en lieu sûr.'
    ],
    faq: [
      {
        q: 'Pourquoi le bouton est-il absent ?',
        a: 'Il demande de pouvoir voir les baux et leurs documents, et le bail doit être clos.'
      },
      {
        q: 'Où trouver le sommaire ?',
        a: 'À la racine du ZIP, avec la liste des pièces et leur provenance.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Voir les baux » et « Voir les documents ».' },
    related: [{ label: 'Conservation des baux', helpId: 'locatif.cloture.conservation' }],
    keywords: ['export', 'zip', 'archive', 'dossier', 'sauvegarde']
  },
  {
    id: 'locatif.cloture.pieces',
    kind: 'section',
    title: 'Onglet « Pièces du bail »',
    summary:
      'L’onglet réunit les documents générés par l’application et les pièces que vous déposez : accusés de réception, actes signifiés, décisions de justice, photos.',
    howToRead: {
      columns: [
        { key: 'origin', label: 'Origine', description: '« Généré » ou « Déposé ».' },
        { key: 'category', label: 'Catégorie', description: 'Type de pièce.' },
        { key: 'title', label: 'Titre', description: 'Intitulé.' },
        { key: 'documentDate', label: 'Date du document', description: 'Date portée par la pièce.' },
        { key: 'size', label: 'Taille', description: 'Poids du fichier.' },
        { key: 'hash', label: 'Empreinte', description: 'Contrôle d’intégrité du fichier.' },
        { key: 'uploadedBy', label: 'Déposé par', description: 'Auteur du dépôt.' },
        { key: 'uploadedAt', label: 'Date de dépôt', description: 'Jour du dépôt.' },
        { key: 'visibility', label: 'Visibilité', description: '« Locataire », « Propriétaire » ou interne.' },
        { key: 'actions', label: 'Actions', description: '« Télécharger » et « Modifier ».' }
      ],
      notes: [
        'Catégories : « Acte signifié », « Décision de justice », « Accusé de réception », « Preuve de remise », « Courrier reçu », « Photo », « Accord du propriétaire », « Justificatif de frais », « Copie signée » et « Autre ».',
        'Filtre « Origine » : « Tous », « Générés » ou « Déposés ».'
      ]
    },
    steps: [
      { title: 'Cliquer sur « Déposer une pièce »' },
      { title: 'Choisir le fichier', detail: 'PDF, DOC, DOCX, JPEG, PNG ou TIFF, 10 Mo au plus.' },
      {
        title: 'Choisir la catégorie et la visibilité',
        detail:
          'Cases « Visible par le locataire » et « Visible par le propriétaire » : décochées, la pièce reste interne.'
      }
    ],
    consequences: [
      'Les pièces d’une procédure ne doivent être partagées qu’en connaissance de cause.',
      'Le fichier est privé : il se télécharge seulement par un utilisateur autorisé.',
      'Un bail clos est en lecture seule : plus de dépôt.'
    ],
    faq: [
      {
        q: 'Mon fichier est refusé.',
        a: 'Vérifiez le format et le poids : 10 Mo au plus.'
      },
      {
        q: 'Le locataire voit-il mes pièces ?',
        a: 'Seulement si vous avez coché « Visible par le locataire ».'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Voir demande « Voir les documents ». Déposer demande « Modifier les baux ».'
    },
    related: [{ label: 'Documents du bail', helpId: 'locatif.documents.liste' }],
    keywords: ['pièces', 'dépôt de fichier', 'preuve de remise', 'acte signifié', 'justificatif', 'visibilité']
  }
];

export default entries;
