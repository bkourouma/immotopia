import type { DocumentDefinition, EngineDefinition } from '../types';

/** Définitions de la catégorie « travaux ». */

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : pour que le document
 * imprimé soit lisible, la valeur de chaque option de cette définition est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const URGENCY_LEVELS = ['Normale', 'Urgente', 'Très urgente (intervention immédiate)'];

const CATEGORIES = [
  'Plomberie',
  'Électricité',
  'Serrurerie',
  'Peinture',
  'Climatisation',
  'Menuiserie',
  'Maçonnerie',
  'Nettoyage',
  'Jardinage',
  'Autre'
];

/** Problèmes courants, regroupés par métier (plomberie, électricité, serrurerie, etc.). */
const PROBLEMS = [
  'Fuite d’eau',
  'Robinet qui goutte',
  'Canalisation bouchée',
  'Chauffe-eau en panne',
  'WC bouché',
  'Panne de courant',
  'Prise défectueuse',
  'Disjoncteur qui saute',
  'Éclairage défaillant',
  'Porte qui ne ferme plus',
  'Serrure bloquée',
  'Vitre cassée',
  'Infiltration d’eau',
  'Moisissure',
  'Fissure',
  'Peinture dégradée',
  'Climatisation en panne',
  'Nuisibles (rats, cafards, termites)',
  'Autre problème'
];

const interventionSheet: EngineDefinition = {
  key: 'intervention-sheet',
  categoryKey: 'travaux',
  label: 'Fiche d’intervention',
  description:
    'Fiche à remettre à un prestataire ou à un technicien pour une intervention dans un bien : problèmes constatés, urgence, description et coût estimé, avec un cadre à remplir à la main après l’intervention.',
  keywords: [
    'intervention',
    'fiche d’intervention',
    'fiche d intervention',
    'maintenance',
    'réparation',
    'reparation',
    'panne',
    'dépannage',
    'depannage',
    'travaux',
    'plomberie',
    'électricité',
    'electricite',
    'prestataire',
    'technicien',
    'ordre de travail',
    'bon d’intervention'
  ],
  // Permission de gestion de la maintenance côté agence (MAINTENANCE_TENANT est celle du locataire).
  requiredPermission: 'MAINTENANCE_ADMIN',
  viewPermission: 'MAINTENANCE_ADMIN',
  steps: [
    { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: true },
    {
      kind: 'entity',
      key: 'lease',
      entity: 'lease',
      label: 'Bail (facultatif)',
      required: false,
      dependsOn: 'property'
    },
    { kind: 'entity', key: 'vendor', entity: 'vendor', label: 'Prestataire (facultatif)', required: false },
    {
      kind: 'form',
      key: 'intervention',
      label: 'Intervention',
      fields: [
        { key: 'interventionDate', label: 'Date de la demande', type: 'date', required: true, prefill: 'today' },
        {
          key: 'urgency',
          label: 'Urgence',
          type: 'select',
          required: true,
          default: 'Normale',
          options: options(URGENCY_LEVELS)
        },
        { key: 'category', label: 'Catégorie', type: 'select', options: options(CATEGORIES) },
        {
          key: 'problems',
          label: 'Problèmes constatés',
          type: 'multiselect',
          options: options(PROBLEMS),
          allowOther: true
        },
        {
          key: 'description',
          label: 'Description de l’intervention',
          type: 'textarea',
          required: true,
          placeholder: 'Où se situe le problème, depuis quand, ce qui a déjà été essayé…'
        },
        { key: 'estimatedCost', label: 'Coût estimé', type: 'money' },
        {
          key: 'technician',
          label: 'Technicien / intervenant',
          type: 'text',
          prefill: 'vendor.name',
          helpText: 'Prérempli avec le prestataire choisi ; à modifier si un autre technicien intervient.'
        }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Fiche d’intervention',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: [
      {
        heading: 'Bien',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Désignation', value: '{{property.title}}', showIf: { path: 'property.title', filled: true } },
              {
                label: 'Référence',
                value: '{{property.reference}}',
                showIf: { path: 'property.reference', filled: true }
              },
              { label: 'Adresse', value: '{{property.address}}', showIf: { path: 'property.address', filled: true } },
              { label: 'Type', value: '{{property.type}}', showIf: { path: 'property.type', filled: true } }
            ]
          }
        ]
      },
      {
        heading: 'Locataire',
        showIf: { path: 'lease.id', filled: true },
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Nom', value: '{{lease.renterName}}', showIf: { path: 'lease.renterName', filled: true } },
              {
                label: 'Téléphone',
                value: '{{lease.renterPhone}}',
                showIf: { path: 'lease.renterPhone', filled: true }
              }
            ]
          }
        ]
      },
      {
        heading: 'Prestataire',
        showIf: { path: 'vendor.id', filled: true },
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Nom', value: '{{vendor.name}}', showIf: { path: 'vendor.name', filled: true } },
              { label: 'Téléphone', value: '{{vendor.phone}}', showIf: { path: 'vendor.phone', filled: true } },
              {
                label: 'Spécialité',
                value: '{{vendor.specialty}}',
                showIf: { path: 'vendor.specialty', filled: true }
              }
            ]
          }
        ]
      },
      {
        heading: 'Demande',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Date de la demande', value: '{{values.interventionDate | date}}' },
              { label: 'Urgence', value: '{{values.urgency}}', showIf: { path: 'values.urgency', filled: true } },
              { label: 'Catégorie', value: '{{values.category}}', showIf: { path: 'values.category', filled: true } },
              {
                label: 'Intervenant',
                value: '{{values.technician}}',
                showIf: { path: 'values.technician', filled: true }
              }
            ]
          }
        ]
      },
      {
        heading: 'Problèmes constatés',
        showIf: { path: 'values.problems', filled: true },
        blocks: [{ type: 'paragraph', text: '{{values.problems | list}}.' }]
      },
      {
        heading: 'Description',
        blocks: [{ type: 'paragraph', align: 'justify', text: '{{values.description}}' }]
      },
      {
        heading: 'Coût estimé',
        showIf: { path: 'values.estimatedCost', filled: true },
        blocks: [{ type: 'paragraph', text: '{{values.estimatedCost | money}}' }]
      },
      {
        heading: 'Compte rendu (à remplir après l’intervention)',
        blocks: [
          {
            type: 'table',
            columns: ['Intervention réalisée le', 'Coût final', 'Observations'],
            rows: [
              ['', '', ''],
              ['', '', '']
            ]
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le demandeur', name: '{{actor.fullName}}' },
      { role: 'Le prestataire', name: '{{vendor.name}}', showIf: { path: 'vendor.name', filled: true } },
      { role: 'Le prestataire', showIf: { path: 'vendor.name', filled: false } }
    ]
  }
};

export const travauxDefinitions: DocumentDefinition[] = [interventionSheet];
