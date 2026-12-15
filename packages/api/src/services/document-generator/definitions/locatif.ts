import type {
  BuiltinDocxDefinition,
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityStepDef,
  FieldDef,
  FormStepDef
} from '../types';

/**
 * Définitions de la catégorie « locatif » : quatre documents produits par le service DOCX
 * existant (`document-generation-service`) et un document produit par le moteur du générateur.
 */

const PERMISSION = 'RENTAL_DOCUMENTS_GENERATE';
// Même séparation que les routes d'origine : lire / télécharger = VIEW, annuler = EDIT.
const VIEW_PERMISSION = 'RENTAL_DOCUMENTS_VIEW';
const VOID_PERMISSION = 'RENTAL_DOCUMENTS_EDIT';

const propertyStep: EntityStepDef = {
  kind: 'entity',
  key: 'property',
  entity: 'property',
  label: 'Bien',
  required: true
};

const leaseStep: EntityStepDef = {
  kind: 'entity',
  key: 'lease',
  entity: 'lease',
  label: 'Bail',
  required: true,
  dependsOn: 'property'
};

const titleField: FieldDef = {
  key: 'title',
  label: 'Intitulé du document',
  type: 'text',
  required: false,
  helpText: 'Laissez vide pour utiliser l’intitulé habituel.'
};

const optionsStep = (fields: FieldDef[]) => ({ kind: 'form' as const, key: 'options', label: 'Options', fields });

const leaseHabitation: BuiltinDocxDefinition = {
  key: 'lease-habitation',
  categoryKey: 'locatif',
  label: 'Bail d’habitation',
  description:
    'Contrat de location d’un logement à usage d’habitation (appartement, villa, studio, chambre), rempli avec les données du bien et du bail. Pour un local professionnel ou commercial, choisissez « Bail commercial ».',
  keywords: [
    'bail',
    'bail d’habitation',
    'bail d habitation',
    'bail habitation',
    'contrat de location',
    'location',
    'logement',
    'appartement',
    'villa',
    'locataire',
    'habitation'
  ],
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps: [propertyStep, leaseStep, optionsStep([titleField])],
  formats: ['docx'],
  source: 'builtin-docx-template',
  builtin: { docType: 'LEASE_HABITATION', leaseStepKey: 'lease' }
};

const leaseCommercial: BuiltinDocxDefinition = {
  key: 'lease-commercial',
  categoryKey: 'locatif',
  label: 'Bail commercial',
  description:
    'Contrat de location d’un local à usage commercial, professionnel ou de bureau (boutique, magasin, entrepôt, bureau), rempli avec les données du bien et du bail. Pour un logement, choisissez « Bail d’habitation ».',
  keywords: [
    'bail',
    'bail commercial',
    'contrat de location commerciale',
    'local commercial',
    'boutique',
    'magasin',
    'bureau',
    'bureaux',
    'entrepôt',
    'entrepot',
    'professionnel',
    'locataire'
  ],
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps: [propertyStep, leaseStep, optionsStep([titleField])],
  formats: ['docx'],
  source: 'builtin-docx-template',
  builtin: { docType: 'LEASE_COMMERCIAL', leaseStepKey: 'lease' }
};

const rentReceipt: BuiltinDocxDefinition = {
  key: 'rent-receipt',
  categoryKey: 'locatif',
  label: 'Quittance de loyer',
  description:
    'Quittance attestant le paiement du loyer. Elle est établie pour le dernier paiement encaissé du bail choisi.',
  keywords: [
    'quittance',
    'quittance de loyer',
    'reçu',
    'recu',
    'reçu de loyer',
    'recu de loyer',
    'paiement',
    'loyer',
    'locataire'
  ],
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps: [propertyStep, leaseStep, optionsStep([titleField])],
  formats: ['docx'],
  source: 'builtin-docx-template',
  builtin: { docType: 'RENT_RECEIPT', leaseStepKey: 'lease' }
};

const rentStatement: BuiltinDocxDefinition = {
  key: 'rent-statement',
  categoryKey: 'locatif',
  label: 'Relevé de loyer',
  description: 'Relevé des loyers et des paiements d’un bail sur la période choisie.',
  keywords: [
    'relevé',
    'releve',
    'relevé de loyer',
    'releve de loyer',
    'relevé de compte',
    'releve de compte',
    'loyers',
    'paiements',
    'historique',
    'situation',
    'locataire'
  ],
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps: [
    propertyStep,
    leaseStep,
    optionsStep([
      {
        key: 'startDate',
        label: 'Début de la période',
        type: 'date',
        required: true,
        prefill: 'lease.startDate'
      },
      {
        key: 'endDate',
        label: 'Fin de la période',
        type: 'date',
        required: true,
        prefill: 'today'
      },
      titleField
    ])
  ],
  formats: ['docx'],
  source: 'builtin-docx-template',
  builtin: {
    docType: 'RENT_STATEMENT',
    leaseStepKey: 'lease',
    params: { startDate: 'startDate', endDate: 'endDate' }
  }
};

const NOTICE_REASONS = [
  'Fin de projet',
  'Mutation professionnelle',
  'Achat d’un logement',
  'Raisons familiales',
  'Raisons financières',
  'Autre'
];

const leaseNoticeTenant: EngineDefinition = {
  key: 'lease-notice-tenant',
  categoryKey: 'locatif',
  label: 'Préavis de départ du locataire',
  description:
    'Lettre par laquelle le locataire informe l’agence de son départ et donne congé du bien loué. Elle rappelle le bail, la date de départ souhaitée, la durée du préavis et demande l’état des lieux de sortie.',
  keywords: [
    'préavis',
    'preavis',
    'congé',
    'conge',
    'départ',
    'depart',
    'résiliation',
    'resiliation',
    'lettre de préavis',
    'lettre de preavis',
    'lettre de congé',
    'fin de bail',
    'déménagement',
    'demenagement',
    'locataire'
  ],
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps: [
    propertyStep,
    leaseStep,
    {
      kind: 'form',
      key: 'notice',
      label: 'Préavis',
      fields: [
        { key: 'noticeDate', label: 'Date de la lettre', type: 'date', required: true, prefill: 'today' },
        { key: 'departureDate', label: 'Date de départ souhaitée', type: 'date', required: true },
        { key: 'noticePeriod', label: 'Durée du préavis', type: 'text', default: '3 mois' },
        {
          key: 'reason',
          label: 'Motif du congé',
          type: 'select',
          // Le libellé sert de valeur : le moteur n'affiche que la valeur choisie.
          options: NOTICE_REASONS.map(reason => ({ value: reason, label: reason }))
        },
        {
          key: 'reasonDetails',
          label: 'Précisez le motif',
          type: 'textarea',
          showIf: { field: 'reason', equals: 'Autre' }
        },
        {
          key: 'forwardingAddress',
          label: 'Nouvelle adresse (facultatif)',
          type: 'text',
          helpText: 'Adresse où envoyer le courrier et le dépôt de garantie.'
        }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Lettre de préavis de départ',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      {
        heading: 'Expéditeur',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Nom', value: '{{lease.renterName}}' },
              {
                label: 'Adresse',
                value: '{{lease.renterAddress}}',
                showIf: { path: 'lease.renterAddress', filled: true }
              },
              {
                label: 'Adresse',
                value: '{{property.address}}',
                showIf: {
                  all: [
                    { path: 'lease.renterAddress', filled: false },
                    { path: 'property.address', filled: true }
                  ]
                }
              },
              {
                label: 'Téléphone',
                value: '{{lease.renterPhone}}',
                showIf: { path: 'lease.renterPhone', filled: true }
              },
              {
                label: 'E-mail',
                value: '{{lease.renterEmail}}',
                showIf: { path: 'lease.renterEmail', filled: true }
              }
            ]
          }
        ]
      },
      {
        heading: 'Destinataire',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Agence', value: '{{agency.name}}' },
              { label: 'Adresse', value: '{{agency.address}}', showIf: { path: 'agency.address', filled: true } }
            ]
          }
        ]
      },
      {
        blocks: [
          {
            type: 'paragraph',
            align: 'right',
            text: 'Fait à {{agency.city}}, le {{values.noticeDate | date}}',
            showIf: { path: 'agency.city', filled: true }
          },
          {
            type: 'paragraph',
            align: 'right',
            text: 'Le {{values.noticeDate | date}}',
            showIf: { path: 'agency.city', filled: false }
          },
          {
            type: 'paragraph',
            bold: true,
            text: 'Objet : préavis de départ du bien situé {{property.address | default:à l’adresse indiquée au bail}}'
          },
          { type: 'paragraph', text: 'Madame, Monsieur,' },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je soussigné(e) {{lease.renterName}}, locataire du bien « {{property.title | default:désigné au bail}} » situé {{property.address | default:à l’adresse indiquée au bail}}, loué par le bail n° {{lease.number}}, vous informe par la présente de ma décision de mettre fin à ce bail.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je vous notifie donc mon départ à compter du {{values.departureDate | date}}. Le préavis applicable est de {{values.noticePeriod | default:trois mois}}.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Motif du congé : {{values.reason}}.',
            showIf: {
              all: [
                { path: 'values.reason', filled: true },
                { path: 'values.reason', notEquals: 'Autre' }
              ]
            }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Motif du congé : {{values.reasonDetails}}',
            showIf: {
              all: [
                { path: 'values.reason', equals: 'Autre' },
                { path: 'values.reasonDetails', filled: true }
              ]
            }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je vous prie de bien vouloir convenir avec moi d’une date pour l’état des lieux de sortie, afin que je puisse vous remettre les clés du bien en bon ordre.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je vous demande également de procéder, après l’état des lieux de sortie, à la restitution du dépôt de garantie de {{lease.securityDepositAmount | money}}, sous réserve des sommes éventuellement dues.',
            showIf: { path: 'lease.securityDepositAmount', filled: true }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je vous demande également de procéder, après l’état des lieux de sortie, à la restitution du dépôt de garantie, sous réserve des sommes éventuellement dues.',
            showIf: { path: 'lease.securityDepositAmount', filled: false }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Ma nouvelle adresse, à laquelle vous pourrez m’écrire, est la suivante : {{values.forwardingAddress}}.',
            showIf: { path: 'values.forwardingAddress', filled: true }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je vous remercie de bien vouloir m’accuser réception de la présente lettre.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Dans l’attente, je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le locataire', name: '{{lease.renterName}}' },
      { role: 'Accusé de réception de l’agence', name: '{{agency.name}}' }
    ],
    closing: 'Lettre établie le {{values.noticeDate | date}}.'
  }
};

// ---------------------------------------------------------------------------
// Aides de rédaction communes aux modèles du moteur (lot 2)
// ---------------------------------------------------------------------------

const MODEL_NOTICE = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';

/** Le libellé sert de valeur : le moteur n’imprime que la valeur choisie d’une liste. */
const choices = (labels: string[]) => labels.map(label => ({ value: label, label }));

const has = (path: string): EngineCondition => ({ path, filled: true });
const lacks = (path: string): EngineCondition => ({ path, filled: false });

const fText = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'text',
  ...extra
});
const fArea = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'textarea',
  ...extra
});
const fDate = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'date',
  ...extra
});
const fMoney = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'money',
  ...extra
});
const fNumber = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'number',
  ...extra
});
const fCheck = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'checkbox',
  ...extra
});
const fSelect = (key: string, label: string, labels: string[], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'select',
  options: choices(labels),
  ...extra
});
const fMulti = (key: string, label: string, labels: string[], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'multiselect',
  options: choices(labels),
  ...extra
});
const formStep = (key: string, label: string, fields: FieldDef[]): FormStepDef => ({
  kind: 'form',
  key,
  label,
  fields
});

const dateDocField = fDate('dateDocument', 'Date du document', { required: true, prefill: 'today' });
const lieuField = fText('lieuSignature', 'Lieu d’établissement', { required: true, prefill: 'agency.city' });

const PAYMENT_MODES = [
  'Espèces',
  'Virement bancaire',
  'Chèque',
  'Orange Money',
  'MTN MoMo',
  'Moov Money',
  'Wave',
  'Dépôt en banque'
];
const DURATIONS = ['1 an', '2 ans', '3 ans', '6 ans', '9 ans', 'Durée indéterminée'];
const PERIODICITIES = ['Mensuelle', 'Trimestrielle', 'Semestrielle', 'Annuelle'];
const CHARGES = [
  'Eau',
  'Électricité',
  'Gardiennage',
  'Ramassage des ordures',
  'Entretien des parties communes',
  'Ascenseur',
  'Groupe électrogène',
  'Internet / TV',
  'Climatisation'
];
const FILE_DOCUMENTS = [
  'Carte nationale d’identité',
  'Passeport',
  'Carte de séjour / résidence',
  'Photos d’identité',
  '3 derniers bulletins de salaire',
  'Attestation de travail',
  'Contrat de travail',
  'Relevés bancaires (3 mois)',
  'Justificatif de domicile',
  'Quittances du logement précédent',
  'Extrait RCCM',
  'Déclaration fiscale d’existence',
  'Statuts de la société',
  'Pièces d’identité et revenus du garant',
  'Certificat de résidence',
  'Attestation de l’ancien bailleur'
];
const NOTIFICATION_MODES = [
  'Commissaire de justice',
  'Remise contre décharge',
  'Lettre recommandée avec accusé de réception'
];

const p = (text: string, showIf?: EngineCondition): EngineBlock =>
  showIf ? { type: 'paragraph', text, align: 'justify', showIf } : { type: 'paragraph', text, align: 'justify' };
const pb = (text: string, showIf?: EngineCondition): EngineBlock =>
  showIf ? { type: 'paragraph', text, bold: true, showIf } : { type: 'paragraph', text, bold: true };
const pr = (text: string, showIf?: EngineCondition): EngineBlock =>
  showIf ? { type: 'paragraph', text, align: 'right', showIf } : { type: 'paragraph', text, align: 'right' };
const bullets = (items: string[], showIf?: EngineCondition): EngineBlock =>
  showIf ? { type: 'list', items, showIf } : { type: 'list', items };
/** Couples libellé / valeur : le 3e élément (chemin) masque la ligne quand la valeur manque. */
const kv = (...rows: Array<[string, string, string?]>): EngineBlock => ({
  type: 'keyValue',
  rows: rows.map(([label, value, path]) => (path ? { label, value, showIf: has(path) } : { label, value }))
});
const sec = (heading: string | undefined, ...blocks: EngineBlock[]): EngineSection =>
  heading ? { heading, blocks } : { blocks };
/** Articles numérotés dans l’ordre : « Article 1 — Titre ». */
const articles = (items: Array<[string, ...EngineBlock[]]>): EngineSection[] =>
  items.map(([title, ...blocks], index) => ({ heading: `Article ${index + 1} — ${title}`, blocks }));

const leaseSteps: EntityStepDef[] = [propertyStep, leaseStep];

const signatureOwner = (role: string): EngineSignature[] => [
  { role, name: '{{lease.ownerName}}', showIf: has('lease.ownerName') },
  { role: `${role} (représenté par l’agence)`, name: '{{agency.name}}', showIf: lacks('lease.ownerName') }
];
/** Variante pour un bailleur choisi par une étape « owner » facultative (aucun bail). */
const signatureOwnerEntity = (role: string): EngineSignature[] => [
  { role, name: '{{owner.fullName}}', showIf: has('owner.fullName') },
  { role: `${role} (représenté par l’agence)`, name: '{{agency.name}}', showIf: lacks('owner.fullName') }
];
const signatureTenant = (role: string): EngineSignature => ({ role, name: '{{lease.renterName}}' });

const landlordRows = kv(
  ['Nom', '{{lease.ownerName}}', 'lease.ownerName'],
  ['Agence gestionnaire (mandataire)', '{{agency.name}}'],
  ['Téléphone', '{{lease.ownerPhone}}', 'lease.ownerPhone'],
  ['E-mail', '{{lease.ownerEmail}}', 'lease.ownerEmail']
);
const tenantRows = kv(
  ['Nom', '{{lease.renterName}}'],
  ['Adresse', '{{lease.renterAddress}}', 'lease.renterAddress'],
  ['Téléphone', '{{lease.renterPhone}}', 'lease.renterPhone'],
  ['E-mail', '{{lease.renterEmail}}', 'lease.renterEmail']
);
const propertyRows = kv(
  ['Désignation', '{{property.title}}', 'property.title'],
  ['Adresse', '{{property.address}}', 'property.address'],
  ['Type de bien', '{{property.type}}', 'property.type'],
  ['Surface', '{{property.surface}} m²', 'property.surface'],
  ['Nombre de pièces', '{{property.rooms}}', 'property.rooms'],
  ['Référence', '{{property.reference}}', 'property.reference']
);
const leaseRefRows = kv(
  ['Bail n°', '{{lease.number}}', 'lease.number'],
  ['Date de début', '{{lease.startDate | date}}', 'lease.startDate'],
  ['Date de fin', '{{lease.endDate | date}}', 'lease.endDate'],
  ['Loyer', '{{lease.rentAmount | money}}', 'lease.rentAmount'],
  ['Charges', '{{lease.serviceChargeAmount | money}}', 'lease.serviceChargeAmount'],
  ['Dépôt de garantie', '{{lease.securityDepositAmount | money}}', 'lease.securityDepositAmount']
);

const partiesSection = (landlordTitle: string, tenantTitle: string): EngineSection =>
  sec('Les parties', pb(landlordTitle), landlordRows, pb(tenantTitle), tenantRows);

const agencySenderSection = sec(
  'Expéditeur',
  kv(
    ['Agence', '{{agency.name}}'],
    ['Adresse', '{{agency.address}}', 'agency.address'],
    ['Téléphone', '{{agency.phone}}', 'agency.phone'],
    ['E-mail', '{{agency.email}}', 'agency.email']
  )
);
const tenantAddresseeSection = sec(
  'Destinataire',
  kv(
    ['Nom', '{{lease.renterName}}'],
    ['Adresse', '{{lease.renterAddress}}', 'lease.renterAddress'],
    ['Adresse du bien loué', '{{property.address}}', 'property.address']
  )
);

/** « Fait à {{ville}}, le … » : la ville de l’agence si elle est connue, sinon la date seule. */
const placeDateByAgency = (dateExpr: string): EngineBlock[] => [
  pr(`Fait à {{agency.city}}, le ${dateExpr}`, has('agency.city')),
  pr(`Le ${dateExpr}`, lacks('agency.city'))
];
const placeDateByField = (dateField = 'values.dateDocument'): EngineBlock =>
  pr(`Fait à {{values.lieuSignature}}, le {{${dateField} | date}}`);

type EngineDocSpec = Pick<EngineDefinition, 'key' | 'label' | 'description' | 'keywords' | 'steps' | 'template'> & {
  permission?: string;
};

/** Définition du moteur : mêmes réglages pour tous les modèles de ce fichier. */
const engineDoc = (spec: EngineDocSpec): EngineDefinition => ({
  key: spec.key,
  categoryKey: 'locatif',
  label: spec.label,
  description: spec.description,
  keywords: spec.keywords,
  requiredPermission: spec.permission ?? PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps: spec.steps,
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: spec.template
});

// ---------------------------------------------------------------------------
// Priorité 1 : dépôt, cautionnement, congé, avenant, loyers
// ---------------------------------------------------------------------------

const depositReceipt = engineDoc({
  key: 'deposit-receipt',
  label: 'Reçu de dépôt de garantie',
  description:
    'Reçu des sommes versées par le locataire à l’entrée dans les lieux : dépôt de garantie, avance de loyer et frais éventuels, avec le mode de paiement et le détenteur des fonds.',
  keywords: ['dépôt de garantie', 'caution', 'avance', 'avance de loyer', 'reçu', 'entrée', 'locataire', 'versement'],
  permission: 'RENTAL_DEPOSITS_CREATE',
  steps: [
    ...leaseSteps,
    formStep('receipt', 'Sommes versées', [
      fMoney('montantDepot', 'Dépôt de garantie versé', { required: true, prefill: 'lease.securityDepositAmount' }),
      fMoney('montantAvance', 'Avance de loyer versée'),
      fMoney('fraisAgence', 'Frais d’agence (si prévus)'),
      fSelect('modePaiement', 'Mode de paiement', PAYMENT_MODES, { required: true }),
      fDate('datePaiement', 'Date de versement', { required: true, prefill: 'today' }),
      fText('referencePaiement', 'Référence de transaction'),
      fSelect('detenteur', 'Dépôt détenu par', ['Bailleur', 'Agence (compte séquestre)', 'Notaire'], {
        required: true
      }),
      lieuField
    ])
  ],
  template: {
    title: 'Reçu de dépôt de garantie',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      sec(
        'Parties',
        pb('Reçu établi par'),
        kv(
          ['Agence', '{{agency.name}}'],
          ['Bailleur', '{{lease.ownerName}}', 'lease.ownerName'],
          ['Téléphone', '{{agency.phone}}', 'agency.phone']
        ),
        pb('Versement effectué par le locataire'),
        tenantRows
      ),
      sec(
        'Bien loué',
        kv(
          ['Désignation', '{{property.title}}', 'property.title'],
          ['Adresse', '{{property.address}}', 'property.address'],
          ['Début du bail', '{{lease.startDate | date}}', 'lease.startDate'],
          ['Loyer', '{{lease.rentAmount | money}}', 'lease.rentAmount']
        )
      ),
      sec(
        'Sommes reçues',
        p(
          'Il est reconnu avoir reçu du locataire, à la date du {{values.datePaiement | date}}, les sommes suivantes :'
        ),
        kv(
          ['Dépôt de garantie', '{{values.montantDepot | money}}', 'values.montantDepot'],
          ['Avance de loyer', '{{values.montantAvance | money}}', 'values.montantAvance'],
          ['Frais d’agence', '{{values.fraisAgence | money}}', 'values.fraisAgence'],
          ['Mode de paiement', '{{values.modePaiement}}'],
          ['Référence', '{{values.referencePaiement}}', 'values.referencePaiement'],
          ['Sommes détenues par', '{{values.detenteur}}']
        )
      ),
      ...articles([
        [
          'Nature de chaque somme',
          p(
            'Le dépôt de garantie sert à couvrir les sommes dont le locataire pourrait rester redevable à la fin du bail (loyers, charges, réparations locatives). L’avance de loyer est imputée sur les loyers à échoir selon les stipulations du bail. Les frais d’agence rémunèrent la prestation de l’agence et ne sont pas remboursables, sauf accord contraire.'
          )
        ],
        [
          'Conditions de restitution',
          p(
            'Le dépôt de garantie est restitué au locataire après la remise des clés et l’état des lieux de sortie, dans le délai prévu par la réglementation en vigueur, déduction faite des sommes dues et justifiées. Un décompte des retenues éventuelles est remis au locataire.'
          )
        ],
        [
          'Absence d’intérêts',
          p('Le dépôt de garantie ne produit aucun intérêt au profit du locataire ni au profit du bailleur.')
        ]
      ])
    ],
    signatures: [signatureTenant('Le locataire (déposant)'), { role: 'Pour l’agence', name: '{{agency.name}}' }],
    closing:
      'Reçu établi à {{values.lieuSignature}}, le {{values.datePaiement | date}}. Le cumul de l’avance et du dépôt est à vérifier au regard des plafonds en vigueur. ' +
      MODEL_NOTICE
  }
});

const depositRefund = engineDoc({
  key: 'deposit-refund',
  label: 'Restitution du dépôt de garantie (décompte et retenues)',
  description:
    'Décompte de sortie : dépôt initial, retenues justifiées, solde à rendre au locataire ou à réclamer, avec le mode et la date de restitution.',
  keywords: ['restitution', 'dépôt de garantie', 'retenues', 'solde de tout compte', 'décompte', 'sortie', 'caution'],
  permission: 'RENTAL_DEPOSITS_EDIT',
  steps: [
    ...leaseSteps,
    formStep('refund', 'Décompte de sortie', [
      fDate('dateRemiseCles', 'Date de remise des clés', { required: true }),
      fMoney('montantDepot', 'Dépôt de garantie', { required: true, prefill: 'lease.securityDepositAmount' }),
      fMulti(
        'retenues',
        'Natures de retenue',
        [
          'Loyers impayés',
          'Charges impayées',
          'Facture d’eau impayée',
          'Facture d’électricité impayée',
          'Dégradations constatées',
          'Remise en propreté',
          'Peinture / revêtements',
          'Plomberie / sanitaires',
          'Réparations électriques',
          'Serrures / clés non rendues',
          'Vitres brisées',
          'Mobilier manquant ou détérioré',
          'Loyers de préavis non effectué'
        ],
        { allowOther: true }
      ),
      fMoney('montantRetenues', 'Total des retenues'),
      fArea('detailRetenues', 'Détail et justificatifs (un poste par ligne : libellé, montant)'),
      fCheck('devisJoints', 'Devis ou factures joints'),
      fMoney('soldeARestituer', 'Solde à restituer au locataire', {
        helpText: 'Dépôt de garantie diminué des retenues.'
      }),
      fMoney('insuffisance', 'Solde en faveur du bailleur (dépôt insuffisant)'),
      fSelect('modeRestitution', 'Mode de restitution', PAYMENT_MODES, { required: true }),
      fDate('dateRestitution', 'Date de restitution'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Décompte de restitution du dépôt de garantie',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection('Bailleur', 'Locataire sortant'),
      sec('Bien et bail', propertyRows, leaseRefRows),
      ...articles([
        [
          'Rappel du dépôt',
          p(
            'Le locataire a versé à l’entrée dans les lieux un dépôt de garantie de {{values.montantDepot | money}}, qui ne produit pas d’intérêts.'
          )
        ],
        [
          'Remise des clés',
          p(
            'Les clés du bien ont été remises le {{values.dateRemiseCles | date}}. L’état des lieux de sortie contradictoire a servi de base au présent décompte.'
          )
        ],
        [
          'Retenues justifiées',
          p(
            'Après déduction des sommes dues et dûment justifiées, les retenues suivantes sont opérées : {{values.retenues | list}}.',
            has('values.retenues')
          ),
          p('Aucune retenue n’est opérée sur le dépôt de garantie.', lacks('values.retenues')),
          p('Détail des postes :', has('values.detailRetenues')),
          p('{{values.detailRetenues}}', has('values.detailRetenues')),
          p('Total des retenues : {{values.montantRetenues | money}}.', has('values.montantRetenues')),
          p('Les devis ou factures justifiant ces retenues sont joints au présent décompte.', has('values.devisJoints'))
        ],
        [
          'Solde',
          p('Solde à restituer au locataire : {{values.soldeARestituer | money}}.', has('values.soldeARestituer')),
          p(
            'Le dépôt de garantie étant insuffisant pour couvrir les sommes dues, le locataire reste redevable au bailleur de {{values.insuffisance | money}}.',
            has('values.insuffisance')
          )
        ],
        [
          'Mode de remboursement',
          p(
            'La restitution s’effectue par {{values.modeRestitution}}, le {{values.dateRestitution | date}}.',
            has('values.dateRestitution')
          ),
          p('La restitution s’effectue par {{values.modeRestitution}}.', lacks('values.dateRestitution')),
          p(
            'Le locataire reconnaît que, sous réserve de ce qui précède, il ne lui reste rien à réclamer au titre du dépôt de garantie.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [...signatureOwner('Le bailleur'), signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

const guarantorDeed = engineDoc({
  key: 'guarantor-deed',
  label: 'Acte de cautionnement solidaire',
  description:
    'Engagement d’un tiers (la caution) de garantir le paiement des loyers et des obligations du locataire, solidairement ou simplement, avec montant, durée et mention manuscrite.',
  keywords: ['caution', 'cautionnement', 'garant', 'solidaire', 'engagement', 'sûreté'],
  permission: 'RENTAL_LEASES_CREATE',
  steps: [
    ...leaseSteps,
    { kind: 'entity', key: 'guarantor', entity: 'contact', label: 'Caution (garant)', required: true },
    formStep('deed', 'Engagement de la caution', [
      fSelect('typeCaution', 'Type de cautionnement', ['Solidaire', 'Simple'], {
        required: true,
        default: 'Solidaire'
      }),
      fMoney('montantMaximal', 'Montant maximal garanti'),
      fSelect(
        'dureeEngagement',
        'Durée de l’engagement',
        ['Durée du bail', 'Bail et renouvellements', 'Durée déterminée'],
        {
          required: true
        }
      ),
      fDate('dateFinEngagement', 'Fin de l’engagement', {
        showIf: { field: 'dureeEngagement', equals: 'Durée déterminée' }
      }),
      fMulti(
        'obligationsGaranties',
        'Obligations garanties',
        ['Loyers', 'Charges', 'Réparations locatives', 'Indemnités d’occupation', 'Frais de recouvrement'],
        { required: true }
      ),
      fText('profession', 'Profession de la caution'),
      fMoney('revenusMensuels', 'Revenus mensuels de la caution'),
      fCheck('mentionManuscrite', 'Mention manuscrite recueillie', { required: true }),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Acte de cautionnement',
    subtitle: 'Garantie du bail n° {{lease.number}}',
    sections: [
      sec(
        'Identité de la caution',
        kv(
          ['Nom', '{{contact.fullName}}'],
          ['Adresse', '{{contact.address}}', 'contact.address'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email'],
          ['Profession', '{{values.profession}}', 'values.profession'],
          ['Revenus mensuels', '{{values.revenusMensuels | money}}', 'values.revenusMensuels']
        )
      ),
      sec(
        'Bail garanti',
        kv(['Bailleur', '{{lease.ownerName}}', 'lease.ownerName'], ['Locataire cautionné', '{{lease.renterName}}']),
        propertyRows,
        leaseRefRows
      ),
      ...articles([
        [
          'Engagement',
          p(
            'La caution déclare se porter garante du paiement des sommes dues par le locataire au titre du bail désigné ci-dessus et s’engage à les régler au bailleur en cas de défaillance du locataire.'
          )
        ],
        [
          'Nature du cautionnement',
          p(
            'Le cautionnement est solidaire : la caution renonce au bénéfice de discussion, c’est-à-dire à exiger que le bailleur poursuive d’abord le locataire, ainsi qu’au bénéfice de division. Elle peut être poursuivie directement pour la totalité de la dette garantie.',
            { path: 'values.typeCaution', equals: 'Solidaire' }
          ),
          p(
            'Le cautionnement est simple : la caution conserve les bénéfices que la loi lui reconnaît, notamment le bénéfice de discussion, sauf disposition contraire du bail.',
            { path: 'values.typeCaution', equals: 'Simple' }
          )
        ],
        [
          'Montant et durée',
          p(
            'L’engagement de la caution est plafonné à {{values.montantMaximal | money}}, en principal et accessoires.',
            has('values.montantMaximal')
          ),
          p(
            'Le montant de l’engagement n’est pas plafonné, dans les limites prévues par la loi.',
            lacks('values.montantMaximal')
          ),
          p('Durée de l’engagement : {{values.dureeEngagement}}.'),
          p('L’engagement prend fin le {{values.dateFinEngagement | date}}.', has('values.dateFinEngagement'))
        ],
        ['Obligations garanties', p('Le cautionnement couvre : {{values.obligationsGaranties | list}}.')],
        [
          'Mention manuscrite',
          p(
            'Conformément à la réglementation applicable aux sûretés, la caution reproduit de sa main, avant de signer, la mention suivante : « Bon pour caution solidaire dans la limite de [montant en toutes lettres] pour la durée de [durée en toutes lettres] ».'
          ),
          p('Mention manuscrite de la caution : ________________________________________________'),
          p(
            'La mention manuscrite a été recueillie par l’agence au moment de la signature.',
            has('values.mentionManuscrite')
          )
        ],
        [
          'Information de la caution',
          p(
            'La caution reconnaît avoir pris connaissance du bail, de son loyer et de ses charges, et avoir été informée de l’étendue de son engagement. Le bailleur l’informe de tout défaut de paiement du locataire.'
          )
        ],
        [
          'Signature',
          p(
            'La signature de la caution est apposée devant le bailleur ou son représentant. Sa légalisation est recommandée afin de fixer la date et l’identité du signataire.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [
      { role: 'La caution', name: '{{contact.fullName}}' },
      ...signatureOwner('Le bailleur'),
      signatureTenant('Le locataire cautionné')
    ],
    closing: MODEL_NOTICE
  }
});

const landlordNoticeLeave = engineDoc({
  key: 'landlord-notice-leave',
  label: 'Congé donné par le bailleur',
  description:
    'Lettre de congé adressée au locataire par le bailleur : reprise du bien pour lui-même ou un proche, ou motif grave et légitime, avec date de libération et voies de contestation.',
  keywords: ['congé', 'bailleur', 'reprise', 'résiliation', 'motif', 'préavis', 'locataire', 'libération'],
  steps: [
    ...leaseSteps,
    formStep('notice', 'Congé', [
      fSelect(
        'motifConge',
        'Motif du congé',
        [
          'Reprise pour habiter personnellement',
          'Reprise pour un ascendant',
          'Reprise pour un descendant',
          'Reprise pour un allié (jusqu’au 3e degré)',
          'Loyers impayés',
          'Troubles de voisinage',
          'Sous-location ou cession non autorisée',
          'Changement d’usage des lieux',
          'Dégradations ou défaut d’entretien',
          'Travaux lourds ou démolition',
          'Autre motif grave et légitime'
        ],
        { required: true }
      ),
      fText('beneficiaireReprise', 'Bénéficiaire de la reprise (nom, lien de parenté)'),
      fDate('dateNotification', 'Date de notification', { required: true, prefill: 'today' }),
      fDate('dateReprise', 'Date de reprise / de libération', { required: true }),
      fNumber('dureePreavis', 'Durée du congé (mois)', { required: true, default: 3 }),
      fSelect('modeNotification', 'Mode de transmission', NOTIFICATION_MODES, { required: true }),
      fArea('detailsMotif', 'Détail et justificatifs du motif', { required: true }),
      fMoney('arriereLoyers', 'Montant des arriérés (si impayés)')
    ])
  ],
  template: {
    title: 'Congé donné par le bailleur',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      tenantAddresseeSection,
      sec(
        'Références du bail',
        kv(
          ['Bailleur', '{{lease.ownerName}}', 'lease.ownerName'],
          ['Bien', '{{property.title}}', 'property.title'],
          ['Adresse', '{{property.address}}', 'property.address'],
          ['Bail n°', '{{lease.number}}', 'lease.number'],
          ['Date de début', '{{lease.startDate | date}}', 'lease.startDate']
        )
      ),
      sec(
        undefined,
        ...placeDateByAgency('{{values.dateNotification | date}}'),
        pb('Objet : congé du bail du bien situé {{property.address | default:à l’adresse indiquée au bail}}'),
        p('Madame, Monsieur,'),
        p(
          'Agissant pour le compte du bailleur, nous vous notifions par la présente, par {{values.modeNotification}}, le congé du bail n° {{lease.number}} portant sur le bien « {{property.title | default:désigné au bail}} ».'
        )
      ),
      sec(
        'Motif du congé',
        p('Le congé est donné pour le motif suivant : {{values.motifConge}}.'),
        p('Bénéficiaire de la reprise : {{values.beneficiaireReprise}}.', has('values.beneficiaireReprise')),
        p('Précisions et justificatifs : {{values.detailsMotif}}'),
        p(
          'À la date de la présente, les loyers restant dus s’élèvent à {{values.arriereLoyers | money}}.',
          has('values.arriereLoyers')
        ),
        p(
          'Le bailleur rappelle que la vente du bien n’est pas, en elle-même, un motif de congé. Le bénéficiaire d’une reprise doit être une personne que la réglementation en vigueur autorise à bénéficier de la reprise et s’engage à occuper effectivement les lieux.',
          {
            any: [
              { path: 'values.motifConge', equals: 'Reprise pour habiter personnellement' },
              { path: 'values.motifConge', equals: 'Reprise pour un ascendant' },
              { path: 'values.motifConge', equals: 'Reprise pour un descendant' },
              { path: 'values.motifConge', equals: 'Reprise pour un allié (jusqu’au 3e degré)' }
            ]
          }
        )
      ),
      sec(
        'Date de libération',
        p(
          'Le congé est donné pour une durée de {{values.dureePreavis}} mois. Le bien devra être libéré, clés remises, au plus tard le {{values.dateReprise | date}}. Jusqu’à cette date, le loyer et les charges restent dus.'
        )
      ),
      sec(
        'Modalités de sortie',
        p(
          'Un état des lieux de sortie contradictoire sera organisé avant la remise des clés ; nous vous invitons à convenir d’un rendez-vous avec l’agence. Le dépôt de garantie sera restitué dans les conditions prévues par le bail et par la réglementation en vigueur, après déduction des sommes dues et justifiées.'
        )
      ),
      sec(
        'Voies de contestation',
        p(
          'Le locataire qui entend contester le motif ou la régularité du présent congé doit saisir la juridiction compétente dans un délai de trente jours à compter de la réception de la présente lettre, faute de quoi il pourrait être forclos.'
        ),
        p('Dans l’attente de votre réponse, nous vous prions d’agréer, Madame, Monsieur, nos salutations distinguées.')
      )
    ],
    signatures: [
      ...signatureOwner('Le bailleur'),
      { role: 'Accusé de réception du locataire', name: '{{lease.renterName}}' }
    ],
    closing: MODEL_NOTICE
  }
});

const leaseAmendment = engineDoc({
  key: 'lease-amendment',
  label: 'Avenant au bail',
  description:
    'Acte modifiant un ou plusieurs éléments du bail en cours (loyer, durée, charges, occupants, destination, garant, colocataire), les autres clauses restant inchangées.',
  keywords: ['avenant', 'modification', 'bail', 'amendement', 'loyer', 'durée', 'occupants'],
  permission: 'RENTAL_LEASES_EDIT',
  steps: [
    ...leaseSteps,
    formStep('amendment', 'Avenant', [
      fMulti(
        'objetAvenant',
        'Objet de l’avenant',
        [
          'Montant du loyer',
          'Durée',
          'Charges',
          'Occupants',
          'Destination des lieux',
          'Date de paiement',
          'Dépôt de garantie',
          'Travaux',
          'Garant',
          'Ajout ou départ d’un colocataire'
        ],
        { required: true }
      ),
      fDate('dateEffetAvenant', 'Date d’effet', { required: true }),
      fArea('nouvellesConditions', 'Nouvelles conditions', { required: true }),
      fText('ancienneValeur', 'Ancienne valeur'),
      fText('nouvelleValeur', 'Nouvelle valeur'),
      fCheck('autresClausesInchangees', 'Les autres clauses restent inchangées', { default: true }),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Avenant au contrat de bail',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection('Le bailleur', 'Le locataire'),
      ...articles([
        [
          'Référence du bail',
          p(
            'Les parties ont conclu le bail n° {{lease.number}} portant sur le bien ci-après désigné, en vigueur depuis le {{lease.startDate | date}}.',
            has('lease.startDate')
          ),
          p(
            'Les parties ont conclu le bail n° {{lease.number}} portant sur le bien ci-après désigné.',
            lacks('lease.startDate')
          ),
          propertyRows,
          leaseRefRows
        ],
        ['Objet de l’avenant', p('Le présent avenant a pour objet de modifier : {{values.objetAvenant | list}}.')],
        [
          'Nouvelles dispositions',
          p('Les parties conviennent de ce qui suit : {{values.nouvellesConditions}}'),
          p('Ancienne valeur : {{values.ancienneValeur}}.', has('values.ancienneValeur')),
          p('Nouvelle valeur : {{values.nouvelleValeur}}.', has('values.nouvelleValeur'))
        ],
        ['Date d’effet', p('Les modifications prennent effet à compter du {{values.dateEffetAvenant | date}}.')],
        [
          'Maintien des autres clauses',
          p(
            'Toutes les autres clauses et conditions du bail demeurent inchangées et continuent de produire leurs effets entre les parties.',
            has('values.autresClausesInchangees')
          ),
          p(
            'Les clauses du bail incompatibles avec le présent avenant sont remplacées par ses dispositions ; les autres demeurent applicables.',
            lacks('values.autresClausesInchangees')
          ),
          p(
            'Le présent avenant ne peut priver d’effet une disposition d’ordre public du bail. Il est établi en deux exemplaires originaux et fait corps avec le bail.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [...signatureOwner('Le bailleur'), signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

const leaseRenewal = engineDoc({
  key: 'lease-renewal',
  label: 'Renouvellement exprès du bail',
  description:
    'Accord écrit de renouvellement du bail pour une nouvelle période, avec éventuelle modification du loyer et des conditions.',
  keywords: ['renouvellement', 'bail', 'reconduction', 'nouvelle période', 'prolongation', 'loyer'],
  permission: 'RENTAL_LEASES_EDIT',
  steps: [
    ...leaseSteps,
    formStep('renewal', 'Renouvellement', [
      fDate('dateDebutRenouvellement', 'Début du bail renouvelé', { required: true, prefill: 'lease.endDate' }),
      fSelect('dureeRenouvellement', 'Durée du renouvellement', DURATIONS, { required: true }),
      fMoney('nouveauLoyer', 'Nouveau loyer (si modifié)', { prefill: 'lease.rentAmount' }),
      fSelect('motifModification', 'Motif de la modification', [
        'Révision triennale',
        'Indexation',
        'Travaux réalisés',
        'Alignement sur le marché'
      ]),
      fArea('autresChangements', 'Autres changements'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Renouvellement du bail',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection('Le bailleur', 'Le locataire'),
      ...articles([
        [
          'Référence du bail',
          p('Les parties sont liées par le bail n° {{lease.number}} relatif au bien ci-après désigné.'),
          propertyRows,
          kv(
            ['Début du bail initial', '{{lease.startDate | date}}', 'lease.startDate'],
            ['Terme du bail', '{{lease.endDate | date}}', 'lease.endDate']
          )
        ],
        [
          'Durée du renouvellement',
          p(
            'Le bail est renouvelé à compter du {{values.dateDebutRenouvellement | date}} pour la durée suivante : {{values.dureeRenouvellement}}.'
          )
        ],
        [
          'Loyer',
          p(
            'Le loyer du bail renouvelé est fixé à {{values.nouveauLoyer | money}}, hors charges, payable aux échéances prévues au bail. Motif de la modification : {{values.motifModification}}.',
            { all: [has('values.nouveauLoyer'), has('values.motifModification')] }
          ),
          p(
            'Le loyer du bail renouvelé est fixé à {{values.nouveauLoyer | money}}, hors charges, payable aux échéances prévues au bail.',
            { all: [has('values.nouveauLoyer'), lacks('values.motifModification')] }
          ),
          p('Le loyer et les charges demeurent ceux du bail initial.', lacks('values.nouveauLoyer'))
        ],
        [
          'Autres conditions',
          p(
            'Les autres changements convenus sont les suivants : {{values.autresChangements}}',
            has('values.autresChangements')
          ),
          p('Les autres conditions du bail demeurent inchangées.', lacks('values.autresChangements'))
        ],
        [
          'Dépôt de garantie',
          p(
            'Le dépôt de garantie versé à l’entrée dans les lieux, soit {{lease.securityDepositAmount | money}}, est maintenu pour la durée du bail renouvelé.',
            has('lease.securityDepositAmount')
          ),
          p(
            'Le dépôt de garantie versé à l’entrée dans les lieux est maintenu pour la durée du bail renouvelé.',
            lacks('lease.securityDepositAmount')
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [...signatureOwner('Le bailleur'), signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

const leaseTerminationAmicable = engineDoc({
  key: 'lease-termination-amicable',
  label: 'Accord de résiliation amiable du bail',
  description:
    'Convention par laquelle le bailleur et le locataire mettent fin d’un commun accord au bail, avec date de fin, état des lieux, sort du dépôt de garantie et quitus réciproque.',
  keywords: ['résiliation amiable', 'fin de bail', 'accord commun', 'rupture', 'quitus', 'départ'],
  permission: 'RENTAL_LEASES_EDIT',
  steps: [
    ...leaseSteps,
    formStep('termination', 'Résiliation', [
      fDate('dateFinBail', 'Date de fin convenue', { required: true }),
      fSelect('motifAccord', 'Motif de l’accord', [
        'Départ anticipé du locataire',
        'Vente du bien',
        'Travaux',
        'Reprise du bailleur',
        'Mutation du locataire'
      ]),
      fCheck('dispenseDePreavis', 'Dispense totale ou partielle de préavis'),
      fMoney('indemnite', 'Indemnité convenue'),
      fSelect(
        'sortDepot',
        'Sort du dépôt de garantie',
        ['Restitution après état des lieux', 'Compensation avec sommes dues', 'Conservation partielle convenue'],
        { required: true }
      ),
      fDate('dateEtatDesLieux', 'Date de l’état des lieux de sortie'),
      fCheck('quitusReciproque', 'Quitus réciproque après exécution', { default: true }),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Accord de résiliation amiable du bail',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection('Le bailleur', 'Le locataire'),
      sec('Bien et bail concernés', propertyRows, leaseRefRows),
      ...articles([
        [
          'Objet',
          p('Les parties conviennent de mettre fin d’un commun accord au bail n° {{lease.number}}.'),
          p('Motif de l’accord : {{values.motifAccord}}.', has('values.motifAccord'))
        ],
        [
          'Date de fin',
          p(
            'Le bail prend fin le {{values.dateFinBail | date}}. À cette date, le locataire aura libéré les lieux et remis les clés.'
          )
        ],
        [
          'Préavis',
          p(
            'Les parties conviennent d’une dispense de préavis, totale ou partielle, correspondant au délai restant entre la signature du présent accord et la date de fin convenue.',
            has('values.dispenseDePreavis')
          ),
          p(
            'Le préavis prévu au bail est réputé exécuté par la date de fin convenue ci-dessus.',
            lacks('values.dispenseDePreavis')
          )
        ],
        [
          'État des lieux et clés',
          p(
            'Un état des lieux de sortie contradictoire sera établi le {{values.dateEtatDesLieux | date}}. Les clés sont remises au bailleur ou à l’agence lors de cet état des lieux.',
            has('values.dateEtatDesLieux')
          ),
          p(
            'Un état des lieux de sortie contradictoire sera établi avant la date de fin convenue. Les clés sont remises au bailleur ou à l’agence lors de cet état des lieux.',
            lacks('values.dateEtatDesLieux')
          )
        ],
        [
          'Dépôt de garantie',
          p(
            'Sort du dépôt de garantie : {{values.sortDepot}}. Les retenues éventuelles sont justifiées par l’état des lieux de sortie et les factures correspondantes.'
          )
        ],
        [
          'Indemnité',
          p(
            'Une indemnité de {{values.indemnite | money}} est convenue entre les parties au titre de la présente résiliation.',
            has('values.indemnite')
          ),
          p(
            'Aucune indemnité n’est due par l’une ou l’autre des parties au titre de la présente résiliation.',
            lacks('values.indemnite')
          )
        ],
        [
          'Charges et arriérés',
          p(
            'Le locataire reste tenu du loyer, des charges et des consommations jusqu’à la date de fin convenue. Les sommes dues à cette date sont réglées avant la remise des clés ou imputées sur le dépôt de garantie.'
          )
        ],
        [
          'Quitus réciproque',
          p(
            'Sous réserve de la bonne exécution du présent accord, les parties se donnent quitus réciproque et renoncent à toute réclamation relative au bail.',
            has('values.quitusReciproque')
          ),
          p(
            'Les parties se réservent tous leurs droits pour les sommes ou obligations non réglées par le présent accord.',
            lacks('values.quitusReciproque')
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [...signatureOwner('Le bailleur'), signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

// ---------------------------------------------------------------------------
// Contrats complets du moteur (habitation vide / meublé, commercial OHADA, professionnel…)
// ---------------------------------------------------------------------------

interface ContractSpec {
  key: string;
  label: string;
  description: string;
  keywords: string[];
  /** Titre imprimé. */
  title: string;
  landlordTitle: string;
  tenantTitle: string;
  tenantRole: string;
  /** Champs propres à ce contrat, après les conditions communes. */
  extraFields: FieldDef[];
  designation: EngineBlock[];
  destination: EngineBlock[];
  /** Articles propres, insérés après l’avance et le dépôt de garantie. */
  specific: Array<[string, ...EngineBlock[]]>;
  tenantObligations: string[];
  termination: EngineBlock[];
  registration: string | EngineBlock[];
  /** Vrai si le contrat porte son propre champ de préavis (pas de champ `delaiPreavis`). */
  ownNotice?: boolean;
  /** Signatures supplémentaires (autres colocataires…). */
  extraSignatures?: EngineSignature[];
}

const contractTermFields = (withNotice: boolean): FieldDef[] => [
  fDate('dateEffet', 'Date de prise d’effet', { required: true, prefill: 'lease.startDate' }),
  fSelect('duree', 'Durée du bail', DURATIONS, { required: true }),
  fNumber('jourPaiement', 'Jour limite de paiement du loyer (1 à 31)', {
    required: true,
    default: 5,
    prefill: 'lease.dueDay'
  }),
  fSelect('periodicite', 'Périodicité de paiement', PERIODICITIES, { required: true, default: 'Mensuelle' }),
  fNumber('moisAvance', 'Nombre de mois de loyer d’avance', { required: true, default: 2 }),
  fNumber('moisDepot', 'Dépôt de garantie (en mois de loyer)', { required: true, default: 2 }),
  fMulti('chargesIncluses', 'Charges incluses dans le loyer', CHARGES),
  ...(withNotice
    ? [
        fText('delaiPreavis', 'Préavis du locataire (facultatif)', {
          placeholder: 'ex. : 3 mois',
          helpText: 'Laissez vide pour renvoyer au délai prévu par la réglementation.'
        })
      ]
    : []),
  fArea('clausesParticulieres', 'Clauses particulières')
];

const leaseContract = (spec: ContractSpec): EngineDefinition =>
  engineDoc({
    key: spec.key,
    label: spec.label,
    description: spec.description,
    keywords: spec.keywords,
    permission: 'RENTAL_LEASES_CREATE',
    steps: [
      ...leaseSteps,
      formStep('contract', 'Conditions du contrat', [
        ...contractTermFields(!spec.ownNotice),
        ...spec.extraFields,
        dateDocField,
        lieuField
      ])
    ],
    template: {
      title: spec.title,
      subtitle: 'Bail n° {{lease.number}}',
      sections: [
        partiesSection(spec.landlordTitle, spec.tenantTitle),
        sec(undefined, p('Les parties ont convenu et arrêté ce qui suit.')),
        ...articles([
          ['Désignation du bien', propertyRows, ...spec.designation],
          ['Destination des lieux', ...spec.destination],
          [
            'Durée',
            p('Le bail prend effet le {{values.dateEffet | date}}. Durée du bail : {{values.duree}}.'),
            p(
              'Le bail est conclu pour la période indiquée, sous réserve de sa résiliation dans les formes et délais prévus au présent contrat. Il prend fin le {{lease.endDate | date}} sauf renouvellement ou reconduction.',
              has('lease.endDate')
            )
          ],
          [
            'Loyer et charges',
            p(
              'Le loyer est fixé à {{lease.rentAmount | money}}, payable par période : {{values.periodicite}}.',
              has('lease.rentAmount')
            ),
            p(
              'Le loyer est exigible au plus tard le {{values.jourPaiement}} de chaque période, entre les mains du bailleur ou de l’agence qui le représente.'
            ),
            p(
              'Les charges suivantes sont comprises dans le loyer : {{values.chargesIncluses | list}}.',
              has('values.chargesIncluses')
            ),
            p(
              'Les charges non comprises dans le loyer sont remboursées par le locataire, sur justificatifs, en sus du loyer.',
              lacks('values.chargesIncluses')
            ),
            p(
              'Provision de charges convenue : {{lease.serviceChargeAmount | money}} par période.',
              has('lease.serviceChargeAmount')
            )
          ],
          [
            'Avance et dépôt de garantie',
            p(
              'À l’entrée dans les lieux, le locataire verse une avance de {{values.moisAvance}} mois de loyer, imputée sur les loyers à échoir.'
            ),
            p(
              'Il verse en outre un dépôt de garantie de {{values.moisDepot}} mois de loyer, soit {{lease.securityDepositAmount | money}}.',
              has('lease.securityDepositAmount')
            ),
            p(
              'Il verse en outre un dépôt de garantie de {{values.moisDepot}} mois de loyer.',
              lacks('lease.securityDepositAmount')
            ),
            p(
              'Le dépôt de garantie ne produit pas d’intérêts. Il est restitué après la remise des clés et l’état des lieux de sortie, déduction faite des sommes dues et justifiées. Les montants et leur cumul respectent les plafonds fixés par la réglementation en vigueur.'
            )
          ],
          ...spec.specific,
          [
            'Obligations du bailleur',
            p(
              'Le bailleur délivre au locataire un bien en bon état d’usage et de réparation, l’en fait jouir paisiblement pendant la durée du bail et assure les grosses réparations. Il remet une quittance à chaque paiement du loyer qui lui en est demandé.'
            )
          ],
          [
            'Obligations du locataire',
            p(
              'Le locataire paie le loyer et les charges aux échéances convenues, use des lieux en bon père de famille conformément à leur destination, assure l’entretien courant et les menues réparations, et répond des dégradations survenues pendant sa jouissance.'
            ),
            ...spec.tenantObligations.map(text => p(text)),
            p(
              'Il ne peut transformer les lieux sans l’accord écrit du bailleur et laisse l’accès au bailleur ou à l’agence pour les visites et travaux nécessaires, après information préalable.'
            )
          ],
          [
            'État des lieux',
            p(
              'Un état des lieux contradictoire est dressé à l’entrée et à la sortie du locataire. À défaut d’état des lieux d’entrée, le locataire est présumé avoir reçu les lieux en bon état d’usage, sauf preuve contraire.'
            )
          ],
          ['Résiliation et préavis', ...spec.termination],
          [
            'Clauses particulières',
            p('{{values.clausesParticulieres}}', has('values.clausesParticulieres')),
            p('Aucune clause particulière n’a été convenue.', lacks('values.clausesParticulieres'))
          ],
          [
            'Règlement des litiges',
            p(
              'Les parties s’efforcent de régler à l’amiable tout différend relatif à la formation, à l’exécution ou à la fin du présent contrat. À défaut d’accord, le litige est porté devant la juridiction compétente du lieu de situation du bien, selon le droit applicable en Côte d’Ivoire et, le cas échéant, le droit uniforme OHADA.'
            )
          ],
          [
            'Élection de domicile et enregistrement',
            p(
              'Pour l’exécution du présent contrat, les parties font élection de domicile aux adresses indiquées en tête des présentes ; le locataire fait en outre élection de domicile dans les lieux loués. Toute modification d’adresse est notifiée à l’autre partie par écrit.'
            ),
            ...(typeof spec.registration === 'string' ? [p(spec.registration)] : spec.registration)
          ]
        ]),
        sec(
          undefined,
          pr('Fait à {{values.lieuSignature}}, le {{values.dateDocument | date}}', has('values.lieuSignature')),
          pr('Fait le {{values.dateDocument | date}}', lacks('values.lieuSignature'))
        )
      ],
      signatures: [...signatureOwner('Le bailleur'), signatureTenant(spec.tenantRole), ...(spec.extraSignatures ?? [])],
      closing: 'Fait en deux exemplaires originaux, un pour chaque partie. ' + MODEL_NOTICE
    }
  });

/** Préavis du locataire : jamais figé, valeur saisie ou renvoi à la réglementation. */
const tenantNoticeBlocks = (subject: string, verb = 'peut'): EngineBlock[] => [
  p(
    `${subject} ${verb} résilier le bail par écrit, moyennant un préavis de {{values.delaiPreavis}}.`,
    has('values.delaiPreavis')
  ),
  p(
    `${subject} ${verb} résilier le bail par écrit, dans le délai de préavis prévu par le présent bail et par la réglementation en vigueur.`,
    lacks('values.delaiPreavis')
  )
];

const SOUS_LOCATION_RULE =
  'La sous-location et la cession du bail sont interdites sans l’accord écrit et préalable du bailleur.';

const leaseHabitationVide = leaseContract({
  key: 'lease-habitation-vide',
  label: 'Bail d’habitation (logement non meublé)',
  description:
    'Contrat de location d’un logement vide à usage d’habitation (parties, bien, durée, loyer, avance, dépôt de garantie, obligations, résiliation, état des lieux, règlement des litiges, signatures), rédigé par le moteur du générateur en PDF ou DOCX. Il se distingue du modèle « Bail d’habitation », qui remplit le gabarit DOCX existant de l’agence à partir du bail ; ici le texte des clauses est complet et paramétrable.',
  keywords: ['bail', 'habitation', 'location', 'vide', 'contrat', 'logement', 'non meublé', 'appartement', 'villa'],
  title: 'Contrat de bail d’habitation (logement non meublé)',
  landlordTitle: 'Le bailleur',
  tenantTitle: 'Le locataire',
  tenantRole: 'Le locataire',
  extraFields: [
    fSelect(
      'usageAutorise',
      'Usage autorisé',
      ['Habitation exclusive', 'Habitation avec activité libérale accessoire'],
      {
        required: true,
        default: 'Habitation exclusive'
      }
    ),
    fCheck('enregistrementBail', 'Le bailleur se charge de l’enregistrement fiscal', { default: true }),
    fCheck('animauxAdmis', 'Animaux domestiques admis')
  ],
  designation: [p('Le bien est loué vide, sans mobilier, avec ses équipements fixes et ses dépendances éventuelles.')],
  destination: [
    p('Les lieux sont loués à usage d’habitation. Usage autorisé : {{values.usageAutorise}}.'),
    p(
      'Les animaux domestiques sont admis, à charge pour le locataire de prévenir toute nuisance et de réparer les dégâts qu’ils causeraient.',
      has('values.animauxAdmis')
    ),
    p('Les animaux domestiques ne sont pas admis sans l’accord écrit du bailleur.', lacks('values.animauxAdmis'))
  ],
  specific: [
    [
      'Révision du loyer',
      p(
        'Le loyer peut être révisé, à la hausse ou à la baisse, à l’issue de chaque période prévue par la réglementation en vigueur, par notification écrite préalable adressée dans le délai qu’elle fixe, dans les conditions prévues par la réglementation en vigueur.'
      )
    ],
    ['Sous-location', p(SOUS_LOCATION_RULE)]
  ],
  tenantObligations: [
    'Le locataire souscrit une assurance couvrant les risques locatifs (incendie, dégâts des eaux) et en justifie sur demande du bailleur.'
  ],
  termination: [
    ...tenantNoticeBlocks('Le locataire'),
    p(
      'Le bailleur ne peut donner congé que pour les motifs et dans les formes prévus par la réglementation en vigueur, dans le respect du délai de préavis qu’elle fixe.'
    ),
    p('Le bail peut aussi prendre fin d’un commun accord, par écrit.')
  ],
  registration: [
    p(
      'Le bailleur se charge de l’enregistrement fiscal du présent bail et remet un exemplaire enregistré au locataire dans le délai prévu par la réglementation en vigueur.',
      has('values.enregistrementBail')
    ),
    p(
      'L’enregistrement fiscal du présent bail est effectué à la diligence de la partie la plus diligente, selon les règles en vigueur ; les frais sont répartis conformément à la réglementation.',
      lacks('values.enregistrementBail')
    )
  ]
});

const leaseHabitationMeuble = leaseContract({
  key: 'lease-habitation-meuble',
  label: 'Bail d’habitation meublé',
  description:
    'Contrat de location d’un logement meublé, avec inventaire du mobilier annexé, équipements fournis, services inclus et règles de remplacement du mobilier. Rédigé par le moteur (PDF ou DOCX) ; à la différence du modèle « Bail d’habitation » (gabarit DOCX de l’agence), il détaille le mobilier et son entretien.',
  keywords: ['bail', 'meublé', 'mobilier', 'inventaire', 'location', 'logement équipé', 'habitation'],
  title: 'Contrat de bail d’habitation meublé',
  landlordTitle: 'Le bailleur',
  tenantTitle: 'Le locataire',
  tenantRole: 'Le locataire',
  extraFields: [
    fCheck('inventaireAnnexe', 'Inventaire du mobilier annexé', { required: true, default: true }),
    fMulti(
      'equipements',
      'Équipements fournis',
      [
        'Lits et literie',
        'Armoires',
        'Cuisine équipée',
        'Réfrigérateur',
        'Télévision',
        'Climatisation',
        'Chauffe-eau',
        'Machine à laver',
        'Salon / canapé',
        'Table et chaises',
        'Vaisselle et ustensiles',
        'Connexion internet'
      ],
      { allowOther: true }
    ),
    fMulti('servicesInclus', 'Services inclus', [
      'Ménage',
      'Linge de maison',
      'Gardiennage',
      'Eau et électricité forfaitaires'
    ]),
    fSelect('remplacementMobilier', 'Remplacement du mobilier usagé à la charge de', [
      'Bailleur (usure normale)',
      'Locataire (dégradation)'
    ])
  ],
  designation: [
    p(
      'Le bien est loué meublé et équipé. Les équipements fournis sont : {{values.equipements | list}}.',
      has('values.equipements')
    ),
    p(
      'Le mobilier et les équipements sont décrits dans l’inventaire annexé au présent contrat, signé par les deux parties.',
      has('values.inventaireAnnexe')
    )
  ],
  destination: [
    p('Les lieux meublés sont loués à usage d’habitation principale du locataire et des occupants déclarés.')
  ],
  specific: [
    [
      'Inventaire du mobilier',
      p(
        'Un inventaire détaillé du mobilier, avec son état, est dressé contradictoirement à l’entrée et à la sortie, en même temps que l’état des lieux. Il est signé par les parties et annexé au contrat.'
      )
    ],
    [
      'Entretien et remplacement du mobilier',
      p(
        'Le locataire entretient le mobilier avec soin et le restitue en bon état d’usage. Le remplacement du mobilier usagé est à la charge du : {{values.remplacementMobilier}}.',
        has('values.remplacementMobilier')
      ),
      p(
        'Le mobilier manquant ou dégradé par la faute du locataire est remplacé ou remboursé par lui sur la base de sa valeur de remplacement, après déduction de la vétusté.'
      )
    ],
    [
      'Services inclus',
      p('Services inclus dans le loyer : {{values.servicesInclus | list}}.', has('values.servicesInclus')),
      p(
        'Aucun service n’est inclus dans le loyer en dehors de la mise à disposition du logement et de son mobilier.',
        lacks('values.servicesInclus')
      )
    ]
  ],
  tenantObligations: [
    'Le locataire souscrit une assurance couvrant les risques locatifs et le mobilier mis à sa disposition.'
  ],
  termination: [
    ...tenantNoticeBlocks('Le locataire'),
    p(
      'Le bailleur ne peut donner congé que pour un motif légitime et dans les formes prévues par la réglementation en vigueur.'
    ),
    p('Le bail peut aussi prendre fin d’un commun accord, par écrit.')
  ],
  registration:
    'Le présent bail est établi par écrit ; son enregistrement fiscal est effectué dans les conditions prévues par la réglementation en vigueur. Le plafond de l’avance et du dépôt applicable aux logements meublés est à vérifier avant signature.'
});

const leaseCommercialOhada = leaseContract({
  key: 'lease-commercial-ohada',
  label: 'Bail commercial (bail à usage professionnel OHADA)',
  description:
    'Contrat de bail d’un local commercial, industriel ou artisanal soumis au droit OHADA, avec droit au renouvellement, pas-de-porte, clause résolutoire et règles de cession. Rédigé par le moteur (PDF ou DOCX) ; différent du modèle « Bail commercial » qui remplit le gabarit DOCX existant de l’agence.',
  keywords: [
    'bail commercial',
    'OHADA',
    'boutique',
    'local',
    'fonds de commerce',
    'renouvellement',
    'preneur',
    'pas-de-porte'
  ],
  title: 'Contrat de bail à usage professionnel (bail commercial OHADA)',
  landlordTitle: 'Le bailleur',
  tenantTitle: 'Le preneur',
  tenantRole: 'Le preneur',
  extraFields: [
    fSelect(
      'activiteAutorisee',
      'Activité autorisée',
      [
        'Commerce de détail',
        'Restauration',
        'Pharmacie',
        'Banque / services financiers',
        'Télécommunications',
        'Salon de coiffure / beauté',
        'Atelier artisanal',
        'Activité industrielle',
        'Entrepôt'
      ],
      { required: true, allowOther: true }
    ),
    fMoney('pasDePorte', 'Pas-de-porte / droit d’entrée'),
    fCheck('clauseResolutoire', 'Clause résolutoire pour impayés', { default: true }),
    fSelect(
      'cessionSousLocation',
      'Cession et sous-location',
      ['Interdites', 'Soumises à accord écrit du bailleur', 'Libres avec le fonds de commerce'],
      { required: true }
    ),
    fSelect('modeRevisionLoyer', 'Modalité de révision du loyer', [
      'Révision à chaque renouvellement',
      'Indexation sur indice convenu',
      'Paliers annuels fixes'
    ]),
    fArea('travauxPreneur', 'Aménagements autorisés par le preneur')
  ],
  designation: [
    p(
      'Le local est loué pour l’exploitation d’un fonds de commerce ou d’une activité industrielle ou artisanale, avec ses dépendances éventuelles.'
    )
  ],
  destination: [
    p(
      'Le preneur ne peut exercer dans les lieux que l’activité suivante : {{values.activiteAutorisee}}. Toute extension ou changement d’activité est soumis à l’accord écrit du bailleur.'
    )
  ],
  specific: [
    [
      'Droit au renouvellement',
      p(
        'Le preneur bénéficie du droit au renouvellement du bail, dans les conditions du droit OHADA applicable au bail à usage professionnel. La demande de renouvellement est notifiée au bailleur dans le délai prévu par le droit applicable avant l’expiration du bail ; le bail renouvelé a la durée minimale fixée par ce droit.'
      ),
      p(
        'Le bailleur ne peut refuser le renouvellement que pour un motif grave et légitime, ou en versant l’indemnité d’éviction prévue par le droit applicable.'
      )
    ],
    [
      'Révision du loyer',
      p(
        'Modalité de révision du loyer : {{values.modeRevisionLoyer}}. Le loyer peut en outre être révisé à chaque renouvellement du bail, selon les règles du droit applicable.',
        has('values.modeRevisionLoyer')
      ),
      p(
        'Le loyer peut être révisé à chaque renouvellement du bail, selon les règles du droit applicable.',
        lacks('values.modeRevisionLoyer')
      )
    ],
    [
      'Pas-de-porte',
      p(
        'Le preneur verse au bailleur, à la signature, un pas-de-porte (droit d’entrée) de {{values.pasDePorte | money}}, acquis au bailleur et non remboursable sauf accord écrit contraire.',
        has('values.pasDePorte')
      ),
      p('Aucun pas-de-porte n’est dû au titre du présent bail.', lacks('values.pasDePorte'))
    ],
    [
      'Travaux et aménagements',
      p(
        'Le preneur est autorisé à réaliser les aménagements suivants, à ses frais : {{values.travauxPreneur}}',
        has('values.travauxPreneur')
      ),
      p(
        'Tout autre aménagement ou travail touchant à la structure, aux façades ou aux réseaux est soumis à l’accord écrit et préalable du bailleur. Sauf convention contraire, les améliorations restent acquises au bailleur à la sortie sans indemnité.'
      )
    ],
    [
      'Cession et sous-location',
      p(
        'Cession du bail et sous-location : {{values.cessionSousLocation}}. En cas de cession avec le fonds de commerce, le cédant demeure garant du paiement des loyers dans les conditions du droit applicable.'
      )
    ],
    [
      'Clause résolutoire',
      p(
        'À défaut de paiement d’un seul terme de loyer ou de charges, ou de manquement grave aux obligations du bail, et après une mise en demeure restée sans effet pendant le délai prévu par le droit applicable, le bail est résilié de plein droit au profit du bailleur.',
        has('values.clauseResolutoire')
      ),
      p(
        'Le présent bail ne comporte pas de clause résolutoire : la résiliation pour manquement est prononcée par la juridiction compétente.',
        lacks('values.clauseResolutoire')
      )
    ],
    [
      'Assurance du preneur',
      p(
        'Le preneur souscrit auprès d’une compagnie agréée une assurance couvrant l’incendie, le dégât des eaux, le vol, le recours des voisins et sa responsabilité civile professionnelle, et en justifie à la remise des clés puis chaque année.'
      )
    ]
  ],
  tenantObligations: [
    'Le preneur exploite les lieux de façon effective et continue, détient les autorisations nécessaires à son activité et acquitte les impôts, taxes et patentes liés à cette activité.'
  ],
  termination: [
    p('Le bail est conclu pour la durée indiquée ci-dessus.'),
    ...tenantNoticeBlocks('Le preneur'),
    p(
      'Le bailleur peut mettre fin au bail à son terme, dans les cas et conditions prévus par le droit applicable, après notification écrite.'
    ),
    p(
      'À son départ, le preneur restitue les lieux libres de tout occupant, en bon état d’entretien, et remet les clés ; un état des lieux de sortie contradictoire en constate l’état.'
    )
  ],
  registration:
    'Le présent bail est établi par écrit, signé des deux parties et enregistré auprès de l’administration fiscale ; le régime fiscal applicable aux loyers (TVA ou droits spécifiques) est celui résultant de la situation du bailleur. Pour valoir contre les tiers, il peut être publié selon les règles en vigueur.'
});

const leaseProfessionnel = leaseContract({
  key: 'lease-professionnel',
  label: 'Bail professionnel (bureaux, cabinets)',
  description:
    'Contrat de location de bureaux ou d’un local pour une activité libérale ou de services (cabinet, agence, espace partagé), avec enseigne, sous-location et assurance. Rédigé par le moteur (PDF ou DOCX) ; pour un fonds de commerce avec pas-de-porte, choisir « Bail commercial (bail à usage professionnel OHADA) ».',
  keywords: [
    'bail professionnel',
    'bureau',
    'bureaux',
    'cabinet',
    'libéral',
    'location',
    'preneur',
    'local professionnel'
  ],
  title: 'Contrat de bail professionnel',
  landlordTitle: 'Le bailleur',
  tenantTitle: 'Le preneur',
  tenantRole: 'Le preneur',
  extraFields: [
    fText('activiteExercee', 'Profession ou activité exercée', { required: true }),
    fSelect(
      'typeLocal',
      'Type de local',
      ['Bureau', 'Cabinet médical', 'Cabinet juridique', 'Agence', 'Espace partagé', 'Showroom'],
      { required: true }
    ),
    fCheck('enseigne', 'Enseigne / plaque autorisée'),
    fNumber('parkingInclus', 'Places de parking incluses'),
    fSelect('sousLocation', 'Sous-location', ['Interdite', 'Avec accord écrit'], { required: true })
  ],
  designation: [p('Type de local : {{values.typeLocal}}.')],
  destination: [
    p(
      'Les lieux sont loués à usage exclusivement professionnel, pour l’exercice de l’activité suivante : {{values.activiteExercee}}. Tout changement d’activité est soumis à l’accord écrit du bailleur.'
    )
  ],
  specific: [
    [
      'Renouvellement',
      p(
        'Le bail est soumis aux règles du droit applicable aux baux à usage professionnel. Le preneur qui souhaite le renouvellement en fait la demande par écrit dans le délai prévu par le droit applicable avant l’expiration du bail ; la qualification exacte du bail est à confirmer selon l’activité exercée.'
      )
    ],
    [
      'Enseigne et accès',
      p(
        'Le preneur est autorisé à apposer une enseigne ou une plaque professionnelle aux emplacements convenus avec le bailleur, à ses frais et dans le respect des règles de l’immeuble.',
        has('values.enseigne')
      ),
      p('Aucune enseigne ni plaque ne peut être apposée sans l’accord écrit du bailleur.', lacks('values.enseigne')),
      p(
        '{{values.parkingInclus}} place(s) de stationnement sont mises à la disposition du preneur.',
        has('values.parkingInclus')
      )
    ],
    [
      'Sous-location',
      p('Sous-location : {{values.sousLocation}}. Toute cession du bail est subordonnée à l’accord écrit du bailleur.')
    ],
    [
      'Assurance',
      p(
        'Le preneur souscrit une assurance couvrant les risques locatifs, le contenu des lieux et sa responsabilité civile professionnelle, et en justifie à première demande.'
      )
    ]
  ],
  tenantObligations: [
    'Le preneur respecte le règlement intérieur de l’immeuble et les horaires d’accès aux parties communes.'
  ],
  termination: [
    ...tenantNoticeBlocks('Le preneur'),
    p(
      'Le bailleur ne peut mettre fin au bail avant son terme que pour manquement grave du preneur, après mise en demeure restée sans effet.'
    ),
    p(
      'À son départ, le preneur restitue les lieux libres de toute occupation, remet les clés et rend les badges et accès remis.'
    )
  ],
  registration:
    'Le présent bail est établi par écrit, signé des parties et enregistré auprès de l’administration fiscale ; l’éventuelle TVA sur loyers suit le régime fiscal du bailleur.'
});

const SALUTATION_END =
  'Dans l’attente, nous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.';

const rentDueNotice = engineDoc({
  key: 'rent-due-notice',
  label: 'Avis d’échéance de loyer',
  description:
    'Appel de loyer et de charges adressé au locataire avant l’échéance : période, détail des sommes, date limite et moyens de paiement.',
  keywords: ['avis d’échéance', 'avis echeance', 'appel de loyer', 'loyer', 'échéance', 'charges', 'locataire'],
  steps: [
    ...leaseSteps,
    formStep('due', 'Échéance', [
      fDate('dateEcheance', 'Date d’échéance', { required: true }),
      fDate('periodeDebut', 'Début de période', { required: true }),
      fDate('periodeFin', 'Fin de période', { required: true }),
      fMoney('montantLoyer', 'Loyer', { required: true, prefill: 'lease.rentAmount' }),
      fMoney('montantCharges', 'Charges', { prefill: 'lease.serviceChargeAmount' }),
      fMoney('reportSolde', 'Report de solde antérieur'),
      fMoney('montantTotal', 'Total à payer', { helpText: 'Loyer + charges + report de solde.' }),
      fMulti('moyensPaiement', 'Moyens de paiement acceptés', [
        'Espèces',
        'Virement',
        'Chèque',
        'Orange Money',
        'MTN MoMo',
        'Moov Money',
        'Wave'
      ]),
      fArea('coordonneesPaiement', 'Coordonnées de paiement')
    ])
  ],
  template: {
    title: 'Avis d’échéance de loyer',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      tenantAddresseeSection,
      sec(
        undefined,
        ...placeDateByAgency('{{today | date}}'),
        pb('Objet : avis d’échéance du loyer du {{values.periodeDebut | date}} au {{values.periodeFin | date}}'),
        p('Madame, Monsieur,'),
        p(
          'Nous vous informons que le loyer du bien « {{property.title | default:que vous occupez}} » arrive à échéance le {{values.dateEcheance | date}}. Le détail des sommes à régler est le suivant :'
        )
      ),
      sec(
        'Détail des sommes',
        kv(
          ['Période', 'du {{values.periodeDebut | date}} au {{values.periodeFin | date}}'],
          ['Loyer', '{{values.montantLoyer | money}}'],
          ['Charges', '{{values.montantCharges | money}}', 'values.montantCharges'],
          ['Report de solde antérieur', '{{values.reportSolde | money}}', 'values.reportSolde'],
          ['Total à payer', '{{values.montantTotal | money}}', 'values.montantTotal']
        )
      ),
      sec(
        'Date limite et moyens de paiement',
        p('Le règlement est attendu au plus tard le {{values.dateEcheance | date}}.'),
        p('Moyens de paiement acceptés : {{values.moyensPaiement | list}}.', has('values.moyensPaiement')),
        p('Coordonnées de paiement : {{values.coordonneesPaiement}}', has('values.coordonneesPaiement')),
        p(
          'Nous vous rappelons qu’un retard de paiement peut entraîner les suites prévues au bail et par la réglementation en vigueur. Si vous avez déjà réglé cette somme, nous vous prions de ne pas tenir compte du présent avis.'
        ),
        p(SALUTATION_END)
      )
    ],
    signatures: [{ role: 'Pour l’agence', name: '{{agency.name}}' }]
  }
});

const REMINDER_MODES =
  'Pour faciliter votre règlement, vous pouvez payer par les moyens habituellement acceptés par l’agence (espèces, virement, chèque ou paiement mobile) ; contactez-nous pour toute précision.';

const rentReminder1 = engineDoc({
  key: 'rent-reminder-1',
  label: 'Relance de loyer impayé (1re relance)',
  description:
    'Courrier amiable de rappel adressé au locataire après un premier retard de paiement, avec le montant dû, la nouvelle date limite et le ton choisi.',
  keywords: ['relance', 'loyer impayé', 'rappel', 'retard', 'impayé', 'première relance', 'locataire'],
  steps: [
    ...leaseSteps,
    formStep('reminder', 'Relance', [
      fText('periodesImpayees', 'Périodes impayées', { required: true, placeholder: 'ex. : mois de novembre 2026' }),
      fMoney('montantDu', 'Montant dû', { required: true }),
      fDate('dateLimite', 'Nouvelle date limite', { required: true }),
      fSelect('ton', 'Ton du courrier', ['Cordial', 'Neutre', 'Ferme'], { default: 'Cordial' }),
      fCheck('modesPaiement', 'Rappel des modes de paiement', { default: true }),
      fCheck('penaliteMentionnee', 'Mentionner les pénalités de retard prévues')
    ])
  ],
  template: {
    title: 'Relance de loyer impayé',
    subtitle: 'Première relance — bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      tenantAddresseeSection,
      sec(
        undefined,
        ...placeDateByAgency('{{today | date}}'),
        pb('Objet : rappel de paiement — {{values.periodesImpayees}}'),
        p('Madame, Monsieur,'),
        p(
          'Il s’agit sans doute d’un simple oubli de votre part : nous constatons qu’à ce jour, nous n’avons pas reçu votre règlement.',
          { path: 'values.ton', equals: 'Cordial' }
        ),
        p('Nous constatons qu’à ce jour, nous n’avons pas reçu votre règlement.', {
          path: 'values.ton',
          equals: 'Neutre'
        }),
        p(
          'Nous constatons que, malgré l’échéance dépassée, votre règlement ne nous est pas parvenu. Nous vous demandons de régulariser votre situation sans délai.',
          { path: 'values.ton', equals: 'Ferme' }
        ),
        p('Nous constatons qu’à ce jour, nous n’avons pas reçu votre règlement.', lacks('values.ton'))
      ),
      sec(
        'Montant et périodes concernés',
        kv(
          ['Périodes impayées', '{{values.periodesImpayees}}'],
          ['Montant dû', '{{values.montantDu | money}}'],
          ['Bien concerné', '{{property.address}}', 'property.address']
        )
      ),
      sec(
        'Demande de régularisation',
        p(
          'Nous vous prions de bien vouloir régler la somme de {{values.montantDu | money}} avant le {{values.dateLimite | date}}.'
        ),
        p(REMINDER_MODES, has('values.modesPaiement')),
        p(
          'Nous vous rappelons que, conformément au bail, des pénalités de retard peuvent être appliquées en cas de non-règlement à la date limite.',
          has('values.penaliteMentionnee')
        ),
        p(
          'Si vous avez déjà effectué ce paiement, merci de nous en transmettre la preuve. Si vous rencontrez une difficulté, contactez-nous : nous pourrons examiner ensemble une solution.'
        ),
        p(SALUTATION_END)
      )
    ],
    signatures: [{ role: 'Pour l’agence', name: '{{agency.name}}' }]
  }
});

const rentReminder2 = engineDoc({
  key: 'rent-reminder-2',
  label: 'Relance de loyer impayé (2e relance)',
  description:
    'Deuxième relance plus ferme adressée au locataire, rappelant la première relance, le montant dû, le dernier délai et la suite annoncée en l’absence de paiement.',
  keywords: ['2e relance', 'deuxième relance', 'relance', 'impayé', 'dernier rappel', 'loyer', 'mise en demeure'],
  steps: [
    ...leaseSteps,
    formStep('reminder', 'Relance', [
      fDate('dateRelance1', 'Date de la 1re relance'),
      fText('periodesImpayees', 'Périodes impayées', { required: true }),
      fMoney('montantDu', 'Montant dû', { required: true }),
      fDate('dateLimite', 'Date limite', { required: true }),
      fCheck('proposerEcheancier', 'Proposer un échéancier'),
      fSelect(
        'annonceSuite',
        'Suite annoncée en l’absence de paiement',
        ['Mise en demeure', 'Application des pénalités', 'Engagement de la résiliation'],
        { required: true }
      )
    ])
  ],
  template: {
    title: 'Deuxième relance de loyer impayé',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      tenantAddresseeSection,
      sec(
        undefined,
        ...placeDateByAgency('{{today | date}}'),
        pb('Objet : deuxième relance — {{values.periodesImpayees}}'),
        p('Madame, Monsieur,')
      ),
      sec(
        'Rappel de la première relance',
        p(
          'Par courrier du {{values.dateRelance1 | date}}, nous vous avons invité à régulariser les loyers restés impayés. À ce jour, cette régularisation n’est pas intervenue.',
          has('values.dateRelance1')
        ),
        p(
          'Nous vous avons déjà invité à régulariser les loyers restés impayés. À ce jour, cette régularisation n’est pas intervenue.',
          lacks('values.dateRelance1')
        )
      ),
      sec(
        'Montant dû',
        kv(
          ['Périodes impayées', '{{values.periodesImpayees}}'],
          ['Montant dû', '{{values.montantDu | money}}'],
          ['Bien concerné', '{{property.address}}', 'property.address']
        )
      ),
      sec(
        'Dernier délai et suite annoncée',
        p(
          'Nous vous demandons de régler la somme de {{values.montantDu | money}} au plus tard le {{values.dateLimite | date}}. Ce délai est le dernier avant toute autre démarche.'
        ),
        p(
          'À défaut de règlement à cette date, nous serons contraints d’engager la suite suivante : {{values.annonceSuite}}. Les frais éventuels qui en résulteraient pourront être mis à votre charge dans les conditions prévues au bail.'
        ),
        p(
          'Dans un esprit de dialogue, nous sommes disposés à examiner avec vous un échéancier de règlement ; prenez contact avec l’agence avant la date limite.',
          has('values.proposerEcheancier')
        ),
        p('Nous restons à votre disposition pour toute explication utile et espérons une régularisation rapide.'),
        p(SALUTATION_END)
      )
    ],
    signatures: [{ role: 'Pour l’agence', name: '{{agency.name}}' }],
    closing: MODEL_NOTICE
  }
});

const rentRevisionNotice = engineDoc({
  key: 'rent-revision-notice',
  label: 'Notification de révision / indexation du loyer',
  description:
    'Avis adressé au locataire de la révision du loyer, à la hausse ou à la baisse : loyer actuel, nouveau loyer, fondement, date d’effet et droit de contestation.',
  keywords: [
    'révision du loyer',
    'augmentation',
    'indexation',
    'baisse',
    'loyer',
    'notification',
    'révision triennale'
  ],
  permission: 'RENTAL_LEASES_EDIT',
  steps: [
    ...leaseSteps,
    formStep('revision', 'Révision du loyer', [
      fSelect('sens', 'Sens de la révision', ['Hausse', 'Baisse'], { required: true }),
      fMoney('loyerActuel', 'Loyer actuel', { required: true, prefill: 'lease.rentAmount' }),
      fMoney('nouveauLoyer', 'Nouveau loyer', { required: true }),
      fDate('dateNotification', 'Date de la notification', { required: true, prefill: 'today' }),
      fDate('dateEffetRevision', 'Date d’effet', { required: true }),
      fDate('dateDernierRevision', 'Date de la dernière révision ou du bail', {
        required: true,
        prefill: 'lease.startDate'
      }),
      fSelect(
        'fondement',
        'Fondement de la révision',
        ['Révision triennale légale', 'Clause d’indexation', 'Valeur de marché', 'Travaux d’amélioration'],
        { required: true }
      ),
      fArea('justification', 'Justification (comparables, travaux…)')
    ])
  ],
  template: {
    title: 'Notification de révision du loyer',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      tenantAddresseeSection,
      sec(
        undefined,
        ...placeDateByAgency('{{values.dateNotification | date}}'),
        pb('Objet : révision du loyer — bail n° {{lease.number}}'),
        p('Madame, Monsieur,'),
        p(
          'Agissant pour le compte du bailleur, nous vous notifions par la présente une révision du loyer du bien que vous occupez ({{property.address | default:adresse indiquée au bail}}, sens de la révision : {{values.sens}}).'
        )
      ),
      sec(
        'Référence du bail et dernière révision',
        kv(
          ['Bail n°', '{{lease.number}}', 'lease.number'],
          ['Dernière révision ou début du bail', '{{values.dateDernierRevision | date}}'],
          ['Bailleur', '{{lease.ownerName}}', 'lease.ownerName']
        )
      ),
      sec(
        'Ancien et nouveau loyer',
        kv(
          ['Loyer actuel', '{{values.loyerActuel | money}}'],
          ['Nouveau loyer', '{{values.nouveauLoyer | money}}'],
          ['Date d’effet', '{{values.dateEffetRevision | date}}']
        )
      ),
      sec(
        'Fondement de la révision',
        p('La révision est fondée sur : {{values.fondement}}.'),
        p('Éléments justificatifs : {{values.justification}}', has('values.justification'))
      ),
      sec(
        'Délai et contestation',
        p(
          'La révision ne prend effet qu’à l’expiration du délai de préavis prévu par la réglementation en vigueur, à compter de la présente notification, et sous réserve que la période minimale prévue entre deux révisions soit écoulée.'
        ),
        p(
          'Si vous contestez cette révision, nous vous invitons à nous le faire savoir par écrit ; à défaut d’accord, vous pouvez saisir la juridiction compétente dans les délais prévus par la réglementation en vigueur.'
        ),
        p(SALUTATION_END)
      )
    ],
    signatures: [
      { role: 'Pour le bailleur', name: '{{agency.name}}' },
      { role: 'Accusé de réception du locataire', name: '{{lease.renterName}}' }
    ],
    closing: MODEL_NOTICE
  }
});

const tenantApplication = engineDoc({
  key: 'tenant-application',
  label: 'Fiche de candidature locataire',
  description:
    'Formulaire de candidature recueillant l’identité, la situation professionnelle, les ressources, les occupants et les garanties d’un candidat locataire pour un bien.',
  keywords: ['candidature', 'dossier', 'demande de location', 'locataire', 'candidat', 'fiche', 'ressources'],
  permission: 'CRM_CONTACTS_VIEW',
  steps: [
    propertyStep,
    { kind: 'entity', key: 'applicant', entity: 'contact', label: 'Candidat locataire', required: true },
    formStep('application', 'Candidature', [
      fSelect(
        'situationProfessionnelle',
        'Situation professionnelle',
        ['Salarié du privé', 'Fonctionnaire', 'Indépendant', 'Commerçant', 'Retraité', 'Étudiant', 'Sans emploi'],
        { required: true }
      ),
      fText('employeur', 'Employeur / activité'),
      fMoney('revenusMensuels', 'Revenus mensuels', { required: true }),
      fNumber('nbOccupants', 'Nombre d’occupants', { required: true }),
      fDate('dateEmmenagement', 'Date d’emménagement souhaitée'),
      fCheck('animaux', 'Animaux'),
      fCheck('garantFourni', 'Garant disponible'),
      fSelect('logementActuel', 'Situation de logement actuelle', [
        'Locataire',
        'Propriétaire',
        'Hébergé',
        'Résidence',
        'À l’étranger'
      ]),
      fArea('motifRecherche', 'Motif de la recherche'),
      fCheck('consentementDonnees', 'Consentement au traitement des données', { required: true })
    ])
  ],
  template: {
    title: 'Fiche de candidature locataire',
    subtitle: '{{property.title | default:Bien convoité}}',
    sections: [
      sec('Bien convoité', propertyRows),
      sec(
        'Identité du candidat',
        kv(
          ['Nom', '{{contact.fullName}}'],
          ['Adresse actuelle', '{{contact.address}}', 'contact.address'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email']
        )
      ),
      sec(
        'Situation professionnelle et ressources',
        kv(
          ['Situation professionnelle', '{{values.situationProfessionnelle}}'],
          ['Employeur / activité', '{{values.employeur}}', 'values.employeur'],
          ['Revenus mensuels', '{{values.revenusMensuels | money}}'],
          ['Situation de logement actuelle', '{{values.logementActuel}}', 'values.logementActuel']
        )
      ),
      sec(
        'Occupants et projet',
        kv(
          ['Nombre d’occupants', '{{values.nbOccupants}}'],
          ['Emménagement souhaité', '{{values.dateEmmenagement | date}}', 'values.dateEmmenagement'],
          ['Animaux', '{{values.animaux}}'],
          ['Garant disponible', '{{values.garantFourni}}']
        ),
        p('Motif de la recherche : {{values.motifRecherche}}', has('values.motifRecherche'))
      ),
      sec(
        'Pièces à joindre',
        bullets([
          'Pièce d’identité en cours de validité',
          'Justificatifs de revenus (bulletins de salaire, attestation de travail ou justificatif d’activité)',
          'Justificatif de domicile',
          'Pièces d’identité et justificatifs de revenus du garant, le cas échéant'
        ])
      ),
      sec(
        'Déclaration d’exactitude et consentement',
        p(
          'Le candidat certifie l’exactitude des informations fournies et autorise l’agence à les vérifier. Il consent au traitement de ses données personnelles pour l’étude de sa candidature, conformément à la réglementation en vigueur sur la protection des données ; elles ne sont pas utilisées à d’autres fins et sont conservées le temps nécessaire.',
          has('values.consentementDonnees')
        ),
        p(
          'Le remplissage de la présente fiche ne vaut pas engagement de location : la décision appartient au bailleur après examen du dossier.'
        )
      )
    ],
    signatures: [
      { role: 'Le candidat', name: '{{contact.fullName}}' },
      { role: 'Reçu par l’agence', name: '{{agency.name}}' }
    ],
    closing: 'Fiche établie le {{today | date}}.'
  }
});

// ---------------------------------------------------------------------------
// Priorité 2
// ---------------------------------------------------------------------------

const includesTheme = (label: string): EngineCondition => ({ path: 'values.themes', includes: label });
const themeSection = (label: string, ...blocks: EngineBlock[]): EngineSection => ({
  heading: label,
  showIf: includesTheme(label),
  blocks
});

const buildingRules = engineDoc({
  key: 'building-rules',
  label: 'Règlement intérieur d’immeuble',
  description:
    'Règles de vie applicables aux occupants d’un immeuble ou d’une résidence locative : bruit, parties communes, sécurité, déchets, stationnement, sanctions. À annexer au bail.',
  keywords: [
    'règlement intérieur',
    'immeuble',
    'résidence',
    'parties communes',
    'vie en commun',
    'bruit',
    'annexe au bail'
  ],
  permission: 'RENTAL_DOCUMENTS_EDIT',
  steps: [
    ...leaseSteps,
    formStep('rules', 'Règlement', [
      fText('heuresSilence', 'Heures de silence', { default: '22h00 - 06h00' }),
      fMulti(
        'themes',
        'Thèmes à inclure',
        [
          'Bruit et nuisances',
          'Usage des parties communes',
          'Gestion des déchets',
          'Sécurité et incendie',
          'Stationnement',
          'Animaux',
          'Visiteurs',
          'Travaux et déménagements',
          'Linge et balcons',
          'Eau et électricité',
          'Gardiennage',
          'Antennes et climatiseurs'
        ],
        { required: true }
      ),
      fSelect('sanctions', 'Sanctions prévues', [
        'Avertissement',
        'Mise en demeure',
        'Pénalité',
        'Saisine pour résiliation'
      ]),
      fText('contactGardien', 'Contact gardien / gestionnaire'),
      fDate('dateEntreeVigueur', 'Date d’entrée en vigueur', { required: true })
    ])
  ],
  template: {
    title: 'Règlement intérieur de l’immeuble',
    subtitle: '{{property.title | default:Immeuble}} — annexe au bail n° {{lease.number}}',
    sections: [
      sec(
        'Article 1 — Objet',
        p(
          'Le présent règlement fixe les règles de vie applicables à tous les occupants de l’immeuble situé {{property.address | default:à l’adresse indiquée au bail}}, afin d’assurer le bon usage des lieux et la tranquillité de chacun. Il est annexé au bail de {{lease.renterName}} et en fait partie intégrante.'
        ),
        p(
          'Pour un immeuble en copropriété, le règlement de copropriété prime sur le présent règlement en cas de contradiction.'
        )
      ),
      sec(
        'Article 2 — Usage des parties privatives',
        p(
          'Chaque occupant use paisiblement de son logement conformément à sa destination et répond du comportement des personnes qu’il reçoit. Il ne trouble pas la jouissance des autres occupants.'
        )
      ),
      themeSection(
        'Bruit et nuisances',
        p(
          'Les bruits de nature à gêner le voisinage sont interdits. Les heures de silence sont fixées de {{values.heuresSilence}}.',
          has('values.heuresSilence')
        ),
        p('Les bruits de nature à gêner le voisinage sont interdits, notamment la nuit.', lacks('values.heuresSilence'))
      ),
      themeSection(
        'Usage des parties communes',
        p(
          'Les parties communes (escaliers, couloirs, cour, ascenseur) sont libres d’accès et d’encombrement. Il est interdit d’y déposer des objets, d’y stationner des véhicules ou d’y laisser jouer les enfants sans surveillance.'
        )
      ),
      themeSection(
        'Gestion des déchets',
        p(
          'Les ordures ménagères sont déposées, en sacs fermés, aux emplacements et aux horaires prévus. Les encombrants ne sont pas laissés dans les parties communes.'
        )
      ),
      themeSection(
        'Sécurité et incendie',
        p(
          'Les issues de secours et les extincteurs restent dégagés. Les installations dangereuses et le stockage de produits inflammables sont interdits. Tout incident est signalé immédiatement au gardien ou à l’agence.'
        )
      ),
      themeSection(
        'Stationnement',
        p(
          'Les véhicules stationnent uniquement aux emplacements attribués, sans gêner la circulation ni l’accès aux issues.'
        )
      ),
      themeSection(
        'Animaux',
        p(
          'Les animaux domestiques sont tolérés sous la responsabilité de leur propriétaire, à condition de ne causer aucune nuisance ni danger. Ils sont tenus en laisse dans les parties communes.'
        )
      ),
      themeSection(
        'Visiteurs',
        p(
          'Chaque occupant répond de ses visiteurs. L’accès à l’immeuble peut être contrôlé par le gardien, notamment en soirée et la nuit.'
        )
      ),
      themeSection(
        'Travaux et déménagements',
        p(
          'Les travaux bruyants sont réalisés aux heures autorisées après information du gestionnaire. Les déménagements sont signalés à l’avance et s’effectuent sans dégrader les parties communes.'
        )
      ),
      themeSection(
        'Linge et balcons',
        p(
          'Le linge n’est pas étendu aux fenêtres ni aux balcons de façade. Rien n’est jeté depuis les balcons et fenêtres.'
        )
      ),
      themeSection(
        'Eau et électricité',
        p(
          'Chaque occupant use de l’eau et de l’électricité avec modération. Toute fuite ou panne touchant les parties communes est signalée sans délai. Les compteurs communs ne sont pas manipulés.'
        )
      ),
      themeSection(
        'Gardiennage',
        p(
          'Le gardien veille au respect du présent règlement. Ses consignes données en application du règlement s’imposent aux occupants.'
        ),
        p('Contact du gardien ou du gestionnaire : {{values.contactGardien}}.', has('values.contactGardien'))
      ),
      themeSection(
        'Antennes et climatiseurs',
        p(
          'L’installation d’antennes, de climatiseurs ou de tout équipement visible de l’extérieur est soumise à l’accord écrit du bailleur et s’effectue aux emplacements prévus.'
        )
      ),
      sec(
        'Sanctions',
        p(
          'Tout manquement au présent règlement peut donner lieu, selon sa gravité, à la sanction suivante : {{values.sanctions}}. Un manquement répété ou grave peut justifier les mesures prévues par le bail.',
          has('values.sanctions')
        ),
        p(
          'Tout manquement au présent règlement peut donner lieu aux mesures prévues par le bail, après avertissement.',
          lacks('values.sanctions')
        )
      ),
      sec(
        'Entrée en vigueur',
        p(
          'Le présent règlement entre en vigueur le {{values.dateEntreeVigueur | date}}. Le locataire en reconnaît avoir reçu un exemplaire et s’engage à le respecter ainsi que toutes ses modifications portées à sa connaissance.'
        )
      )
    ],
    signatures: [{ role: 'Le gestionnaire / bailleur', name: '{{agency.name}}' }, signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

const guarantorCommitment = engineDoc({
  key: 'guarantor-commitment',
  label: 'Lettre d’engagement de caution',
  description:
    'Courrier par lequel un garant s’engage auprès du bailleur à se porter caution du locataire, avec sa situation, le montant et la durée de son engagement et la liste des pièces fournies.',
  keywords: ['engagement', 'caution', 'garant', 'lettre', 'cautionnement', 'locataire'],
  steps: [
    ...leaseSteps,
    { kind: 'entity', key: 'guarantor', entity: 'contact', label: 'Garant', required: true },
    formStep('commitment', 'Engagement', [
      fMoney('montantEngage', 'Montant ou plafond engagé'),
      fText('dureeEngagement', 'Durée', { required: true, placeholder: 'ex. : durée du bail' }),
      fSelect('liensLocataire', 'Lien avec le locataire', ['Parent', 'Employeur', 'Ami', 'Conjoint', 'Société']),
      fMoney('revenusGarant', 'Revenus du garant'),
      fText('employeurGarant', 'Employeur du garant'),
      fMulti('piecesFournies', 'Pièces fournies', FILE_DOCUMENTS),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Lettre d’engagement de caution',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      sec(
        'Le garant',
        kv(
          ['Nom', '{{contact.fullName}}'],
          ['Adresse', '{{contact.address}}', 'contact.address'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email'],
          ['Lien avec le locataire', '{{values.liensLocataire}}', 'values.liensLocataire'],
          ['Employeur', '{{values.employeurGarant}}', 'values.employeurGarant'],
          ['Revenus', '{{values.revenusGarant | money}}', 'values.revenusGarant']
        )
      ),
      sec(
        'Destinataire',
        kv(
          ['Bailleur', '{{lease.ownerName}}', 'lease.ownerName'],
          ['Agence', '{{agency.name}}'],
          ['Adresse de l’agence', '{{agency.address}}', 'agency.address']
        )
      ),
      sec(
        undefined,
        placeDateByField(),
        pb('Objet : engagement de caution pour le bail n° {{lease.number}}'),
        p('Madame, Monsieur,')
      ),
      sec(
        'Engagement',
        p(
          'Je soussigné(e) {{contact.fullName}}, déclare me porter caution de {{lease.renterName}}, locataire du bien situé {{property.address | default:à l’adresse indiquée au bail}}, loué par le bail n° {{lease.number}}, pour le paiement du loyer, des charges et des obligations qui en découlent.'
        )
      ),
      sec(
        'Montant et durée',
        p('Mon engagement est plafonné à {{values.montantEngage | money}}.', has('values.montantEngage')),
        p(
          'Mon engagement n’est pas plafonné à un montant déterminé dans la présente lettre.',
          lacks('values.montantEngage')
        ),
        p('Durée de mon engagement : {{values.dureeEngagement}}.'),
        p(
          'Je reconnais que la présente lettre est un engagement préalable : l’acte de cautionnement formel, avec mention manuscrite, doit être signé pour lui donner son plein effet.'
        )
      ),
      sec(
        'Pièces jointes',
        p(
          'Pièces fournies à l’appui du présent engagement : {{values.piecesFournies | list}}.',
          has('values.piecesFournies')
        ),
        p('Aucune pièce n’est jointe à ce jour.', lacks('values.piecesFournies'))
      ),
      sec(undefined, p('Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'))
    ],
    signatures: [{ role: 'Le garant', name: '{{contact.fullName}}' }],
    closing: MODEL_NOTICE
  }
});

const leaseColocation = leaseContract({
  key: 'lease-colocation',
  label: 'Bail de colocation',
  description:
    'Contrat de bail pour plusieurs colocataires : identité des colocataires, solidarité ou parts individuelles, répartition du loyer, départ et remplacement d’un colocataire, règles de vie commune.',
  keywords: ['colocation', 'colocataires', 'solidarité', 'bail collectif', 'partage', 'logement'],
  title: 'Contrat de bail de colocation',
  landlordTitle: 'Le bailleur',
  tenantTitle: 'Le locataire principal (signataire du bail)',
  tenantRole: 'Le locataire principal',
  extraSignatures: [{ role: 'Les autres colocataires' }],
  extraFields: [
    fNumber('nbColocataires', 'Nombre de colocataires', { required: true }),
    fArea('colocataires', 'Identité des colocataires (un par ligne)', { required: true }),
    fSelect(
      'solidarite',
      'Régime de responsabilité',
      ['Solidarité entre colocataires', 'Part de loyer individuelle (sans solidarité)'],
      {
        required: true
      }
    ),
    fArea('repartitionLoyer', 'Répartition du loyer'),
    fSelect('departColocataire', 'Départ d’un colocataire', [
      'Préavis d’un mois, remplacement agréé',
      'Accord de tous',
      'Pas de départ avant fin de bail'
    ]),
    fMulti('reglesVie', 'Règles de vie commune', [
      'Tour de ménage',
      'Invités limités',
      'Calme après 22 h',
      'Partage des charges',
      'Usage de la cuisine'
    ])
  ],
  designation: [p('Le logement est loué à {{values.nbColocataires}} colocataires pour leur habitation commune.')],
  destination: [
    p(
      'Les lieux sont loués à usage d’habitation principale des colocataires désignés au contrat, à l’exclusion de toute autre occupation sans l’accord du bailleur.'
    )
  ],
  specific: [
    [
      'Colocataires et pièces privatives',
      p('Les colocataires sont les suivants : {{values.colocataires}}'),
      p(
        'Les pièces privatives et les parties communes du logement sont réparties entre les colocataires selon l’accord annexé ou convenu à l’état des lieux.'
      )
    ],
    [
      'Responsabilité : solidarité ou parts',
      p(
        'Les colocataires sont tenus solidairement envers le bailleur du paiement du loyer, des charges et de toutes les obligations du bail : le bailleur peut en réclamer la totalité à l’un quelconque d’entre eux.',
        {
          path: 'values.solidarite',
          equals: 'Solidarité entre colocataires'
        }
      ),
      p(
        'Chaque colocataire n’est tenu qu’au paiement de sa part de loyer et de charges, sans solidarité avec les autres, selon la répartition ci-dessous.',
        {
          path: 'values.solidarite',
          equals: 'Part de loyer individuelle (sans solidarité)'
        }
      ),
      p('Répartition du loyer et des charges : {{values.repartitionLoyer}}', has('values.repartitionLoyer')),
      p(
        'Le loyer est versé par un seul colocataire ou par l’ensemble des colocataires, selon l’organisation qu’ils retiennent, sans changer l’étendue de leurs obligations envers le bailleur.'
      )
    ],
    [
      'Départ et remplacement d’un colocataire',
      p('Départ d’un colocataire : {{values.departColocataire}}.', has('values.departColocataire')),
      p(
        'Tout colocataire sortant donne congé par écrit. Son remplaçant est agréé par le bailleur ; le départ ne libère pas le colocataire sortant des obligations nées avant son départ.'
      )
    ],
    [
      'Règles de vie commune',
      p(
        'Les colocataires s’engagent à respecter les règles de vie commune suivantes : {{values.reglesVie | list}}.',
        has('values.reglesVie')
      ),
      p(
        'Les colocataires s’organisent entre eux pour l’usage des parties communes et le partage des charges, dans le respect du voisinage.',
        lacks('values.reglesVie')
      )
    ],
    [
      'Assurance',
      p(
        'Les colocataires souscrivent une assurance couvrant les risques locatifs du logement et en justifient auprès du bailleur.'
      )
    ]
  ],
  tenantObligations: ['Chaque colocataire répond de ses invités et des dégradations qu’il cause dans le logement.'],
  termination: [
    ...tenantNoticeBlocks('Les colocataires', 'peuvent'),
    p('Le congé est notifié par l’ensemble des colocataires ou par l’un d’eux dans les conditions du présent contrat.'),
    p(
      'Le bailleur ne peut donner congé que pour les motifs et dans les formes prévus par la réglementation en vigueur.'
    )
  ],
  registration:
    'Le présent bail est établi par écrit et enregistré auprès de l’administration fiscale ; un exemplaire est remis à chaque colocataire qui en fait la demande. Le régime de la colocation n’est pas fixé par un texte spécifique : les règles du bail d’habitation s’appliquent.'
});

const leaseGarageParking = leaseContract({
  key: 'lease-garage-parking',
  label: 'Bail de garage / place de parking',
  description:
    'Contrat de location d’un garage, d’un box ou d’un emplacement de stationnement : emplacement, véhicule concerné, usages interdits, loyer, préavis, assurance et remise des accès.',
  keywords: ['garage', 'parking', 'box', 'stationnement', 'bail', 'emplacement', 'place'],
  title: 'Contrat de location de garage / emplacement de stationnement',
  ownNotice: true,
  landlordTitle: 'Le bailleur',
  tenantTitle: 'Le locataire',
  tenantRole: 'Le locataire',
  extraFields: [
    fSelect(
      'typeEmplacement',
      'Type d’emplacement',
      ['Garage fermé', 'Box', 'Place couverte', 'Place extérieure', 'Place en sous-sol'],
      {
        required: true
      }
    ),
    fText('numeroEmplacement', 'N° d’emplacement'),
    fText('vehicule', 'Véhicule concerné (marque, immatriculation)'),
    fNumber('preavis', 'Préavis de résiliation (mois)', { required: true, default: 1 }),
    fMulti('usageInterdit', 'Usages interdits', [
      'Stockage de marchandises',
      'Produits inflammables',
      'Habitation',
      'Activité d’atelier',
      'Lavage de véhicules'
    ]),
    fSelect('accesBadge', 'Moyen d’accès remis', ['Clé', 'Badge', 'Télécommande', 'Code'])
  ],
  designation: [
    p(
      'Emplacement loué : {{values.typeEmplacement}}, n° {{values.numeroEmplacement}}.',
      has('values.numeroEmplacement')
    ),
    p('Emplacement loué : {{values.typeEmplacement}}.', lacks('values.numeroEmplacement'))
  ],
  destination: [
    p('Les lieux sont loués exclusivement pour le stationnement d’un véhicule.'),
    p('Véhicule concerné : {{values.vehicule}}.', has('values.vehicule'))
  ],
  specific: [
    [
      'Usages interdits',
      p(
        'Il est interdit d’utiliser l’emplacement pour : {{values.usageInterdit | list}}.',
        has('values.usageInterdit')
      ),
      p(
        'L’emplacement ne peut servir ni d’habitation, ni de dépôt de produits dangereux, ni d’atelier sans l’accord écrit du bailleur.',
        lacks('values.usageInterdit')
      )
    ],
    [
      'Remise et restitution des accès',
      p(
        'Le bailleur remet au locataire l’accès suivant : {{values.accesBadge}}. Le locataire le restitue à la fin du bail ; tout accès perdu est remplacé à ses frais.',
        has('values.accesBadge')
      ),
      p(
        'Les accès remis au locataire sont restitués à la fin du bail ; tout accès perdu est remplacé à ses frais.',
        lacks('values.accesBadge')
      )
    ],
    [
      'Assurance',
      p(
        'Le locataire s’assure pour les risques liés à l’occupation de l’emplacement et à son véhicule. Le bailleur n’est pas gardien du véhicule et ne répond pas des vols ni des dégradations, sauf faute prouvée de sa part.'
      )
    ]
  ],
  tenantObligations: ['Le locataire laisse l’emplacement propre et libre de tout encombrement.'],
  termination: [
    p(
      'Chaque partie peut mettre fin au bail à tout moment, par écrit, moyennant un préavis de {{values.preavis}} mois. Ce bail relève du droit commun du louage et non du bail d’habitation.'
    ),
    p('Si l’emplacement est accessoire d’un logement loué par le même bailleur, il suit le sort du bail principal.')
  ],
  registration:
    'Le présent contrat est établi par écrit ; son enregistrement est effectué lorsque la réglementation en vigueur l’exige.'
});

const leaseSaisonnier = engineDoc({
  key: 'lease-saisonnier',
  label: 'Contrat de location saisonnière / courte durée',
  description:
    'Contrat de location meublée pour un séjour limité : dates et horaires, nombre d’occupants, prix, acompte, caution, règles du séjour, conditions d’annulation, état des lieux d’arrivée et de départ.',
  keywords: ['saisonnier', 'courte durée', 'séjour', 'location meublée', 'résidence meublée', 'voyageur', 'airbnb'],
  permission: 'RENTAL_LEASES_CREATE',
  steps: [
    propertyStep,
    { kind: 'entity', key: 'traveler', entity: 'contact', label: 'Locataire / voyageur', required: true },
    { kind: 'entity', key: 'owner', entity: 'owner', label: 'Bailleur', required: false },
    formStep('stay', 'Séjour', [
      fDate('dateArrivee', 'Date d’arrivée', { required: true }),
      fDate('dateDepart', 'Date de départ', { required: true }),
      fNumber('nbOccupants', 'Nombre d’occupants', { required: true }),
      fMoney('prixSejour', 'Prix total du séjour', { required: true }),
      fMoney('acompte', 'Acompte versé'),
      fMoney('cautionSejour', 'Caution'),
      fText('heureArrivee', 'Heure d’arrivée', { default: '14h00' }),
      fText('heureDepart', 'Heure de départ', { default: '11h00' }),
      fMoney('taxeSejour', 'Taxe de séjour / frais de ménage'),
      fMulti('reglesSejour', 'Règles du séjour', [
        'Interdiction de fumer',
        'Pas de fête ni événement',
        'Silence après 22 h',
        'Animaux interdits',
        'Visiteurs limités',
        'Règles d’usage de la piscine'
      ]),
      fSelect('conditionsAnnulation', 'Conditions d’annulation', [
        'Flexible (remboursement jusqu’à 7 jours avant)',
        'Modérée (50 %)',
        'Stricte (non remboursable)'
      ]),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Contrat de location saisonnière',
    subtitle: '{{property.title | default:Location meublée de courte durée}}',
    sections: [
      sec(
        'Les parties',
        pb('Le bailleur'),
        kv(
          ['Nom', '{{owner.fullName}}', 'owner.fullName'],
          ['Agence gestionnaire', '{{agency.name}}'],
          ['Téléphone', '{{owner.phone}}', 'owner.phone'],
          ['E-mail', '{{owner.email}}', 'owner.email']
        ),
        pb('Le locataire (voyageur)'),
        kv(
          ['Nom', '{{contact.fullName}}'],
          ['Adresse', '{{contact.address}}', 'contact.address'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email']
        )
      ),
      ...articles([
        [
          'Bien loué et capacité',
          propertyRows,
          p(
            'Le bien est loué meublé, pour la durée limitée du séjour, à {{values.nbOccupants}} occupant(s) au plus. Toute personne supplémentaire est soumise à l’accord du bailleur.'
          ),
          p(
            'La location est conclue à titre de séjour temporaire : elle ne confère pas au locataire un droit au maintien dans les lieux et n’est pas soumise au régime du bail d’habitation de longue durée.'
          )
        ],
        [
          'Dates et horaires',
          p(
            'Arrivée le {{values.dateArrivee | date}} à partir de {{values.heureArrivee}} ; départ le {{values.dateDepart | date}} avant {{values.heureDepart}}.'
          ),
          p(
            'Le locataire libère les lieux à la date et à l’heure de départ. Tout dépassement non autorisé peut donner lieu à une indemnité d’occupation.'
          )
        ],
        [
          'Prix, acompte et solde',
          p('Le prix total du séjour est de {{values.prixSejour | money}}.'),
          p(
            'Un acompte de {{values.acompte | money}} est versé à la réservation ; le solde est payable avant ou à l’arrivée.',
            has('values.acompte')
          ),
          p(
            'Frais complémentaires (taxe de séjour, ménage) : {{values.taxeSejour | money}}.',
            has('values.taxeSejour')
          ),
          p(
            'La taxe de séjour éventuelle et le régime applicable à l’hébergement meublé sont ceux prévus par la réglementation en vigueur.'
          )
        ],
        [
          'Caution',
          p(
            'Une caution de {{values.cautionSejour | money}} est versée à l’arrivée. Elle est restituée au départ après l’état des lieux, déduction faite des dégradations ou manquants constatés.',
            has('values.cautionSejour')
          ),
          p(
            'Aucune caution n’est demandée pour ce séjour ; le locataire reste responsable des dégradations qu’il cause.',
            lacks('values.cautionSejour')
          )
        ],
        [
          'Règles du séjour',
          p('Le locataire respecte les règles suivantes : {{values.reglesSejour | list}}.', has('values.reglesSejour')),
          p(
            'Le locataire use des lieux en bon père de famille, respecte le voisinage et les règles de l’immeuble, et ne sous-loue pas le bien.'
          )
        ],
        [
          'Annulation',
          p('Conditions d’annulation : {{values.conditionsAnnulation}}.', has('values.conditionsAnnulation')),
          p(
            'En cas d’annulation, les sommes déjà versées sont traitées selon les conditions convenues entre les parties.',
            lacks('values.conditionsAnnulation')
          )
        ],
        [
          'Responsabilité et assurance',
          p(
            'Le locataire est responsable des dommages causés par lui-même et par ses accompagnants. Le bailleur n’est pas responsable des objets personnels laissés dans le bien. Le locataire est invité à vérifier que son assurance couvre le séjour.'
          )
        ],
        [
          'État des lieux d’arrivée et de départ',
          p(
            'Un état des lieux et, le cas échéant, un inventaire du mobilier sont établis à l’arrivée et au départ, contradictoirement ou, à défaut, par photographies. Tout défaut non signalé à l’arrivée est présumé inexistant.'
          )
        ],
        [
          'Litiges',
          p(
            'Les parties cherchent d’abord une solution amiable. À défaut, le litige relève des juridictions compétentes du lieu du bien, selon le droit applicable en Côte d’Ivoire.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [
      ...signatureOwnerEntity('Le bailleur'),
      { role: 'Le locataire (voyageur)', name: '{{contact.fullName}}' }
    ],
    closing: 'Fait en deux exemplaires. ' + MODEL_NOTICE
  }
});

const noticeAcknowledgement = engineDoc({
  key: 'notice-acknowledgement',
  label: 'Accusé de réception et acceptation de congé',
  description:
    'Réponse de l’agence accusant réception d’un congé ou d’un préavis et l’acceptant, avec la date de fin du bail retenue, l’état des lieux de sortie et la restitution du dépôt.',
  keywords: ['acceptation de congé', 'accusé de réception', 'préavis accepté', 'congé', 'fin de bail', 'réponse'],
  steps: [
    ...leaseSteps,
    formStep('acknowledgement', 'Accusé de réception', [
      fSelect('typeConge', 'Congé reçu de', ['Locataire', 'Bailleur'], { required: true }),
      fDate('dateReceptionConge', 'Date de réception du congé', { required: true }),
      fDate('dateFinBail', 'Date de fin du bail retenue', { required: true }),
      fDate('dateEtatDesLieux', 'Date proposée pour l’état des lieux de sortie'),
      fCheck('reductionPreavis', 'Préavis réduit accepté'),
      fArea('observations', 'Observations'),
      dateDocField
    ])
  ],
  template: {
    title: 'Accusé de réception et acceptation de congé',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      sec(
        'Destinataire',
        {
          type: 'keyValue',
          rows: [
            { label: 'Locataire', value: '{{lease.renterName}}' },
            { label: 'Adresse du bien', value: '{{property.address}}', showIf: has('property.address') }
          ],
          showIf: { path: 'values.typeConge', equals: 'Locataire' }
        },
        {
          type: 'keyValue',
          rows: [
            { label: 'Bailleur', value: '{{lease.ownerName}}', showIf: has('lease.ownerName') },
            { label: 'Représenté par l’agence', value: '{{agency.name}}' }
          ],
          showIf: { path: 'values.typeConge', equals: 'Bailleur' }
        }
      ),
      sec(
        undefined,
        pr('Le {{values.dateDocument | date}}'),
        pb('Objet : accusé de réception de votre congé — bail n° {{lease.number}}'),
        p('Madame, Monsieur,')
      ),
      sec(
        'Référence du courrier reçu',
        p(
          'Nous accusons réception du congé du bail n° {{lease.number}} portant sur le bien situé {{property.address | default:à l’adresse indiquée au bail}}, reçu le {{values.dateReceptionConge | date}} de la part du {{values.typeConge}}.'
        )
      ),
      sec(
        'Acceptation',
        p(
          'Nous prenons acte de ce congé et l’acceptons. Les parties conviennent ainsi de mettre fin au bail d’un commun accord, dans les conditions rappelées ci-dessous.'
        ),
        p(
          'Le préavis est réduit d’un commun accord, comme indiqué dans la date de fin ci-dessous.',
          has('values.reductionPreavis')
        )
      ),
      sec(
        'Date de fin retenue',
        p(
          'Le bail prend fin le {{values.dateFinBail | date}}. Jusqu’à cette date, le loyer et les charges restent dus et les obligations du bail continuent de s’appliquer.'
        )
      ),
      sec(
        'État des lieux de sortie',
        p(
          'Nous vous proposons de procéder à l’état des lieux de sortie le {{values.dateEtatDesLieux | date}}, en présence des parties ; les clés seront remises à cette occasion.',
          has('values.dateEtatDesLieux')
        ),
        p(
          'Nous vous invitons à convenir avec l’agence d’une date pour l’état des lieux de sortie, avant la date de fin du bail ; les clés seront remises à cette occasion.',
          lacks('values.dateEtatDesLieux')
        )
      ),
      sec(
        'Restitution du dépôt',
        p(
          'Le dépôt de garantie sera restitué, après l’état des lieux de sortie et la remise des clés, dans le délai prévu par la réglementation en vigueur, déduction faite des sommes dues et justifiées.'
        ),
        p('Observations : {{values.observations}}', has('values.observations')),
        p('Nous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.')
      )
    ],
    signatures: [{ role: 'Pour l’agence', name: '{{agency.name}}' }],
    closing: MODEL_NOTICE
  }
});

const renewalRequestProfessional = engineDoc({
  key: 'renewal-request-professional',
  label: 'Demande de renouvellement du bail professionnel',
  description:
    'Lettre du preneur au bailleur demandant le renouvellement du bail commercial ou professionnel avant son terme, avec les conditions proposées et la justification d’exploitation.',
  keywords: [
    'demande de renouvellement',
    'bail commercial',
    'bail professionnel',
    'OHADA',
    'preneur',
    'renouvellement'
  ],
  steps: [
    ...leaseSteps,
    formStep('request', 'Demande', [
      fDate('dateExpirationBail', 'Date d’expiration du bail', { required: true, prefill: 'lease.endDate' }),
      fSelect('modeNotification', 'Mode de notification', NOTIFICATION_MODES, { required: true }),
      fText('dureeSouhaitee', 'Durée de renouvellement souhaitée'),
      fMoney('loyerPropose', 'Loyer proposé'),
      fArea('motifExploitation', 'Justification d’exploitation effective'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Demande de renouvellement du bail',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      sec(
        'Le preneur (expéditeur)',
        kv(
          ['Nom', '{{lease.renterName}}'],
          ['Adresse', '{{lease.renterAddress}}', 'lease.renterAddress'],
          ['Téléphone', '{{lease.renterPhone}}', 'lease.renterPhone'],
          ['E-mail', '{{lease.renterEmail}}', 'lease.renterEmail']
        )
      ),
      sec(
        'Le bailleur (destinataire)',
        kv(
          ['Nom', '{{lease.ownerName}}', 'lease.ownerName'],
          ['Représenté par l’agence', '{{agency.name}}'],
          ['Adresse', '{{agency.address}}', 'agency.address']
        )
      ),
      sec(
        undefined,
        placeDateByField(),
        pb('Objet : demande de renouvellement du bail n° {{lease.number}}, notifiée par {{values.modeNotification}}'),
        p('Madame, Monsieur,')
      ),
      sec(
        'Références du bail',
        propertyRows,
        kv(
          ['Bail n°', '{{lease.number}}', 'lease.number'],
          ['Début du bail', '{{lease.startDate | date}}', 'lease.startDate'],
          ['Date d’expiration', '{{values.dateExpirationBail | date}}'],
          ['Loyer actuel', '{{lease.rentAmount | money}}', 'lease.rentAmount']
        )
      ),
      sec(
        'Demande de renouvellement',
        p(
          'Je soussigné(e) {{lease.renterName}}, preneur du bail désigné ci-dessus, vous notifie par la présente ma demande de renouvellement du bail, qui expire le {{values.dateExpirationBail | date}}.'
        ),
        p(
          'Je précise que j’exploite effectivement les lieux. {{values.motifExploitation}}',
          has('values.motifExploitation')
        )
      ),
      sec(
        'Conditions proposées',
        p('Durée de renouvellement souhaitée : {{values.dureeSouhaitee}}.', has('values.dureeSouhaitee')),
        p('Loyer proposé : {{values.loyerPropose | money}}.', has('values.loyerPropose')),
        p('Les autres conditions du bail demeurent inchangées, sauf accord écrit contraire des parties.')
      ),
      sec(
        'Rappel du délai légal',
        p(
          'La présente demande est formée avant l’expiration du bail, dans le délai prévu par le droit OHADA applicable au bail à usage professionnel. À défaut de réponse du bailleur dans le délai légal, je me réserve le droit de faire valoir mon droit au renouvellement devant la juridiction compétente.'
        )
      ),
      sec(
        'Demande de réponse écrite',
        p(
          'Je vous prie de bien vouloir me faire connaître par écrit votre décision dans les meilleurs délais, et vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'
        )
      )
    ],
    signatures: [signatureTenant('Le preneur'), { role: 'Accusé de réception du bailleur ou de son représentant' }],
    closing: MODEL_NOTICE
  }
});

const sublease = engineDoc({
  key: 'sublease',
  label: 'Contrat de sous-location',
  description:
    'Contrat par lequel le locataire principal sous-loue tout ou partie du bien, avec l’autorisation préalable du bailleur : durée, loyer, caution, répartition des charges et fin avec le bail principal.',
  keywords: ['sous-location', 'sous-locataire', 'cession de bail', 'bail principal', 'chambre', 'sous-louer'],
  permission: 'RENTAL_LEASES_CREATE',
  steps: [
    ...leaseSteps,
    { kind: 'entity', key: 'subtenant', entity: 'contact', label: 'Sous-locataire', required: true },
    formStep('sublease', 'Sous-location', [
      fSelect('portee', 'Portée', ['Totale', 'Partielle (chambre / pièce)'], { required: true }),
      fText('piecesSousLouees', 'Pièces ou surfaces sous-louées', {
        showIf: { field: 'portee', equals: 'Partielle (chambre / pièce)' }
      }),
      fCheck('accordBailleur', 'Accord écrit du bailleur principal obtenu', { required: true }),
      fDate('dateAccord', 'Date de l’accord du bailleur'),
      fDate('dateEffet', 'Début de la sous-location', { required: true }),
      fDate('dateFin', 'Fin de la sous-location'),
      fMoney('loyerSousLocation', 'Loyer de sous-location', { required: true }),
      fMoney('cautionSousLoc', 'Caution'),
      fArea('chargesSousLoc', 'Répartition des charges'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Contrat de sous-location',
    subtitle: 'Bail principal n° {{lease.number}}',
    sections: [
      sec(
        'Les parties',
        pb('Le sous-bailleur (locataire principal)'),
        kv(
          ['Nom', '{{lease.renterName}}'],
          ['Téléphone', '{{lease.renterPhone}}', 'lease.renterPhone'],
          ['E-mail', '{{lease.renterEmail}}', 'lease.renterEmail']
        ),
        pb('Le sous-locataire'),
        kv(
          ['Nom', '{{contact.fullName}}'],
          ['Adresse', '{{contact.address}}', 'contact.address'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email']
        ),
        pb('Le bailleur principal (intervenant)'),
        kv(['Nom', '{{lease.ownerName}}', 'lease.ownerName'], ['Agence gestionnaire', '{{agency.name}}'])
      ),
      ...articles([
        [
          'Référence au bail principal',
          p('Le sous-bailleur est locataire du bien ci-après désigné en vertu du bail principal n° {{lease.number}}.'),
          propertyRows
        ],
        [
          'Autorisation du bailleur',
          p(
            'Le bailleur principal a donné son accord écrit à la présente sous-location le {{values.dateAccord | date}}.',
            has('values.dateAccord')
          ),
          p('Le bailleur principal a donné son accord écrit à la présente sous-location.', lacks('values.dateAccord')),
          p(
            'L’accord écrit du bailleur principal a été recueilli avant la signature du présent contrat.',
            has('values.accordBailleur')
          ),
          p('Sans cet accord écrit, la sous-location ne peut produire effet à l’égard du bailleur principal.')
        ],
        [
          'Objet',
          p('Le sous-bailleur sous-loue au sous-locataire la totalité du bien désigné ci-dessus.', {
            path: 'values.portee',
            equals: 'Totale'
          }),
          p(
            'Le sous-bailleur sous-loue au sous-locataire une partie du bien : {{values.piecesSousLouees}}. Les autres parties restent à l’usage du sous-bailleur ; les parties communes sont partagées.',
            {
              all: [{ path: 'values.portee', equals: 'Partielle (chambre / pièce)' }, has('values.piecesSousLouees')]
            }
          ),
          p(
            'Le sous-bailleur sous-loue au sous-locataire une partie du bien, dont les pièces ou surfaces sont à préciser par les parties.',
            {
              all: [{ path: 'values.portee', equals: 'Partielle (chambre / pièce)' }, lacks('values.piecesSousLouees')]
            }
          ),
          p(
            'Le sous-locataire utilise les lieux uniquement pour l’habitation, dans les mêmes conditions que celles du bail principal, qu’il déclare connaître.'
          )
        ],
        [
          'Durée',
          p(
            'La sous-location prend effet le {{values.dateEffet | date}} et prend fin le {{values.dateFin | date}}.',
            has('values.dateFin')
          ),
          p(
            'La sous-location prend effet le {{values.dateEffet | date}}, pour une durée indéterminée dans la limite du bail principal.',
            lacks('values.dateFin')
          )
        ],
        [
          'Loyer, caution et charges',
          p(
            'Le loyer de sous-location est fixé à {{values.loyerSousLocation | money}}, payable au sous-bailleur aux échéances convenues. Il ne peut excéder le loyer proportionnel du bail principal, sauf accord du bailleur.'
          ),
          p(
            'Une caution de {{values.cautionSousLoc | money}} est versée par le sous-locataire ; elle est restituée à la fin de la sous-location, déduction faite des sommes dues.',
            has('values.cautionSousLoc')
          ),
          p('Répartition des charges : {{values.chargesSousLoc}}', has('values.chargesSousLoc'))
        ],
        [
          'Obligations du sous-locataire',
          p(
            'Le sous-locataire respecte le bail principal, le règlement de l’immeuble et la tranquillité du voisinage, entretient les lieux et répond de ses dégradations. Il ne peut ni sous-louer ni céder son droit.'
          )
        ],
        [
          'Fin avec le bail principal',
          p(
            'La sous-location prend fin de plein droit à l’extinction du bail principal, quelle qu’en soit la cause. Le sous-locataire libère alors les lieux sans pouvoir réclamer d’indemnité au bailleur principal.'
          )
        ],
        [
          'Responsabilité',
          p(
            'Le sous-bailleur reste seul responsable envers le bailleur principal du paiement du loyer et de l’exécution du bail principal. Il répond à son égard des fautes du sous-locataire.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [
      signatureTenant('Le sous-bailleur'),
      { role: 'Le sous-locataire', name: '{{contact.fullName}}' },
      ...signatureOwner('Le bailleur principal (accord)')
    ],
    closing: MODEL_NOTICE
  }
});

const tenantFileChecklist = engineDoc({
  key: 'tenant-file-checklist',
  label: 'Liste de pièces du dossier locataire',
  description:
    'Liste des pièces à fournir par un candidat locataire selon son profil, avec le délai et le lieu de dépôt du dossier.',
  keywords: ['dossier locataire', 'pièces', 'checklist', 'documents à fournir', 'candidat', 'liste'],
  permission: 'CRM_CONTACTS_VIEW',
  steps: [
    { kind: 'entity', key: 'property', entity: 'property', label: 'Bien concerné', required: false },
    { kind: 'entity', key: 'candidate', entity: 'contact', label: 'Candidat', required: false },
    formStep('checklist', 'Pièces demandées', [
      fSelect(
        'profilCandidat',
        'Profil du candidat',
        ['Salarié', 'Fonctionnaire', 'Indépendant / commerçant', 'Société', 'Étudiant', 'Étranger / expatrié'],
        { required: true }
      ),
      fMulti('piecesDemandees', 'Pièces à fournir', FILE_DOCUMENTS, { required: true, allowOther: true }),
      fDate('delaiDepot', 'Délai de dépôt du dossier'),
      fText('lieuDepot', 'Lieu / canal de dépôt')
    ])
  ],
  template: {
    title: 'Liste de pièces du dossier locataire',
    subtitle: 'Profil : {{values.profilCandidat}}',
    sections: [
      sec(
        'Candidat et bien',
        kv(
          ['Candidat', '{{contact.fullName}}', 'contact.fullName'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email'],
          ['Bien concerné', '{{property.title}}', 'property.title'],
          ['Adresse du bien', '{{property.address}}', 'property.address']
        )
      ),
      sec(
        'Pièces à fournir',
        p(
          'Pour étudier votre candidature en tant que {{values.profilCandidat}}, merci de nous remettre les pièces suivantes : {{values.piecesDemandees | list}}.'
        ),
        p(
          'Les pièces demandées doivent être lisibles, en cours de validité et limitées à ce qui est nécessaire à l’étude du dossier.'
        )
      ),
      sec(
        'Modalités de dépôt',
        p('Date limite de dépôt du dossier : {{values.delaiDepot | date}}.', has('values.delaiDepot')),
        p('Lieu ou canal de dépôt : {{values.lieuDepot}}.', has('values.lieuDepot')),
        p('Pour toute question, contactez l’agence {{agency.name}}, au {{agency.phone}}.', has('agency.phone')),
        p('Pour toute question, contactez l’agence {{agency.name}}.', lacks('agency.phone')),
        p(
          'Les informations transmises sont traitées de manière confidentielle et uniquement pour l’étude de votre candidature.'
        )
      )
    ],
    closing: 'Document établi le {{today | date}} par {{agency.name}}.'
  }
});

const tenantWorksAuthorization = engineDoc({
  key: 'tenant-works-authorization',
  label: 'Autorisation de travaux du locataire',
  description:
    'Accord écrit du bailleur pour des travaux ou aménagements demandés par le locataire : nature, description, coût, prise en charge, remise en état à la sortie et assurance.',
  keywords: ['travaux', 'autorisation', 'aménagement', 'locataire', 'accord du bailleur', 'transformation'],
  steps: [
    ...leaseSteps,
    formStep('works', 'Travaux', [
      fMulti(
        'natureTravaux',
        'Nature des travaux',
        [
          'Peinture',
          'Cloison',
          'Pose de climatiseur',
          'Cuisine équipée',
          'Sanitaires',
          'Électricité',
          'Grilles / sécurité',
          'Revêtement de sol',
          'Enseigne'
        ],
        { required: true, allowOther: true }
      ),
      fArea('descriptionTravaux', 'Description détaillée', { required: true }),
      fMoney('coutEstime', 'Coût estimé'),
      fSelect('priseEnCharge', 'Prise en charge', ['Locataire', 'Bailleur', 'Partagée'], { required: true }),
      fSelect(
        'remiseEnEtat',
        'Remise en état à la sortie',
        ['Oui, aux frais du locataire', 'Non, travaux conservés par le bailleur'],
        { required: true }
      ),
      fDate('dateDebutTravaux', 'Début des travaux'),
      fText('entrepriseIntervenante', 'Entreprise intervenante'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Autorisation de travaux du locataire',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection('Le bailleur', 'Le locataire'),
      sec('Bien concerné', propertyRows),
      ...articles([
        [
          'Travaux autorisés',
          p('Le bailleur autorise le locataire à réaliser les travaux suivants : {{values.natureTravaux | list}}.'),
          p('Description : {{values.descriptionTravaux}}'),
          p('Date de début prévue : {{values.dateDebutTravaux | date}}.', has('values.dateDebutTravaux')),
          p('Entreprise intervenante : {{values.entrepriseIntervenante}}.', has('values.entrepriseIntervenante'))
        ],
        [
          'Conditions d’exécution',
          p(
            'Les travaux sont exécutés dans les règles de l’art, par des professionnels qualifiés, sans toucher à la structure de l’immeuble ni compromettre sa sécurité, et dans le respect du règlement de l’immeuble et du voisinage. Le locataire obtient les autorisations administratives éventuellement nécessaires.'
          )
        ],
        [
          'Coût et prise en charge',
          p('Coût estimé des travaux : {{values.coutEstime | money}}.', has('values.coutEstime')),
          p(
            'Prise en charge des travaux : {{values.priseEnCharge}}. Aucun remboursement ni déduction du loyer n’est dû sans accord écrit préalable du bailleur.'
          )
        ],
        [
          'Assurance',
          p(
            'Le locataire s’assure contre les risques liés aux travaux et répond des dommages causés à l’immeuble ou aux tiers pendant et après leur exécution.'
          )
        ],
        [
          'Remise en état ou abandon',
          p(
            'À la sortie, le locataire remet les lieux dans leur état initial, à ses frais, sauf accord contraire du bailleur : {{values.remiseEnEtat}}.'
          ),
          p(
            'Les aménagements conservés par le bailleur restent acquis à celui-ci sans indemnité, sauf convention contraire écrite.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [...signatureOwner('Le bailleur'), signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

// ---------------------------------------------------------------------------
// Priorité 3
// ---------------------------------------------------------------------------

const leaseTerrainRural = leaseContract({
  key: 'lease-terrain-rural',
  label: 'Bail de terrain (nu, à bâtir ou rural)',
  description:
    'Contrat de location d’un terrain nu, à bâtir, agricole ou destiné à une activité : nature et titre du terrain, usage autorisé, constructions, durée, redevance et restitution.',
  keywords: ['terrain', 'bail rural', 'parcelle', 'agricole', 'terrain nu', 'plantation', 'titre foncier'],
  title: 'Contrat de bail de terrain',
  landlordTitle: 'Le bailleur (propriétaire du terrain)',
  tenantTitle: 'Le preneur',
  tenantRole: 'Le preneur',
  extraFields: [
    fSelect(
      'natureTerrain',
      'Nature du terrain',
      [
        'Terrain nu',
        'Terrain à bâtir',
        'Terrain agricole',
        'Plantation',
        'Élevage',
        'Aire de stockage',
        'Base de chantier'
      ],
      { required: true }
    ),
    fText('superficie', 'Superficie (m² ou ha)', { required: true }),
    fText('titreFoncier', 'Titre foncier / référence'),
    fArea('usageAutorise', 'Usage autorisé', { required: true }),
    fSelect(
      'constructionsAutorisees',
      'Constructions autorisées',
      ['Aucune', 'Légères démontables', 'En dur avec accord écrit'],
      {
        required: true
      }
    ),
    fSelect('sortiePreneur', 'Sort des constructions à la sortie', [
      'Démolition par le preneur',
      'Abandon au bailleur sans indemnité',
      'Rachat par le bailleur'
    ])
  ],
  designation: [
    p('Nature du terrain : {{values.natureTerrain}}. Superficie : {{values.superficie}}.'),
    p('Titre foncier ou référence : {{values.titreFoncier}}.', has('values.titreFoncier')),
    p(
      'Le bailleur déclare être propriétaire du terrain ou en avoir la libre disposition, et le louer libre de toute occupation.'
    )
  ],
  destination: [p('Usage autorisé : {{values.usageAutorise}}. Tout autre usage exige l’accord écrit du bailleur.')],
  specific: [
    [
      'Constructions et améliorations',
      p('Constructions autorisées : {{values.constructionsAutorisees}}.'),
      p(
        'À la sortie du preneur, le sort des constructions et améliorations est le suivant : {{values.sortiePreneur}}.',
        has('values.sortiePreneur')
      ),
      p(
        'Le bail de terrain nu est distinct du bail à usage professionnel tant qu’aucune construction n’est exploitée avec l’accord du propriétaire ; le statut exact est à vérifier selon l’usage.'
      )
    ],
    [
      'Entretien, bornage et impôts',
      p(
        'Le preneur entretient le terrain, respecte les limites bornées et n’y laisse s’accumuler ni déchets ni dépôts dangereux. Les impôts et taxes liés à l’exploitation sont à la charge du preneur ; l’impôt foncier reste à la charge du bailleur, sauf clause particulière.'
      )
    ]
  ],
  tenantObligations: ['Le preneur respecte les règles foncières et d’aménagement applicables à l’usage du terrain.'],
  termination: [
    ...tenantNoticeBlocks('Le preneur'),
    p('Le bail peut être résilié pour manquement grave après mise en demeure restée sans effet.'),
    p(
      'À la fin du bail, le preneur restitue le terrain libre de toute occupation, dans l’état convenu, après un état des lieux contradictoire.'
    )
  ],
  registration:
    'Le présent bail est établi par écrit et, lorsque la réglementation foncière l’exige, enregistré ou publié ; les textes applicables (droit foncier, bail rural) sont à vérifier selon la nature du terrain.'
});

const noticeContestation = engineDoc({
  key: 'notice-contestation',
  label: 'Refus ou contestation de congé / préavis',
  description:
    'Courrier motivé par lequel une partie conteste ou refuse un congé ou un préavis reçu, avec l’exposé des motifs et la réserve de saisir la juridiction compétente.',
  keywords: ['contestation', 'refus de congé', 'forclusion', 'opposition', 'congé', 'préavis', 'locataire'],
  steps: [
    ...leaseSteps,
    formStep('contestation', 'Contestation', [
      fDate('dateReceptionConge', 'Date de réception du congé', { required: true }),
      fMulti(
        'motifContestation',
        'Motifs de contestation',
        [
          'Préavis non respecté',
          'Forme irrégulière de notification',
          'Motif non légitime',
          'Bénéficiaire non éligible',
          'Vente invoquée comme motif',
          'Mauvaise foi du bailleur',
          'Loyers payés'
        ],
        { required: true, allowOther: true }
      ),
      fArea('exposeFaits', 'Exposé des faits', { required: true }),
      fArea('piecesJointes', 'Pièces jointes'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Contestation de congé',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      sec(
        'Expéditeur',
        kv(
          ['Nom', '{{lease.renterName}}'],
          ['Adresse', '{{lease.renterAddress}}', 'lease.renterAddress'],
          ['Téléphone', '{{lease.renterPhone}}', 'lease.renterPhone']
        )
      ),
      sec(
        'Destinataire',
        kv(
          ['Bailleur', '{{lease.ownerName}}', 'lease.ownerName'],
          ['Agence', '{{agency.name}}'],
          ['Adresse', '{{agency.address}}', 'agency.address']
        )
      ),
      sec(
        undefined,
        placeDateByField(),
        pb('Objet : contestation du congé reçu le {{values.dateReceptionConge | date}} — bail n° {{lease.number}}'),
        p('Madame, Monsieur,')
      ),
      sec(
        'Références',
        p(
          'Je soussigné(e) {{lease.renterName}}, locataire du bien situé {{property.address | default:à l’adresse indiquée au bail}}, loué par le bail n° {{lease.number}}, ai reçu le {{values.dateReceptionConge | date}} un congé relatif à ce bail.'
        )
      ),
      sec(
        'Refus du congé',
        p(
          'Par la présente, je conteste ce congé et je refuse de quitter les lieux sur son fondement. Je continue d’occuper le bien et de remplir mes obligations de locataire.'
        )
      ),
      sec(
        'Motifs de la contestation',
        p('Ma contestation repose sur les motifs suivants : {{values.motifContestation | list}}.'),
        p('Exposé des faits : {{values.exposeFaits}}'),
        p('Pièces jointes : {{values.piecesJointes}}', has('values.piecesJointes'))
      ),
      sec(
        'Rappel des droits',
        p(
          'Je rappelle que la contestation d’un congé doit intervenir dans le délai de trente jours à compter de sa réception, que la présente lettre est adressée dans ce délai, et que le bien ne peut être repris que dans les conditions prévues par la réglementation en vigueur.'
        )
      ),
      sec(
        'Réserve de saisir la juridiction',
        p(
          'Le présent courrier ne se substitue pas à la saisine de la juridiction compétente : je me réserve d’y recourir, dans le délai légal, si le congé était maintenu. Je reste disposé(e) à rechercher une solution amiable. Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.'
        )
      )
    ],
    signatures: [signatureTenant('Le locataire')],
    closing: MODEL_NOTICE
  }
});

const precariousOccupation = engineDoc({
  key: 'precarious-occupation',
  label: 'Convention d’occupation précaire',
  description:
    'Convention d’occupation temporaire et révocable d’un bien, sans droit au renouvellement ni au maintien dans les lieux : cause de la précarité, durée, indemnité d’occupation et restitution.',
  keywords: ['occupation précaire', 'précaire', 'temporaire', 'révocable', 'convention', 'occupant'],
  permission: 'RENTAL_LEASES_CREATE',
  steps: [
    propertyStep,
    { kind: 'entity', key: 'owner', entity: 'owner', label: 'Propriétaire', required: false },
    { kind: 'entity', key: 'occupant', entity: 'contact', label: 'Occupant', required: true },
    formStep('occupation', 'Occupation', [
      fDate('dateDebut', 'Début de l’occupation', { required: true }),
      fDate('dateFin', 'Fin prévue'),
      fSelect(
        'causePrecarite',
        'Cause de la précarité',
        [
          'Vente en cours',
          'Travaux ou démolition prévus',
          'Attente d’une décision',
          'Dans l’attente d’un bail',
          'Tolérance du propriétaire'
        ],
        { required: true }
      ),
      fMoney('indemniteOccupation', 'Indemnité d’occupation mensuelle'),
      fText('usage', 'Usage autorisé', { required: true }),
      fNumber('preavisRevocation', 'Délai de révocation (jours)', { required: true, default: 30 }),
      fMoney('cautionOccupation', 'Caution'),
      dateDocField,
      lieuField
    ])
  ],
  template: {
    title: 'Convention d’occupation précaire',
    subtitle: '{{property.title | default:Bien occupé}}',
    sections: [
      sec(
        'Les parties',
        pb('Le propriétaire'),
        kv(
          ['Nom', '{{owner.fullName}}', 'owner.fullName'],
          ['Agence gestionnaire', '{{agency.name}}'],
          ['Téléphone', '{{owner.phone}}', 'owner.phone']
        ),
        pb('L’occupant'),
        kv(
          ['Nom', '{{contact.fullName}}'],
          ['Adresse', '{{contact.address}}', 'contact.address'],
          ['Téléphone', '{{contact.phone}}', 'contact.phone'],
          ['E-mail', '{{contact.email}}', 'contact.email']
        )
      ),
      ...articles([
        ['Bien mis à disposition', propertyRows, p('Usage autorisé : {{values.usage}}.')],
        [
          'Cause de la précarité',
          p(
            'La présente convention est conclue à titre précaire en raison de la situation suivante : {{values.causePrecarite}}. Les parties reconnaissent que cette situation justifie l’absence de bail de droit commun.'
          )
        ],
        [
          'Durée et révocation',
          p(
            'L’occupation commence le {{values.dateDebut | date}} et se poursuit jusqu’au {{values.dateFin | date}}.',
            has('values.dateFin')
          ),
          p(
            'L’occupation commence le {{values.dateDebut | date}}, pour une durée indéterminée, tant que dure la situation à l’origine de la précarité.',
            lacks('values.dateFin')
          ),
          p(
            'Le propriétaire peut mettre fin à l’occupation à tout moment, avec un délai de {{values.preavisRevocation}} jours notifié par écrit ; l’occupant peut y mettre fin dans le même délai.'
          )
        ],
        [
          'Indemnité d’occupation',
          p(
            'L’occupant verse une indemnité d’occupation mensuelle de {{values.indemniteOccupation | money}}, payable d’avance. Cette indemnité n’est pas un loyer.',
            has('values.indemniteOccupation')
          ),
          p(
            'L’occupation est consentie sans indemnité d’occupation, l’occupant supportant les charges liées à sa consommation.',
            lacks('values.indemniteOccupation')
          ),
          p(
            'Une caution de {{values.cautionOccupation | money}} est versée ; elle est restituée à la sortie, déduction faite des sommes dues.',
            has('values.cautionOccupation')
          )
        ],
        [
          'Absence de droit au maintien',
          p(
            'L’occupant reconnaît que la présente convention ne lui confère ni droit au renouvellement, ni droit au maintien dans les lieux, ni propriété commerciale. La qualification de la convention peut être discutée si ces conditions ne sont pas respectées.'
          )
        ],
        [
          'Restitution',
          p(
            'À l’échéance ou à la révocation, l’occupant libère les lieux, les remet en bon état et restitue les clés ; un état des lieux contradictoire est dressé à l’entrée et à la sortie.'
          )
        ]
      ]),
      sec(undefined, placeDateByField())
    ],
    signatures: [...signatureOwnerEntity('Le propriétaire'), { role: 'L’occupant', name: '{{contact.fullName}}' }],
    closing: MODEL_NOTICE
  }
});

const tacitRenewalNotice = engineDoc({
  key: 'tacit-renewal-notice',
  label: 'Notification de reconduction tacite',
  description:
    'Courrier informant le locataire que le bail est reconduit tacitement dans les mêmes conditions pour une nouvelle période.',
  keywords: ['reconduction tacite', 'bail', 'information', 'renouvellement', 'locataire'],
  steps: [
    ...leaseSteps,
    formStep('tacit', 'Reconduction', [
      fDate('dateEcheance', 'Date d’échéance du bail', { required: true, prefill: 'lease.endDate' }),
      fSelect('dureeReconduction', 'Nouvelle période', DURATIONS, { required: true }),
      fCheck('rappelRevision', 'Rappeler la révision possible du loyer (3 ans)'),
      dateDocField
    ])
  ],
  template: {
    title: 'Notification de reconduction tacite du bail',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      agencySenderSection,
      tenantAddresseeSection,
      sec(
        undefined,
        pr('Le {{values.dateDocument | date}}'),
        pb('Objet : reconduction tacite du bail n° {{lease.number}}'),
        p('Madame, Monsieur,')
      ),
      sec(
        'Rappel du bail',
        kv(
          ['Bail n°', '{{lease.number}}', 'lease.number'],
          ['Bien', '{{property.title}}', 'property.title'],
          ['Adresse', '{{property.address}}', 'property.address'],
          ['Terme du bail', '{{values.dateEcheance | date}}']
        )
      ),
      sec(
        'Constat de la reconduction',
        p(
          'Le bail désigné ci-dessus arrive à échéance le {{values.dateEcheance | date}}. Aucun congé n’ayant été délivré dans les formes et délais prévus, nous vous informons qu’il est reconduit tacitement pour la période suivante : {{values.dureeReconduction}}.'
        )
      ),
      sec(
        'Conditions maintenues',
        p(
          'La reconduction a lieu aux mêmes conditions que le bail initial : le loyer, les charges, le dépôt de garantie et les autres clauses demeurent inchangés.'
        ),
        p(
          'Nous rappelons que le loyer peut être révisé à l’issue de chaque période prévue par la réglementation, par notification écrite préalable, dans les conditions prévues par la réglementation en vigueur.',
          has('values.rappelRevision')
        )
      ),
      sec(
        'Rappel des droits et obligations',
        p(
          'Chaque partie conserve ses droits et obligations, notamment le droit de donner congé dans les formes et délais prévus au bail et par la réglementation en vigueur. Ce régime de reconduction est propre au bail d’habitation ; il peut être exclu pour un bail professionnel ou commercial soumis au droit OHADA.'
        ),
        p('Nous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.')
      )
    ],
    signatures: [{ role: 'Pour l’agence', name: '{{agency.name}}' }],
    closing: MODEL_NOTICE
  }
});

const rubric = (label: string): EngineCondition => ({ path: 'values.rubriques', includes: label });
const rubricSection = (label: string, ...blocks: EngineBlock[]): EngineSection => ({
  heading: label,
  showIf: rubric(label),
  blocks
});

const tenantInformationNotice = engineDoc({
  key: 'tenant-information-notice',
  label: 'Notice d’information au locataire',
  description:
    'Notice remise à l’entrée dans les lieux : paiement du loyer, entretien, signalement des pannes, assurance, compteurs, déchets, sécurité, urgences et procédure de départ.',
  keywords: ['notice', 'information locataire', 'guide', 'accueil', 'entrée dans les lieux', 'livret'],
  steps: [
    ...leaseSteps,
    formStep('notice', 'Notice', [
      fMulti(
        'rubriques',
        'Rubriques à inclure',
        [
          'Paiement du loyer',
          'Entretien courant',
          'Signalement des pannes',
          'Assurance habitation',
          'Compteurs eau et électricité',
          'Collecte des déchets',
          'Sécurité',
          'Numéros d’urgence',
          'Procédure de départ',
          'Règlement intérieur'
        ],
        { required: true }
      ),
      fText('contactGestion', 'Contact gestion'),
      { key: 'numeroUrgence', label: 'Numéro d’urgence', type: 'phone' },
      fCheck('portailLocataire', 'Accès au portail locataire')
    ])
  ],
  template: {
    title: 'Notice d’information au locataire',
    subtitle: '{{property.title | default:Votre logement}} — bail n° {{lease.number}}',
    sections: [
      sec(
        'Bienvenue',
        p(
          'Bienvenue, {{lease.renterName}}. Cette notice vous aide à bien vivre dans votre logement situé {{property.address | default:à l’adresse indiquée au bail}}. Elle a une valeur d’information : seul votre bail fait foi.'
        ),
        p(
          'Vous pouvez suivre votre bail et vos paiements depuis votre accès au portail locataire.',
          has('values.portailLocataire')
        )
      ),
      sec(
        'Vos contacts',
        kv(
          ['Agence', '{{agency.name}}'],
          ['Téléphone de l’agence', '{{agency.phone}}', 'agency.phone'],
          ['E-mail', '{{agency.email}}', 'agency.email'],
          ['Contact gestion', '{{values.contactGestion}}', 'values.contactGestion'],
          ['Numéro d’urgence', '{{values.numeroUrgence}}', 'values.numeroUrgence']
        )
      ),
      rubricSection(
        'Paiement du loyer',
        p(
          'Votre loyer est de {{lease.rentAmount | money}} ; il est payable au plus tard le {{lease.dueDay}} de la période. Gardez la preuve de chacun de vos paiements ; une quittance vous est remise sur demande.',
          {
            all: [has('lease.rentAmount'), has('lease.dueDay')]
          }
        ),
        p(
          'Le loyer est payable à la date prévue au bail. Gardez la preuve de chacun de vos paiements ; une quittance vous est remise sur demande.',
          lacks('lease.rentAmount')
        )
      ),
      rubricSection(
        'Entretien courant',
        p(
          'Vous assurez l’entretien courant et les menues réparations : propreté, joints, ampoules, serrures, petits équipements. Les grosses réparations incombent au bailleur.'
        )
      ),
      rubricSection(
        'Signalement des pannes',
        p(
          'Signalez rapidement à l’agence toute panne, fuite ou dégât, de préférence par écrit, en décrivant le problème. Pour éviter l’aggravation d’un sinistre, coupez l’eau ou l’électricité en cas de danger.'
        )
      ),
      rubricSection(
        'Assurance habitation',
        p(
          'Souscrivez une assurance couvrant les risques locatifs (incendie, dégâts des eaux) et conservez votre attestation, que l’agence peut vous demander.'
        )
      ),
      rubricSection(
        'Compteurs eau et électricité',
        p(
          'Relevez vos compteurs à l’entrée, faites ouvrir ou transférer vos abonnements à votre nom et réglez vos factures à temps.'
        )
      ),
      rubricSection(
        'Collecte des déchets',
        p(
          'Déposez vos ordures dans des sacs fermés aux emplacements et horaires prévus ; ne laissez pas d’encombrants dans les parties communes.'
        )
      ),
      rubricSection(
        'Sécurité',
        p(
          'Fermez portes et fenêtres en votre absence, ne confiez pas vos clés à des inconnus et gardez les issues dégagées. Ne stockez pas de produits dangereux.'
        )
      ),
      rubricSection(
        'Numéros d’urgence',
        p(
          'En cas d’urgence (incendie, accident, malaise), appelez d’abord les secours, puis informez l’agence. Numéro d’urgence de la gestion : {{values.numeroUrgence}}.',
          has('values.numeroUrgence')
        ),
        p(
          'En cas d’urgence (incendie, accident, malaise), appelez d’abord les secours, puis informez l’agence.',
          lacks('values.numeroUrgence')
        )
      ),
      rubricSection(
        'Procédure de départ',
        p(
          'Pour quitter le logement, donnez congé par écrit dans le délai de préavis prévu au bail, convenez d’un état des lieux de sortie, soldez vos factures et remettez les clés. Le dépôt de garantie vous est restitué dans le délai prévu par la réglementation, déduction faite des sommes dues et justifiées.'
        )
      ),
      rubricSection(
        'Règlement intérieur',
        p(
          'Respectez le règlement intérieur de l’immeuble, annexé au bail le cas échéant : silence, parties communes, stationnement, animaux et visiteurs.'
        )
      )
    ],
    closing: 'Notice remise le {{today | date}} par {{agency.name}}. Document d’information non contractuel.'
  }
});

export const locatifDefinitions: DocumentDefinition[] = [
  leaseHabitation,
  leaseCommercial,
  rentReceipt,
  rentStatement,
  leaseNoticeTenant,
  // Priorité 1
  depositReceipt,
  depositRefund,
  guarantorDeed,
  landlordNoticeLeave,
  leaseAmendment,
  leaseCommercialOhada,
  leaseHabitationMeuble,
  leaseHabitationVide,
  leaseProfessionnel,
  leaseRenewal,
  leaseTerminationAmicable,
  rentDueNotice,
  rentReminder1,
  rentReminder2,
  rentRevisionNotice,
  tenantApplication,
  // Priorité 2
  buildingRules,
  guarantorCommitment,
  leaseColocation,
  leaseGarageParking,
  leaseSaisonnier,
  noticeAcknowledgement,
  renewalRequestProfessional,
  sublease,
  tenantFileChecklist,
  tenantWorksAuthorization,
  // Priorité 3
  leaseTerrainRural,
  noticeContestation,
  precariousOccupation,
  tacitRenewalNotice,
  tenantInformationNotice
];
