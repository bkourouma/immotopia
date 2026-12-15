import type {
  DocumentDefinition,
  EngineBlock,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityStepDef,
  FieldDef,
  FormStepDef
} from '../types';

/**
 * Définitions de la catégorie « etat-des-lieux » : états des lieux, inventaires, remises de clés,
 * relevés de compteurs et courriers associés. Tous les documents sont produits par le moteur
 * (PDF et DOCX). Beaucoup sont « à compléter à la main » : les tableaux comportent des lignes
 * pré-remplies (pièces, éléments) et des colonnes d’observation laissées vides.
 *
 * Le moteur n’affiche que la VALEUR d’un select : la valeur de chaque option est donc son libellé
 * français.
 */

const PERMISSION = 'RENTAL_DOCUMENTS_GENERATE';
const VIEW_PERMISSION = 'RENTAL_DOCUMENTS_VIEW';
const VOID_PERMISSION = 'RENTAL_DOCUMENTS_EDIT';

const LEGAL_MENTION = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';

const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

// ---------------------------------------------------------------------------
// Listes d’options
// ---------------------------------------------------------------------------

const ROOMS = [
  'Entrée / hall',
  'Salon / séjour',
  'Cuisine',
  'Chambre 1',
  'Chambre 2',
  'Chambre 3',
  'Salle de bain',
  'WC',
  'Couloir',
  'Balcon / terrasse',
  'Cour / jardin',
  'Garage / parking',
  'Buanderie',
  'Cave / débarras',
  'Toiture / terrasse'
];

const OVERALL_STATES = ['Neuf', 'Bon état', 'État d’usage', 'Mauvais état', 'Hors service', 'Absent'];

const DISORDERS = [
  'Peinture écaillée ou tachée',
  'Fissures',
  'Traces d’humidité / infiltrations',
  'Moisissures',
  'Carrelage fendu ou cassé',
  'Sol rayé ou taché',
  'Faux plafond abîmé',
  'Porte endommagée',
  'Serrure ou poignée défectueuse',
  'Vitre fêlée ou cassée',
  'Jalousies / volets défectueux',
  'Moustiquaires déchirées',
  'Prise ou interrupteur défectueux',
  'Luminaire absent',
  'Robinet qui fuit',
  'Chasse d’eau défectueuse',
  'Évacuation bouchée',
  'Sanitaire ébréché',
  'Chauffe-eau en panne',
  'Climatiseur en panne',
  'Ventilateur défectueux',
  'Sonnette / interphone HS',
  'Portail défectueux',
  'Traces de termites'
];

const EQUIPMENTS = [
  'Installation électrique',
  'Plomberie',
  'Climatisation',
  'Chauffe-eau',
  'Meubles de cuisine',
  'Sanitaires',
  'Portes et serrures',
  'Fenêtres et grilles',
  'Interphone',
  'Portail',
  'Groupe électrogène',
  'Surpresseur / réservoir'
];

const PRESENT_PARTIES = ['Bailleur', 'Locataire', 'Agent de l’agence', 'Mandataire', 'Témoin'];

const MOMENT_ENTRY_EXIT = ['Entrée', 'Sortie'];

// ---------------------------------------------------------------------------
// Étapes et champs communs
// ---------------------------------------------------------------------------

const propertyStep: EntityStepDef = {
  kind: 'entity',
  key: 'property',
  entity: 'property',
  label: 'Bien',
  required: false
};

const leaseStep: EntityStepDef = {
  kind: 'entity',
  key: 'lease',
  entity: 'lease',
  label: 'Bail',
  required: true,
  dependsOn: 'property'
};

const tenantClientStep: EntityStepDef = {
  kind: 'entity',
  key: 'tenantClient',
  entity: 'tenantClient',
  label: 'Locataire',
  required: false
};

const form = (label: string, fields: FieldDef[]): FormStepDef => ({ kind: 'form', key: 'form', label, fields });

const selectField = (
  key: string,
  label: string,
  choices: string[],
  required = false,
  allowOther = false
): FieldDef => ({
  key,
  label,
  type: 'select',
  required,
  options: options(choices),
  ...(allowOther ? { allowOther: true } : {})
});

const multiField = (key: string, label: string, choices: string[], required = false): FieldDef => ({
  key,
  label,
  type: 'multiselect',
  required,
  options: options(choices),
  allowOther: true
});

const dateField = (key: string, label: string, required = true, today = false): FieldDef => ({
  key,
  label,
  type: 'date',
  required,
  ...(today ? { prefill: 'today' } : {})
});

const textField = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'text',
  required,
  ...extra
});

const areaField = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'textarea',
  required,
  ...extra
});

const filled = (path: string) => ({ path, filled: true });

// ---------------------------------------------------------------------------
// Blocs de gabarit communs
// ---------------------------------------------------------------------------

const partiesSection = (heading: string, withTenantClient = false): EngineSection => ({
  heading,
  blocks: [
    {
      type: 'keyValue',
      rows: [
        { label: 'Bailleur', value: '{{lease.ownerName}}', showIf: filled('lease.ownerName') },
        { label: 'Locataire', value: '{{lease.renterName}}' },
        { label: 'Téléphone du locataire', value: '{{lease.renterPhone}}', showIf: filled('lease.renterPhone') },
        ...(withTenantClient
          ? [
              {
                label: 'Téléphone du locataire',
                value: '{{tenantClient.phone}}',
                showIf: { all: [filled('tenantClient.phone'), { path: 'lease.renterPhone', filled: false }] }
              }
            ]
          : []),
        { label: 'Agence', value: '{{agency.name}}' }
      ]
    }
  ]
});

const bienSection = (heading: string): EngineSection => ({
  heading,
  blocks: [
    {
      type: 'keyValue',
      rows: [
        { label: 'Désignation', value: '{{property.title}}' },
        { label: 'Référence', value: '{{property.reference}}', showIf: filled('property.reference') },
        { label: 'Adresse', value: '{{property.address}}', showIf: filled('property.address') },
        { label: 'Type', value: '{{property.type}}', showIf: filled('property.type') },
        { label: 'Surface', value: '{{property.surface}} m²', showIf: filled('property.surface') },
        { label: 'Bail n°', value: '{{lease.number}}', showIf: filled('lease.number') }
      ]
    }
  ]
});

const FIXED_ELEMENTS = ['Sols', 'Murs', 'Plafond', 'Portes / serrures', 'Fenêtres / jalousies', 'Prises et luminaires'];

const ROOM_ELEMENTS: Record<string, string[]> = {
  Cuisine: [...FIXED_ELEMENTS, 'Évier / robinetterie', 'Meubles de cuisine'],
  'Salle de bain': [...FIXED_ELEMENTS, 'Sanitaires', 'Robinetterie / évacuation', 'Ventilation'],
  WC: [...FIXED_ELEMENTS, 'Cuvette / chasse d’eau', 'Ventilation'],
  'Balcon / terrasse': ['Sol / dalle', 'Garde-corps / murets', 'Évacuation des eaux', 'Éclairage'],
  'Cour / jardin': ['Sol / végétation', 'Clôture / murs', 'Portail / porte', 'Éclairage', 'Évacuation des eaux'],
  'Garage / parking': ['Sol / dalle', 'Murs', 'Porte / portail', 'Éclairage'],
  'Toiture / terrasse': ['Étanchéité / couverture', 'Évacuation des eaux', 'Garde-corps / murets']
};

/** Un tableau par pièce, affiché seulement si la pièce a été cochée dans le formulaire. */
function roomSections(columns: string[], rooms: string[], field: string, elements?: Record<string, string[]>) {
  return rooms.map<EngineSection>(room => ({
    heading: room,
    showIf: { path: `values.${field}`, includes: room },
    blocks: [
      {
        type: 'table',
        columns,
        rows: (elements?.[room] ?? ROOM_ELEMENTS[room] ?? FIXED_ELEMENTS).map(element => [
          element,
          ...columns.slice(1).map(() => '')
        ])
      }
    ]
  }));
}

const blankRows = (count: number, columns: number): string[][] =>
  Array.from({ length: count }, () => Array.from({ length: columns }, () => ''));

const equipmentTable = (columns: string[]): EngineBlock => ({
  type: 'table',
  columns,
  rows: [
    'Installation électrique',
    'Plomberie / robinetterie',
    'Climatisation / ventilateurs',
    'Chauffe-eau',
    'Serrures et clés',
    'Interphone / portail'
  ].map(element => [element, ...columns.slice(1).map(() => '')])
});

const otherZonesTable = (columns: string[]): EngineSection => ({
  heading: 'Autres pièces ou zones (à compléter)',
  blocks: [{ type: 'table', columns: ['Pièce ou zone', ...columns], rows: blankRows(4, columns.length + 1) }]
});

const meterRows = [
  { label: 'Eau', value: '{{values.compteurEau}}', showIf: filled('values.compteurEau') },
  { label: 'Électricité', value: '{{values.compteurElec}}', showIf: filled('values.compteurElec') },
  { label: 'Gaz', value: '{{values.compteurGaz}}', showIf: filled('values.compteurGaz') }
];

const meterSection = (heading: string): EngineSection => ({
  heading,
  blocks: [
    {
      type: 'paragraph',
      text: 'Index relevés contradictoirement lors de l’état des lieux :'
    },
    { type: 'keyValue', rows: meterRows },
    {
      type: 'paragraph',
      text: 'Aucun index n’a été relevé : à compléter à la main (eau : ……… ; électricité : ……… ; gaz : ………).',
      showIf: {
        all: [
          { path: 'values.compteurEau', filled: false },
          { path: 'values.compteurElec', filled: false },
          { path: 'values.compteurGaz', filled: false }
        ]
      }
    }
  ]
});

const edlSignatures: EngineSignature[] = [
  { role: 'Le bailleur ou son représentant', name: '{{lease.ownerName | default:}}' },
  { role: 'Le locataire', name: '{{lease.renterName}}' },
  { role: 'Pour l’agence', name: '{{agency.name}}' }
];

const edlClosing = `Fait en autant d’exemplaires que de parties, chacune reconnaissant avoir reçu le sien. ${LEGAL_MENTION}`;

const letterOpening = (dateField: string): EngineBlock[] => [
  {
    type: 'paragraph',
    align: 'right',
    text: 'Fait à {{agency.city}}, le {{values.' + dateField + ' | date}}',
    showIf: filled('agency.city')
  },
  {
    type: 'paragraph',
    align: 'right',
    text: 'Le {{values.' + dateField + ' | date}}',
    showIf: { path: 'agency.city', filled: false }
  }
];

// ---------------------------------------------------------------------------
// Fabrique
// ---------------------------------------------------------------------------

type EdlDraft = Omit<
  EngineDefinition,
  'categoryKey' | 'requiredPermission' | 'viewPermission' | 'voidPermission' | 'formats' | 'source'
>;

const edl = (draft: EdlDraft): EngineDefinition => ({
  ...draft,
  categoryKey: 'etat-des-lieux',
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  formats: ['pdf', 'docx'],
  source: 'engine'
});

// ---------------------------------------------------------------------------
// P1
// ---------------------------------------------------------------------------

const edlEntreeHabitation = edl({
  key: 'edl-entree-habitation',
  label: 'État des lieux d’entrée (habitation)',
  description:
    'État des lieux contradictoire à l’entrée du locataire, pièce par pièce, avec équipements, compteurs et clés remises.',
  keywords: ['état des lieux', 'entrée', 'habitation', 'check-in', 'locataire', 'emménagement'],
  steps: [
    propertyStep,
    leaseStep,
    tenantClientStep,
    form('État des lieux d’entrée', [
      dateField('dateEtatDesLieux', 'Date de l’état des lieux', true, true),
      textField('heureEtatDesLieux', 'Heure'),
      multiField('piecesInspectees', 'Pièces et zones inspectées', ROOMS, true),
      selectField('etatGeneral', 'État général du logement', OVERALL_STATES, true),
      multiField('desordres', 'Désordres constatés', [...DISORDERS, 'Aucun désordre']),
      areaField('detailParPiece', 'Détail par pièce (sols, murs, plafond, ouvrants, équipements)', true),
      multiField('equipementsVerifies', 'Équipements vérifiés', EQUIPMENTS),
      textField('compteurEau', 'Index compteur d’eau'),
      textField('compteurElec', 'Index compteur d’électricité'),
      textField('compteurGaz', 'Index compteur de gaz'),
      areaField('cles', 'Clés et accès remis'),
      areaField('observationsLocataire', 'Observations du locataire'),
      { key: 'delaiReserves', label: 'Délai pour formuler des réserves (jours)', type: 'number' },
      multiField('presentPar', 'Présent à l’état des lieux', PRESENT_PARTIES, true)
    ])
  ],
  template: {
    title: 'État des lieux d’entrée',
    subtitle: 'Logement à usage d’habitation — constat contradictoire',
    sections: [
      partiesSection('Article 1 – Identification des parties', true),
      bienSection('Article 2 – Adresse et description du bien'),
      {
        heading: 'Cadre de l’état des lieux',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Date', value: '{{values.dateEtatDesLieux | date}}' },
              { label: 'Heure', value: '{{values.heureEtatDesLieux}}', showIf: filled('values.heureEtatDesLieux') },
              { label: 'Personnes présentes', value: '{{values.presentPar | list}}' },
              { label: 'Pièces et zones inspectées', value: '{{values.piecesInspectees | list}}' },
              { label: 'État général du logement', value: '{{values.etatGeneral}}' }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Pièce par pièce : sols, murs, plafonds, ouvrants',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Pour chaque pièce, l’état de chaque élément est porté dans les tableaux ci-dessous (neuf, bon état, état d’usage, mauvais état, hors service ou absent), avec les observations utiles.'
          },
          { type: 'paragraph', text: '{{values.detailParPiece}}' },
          {
            type: 'paragraph',
            bold: true,
            text: 'Désordres constatés : {{values.desordres | list}}.',
            showIf: filled('values.desordres')
          }
        ]
      },
      ...roomSections(['Élément', 'État à l’entrée', 'Observations'], ROOMS, 'piecesInspectees'),
      otherZonesTable(['État à l’entrée', 'Observations']),
      {
        heading: 'Article 4 – Équipements et installations',
        blocks: [
          {
            type: 'paragraph',
            text: 'Équipements vérifiés : {{values.equipementsVerifies | list}}.',
            showIf: filled('values.equipementsVerifies')
          },
          equipmentTable(['Équipement', 'Fonctionnement', 'Observations'])
        ]
      },
      meterSection('Article 5 – Relevés des compteurs'),
      {
        heading: 'Article 6 – Clés remises',
        blocks: [
          { type: 'paragraph', text: '{{values.cles}}', showIf: filled('values.cles') },
          {
            type: 'paragraph',
            text: 'Clés et accès remis au locataire : à compléter à la main (nombre et nature).',
            showIf: { path: 'values.cles', filled: false }
          }
        ]
      },
      {
        heading: 'Article 7 – Observations et réserves',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Observations du locataire : {{values.observationsLocataire}}',
            showIf: filled('values.observationsLocataire')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le locataire dispose d’un délai de {{values.delaiReserves}} jours à compter de ce jour pour formuler par écrit des réserves complémentaires.',
            showIf: filled('values.delaiReserves')
          },
          {
            type: 'paragraph',
            text: 'Réserves complémentaires : ……………………………………………………………………………………………………………'
          }
        ]
      },
      {
        heading: 'Article 8 – Signatures contradictoires',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les parties reconnaissent que le présent état des lieux a été établi contradictoirement et en leur présence, et que chacune a pu formuler ses observations avant signature.'
          }
        ]
      }
    ],
    signatures: edlSignatures,
    closing: edlClosing
  }
});

const edlSortieHabitation = edl({
  key: 'edl-sortie-habitation',
  label: 'État des lieux de sortie (habitation)',
  description:
    'État des lieux de fin de bail comparé à l’état d’entrée, avec dégradations imputables, usure normale et travaux de remise en état.',
  keywords: ['état des lieux', 'sortie', 'départ', 'check-out', 'fin de bail', 'restitution'],
  steps: [
    propertyStep,
    leaseStep,
    tenantClientStep,
    form('État des lieux de sortie', [
      dateField('dateEtatDesLieux', 'Date de l’état des lieux', true, true),
      multiField('piecesInspectees', 'Pièces et zones inspectées', ROOMS, true),
      selectField('etatGeneral', 'État général du logement', OVERALL_STATES, true),
      multiField('desordres', 'Désordres constatés', [...DISORDERS, 'Aucun désordre']),
      areaField('detailParPiece', 'Détail par pièce (sols, murs, plafond, ouvrants, équipements)', true),
      multiField('equipementsVerifies', 'Équipements vérifiés', EQUIPMENTS),
      textField('compteurEau', 'Index compteur d’eau'),
      textField('compteurElec', 'Index compteur d’électricité'),
      textField('compteurGaz', 'Index compteur de gaz'),
      areaField('cles', 'Clés et accès restitués'),
      multiField('presentPar', 'Présent à l’état des lieux', PRESENT_PARTIES, true),
      multiField('degradationsImputables', 'Dégradations imputables au locataire', DISORDERS),
      areaField('usureNormale', 'Usure normale constatée'),
      areaField('travauxRemiseEnEtat', 'Travaux de remise en état à prévoir'),
      { key: 'devisEstime', label: 'Coût estimé de remise en état', type: 'money' },
      selectField('lieuxPropres', 'Logement rendu propre', ['Oui', 'Non', 'Partiellement'])
    ])
  ],
  template: {
    title: 'État des lieux de sortie',
    subtitle: 'Logement à usage d’habitation — constat contradictoire de fin de bail',
    sections: [
      partiesSection('Article 1 – Identification des parties', true),
      bienSection('Article 2 – Adresse et description du bien'),
      {
        heading: 'Cadre de l’état des lieux',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Date', value: '{{values.dateEtatDesLieux | date}}' },
              { label: 'Personnes présentes', value: '{{values.presentPar | list}}' },
              { label: 'Pièces et zones inspectées', value: '{{values.piecesInspectees | list}}' },
              { label: 'État général du logement', value: '{{values.etatGeneral}}' },
              {
                label: 'Logement rendu propre',
                value: '{{values.lieuxPropres}}',
                showIf: filled('values.lieuxPropres')
              }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Pièce par pièce : sols, murs, plafonds, ouvrants',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Chaque élément est comparé à l’état constaté à l’entrée. Les colonnes « État à l’entrée » et « État à la sortie » se complètent à la main ou à partir de l’état des lieux d’entrée.'
          },
          { type: 'paragraph', text: '{{values.detailParPiece}}' },
          {
            type: 'paragraph',
            bold: true,
            text: 'Désordres constatés : {{values.desordres | list}}.',
            showIf: filled('values.desordres')
          }
        ]
      },
      ...roomSections(['Élément', 'État à l’entrée', 'État à la sortie', 'Observations'], ROOMS, 'piecesInspectees'),
      otherZonesTable(['État à l’entrée', 'État à la sortie', 'Observations']),
      {
        heading: 'Article 4 – Équipements et installations',
        blocks: [
          {
            type: 'paragraph',
            text: 'Équipements vérifiés : {{values.equipementsVerifies | list}}.',
            showIf: filled('values.equipementsVerifies')
          },
          equipmentTable(['Équipement', 'Fonctionnement', 'Observations'])
        ]
      },
      meterSection('Article 5 – Relevés des compteurs'),
      {
        heading: 'Article 6 – Clés restituées',
        blocks: [
          { type: 'paragraph', text: '{{values.cles}}', showIf: filled('values.cles') },
          {
            type: 'paragraph',
            text: 'Clés et accès restitués : à compléter à la main (nombre et nature).',
            showIf: { path: 'values.cles', filled: false }
          }
        ]
      },
      {
        heading: 'Article 7 – Comparaison avec l’état d’entrée',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les parties comparent le présent état des lieux à celui établi à l’entrée dans les lieux. Seules les différences autres que l’usure normale peuvent donner lieu à une retenue.'
          }
        ]
      },
      {
        heading: 'Article 8 – Dégradations et usure normale',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Dégradations imputables au locataire : {{values.degradationsImputables | list}}.',
            showIf: filled('values.degradationsImputables')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Aucune dégradation imputable au locataire n’est mentionnée au présent état des lieux.',
            showIf: { path: 'values.degradationsImputables', filled: false }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Usure normale constatée : {{values.usureNormale}}',
            showIf: filled('values.usureNormale')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Travaux de remise en état à prévoir : {{values.travauxRemiseEnEtat}}',
            showIf: filled('values.travauxRemiseEnEtat')
          },
          {
            type: 'paragraph',
            bold: true,
            text: 'Coût estimé de remise en état : {{values.devisEstime | money}}',
            showIf: filled('values.devisEstime')
          }
        ]
      },
      {
        heading: 'Article 9 – Suite : décompte du dépôt de garantie',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le dépôt de garantie, d’un montant de {{lease.securityDepositAmount | money}}, sera restitué au locataire dans les conditions prévues au bail et par la réglementation en vigueur, après déduction des sommes dûment justifiées (dégradations imputables, loyers et charges restant dus).',
            showIf: filled('lease.securityDepositAmount')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le dépôt de garantie sera restitué au locataire dans les conditions prévues au bail et par la réglementation en vigueur, après déduction des sommes dûment justifiées (dégradations imputables, loyers et charges restant dus).',
            showIf: { path: 'lease.securityDepositAmount', filled: false }
          }
        ]
      },
      {
        heading: 'Article 10 – Signatures contradictoires',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les parties reconnaissent que le présent état des lieux a été établi contradictoirement et en leur présence. Le locataire peut porter ses réserves ci-dessous avant de signer.'
          },
          { type: 'paragraph', text: 'Réserves du locataire : ……………………………………………………………………………………………………' }
        ]
      }
    ],
    signatures: edlSignatures,
    closing: edlClosing
  }
});

const inventoryFurniture = edl({
  key: 'inventory-furniture',
  label: 'Inventaire du mobilier et des équipements',
  description:
    'Liste du mobilier et des équipements d’un logement meublé avec la quantité et l’état de chaque élément, à l’entrée ou à la sortie.',
  keywords: ['inventaire', 'mobilier', 'meublé', 'équipements', 'logement meublé', 'annexe au bail'],
  steps: [
    propertyStep,
    leaseStep,
    form('Inventaire', [
      selectField('moment', 'Moment', MOMENT_ENTRY_EXIT, true),
      dateField('dateInventaire', 'Date'),
      multiField(
        'categories',
        'Catégories inventoriées',
        [
          'Literie',
          'Mobilier de chambre',
          'Salon',
          'Salle à manger',
          'Cuisine et électroménager',
          'Vaisselle',
          'Linge',
          'TV / électronique',
          'Climatisation',
          'Décoration',
          'Mobilier extérieur'
        ],
        true
      ),
      areaField('listeObjets', 'Liste détaillée (objet, quantité, état)', true),
      areaField('objetsDefectueux', 'Éléments défectueux ou manquants'),
      { key: 'valeurRemplacement', label: 'Valeur de remplacement totale estimée', type: 'money' }
    ])
  ],
  template: {
    title: 'Inventaire du mobilier et des équipements',
    subtitle: 'Inventaire — {{values.moment}} — annexe au bail',
    sections: [
      partiesSection('Article 1 – Parties'),
      bienSection('Article 2 – Logement concerné'),
      {
        heading: 'Article 3 – Objet et date de l’inventaire',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le présent inventaire est dressé contradictoirement le {{values.dateInventaire | date}}, au moment suivant : {{values.moment}}. Catégories inventoriées : {{values.categories | list}}.'
          }
        ]
      },
      {
        heading: 'Article 4 – Liste du mobilier et état de chaque élément',
        blocks: [
          { type: 'paragraph', text: '{{values.listeObjets}}' },
          {
            type: 'table',
            columns: ['Objet', 'Quantité', 'État à l’entrée', 'État à la sortie'],
            rows: blankRows(14, 4)
          }
        ]
      },
      {
        heading: 'Article 5 – Éléments défectueux ou manquants',
        blocks: [
          {
            type: 'paragraph',
            text: '{{values.objetsDefectueux}}',
            showIf: filled('values.objetsDefectueux')
          },
          {
            type: 'paragraph',
            text: 'Aucun élément défectueux ou manquant n’est signalé à la date du présent inventaire.',
            showIf: { path: 'values.objetsDefectueux', filled: false }
          }
        ]
      },
      {
        heading: 'Article 6 – Valeur de remplacement',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'La valeur de remplacement totale estimée des éléments inventoriés est de {{values.valeurRemplacement | money}}.',
            showIf: filled('values.valeurRemplacement')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Valeur de remplacement estimée : à compléter à la main.',
            showIf: { path: 'values.valeurRemplacement', filled: false }
          }
        ]
      },
      {
        heading: 'Article 7 – Engagement des parties',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le locataire reconnaît avoir reçu le mobilier et les équipements listés dans l’état indiqué et s’engage à les restituer dans le même état, hors usure normale.'
          }
        ]
      }
    ],
    signatures: edlSignatures,
    closing: edlClosing
  }
});

const keysHandover = edl({
  key: 'keys-handover',
  label: 'Reçu de remise de clés (entrée)',
  description: 'Reçu signé par le locataire pour les clés, badges et accès remis à la prise de possession du logement.',
  keywords: ['clés', 'remise', 'reçu', 'badge', 'entrée', 'prise de possession', 'accès'],
  steps: [
    propertyStep,
    leaseStep,
    tenantClientStep,
    form('Remise des clés', [
      dateField('dateRemise', 'Date de remise', true, true),
      multiField(
        'elements',
        'Éléments remis',
        [
          'Clé de porte principale',
          'Clé de porte secondaire',
          'Clé de portail',
          'Clé de boîte aux lettres',
          'Badge d’accès',
          'Télécommande',
          'Clé de garage',
          'Clé de cave',
          'Code d’accès'
        ],
        true
      ),
      { key: 'quantiteCles', label: 'Nombre total de clés', type: 'number', required: true },
      textField('remisPar', 'Remis par', false, { prefill: 'actor.fullName' }),
      areaField('observations', 'Observations')
    ])
  ],
  template: {
    title: 'Reçu de remise de clés',
    subtitle: 'Prise de possession du logement',
    sections: [
      partiesSection('Article 1 – Parties', true),
      bienSection('Article 2 – Bien concerné'),
      {
        heading: 'Article 3 – Clés et accès remis',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le {{values.dateRemise | date}}, {{values.remisPar | default:l’agence}} a remis à {{lease.renterName}} les éléments suivants : {{values.elements | list}}.'
          },
          {
            type: 'keyValue',
            rows: [
              { label: 'Nombre total de clés', value: '{{values.quantiteCles}}' },
              { label: 'Date de remise', value: '{{values.dateRemise | date}}' }
            ]
          },
          { type: 'table', columns: ['Désignation', 'Quantité', 'Observations'], rows: blankRows(6, 3) }
        ]
      },
      {
        heading: 'Article 4 – Observations',
        blocks: [
          { type: 'paragraph', text: '{{values.observations}}', showIf: filled('values.observations') },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le locataire reconnaît avoir reçu les clés et accès ci-dessus et s’engage à les restituer à la fin du bail. La prise d’effet du bail et l’état des lieux d’entrée font l’objet de documents séparés.'
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le locataire', name: '{{lease.renterName}}' },
      { role: 'Remis par', name: '{{values.remisPar | default:L’agence}}' }
    ],
    closing: 'Reçu établi en deux exemplaires, un pour chaque partie.'
  }
});

const keysReturn = edl({
  key: 'keys-return',
  label: 'Reçu de restitution de clés (sortie)',
  description:
    'Reçu de restitution des clés en fin de bail, constatant les clés rendues et manquantes ; il marque le point de départ du délai de restitution du dépôt de garantie.',
  keywords: ['clés', 'restitution', 'sortie', 'fin de bail', 'reçu', 'badge'],
  steps: [
    propertyStep,
    leaseStep,
    tenantClientStep,
    form('Restitution des clés', [
      dateField('dateRestitution', 'Date de restitution', true, true),
      multiField(
        'elements',
        'Éléments restitués',
        [
          'Clé de porte principale',
          'Clé de porte secondaire',
          'Clé de portail',
          'Clé de boîte aux lettres',
          'Badge',
          'Télécommande',
          'Clé de garage',
          'Clé de cave'
        ],
        true
      ),
      { key: 'quantiteAttendue', label: 'Nombre de clés remises à l’entrée', type: 'number' },
      { key: 'quantiteRestituee', label: 'Nombre de clés restituées', type: 'number', required: true },
      areaField('clesManquantes', 'Clés manquantes'),
      textField('recuPar', 'Reçu par', false, { prefill: 'actor.fullName' }),
      areaField('reservesSurRestitution', 'Réserves')
    ])
  ],
  template: {
    title: 'Reçu de restitution de clés',
    subtitle: 'Fin de bail',
    sections: [
      partiesSection('Article 1 – Parties', true),
      bienSection('Article 2 – Bien concerné'),
      {
        heading: 'Article 3 – Clés restituées et manquantes',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le {{values.dateRestitution | date}}, {{lease.renterName}} a restitué à {{values.recuPar | default:l’agence}} les éléments suivants : {{values.elements | list}}.'
          },
          {
            type: 'keyValue',
            rows: [
              {
                label: 'Nombre de clés remises à l’entrée',
                value: '{{values.quantiteAttendue}}',
                showIf: filled('values.quantiteAttendue')
              },
              { label: 'Nombre de clés restituées', value: '{{values.quantiteRestituee}}' },
              { label: 'Clés manquantes', value: '{{values.clesManquantes}}', showIf: filled('values.clesManquantes') }
            ]
          },
          { type: 'table', columns: ['Désignation', 'Quantité', 'Observations'], rows: blankRows(6, 3) }
        ]
      },
      {
        heading: 'Article 4 – Date et effets',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'La restitution des clés est constatée à la date du {{values.dateRestitution | date}}. Elle constitue le point de départ du délai de restitution du dépôt de garantie prévu au bail et par la réglementation en vigueur, sous réserve des sommes éventuellement dues.'
          }
        ]
      },
      {
        heading: 'Article 5 – Réserves',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: '{{values.reservesSurRestitution}}',
            showIf: filled('values.reservesSurRestitution')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Aucune réserve n’est formulée sur la restitution des clés, hors mentions manuscrites ci-après : ………………………………………………',
            showIf: { path: 'values.reservesSurRestitution', filled: false }
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le locataire', name: '{{lease.renterName}}' },
      { role: 'Reçu par', name: '{{values.recuPar | default:L’agence}}' }
    ],
    closing: 'Reçu établi en deux exemplaires, un pour chaque partie.'
  }
});

const meterReading = edl({
  key: 'meter-reading',
  label: 'Fiche de relevé des compteurs',
  description:
    'Relevé contradictoire des compteurs d’eau, d’électricité et de gaz à l’entrée, à la sortie ou en cours de bail.',
  keywords: ['compteur', 'relevé', 'eau', 'électricité', 'CIE', 'SODECI', 'index', 'gaz'],
  steps: [
    propertyStep,
    leaseStep,
    form('Relevé des compteurs', [
      selectField('moment', 'Moment du relevé', ['Entrée', 'Sortie', 'Périodique'], true),
      dateField('dateReleve', 'Date du relevé', true, true),
      { key: 'compteurElec', label: 'Index électricité (kWh)', type: 'number' },
      textField('numeroCompteurElec', 'N° de compteur électricité'),
      { key: 'compteurEau', label: 'Index eau (m³)', type: 'number' },
      textField('numeroCompteurEau', 'N° de compteur eau'),
      { key: 'compteurGaz', label: 'Index gaz', type: 'number' },
      { key: 'prepaye', label: 'Compteurs à prépaiement', type: 'checkbox' },
      textField('creditRestant', 'Crédit restant sur compteur prépayé', false, {
        showIf: { field: 'prepaye', equals: true }
      }),
      { key: 'photosJointes', label: 'Photos des compteurs jointes', type: 'checkbox' },
      areaField('observations', 'Observations')
    ])
  ],
  template: {
    title: 'Fiche de relevé des compteurs',
    subtitle: 'Relevé {{values.moment}}',
    sections: [
      partiesSection('Article 1 – Parties'),
      bienSection('Article 2 – Bien concerné'),
      {
        heading: 'Article 3 – Index relevés',
        blocks: [
          {
            type: 'paragraph',
            text: 'Relevé effectué le {{values.dateReleve | date}} (moment : {{values.moment}}).'
          },
          {
            type: 'table',
            columns: ['Compteur', 'N° de compteur', 'Index relevé'],
            rows: [
              ['Électricité (kWh)', '{{values.numeroCompteurElec | default:}}', '{{values.compteurElec | default:}}'],
              ['Eau (m³)', '{{values.numeroCompteurEau | default:}}', '{{values.compteurEau | default:}}'],
              ['Gaz', '', '{{values.compteurGaz | default:}}']
            ]
          }
        ]
      },
      {
        heading: 'Compteurs à prépaiement',
        showIf: filled('values.prepaye'),
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les compteurs sont à prépaiement. Crédit restant constaté : {{values.creditRestant | default:à compléter à la main}}.'
          }
        ]
      },
      {
        heading: 'Article 4 – Date, témoins et observations',
        blocks: [
          {
            type: 'paragraph',
            text: 'Des photos des compteurs sont jointes au présent relevé.',
            showIf: filled('values.photosJointes')
          },
          { type: 'paragraph', text: '{{values.observations}}', showIf: filled('values.observations') },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le relevé sert à répartir les consommations entre les parties et à régulariser les abonnements auprès des opérateurs (résiliation ou transfert, à vérifier auprès de chacun d’eux).'
          },
          { type: 'paragraph', text: 'Témoin éventuel : ………………………………………………' }
        ]
      }
    ],
    signatures: [
      { role: 'Le bailleur ou son représentant', name: '{{lease.ownerName | default:}}' },
      { role: 'Le locataire', name: '{{lease.renterName}}' }
    ],
    closing: 'Relevé établi contradictoirement, en deux exemplaires.'
  }
});

// ---------------------------------------------------------------------------
// P2
// ---------------------------------------------------------------------------

const edlComparative = edl({
  key: 'edl-comparative',
  label: 'Tableau comparatif entrée / sortie',
  description:
    'Comparaison pièce par pièce des états des lieux d’entrée et de sortie pour chiffrer les retenues éventuelles sur le dépôt de garantie.',
  keywords: ['comparatif', 'entrée', 'sortie', 'retenues', 'dégradations', 'dépôt de garantie', 'écarts'],
  steps: [
    propertyStep,
    leaseStep,
    form('Comparaison', [
      dateField('dateEdlEntree', 'Date de l’état des lieux d’entrée'),
      dateField('dateEdlSortie', 'Date de l’état des lieux de sortie'),
      multiField('ecarts', 'Écarts constatés', DISORDERS),
      areaField('detailEcarts', 'Détail des écarts (pièce, constat entrée, constat sortie, coût)', true),
      { key: 'vetuste', label: 'Application d’une vétusté', type: 'checkbox' },
      { key: 'totalImputable', label: 'Total imputable au locataire', type: 'money' },
      { key: 'devisJoints', label: 'Devis joints', type: 'checkbox' }
    ])
  ],
  template: {
    title: 'Tableau comparatif des états des lieux',
    subtitle: 'Entrée du {{values.dateEdlEntree | date}} — sortie du {{values.dateEdlSortie | date}}',
    sections: [
      partiesSection('Article 1 – Références'),
      bienSection('Bien concerné'),
      {
        heading: 'Article 2 – Tableau pièce par pièce',
        blocks: [
          {
            type: 'table',
            columns: ['Pièce / élément', 'Constat à l’entrée', 'Constat à la sortie', 'Écart / coût'],
            rows: [...ROOMS.slice(0, 11), 'Équipements', 'Autre'].map(room => [room, '', '', ''])
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Écarts constatés : {{values.ecarts | list}}.',
            showIf: filled('values.ecarts')
          },
          { type: 'paragraph', align: 'justify', text: '{{values.detailEcarts}}' }
        ]
      },
      {
        heading: 'Article 3 – Vétusté',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Une vétusté a été appliquée aux éléments concernés : l’usure normale liée à la durée d’occupation n’est pas imputable au locataire.',
            showIf: filled('values.vetuste')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Aucune vétusté n’a été appliquée au présent tableau ; l’usure normale reste non imputable au locataire.',
            showIf: { path: 'values.vetuste', filled: false }
          }
        ]
      },
      {
        heading: 'Article 4 – Coûts et total imputable',
        blocks: [
          {
            type: 'paragraph',
            bold: true,
            text: 'Total imputable au locataire : {{values.totalImputable | money}}',
            showIf: filled('values.totalImputable')
          },
          {
            type: 'paragraph',
            text: 'Total imputable au locataire : à compléter à la main.',
            showIf: { path: 'values.totalImputable', filled: false }
          },
          {
            type: 'paragraph',
            text: 'Les devis correspondants sont joints au présent tableau.',
            showIf: filled('values.devisJoints')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Toute retenue doit être justifiée par les états des lieux, des devis ou des factures.'
          }
        ]
      }
    ],
    signatures: edlSignatures,
    closing: edlClosing
  }
});

const edlConvocation = edl({
  key: 'edl-convocation',
  label: 'Convocation à l’état des lieux',
  description: 'Courrier fixant la date, l’heure et le lieu de l’état des lieux d’entrée, de sortie ou intermédiaire.',
  keywords: ['convocation', 'état des lieux', 'rendez-vous', 'courrier', 'locataire'],
  steps: [
    propertyStep,
    leaseStep,
    tenantClientStep,
    form('Convocation', [
      selectField('typeEdl', 'Type d’état des lieux', ['Entrée', 'Sortie', 'Intermédiaire'], true),
      dateField('dateRdv', 'Date'),
      textField('heureRdv', 'Heure', true),
      textField('lieuRdv', 'Lieu', false, { prefill: 'property.address' }),
      { key: 'delaiPrevenance', label: 'Délai de prévenance (jours)', type: 'number' },
      multiField('piecesApporter', 'À apporter', [
        'Clés',
        'Pièce d’identité',
        'Dernières factures',
        'Attestation d’assurance'
      ]),
      { key: 'absenceConsequence', label: 'Rappeler les conséquences d’une absence', type: 'checkbox' },
      dateField('dateCourrier', 'Date du courrier', true, true)
    ])
  ],
  template: {
    title: 'Convocation à l’état des lieux',
    sections: [
      {
        heading: 'Destinataire',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Locataire', value: '{{lease.renterName}}' },
              { label: 'Adresse', value: '{{lease.renterAddress}}', showIf: filled('lease.renterAddress') },
              { label: 'Bail n°', value: '{{lease.number}}', showIf: filled('lease.number') },
              { label: 'Expéditeur', value: '{{agency.name}}' }
            ]
          }
        ]
      },
      {
        blocks: [
          ...letterOpening('dateCourrier'),
          {
            type: 'paragraph',
            bold: true,
            text: 'Objet : convocation à l’état des lieux {{values.typeEdl}} du bien situé {{property.address | default:à l’adresse indiquée au bail}}'
          },
          { type: 'paragraph', text: 'Madame, Monsieur,' },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Dans le cadre du bail n° {{lease.number}} portant sur le bien « {{property.title | default:désigné au bail}} », nous vous convoquons à l’état des lieux {{values.typeEdl}}, qui sera établi de façon contradictoire.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Il aura lieu le {{values.dateRdv | date}} à {{values.heureRdv}}, à l’adresse suivante : {{values.lieuRdv | default:l’adresse du bien loué}}.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'La présente convocation vous est adressée {{values.delaiPrevenance}} jours avant la date prévue.',
            showIf: filled('values.delaiPrevenance')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Nous vous remercions de vous munir des éléments suivants : {{values.piecesApporter | list}}.',
            showIf: filled('values.piecesApporter')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Si vous ne pouvez pas être présent, vous pouvez vous faire représenter par une personne munie d’un mandat écrit et d’une pièce d’identité. Merci de nous prévenir dès que possible pour convenir d’une autre date.'
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'En cas d’absence sans représentation, l’état des lieux pourra être établi en votre absence ou constaté par un commissaire de justice, dans les conditions prévues au bail et par la réglementation en vigueur.',
            showIf: filled('values.absenceConsequence')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Dans l’attente, nous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.'
          }
        ]
      }
    ],
    signatures: [{ role: 'Pour l’agence', name: '{{agency.name}}' }],
    closing: LEGAL_MENTION
  }
});

const edlIntermediaire = edl({
  key: 'edl-intermediaire',
  label: 'État des lieux intermédiaire',
  description:
    'Contrôle contradictoire en cours de bail pour vérifier l’entretien des lieux et constater d’éventuels manquements.',
  keywords: ['état des lieux', 'intermédiaire', 'visite de contrôle', 'inspection', 'entretien'],
  steps: [
    propertyStep,
    leaseStep,
    form('État des lieux intermédiaire', [
      dateField('dateEtatDesLieux', 'Date de l’état des lieux', true, true),
      textField('heureEtatDesLieux', 'Heure'),
      selectField(
        'motifVisite',
        'Motif de la visite',
        ['Contrôle périodique', 'Signalement de désordres', 'Avant renouvellement', 'Avant travaux'],
        true,
        true
      ),
      multiField('piecesInspectees', 'Pièces et zones inspectées', ROOMS, true),
      selectField('etatGeneral', 'État général du logement', OVERALL_STATES, true),
      multiField('desordres', 'Désordres constatés', [...DISORDERS, 'Aucun désordre']),
      areaField('detailParPiece', 'Détail par pièce (sols, murs, plafond, ouvrants, équipements)', true),
      multiField('equipementsVerifies', 'Équipements vérifiés', EQUIPMENTS),
      multiField('manquementsConstates', 'Manquements d’entretien constatés', [
        'Défaut de propreté',
        'Dégradations',
        'Sous-location suspectée',
        'Usage non conforme',
        'Sur-occupation',
        'Défaut d’entretien courant'
      ]),
      { key: 'delaiRemiseEnConformite', label: 'Délai de remise en conformité (jours)', type: 'number' }
    ])
  ],
  template: {
    title: 'État des lieux intermédiaire',
    subtitle: 'Contrôle en cours de bail',
    sections: [
      partiesSection('Article 1 – Identification'),
      bienSection('Bien visité'),
      {
        heading: 'Article 2 – Motif de la visite',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Date', value: '{{values.dateEtatDesLieux | date}}' },
              { label: 'Heure', value: '{{values.heureEtatDesLieux}}', showIf: filled('values.heureEtatDesLieux') },
              { label: 'Motif', value: '{{values.motifVisite}}' },
              { label: 'Pièces et zones inspectées', value: '{{values.piecesInspectees | list}}' },
              { label: 'État général', value: '{{values.etatGeneral}}' }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Constats par pièce',
        blocks: [
          { type: 'paragraph', text: '{{values.detailParPiece}}' },
          {
            type: 'paragraph',
            bold: true,
            text: 'Désordres constatés : {{values.desordres | list}}.',
            showIf: filled('values.desordres')
          },
          {
            type: 'paragraph',
            text: 'Équipements vérifiés : {{values.equipementsVerifies | list}}.',
            showIf: filled('values.equipementsVerifies')
          }
        ]
      },
      ...roomSections(['Élément', 'État constaté', 'Observations'], ROOMS, 'piecesInspectees'),
      otherZonesTable(['État constaté', 'Observations']),
      {
        heading: 'Article 4 – Manquements constatés',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Manquements d’entretien constatés : {{values.manquementsConstates | list}}.',
            showIf: filled('values.manquementsConstates')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Aucun manquement d’entretien n’est relevé au présent état des lieux.',
            showIf: { path: 'values.manquementsConstates', filled: false }
          }
        ]
      },
      {
        heading: 'Article 5 – Délai de mise en conformité',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le locataire est invité à remédier aux manquements ci-dessus dans un délai de {{values.delaiRemiseEnConformite}} jours à compter de ce jour, faute de quoi le bailleur pourra faire valoir ses droits dans les conditions prévues au bail et par la réglementation en vigueur.',
            showIf: filled('values.delaiRemiseEnConformite')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Aucun délai de mise en conformité n’est fixé à ce stade.',
            showIf: { path: 'values.delaiRemiseEnConformite', filled: false }
          }
        ]
      }
    ],
    signatures: edlSignatures,
    closing: edlClosing
  }
});

const PRO_ZONES = [
  'Vitrine / façade',
  'Surface de vente',
  'Bureaux',
  'Réserve',
  'Sanitaires',
  'Cuisine professionnelle',
  'Enseigne',
  'Rideau métallique',
  'Parking',
  'Toiture'
];

const PRO_ELEMENTS = ['Sols', 'Murs', 'Plafond', 'Menuiseries / ouvertures', 'Électricité et éclairage'];

const edlLocalProfessionnel = edl({
  key: 'edl-local-professionnel',
  label: 'État des lieux local commercial / bureau',
  description:
    'État des lieux d’entrée ou de sortie d’un local professionnel ou commercial : zones, installations techniques et compteurs.',
  keywords: ['état des lieux', 'commercial', 'bureau', 'boutique', 'local', 'professionnel', 'preneur'],
  steps: [
    propertyStep,
    leaseStep,
    tenantClientStep,
    form('État des lieux du local', [
      selectField('moment', 'Moment', MOMENT_ENTRY_EXIT, true),
      dateField('dateEtatDesLieux', 'Date'),
      multiField('zones', 'Zones inspectées', PRO_ZONES, true),
      selectField('etatGeneral', 'État général', OVERALL_STATES, true),
      multiField('installations', 'Installations techniques', [
        'Climatisation',
        'Électricité triphasée',
        'Groupe électrogène',
        'Alarme',
        'Extincteurs / sécurité incendie',
        'Plomberie',
        'Chambre froide',
        'Fibre / téléphonie'
      ]),
      multiField('desordres', 'Désordres constatés', [...DISORDERS, 'Aucun désordre']),
      areaField('detail', 'Constats détaillés', true),
      textField('compteurEau', 'Index compteur d’eau'),
      textField('compteurElec', 'Index compteur d’électricité'),
      textField('compteurGaz', 'Index compteur de gaz'),
      areaField('amenagementsPreneur', 'Aménagements existants du preneur')
    ])
  ],
  template: {
    title: 'État des lieux — local commercial ou professionnel',
    subtitle: 'État des lieux de {{values.moment | upper}}',
    sections: [
      partiesSection('Article 1 – Parties', true),
      bienSection('Article 2 – Local'),
      {
        heading: 'Cadre de l’état des lieux',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Moment', value: '{{values.moment}}' },
              { label: 'Date', value: '{{values.dateEtatDesLieux | date}}' },
              { label: 'Zones inspectées', value: '{{values.zones | list}}' },
              { label: 'État général', value: '{{values.etatGeneral}}' }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Constats par zone',
        blocks: [
          { type: 'paragraph', text: '{{values.detail}}' },
          {
            type: 'paragraph',
            bold: true,
            text: 'Désordres constatés : {{values.desordres | list}}.',
            showIf: filled('values.desordres')
          }
        ]
      },
      ...roomSections(['Élément', 'État constaté', 'Observations'], PRO_ZONES, 'zones', {
        'Vitrine / façade': ['Vitrage', 'Façade / enduit', 'Porte d’entrée', 'Éclairage'],
        'Rideau métallique': ['Rideau', 'Serrure / cadenas', 'Rails / caisson'],
        Enseigne: ['Support', 'Éclairage', 'Fixation'],
        Parking: ['Sol', 'Marquage', 'Éclairage', 'Portail / barrière'],
        Toiture: ['Étanchéité / couverture', 'Évacuation des eaux', 'Accès'],
        Sanitaires: [...PRO_ELEMENTS, 'Sanitaires', 'Robinetterie / évacuation'],
        'Cuisine professionnelle': [...PRO_ELEMENTS, 'Plans de travail', 'Évier / évacuation', 'Ventilation / hotte']
      }),
      {
        heading: 'Article 4 – Installations techniques',
        blocks: [
          {
            type: 'paragraph',
            text: 'Installations présentes : {{values.installations | list}}.',
            showIf: filled('values.installations')
          },
          {
            type: 'table',
            columns: ['Installation', 'Fonctionnement', 'Observations'],
            rows: [
              'Électricité / tableau',
              'Plomberie',
              'Climatisation',
              'Sécurité incendie / alarme',
              'Téléphonie / fibre'
            ].map(item => [item, '', ''])
          }
        ]
      },
      meterSection('Article 5 – Compteurs'),
      {
        heading: 'Article 6 – Aménagements du preneur',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: '{{values.amenagementsPreneur}}',
            showIf: filled('values.amenagementsPreneur')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Aucun aménagement du preneur n’est déclaré au présent état des lieux ; à compléter à la main au besoin.',
            showIf: { path: 'values.amenagementsPreneur', filled: false }
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le contenu de l’état des lieux, la restitution des lieux en fin de bail et le sort des aménagements sont régis par le bail professionnel et le droit applicable (OHADA).'
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le bailleur ou son représentant', name: '{{lease.ownerName | default:}}' },
      { role: 'Le preneur', name: '{{lease.renterName}}' },
      { role: 'Pour l’agence', name: '{{agency.name}}' }
    ],
    closing: edlClosing
  }
});

const photoReport = edl({
  key: 'photo-report',
  label: 'Annexe photographique de l’état des lieux',
  description:
    'Planche de photos légendées, datées et rattachées à un état des lieux ou à un sinistre, à valider par les deux parties.',
  keywords: ['photos', 'annexe', 'constat', 'état des lieux', 'planche', 'sinistre'],
  steps: [
    propertyStep,
    leaseStep,
    form('Annexe photographique', [
      selectField(
        'moment',
        'Rattachée à',
        ['État des lieux d’entrée', 'État des lieux de sortie', 'État des lieux intermédiaire', 'Sinistre / dégât'],
        true
      ),
      dateField('dateCliches', 'Date des clichés'),
      areaField('legendes', 'Légendes (une par photo : pièce, désordre)', true),
      textField('auteurPhotos', 'Auteur des photos', false, { prefill: 'actor.fullName' }),
      { key: 'accordPartiesPhotos', label: 'Photos validées par les deux parties', type: 'checkbox' }
    ])
  ],
  template: {
    title: 'Annexe photographique',
    subtitle: '{{values.moment}}',
    sections: [
      partiesSection('Article 1 – Références'),
      bienSection('Bien concerné'),
      {
        heading: 'Article 2 – Photos légendées',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les clichés ci-dessous ont été pris le {{values.dateCliches | date}} et se rattachent à : {{values.moment}}. Les photos sont conservées dans le stockage privé de l’agence ; le numéro et la légende permettent de les retrouver.'
          },
          { type: 'paragraph', text: '{{values.legendes}}' },
          {
            type: 'table',
            columns: ['N°', 'Pièce / élément', 'Légende', 'Référence de la photo'],
            rows: Array.from({ length: 12 }, (_, index) => [String(index + 1), '', '', ''])
          }
        ]
      },
      {
        heading: 'Article 3 – Date et auteur',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Date des clichés', value: '{{values.dateCliches | date}}' },
              { label: 'Auteur des photos', value: '{{values.auteurPhotos}}', showIf: filled('values.auteurPhotos') }
            ]
          }
        ]
      },
      {
        heading: 'Article 4 – Validation des parties',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les parties reconnaissent que les photos annexées correspondent bien à l’état des lieux concerné. Signée par les deux parties, l’annexe a une valeur de preuve renforcée.',
            showIf: filled('values.accordPartiesPhotos')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les photos n’ont pas encore été validées par les deux parties : les signatures ci-dessous valent validation.',
            showIf: { path: 'values.accordPartiesPhotos', filled: false }
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le bailleur ou son représentant', name: '{{lease.ownerName | default:}}' },
      { role: 'Le locataire', name: '{{lease.renterName}}' }
    ],
    closing: edlClosing
  }
});

// ---------------------------------------------------------------------------
// P3
// ---------------------------------------------------------------------------

const edlGarageTerrain = edl({
  key: 'edl-garage-terrain',
  label: 'État des lieux garage, parking ou terrain',
  description:
    'Constat d’état d’un garage, d’un emplacement de stationnement ou d’un terrain loué, à l’entrée ou à la sortie.',
  keywords: ['état des lieux', 'garage', 'parking', 'terrain', 'emplacement'],
  steps: [
    propertyStep,
    leaseStep,
    form('État des lieux', [
      selectField('moment', 'Moment', MOMENT_ENTRY_EXIT, true),
      dateField('dateEtatDesLieux', 'Date'),
      selectField('typeBien', 'Type de bien', ['Garage', 'Place de parking', 'Terrain'], true),
      multiField('elementsVerifies', 'Éléments vérifiés', [
        'Sol / dalle',
        'Porte / portail',
        'Clôture',
        'Éclairage',
        'Bornes',
        'Évacuation des eaux',
        'Végétation',
        'Marquage au sol'
      ]),
      selectField('etatGeneral', 'État général', OVERALL_STATES, true),
      areaField('desordres', 'Constats'),
      areaField('acces', 'Accès remis')
    ])
  ],
  template: {
    title: 'État des lieux — {{values.typeBien}}',
    subtitle: 'État des lieux de {{values.moment | upper}}',
    sections: [
      partiesSection('Article 1 – Parties'),
      bienSection('Article 2 – Bien'),
      {
        heading: 'Article 3 – Constats',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Type de bien', value: '{{values.typeBien}}' },
              { label: 'Moment', value: '{{values.moment}}' },
              { label: 'Date', value: '{{values.dateEtatDesLieux | date}}' },
              { label: 'État général', value: '{{values.etatGeneral}}' },
              {
                label: 'Éléments vérifiés',
                value: '{{values.elementsVerifies | list}}',
                showIf: filled('values.elementsVerifies')
              }
            ]
          },
          { type: 'paragraph', align: 'justify', text: '{{values.desordres}}', showIf: filled('values.desordres') },
          {
            type: 'table',
            columns: ['Élément', 'État constaté', 'Observations'],
            rows: ['Sol / dalle', 'Porte / portail', 'Clôture', 'Éclairage', 'Évacuation des eaux', 'Autre'].map(
              item => [item, '', '']
            )
          }
        ]
      },
      {
        heading: 'Article 4 – Accès remis',
        blocks: [
          { type: 'paragraph', text: '{{values.acces}}', showIf: filled('values.acces') },
          {
            type: 'paragraph',
            text: 'Accès remis : à compléter à la main (clés, télécommandes, codes).',
            showIf: { path: 'values.acces', filled: false }
          }
        ]
      }
    ],
    signatures: [
      { role: 'Le bailleur ou son représentant', name: '{{lease.ownerName | default:}}' },
      { role: 'Le locataire', name: '{{lease.renterName}}' }
    ],
    closing: edlClosing
  }
});

const contactStep: EntityStepDef = {
  kind: 'entity',
  key: 'contact',
  entity: 'contact',
  label: 'Destinataire',
  required: false
};

const edlReservesLetter = edl({
  key: 'edl-reserves-letter',
  label: 'Courrier de réserves ou de contestation de l’état des lieux',
  description:
    'Courrier du locataire ou du bailleur contestant ou complétant des points d’un état des lieux, avec l’exposé des motifs et la demande.',
  keywords: ['réserves', 'contestation', 'état des lieux', 'litige', 'courrier', 'désaccord'],
  steps: [
    propertyStep,
    leaseStep,
    contactStep,
    form('Courrier', [
      selectField('typeEdl', 'État des lieux visé', MOMENT_ENTRY_EXIT, true),
      dateField('dateEdl', 'Date de l’état des lieux'),
      selectField('auteur', 'Émetteur', ['Locataire', 'Bailleur'], true),
      multiField('pointsContestes', 'Points contestés', [
        'Omission d’un désordre',
        'État surévalué',
        'Dégradation antérieure à l’entrée',
        'Usure normale',
        'Index de compteur erroné',
        'Nombre de clés',
        'Équipement non fonctionnel dès l’entrée'
      ]),
      areaField('exposeDetaille', 'Exposé détaillé', true),
      areaField('pieces', 'Pièces jointes (photos, factures)'),
      areaField('demande', 'Demande'),
      dateField('dateCourrier', 'Date du courrier', true, true)
    ])
  ],
  template: {
    title: 'Réserves sur l’état des lieux de {{values.typeEdl}}',
    sections: [
      {
        heading: 'Expéditeur et destinataire',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              {
                label: 'Expéditeur',
                value: '{{lease.renterName}}',
                showIf: { path: 'values.auteur', equals: 'Locataire' }
              },
              {
                label: 'Expéditeur',
                value: '{{lease.ownerName | default:Le bailleur}}',
                showIf: { path: 'values.auteur', equals: 'Bailleur' }
              },
              { label: 'Destinataire', value: '{{contact.fullName}}', showIf: filled('contact.fullName') },
              {
                label: 'Destinataire',
                value: '{{agency.name}}',
                showIf: {
                  all: [
                    { path: 'contact.fullName', filled: false },
                    { path: 'values.auteur', equals: 'Locataire' }
                  ]
                }
              },
              {
                label: 'Destinataire',
                value: '{{lease.renterName}}',
                showIf: {
                  all: [
                    { path: 'contact.fullName', filled: false },
                    { path: 'values.auteur', equals: 'Bailleur' }
                  ]
                }
              },
              { label: 'Bail n°', value: '{{lease.number}}', showIf: filled('lease.number') }
            ]
          }
        ]
      },
      {
        blocks: [
          ...letterOpening('dateCourrier'),
          {
            type: 'paragraph',
            bold: true,
            text: 'Objet : réserves sur l’état des lieux de {{values.typeEdl}} du {{values.dateEdl | date}}, bien situé {{property.address | default:à l’adresse indiquée au bail}}'
          },
          { type: 'paragraph', text: 'Madame, Monsieur,' },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Je me réfère à l’état des lieux de {{values.typeEdl}} établi le {{values.dateEdl | date}} pour le bien « {{property.title | default:désigné au bail}} », loué par le bail n° {{lease.number}}. Je vous fais part des réserves suivantes.'
          },
          {
            type: 'list',
            items: ['{{values.pointsContestes | list}}'],
            showIf: filled('values.pointsContestes')
          },
          { type: 'paragraph', bold: true, text: 'Exposé' },
          { type: 'paragraph', align: 'justify', text: '{{values.exposeDetaille}}' },
          { type: 'paragraph', bold: true, text: 'Demande', showIf: filled('values.demande') },
          { type: 'paragraph', align: 'justify', text: '{{values.demande}}', showIf: filled('values.demande') },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Pièces jointes : {{values.pieces}}',
            showIf: filled('values.pieces')
          },
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Ces réserves sont formulées dans le délai prévu par la réglementation et par le présent document ; je vous remercie de bien vouloir en accuser réception.'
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
      {
        role: 'L’émetteur ({{values.auteur}})',
        name: '{{lease.renterName}}',
        showIf: { path: 'values.auteur', equals: 'Locataire' }
      },
      {
        role: 'L’émetteur ({{values.auteur}})',
        name: '{{lease.ownerName | default:}}',
        showIf: { path: 'values.auteur', equals: 'Bailleur' }
      }
    ],
    closing: LEGAL_MENTION
  }
});

export const etatDesLieuxDefinitions: DocumentDefinition[] = [
  // P1
  edlEntreeHabitation,
  edlSortieHabitation,
  inventoryFurniture,
  keysHandover,
  keysReturn,
  meterReading,
  // P2
  edlComparative,
  edlConvocation,
  edlIntermediaire,
  edlLocalProfessionnel,
  photoReport,
  // P3
  edlGarageTerrain,
  edlReservesLetter
];
