import type { HelpEntry } from '../../../types';

/** Zone « sorties » du module « locatif » (fr) : dossier de sortie du locataire, de l’annonce du départ à l’attestation. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.sorties.liste',
    kind: 'page',
    title: 'Sorties',
    summary:
      'Cet écran liste les dossiers de sortie des locataires, de l’annonce du départ à l’attestation de fin de bail. Un dossier s’ouvre depuis la fiche d’un bail.',
    howToRead: {
      columns: [
        { key: 'lease', label: 'Bail', description: 'Numéro du bail.' },
        { key: 'property', label: 'Bien', description: 'Titre du bien.' },
        { key: 'renter', label: 'Locataire', description: 'Locataire principal.' },
        { key: 'currentStep', label: 'Étape courante', description: 'Première étape du dossier qui reste à faire.' },
        { key: 'keys', label: 'Remise des clés', description: 'Date de remise des clés, si elle est enregistrée.' },
        {
          key: 'deposit',
          label: 'Restitution du dépôt',
          description: 'Date limite de restitution du dépôt de garantie.'
        },
        { key: 'status', label: 'État', description: '« Ouverte », « Terminée » ou « Annulée ».' }
      ],
      notes: [
        'Filtres : « État », « Étape courante », la case « Restitution du dépôt en retard » et la recherche « N° de bail, bien ou locataire ».',
        'Le bouton « Ouvrir » mène au dossier dans la fiche du bail.'
      ]
    },
    consequences: ['Consulter la liste ne modifie rien.'],
    faq: [
      {
        q: 'Comment ouvrir une sortie ?',
        a: 'Depuis la fiche du bail, onglet « Sortie », ou en rendant un congé effectif avec la case « Ouvrir le dossier de sortie ».'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Voir la liste demande « Voir les baux ».' },
    related: [
      { label: 'Dossier de sortie d’un bail', helpId: 'locatif.sorties.onglet' },
      { label: 'Fins de bail', helpId: 'locatif.finsdebail.liste' }
    ],
    keywords: ['sortie', 'départ du locataire', 'dossier de sortie', 'restitution du dépôt', 'remise des clés']
  },
  {
    id: 'locatif.sorties.onglet',
    kind: 'section',
    title: 'Onglet « Sortie » : le dossier de sortie',
    summary:
      'Le dossier de sortie guide le départ du locataire en neuf étapes. Il garde la date, l’auteur, une note et les pièces de chaque étape.',
    howToRead: {
      statuses: [
        { value: 'TODO', label: 'À faire', description: 'Étape pas encore commencée.' },
        { value: 'IN_PROGRESS', label: 'En cours', description: 'Étape commencée.' },
        { value: 'DONE', label: 'Faite', description: 'Étape terminée, avec date et auteur.' },
        { value: 'NOT_APPLICABLE', label: 'Sans objet', description: 'Étape qui ne concerne pas ce départ.' }
      ],
      notes: [
        'Les neuf étapes : « Annonce du départ », « Pré-visite », « Remise en location », « État des lieux de sortie », « Remise des clés », « Décompte final », « Restitution du dépôt de garantie », « Attestation de fin de bail » et « Clôture ».',
        'En haut : « Motif », « État » (« Ouverte », « Terminée », « Annulée »), « Départ prévu », « Remise des clés » et « Date limite de restitution du dépôt ».',
        'Motifs d’ouverture : « Congé du bailleur », « Congé du locataire », « Résiliation », « Terme atteint », « Expulsion », « Abandon des lieux », « Accord amiable ».'
      ]
    },
    steps: [
      { title: 'Ouvrir la sortie', detail: 'Choisissez le « Motif de la sortie », puis « Ouvrir la sortie ».' },
      { title: 'Annoncer le départ', detail: 'L’étape reprend le congé rattaché et génère l’accusé de réception.' },
      { title: 'Pré-visite (facultative)', detail: 'Listez les « Remises en état demandées » au locataire.' },
      {
        title: 'État des lieux de sortie',
        detail:
          '« Ouvrir l’état des lieux de sortie » ; la convocation se génère ici. L’étape ne se marque faite qu’une fois l’état des lieux finalisé.'
      },
      { title: 'Remise des clés, décompte, restitution, attestation', detail: 'Voir les fiches qui suivent.' },
      {
        title: 'Cliquer sur « Terminer la sortie »',
        detail: 'Il faut que les cinq étapes obligatoires soient faites ou sans objet.'
      }
    ],
    consequences: [
      '« Terminer la sortie » clôt le dossier, mais ne clôt pas le bail (voir la fiche « Clore un bail »).',
      '« Annuler la sortie » demande un motif et n’est plus possible une fois les clés remises.',
      'Étapes obligatoires : état des lieux de sortie, remise des clés, décompte final, restitution du dépôt, attestation de fin de bail.',
      'Ce que fait le système seul : il ouvre le dossier quand un congé s’applique à sa date d’effet, calcule le décompte provisoire, la date limite de restitution et l’alerte. Le reste est à faire à la main, étape par étape.'
    ],
    faq: [
      {
        q: 'Peut-on rouvrir une sortie terminée ?',
        a: 'Le bouton « Ouvrir une nouvelle sortie » apparaît sur une sortie annulée ; une sortie terminée reste dans l’historique.'
      },
      {
        q: 'Pourquoi une étape ne se marque-t-elle pas faite ?',
        a: 'Les étapes « Remise des clés », « Décompte final », « Restitution du dépôt de garantie » et « Clôture » ont leur propre bouton.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Voir demande « Voir les baux ». Agir demande « Modifier les baux ».' },
    related: [
      { label: 'Remise des clés', helpId: 'locatif.sorties.cles' },
      { label: 'Décompte final', helpId: 'locatif.sorties.decompte' },
      { label: 'Restitution du dépôt et attestation', helpId: 'locatif.sorties.restitution' },
      { label: 'Remise en location anticipée', helpId: 'locatif.sorties.relocation' },
      { label: 'Sorties (liste)', helpId: 'locatif.sorties.liste' }
    ],
    keywords: ['sortie', 'départ', 'état des lieux', 'clés', 'dossier de sortie', 'étapes']
  },
  {
    id: 'locatif.sorties.cles',
    kind: 'section',
    title: 'Remise des clés',
    summary:
      'Cette étape constate le jour où le locataire rend les clés. Elle fixe la date limite de restitution du dépôt et remet le bien à disposition.',
    steps: [
      { title: 'Cliquer sur « Constater la remise des clés »' },
      {
        title: 'Remplir la fenêtre « Remise des clés »',
        detail:
          '« Date et heure de la remise » (au plus demain), « Nombre de clés rendues », relevés de compteurs d’électricité, d’eau et de gaz, « Nouvelle adresse du locataire ».'
      },
      {
        title: 'Cliquer sur « Enregistrer la remise »',
        detail: 'Le procès-verbal de remise des clés peut ensuite se générer.'
      }
    ],
    consequences: [
      'La date limite de restitution du dépôt est fixée à un mois calendaire après la remise.',
      'Le système seul : le bien redevient « Disponible » s’il n’y a pas d’autre bail actif dessus. Un bien archivé ou vendu n’est jamais remis en location d’office.',
      'La remise peut se corriger tant que le décompte n’est pas arrêté.'
    ],
    faq: [
      {
        q: 'Le bien est resté indisponible. Pourquoi ?',
        a: 'Un autre bail actif l’occupe, ou le bien est archivé ou vendu. Si la remise a échoué, l’écran propose « Réessayer ».'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [{ label: 'Dossier de sortie', helpId: 'locatif.sorties.onglet' }],
    keywords: ['clés', 'compteurs', 'procès-verbal', 'bien disponible', 'maintien dans les lieux']
  },
  {
    id: 'locatif.sorties.decompte',
    kind: 'section',
    title: 'Décompte final',
    summary:
      'Le décompte compare le dépôt détenu, les arriérés et les retenues. Il reste « Provisoire » jusqu’à ce que vous l’arrêtiez : il est alors figé.',
    howToRead: {
      notes: [
        'Lignes : « Dépôt de garantie détenu », « Arriérés de loyers et charges », les retenues, « Total des retenues » et « Solde ».',
        'Les retenues portent l’étiquette « État des lieux » (venues de l’état des lieux de sortie) ou « Saisie » (ajoutées par vous).',
        'Résultat : « À restituer au locataire », « Dû par le locataire » ou « Soldé ».'
      ]
    },
    steps: [
      {
        title: 'Ajouter une retenue',
        detail: '« Motif de la retenue » (200 caractères) et « Montant » ; 50 retenues au plus.'
      },
      { title: 'Cliquer sur « Arrêter le décompte »', detail: 'Les clés doivent déjà être remises.' }
    ],
    consequences: [
      'Aucun calcul n’est inventé : pas de pénalité ni d’intérêt ajoutés.',
      'Une fois arrêté, la remise des clés ne se corrige plus. « Réarrêter » reste possible tant que le dépôt n’est pas restitué.',
      'Le décompte de sortie se génère en document.'
    ],
    faq: [
      {
        q: 'Le locataire doit encore de l’argent. Que faire ?',
        a: 'L’attestation est bloquée. Vous pouvez « Mettre en place un échéancier » ou « Ouvrir un dossier contentieux » depuis l’étape.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux ».' },
    related: [
      { label: 'Restitution du dépôt et attestation', helpId: 'locatif.sorties.restitution' },
      { label: 'Échéancier amiable', helpId: 'locatif.contentieux.dossier.echeancier' }
    ],
    keywords: ['décompte', 'solde de tout compte', 'retenues', 'arriérés', 'arrêter']
  },
  {
    id: 'locatif.sorties.restitution',
    kind: 'section',
    title: 'Restitution du dépôt et attestation de fin de bail',
    summary:
      'Après le décompte arrêté, vous restituez le dépôt dans le mois qui suit la remise des clés, puis vous générez l’attestation de fin de bail.',
    steps: [
      {
        title: 'Surveiller la date limite',
        detail: 'L’étape affiche « … jour(s) restant(s) », « Échéance aujourd’hui » ou « Dépassée de … jour(s) ».'
      },
      {
        title: 'Cliquer sur « Restituer le dépôt »',
        detail:
          'Renseignez « Montant restitué au locataire », « Montant conservé (retenue) », « Date de paiement », « Moyen de paiement » et la référence.'
      },
      { title: 'Cliquer sur « Confirmer la restitution »' },
      {
        title: 'Générer l’« Attestation de fin de bail »',
        detail: 'Possible quand le solde est nul et le dépôt restitué.'
      }
    ],
    consequences: [
      'Les montants ne peuvent dépasser le solde du décompte arrêté ni le dépôt détenu. Ils créent des mouvements dans l’onglet « Dépôt de garantie ».',
      'Le système seul : chaque jour, il alerte le gestionnaire quand la date limite approche (7 jours avant à l’origine) ou est dépassée et qu’un montant reste détenu. Une seule alerte par échéance.',
      'Le délai d’un mois est un repère de la loi, pas un conseil juridique : faites-le confirmer par un commissaire de justice ou un avocat.'
    ],
    faq: [
      {
        q: 'Je ne peux pas restituer le dépôt. Pourquoi ?',
        a: 'Il faut avoir arrêté le décompte et disposer du droit « Modifier les dépôts de garantie ».'
      },
      {
        q: 'Que faire sans dépôt ?',
        a: 'La fenêtre propose « Constater l’absence de dépôt ».'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux » et « Modifier les dépôts de garantie ».' },
    related: [
      { label: 'Dépôt de garantie du bail', helpId: 'locatif.depots.onglet' },
      { label: 'Décompte final', helpId: 'locatif.sorties.decompte' }
    ],
    keywords: ['restitution', 'dépôt de garantie', 'caution', 'attestation', 'un mois', 'compte à rebours']
  },
  {
    id: 'locatif.sorties.relocation',
    kind: 'section',
    title: 'Remise en location anticipée',
    summary:
      'Dès qu’un congé ou un préavis est notifié, ou qu’une sortie est ouverte, vous pouvez annoncer le bien « bientôt disponible » avec sa date.',
    steps: [
      { title: 'Choisir « Disponible à partir du »' },
      { title: 'Cliquer sur « Annoncer le bien « bientôt disponible »' },
      { title: 'Au besoin, « Annuler l’annonce »' }
    ],
    consequences: [
      'Le bien ne passe « Disponible » qu’à la remise des clés.',
      'La date ne peut plus être modifiée une fois les clés rendues ; un bail clos est en lecture seule.',
      'L’étape « Remise en location » du dossier de sortie enregistre la même date.'
    ],
    faq: [
      {
        q: 'L’annonce est grisée. Pourquoi ?',
        a: 'Aucun congé n’est notifié ni aucune sortie ouverte, ou vous n’avez pas le droit de modifier les biens.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Demande « Modifier les baux » et le droit de modifier les biens.' },
    related: [{ label: 'Dossier de sortie', helpId: 'locatif.sorties.onglet' }],
    keywords: ['bientôt disponible', 'vacance', 'relocation', 'annonce']
  },
  {
    id: 'locatif.sorties.mon-depart',
    kind: 'section',
    title: '« Mon départ » (portail locataire)',
    summary:
      'Le locataire suit sa fin de bail depuis son portail : date de fin, préavis, sortie en cours et attestation à télécharger.',
    howToRead: {
      notes: [
        'Carte « Mon bail » : « Date de fin du bail », « Reconduction », « Durée du préavis » et « Dernière date pour déposer un préavis et partir au terme ».',
        'Carte « Ma sortie » : « État » (« En cours » ou « Terminée »), « État des lieux de sortie », « Remise des clés » et « Date limite de restitution du dépôt de garantie ».',
        'Carte « Mes préavis » : les préavis déposés avec leur statut.'
      ]
    },
    consequences: ['Le locataire télécharge « l’attestation de fin de bail » dès qu’elle est générée par l’agence.'],
    faq: [
      {
        q: 'Le locataire peut-il agir sur sa sortie ?',
        a: 'Il peut donner son préavis. Le reste du dossier est tenu par l’agence.'
      }
    ],
    related: [{ label: 'Préavis en ligne du locataire', helpId: 'locatif.conges.preavis-en-ligne' }],
    keywords: ['portail locataire', 'mon départ', 'attestation', 'restitution']
  }
];

export default entries;
