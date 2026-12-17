import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityKind,
  EntityStepDef,
  FieldDef,
  FormStepDef
} from '../types';

/**
 * Définitions de la catégorie « administratif » : attestations, courriers, fiches de renseignements
 * et pièces courantes de l'agence, toutes rendues par le moteur du générateur (PDF et DOCX).
 *
 * Les attestations ne reprennent que les données saisies ou préremplies : aucun fait n'est affirmé
 * à la place de l'agent. Le moteur n'a ni lignes répétées ni calcul ; les listes variables passent
 * par des multiselect (imprimés avec le filtre `list`) ou des textarea « une ligne par … ».
 */

const PERMISSION = 'RENTAL_DOCUMENTS_GENERATE';
// Même séparation que les routes d'origine : lire / télécharger = VIEW, annuler = EDIT.
const VIEW_PERMISSION = 'RENTAL_DOCUMENTS_VIEW';
const VOID_PERMISSION = 'RENTAL_DOCUMENTS_EDIT';

const LEGAL_NOTICE = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';
const CLOSING_SOBER = 'Document établi le {{today | date}}.';
const CLOSING_LEGAL = `${LEGAL_NOTICE} Document établi le {{today | date}}.`;

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : la valeur de chaque
 * option est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const USAGES = [
  'Constitution d’un dossier de location',
  'Démarche administrative (CNI, passeport, carte de séjour)',
  'Ouverture de compte bancaire',
  'Abonnement eau / électricité / internet',
  'Inscription scolaire ou universitaire',
  'Demande de visa',
  'Justificatif pour l’employeur',
  'Demande de crédit',
  'Souscription d’assurance',
  'Démarche fiscale',
  'Autre'
];

const DESTINATAIRES = [
  'Locataire',
  'Propriétaire / bailleur',
  'Administration (mairie, impôts, consulat...)',
  'Banque / établissement financier',
  'Employeur',
  'Assureur',
  'Opérateur (eau, électricité, internet)',
  'Établissement scolaire',
  'Autre'
];

const MODES_ENVOI = [
  'Remise en main propre contre décharge',
  'Lettre recommandée avec accusé de réception',
  'Courrier électronique',
  'WhatsApp / SMS (copie)',
  'Acte de commissaire de justice'
];

// ---------------------------------------------------------------------------
// Conditions, blocs et sections réutilisables
// ---------------------------------------------------------------------------

const filled = (path: string): EngineCondition => ({ path, filled: true });
const empty = (path: string): EngineCondition => ({ path, filled: false });
const equals = (path: string, value: string | number | boolean): EngineCondition => ({ path, equals: value });
const allOf = (...conditions: EngineCondition[]): EngineCondition => ({ all: conditions });

/** Paragraphe justifié, éventuellement conditionnel. */
const p = (text: string, showIf?: EngineCondition): EngineBlock => ({
  type: 'paragraph',
  text,
  align: 'justify',
  ...(showIf ? { showIf } : {})
});

const boldP = (text: string, showIf?: EngineCondition): EngineBlock => ({
  type: 'paragraph',
  text,
  bold: true,
  ...(showIf ? { showIf } : {})
});

type Row = { label: string; value: string; showIf?: EngineCondition };

/** Ligne libellé / valeur protégée : elle disparaît si la variable est vide ou absente. */
const row = (label: string, path: string, filter?: string, extra?: EngineCondition): Row => ({
  label,
  value: `{{${path}${filter ? ` | ${filter}` : ''}}}`,
  showIf: extra ? allOf(filled(path), extra) : filled(path)
});

/** Case à cocher : « Oui » si cochée, « Non » si explicitement décochée, rien sinon. */
const yesNoRows = (label: string, path: string): Row[] => [
  { label, value: 'Oui', showIf: filled(path) },
  { label, value: 'Non', showIf: equals(path, false) }
];

const kv = (rows: Row[]): EngineBlock => ({ type: 'keyValue', rows });

const section = (heading: string | undefined, blocks: EngineBlock[], showIf?: EngineCondition): EngineSection => ({
  ...(heading ? { heading } : {}),
  ...(showIf ? { showIf } : {}),
  blocks
});

/** Coordonnées de l'agence (émettrice du document). */
const agencySection = (heading = 'L’agence'): EngineSection =>
  section(heading, [
    kv([
      { label: 'Agence', value: '{{agency.name}}' },
      row('Raison sociale', 'agency.legalName'),
      row('Adresse', 'agency.address'),
      row('Téléphone', 'agency.phone'),
      row('E-mail', 'agency.email'),
      row('RCCM', 'agency.rccm'),
      row('N° de contribuable', 'agency.taxId')
    ])
  ]);

/** Identité d'une personne résolue (contact, propriétaire, locataire client) : seules les lignes connues sortent. */
const personSection = (heading: string, kind: EntityKind, extraRows: Row[] = []): EngineSection =>
  section(heading, [
    kv([
      row('Nom et prénoms', `${kind}.fullName`),
      ...extraRows,
      row('Téléphone', `${kind}.phone`),
      row('E-mail', `${kind}.email`),
      row('Adresse', `${kind}.address`)
    ])
  ]);

/** Désignation du bien ; facultatif si l'étape l'est (les lignes absentes disparaissent seules). */
const propertySection = (heading = 'Bien concerné'): EngineSection =>
  section(heading, [
    kv([
      row('Désignation', 'property.title'),
      row('Référence', 'property.reference'),
      row('Type', 'property.type'),
      row('Adresse', 'property.address'),
      row('Quartier / zone', 'property.zone')
    ])
  ]);

/** Références du bail (étape facultative : lignes protégées). */
const leaseSection = (heading = 'Bail'): EngineSection =>
  section(heading, [
    kv([
      row('Bail n°', 'lease.number'),
      row('Date de début', 'lease.startDate', 'date'),
      row('Date de fin', 'lease.endDate', 'date')
    ])
  ]);

/** « Fait à {{ville}}, le … » avec repli sans ville. */
const placeDate = (date = '{{today | date}}'): EngineBlock[] => [
  { type: 'paragraph', align: 'right', text: `Fait à {{agency.city}}, le ${date}`, showIf: filled('agency.city') },
  { type: 'paragraph', align: 'right', text: `Le ${date}`, showIf: empty('agency.city') }
];

const SALUTATION = p('Madame, Monsieur,');
const POLITENESS = p('Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.');

/**
 * Phrase qui nomme le locataire : le bail d'abord, à défaut le client locataire choisi, à défaut
 * une formule neutre. `%R` marque l'emplacement du nom dans le texte.
 */
const renterBlocks = (text: string, extra?: EngineCondition): EngineBlock[] => {
  const only = (...conditions: EngineCondition[]) => allOf(...conditions, ...(extra ? [extra] : []));
  return [
    p(text.split('%R').join('{{lease.renterName}}'), only(filled('lease.renterName'))),
    p(
      text.split('%R').join('{{tenantClient.fullName}}'),
      only(empty('lease.renterName'), filled('tenantClient.fullName'))
    ),
    p(
      text.split('%R').join('le locataire désigné au bail'),
      only(empty('lease.renterName'), empty('tenantClient.fullName'))
    )
  ];
};

const agencySignature: EngineSignature = { role: 'Pour l’agence', name: '{{agency.name}}' };

/** Signature dont le nom imprimé vient d'une variable facultative : sans nom, la case reste vide. */
const sig = (role: string, path: string): EngineSignature[] => [
  { role, name: `{{${path}}}`, showIf: filled(path) },
  { role, showIf: empty(path) }
];

// ---------------------------------------------------------------------------
// Étapes et champs
// ---------------------------------------------------------------------------

const entityStep = (kind: EntityKind, label: string, required: boolean, dependsOn?: string): EntityStepDef => ({
  kind: 'entity',
  key: kind,
  entity: kind,
  label,
  required,
  ...(dependsOn ? { dependsOn } : {})
});

const propertyStep = (required: boolean): EntityStepDef => entityStep('property', 'Bien', required);
/** `dependsOn` seulement quand l'étape bien est obligatoire : sinon l'assistant bloquerait le choix du bail. */
const leaseStep = (required: boolean, afterProperty: boolean): EntityStepDef =>
  entityStep('lease', 'Bail', required, afterProperty ? 'property' : undefined);
const contactStep = (required: boolean, label = 'Contact'): EntityStepDef => entityStep('contact', label, required);
const ownerStep = (required: boolean): EntityStepDef => entityStep('owner', 'Propriétaire', required);
const tenantClientStep = (required: boolean): EntityStepDef => entityStep('tenantClient', 'Locataire', required);

const formStep = (key: string, label: string, fields: FieldDef[]): FormStepDef => ({
  kind: 'form',
  key,
  label,
  fields
});

const field = (key: string, label: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type,
  ...extra
});

/** Socle commun : catégorie, droits, formats et moteur. */
const base = {
  categoryKey: 'administratif',
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  formats: ['pdf', 'docx'] as ('pdf' | 'docx')[],
  source: 'engine' as const
};

// ---------------------------------------------------------------------------
// P1
// ---------------------------------------------------------------------------

const APPRECIATIONS = [
  'Paiements toujours à l’échéance',
  'Paiements réguliers, retards ponctuels',
  'Retards fréquents mais soldés',
  'Incidents de paiement'
];

const attestationBonPayeur: EngineDefinition = {
  ...base,
  key: 'attestation-bon-payeur',
  label: 'Attestation de bon payeur',
  description:
    'Atteste, à destination d’un futur bailleur ou d’un organisme, la manière dont le locataire règle ses loyers. L’appréciation est saisie par l’agent : aucun calcul automatique n’est fait à partir des paiements.',
  keywords: [
    'bon payeur',
    'solvabilité',
    'solvabilite',
    'référence locataire',
    'reference locataire',
    'quitus',
    'attestation',
    'paiement des loyers',
    'locataire'
  ],
  steps: [
    leaseStep(true, false),
    tenantClientStep(false),
    formStep('attestation', 'Attestation', [
      field('periodeDebut', 'Début de la période examinée', 'date', { required: true, prefill: 'lease.startDate' }),
      field('periodeFin', 'Fin de la période examinée', 'date', { required: true, prefill: 'today' }),
      field('appreciation', 'Appréciation du paiement', 'select', {
        required: true,
        options: options(APPRECIATIONS),
        default: APPRECIATIONS[1],
        helpText: 'Appréciation de l’agent, à renseigner d’après le suivi réel des paiements.'
      }),
      field('nbRetards', 'Nombre de retards sur la période', 'number'),
      field('aucunImpaye', 'Aucun impayé à la date de l’attestation', 'checkbox', { default: true }),
      field('destinataire', 'Destinataire', 'select', { options: options(DESTINATAIRES), allowOther: true }),
      field('commentaire', 'Commentaire libre', 'textarea')
    ])
  ],
  template: {
    title: 'Attestation de bon payeur',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySection(),
      section('Locataire', [
        kv([
          row('Nom et prénoms', 'lease.renterName'),
          {
            label: 'Nom et prénoms',
            value: '{{tenantClient.fullName}}',
            showIf: allOf(empty('lease.renterName'), filled('tenantClient.fullName'))
          },
          row('Téléphone', 'lease.renterPhone'),
          row('Adresse', 'lease.renterAddress')
        ])
      ]),
      section('Attestation', [
        ...renterBlocks(
          'L’agence {{agency.name}} atteste que %R est titulaire du bail n° {{lease.number}}, conclu à compter du {{lease.startDate | date}}.'
        ),
        p('Période examinée : du {{values.periodeDebut | date}} au {{values.periodeFin | date}}.'),
        p('Appréciation de l’agence sur le paiement des loyers : {{values.appreciation}}.'),
        p('Nombre de retards constatés sur la période : {{values.nbRetards}}.', filled('values.nbRetards')),
        p(
          'À la date de la présente attestation, l’agence n’a connaissance d’aucun impayé sur ce bail d’après ses écritures.',
          filled('values.aucunImpaye')
        ),
        p('{{values.commentaire}}', filled('values.commentaire')),
        p(
          'La présente attestation est délivrée à la demande de l’intéressé(e), pour être remise à : {{values.destinataire}}, pour servir et valoir ce que de droit.',
          filled('values.destinataire')
        ),
        p(
          'La présente attestation est délivrée à la demande de l’intéressé(e), pour servir et valoir ce que de droit.',
          empty('values.destinataire')
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

const attestationDomicile: EngineDefinition = {
  ...base,
  key: 'attestation-domicile',
  label: 'Attestation de domicile',
  description:
    'Atteste que la personne désignée est domiciliée à l’adresse du bien loué, sur la base de la source de vérification indiquée (bail, quittances, visite…). Elle ne remplace pas un certificat de résidence délivré par une autorité.',
  keywords: [
    'attestation',
    'domicile',
    'attestation de domicile',
    'résidence',
    'residence',
    'justificatif de domicile',
    'adresse',
    'locataire'
  ],
  steps: [
    propertyStep(true),
    leaseStep(false, true),
    contactStep(true, 'Occupant'),
    formStep('attestation', 'Attestation', [
      field('occupantDepuis', 'Occupant depuis le', 'date', { required: true, prefill: 'lease.startDate' }),
      field('motifDomicile', 'Usage de l’attestation', 'select', { required: true, options: options(USAGES) }),
      field('modeVerification', 'Source de la vérification', 'select', {
        required: true,
        options: options([
          'Contrat de bail en cours',
          'Quittances de loyer',
          'Visite constatée par l’agence',
          'Facture d’eau/électricité',
          'Déclaration de l’occupant'
        ]),
        default: 'Contrat de bail en cours'
      }),
      field('nomEtablissementDestinataire', 'Destinataire (organisme)', 'text'),
      field('validiteMois', 'Validité souhaitée (mois)', 'number', { default: 3 }),
      field('mentionLoyerAJour', 'Mentionner que le loyer est à jour', 'checkbox', {
        helpText: 'À cocher uniquement si la situation a été vérifiée par l’agence.'
      })
    ])
  ],
  template: {
    title: 'Attestation de domicile',
    subtitle: '{{contact.fullName}}',
    sections: [
      agencySection(),
      personSection('Occupant', 'contact'),
      propertySection('Adresse du bien'),
      section('Attestation', [
        p(
          'L’agence {{agency.name}} atteste que {{contact.fullName}} est domicilié(e) au bien situé {{property.address | default:à l’adresse désignée ci-dessus}}, qu’il ou elle occupe depuis le {{values.occupantDepuis | date}}.'
        ),
        p('Bail n° {{lease.number}}.', filled('lease.number')),
        p(
          'Cette attestation est établie sur la base de la source de vérification suivante : {{values.modeVerification}}.'
        ),
        p(
          'Selon les écritures de l’agence, le loyer est à jour à la date de la présente attestation.',
          filled('values.mentionLoyerAJour')
        ),
        p(
          'Elle est délivrée à la demande de l’intéressé(e), pour servir et valoir ce que de droit, notamment : {{values.motifDomicile}}.'
        ),
        p('Destinataire : {{values.nomEtablissementDestinataire}}.', filled('values.nomEtablissementDestinataire')),
        p(
          'La présente attestation est valable {{values.validiteMois}} mois à compter de sa date d’établissement.',
          filled('values.validiteMois')
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

const attestationLoyer: EngineDefinition = {
  ...base,
  key: 'attestation-loyer',
  label: 'Attestation de loyer',
  description:
    'Confirme le montant du loyer, des charges et la période de location d’un locataire, d’après les données du bail. Elle ne remplace pas la quittance de loyer.',
  keywords: ['attestation loyer', 'attestation de loyer', 'loyer', 'montant', 'justificatif', 'charges', 'locataire'],
  steps: [
    leaseStep(true, false),
    propertyStep(false),
    tenantClientStep(false),
    formStep('attestation', 'Attestation', [
      field('periode', 'Période attestée', 'select', {
        required: true,
        options: options(['Loyer en cours', 'Année civile', 'Mois précis', 'Depuis l’entrée dans les lieux']),
        default: 'Loyer en cours'
      }),
      field('periodeDebut', 'Début de période', 'date', {
        showIf: { field: 'periode', equals: 'Mois précis' }
      }),
      field('periodeFin', 'Fin de période', 'date', { showIf: { field: 'periode', equals: 'Mois précis' } }),
      field('mentionnerCharges', 'Détailler les charges', 'checkbox', { default: true }),
      field('mentionnerDepot', 'Mentionner le dépôt de garantie versé', 'checkbox'),
      field('usage', 'Usage de l’attestation', 'select', { required: true, options: options(USAGES) }),
      field('mentionnerPaiementAJour', 'Indiquer que les loyers sont à jour', 'checkbox', {
        helpText: 'À cocher uniquement si la situation a été vérifiée par l’agence.'
      })
    ])
  ],
  template: {
    title: 'Attestation de loyer',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySection('Gestionnaire du bien'),
      section('Bailleur', [kv([row('Nom', 'lease.ownerName'), row('Téléphone', 'lease.ownerPhone')])]),
      section('Locataire', [
        kv([
          row('Nom et prénoms', 'lease.renterName'),
          {
            label: 'Nom et prénoms',
            value: '{{tenantClient.fullName}}',
            showIf: allOf(empty('lease.renterName'), filled('tenantClient.fullName'))
          },
          row('Téléphone', 'lease.renterPhone')
        ])
      ]),
      propertySection('Adresse du bien'),
      section('Attestation', [
        ...renterBlocks(
          'L’agence {{agency.name}} atteste que %R occupe le bien désigné ci-dessus en vertu du bail n° {{lease.number}}, entré en vigueur le {{lease.startDate | date}}.'
        ),
        p('Période attestée : {{values.periode}}.', {
          not: equals('values.periode', 'Mois précis')
        }),
        p(
          'Période attestée : du {{values.periodeDebut | date}} au {{values.periodeFin | date}}.',
          allOf(equals('values.periode', 'Mois précis'), filled('values.periodeDebut'), filled('values.periodeFin'))
        ),
        p('Le loyer mensuel est fixé à {{lease.rentAmount | money}}.', filled('lease.rentAmount')),
        p(
          'Les charges mensuelles s’élèvent à {{lease.serviceChargeAmount | money}}.',
          allOf(filled('values.mentionnerCharges'), filled('lease.serviceChargeAmount'))
        ),
        p(
          'Un dépôt de garantie de {{lease.securityDepositAmount | money}} est prévu au bail.',
          allOf(filled('values.mentionnerDepot'), filled('lease.securityDepositAmount'))
        ),
        p(
          'Selon les écritures de l’agence, les loyers sont à jour à la date de la présente attestation.',
          filled('values.mentionnerPaiementAJour')
        ),
        p('La présente attestation ne tient pas lieu de quittance de loyer.'),
        p(
          'Elle est délivrée à la demande de l’intéressé(e), pour servir et valoir ce que de droit, notamment : {{values.usage}}.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

const KEY_OPERATIONS = [
  'Remise au locataire (entrée)',
  'Restitution par le locataire (sortie)',
  'Restitution au propriétaire',
  'Remise à un prestataire',
  'Remise à l’acquéreur',
  'Dépôt à l’agence'
];

const attestationRemiseCles: EngineDefinition = {
  ...base,
  key: 'attestation-remise-cles',
  label: 'Attestation de remise de clés',
  description:
    'Acte constatant la remise ou la restitution des clés et accès d’un bien, avec la liste des clés et le nombre de jeux, signé par les deux parties.',
  keywords: [
    'clés',
    'cles',
    'remise des clés',
    'remise des cles',
    'restitution',
    'badge',
    'télécommande',
    'telecommande',
    'décharge',
    'decharge'
  ],
  steps: [
    propertyStep(true),
    leaseStep(false, true),
    contactStep(true, 'Personne concernée'),
    formStep('cles', 'Remise des clés', [
      field('sens', 'Nature de l’opération', 'select', {
        required: true,
        options: options(KEY_OPERATIONS),
        default: KEY_OPERATIONS[0]
      }),
      field('dateRemise', 'Date de remise', 'date', { required: true, prefill: 'today' }),
      field('heureRemise', 'Heure', 'text', { placeholder: '09h30' }),
      field('clesRemises', 'Clés et accès remis', 'multiselect', {
        required: true,
        allowOther: true,
        options: options([
          'Porte principale',
          'Porte secondaire / service',
          'Portail / clôture',
          'Boîte aux lettres',
          'Garage / parking',
          'Badge / télécommande',
          'Cave / local annexe',
          'Interphone / digicode',
          'Local compteur'
        ])
      }),
      field('nbJeux', 'Nombre de jeux de clés', 'number', { required: true, default: 1 }),
      field('nonDuplication', 'Interdiction de duplication rappelée', 'checkbox', { default: true }),
      field('observations', 'Observations', 'textarea')
    ])
  ],
  template: {
    title: 'Attestation de remise de clés',
    subtitle: '{{values.sens}}',
    sections: [
      agencySection(),
      personSection('Personne concernée', 'contact'),
      propertySection(),
      leaseSection(),
      section('Remise', [
        kv([
          { label: 'Opération', value: '{{values.sens}}' },
          { label: 'Date', value: '{{values.dateRemise | date}}' },
          row('Heure', 'values.heureRemise'),
          row('Clés et accès remis', 'values.clesRemises', 'list'),
          row('Nombre de jeux de clés', 'values.nbJeux')
        ]),
        p(
          'Il est constaté que l’opération ci-dessus a eu lieu à la date indiquée, en présence des parties qui signent la présente attestation.'
        ),
        p(
          'La personne qui reçoit les clés s’engage à ne pas les faire dupliquer sans l’accord écrit du propriétaire ou de l’agence.',
          filled('values.nonDuplication')
        ),
        p('Observations : {{values.observations}}', filled('values.observations')),
        ...placeDate()
      ])
    ],
    signatures: [
      { role: 'La personne concernée', name: '{{contact.fullName}}' },
      { role: 'Pour l’agence', name: '{{agency.name}}' }
    ],
    closing: CLOSING_SOBER
  }
};

const CHANGE_NATURES = [
  'Adresse de l’agence',
  'Téléphone / WhatsApp',
  'Adresse e-mail',
  'Compte bancaire de paiement',
  'Compte mobile money',
  'Agent référent',
  'Horaires d’ouverture',
  'Nouveau gestionnaire / mandataire',
  'Changement de dénomination'
];

const courrierInformationChangement: EngineDefinition = {
  ...base,
  key: 'courrier-information-changement',
  label: 'Courrier d’information (changement de coordonnées, de compte ou d’agent)',
  description:
    'Informe un locataire ou un propriétaire d’un changement de coordonnées, de compte de paiement ou de gestionnaire, avec la date d’effet, une période de transition et un avertissement contre la fraude.',
  keywords: [
    'information',
    'changement',
    'rib',
    'coordonnées',
    'coordonnees',
    'agent',
    'compte',
    'notification',
    'nouveau compte',
    'changement d’adresse'
  ],
  steps: [
    contactStep(false, 'Destinataire (contact)'),
    leaseStep(false, false),
    ownerStep(false),
    formStep('courrier', 'Courrier', [
      field('natureChangement', 'Nature du changement', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(CHANGE_NATURES)
      }),
      field('dateEffet', 'Date d’effet', 'date', { required: true }),
      field('nouvellesCoordonnees', 'Nouvelles coordonnées / informations', 'textarea', {
        required: true,
        helpText: 'Une information par ligne (nouveau numéro, nouveau compte, nom de l’agent…).'
      }),
      field('anciensMoyensValides', 'Anciens moyens valables jusqu’à une date', 'checkbox'),
      field('dateFinAncien', 'Date de fin des anciens moyens', 'date', {
        showIf: { field: 'anciensMoyensValides', equals: true }
      }),
      field('canal', 'Canal d’envoi', 'select', { options: options(MODES_ENVOI), default: MODES_ENVOI[2] }),
      field('alerteFraude', 'Ajouter un avertissement contre la fraude (confirmer par téléphone)', 'checkbox', {
        default: true
      })
    ])
  ],
  template: {
    title: 'Information : changement de coordonnées',
    subtitle: 'Date d’effet : {{values.dateEffet | date}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [
        kv([
          row('Contact', 'contact.fullName'),
          row('Adresse', 'contact.address'),
          row('Propriétaire', 'owner.fullName'),
          row('Locataire', 'lease.renterName', undefined, empty('contact.fullName'))
        ])
      ]),
      section(undefined, [
        ...placeDate(),
        boldP('Objet : information relative à un changement ({{values.natureChangement | list}})'),
        SALUTATION,
        p(
          'Nous vous informons que les éléments suivants évoluent à compter du {{values.dateEffet | date}} : {{values.natureChangement | list}}.'
        ),
        p('Voici les nouvelles informations à utiliser :'),
        p('{{values.nouvellesCoordonnees}}'),
        p(
          'Les anciens moyens restent utilisables jusqu’au {{values.dateFinAncien | date}} ; passé cette date, seules les nouvelles informations seront valables.',
          allOf(filled('values.anciensMoyensValides'), filled('values.dateFinAncien'))
        ),
        p(
          'Une période de transition est prévue, pendant laquelle les anciens moyens restent utilisables ; l’agence vous précisera la date de fin.',
          allOf(filled('values.anciensMoyensValides'), empty('values.dateFinAncien'))
        ),
        p(
          'Par prudence, avant tout changement de compte ou de moyen de paiement, confirmez-le par téléphone auprès de l’agence au {{agency.phone}}, sans vous fier au seul message reçu.',
          allOf(filled('values.alerteFraude'), filled('agency.phone'))
        ),
        p(
          'Par prudence, avant tout changement de compte ou de moyen de paiement, confirmez-le par téléphone auprès de l’agence, sans vous fier au seul message reçu.',
          allOf(filled('values.alerteFraude'), empty('agency.phone'))
        ),
        p('Ce courrier vous est adressé par : {{values.canal}}.', filled('values.canal')),
        p('Pour toute question, vous pouvez nous joindre au {{agency.phone}}.', filled('agency.phone')),
        p(
          'Nous vous remercions de votre confiance et vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.'
        )
      ])
    ],
    signatures: [agencySignature],
    closing: CLOSING_SOBER
  }
};

const MARITAL_STATUSES = ['Célibataire', 'Marié(e)', 'Concubinage', 'Divorcé(e)', 'Veuf(ve)'];
const PROFESSIONAL_STATUSES = [
  'Salarié du privé',
  'Fonctionnaire',
  'Indépendant / commerçant',
  'Chef d’entreprise',
  'Retraité',
  'Étudiant',
  'Sans emploi',
  'Expatrié / diplomate'
];
const SEARCH_REASONS = [
  'Rapprochement du travail',
  'Besoin d’espace',
  'Premier logement',
  'Mutation professionnelle',
  'Fin de bail actuel',
  'Conflit avec le bailleur',
  'Arrivée de l’étranger'
];

const ficheRenseignementsLocataire: EngineDefinition = {
  ...base,
  key: 'fiche-renseignements-locataire',
  label: 'Fiche de renseignements locataire',
  description:
    'Formulaire de renseignements complété à la candidature : identité, situation familiale et professionnelle, ressources, garant et personne à contacter. Les informations sont déclaratives.',
  keywords: [
    'fiche de renseignements',
    'candidat locataire',
    'dossier locataire',
    'garant',
    'profil',
    'candidature',
    'renseignements'
  ],
  steps: [
    contactStep(false, 'Candidat (contact)'),
    propertyStep(false),
    formStep('fiche', 'Renseignements', [
      field('situationFamiliale', 'Situation familiale', 'select', {
        required: true,
        options: options(MARITAL_STATUSES)
      }),
      field('nbPersonnesLogement', 'Nombre de personnes au logement', 'number', { required: true }),
      field('situationProfessionnelle', 'Situation professionnelle', 'select', {
        required: true,
        options: options(PROFESSIONAL_STATUSES)
      }),
      field('employeur', 'Employeur / activité', 'text'),
      field('revenuMensuel', 'Revenu mensuel net', 'money', { required: true }),
      field('personneAContacter', 'Personne à contacter en urgence', 'text'),
      field('telephoneUrgence', 'Téléphone de la personne à contacter', 'phone'),
      field('garantNom', 'Nom du garant', 'text'),
      field('garantRevenu', 'Revenu du garant', 'money'),
      field('motifChangement', 'Motif de recherche', 'select', { options: options(SEARCH_REASONS) }),
      field('animaux', 'Animaux domestiques', 'checkbox', { default: false }),
      field('vehicule', 'Véhicule (stationnement)', 'checkbox', { default: false }),
      field('piecesFournies', 'Pièces fournies', 'textarea', { helpText: 'Une pièce par ligne.' })
    ])
  ],
  template: {
    title: 'Fiche de renseignements locataire',
    sections: [
      agencySection('Agence'),
      personSection('Identité du candidat', 'contact'),
      propertySection('Bien visé'),
      section('Situation familiale', [
        kv([
          row('Situation familiale', 'values.situationFamiliale'),
          row('Nombre de personnes au logement', 'values.nbPersonnesLogement')
        ])
      ]),
      section('Situation professionnelle et ressources', [
        kv([
          row('Situation professionnelle', 'values.situationProfessionnelle'),
          row('Employeur / activité', 'values.employeur'),
          row('Revenu mensuel net', 'values.revenuMensuel', 'money')
        ])
      ]),
      section('Garant', [
        kv([row('Nom du garant', 'values.garantNom'), row('Revenu du garant', 'values.garantRevenu', 'money')])
      ]),
      section('Personne à contacter', [
        kv([row('Nom', 'values.personneAContacter'), row('Téléphone', 'values.telephoneUrgence')])
      ]),
      section('Autres informations', [
        kv([
          row('Motif de recherche', 'values.motifChangement'),
          ...yesNoRows('Animaux domestiques', 'values.animaux'),
          ...yesNoRows('Véhicule (stationnement)', 'values.vehicule')
        ])
      ]),
      section(
        'Pièces fournies',
        [p('{{values.piecesFournies}}', filled('values.piecesFournies'))],
        filled('values.piecesFournies')
      ),
      section('Déclaration', [
        p(
          'Le candidat certifie que les renseignements ci-dessus sont exacts et complets. Il reconnaît que toute information inexacte peut entraîner le rejet de son dossier.'
        ),
        p(
          'Les informations recueillies servent uniquement à l’étude du dossier de location ; elles sont conservées pendant la durée nécessaire à cette étude, conformément à la réglementation en vigueur. Le candidat dispose d’un droit d’accès, de rectification et d’opposition auprès de l’agence.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [
      { role: 'Le candidat', name: '{{contact.fullName}}', showIf: filled('contact.fullName') },
      { role: 'Le candidat', showIf: empty('contact.fullName') },
      agencySignature
    ],
    closing: CLOSING_SOBER
  }
};

const p1Definitions: EngineDefinition[] = [
  attestationBonPayeur,
  attestationDomicile,
  attestationLoyer,
  attestationRemiseCles,
  courrierInformationChangement,
  ficheRenseignementsLocataire
];
// ---------------------------------------------------------------------------
// P2 (1/2)
// ---------------------------------------------------------------------------

const accuseReception: EngineDefinition = {
  ...base,
  key: 'accuse-reception',
  label: 'Accusé de réception',
  description:
    'Reçu daté constatant la réception d’un courrier, de documents, de clés ou d’un colis, avec la désignation précise, le nom du récepteur et d’éventuelles réserves. Il ne vaut pas quittance de paiement.',
  keywords: [
    'accusé de réception',
    'accuse de reception',
    'reçu',
    'recu',
    'décharge',
    'decharge',
    'réception',
    'reception'
  ],
  steps: [
    contactStep(true, 'Expéditeur (contact)'),
    leaseStep(false, false),
    formStep('reception', 'Réception', [
      field('objetRecu', 'Ce qui est reçu', 'select', {
        required: true,
        options: options([
          'Courrier',
          'Documents',
          'Clés',
          'Dossier complet',
          'Préavis / congé',
          'Mise en demeure',
          'Colis / matériel'
        ])
      }),
      field('detailRecu', 'Désignation précise', 'textarea', { required: true, helpText: 'Une pièce par ligne.' }),
      field('dateReception', 'Date de réception', 'date', { required: true, prefill: 'today' }),
      field('heureReception', 'Heure', 'text', { placeholder: '09h30' }),
      field('recuPar', 'Reçu par (nom)', 'text', { required: true, prefill: 'actor.fullName' }),
      field('sousReserve', 'Reçu sous réserve de vérification', 'checkbox')
    ])
  ],
  template: {
    title: 'Accusé de réception',
    subtitle: '{{values.objetRecu}}',
    sections: [
      agencySection('Destinataire'),
      personSection('Expéditeur', 'contact'),
      leaseSection('Bail concerné'),
      section('Réception', [
        p('L’agence {{agency.name}} accuse réception, de la part de {{contact.fullName}}, de : {{values.objetRecu}}.'),
        p('Désignation :'),
        p('{{values.detailRecu}}'),
        p('Reçu le {{values.dateReception | date}} à {{values.heureReception}}.', filled('values.heureReception')),
        p('Reçu le {{values.dateReception | date}}.', empty('values.heureReception')),
        p('Nom du récepteur : {{values.recuPar}}.'),
        p(
          'Cette réception est donnée sous réserve de vérification ultérieure du contenu.',
          filled('values.sousReserve')
        ),
        p('Le présent accusé de réception atteste uniquement de la réception ; il ne vaut pas quittance de paiement.'),
        ...placeDate()
      ])
    ],
    signatures: sig('Le récepteur', 'values.recuPar'),
    closing: CLOSING_SOBER
  }
};

const MANDATE_TYPES = [
  'Gestion locative',
  'Vente',
  'Mise en location',
  'Syndic',
  'Gestion exclusive',
  'Gestion simple'
];

const attestationGestion: EngineDefinition = {
  ...base,
  key: 'attestation-gestion',
  label: 'Attestation de gestion',
  description:
    'L’agence atteste gérer un bien pour le compte du propriétaire en vertu d’un mandat dont elle reprend la date et l’échéance saisies. Elle ne prouve pas la propriété du bien.',
  keywords: [
    'attestation de gestion',
    'mandat',
    'gestionnaire',
    'propriétaire',
    'proprietaire',
    'agence',
    'gestion locative'
  ],
  steps: [
    propertyStep(true),
    ownerStep(true),
    formStep('gestion', 'Gestion', [
      field('typeMandat', 'Type de mandat', 'select', {
        required: true,
        options: options(MANDATE_TYPES),
        default: MANDATE_TYPES[0]
      }),
      field('dateMandat', 'Date du mandat', 'date', { required: true }),
      field('echeanceMandat', 'Échéance du mandat', 'date'),
      field('numeroAgrement', 'Numéro d’agrément de l’agence (si disponible)', 'text'),
      field('inclurePouvoirs', 'Préciser l’étendue des pouvoirs (encaissement, bail, entretien)', 'checkbox'),
      field('destinataire', 'Destinataire', 'select', { options: options(DESTINATAIRES), allowOther: true }),
      field('objet', 'Objet précis', 'textarea')
    ])
  ],
  template: {
    title: 'Attestation de gestion',
    subtitle: '{{values.typeMandat}}',
    sections: [
      agencySection('L’agence'),
      section(undefined, [p('Numéro d’agrément : {{values.numeroAgrement}}.', filled('values.numeroAgrement'))]),
      personSection('Propriétaire (mandant)', 'owner'),
      propertySection(),
      section('Attestation', [
        p(
          'L’agence {{agency.name}} atteste assurer, pour le compte de {{owner.fullName}}, la mission suivante sur le bien désigné ci-dessus : {{values.typeMandat}}, en vertu d’un mandat en date du {{values.dateMandat | date}}.'
        ),
        p('Le mandat arrive à échéance le {{values.echeanceMandat | date}}.', filled('values.echeanceMandat')),
        p(
          'Selon les termes du mandat, qui seul fait foi, l’agence intervient notamment pour l’encaissement des loyers, la conclusion des baux et le suivi de l’entretien courant du bien.',
          filled('values.inclurePouvoirs')
        ),
        p('Objet : {{values.objet}}', filled('values.objet')),
        p(
          'La présente attestation est délivrée pour être remise à : {{values.destinataire}}. Elle ne constitue pas un titre de propriété.',
          filled('values.destinataire')
        ),
        p('La présente attestation ne constitue pas un titre de propriété.', empty('values.destinataire')),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_LEGAL
  }
};

const KINSHIPS = [
  'Conjoint',
  'Enfant',
  'Parent / ascendant',
  'Frère / soeur',
  'Autre membre de la famille',
  'Ami',
  'Collègue',
  'Étudiant',
  'Aucun lien familial'
];

const attestationHebergement: EngineDefinition = {
  ...base,
  key: 'attestation-hebergement',
  label: 'Attestation d’hébergement',
  description:
    'Déclaration par laquelle l’occupant du bien atteste héberger à titre gratuit une personne à l’adresse indiquée. Elle repose sur les seules déclarations saisies et doit être signée par l’hébergeant.',
  keywords: [
    'hébergement',
    'hebergement',
    'héberger',
    'heberger',
    'attestation',
    'invité',
    'invite',
    'logement gratuit',
    'visa'
  ],
  steps: [
    propertyStep(true),
    leaseStep(false, true),
    contactStep(true, 'Hébergeant'),
    formStep('hebergement', 'Hébergement', [
      field('hebergeNom', 'Nom et prénoms de la personne hébergée', 'text', { required: true }),
      field('hebergeNaissance', 'Date de naissance de l’hébergé', 'date'),
      field('hebergeLieuNaissance', 'Lieu de naissance', 'text'),
      field('hebergeNationalite', 'Nationalité', 'text'),
      field('hebergePieceIdentite', 'Pièce d’identité de l’hébergé (type et numéro)', 'text'),
      field('lienParente', 'Lien avec l’hébergeant', 'select', { required: true, options: options(KINSHIPS) }),
      field('debutHebergement', 'Début de l’hébergement', 'date', { required: true }),
      field('finHebergement', 'Fin prévue', 'date'),
      field('motif', 'Motif de l’hébergement', 'select', {
        options: options([
          'Études',
          'Travail / stage',
          'Séjour temporaire',
          'Dossier de visa',
          'Démarche administrative',
          'Soins médicaux'
        ])
      }),
      field('accordBailleur', 'Accord du bailleur obtenu (si l’hébergeant est locataire)', 'checkbox')
    ])
  ],
  template: {
    title: 'Attestation d’hébergement',
    subtitle: 'Hébergeant : {{contact.fullName}}',
    sections: [
      personSection('Hébergeant', 'contact'),
      propertySection('Adresse du logement'),
      section('Personne hébergée', [
        kv([
          { label: 'Nom et prénoms', value: '{{values.hebergeNom}}' },
          row('Date de naissance', 'values.hebergeNaissance', 'date'),
          row('Lieu de naissance', 'values.hebergeLieuNaissance'),
          row('Nationalité', 'values.hebergeNationalite'),
          row('Pièce d’identité', 'values.hebergePieceIdentite'),
          row('Lien avec l’hébergeant', 'values.lienParente')
        ])
      ]),
      section('Déclaration', [
        p(
          'Je soussigné(e) {{contact.fullName}}, demeurant {{property.address | default:à l’adresse du logement désigné ci-dessus}}, déclare héberger à titre gratuit, à cette adresse, {{values.hebergeNom}}, à compter du {{values.debutHebergement | date}}.'
        ),
        p('L’hébergement est prévu jusqu’au {{values.finHebergement | date}}.', filled('values.finHebergement')),
        p('L’hébergement est prévu pour une durée indéterminée.', empty('values.finHebergement')),
        p('Motif de l’hébergement : {{values.motif}}.', filled('values.motif')),
        p('Bail n° {{lease.number}}.', filled('lease.number')),
        p('Je déclare avoir obtenu l’accord du bailleur pour cet hébergement.', filled('values.accordBailleur')),
        p(
          'J’atteste sur l’honneur l’exactitude de ces informations. Je suis informé(e) que toute fausse déclaration m’expose aux sanctions prévues par la réglementation en vigueur.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ role: 'L’hébergeant (« lu et approuvé »)', name: '{{contact.fullName}}' }],
    closing: CLOSING_LEGAL
  }
};

const MANDATE_NATURES = ['Vente', 'Location', 'Gestion locative', 'Recherche de bien', 'Syndic'];
const EXCLUSIVITIES = ['Exclusif', 'Simple', 'Semi-exclusif'];

const attestationMandat: EngineDefinition = {
  ...base,
  key: 'attestation-mandat',
  label: 'Attestation de mandat en cours',
  description:
    'Confirme à un tiers qu’un mandat de vente, de location ou de gestion a été confié à l’agence, avec sa nature, son exclusivité, sa date et son échéance saisies. Elle ne vaut pas titre de propriété.',
  keywords: ['mandat', 'attestation', 'attestation de mandat', 'exclusif', 'vente', 'location', 'mandat de vente'],
  steps: [
    propertyStep(true),
    ownerStep(true),
    formStep('mandat', 'Mandat', [
      field('typeMandat', 'Nature du mandat', 'select', {
        required: true,
        options: options(MANDATE_NATURES),
        default: MANDATE_NATURES[0]
      }),
      field('exclusivite', 'Exclusivité', 'select', {
        required: true,
        options: options(EXCLUSIVITIES),
        default: EXCLUSIVITIES[1]
      }),
      field('dateSignature', 'Date de signature', 'date', { required: true }),
      field('dateEcheance', 'Échéance', 'date'),
      field('prixMandat', 'Prix / loyer confié au mandat', 'money'),
      field('numeroMandat', 'Numéro de mandat', 'text'),
      field('tiersDestinataire', 'Tiers destinataire', 'text')
    ])
  ],
  template: {
    title: 'Attestation de mandat en cours',
    subtitle: '{{values.typeMandat}} ({{values.exclusivite}})',
    sections: [
      agencySection('Mandataire (l’agence)'),
      personSection('Mandant', 'owner'),
      propertySection(),
      section('Attestation', [
        p(
          'L’agence {{agency.name}} atteste avoir reçu de {{owner.fullName}} un mandat de nature « {{values.typeMandat}} » ({{values.exclusivite}}) portant sur le bien désigné ci-dessus, signé le {{values.dateSignature | date}}.'
        ),
        p('Référence du mandat : {{values.numeroMandat}}.', filled('values.numeroMandat')),
        p('Le mandat arrive à échéance le {{values.dateEcheance | date}}.', filled('values.dateEcheance')),
        p('Prix ou loyer confié au mandat : {{values.prixMandat | money}}.', filled('values.prixMandat')),
        p(
          'La présente attestation est remise à : {{values.tiersDestinataire}}. Elle n’emporte aucune délégation de pouvoirs au profit de son destinataire et ne constitue pas un titre de propriété.',
          filled('values.tiersDestinataire')
        ),
        p(
          'La présente attestation n’emporte aucune délégation de pouvoirs au profit de son destinataire et ne constitue pas un titre de propriété.',
          empty('values.tiersDestinataire')
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_LEGAL
  }
};

const NON_RENTAL_SITUATIONS = [
  'Vacant, libre de toute occupation',
  'Occupé par le propriétaire',
  'Jamais mis en location',
  'En travaux',
  'Mis en vente'
];

const attestationNonLocation: EngineDefinition = {
  ...base,
  key: 'attestation-non-location',
  label: 'Attestation de non-location / bien libre',
  description:
    'Atteste, à la date du constat saisi, qu’un bien est libre de toute occupation ou n’est pas loué, en précisant le moyen de constat utilisé. Elle ne vaut qu’à la date indiquée.',
  keywords: [
    'non location',
    'non-location',
    'bien libre',
    'vacant',
    'libre de toute occupation',
    'attestation',
    'inoccupé',
    'inoccupe'
  ],
  steps: [
    propertyStep(true),
    ownerStep(true),
    formStep('constat', 'Constat', [
      field('dateConstat', 'Date du constat', 'date', { required: true, prefill: 'today' }),
      field('situation', 'Situation du bien', 'select', {
        required: true,
        options: options(NON_RENTAL_SITUATIONS),
        default: NON_RENTAL_SITUATIONS[0]
      }),
      field('moyenConstat', 'Moyen de constat', 'select', {
        required: true,
        options: options(['Visite par l’agence', 'Déclaration du propriétaire', 'Constat de commissaire de justice']),
        default: 'Visite par l’agence'
      }),
      field('usageAttestation', 'Usage', 'select', {
        options: options([
          'Vente du bien',
          'Dossier de crédit',
          'Assurance',
          'Démarche fiscale',
          'Donation / succession',
          'Nouveau bail'
        ])
      }),
      field('cleRemise', 'Clés détenues par l’agence', 'checkbox')
    ])
  ],
  template: {
    title: 'Attestation de non-location',
    subtitle: 'Situation constatée le {{values.dateConstat | date}}',
    sections: [
      agencySection(),
      personSection('Propriétaire', 'owner'),
      propertySection(),
      section('Attestation', [
        p(
          'L’agence {{agency.name}} atteste que, à la date du {{values.dateConstat | date}}, le bien désigné ci-dessus appartenant à {{owner.fullName}} se trouve dans la situation suivante : {{values.situation}}.'
        ),
        p('Moyen de constat : {{values.moyenConstat}}.'),
        p('Les clés du bien sont détenues par l’agence à cette date.', filled('values.cleRemise')),
        p('Cette attestation ne vaut qu’à la date du constat ; elle n’emporte aucune garantie pour l’avenir.'),
        p(
          'Elle est délivrée à la demande de l’intéressé(e), pour servir et valoir ce que de droit, notamment : {{values.usageAttestation}}.',
          filled('values.usageAttestation')
        ),
        p(
          'Elle est délivrée à la demande de l’intéressé(e), pour servir et valoir ce que de droit.',
          empty('values.usageAttestation')
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

const PAYMENT_MEANS = [
  'Prélèvement bancaire',
  'Virement permanent',
  'Mobile money (Orange, MTN, Moov, Wave)',
  'Carte bancaire',
  'Chèque'
];
const AUTHORIZED_AMOUNTS = ['Loyer et charges', 'Loyer seul', 'Montant plafonné'];

const autorisationPrelevement: EngineDefinition = {
  ...base,
  key: 'autorisation-prelevement',
  label: 'Autorisation de prélèvement / domiciliation du loyer',
  description:
    'Autorisation donnée par le locataire à l’agence de prélever ou de recevoir un paiement récurrent du loyer sur le compte ou le numéro indiqué, avec montant, jour du mois, durée et droit de révocation.',
  keywords: [
    'prélèvement',
    'prelevement',
    'domiciliation',
    'mandat de prélèvement',
    'virement permanent',
    'mobile money',
    'paiement du loyer'
  ],
  steps: [
    leaseStep(true, false),
    contactStep(false, 'Titulaire (contact)'),
    formStep('autorisation', 'Autorisation', [
      field('moyen', 'Moyen de paiement', 'select', {
        required: true,
        options: options(PAYMENT_MEANS),
        default: PAYMENT_MEANS[0]
      }),
      field('banque', 'Banque / opérateur', 'text', { required: true }),
      field('titulaireCompte', 'Titulaire du compte', 'text', { prefill: 'lease.renterName' }),
      field('numeroCompte', 'Numéro de compte (IBAN / RIB / numéro mobile)', 'text', { required: true }),
      field('jourPrelevement', 'Jour du mois', 'number', { required: true, default: 5 }),
      field('montant', 'Montant autorisé', 'select', {
        required: true,
        options: options(AUTHORIZED_AMOUNTS),
        default: AUTHORIZED_AMOUNTS[0]
      }),
      field('plafond', 'Plafond', 'money', { showIf: { field: 'montant', equals: 'Montant plafonné' } }),
      field('dateDebut', 'Début', 'date', { required: true }),
      field('dateFin', 'Fin', 'date'),
      field('revocable', 'Révocable à tout moment par écrit', 'checkbox', { default: true })
    ])
  ],
  template: {
    title: 'Autorisation de prélèvement du loyer',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySection('Bénéficiaire (l’agence)'),
      section('Titulaire du compte', [
        kv([
          row('Nom et prénoms', 'values.titulaireCompte'),
          {
            label: 'Nom et prénoms',
            value: '{{lease.renterName}}',
            showIf: allOf(empty('values.titulaireCompte'), filled('lease.renterName'))
          },
          row('Téléphone', 'contact.phone'),
          row('E-mail', 'contact.email')
        ])
      ]),
      section('Compte concerné', [
        kv([
          { label: 'Moyen de paiement', value: '{{values.moyen}}' },
          { label: 'Banque / opérateur', value: '{{values.banque}}' },
          { label: 'Numéro de compte', value: '{{values.numeroCompte}}' }
        ])
      ]),
      section('Autorisation', [
        p(
          'Le titulaire du compte désigné ci-dessus autorise l’agence {{agency.name}} à recevoir, par le moyen indiqué, le paiement des sommes dues au titre du bail n° {{lease.number}}.'
        ),
        p('Montant autorisé : {{values.montant}}.', {
          not: equals('values.montant', 'Montant plafonné')
        }),
        p(
          'Montant autorisé : dans la limite d’un plafond de {{values.plafond | money}} par échéance.',
          allOf(equals('values.montant', 'Montant plafonné'), filled('values.plafond'))
        ),
        p('Périodicité : mensuelle, le {{values.jourPrelevement}} de chaque mois.'),
        p('Cette autorisation prend effet le {{values.dateDebut | date}}.', empty('values.dateFin')),
        p(
          'Cette autorisation prend effet le {{values.dateDebut | date}} et prend fin le {{values.dateFin | date}}.',
          filled('values.dateFin')
        ),
        p('Elle est révocable à tout moment par écrit adressé à l’agence.', filled('values.revocable')),
        p(
          'La révocation de cette autorisation s’effectue dans les conditions convenues avec l’agence.',
          empty('values.revocable')
        ),
        p(
          'Les données de compte communiquées ne sont utilisées que pour l’exécution de ce paiement, conformément à la réglementation en vigueur sur la protection des données personnelles.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [...sig('Le titulaire du compte', 'values.titulaireCompte'), agencySignature],
    closing: CLOSING_LEGAL
  }
};

const VISIT_MOTIVES = [
  'Contrôle de l’état du bien',
  'Relevé de compteurs',
  'Travaux / intervention technique',
  'Expertise (assurance, sinistre)',
  'Visite pour relocation',
  'Visite pour vente',
  'État des lieux',
  'Diagnostics',
  'Constat de manquement'
];
const NOTICE_DELAYS = ['24 heures', '48 heures', '72 heures', '7 jours', '15 jours'];

const avisPassageVisite: EngineDefinition = {
  ...base,
  key: 'avis-passage-visite',
  label: 'Avis de passage / de visite',
  description:
    'Prévient un locataire d’une visite ou d’un passage (contrôle, relevé de compteurs, travaux, visite pour relocation ou vente) avec la date, la plage horaire, les personnes présentes et la possibilité de reporter.',
  keywords: [
    'avis de passage',
    'visite',
    'préavis de visite',
    'preavis de visite',
    'accès au logement',
    'acces au logement',
    'contrôle',
    'controle'
  ],
  steps: [
    leaseStep(true, false),
    propertyStep(false),
    tenantClientStep(false),
    formStep('visite', 'Visite', [
      field('motifVisite', 'Motif de la visite', 'select', { required: true, options: options(VISIT_MOTIVES) }),
      field('dateVisite', 'Date de la visite', 'date', { required: true }),
      field('plageHoraire', 'Plage horaire', 'text', { required: true, placeholder: 'de 9h à 12h' }),
      field('visiteurs', 'Personnes présentes', 'text'),
      field('presenceLocataireRequise', 'Présence du locataire souhaitée', 'checkbox'),
      field('delaiPrevenance', 'Délai de prévenance', 'select', {
        options: options(NOTICE_DELAYS),
        default: NOTICE_DELAYS[1]
      }),
      field('contactReport', 'Contact pour reporter', 'text')
    ])
  ],
  template: {
    title: 'Avis de passage / de visite',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [
        kv([
          row('Locataire', 'lease.renterName'),
          {
            label: 'Locataire',
            value: '{{tenantClient.fullName}}',
            showIf: allOf(empty('lease.renterName'), filled('tenantClient.fullName'))
          },
          row('Bien', 'property.address')
        ])
      ]),
      section(undefined, [
        ...placeDate(),
        boldP('Objet : avis de passage ({{values.motifVisite}})'),
        SALUTATION,
        p(
          'Nous vous informons qu’une visite du logement aura lieu le {{values.dateVisite | date}}, {{values.plageHoraire}}, pour le motif suivant : {{values.motifVisite}}.'
        ),
        p('Seront présents : {{values.visiteurs}}.', filled('values.visiteurs')),
        p('Votre présence est souhaitée lors de ce passage.', filled('values.presenceLocataireRequise')),
        p(
          'Le présent avis vous est adressé avec un délai de prévenance de {{values.delaiPrevenance}}.',
          filled('values.delaiPrevenance')
        ),
        p(
          'Si cette date ne vous convient pas, merci de contacter {{values.contactReport}} afin de convenir d’une autre date.',
          filled('values.contactReport')
        ),
        p(
          'Si cette date ne vous convient pas, merci de contacter l’agence au {{agency.phone}} afin de convenir d’une autre date.',
          allOf(empty('values.contactReport'), filled('agency.phone'))
        ),
        p(
          'Si cette date ne vous convient pas, merci de contacter l’agence afin de convenir d’une autre date.',
          allOf(empty('values.contactReport'), empty('agency.phone'))
        ),
        p(
          'Nous vous remercions de votre compréhension et vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.'
        )
      ])
    ],
    signatures: [agencySignature],
    closing: CLOSING_SOBER
  }
};

const NATIONALITIES = [
  'Ivoirienne',
  'Guinéenne',
  'Malienne',
  'Burkinabè',
  'Sénégalaise',
  'Française',
  'Libanaise',
  'Autre'
];
const ID_DOCUMENTS = ['CNI', 'Passeport', 'Carte de séjour', 'Carte consulaire', 'Attestation d’identité'];

const certificatResidence: EngineDefinition = {
  ...base,
  key: 'certificat-residence',
  label: 'Certificat de résidence (attestation d’agence)',
  description:
    'Certificat émis par l’agence confirmant la résidence d’un locataire à l’adresse du bien, d’après les informations saisies. Il complète les justificatifs officiels sans les remplacer.',
  keywords: [
    'certificat de résidence',
    'certificat de residence',
    'résidence',
    'residence',
    'locataire',
    'étranger',
    'etranger',
    'titre de séjour'
  ],
  steps: [
    propertyStep(true),
    leaseStep(false, true),
    contactStep(true, 'Résident'),
    formStep('residence', 'Résidence', [
      field('residentDepuis', 'Résident depuis le', 'date', { required: true, prefill: 'lease.startDate' }),
      field('nationalite', 'Nationalité', 'select', { options: options(NATIONALITIES), allowOther: true }),
      field('pieceIdentite', 'Pièce d’identité présentée', 'select', { options: options(ID_DOCUMENTS) }),
      field('numeroPiece', 'Numéro de la pièce', 'text'),
      field('usage', 'Usage', 'select', { required: true, options: options(USAGES) })
    ])
  ],
  template: {
    title: 'Certificat de résidence',
    subtitle: '{{contact.fullName}}',
    sections: [
      agencySection(),
      section('Identité du résident', [
        kv([
          row('Nom et prénoms', 'contact.fullName'),
          row('Nationalité', 'values.nationalite'),
          row('Pièce d’identité présentée', 'values.pieceIdentite'),
          row('Numéro de la pièce', 'values.numeroPiece')
        ])
      ]),
      propertySection('Adresse de résidence'),
      section('Certificat', [
        p(
          'L’agence {{agency.name}} certifie, au vu des informations portées à sa connaissance, que {{contact.fullName}} réside au bien situé {{property.address | default:à l’adresse désignée ci-dessus}}, depuis le {{values.residentDepuis | date}}.'
        ),
        p('Bail n° {{lease.number}}.', filled('lease.number')),
        p(
          'Ce certificat est délivré à la demande de l’intéressé(e), pour servir et valoir ce que de droit, notamment : {{values.usage}}.'
        ),
        p(
          'Il est établi par l’agence à titre de justificatif complémentaire et n’a pas la valeur d’un certificat de résidence délivré par une autorité administrative.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

// ---------------------------------------------------------------------------
// P2 (2/2)
// ---------------------------------------------------------------------------

const PROCESSING_PURPOSES = [
  'Gestion locative',
  'Étude du dossier de location',
  'Facturation et recouvrement',
  'Communication (SMS, e-mail, WhatsApp)',
  'Prospection commerciale',
  'Transmission à des prestataires (artisans, assureurs)',
  'Vérification de solvabilité',
  'Statistiques anonymes'
];
const DATA_CATEGORIES = [
  'Identité',
  'Coordonnées',
  'Données financières',
  'Emploi',
  'Pièce d’identité',
  'Photo',
  'Santé (exceptionnel)'
];
const RETENTION_PERIODS = [
  'Durée du bail + 5 ans',
  'Durée du bail + 10 ans',
  '6 mois (dossier refusé)',
  'Durée légale applicable'
];

const consentementDonneesPersonnelles: EngineDefinition = {
  ...base,
  key: 'consentement-donnees-personnelles',
  label: 'Consentement au traitement des données personnelles',
  description:
    'Recueil du consentement d’un locataire, d’un propriétaire ou d’un candidat au traitement et à la conservation de ses données : finalités, catégories de données, durée de conservation, droits d’accès et de retrait.',
  keywords: [
    'consentement',
    'données personnelles',
    'donnees personnelles',
    'protection des données',
    'protection des donnees',
    'rgpd',
    'artci',
    'vie privée'
  ],
  steps: [
    contactStep(true, 'Personne concernée'),
    formStep('consentement', 'Consentement', [
      field('finalites', 'Finalités', 'multiselect', { required: true, options: options(PROCESSING_PURPOSES) }),
      field('categoriesDonnees', 'Catégories de données', 'multiselect', {
        required: true,
        options: options(DATA_CATEGORIES)
      }),
      field('dureeConservation', 'Durée de conservation', 'select', {
        required: true,
        options: options(RETENTION_PERIODS),
        default: RETENTION_PERIODS[0]
      }),
      field('consentementMarketing', 'Consentement distinct pour la prospection', 'checkbox'),
      field('retraitPossible', 'Droit de retrait rappelé', 'checkbox', { default: true })
    ])
  ],
  template: {
    title: 'Consentement au traitement des données personnelles',
    subtitle: '{{contact.fullName}}',
    sections: [
      agencySection('Responsable du traitement'),
      personSection('Personne concernée', 'contact'),
      section('Informations sur le traitement', [
        kv([
          { label: 'Finalités', value: '{{values.finalites | list}}' },
          { label: 'Données collectées', value: '{{values.categoriesDonnees | list}}' },
          { label: 'Durée de conservation', value: '{{values.dureeConservation}}' }
        ]),
        p(
          'Les destinataires des données sont limités à l’agence et, lorsque la finalité l’exige, aux prestataires correspondant aux finalités choisies ci-dessus.'
        )
      ]),
      section('Consentement', [
        p(
          'Je soussigné(e) {{contact.fullName}} consens librement au traitement de mes données personnelles par l’agence {{agency.name}}, pour les finalités et dans les conditions indiquées ci-dessus.'
        ),
        p(
          'Je consens en outre, de manière distincte, à recevoir des informations commerciales de l’agence.',
          filled('values.consentementMarketing')
        ),
        p(
          'Je dispose d’un droit d’accès, de rectification et d’opposition sur mes données, que j’exerce en m’adressant à l’agence.'
        ),
        p(
          'Je peux retirer mon consentement à tout moment, par écrit, sans effet sur les traitements antérieurs ; ce retrait peut toutefois empêcher la poursuite des démarches qui en dépendent.',
          filled('values.retraitPossible')
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ role: 'La personne concernée (« lu et approuvé »)', name: '{{contact.fullName}}' }, agencySignature],
    closing: CLOSING_LEGAL
  }
};

const DECLARATION_OBJECTS = [
  'Revenus et emploi',
  'Résidence',
  'Absence de dette locative',
  'Absence de condamnation',
  'Propriété d’un bien',
  'Situation familiale',
  'Perte de document',
  'Occupation personnelle (reprise)',
  'Absence de sous-location',
  'Conformité des travaux'
];

const declarationHonneur: EngineDefinition = {
  ...base,
  key: 'declaration-honneur',
  label: 'Déclaration sur l’honneur',
  description:
    'Déclaration écrite et signée par laquelle une personne affirme la véracité des faits qu’elle énonce (revenus, résidence, absence de dette, situation familiale…). Le contenu est entièrement rédigé par le déclarant.',
  keywords: [
    'déclaration sur l’honneur',
    'declaration sur l honneur',
    'sur l’honneur',
    'attestation',
    'engagement',
    'sincérité',
    'sincerite'
  ],
  steps: [
    contactStep(true, 'Déclarant'),
    formStep('declaration', 'Déclaration', [
      field('objetDeclaration', 'Objet de la déclaration', 'select', {
        required: true,
        options: options(DECLARATION_OBJECTS),
        allowOther: true
      }),
      field('contenu', 'Contenu de la déclaration', 'textarea', {
        required: true,
        helpText: 'Énoncez précisément les faits déclarés, tels que le déclarant les affirme.'
      }),
      field('destinataire', 'Destiné à', 'select', { options: options(DESTINATAIRES), allowOther: true }),
      field('pieceJointe', 'Pièces justificatives jointes', 'checkbox'),
      field('lieuSignature', 'Lieu de signature', 'text')
    ])
  ],
  template: {
    title: 'Déclaration sur l’honneur',
    subtitle: '{{values.objetDeclaration}}',
    sections: [
      personSection('Déclarant', 'contact'),
      section('Déclaration', [
        p(
          'Je soussigné(e) {{contact.fullName}}, demeurant {{contact.address}}, déclare sur l’honneur ce qui suit.',
          filled('contact.address')
        ),
        p('Je soussigné(e) {{contact.fullName}}, déclare sur l’honneur ce qui suit.', empty('contact.address')),
        p('Objet : {{values.objetDeclaration}}.'),
        p('{{values.contenu}}'),
        p('Pièces justificatives jointes à la présente déclaration.', filled('values.pieceJointe')),
        p('Cette déclaration est destinée à : {{values.destinataire}}.', filled('values.destinataire')),
        p(
          'Je certifie sur l’honneur l’exactitude des faits ci-dessus. Je suis informé(e) que toute fausse déclaration m’expose aux sanctions prévues par la réglementation en vigueur.'
        ),
        {
          type: 'paragraph',
          align: 'right',
          text: 'Fait à {{values.lieuSignature}}, le {{today | date}}',
          showIf: filled('values.lieuSignature')
        },
        {
          type: 'paragraph',
          align: 'right',
          text: 'Le {{today | date}}',
          showIf: allOf(empty('values.lieuSignature'), empty('agency.city'))
        },
        {
          type: 'paragraph',
          align: 'right',
          text: 'Fait à {{agency.city}}, le {{today | date}}',
          showIf: allOf(empty('values.lieuSignature'), filled('agency.city'))
        }
      ])
    ],
    signatures: [{ role: 'Le déclarant (« lu et approuvé »)', name: '{{contact.fullName}}' }],
    closing: CLOSING_LEGAL
  }
};

const OWNER_STATUSES = [
  'Personne physique',
  'Société',
  'SCI / société civile',
  'Indivision',
  'Succession',
  'Propriétaire résidant à l’étranger',
  'État / collectivité'
];
const TITLE_TYPES = [
  'Titre foncier',
  'Certificat foncier',
  'Arrêté de concession définitive',
  'Acte de vente',
  'Attestation villageoise'
];
const PAYOUT_MODES = ['Virement bancaire', 'Mobile money', 'Chèque', 'Espèces à l’agence'];
const PAYOUT_FREQUENCIES = ['Mensuelle', 'Trimestrielle', 'Sur demande'];

const ficheRenseignementsProprietaire: EngineDefinition = {
  ...base,
  key: 'fiche-renseignements-proprietaire',
  label: 'Fiche de renseignements propriétaire',
  description:
    'Formulaire d’ouverture de dossier propriétaire : identité, statut, bien confié, titre de propriété, mode et fréquence des reversements, interlocuteur local et consentement aux données.',
  keywords: [
    'fiche propriétaire',
    'fiche proprietaire',
    'ouverture de dossier',
    'mandant',
    'reversements',
    'rib',
    'renseignements'
  ],
  steps: [
    ownerStep(true),
    propertyStep(false),
    formStep('fiche', 'Renseignements', [
      field('statut', 'Statut du propriétaire', 'select', { required: true, options: options(OWNER_STATUSES) }),
      field('typeTitre', 'Titre de propriété', 'select', { options: options(TITLE_TYPES) }),
      field('modeReversement', 'Mode de reversement', 'select', { required: true, options: options(PAYOUT_MODES) }),
      field('compteReversement', 'Compte de reversement', 'text'),
      field('frequenceReversement', 'Fréquence', 'select', {
        required: true,
        options: options(PAYOUT_FREQUENCIES),
        default: PAYOUT_FREQUENCIES[0]
      }),
      field('interlocuteurLocal', 'Interlocuteur local (si diaspora)', 'text'),
      field('assuranceBien', 'Bien assuré', 'checkbox', { default: false }),
      field('consentementDonnees', 'Consentement données recueilli', 'checkbox', { default: false })
    ])
  ],
  template: {
    title: 'Fiche de renseignements propriétaire',
    sections: [
      agencySection('Agence'),
      personSection('Identité du propriétaire', 'owner', [row('Statut', 'values.statut')]),
      propertySection('Bien confié'),
      section('Titre de propriété', [kv([row('Titre', 'values.typeTitre')])]),
      section('Reversements', [
        kv([
          row('Mode de reversement', 'values.modeReversement'),
          row('Compte de reversement', 'values.compteReversement'),
          row('Fréquence', 'values.frequenceReversement')
        ])
      ]),
      section('Contacts et divers', [
        kv([
          row('Interlocuteur local', 'values.interlocuteurLocal'),
          ...yesNoRows('Bien assuré', 'values.assuranceBien'),
          ...yesNoRows('Consentement au traitement des données', 'values.consentementDonnees')
        ])
      ]),
      section('Déclaration', [
        p(
          'Le propriétaire certifie que les renseignements ci-dessus sont exacts et s’engage à informer l’agence de tout changement.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ role: 'Le propriétaire', name: '{{owner.fullName}}' }, agencySignature],
    closing: CLOSING_SOBER
  }
};

const FILE_TYPES = [
  'Candidature à la location',
  'Bail en cours',
  'Mandat de gestion',
  'Dossier de vente',
  'Assurance',
  'Sinistre',
  'Copropriété'
];
const MISSING_DOCUMENTS = [
  'Pièce d’identité (CNI, passeport, carte de séjour)',
  'Photos d’identité',
  'Bulletins de salaire (3 derniers mois)',
  'Contrat de travail / attestation de travail',
  'Relevés bancaires',
  'Quittances de loyer précédentes',
  'Attestation de l’employeur',
  'Justificatif de domicile',
  'Pièces de la caution',
  'Attestation d’assurance habitation',
  'RIB / relevé d’identité',
  'RCCM / DFE (professionnel)',
  'Bail signé',
  'État des lieux signé',
  'Reçu du dépôt'
];
const REMINDER_RANKS = ['Première demande', 'Deuxième relance', 'Dernière relance'];

const lettreReclamationPieces: EngineDefinition = {
  ...base,
  key: 'lettre-reclamation-pieces',
  label: 'Lettre de réclamation de pièces',
  description:
    'Demande écrite de pièces manquantes pour compléter un dossier de location, de gestion ou de vente, avec date limite, modalités de remise et conséquence à défaut.',
  keywords: [
    'réclamation de pièces',
    'reclamation de pieces',
    'dossier incomplet',
    'pièces manquantes',
    'pieces manquantes',
    'relance',
    'justificatifs'
  ],
  steps: [
    contactStep(true, 'Destinataire'),
    leaseStep(false, false),
    formStep('reclamation', 'Réclamation', [
      field('dossierType', 'Type de dossier', 'select', {
        required: true,
        options: options(FILE_TYPES),
        default: FILE_TYPES[0]
      }),
      field('piecesManquantes', 'Pièces manquantes', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(MISSING_DOCUMENTS)
      }),
      field('dateLimite', 'Date limite de remise', 'date', { required: true }),
      field('relance', 'Rang de la demande', 'select', {
        required: true,
        options: options(REMINDER_RANKS),
        default: REMINDER_RANKS[0]
      }),
      field('consequence', 'Conséquence à défaut', 'textarea'),
      field('canalRemise', 'Remise possible par', 'select', { options: options(MODES_ENVOI) })
    ])
  ],
  template: {
    title: 'Réclamation de pièces',
    subtitle: '{{values.relance}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [kv([row('Nom', 'contact.fullName'), row('Adresse', 'contact.address')])]),
      section(undefined, [
        ...placeDate(),
        boldP('Objet : pièces manquantes à votre dossier ({{values.dossierType}})'),
        p('Référence : bail n° {{lease.number}}.', filled('lease.number')),
        SALUTATION,
        p(
          'Après examen de votre dossier ({{values.dossierType}}), nous constatons qu’il manque, à ce jour, les pièces suivantes : {{values.piecesManquantes | list}}.'
        ),
        p('Rang de la demande : {{values.relance}}.', filled('values.relance')),
        p('Nous vous demandons de bien vouloir nous les remettre avant le {{values.dateLimite | date}}.'),
        p('Vous pouvez nous les remettre par : {{values.canalRemise}}.', filled('values.canalRemise')),
        p('À défaut : {{values.consequence}}', filled('values.consequence')),
        p('Pour toute précision, vous pouvez nous joindre au {{agency.phone}}.', filled('agency.phone')),
        p(
          'Nous vous remercions de votre diligence et vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.'
        )
      ])
    ],
    signatures: [agencySignature],
    closing: CLOSING_SOBER
  }
};

const TENANT_QUALITIES = [
  'Paiement régulier du loyer',
  'Entretien soigné du logement',
  'Bonnes relations de voisinage',
  'Respect du règlement et du bail',
  'Préavis respecté',
  'État des lieux de sortie sans réserve',
  'Réactivité',
  'Discrétion et tranquillité'
];

const lettreRecommandationLocataire: EngineDefinition = {
  ...base,
  key: 'lettre-recommandation-locataire',
  label: 'Lettre de recommandation locataire',
  description:
    'Lettre de l’agence recommandant un locataire auprès d’un futur bailleur, à partir de la période de location et des qualités retenues par l’agent. À limiter aux faits vérifiables.',
  keywords: ['recommandation', 'référence', 'reference', 'locataire', 'bailleur', 'lettre', 'lettre de recommandation'],
  steps: [
    leaseStep(true, false),
    tenantClientStep(false),
    formStep('recommandation', 'Recommandation', [
      field('periodeDebut', 'Début de location', 'date', { required: true, prefill: 'lease.startDate' }),
      field('periodeFin', 'Fin de location', 'date', { prefill: 'lease.endDate' }),
      field('qualites', 'Qualités à souligner', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(TENANT_QUALITIES),
        helpText: 'Ne cochez que ce que l’agence a pu constater.'
      }),
      field('destinataireNom', 'Destinataire (bailleur ou agence)', 'text'),
      field('complement', 'Mot personnalisé', 'textarea'),
      field('contactReponse', 'Contact pour vérification', 'text'),
      field('accordLocataire', 'Le locataire a donné son accord à cette recommandation', 'checkbox', { default: false })
    ])
  ],
  template: {
    title: 'Lettre de recommandation',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [kv([row('À l’attention de', 'values.destinataireNom')])]),
      section(undefined, [
        ...placeDate(),
        boldP('Objet : recommandation d’un ancien locataire'),
        SALUTATION,
        ...renterBlocks(
          'L’agence {{agency.name}} vous écrit au sujet de %R, qui a occupé le bien loué en vertu du bail n° {{lease.number}}, à compter du {{values.periodeDebut | date}}.',
          empty('values.periodeFin')
        ),
        ...renterBlocks(
          'L’agence {{agency.name}} vous écrit au sujet de %R, qui a occupé le bien loué en vertu du bail n° {{lease.number}}, du {{values.periodeDebut | date}} au {{values.periodeFin | date}}.',
          filled('values.periodeFin')
        ),
        p('Au cours de cette période, l’agence a notamment relevé : {{values.qualites | list}}.'),
        p('{{values.complement}}', filled('values.complement')),
        p('Cette lettre est établie avec l’accord du locataire.', filled('values.accordLocataire')),
        p(
          'Elle exprime l’appréciation de l’agence à la date de son établissement. Pour toute vérification, vous pouvez contacter : {{values.contactReponse}}.',
          filled('values.contactReponse')
        ),
        p('Elle exprime l’appréciation de l’agence à la date de son établissement.', empty('values.contactReponse')),
        POLITENESS
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

const SENDING_REASONS = [
  'À votre demande',
  'Pour information',
  'Pour signature',
  'Pour validation',
  'Pour archivage',
  'Pour dossier contentieux'
];
const TRANSMITTED_DOCUMENTS = [
  'Contrat de bail',
  'Avenant',
  'État des lieux',
  'Quittances',
  'Relevé de compte / décompte',
  'Factures',
  'Attestation',
  'Attestation d’assurance',
  'Mandat',
  'Compte-rendu de gestion',
  'Diagnostics',
  'PV d’assemblée générale',
  'Courrier précédent'
];

const lettreTransmissionDocuments: EngineDefinition = {
  ...base,
  key: 'lettre-transmission-documents',
  label: 'Lettre de transmission de documents',
  description:
    'Lettre d’accompagnement listant les pièces transmises à un destinataire, avec le motif de l’envoi, le mode d’envoi et, au besoin, la demande de retour d’un exemplaire signé.',
  keywords: [
    'transmission',
    'envoi de documents',
    'pièces jointes',
    'pieces jointes',
    'bordereau',
    'courrier',
    'lettre d’accompagnement'
  ],
  steps: [
    contactStep(false, 'Destinataire (contact)'),
    leaseStep(false, false),
    formStep('transmission', 'Transmission', [
      field('destinataireLibre', 'Destinataire (si hors contacts)', 'text'),
      field('piecesJointes', 'Pièces transmises', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(TRANSMITTED_DOCUMENTS)
      }),
      field('motifEnvoi', 'Motif', 'select', {
        required: true,
        options: options(SENDING_REASONS),
        default: SENDING_REASONS[0]
      }),
      field('modeEnvoi', 'Mode d’envoi', 'select', {
        required: true,
        options: options(MODES_ENVOI),
        default: MODES_ENVOI[2]
      }),
      field('retourSignature', 'Demander le retour d’un exemplaire signé', 'checkbox'),
      field('dateLimiteRetour', 'Date limite de retour', 'date', { showIf: { field: 'retourSignature', equals: true } })
    ])
  ],
  template: {
    title: 'Lettre de transmission de documents',
    subtitle: '{{values.motifEnvoi}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [
        kv([
          row('Nom', 'contact.fullName'),
          row('Nom', 'values.destinataireLibre', undefined, empty('contact.fullName')),
          row('Adresse', 'contact.address')
        ])
      ]),
      section(undefined, [
        ...placeDate(),
        boldP('Objet : transmission de documents'),
        p('Référence : bail n° {{lease.number}}.', filled('lease.number')),
        SALUTATION,
        p('Veuillez trouver ci-joint les pièces suivantes : {{values.piecesJointes | list}}.'),
        p('Motif de l’envoi : {{values.motifEnvoi}}.'),
        p('Mode d’envoi : {{values.modeEnvoi}}.'),
        p(
          'Nous vous remercions de nous retourner un exemplaire signé avant le {{values.dateLimiteRetour | date}}.',
          allOf(filled('values.retourSignature'), filled('values.dateLimiteRetour'))
        ),
        p(
          'Nous vous remercions de nous retourner un exemplaire signé.',
          allOf(filled('values.retourSignature'), empty('values.dateLimiteRetour'))
        ),
        p(
          'Nous restons à votre disposition pour tout complément et vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.'
        )
      ])
    ],
    signatures: [agencySignature],
    closing: CLOSING_SOBER
  }
};

const POWERS = [
  'Remettre / recevoir des clés',
  'Participer à l’état des lieux',
  'Signer un bail',
  'Signer un avenant',
  'Encaisser des sommes',
  'Retirer du courrier / documents',
  'Représenter à une assemblée',
  'Déposer un dossier',
  'Accomplir des démarches administratives',
  'Signer un reçu'
];

const procurationSimple: EngineDefinition = {
  ...base,
  key: 'procuration-simple',
  label: 'Procuration simple',
  description:
    'Pouvoir donné par une personne à une autre d’accomplir un ou plusieurs actes courants en son nom (remise de clés, retrait de courrier, dépôt de dossier…). Elle ne couvre pas les actes exigeant la forme notariée.',
  keywords: ['procuration', 'mandat simple', 'pouvoir', 'représentation', 'representation', 'mandataire', 'mandant'],
  steps: [
    contactStep(true, 'Mandant'),
    propertyStep(false),
    leaseStep(false, false),
    formStep('procuration', 'Procuration', [
      field('mandataireNom', 'Nom et prénoms du mandataire', 'text', { required: true }),
      field('mandatairePiece', 'Pièce d’identité du mandataire', 'text'),
      field('mandataireAdresse', 'Adresse du mandataire', 'text'),
      field('pouvoirs', 'Pouvoirs conférés', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(POWERS)
      }),
      field('validiteDebut', 'Valable à partir du', 'date', { required: true, prefill: 'today' }),
      field('validiteFin', 'Valable jusqu’au', 'date'),
      field('substitution', 'Faculté de substitution', 'checkbox'),
      field('legalisation', 'Signature à légaliser', 'checkbox')
    ])
  ],
  template: {
    title: 'Procuration simple',
    subtitle: '{{contact.fullName}} donne pouvoir à {{values.mandataireNom}}',
    sections: [
      personSection('Mandant', 'contact'),
      section('Mandataire', [
        kv([
          { label: 'Nom et prénoms', value: '{{values.mandataireNom}}' },
          row('Pièce d’identité', 'values.mandatairePiece'),
          row('Adresse', 'values.mandataireAdresse')
        ])
      ]),
      propertySection('Bien concerné'),
      leaseSection('Bail concerné'),
      section('Pouvoirs conférés', [
        p(
          'Je soussigné(e) {{contact.fullName}}, donne pouvoir à {{values.mandataireNom}}, pour me représenter et accomplir en mon nom les actes suivants : {{values.pouvoirs | list}}.'
        ),
        p(
          'Ce pouvoir est valable du {{values.validiteDebut | date}} au {{values.validiteFin | date}}.',
          filled('values.validiteFin')
        ),
        p(
          'Ce pouvoir est valable à compter du {{values.validiteDebut | date}}, jusqu’à révocation écrite.',
          empty('values.validiteFin')
        ),
        p(
          'Le mandataire peut se substituer une autre personne pour l’exécution de ce pouvoir.',
          filled('values.substitution')
        ),
        p(
          'Cette procuration ne couvre que des actes courants ; elle ne permet pas d’accomplir un acte pour lequel la forme notariée est exigée.'
        ),
        p(
          'Le mandant peut révoquer la présente procuration à tout moment, par écrit. Le mandataire rend compte de l’exécution du pouvoir au mandant.'
        ),
        p(
          'La signature du mandant est à légaliser auprès de l’autorité compétente avant usage.',
          filled('values.legalisation')
        ),
        ...placeDate()
      ])
    ],
    signatures: [
      { role: 'Le mandant (« bon pour pouvoir »)', name: '{{contact.fullName}}' },
      { role: 'Le mandataire (« lu et accepté »)', name: '{{values.mandataireNom}}' }
    ],
    closing: CLOSING_LEGAL
  }
};

const quitusLocataire: EngineDefinition = {
  ...base,
  key: 'quitus-locataire',
  label: 'Quitus / certificat de non-dette locative',
  description:
    'Atteste, d’après les éléments saisis par l’agent, qu’un locataire est à jour de ses loyers et charges et a rempli ses obligations de sortie à la date d’arrêté : dépôt de garantie, état des lieux, clés, réserves.',
  keywords: [
    'quitus',
    'non-dette',
    'non dette',
    'décharge',
    'decharge',
    'solde de tout compte',
    'certificat',
    'fin de bail'
  ],
  steps: [
    leaseStep(true, false),
    tenantClientStep(false),
    formStep('quitus', 'Situation à la date d’arrêté', [
      field('dateArrete', 'Situation arrêtée au', 'date', { required: true, prefill: 'today' }),
      field('loyersAJour', 'Loyers et charges soldés', 'checkbox', { default: true }),
      field('depotRestitue', 'Dépôt de garantie restitué', 'checkbox'),
      field('depotRetenu', 'Retenue sur dépôt de garantie', 'money'),
      field('etatLieuxSortie', 'État des lieux de sortie réalisé', 'checkbox'),
      field('clesRestituees', 'Clés restituées', 'checkbox'),
      field('reserves', 'Réserves particulières', 'checkbox'),
      field('detailReserves', 'Détail des réserves', 'textarea', { showIf: { field: 'reserves', equals: true } })
    ])
  ],
  template: {
    title: 'Quitus de fin de bail',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySection('Gestionnaire'),
      section('Locataire', [
        kv([
          row('Nom et prénoms', 'lease.renterName'),
          {
            label: 'Nom et prénoms',
            value: '{{tenantClient.fullName}}',
            showIf: allOf(empty('lease.renterName'), filled('tenantClient.fullName'))
          }
        ])
      ]),
      leaseSection('Bail'),
      section('Situation arrêtée au {{values.dateArrete | date}}', [
        p(
          'D’après les écritures de l’agence, les loyers et charges du bail sont soldés à cette date.',
          filled('values.loyersAJour')
        ),
        p('Le dépôt de garantie a été restitué.', filled('values.depotRestitue')),
        p(
          'Une retenue de {{values.depotRetenu | money}} a été opérée sur le dépôt de garantie.',
          filled('values.depotRetenu')
        ),
        p('L’état des lieux de sortie a été réalisé.', filled('values.etatLieuxSortie')),
        p('Les clés ont été restituées.', filled('values.clesRestituees')),
        p(
          'Réserves particulières : {{values.detailReserves}}',
          allOf(filled('values.reserves'), filled('values.detailReserves'))
        ),
        p(
          'Des réserves particulières sont formulées par l’agence.',
          allOf(filled('values.reserves'), empty('values.detailReserves'))
        )
      ]),
      section('Quitus', [
        ...renterBlocks(
          'Sous les réserves éventuellement indiquées ci-dessus, l’agence donne quitus à %R pour les loyers et charges dus au titre de ce bail, à la date d’arrêté.',
          filled('values.loyersAJour')
        ),
        p(
          'La présente pièce ne vaut quitus que pour les éléments expressément indiqués ci-dessus, à la date d’arrêté.',
          empty('values.loyersAJour')
        ),
        ...placeDate()
      ])
    ],
    signatures: [
      { ...agencySignature, role: 'Pour l’agence (signature et cachet)' },
      ...sig('Le locataire (pour accord)', 'lease.renterName')
    ],
    closing: CLOSING_LEGAL
  }
};

const p2Definitions: EngineDefinition[] = [
  consentementDonneesPersonnelles,
  declarationHonneur,
  ficheRenseignementsProprietaire,
  lettreReclamationPieces,
  lettreRecommandationLocataire,
  lettreTransmissionDocuments,
  procurationSimple,
  quitusLocataire,
  accuseReception,
  attestationGestion,
  attestationHebergement,
  attestationMandat,
  attestationNonLocation,
  autorisationPrelevement,
  avisPassageVisite,
  certificatResidence
];
// ---------------------------------------------------------------------------
// P3
// ---------------------------------------------------------------------------

const OCCUPATION_TITLES = [
  'Locataire',
  'Propriétaire occupant',
  'Hébergé à titre gratuit',
  'Sous-locataire autorisé',
  'Gardien / logement de fonction',
  'Mise à disposition par l’employeur'
];
const PREMISES_USES = ['Habitation', 'Professionnel', 'Commercial', 'Mixte'];

const attestationOccupation: EngineDefinition = {
  ...base,
  key: 'attestation-occupation',
  label: 'Attestation d’occupation',
  description:
    'Confirme, d’après les informations saisies, qu’une personne occupe un logement ou un local, avec son titre d’occupation, la date de début et la destination des lieux.',
  keywords: [
    'occupation',
    'occupant',
    'attestation',
    'attestation d’occupation',
    'usage du local',
    'logement de fonction'
  ],
  steps: [
    propertyStep(true),
    leaseStep(false, true),
    contactStep(true, 'Occupant'),
    formStep('occupation', 'Occupation', [
      field('titreOccupation', 'Titre d’occupation', 'select', {
        required: true,
        options: options(OCCUPATION_TITLES),
        default: OCCUPATION_TITLES[0]
      }),
      field('occupantDepuis', 'Occupant depuis', 'date', { required: true, prefill: 'lease.startDate' }),
      field('destination', 'Destination des lieux', 'select', {
        required: true,
        options: options(PREMISES_USES),
        default: PREMISES_USES[0]
      }),
      field('nombreOccupants', 'Nombre d’occupants', 'number'),
      field('observations', 'Observations', 'textarea')
    ])
  ],
  template: {
    title: 'Attestation d’occupation',
    subtitle: '{{contact.fullName}}',
    sections: [
      agencySection(),
      personSection('Occupant', 'contact'),
      propertySection('Bien occupé'),
      section('Attestation', [
        p(
          'L’agence {{agency.name}} atteste, d’après les informations portées à sa connaissance, que {{contact.fullName}} occupe le bien désigné ci-dessus en qualité de : {{values.titreOccupation}}, depuis le {{values.occupantDepuis | date}}.'
        ),
        p('Bail n° {{lease.number}}.', filled('lease.number')),
        p('Destination des lieux : {{values.destination}}.'),
        p('Nombre d’occupants : {{values.nombreOccupants}}.', filled('values.nombreOccupants')),
        p('Observations : {{values.observations}}', filled('values.observations')),
        p(
          'La présente attestation est délivrée à la demande de l’intéressé(e), pour servir et valoir ce que de droit.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_SOBER
  }
};

const TITLE_DEEDS = [
  'Titre foncier',
  'Certificat foncier',
  'Arrêté de concession définitive (ACD)',
  'Acte de vente notarié',
  'Attestation villageoise',
  'Lettre d’attribution',
  'Acquisition en cours',
  'Jugement',
  'Acte de notoriété / succession'
];
const VIEWED_DOCUMENTS = [
  'Titre foncier / certificat foncier',
  'Arrêté de concession définitive (ACD)',
  'Attestation villageoise / lettre d’attribution',
  'Permis de construire',
  'Pièce d’identité',
  'Plan / bornage',
  'Mandat de gestion',
  'Attestation d’assurance',
  'Quittance d’impôt foncier',
  'Diagnostics (électricité, etc.)',
  'Règlement de copropriété',
  'RIB',
  'Contrats eau / électricité'
];

const attestationProprieteAgence: EngineDefinition = {
  ...base,
  key: 'attestation-propriete-agence',
  label: 'Attestation de propriété (côté agence)',
  description:
    'L’agence indique, sur la base des pièces versées à son dossier, que le mandant est propriétaire déclaré du bien géré. Document purement informatif : il précise toujours qu’il ne vaut pas titre de propriété.',
  keywords: [
    'propriété',
    'propriete',
    'titre foncier',
    'attestation',
    'certificat de propriété',
    'propriétaire',
    'proprietaire'
  ],
  steps: [
    propertyStep(true),
    ownerStep(true),
    formStep('propriete', 'Titre de propriété', [
      field('typeTitre', 'Titre de propriété présenté', 'select', { required: true, options: options(TITLE_DEEDS) }),
      field('numeroTitre', 'Numéro du titre', 'text'),
      field('referenceCadastrale', 'Référence cadastrale / lot / îlot', 'text'),
      field('dateTitre', 'Date du titre', 'date'),
      field('piecesVues', 'Pièces vues par l’agence', 'multiselect', {
        options: options(VIEWED_DOCUMENTS),
        allowOther: true
      })
    ])
  ],
  template: {
    title: 'Attestation de propriété (établie par l’agence)',
    subtitle: '{{owner.fullName}}',
    sections: [
      agencySection(),
      personSection('Propriétaire déclaré', 'owner'),
      propertySection(),
      section('Titre invoqué', [
        kv([
          { label: 'Titre présenté', value: '{{values.typeTitre}}' },
          row('Numéro du titre', 'values.numeroTitre'),
          row('Référence cadastrale / lot / îlot', 'values.referenceCadastrale'),
          row('Date du titre', 'values.dateTitre', 'date')
        ])
      ]),
      section('Attestation', [
        p(
          'L’agence {{agency.name}} indique que, d’après les pièces versées à son dossier, {{owner.fullName}} est déclaré(e) propriétaire du bien désigné ci-dessus.'
        ),
        p('Pièces consultées par l’agence : {{values.piecesVues | list}}.', filled('values.piecesVues')),
        p(
          'La présente attestation est purement informative : elle n’a pas valeur de titre de propriété, seul le titre foncier ou l’acte authentique faisant foi.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ ...agencySignature, role: 'Pour l’agence (signature et cachet)' }],
    closing: CLOSING_LEGAL
  }
};

const SHIPPING_DOCUMENTS = [
  'Bail',
  'État des lieux',
  'Mise en demeure',
  'Décompte',
  'Quittances',
  'Assignation',
  'Mandat',
  'Mandat ad litem',
  'Procès-verbal de constat',
  'Photographies',
  'Devis',
  'Factures'
];

const bordereauEnvoi: EngineDefinition = {
  ...base,
  key: 'bordereau-envoi',
  label: 'Bordereau d’envoi',
  description:
    'Liste des pièces envoyées, avec le nombre total de pages, le destinataire, le mode d’envoi et le numéro de suivi. Utile comme preuve d’envoi dans un dossier.',
  keywords: ['bordereau', 'envoi', 'pièces', 'pieces', 'liste', 'transmission', 'bordereau d’envoi'],
  steps: [
    contactStep(false, 'Destinataire (contact)'),
    leaseStep(false, false),
    formStep('bordereau', 'Envoi', [
      field('destinataireLibre', 'Destinataire (si hors contacts)', 'text'),
      field('pieces', 'Pièces envoyées', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(SHIPPING_DOCUMENTS)
      }),
      field('piecesComplementaires', 'Autres pièces', 'textarea', { helpText: 'Une pièce par ligne.' }),
      field('nombrePages', 'Nombre total de pages', 'number'),
      field('modeEnvoi', 'Mode d’envoi', 'select', {
        required: true,
        options: options(MODES_ENVOI),
        default: MODES_ENVOI[1]
      }),
      field('referenceSuivi', 'Numéro de suivi / récépissé', 'text'),
      field('dateEnvoi', 'Date d’envoi', 'date', { required: true, prefill: 'today' })
    ])
  ],
  template: {
    title: 'Bordereau d’envoi',
    subtitle: 'Envoi du {{values.dateEnvoi | date}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [
        kv([
          row('Nom', 'contact.fullName'),
          row('Nom', 'values.destinataireLibre', undefined, empty('contact.fullName')),
          row('Adresse', 'contact.address')
        ])
      ]),
      leaseSection('Bail concerné'),
      section('Pièces envoyées', [
        p('{{values.pieces | list}}.'),
        p('{{values.piecesComplementaires}}', filled('values.piecesComplementaires')),
        kv([
          row('Nombre total de pages', 'values.nombrePages'),
          { label: 'Mode d’envoi', value: '{{values.modeEnvoi}}' },
          row('Numéro de suivi / récépissé', 'values.referenceSuivi'),
          { label: 'Date d’envoi', value: '{{values.dateEnvoi | date}}' }
        ]),
        ...placeDate('{{values.dateEnvoi | date}}')
      ])
    ],
    signatures: [agencySignature],
    closing: CLOSING_SOBER
  }
};

const WELCOME_PROFILES = ['Nouveau locataire', 'Nouveau propriétaire mandant', 'Nouveau copropriétaire'];
const WELCOME_INFORMATION = [
  'Modalités de paiement du loyer',
  'Date d’échéance',
  'Contacts de l’agence',
  'Numéros d’urgence',
  'Entretien et pannes : qui contacter',
  'Règlement intérieur',
  'Rappel assurance habitation',
  'Rappel du préavis',
  'Accès au portail en ligne',
  'Collecte des déchets',
  'Coordonnées du gardien'
];

const courrierBienvenue: EngineDefinition = {
  ...base,
  key: 'courrier-bienvenue',
  label: 'Courrier de bienvenue (locataire ou propriétaire)',
  description:
    'Courrier d’accueil récapitulant les informations utiles après la signature d’un bail ou d’un mandat : références du bail, contacts de l’agence, interlocuteur référent et points à retenir.',
  keywords: [
    'bienvenue',
    'accueil',
    'nouveau locataire',
    'nouveau propriétaire',
    'nouveau proprietaire',
    'guide',
    'courrier d’accueil'
  ],
  steps: [
    contactStep(true, 'Destinataire'),
    propertyStep(false),
    leaseStep(false, false),
    formStep('bienvenue', 'Courrier', [
      field('profil', 'Profil du destinataire', 'select', {
        required: true,
        options: options(WELCOME_PROFILES),
        default: WELCOME_PROFILES[0]
      }),
      field('informationsUtiles', 'Informations à inclure', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(WELCOME_INFORMATION)
      }),
      field('referentNom', 'Interlocuteur référent', 'text', { prefill: 'actor.fullName' }),
      field('messagePersonnalise', 'Message personnalisé', 'textarea')
    ])
  ],
  template: {
    title: 'Courrier de bienvenue',
    subtitle: '{{values.profil}}',
    sections: [
      agencySection('Expéditeur'),
      section('Destinataire', [kv([row('Nom', 'contact.fullName'), row('Adresse', 'contact.address')])]),
      section(undefined, [
        ...placeDate(),
        boldP('Objet : bienvenue'),
        SALUTATION,
        p(
          'Toute l’équipe de l’agence {{agency.name}} est heureuse de vous accueillir et vous remercie de votre confiance.'
        ),
        p(
          'Bien concerné : {{property.title}}, {{property.address}}.',
          allOf(filled('property.title'), filled('property.address'))
        ),
        p('Bien concerné : {{property.address}}.', allOf(empty('property.title'), filled('property.address'))),
        p('Votre bail porte le n° {{lease.number}}.', filled('lease.number')),
        p(
          'Le loyer est de {{lease.rentAmount | money}}, payable chaque mois le {{lease.dueDay}}.',
          allOf(filled('lease.rentAmount'), filled('lease.dueDay'))
        ),
        p('Le loyer est de {{lease.rentAmount | money}}.', allOf(filled('lease.rentAmount'), empty('lease.dueDay'))),
        p(
          'Nous vous rappelons les points utiles suivants : {{values.informationsUtiles | list}}. Votre agence reste à votre disposition pour toute précision.'
        ),
        p('Votre interlocuteur référent est {{values.referentNom}}.', filled('values.referentNom')),
        p('Vous pouvez nous joindre au {{agency.phone}}.', filled('agency.phone')),
        p('Vous pouvez nous écrire à {{agency.email}}.', filled('agency.email')),
        p('{{values.messagePersonnalise}}', filled('values.messagePersonnalise')),
        p('Nous vous souhaitons la bienvenue et vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.')
      ])
    ],
    signatures: [agencySignature],
    closing: CLOSING_SOBER
  }
};

const HANDOVER_DOCUMENTS = [
  'Bail original',
  'Titre de propriété',
  'État des lieux',
  'Quittances',
  'Dossier complet (restitution)',
  'Pièces d’identité (restitution)',
  'Attestations',
  'Chèques',
  'Dossier de travaux',
  'Diagnostics'
];
const HANDOVER_KINDS = ['Remise en main propre', 'Restitution de pièces', 'Retrait à l’agence', 'Remise par coursier'];

const dechargeRemiseDocuments: EngineDefinition = {
  ...base,
  key: 'decharge-remise-documents',
  label: 'Décharge de remise de documents',
  description:
    'Reçu signé par lequel une personne reconnaît avoir reçu des documents ou des originaux de l’agence, avec la nature de l’opération, la date et la mention originaux ou copies.',
  keywords: ['décharge', 'decharge', 'remise de documents', 'originaux', 'reçu', 'recu', 'dossier', 'restitution'],
  steps: [
    contactStep(true, 'Personne qui reçoit'),
    leaseStep(false, false),
    formStep('decharge', 'Remise', [
      field('documentsRemis', 'Documents remis', 'multiselect', {
        required: true,
        allowOther: true,
        options: options(HANDOVER_DOCUMENTS)
      }),
      field('nombreExemplaires', 'Nombre d’exemplaires', 'number'),
      field('typeRemise', 'Nature de l’opération', 'select', {
        required: true,
        options: options(HANDOVER_KINDS),
        default: HANDOVER_KINDS[0]
      }),
      field('dateRemise', 'Date', 'date', { required: true, prefill: 'today' }),
      field('originaux', 'Pièces originales', 'checkbox')
    ])
  ],
  template: {
    title: 'Décharge de remise de documents',
    subtitle: '{{values.typeRemise}}',
    sections: [
      agencySection('Remettant (l’agence)'),
      personSection('Personne qui reçoit', 'contact'),
      leaseSection('Bail concerné'),
      section('Décharge', [
        p(
          'Je soussigné(e) {{contact.fullName}} reconnais avoir reçu de l’agence {{agency.name}}, le {{values.dateRemise | date}}, dans le cadre de l’opération « {{values.typeRemise}} », les documents suivants : {{values.documentsRemis | list}}.'
        ),
        p('Nombre d’exemplaires : {{values.nombreExemplaires}}.', filled('values.nombreExemplaires')),
        p('Les pièces remises sont des originaux.', filled('values.originaux')),
        p('Les pièces remises sont des copies.', equals('values.originaux', false)),
        p(
          'Je reconnais avoir vérifié cette remise au moment de la signature ; toute anomalie devra être signalée sans délai à l’agence.'
        ),
        ...placeDate()
      ])
    ],
    signatures: [{ role: 'La personne qui reçoit (« reçu »)', name: '{{contact.fullName}}' }, agencySignature],
    closing: CLOSING_SOBER
  }
};

const MOVEMENT_TYPES = ['Entrée', 'Sortie', 'Transfert interne', 'Changement de titulaire'];
const EXIT_REASONS = [
  'Fin de bail',
  'Congé du locataire',
  'Congé du bailleur',
  'Résiliation judiciaire',
  'Abandon',
  'Décès',
  'Expulsion',
  'Vente',
  'Autre'
];

const registreEntreesSorties: EngineDefinition = {
  ...base,
  key: 'registre-entrees-sorties',
  label: 'Registre des entrées et sorties',
  description:
    'Fiche d’enregistrement d’un mouvement d’occupant (entrée, sortie, transfert, changement de titulaire) dans un immeuble ou une résidence, avec les références de l’état des lieux et des clés. D’autres mouvements peuvent être listés à la suite.',
  keywords: ['registre', 'entrées', 'entrees', 'sorties', 'mouvements', 'immeuble', 'suivi des occupants', 'résidence'],
  steps: [
    propertyStep(true),
    leaseStep(false, true),
    formStep('mouvement', 'Mouvement', [
      field('typeMouvement', 'Mouvement', 'select', {
        required: true,
        options: options(MOVEMENT_TYPES),
        default: MOVEMENT_TYPES[0]
      }),
      field('dateMouvement', 'Date du mouvement', 'date', { required: true, prefill: 'today' }),
      field('lotConcerne', 'Lot / numéro de logement', 'text', { required: true }),
      field('occupantNom', 'Occupant', 'text', { required: true }),
      field('nbPersonnes', 'Nombre de personnes', 'number'),
      field('motifSortie', 'Motif de sortie', 'select', {
        options: options(EXIT_REASONS),
        showIf: { field: 'typeMouvement', equals: 'Sortie' }
      }),
      field('etatLieuxRef', 'Référence de l’état des lieux', 'text'),
      field('cleRef', 'Référence des clés', 'text'),
      field('autresMouvements', 'Autres mouvements à consigner', 'textarea', {
        helpText: 'Un mouvement par ligne : date – lot – occupant – nature du mouvement.'
      })
    ])
  ],
  template: {
    title: 'Registre des entrées et sorties',
    subtitle: '{{values.typeMouvement}} du {{values.dateMouvement | date}}',
    sections: [
      agencySection('Gestionnaire'),
      propertySection('Immeuble'),
      leaseSection('Bail concerné'),
      section('Mouvement enregistré', [
        kv([
          { label: 'Nature du mouvement', value: '{{values.typeMouvement}}' },
          { label: 'Date', value: '{{values.dateMouvement | date}}' },
          { label: 'Lot / logement', value: '{{values.lotConcerne}}' },
          { label: 'Occupant', value: '{{values.occupantNom}}' },
          row('Nombre de personnes', 'values.nbPersonnes'),
          row('Motif de sortie', 'values.motifSortie', undefined, equals('values.typeMouvement', 'Sortie')),
          row('Référence de l’état des lieux', 'values.etatLieuxRef'),
          row('Référence des clés', 'values.cleRef')
        ])
      ]),
      section(
        'Autres mouvements',
        [p('{{values.autresMouvements}}', filled('values.autresMouvements'))],
        filled('values.autresMouvements')
      ),
      section(undefined, [...placeDate()])
    ],
    signatures: [{ role: 'Visa du gestionnaire', name: '{{agency.name}}' }],
    closing: CLOSING_SOBER
  }
};

const p3Definitions: EngineDefinition[] = [
  attestationOccupation,
  attestationProprieteAgence,
  bordereauEnvoi,
  courrierBienvenue,
  dechargeRemiseDocuments,
  registreEntreesSorties
];

export const administratifDefinitions: DocumentDefinition[] = [...p1Definitions, ...p2Definitions, ...p3Definitions];
