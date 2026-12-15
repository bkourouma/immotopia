import type { BuiltinDocxDefinition, DocumentDefinition, EngineDefinition, EntityStepDef, FieldDef } from '../types';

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

export const locatifDefinitions: DocumentDefinition[] = [
  leaseHabitation,
  leaseCommercial,
  rentReceipt,
  rentStatement,
  leaseNoticeTenant
];
