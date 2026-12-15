import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EntityStepDef
} from '../types';

/**
 * Définitions de la catégorie « promotion » : documents de commercialisation (fiches, brochures,
 * offres, relances, bilans) et pièces contractuelles de la vente sur programme (attestation de
 * réservation, échéancier). Aucun prix, taux ni montant n’est écrit en dur : tout vient des champs
 * saisis. Les tableaux de lots ou d’échéances, dont le nombre de lignes n’est pas connu d’avance, se
 * saisissent en texte libre (une ligne par lot) ou se complètent à la main sur le document imprimé.
 *
 * Le moteur n’affiche que la VALEUR choisie d’un select : la valeur de chaque option est donc son
 * libellé français.
 */

const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const MODEL_MENTION = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';

const LOT_TYPES = [
  'Appartement',
  'Villa',
  'Duplex',
  'Studio',
  'Terrain',
  'Lot de lotissement',
  'Immeuble de rapport',
  'Local commercial',
  'Bureau',
  'Entrepôt'
];

const MARKETING_CHANNELS = [
  'Portails d’annonces',
  'Facebook',
  'Instagram',
  'WhatsApp',
  'TikTok',
  'LinkedIn',
  'Radio',
  'Affichage / panneaux',
  'Presse',
  'Salon immobilier',
  'Parrainage',
  'Mailing',
  'SMS'
];

// ---------------------------------------------------------------------------
// Étapes et blocs communs
// ---------------------------------------------------------------------------

const entityStep = (entity: EntityStepDef['entity'], label: string, required: boolean): EntityStepDef => ({
  kind: 'entity',
  key: entity,
  entity,
  label,
  required
});

type Row = { label: string; value: string; showIf?: EngineCondition };

const filledRow = (label: string, path: string): Row => ({
  label,
  value: `{{${path}}}`,
  showIf: { path, filled: true }
});

const personRows = (root: string): Row[] => [
  { label: 'Nom', value: `{{${root}.fullName}}` },
  filledRow('Téléphone', `${root}.phone`),
  filledRow('E-mail', `${root}.email`),
  filledRow('Adresse', `${root}.address`)
];

const PROPERTY_ROWS: Row[] = [
  filledRow('Désignation', 'property.title'),
  filledRow('Référence', 'property.reference'),
  filledRow('Adresse', 'property.address'),
  filledRow('Quartier / zone', 'property.zone'),
  filledRow('Type', 'property.type'),
  { label: 'Surface', value: '{{property.surface}} m²', showIf: { path: 'property.surface', filled: true } },
  filledRow('Nombre de pièces', 'property.rooms')
];

const AGENCY_CONTACT_ROWS: Row[] = [
  { label: 'Agence', value: '{{agency.name}}' },
  filledRow('Adresse', 'agency.address'),
  filledRow('Téléphone', 'agency.phone'),
  filledRow('E-mail', 'agency.email')
];

const para = (text: string, extra: Partial<Extract<EngineBlock, { type: 'paragraph' }>> = {}): EngineBlock => ({
  type: 'paragraph',
  align: 'justify',
  text,
  ...extra
});

const rows = (list: Row[]): EngineBlock => ({ type: 'keyValue', rows: list });

const article = (heading: string, ...texts: string[]): EngineSection => ({
  heading,
  blocks: texts.map(text => para(text))
});

const blankRows = (columns: number, count: number): string[][] =>
  Array.from({ length: count }, () => Array.from({ length: columns }, () => ''));

/** Section « Interlocuteur commercial » : le collaborateur désigné, sinon l’agence. */
const commercialContactSection = (heading: string, showIf?: EngineCondition): EngineSection => ({
  heading,
  ...(showIf ? { showIf } : {}),
  blocks: [
    rows([
      { label: 'Contact commercial', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } },
      ...AGENCY_CONTACT_ROWS
    ])
  ]
});

const FOOTER = 'Document établi le {{today | date}} par {{agency.name}}.';

// ===========================================================================
// P1
// ===========================================================================

const attestationReservation: EngineDefinition = {
  key: 'promo-attestation-reservation',
  categoryKey: 'promotion',
  label: 'Attestation de réservation',
  description:
    'Certificat remis à l’acquéreur confirmant la réservation d’un lot d’un programme et le dépôt versé, avec la durée de validité de la réservation.',
  keywords: [
    'attestation de réservation',
    'réservation',
    'lot',
    'programme',
    'dépôt',
    'acompte',
    'promoteur',
    'acquéreur'
  ],
  requiredPermission: 'CRM_DEALS_VIEW',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('contact', 'Réservataire', true),
    entityStep('property', 'Lot réservé', true),
    {
      kind: 'form',
      key: 'reservation',
      label: 'Réservation',
      fields: [
        { key: 'programme', label: 'Programme', type: 'text', required: true, prefill: 'property.title' },
        { key: 'lot', label: 'Lot', type: 'text', required: true, prefill: 'property.reference' },
        { key: 'depotVerse', label: 'Dépôt versé', type: 'money', required: true },
        { key: 'dateReservation', label: 'Date de réservation', type: 'date', required: true, prefill: 'today' },
        { key: 'validiteReservation', label: 'Réservation valable jusqu’au', type: 'date', required: true },
        { key: 'prixLot', label: 'Prix du lot', type: 'money' },
        { key: 'observations', label: 'Observations', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Attestation de réservation',
    subtitle: 'N° {{number}}',
    sections: [
      {
        heading: 'Réservataire',
        blocks: [rows(personRows('contact'))]
      },
      {
        heading: 'Lot réservé',
        blocks: [
          rows([
            { label: 'Programme', value: '{{values.programme}}' },
            { label: 'Lot', value: '{{values.lot}}' },
            ...PROPERTY_ROWS,
            {
              label: 'Prix du lot',
              value: '{{values.prixLot | money}}',
              showIf: { path: 'values.prixLot', filled: true }
            }
          ])
        ]
      },
      {
        heading: 'Dépôt versé',
        blocks: [
          para(
            'Le promoteur atteste avoir reçu de {{contact.fullName}}, le {{values.dateReservation | date}}, la somme de {{values.depotVerse | money}} à titre de dépôt de réservation du lot désigné ci-dessus.'
          ),
          para(
            'Ce dépôt est affecté au paiement du prix en cas de conclusion de la vente ; son sort en cas de non-conclusion est réglé par les conditions de réservation convenues entre les parties.'
          )
        ]
      },
      {
        heading: 'Validité',
        blocks: [
          para(
            'La réservation est valable jusqu’au {{values.validiteReservation | date}}. Passé ce délai, et sauf prolongation écrite, le lot peut être remis à la commercialisation.'
          )
        ]
      },
      {
        heading: 'Observations',
        showIf: { path: 'values.observations', filled: true },
        blocks: [para('{{values.observations}}')]
      }
    ],
    signatures: [
      { role: 'Le promoteur / l’agence', name: '{{agency.name}}' },
      { role: 'Le réservataire', name: '{{contact.fullName}}' }
    ],
    closing: `Établie en deux exemplaires, le {{values.dateReservation | date}}. ${MODEL_MENTION}`
  }
};

const echeancierAcquereur: EngineDefinition = {
  key: 'promo-echeancier-acquereur',
  categoryKey: 'promotion',
  label: 'Échéancier de paiement acquéreur',
  description:
    'Calendrier des versements d’un acquéreur sur un programme en vente à terme ou sur plan : prix, apport, échéances, modalités de paiement et pénalités.',
  keywords: [
    'échéancier',
    'calendrier de paiement',
    'acquéreur',
    'vente sur plan',
    'versements',
    'apport',
    'pénalités'
  ],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    entityStep('contact', 'Acquéreur', true),
    entityStep('property', 'Lot', true),
    {
      kind: 'form',
      key: 'echeancier',
      label: 'Échéancier',
      fields: [
        { key: 'prixTotal', label: 'Prix total', type: 'money', required: true },
        { key: 'apportInitial', label: 'Apport initial', type: 'money', required: true },
        { key: 'nbEcheances', label: 'Nombre d’échéances', type: 'number', required: true },
        {
          key: 'rythme',
          label: 'Rythme',
          type: 'select',
          required: true,
          options: options(['Mensuel', 'Trimestriel', 'Selon avancement des travaux', 'Libre'])
        },
        {
          key: 'jalons',
          label: 'Jalons d’avancement',
          type: 'multiselect',
          allowOther: true,
          showIf: { field: 'rythme', equals: 'Selon avancement des travaux' },
          options: options([
            'Fondations',
            'Gros œuvre',
            'Dalle',
            'Élévation',
            'Toiture',
            'Second œuvre',
            'Finitions',
            'Livraison'
          ])
        },
        { key: 'datePremiere', label: 'Date de la première échéance', type: 'date', required: true },
        {
          key: 'detailEcheances',
          label: 'Détail des échéances',
          type: 'textarea',
          helpText:
            'Une échéance par ligne : date ou jalon, puis montant. Laissez vide pour compléter le tableau à la main.'
        },
        {
          key: 'modeReglement',
          label: 'Mode de règlement',
          type: 'select',
          options: options([
            'Virement bancaire',
            'Chèque de banque',
            'Espèces (dans la limite légale)',
            'Mobile money',
            'Paiement mixte'
          ])
        },
        { key: 'penaliteRetard', label: 'Pénalité de retard (%)', type: 'number' },
        { key: 'compteEncaissement', label: 'Compte d’encaissement', type: 'text' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Échéancier de paiement',
    subtitle: 'N° {{number}}',
    sections: [
      {
        heading: 'Parties et lot',
        blocks: [
          para('L’acquéreur', { bold: true, align: 'left' }),
          rows(personRows('contact')),
          para('Le lot', { bold: true, align: 'left' }),
          rows(PROPERTY_ROWS),
          para('Le vendeur : {{agency.name}}.', { align: 'left' })
        ]
      },
      {
        heading: 'Prix',
        blocks: [
          rows([
            { label: 'Prix total', value: '{{values.prixTotal | money}}' },
            { label: 'Apport initial', value: '{{values.apportInitial | money}}' },
            { label: 'Nombre d’échéances', value: '{{values.nbEcheances}}' },
            { label: 'Rythme', value: '{{values.rythme}}' },
            { label: 'Première échéance', value: '{{values.datePremiere | date}}' }
          ]),
          para(
            'Le solde du prix, après déduction de l’apport initial, est réglé selon le tableau des échéances ci-dessous.'
          )
        ]
      },
      {
        heading: 'Jalons d’avancement',
        showIf: { path: 'values.jalons', filled: true },
        blocks: [para('Les échéances sont liées aux jalons suivants : {{values.jalons | list}}.')]
      },
      {
        heading: 'Tableau des échéances',
        blocks: [
          para('{{values.detailEcheances}}', { showIf: { path: 'values.detailEcheances', filled: true } }),
          {
            type: 'table',
            showIf: { path: 'values.detailEcheances', filled: false },
            columns: ['N°', 'Date ou jalon', 'Montant', 'Payé le'],
            rows: [
              ['1', '', '', ''],
              ['2', '', '', ''],
              ['3', '', '', ''],
              ['4', '', '', ''],
              ['5', '', '', ''],
              ['6', '', '', '']
            ]
          }
        ]
      },
      {
        heading: 'Modalités de paiement',
        blocks: [
          rows([
            filledRow('Mode de règlement', 'values.modeReglement'),
            filledRow('Compte d’encaissement', 'values.compteEncaissement')
          ]),
          para('Chaque versement donne lieu à la remise d’un reçu par le vendeur.')
        ]
      },
      {
        heading: 'Pénalités de retard',
        blocks: [
          para(
            'Tout versement non réglé à son échéance donne lieu à une pénalité de retard de {{values.penaliteRetard}} %, calculée selon les modalités prévues au contrat de vente.',
            { showIf: { path: 'values.penaliteRetard', filled: true } }
          ),
          para('Les pénalités de retard éventuelles sont celles prévues au contrat de vente.', {
            showIf: { path: 'values.penaliteRetard', filled: false }
          })
        ]
      },
      article(
        'Conséquences du défaut de paiement',
        'Le défaut de paiement d’une échéance, après mise en demeure restée sans effet, expose l’acquéreur aux conséquences prévues au contrat de vente, y compris, le cas échéant, sa résolution dans les conditions qui y sont fixées.'
      )
    ],
    signatures: [
      { role: 'Le vendeur', name: '{{agency.name}}' },
      { role: 'L’acquéreur', name: '{{contact.fullName}}' }
    ],
    closing: `Établi en deux exemplaires, le {{today | date}}. ${MODEL_MENTION}`
  }
};

const fichePresentationBien: EngineDefinition = {
  key: 'promo-fiche-presentation-bien',
  categoryKey: 'promotion',
  label: 'Fiche de présentation d’un bien (annonce)',
  description:
    'Fiche commerciale d’un bien avec accroche, description, caractéristiques, prix et contact, à diffuser ou à remettre aux prospects.',
  keywords: [
    'fiche de présentation',
    'annonce',
    'fiche bien',
    'commercialisation',
    'description',
    'prix affiché',
    'diffusion'
  ],
  requiredPermission: 'PROPERTIES_PUBLISH',
  viewPermission: 'PROPERTIES_VIEW',
  voidPermission: 'PROPERTIES_EDIT',
  steps: [
    entityStep('property', 'Bien présenté', true),
    entityStep('user', 'Contact commercial (facultatif)', false),
    {
      kind: 'form',
      key: 'annonce',
      label: 'Annonce',
      fields: [
        { key: 'titreAnnonce', label: 'Titre accroche', type: 'text', required: true, prefill: 'property.title' },
        {
          key: 'atouts',
          label: 'Points forts',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Titre foncier',
            'Belle vue',
            'Résidence sécurisée',
            'Parking',
            'Piscine',
            'Jardin',
            'Groupe électrogène',
            'Forage',
            'Climatisé',
            'Proche commodités',
            'Neuf',
            'Fort potentiel locatif'
          ])
        },
        { key: 'description', label: 'Description commerciale', type: 'textarea', required: true },
        { key: 'prixAffiche', label: 'Prix affiché', type: 'money' },
        {
          key: 'modeCommercialisation',
          label: 'Offre',
          type: 'select',
          required: true,
          options: options(['Vente', 'Location', 'Vente ou location'])
        },
        { key: 'inclurePhotos', label: 'Mentionner les photos', type: 'checkbox', default: true },
        { key: 'inclureContact', label: 'Inclure les coordonnées', type: 'checkbox', default: true },
        { key: 'mentionsLegales', label: 'Mentions obligatoires', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: '{{values.titreAnnonce}}',
    subtitle: '{{values.modeCommercialisation}}',
    sections: [
      {
        heading: 'Description',
        blocks: [
          para('{{values.description}}'),
          para('Points forts : {{values.atouts | list}}.', { showIf: { path: 'values.atouts', filled: true } })
        ]
      },
      {
        heading: 'Photos',
        showIf: { path: 'values.inclurePhotos', equals: true },
        blocks: [para('Photographies du bien disponibles auprès de l’agence ou en pièces jointes.')]
      },
      { heading: 'Caractéristiques', blocks: [rows(PROPERTY_ROWS)] },
      {
        heading: 'Prix',
        blocks: [
          para('{{values.prixAffiche | money}}', {
            bold: true,
            align: 'left',
            showIf: { path: 'values.prixAffiche', filled: true }
          }),
          para('Prix sur demande.', { showIf: { path: 'values.prixAffiche', filled: false } })
        ]
      },
      commercialContactSection('Contact', { path: 'values.inclureContact', equals: true }),
      {
        heading: 'Mentions légales',
        showIf: { path: 'values.mentionsLegales', filled: true },
        blocks: [para('{{values.mentionsLegales}}')]
      }
    ],
    closing: FOOTER
  }
};

const ficheQualificationProspect: EngineDefinition = {
  key: 'promo-fiche-qualification-prospect',
  categoryKey: 'promotion',
  label: 'Fiche de qualification prospect',
  description:
    'Qualifie un prospect : origine du contact, besoin, budget, financement, délai du projet, niveau d’engagement et prochaine action.',
  keywords: ['qualification', 'prospect', 'lead', 'besoin', 'budget', 'financement', 'score', 'commercial'],
  requiredPermission: 'CRM_CONTACTS_EDIT',
  viewPermission: 'CRM_CONTACTS_VIEW',
  steps: [
    entityStep('contact', 'Prospect', true),
    entityStep('user', 'Commercial (facultatif)', false),
    {
      kind: 'form',
      key: 'qualification',
      label: 'Qualification',
      fields: [
        {
          key: 'source',
          label: 'Origine du contact',
          type: 'select',
          required: true,
          allowOther: true,
          options: options([
            'Annonce',
            'Site internet',
            'Réseaux sociaux',
            'Recommandation',
            'Passage en agence',
            'Salon',
            'Campagne',
            'Partenaire',
            'Diaspora'
          ])
        },
        {
          key: 'besoin',
          label: 'Besoin',
          type: 'select',
          required: true,
          options: options(['Achat', 'Location', 'Investissement', 'Vente de son bien', 'Terrain'])
        },
        { key: 'budget', label: 'Budget', type: 'money' },
        {
          key: 'financement',
          label: 'Financement',
          type: 'select',
          options: options(['Fonds propres', 'Prêt bancaire', 'Fonds propres et prêt', 'Financement diaspora', 'Autre'])
        },
        {
          key: 'delai',
          label: 'Délai du projet',
          type: 'select',
          options: options(['Immédiat', '3 mois', '6 mois', 'Plus de 6 mois'])
        },
        { key: 'criteres', label: 'Critères', type: 'textarea' },
        {
          key: 'score',
          label: 'Chaleur du prospect',
          type: 'select',
          required: true,
          options: options(['Chaud', 'Tiède', 'Froid'])
        },
        { key: 'prochaineAction', label: 'Prochaine action', type: 'text' },
        { key: 'datePrevue', label: 'Date prévue', type: 'date' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Fiche de qualification prospect',
    subtitle: '{{contact.fullName}}',
    sections: [
      { heading: 'Identité', blocks: [rows(personRows('contact'))] },
      {
        heading: 'Origine du contact',
        blocks: [
          rows([
            { label: 'Origine', value: '{{values.source}}' },
            { label: 'Commercial', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } }
          ])
        ]
      },
      {
        heading: 'Besoin et budget',
        blocks: [
          rows([
            { label: 'Besoin', value: '{{values.besoin}}' },
            { label: 'Budget', value: '{{values.budget | money}}', showIf: { path: 'values.budget', filled: true } },
            filledRow('Critères', 'values.criteres')
          ])
        ]
      },
      {
        heading: 'Financement et délai',
        showIf: {
          any: [
            { path: 'values.financement', filled: true },
            { path: 'values.delai', filled: true }
          ]
        },
        blocks: [rows([filledRow('Financement', 'values.financement'), filledRow('Délai du projet', 'values.delai')])]
      },
      { heading: 'Score', blocks: [rows([{ label: 'Chaleur du prospect', value: '{{values.score}}' }])] },
      {
        heading: 'Prochaine action',
        showIf: {
          any: [
            { path: 'values.prochaineAction', filled: true },
            { path: 'values.datePrevue', filled: true }
          ]
        },
        blocks: [
          rows([
            filledRow('Action', 'values.prochaineAction'),
            {
              label: 'Date prévue',
              value: '{{values.datePrevue | date}}',
              showIf: { path: 'values.datePrevue', filled: true }
            }
          ])
        ]
      }
    ],
    closing:
      'Fiche établie le {{today | date}} par {{agency.name}}. Document interne : contient des données personnelles.'
  }
};

const offreCommerciale: EngineDefinition = {
  key: 'promo-offre-commerciale',
  categoryKey: 'promotion',
  label: 'Offre commerciale',
  description:
    'Proposition chiffrée adressée à un client ou à un investisseur pour un bien, un lot ou un service immobilier : prix, remise, avantages, paiement et validité.',
  keywords: ['offre commerciale', 'proposition', 'devis', 'prix proposé', 'remise', 'investisseur', 'acceptation'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('contact', 'Destinataire', true),
    entityStep('property', 'Bien ou lot (facultatif)', false),
    entityStep('user', 'Émetteur (facultatif)', false),
    {
      kind: 'form',
      key: 'offre',
      label: 'Offre',
      fields: [
        { key: 'objet', label: 'Objet de l’offre', type: 'text', required: true },
        { key: 'prixPropose', label: 'Prix proposé', type: 'money', required: true },
        { key: 'remise', label: 'Remise commerciale (%)', type: 'number' },
        {
          key: 'avantages',
          label: 'Avantages inclus',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Frais d’agence offerts',
            'Mobilier offert',
            'Facilités de paiement',
            'Parking inclus',
            'Gestion locative offerte',
            'Garantie loyers'
          ])
        },
        { key: 'validite', label: 'Valable jusqu’au', type: 'date', required: true },
        { key: 'modalitesPaiement', label: 'Modalités de paiement', type: 'textarea' },
        { key: 'conditions', label: 'Conditions', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Offre commerciale',
    subtitle: '{{values.objet}}',
    sections: [
      {
        heading: 'Destinataire et objet',
        blocks: [
          rows(personRows('contact')),
          rows([
            { label: 'Objet de l’offre', value: '{{values.objet}}' },
            { label: 'Émise par', value: '{{agency.name}}' },
            { label: 'Interlocuteur', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } }
          ])
        ]
      },
      {
        heading: 'Description',
        showIf: { path: 'property.id', filled: true },
        blocks: [rows(PROPERTY_ROWS)]
      },
      {
        heading: 'Prix et remises',
        blocks: [
          rows([
            { label: 'Prix proposé', value: '{{values.prixPropose | money}}' },
            {
              label: 'Remise commerciale',
              value: '{{values.remise}} %',
              showIf: { path: 'values.remise', filled: true }
            }
          ])
        ]
      },
      {
        heading: 'Avantages',
        showIf: { path: 'values.avantages', filled: true },
        blocks: [para('Cette offre comprend : {{values.avantages | list}}.')]
      },
      {
        heading: 'Paiement',
        showIf: { path: 'values.modalitesPaiement', filled: true },
        blocks: [para('{{values.modalitesPaiement}}')]
      },
      {
        heading: 'Conditions',
        showIf: { path: 'values.conditions', filled: true },
        blocks: [para('{{values.conditions}}')]
      },
      {
        heading: 'Validité et acceptation',
        blocks: [
          para(
            'La présente offre est valable jusqu’au {{values.validite | date}}. Son acceptation se fait par retour de ce document daté et signé, précédé de la mention « Bon pour accord ».'
          )
        ]
      }
    ],
    signatures: [
      { role: 'Pour l’agence', name: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } },
      { role: 'Pour l’agence', name: '{{agency.name}}', showIf: { path: 'user.id', filled: false } },
      { role: 'Bon pour accord (le destinataire)', name: '{{contact.fullName}}' }
    ],
    closing: `Établie le {{today | date}}. ${MODEL_MENTION}`
  }
};

// ===========================================================================
// P2
// ===========================================================================

const brochureProgramme: EngineDefinition = {
  key: 'promo-brochure-programme',
  categoryKey: 'promotion',
  label: 'Brochure de programme immobilier',
  description:
    'Plaquette de commercialisation d’un programme : promoteur, localisation, types de lots, prestations, prix de départ, calendrier et contacts.',
  keywords: ['brochure', 'plaquette', 'programme immobilier', 'promoteur', 'lots', 'prestations', 'livraison'],
  requiredPermission: 'PROPERTIES_PUBLISH',
  viewPermission: 'PROPERTIES_VIEW',
  voidPermission: 'PROPERTIES_EDIT',
  steps: [
    entityStep('property', 'Programme ou lot de référence', true),
    entityStep('user', 'Responsable commercial (facultatif)', false),
    {
      kind: 'form',
      key: 'programme',
      label: 'Programme',
      fields: [
        { key: 'nomProgramme', label: 'Nom du programme', type: 'text', required: true, prefill: 'property.title' },
        { key: 'promoteur', label: 'Promoteur', type: 'text', required: true, prefill: 'agency.name' },
        { key: 'localisation', label: 'Localisation et atouts du quartier', type: 'textarea', required: true },
        {
          key: 'typesLots',
          label: 'Types de lots proposés',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options(LOT_TYPES)
        },
        {
          key: 'prestations',
          label: 'Prestations',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Carrelage',
            'Climatisation pré-installée',
            'Cuisine équipée',
            'Parking',
            'Ascenseur',
            'Groupe électrogène',
            'Piscine',
            'Sécurité 24 h',
            'Espaces verts',
            'Fibre optique'
          ])
        },
        { key: 'prixDepart', label: 'Prix à partir de', type: 'money' },
        { key: 'dateLivraison', label: 'Livraison prévisionnelle', type: 'date' },
        { key: 'modalitesPaiement', label: 'Modalités de paiement', type: 'textarea' },
        { key: 'mentionsAgrement', label: 'Référence d’agrément / titre foncier', type: 'text' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: '{{values.nomProgramme}}',
    subtitle: 'Programme immobilier — {{values.promoteur}}',
    sections: [
      {
        heading: 'Le promoteur',
        blocks: [para('Ce programme est présenté par {{values.promoteur}}, commercialisé par {{agency.name}}.')]
      },
      { heading: 'Localisation', blocks: [para('{{values.localisation}}'), rows(PROPERTY_ROWS)] },
      {
        heading: 'Plans et lots',
        blocks: [para('Le programme propose les types de lots suivants : {{values.typesLots | list}}.')]
      },
      {
        heading: 'Prestations',
        showIf: { path: 'values.prestations', filled: true },
        blocks: [para('Les prestations comprennent : {{values.prestations | list}}.')]
      },
      {
        heading: 'Prix et modalités',
        showIf: {
          any: [
            { path: 'values.prixDepart', filled: true },
            { path: 'values.modalitesPaiement', filled: true }
          ]
        },
        blocks: [
          para('À partir de {{values.prixDepart | money}}.', {
            bold: true,
            align: 'left',
            showIf: { path: 'values.prixDepart', filled: true }
          }),
          para('{{values.modalitesPaiement}}', { showIf: { path: 'values.modalitesPaiement', filled: true } })
        ]
      },
      {
        heading: 'Calendrier',
        showIf: { path: 'values.dateLivraison', filled: true },
        blocks: [para('Livraison prévisionnelle : {{values.dateLivraison | date}}.')]
      },
      {
        heading: 'Garanties',
        showIf: { path: 'values.mentionsAgrement', filled: true },
        blocks: [para('Référence d’agrément / titre foncier : {{values.mentionsAgrement}}.')]
      },
      commercialContactSection('Contacts')
    ],
    closing: `${FOOTER} Les informations et visuels sont non contractuels et peuvent évoluer.`
  }
};

const devisCommission: EngineDefinition = {
  key: 'promo-devis-commission',
  categoryKey: 'promotion',
  label: 'Devis de commission',
  description:
    'Devis annonçant la commission ou les honoraires de l’agence avant la signature du mandat ou de la vente : base de calcul, montants, frais annexes et validité.',
  keywords: ['devis', 'commission', 'honoraires', 'tva', 'frais annexes', 'acceptation', 'agence'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('contact', 'Client', true),
    entityStep('property', 'Bien (facultatif)', false),
    {
      kind: 'form',
      key: 'devis',
      label: 'Devis',
      fields: [
        {
          key: 'typeOperation',
          label: 'Opération',
          type: 'select',
          required: true,
          options: options(['Vente', 'Location', 'Gestion', 'Recherche'])
        },
        { key: 'montantReference', label: 'Montant de référence (prix ou loyer)', type: 'money', required: true },
        { key: 'taux', label: 'Taux (%)', type: 'number' },
        { key: 'forfait', label: 'Forfait', type: 'money' },
        { key: 'tva', label: 'TVA (%)', type: 'number' },
        {
          key: 'montantHT',
          label: 'Montant hors taxes',
          type: 'money',
          helpText: 'À renseigner si vous l’avez calculé.'
        },
        { key: 'montantTTC', label: 'Montant toutes taxes comprises', type: 'money' },
        {
          key: 'fraisAnnexes',
          label: 'Frais annexes',
          type: 'multiselect',
          allowOther: true,
          options: options(['Visites', 'Photos / vidéo', 'Publicité', 'Rédaction d’actes', 'État des lieux'])
        },
        { key: 'validite', label: 'Valable jusqu’au', type: 'date', required: true },
        {
          key: 'payeur',
          label: 'À la charge de',
          type: 'select',
          options: options(['Vendeur', 'Acquéreur', 'Propriétaire', 'Locataire', 'Partage'])
        }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Devis de commission',
    subtitle: 'N° {{number}}',
    sections: [
      {
        heading: 'Client et opération',
        blocks: [
          rows(personRows('contact')),
          rows([
            { label: 'Opération', value: '{{values.typeOperation}}' },
            ...PROPERTY_ROWS,
            filledRow('À la charge de', 'values.payeur')
          ])
        ]
      },
      {
        heading: 'Base de calcul',
        blocks: [
          rows([
            { label: 'Montant de référence', value: '{{values.montantReference | money}}' },
            { label: 'Taux', value: '{{values.taux}} %', showIf: { path: 'values.taux', filled: true } },
            { label: 'Forfait', value: '{{values.forfait | money}}', showIf: { path: 'values.forfait', filled: true } },
            { label: 'TVA', value: '{{values.tva}} %', showIf: { path: 'values.tva', filled: true } }
          ])
        ]
      },
      {
        heading: 'Montant',
        blocks: [
          {
            type: 'table',
            columns: ['Hors taxes', 'Toutes taxes comprises'],
            rows: [
              [
                '{{values.montantHT | money | default:à compléter}}',
                '{{values.montantTTC | money | default:à compléter}}'
              ]
            ]
          }
        ]
      },
      {
        heading: 'Frais annexes',
        showIf: { path: 'values.fraisAnnexes', filled: true },
        blocks: [para('Frais annexes : {{values.fraisAnnexes | list}}.')]
      },
      {
        heading: 'Validité et acceptation',
        blocks: [
          para(
            'Ce devis est valable jusqu’au {{values.validite | date}}. Son acceptation se fait par retour daté et signé, précédé de la mention « Bon pour accord ».'
          )
        ]
      }
    ],
    signatures: [
      { role: 'Pour l’agence', name: '{{agency.name}}' },
      { role: 'Bon pour accord (le client)', name: '{{contact.fullName}}' }
    ],
    closing: `Établi le {{today | date}}. ${MODEL_MENTION}`
  }
};

const ficheSuiviVisite: EngineDefinition = {
  key: 'promo-fiche-suivi-visite',
  categoryKey: 'promotion',
  label: 'Fiche de suivi de visite',
  description:
    'Trace le retour d’un prospect après la visite d’un bien et la suite donnée : impression, objections, décision et relance.',
  keywords: ['suivi de visite', 'retour de visite', 'visite', 'prospect', 'objections', 'relance', 'décision'],
  requiredPermission: 'PROPERTIES_VISITS_SCHEDULE',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('property', 'Bien visité', true),
    entityStep('contact', 'Visiteur', true),
    entityStep('user', 'Agent (facultatif)', false),
    {
      kind: 'form',
      key: 'suivi',
      label: 'Retour de visite',
      fields: [
        { key: 'dateVisite', label: 'Date de la visite', type: 'date', required: true, prefill: 'today' },
        {
          key: 'impression',
          label: 'Impression',
          type: 'select',
          required: true,
          options: options(['Très bonne', 'Bonne', 'Mitigée', 'Mauvaise'])
        },
        {
          key: 'pointsPositifs',
          label: 'Points positifs',
          type: 'multiselect',
          allowOther: true,
          options: options(['Emplacement', 'Prix', 'Volumes', 'Luminosité', 'État', 'Équipements'])
        },
        {
          key: 'objections',
          label: 'Objections',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Prix trop élevé',
            'Bruit',
            'Travaux à prévoir',
            'Éloignement',
            'Taille',
            'Financement',
            'Titre foncier'
          ])
        },
        {
          key: 'decision',
          label: 'Suite donnée',
          type: 'select',
          required: true,
          options: options(['Offre', 'Seconde visite', 'En réflexion', 'Abandon'])
        },
        { key: 'prochaineRelance', label: 'Prochaine relance', type: 'date' },
        { key: 'commentaire', label: 'Commentaire', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Fiche de suivi de visite',
    subtitle: '{{contact.fullName}}',
    sections: [
      {
        heading: 'Visite',
        blocks: [
          rows([
            { label: 'Date de la visite', value: '{{values.dateVisite | date}}' },
            { label: 'Visiteur', value: '{{contact.fullName}}' },
            filledRow('Téléphone', 'contact.phone'),
            { label: 'Agent', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } }
          ]),
          rows(PROPERTY_ROWS)
        ]
      },
      {
        heading: 'Impression',
        blocks: [
          rows([{ label: 'Impression générale', value: '{{values.impression}}' }]),
          para('Points positifs : {{values.pointsPositifs | list}}.', {
            showIf: { path: 'values.pointsPositifs', filled: true }
          })
        ]
      },
      {
        heading: 'Objections',
        showIf: { path: 'values.objections', filled: true },
        blocks: [para('Objections exprimées : {{values.objections | list}}.')]
      },
      {
        heading: 'Décision',
        blocks: [
          rows([{ label: 'Suite donnée', value: '{{values.decision}}' }]),
          para('{{values.commentaire}}', { showIf: { path: 'values.commentaire', filled: true } })
        ]
      },
      {
        heading: 'Relance',
        showIf: { path: 'values.prochaineRelance', filled: true },
        blocks: [para('Prochaine relance prévue le {{values.prochaineRelance | date}}.')]
      }
    ],
    closing: 'Fiche établie le {{today | date}} par {{agency.name}}. Document interne.'
  }
};

const grillePrixProgramme: EngineDefinition = {
  key: 'promo-grille-prix-programme',
  categoryKey: 'promotion',
  label: 'Grille de prix de programme',
  description:
    'Tableau des lots d’un programme avec type, surface, étage, prix et disponibilité, accompagné des conditions de paiement et de la validité des prix.',
  keywords: ['grille de prix', 'tarifs', 'programme', 'lots', 'prix au m²', 'disponibilité', 'remises de lancement'],
  requiredPermission: 'PROPERTIES_VIEW',
  voidPermission: 'PROPERTIES_EDIT',
  steps: [
    entityStep('property', 'Programme ou site', true),
    {
      kind: 'form',
      key: 'grille',
      label: 'Grille',
      fields: [
        { key: 'programme', label: 'Programme', type: 'text', required: true, prefill: 'property.title' },
        { key: 'dateGrille', label: 'Date de la grille', type: 'date', required: true, prefill: 'today' },
        {
          key: 'typeLots',
          label: 'Types de lots',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options(LOT_TYPES)
        },
        { key: 'prixMetreCarre', label: 'Prix moyen au m²', type: 'money' },
        {
          key: 'lignesLots',
          label: 'Lots et prix',
          type: 'textarea',
          helpText:
            'Une ligne par lot : n° du lot, type, surface, étage, prix, disponibilité. Laissez vide pour compléter le tableau à la main.'
        },
        { key: 'inclureStatut', label: 'Afficher la disponibilité', type: 'checkbox', default: true },
        { key: 'conditionsPaiement', label: 'Conditions de paiement', type: 'textarea' },
        { key: 'remisesLancement', label: 'Remises de lancement', type: 'textarea' },
        { key: 'validite', label: 'Validité des prix', type: 'date' },
        { key: 'mentions', label: 'Mentions', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Grille de prix',
    subtitle: '{{values.programme}}',
    sections: [
      {
        heading: 'Programme et date',
        blocks: [
          rows([
            { label: 'Programme', value: '{{values.programme}}' },
            { label: 'Date de la grille', value: '{{values.dateGrille | date}}' },
            filledRow('Adresse', 'property.address'),
            { label: 'Types de lots', value: '{{values.typeLots | list}}' },
            {
              label: 'Prix moyen au m²',
              value: '{{values.prixMetreCarre | money}}',
              showIf: { path: 'values.prixMetreCarre', filled: true }
            }
          ])
        ]
      },
      {
        heading: 'Tableau des lots',
        blocks: [
          para('{{values.lignesLots}}', { align: 'left', showIf: { path: 'values.lignesLots', filled: true } }),
          {
            type: 'table',
            showIf: {
              all: [
                { path: 'values.lignesLots', filled: false },
                { path: 'values.inclureStatut', equals: true }
              ]
            },
            columns: ['Lot', 'Type', 'Surface (m²)', 'Étage', 'Prix', 'Disponibilité'],
            rows: blankRows(6, 10)
          },
          {
            type: 'table',
            showIf: {
              all: [
                { path: 'values.lignesLots', filled: false },
                { path: 'values.inclureStatut', notEquals: true }
              ]
            },
            columns: ['Lot', 'Type', 'Surface (m²)', 'Étage', 'Prix'],
            rows: blankRows(5, 10)
          },
          para('Colonne « Disponibilité » : indiquer disponible, réservé ou vendu.', {
            showIf: { path: 'values.inclureStatut', equals: true }
          })
        ]
      },
      {
        heading: 'Conditions de paiement',
        showIf: { path: 'values.conditionsPaiement', filled: true },
        blocks: [para('{{values.conditionsPaiement}}')]
      },
      {
        heading: 'Remises de lancement',
        showIf: { path: 'values.remisesLancement', filled: true },
        blocks: [para('{{values.remisesLancement}}')]
      },
      {
        heading: 'Validité',
        blocks: [
          para('Prix valables jusqu’au {{values.validite | date}}.', {
            showIf: { path: 'values.validite', filled: true }
          }),
          para('Prix donnés à titre indicatif, sous réserve de modification et de disponibilité.', {
            showIf: { path: 'values.validite', filled: false }
          }),
          para('{{values.mentions}}', { showIf: { path: 'values.mentions', filled: true } })
        ]
      }
    ],
    closing: FOOTER
  }
};

const relanceCommerciale: EngineDefinition = {
  key: 'promo-relance-commerciale',
  categoryKey: 'promotion',
  label: 'Relance commerciale',
  description:
    'Courrier ou message de relance adressé à un prospect après une visite, une offre ou un contact resté sans réponse.',
  keywords: ['relance', 'relance commerciale', 'prospect', 'suivi', 'offre', 'courrier', 'message'],
  requiredPermission: 'CRM_ACTIVITIES_CREATE',
  viewPermission: 'CRM_ACTIVITIES_VIEW',
  steps: [
    entityStep('contact', 'Destinataire', true),
    entityStep('property', 'Bien concerné (facultatif)', false),
    entityStep('user', 'Expéditeur (facultatif)', false),
    {
      kind: 'form',
      key: 'relance',
      label: 'Relance',
      fields: [
        {
          key: 'motifRelance',
          label: 'Motif',
          type: 'select',
          required: true,
          allowOther: true,
          options: options([
            'Après visite',
            'Après offre',
            'Sans nouvelles',
            'Nouveau bien',
            'Baisse de prix',
            'Fin de validité de l’offre',
            'Échéance de réservation'
          ])
        },
        {
          key: 'canal',
          label: 'Canal',
          type: 'select',
          required: true,
          options: options(['E-mail', 'SMS', 'WhatsApp', 'Courrier'])
        },
        {
          key: 'ton',
          label: 'Ton',
          type: 'select',
          default: 'Cordial',
          options: options(['Cordial', 'Formel', 'Urgent'])
        },
        { key: 'proposition', label: 'Proposition faite', type: 'textarea' },
        { key: 'dateLimite', label: 'Date limite de réponse', type: 'date' },
        { key: 'rangRelance', label: 'Numéro de relance', type: 'number', default: 1 }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Relance commerciale',
    subtitle: 'Objet : {{values.motifRelance}}',
    sections: [
      {
        blocks: [
          rows([
            { label: 'Destinataire', value: '{{contact.fullName}}' },
            { label: 'Canal d’envoi', value: '{{values.canal}}' },
            { label: 'Date', value: '{{today | date}}' },
            {
              label: 'Relance n°',
              value: '{{values.rangRelance}}',
              showIf: { path: 'values.rangRelance', filled: true }
            }
          ]),
          para('Madame, Monsieur,', { align: 'left', showIf: { path: 'values.ton', equals: 'Formel' } }),
          para('Bonjour {{contact.fullName}},', { align: 'left', showIf: { path: 'values.ton', notEquals: 'Formel' } }),
          para(
            'Nous revenons vers vous au sujet du bien suivant : {{property.title}} ({{property.address | default:adresse non précisée}}).',
            { showIf: { path: 'property.id', filled: true } }
          ),
          para('Cette relance fait suite au motif suivant : {{values.motifRelance}}.'),
          para('Nous vous proposons : {{values.proposition}}', {
            showIf: { path: 'values.proposition', filled: true }
          }),
          para('Nous vous remercions de nous faire connaître votre réponse avant le {{values.dateLimite | date}}.', {
            showIf: { path: 'values.dateLimite', filled: true }
          }),
          para('Votre réponse rapide nous permettra de réserver votre dossier dans les meilleures conditions.', {
            showIf: { path: 'values.ton', equals: 'Urgent' }
          }),
          para('Nous restons à votre disposition pour tout renseignement.'),
          para('Cordialement,', { align: 'left' })
        ]
      },
      commercialContactSection('Nos coordonnées')
    ],
    closing: FOOTER
  }
};

// ===========================================================================
// P3
// ===========================================================================

const bilanCampagne: EngineDefinition = {
  key: 'promo-bilan-campagne',
  categoryKey: 'promotion',
  label: 'Bilan de campagne de commercialisation',
  description:
    'Synthèse des résultats d’une campagne : canaux utilisés, contacts, visites, offres, ventes, budget, analyse et enseignements.',
  keywords: ['bilan de campagne', 'campagne', 'marketing', 'résultats', 'canaux', 'contacts', 'budget'],
  requiredPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('property', 'Bien ou programme (facultatif)', false),
    entityStep('user', 'Responsable (facultatif)', false),
    {
      kind: 'form',
      key: 'campagne',
      label: 'Campagne',
      fields: [
        { key: 'campagne', label: 'Nom de la campagne', type: 'text', required: true },
        { key: 'periodeDebut', label: 'Début', type: 'date', required: true },
        { key: 'periodeFin', label: 'Fin', type: 'date', required: true },
        {
          key: 'canaux',
          label: 'Canaux utilisés',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options(MARKETING_CHANNELS)
        },
        { key: 'budget', label: 'Budget dépensé', type: 'money' },
        { key: 'nbContacts', label: 'Contacts générés', type: 'number' },
        { key: 'nbVisites', label: 'Visites', type: 'number' },
        { key: 'nbOffres', label: 'Offres', type: 'number' },
        { key: 'nbVentes', label: 'Ventes / locations conclues', type: 'number' },
        { key: 'analyse', label: 'Analyse et enseignements', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Bilan de campagne',
    subtitle: '{{values.campagne}}',
    sections: [
      {
        heading: 'Cadre de la campagne',
        blocks: [
          rows([
            { label: 'Campagne', value: '{{values.campagne}}' },
            { label: 'Période', value: 'du {{values.periodeDebut | date}} au {{values.periodeFin | date}}' },
            filledRow('Bien ou programme', 'property.title'),
            { label: 'Responsable', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } }
          ])
        ]
      },
      { heading: 'Canaux', blocks: [para('Canaux utilisés : {{values.canaux | list}}.')] },
      {
        heading: 'Résultats chiffrés',
        blocks: [
          {
            type: 'table',
            columns: ['Indicateur', 'Résultat'],
            rows: [
              ['Budget dépensé', '{{values.budget | money | default:non renseigné}}'],
              ['Contacts générés', '{{values.nbContacts | default:non renseigné}}'],
              ['Visites', '{{values.nbVisites | default:non renseigné}}'],
              ['Offres', '{{values.nbOffres | default:non renseigné}}'],
              ['Ventes / locations conclues', '{{values.nbVentes | default:non renseigné}}']
            ]
          }
        ]
      },
      {
        heading: 'Analyse et recommandations',
        showIf: { path: 'values.analyse', filled: true },
        blocks: [para('{{values.analyse}}')]
      }
    ],
    closing: FOOTER
  }
};

const courrierProspection: EngineDefinition = {
  key: 'promo-courrier-prospection',
  categoryKey: 'promotion',
  label: 'Courrier de prospection',
  description:
    'Courrier d’approche auprès de propriétaires, d’investisseurs ou d’entreprises pour obtenir un mandat ou présenter un programme.',
  keywords: [
    'courrier de prospection',
    'prospection',
    'lettre',
    'propriétaires',
    'investisseurs',
    'mandat',
    'programme'
  ],
  requiredPermission: 'CRM_ACTIVITIES_CREATE',
  viewPermission: 'CRM_ACTIVITIES_VIEW',
  steps: [
    entityStep('contact', 'Destinataire (facultatif)', false),
    entityStep('user', 'Signataire (facultatif)', false),
    {
      kind: 'form',
      key: 'courrier',
      label: 'Courrier',
      fields: [
        {
          key: 'cible',
          label: 'Cible',
          type: 'select',
          required: true,
          options: options(['Propriétaires', 'Investisseurs', 'Diaspora', 'Entreprises', 'Syndics / copropriété'])
        },
        {
          key: 'offre',
          label: 'Offre présentée',
          type: 'select',
          required: true,
          allowOther: true,
          options: options([
            'Mandat de vente',
            'Mandat de gestion',
            'Programme neuf',
            'Estimation gratuite',
            'Recherche de bien'
          ])
        },
        { key: 'secteur', label: 'Secteur', type: 'text' },
        { key: 'argumentaire', label: 'Argumentaire', type: 'textarea', required: true },
        {
          key: 'appelAction',
          label: 'Appel à l’action',
          type: 'text',
          placeholder: 'Ex. nous contacter pour un rendez-vous'
        },
        { key: 'pieceJointe', label: 'Brochure jointe', type: 'checkbox' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Courrier de prospection',
    subtitle: 'Objet : {{values.offre}}',
    sections: [
      {
        blocks: [
          rows([
            { label: 'Destinataire', value: '{{contact.fullName}}', showIf: { path: 'contact.id', filled: true } },
            filledRow('Adresse', 'contact.address'),
            { label: 'Public visé', value: '{{values.cible}}' },
            filledRow('Secteur', 'values.secteur'),
            { label: 'Date', value: '{{today | date}}' }
          ]),
          para('Madame, Monsieur,', { align: 'left' }),
          para(
            'L’agence {{agency.name}} accompagne ses clients dans leurs projets immobiliers. Nous nous permettons de vous écrire pour vous présenter notre offre : {{values.offre}}.'
          ),
          para('{{values.argumentaire}}'),
          para('{{values.appelAction}}', { showIf: { path: 'values.appelAction', filled: true } }),
          para('Notre brochure est jointe à ce courrier.', { showIf: { path: 'values.pieceJointe', equals: true } }),
          para(
            'Dans l’attente de votre retour, nous vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.'
          )
        ]
      },
      commercialContactSection('Nos coordonnées')
    ],
    signatures: [
      { role: 'Le signataire', name: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } },
      { role: 'Pour l’agence', name: '{{agency.name}}', showIf: { path: 'user.id', filled: false } }
    ],
    closing: FOOTER
  }
};

const planCommercialisation: EngineDefinition = {
  key: 'promo-plan-commercialisation',
  categoryKey: 'promotion',
  label: 'Plan de commercialisation',
  description:
    'Stratégie de mise sur le marché d’un bien ou d’un programme : cibles, positionnement prix, canaux, calendrier, budget et indicateurs de suivi.',
  keywords: ['plan de commercialisation', 'stratégie', 'marketing', 'cibles', 'canaux', 'calendrier', 'objectifs'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('property', 'Bien ou programme', true),
    entityStep('user', 'Responsable (facultatif)', false),
    {
      kind: 'form',
      key: 'plan',
      label: 'Plan',
      fields: [
        {
          key: 'cibles',
          label: 'Cibles',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options(['Primo-accédants', 'Investisseurs', 'Diaspora', 'Cadres', 'Entreprises', 'Familles'])
        },
        {
          key: 'positionnement',
          label: 'Positionnement prix',
          type: 'select',
          options: options(['Haut de gamme', 'Milieu de gamme', 'Accessible', 'Économique'])
        },
        {
          key: 'canaux',
          label: 'Canaux',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options(MARKETING_CHANNELS)
        },
        { key: 'objectifVentes', label: 'Objectif de ventes / lots', type: 'number' },
        { key: 'dateLancement', label: 'Lancement', type: 'date', required: true },
        { key: 'dateObjectif', label: 'Échéance de l’objectif', type: 'date' },
        { key: 'budgetMarketing', label: 'Budget marketing', type: 'money' },
        { key: 'actions', label: 'Actions clés', type: 'textarea' },
        {
          key: 'indicateurs',
          label: 'Indicateurs de suivi',
          type: 'multiselect',
          allowOther: true,
          options: options(['Contacts', 'Visites', 'Réservations', 'Ventes', 'Délai de vente'])
        }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Plan de commercialisation',
    subtitle: '{{property.title | default:Bien ou programme}}',
    sections: [
      {
        heading: 'Contexte et produit',
        blocks: [
          rows(PROPERTY_ROWS),
          rows([{ label: 'Responsable', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } }])
        ]
      },
      { heading: 'Cibles', blocks: [para('Cibles visées : {{values.cibles | list}}.')] },
      {
        heading: 'Prix',
        showIf: { path: 'values.positionnement', filled: true },
        blocks: [para('Positionnement prix : {{values.positionnement}}.')]
      },
      { heading: 'Canaux', blocks: [para('Canaux retenus : {{values.canaux | list}}.')] },
      {
        heading: 'Calendrier',
        blocks: [
          rows([
            { label: 'Lancement', value: '{{values.dateLancement | date}}' },
            {
              label: 'Échéance de l’objectif',
              value: '{{values.dateObjectif | date}}',
              showIf: { path: 'values.dateObjectif', filled: true }
            }
          ]),
          para('{{values.actions}}', { showIf: { path: 'values.actions', filled: true } })
        ]
      },
      {
        heading: 'Budget',
        showIf: { path: 'values.budgetMarketing', filled: true },
        blocks: [para('Budget marketing : {{values.budgetMarketing | money}}.')]
      },
      {
        heading: 'Objectifs et indicateurs',
        showIf: {
          any: [
            { path: 'values.objectifVentes', filled: true },
            { path: 'values.indicateurs', filled: true }
          ]
        },
        blocks: [
          para('Objectif : {{values.objectifVentes}} ventes ou lots.', {
            showIf: { path: 'values.objectifVentes', filled: true }
          }),
          para('Indicateurs de suivi : {{values.indicateurs | list}}.', {
            showIf: { path: 'values.indicateurs', filled: true }
          })
        ]
      }
    ],
    closing: FOOTER
  }
};

export const promotionDefinitions: DocumentDefinition[] = [
  // P1
  attestationReservation,
  echeancierAcquereur,
  fichePresentationBien,
  ficheQualificationProspect,
  offreCommerciale,
  // P2
  brochureProgramme,
  devisCommission,
  ficheSuiviVisite,
  grillePrixProgramme,
  relanceCommerciale,
  // P3
  bilanCampagne,
  courrierProspection,
  planCommercialisation
];
