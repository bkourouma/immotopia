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
 * Définitions de la catégorie « vente » : offres, avant-contrats, compromis, promesses, reçus,
 * séquestre, fiches et pièces annexes d’une vente immobilière. Tous les documents sont produits
 * par le moteur (PDF et DOCX). Aucun montant ni condition de vente n’est inventé : tout provient
 * des champs saisis. Droit applicable par défaut : Côte d’Ivoire / OHADA, sans citation d’article.
 *
 * Le moteur n’affiche que la VALEUR d’un select : la valeur de chaque option est donc son libellé
 * français.
 */

const LEGAL_MENTION = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';

const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

// ---------------------------------------------------------------------------
// Listes d’options
// ---------------------------------------------------------------------------

const PAYMENT_MODES = [
  'Virement bancaire',
  'Chèque de banque',
  'Espèces (dans la limite légale)',
  'Mobile money',
  'Paiement mixte'
];

const FINANCING = ['Fonds propres', 'Prêt bancaire', 'Fonds propres et prêt', 'Financement diaspora', 'Autre'];

const CONDITIONS = [
  'Obtention du financement',
  'Vérification du titre foncier / ACD',
  'Purge des droits de préemption ou d’occupation',
  'Certificat d’urbanisme / lotissement conforme',
  'Mainlevée des inscriptions hypothécaires',
  'Vente préalable du bien de l’acquéreur',
  'État parasitaire et diagnostics satisfaisants',
  'Autorisation administrative nécessaire',
  'Bornage contradictoire du terrain',
  'Libération des lieux'
];

const PROPERTY_TYPES = [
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

const PARTY_SPLIT = ['Acquéreur', 'Vendeur', 'Partage'];

// ---------------------------------------------------------------------------
// Étapes et champs communs
// ---------------------------------------------------------------------------

const propertyStep = (label: string, required = true): EntityStepDef => ({
  kind: 'entity',
  key: 'property',
  entity: 'property',
  label,
  required
});

const ownerStep = (label: string, required = true): EntityStepDef => ({
  kind: 'entity',
  key: 'owner',
  entity: 'owner',
  label,
  required
});

const contactStep = (label: string, required = true): EntityStepDef => ({
  kind: 'entity',
  key: 'contact',
  entity: 'contact',
  label,
  required
});

const userStep = (label: string): EntityStepDef => ({
  kind: 'entity',
  key: 'user',
  entity: 'user',
  label,
  required: false
});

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

const moneyField = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'money',
  required,
  ...extra
});

const numberField = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'number',
  required,
  ...extra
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
const empty = (path: string) => ({ path, filled: false });

// ---------------------------------------------------------------------------
// Blocs de gabarit communs
// ---------------------------------------------------------------------------

const para = (text: string, extra: Partial<Extract<EngineBlock, { type: 'paragraph' }>> = {}): EngineBlock => ({
  type: 'paragraph',
  align: 'justify',
  text,
  ...extra
});

/** Identité d’une personne (vendeur, acquéreur…) : nom, téléphone, adresse si connus. */
const personRows = (label: string, root: 'owner' | 'contact') => [
  { label, value: `{{${root}.fullName}}`, showIf: filled(`${root}.fullName`) },
  { label: 'Téléphone', value: `{{${root}.phone}}`, showIf: filled(`${root}.phone`) },
  { label: 'Adresse', value: `{{${root}.address}}`, showIf: filled(`${root}.address`) }
];

interface PartiesOptions {
  seller?: string;
  buyer?: string;
  /** Fiche du vendeur seul / de l’acquéreur seul. */
  only?: 'owner' | 'contact';
  withUser?: boolean;
}

const partiesSection = (heading: string, opts: PartiesOptions = {}): EngineSection => {
  const rows = [
    ...(opts.only !== 'contact' ? personRows(opts.seller ?? 'Vendeur', 'owner') : []),
    ...(opts.only !== 'owner' ? personRows(opts.buyer ?? 'Acquéreur', 'contact') : []),
    { label: 'Agence', value: '{{agency.name}}' },
    ...(opts.withUser ? [{ label: 'Négociateur', value: '{{user.fullName}}', showIf: filled('user.fullName') }] : [])
  ];
  return { heading, blocks: [{ type: 'keyValue', rows }] };
};

const bienRows = [
  { label: 'Désignation', value: '{{property.title}}' },
  { label: 'Référence', value: '{{property.reference}}', showIf: filled('property.reference') },
  { label: 'Adresse', value: '{{property.address}}', showIf: filled('property.address') },
  { label: 'Zone', value: '{{property.zone}}', showIf: filled('property.zone') },
  { label: 'Type', value: '{{property.type}}', showIf: filled('property.type') },
  { label: 'Surface', value: '{{property.surface}} m²', showIf: filled('property.surface') }
];

const bienSection = (heading: string, extra: EngineBlock[] = []): EngineSection => ({
  heading,
  blocks: [{ type: 'keyValue', rows: bienRows }, ...extra]
});

/** Phrase « Fait à …, le … » : lieu saisi, à défaut ville de l’agence, à défaut date seule. */
const dating = (dateKey: string, placeKey?: string): EngineBlock[] => {
  const date = `{{values.${dateKey} | date}}`;
  if (placeKey) {
    return [
      {
        type: 'paragraph',
        align: 'right',
        text: `Fait à {{values.${placeKey}}}, le ${date}`,
        showIf: filled(`values.${placeKey}`)
      },
      {
        type: 'paragraph',
        align: 'right',
        text: `Le ${date}`,
        showIf: empty(`values.${placeKey}`)
      }
    ];
  }
  return [
    { type: 'paragraph', align: 'right', text: `Fait à {{agency.city}}, le ${date}`, showIf: filled('agency.city') },
    { type: 'paragraph', align: 'right', text: `Le ${date}`, showIf: empty('agency.city') }
  ];
};

const sellerSignature: EngineSignature = { role: 'Le vendeur', name: '{{owner.fullName | default:}}' };
const buyerSignature: EngineSignature = { role: 'L’acquéreur', name: '{{contact.fullName | default:}}' };
const agencySignature: EngineSignature = { role: 'Pour l’agence', name: '{{agency.name}}' };

const contractClosing = `Fait en autant d’exemplaires originaux que de parties, chacune reconnaissant avoir reçu le sien. ${LEGAL_MENTION}`;

// ---------------------------------------------------------------------------
// Fabrique
// ---------------------------------------------------------------------------

interface SaleDraft extends Omit<
  EngineDefinition,
  'categoryKey' | 'viewPermission' | 'voidPermission' | 'formats' | 'source' | 'requiredPermission'
> {
  requiredPermission: string;
  viewPermission?: string;
  voidPermission?: string;
}

const sale = (draft: SaleDraft): EngineDefinition => ({
  ...draft,
  categoryKey: 'vente',
  formats: ['pdf', 'docx'],
  source: 'engine'
});

// ---------------------------------------------------------------------------
// P1
// ---------------------------------------------------------------------------

const saleAvantContratReservation = sale({
  key: 'sale-avant-contrat-reservation',
  label: 'Avant-contrat de réservation de bien ou terrain',
  description:
    'Réservation courte d’un bien existant ou d’un lot de terrain, contre une somme versée, en attendant le compromis ou la promesse de vente.',
  keywords: ['réservation', 'lot', 'terrain', 'option', 'bon de réservation', 'avant-contrat', 'vente'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    propertyStep('Bien ou lot'),
    contactStep('Réservataire'),
    ownerStep('Vendeur', false),
    form('Réservation', [
      moneyField('montantReservation', 'Somme versée à la réservation', true),
      selectField('modeReglement', 'Mode de règlement', PAYMENT_MODES),
      numberField('dureeReservationJours', 'Durée de la réservation (jours)', true),
      moneyField('prixConvenu', 'Prix convenu', true),
      selectField('sortSomme', 'Sort de la somme', [
        'Imputée sur le prix',
        'Restituée si non-conclusion',
        'Acquise au vendeur',
        'Selon la cause d’échec'
      ]),
      multiField('piecesAFournir', 'Pièces à fournir', [
        'Pièce d’identité',
        'Justificatif de domicile',
        'Justificatifs de revenus',
        'Accord de principe bancaire'
      ]),
      dateField('dateSignature', 'Date', true, true)
    ])
  ],
  template: {
    title: 'Avant-contrat de réservation',
    subtitle: 'Réservation d’un bien en vue de sa vente',
    sections: [
      partiesSection('Article 1 – Parties', { seller: 'Vendeur', buyer: 'Réservataire' }),
      bienSection('Article 2 – Bien réservé et prix', [
        para(
          'Le vendeur réserve au réservataire le bien désigné ci-dessus, au prix convenu de {{values.prixConvenu | money}}.'
        )
      ]),
      {
        heading: 'Article 3 – Somme versée et reçu',
        blocks: [
          para(
            'Pour matérialiser sa réservation, le réservataire verse la somme de {{values.montantReservation | money}}. Le versement est effectué par {{values.modeReglement | default:le mode de règlement convenu entre les parties}}. La signature du présent document vaut reçu de cette somme.'
          )
        ]
      },
      {
        heading: 'Article 4 – Durée de la réservation',
        blocks: [
          para(
            'La réservation est consentie pour une durée de {{values.dureeReservationJours}} jours à compter du {{values.dateSignature | date}}. Pendant ce délai, les parties s’engagent à négocier de bonne foi et à signer un compromis ou une promesse de vente, à défaut de quoi la réservation prend fin.'
          )
        ]
      },
      {
        heading: 'Article 5 – Retrait du bien du marché',
        blocks: [
          para(
            'Pendant la durée de la réservation, le vendeur s’engage à ne pas proposer le bien à un autre acquéreur et à le retirer de la vente.'
          )
        ]
      },
      {
        heading: 'Article 6 – Sort de la somme versée',
        blocks: [
          para('Sort de la somme versée : {{values.sortSomme}}.', { showIf: filled('values.sortSomme') }),
          para(
            'Le sort de la somme versée en cas de non-conclusion de la vente est à préciser par les parties : ………………………………………………',
            { showIf: empty('values.sortSomme') }
          )
        ]
      },
      {
        heading: 'Article 7 – Pièces à fournir',
        blocks: [
          para('Le réservataire remettra les pièces suivantes : {{values.piecesAFournir | list}}.', {
            showIf: filled('values.piecesAFournir')
          }),
          para('Aucune pièce particulière n’est demandée à ce stade.', { showIf: empty('values.piecesAFournir') })
        ]
      },
      {
        heading: 'Article 8 – Droit applicable',
        blocks: [
          para(
            'Le présent avant-contrat est soumis au droit applicable en Côte d’Ivoire. Pour une vente d’immeuble à construire, un contrat de réservation distinct est à établir conformément à la réglementation en vigueur.'
          ),
          ...dating('dateSignature')
        ]
      }
    ],
    signatures: [sellerSignature, buyerSignature, agencySignature],
    closing: contractClosing
  }
});

const saleCompromis = sale({
  key: 'sale-compromis',
  label: 'Compromis de vente (promesse synallagmatique)',
  description:
    'Avant-contrat engageant vendeur et acquéreur sur le bien et le prix, sous conditions suspensives, avant l’acte authentique chez le notaire.',
  keywords: ['compromis', 'promesse synallagmatique', 'avant-contrat', 'vente', 'acquéreur', 'vendeur', 'notaire'],
  requiredPermission: 'CRM_DEALS_EDIT',
  viewPermission: 'CRM_DEALS_VIEW',
  steps: [
    propertyStep('Bien vendu'),
    ownerStep('Vendeur'),
    contactStep('Acquéreur'),
    userStep('Négociateur'),
    form('Conditions de la vente', [
      moneyField('prixVente', 'Prix de vente convenu', true),
      moneyField('depotGarantie', 'Acompte / dépôt de garantie'),
      selectField('modeReglement', 'Mode de règlement de l’acompte', PAYMENT_MODES),
      selectField(
        'sequestre',
        'Détenteur des fonds',
        ['Notaire', 'Agence (compte séquestre)', 'Vendeur', 'Autre'],
        false,
        true
      ),
      multiField('conditionsSuspensives', 'Conditions suspensives', CONDITIONS),
      selectField('financementAcquereur', 'Origine du financement', FINANCING),
      dateField('dateLimiteActe', 'Date limite de signature de l’acte authentique'),
      textField('notaire', 'Notaire rédacteur'),
      selectField('fraisCharge', 'Frais d’acte à la charge de', PARTY_SPLIT),
      moneyField('commissionAgence', 'Commission d’agence'),
      selectField('commissionCharge', 'Commission à la charge de', PARTY_SPLIT),
      numberField('clausePenale', 'Indemnité d’immobilisation / clause pénale (%)'),
      dateField('dateEntreeJouissance', 'Date d’entrée en jouissance', false),
      dateField('dateSignature', 'Date de signature', true, true),
      textField('lieuSignature', 'Lieu de signature')
    ])
  ],
  template: {
    title: 'Compromis de vente',
    subtitle: 'Promesse synallagmatique de vente',
    sections: [
      partiesSection('Article 1 – Désignation des parties', { withUser: true }),
      bienSection('Article 2 – Désignation et origine de propriété du bien', [
        para(
          'Le vendeur déclare être propriétaire du bien désigné ci-dessus et en justifiera l’origine de propriété (titre foncier, arrêté de concession définitive ou autre titre) au notaire chargé de l’acte authentique.'
        )
      ]),
      {
        heading: 'Article 3 – Prix et modalités de paiement',
        blocks: [
          para(
            'La vente est consentie et acceptée moyennant le prix de {{values.prixVente | money}}, payable au plus tard à la signature de l’acte authentique.'
          ),
          para('Origine du financement de l’acquéreur : {{values.financementAcquereur}}.', {
            showIf: filled('values.financementAcquereur')
          })
        ]
      },
      {
        heading: 'Article 4 – Acompte et séquestre',
        blocks: [
          para(
            'L’acquéreur verse à titre d’acompte la somme de {{values.depotGarantie | money}}, par {{values.modeReglement | default:le mode de règlement convenu entre les parties}}. Cette somme est détenue par : {{values.sequestre | default:la personne désignée d’un commun accord par les parties}}, et s’impute sur le prix à la signature de l’acte authentique.',
            { showIf: filled('values.depotGarantie') }
          ),
          para('Aucun acompte n’est versé à la signature du présent compromis.', {
            showIf: empty('values.depotGarantie')
          })
        ]
      },
      {
        heading: 'Article 5 – Conditions suspensives',
        blocks: [
          para(
            'La vente est conclue sous les conditions suspensives suivantes : {{values.conditionsSuspensives | list}}. Si l’une d’elles ne se réalise pas dans le délai prévu, chaque partie peut renoncer à la vente, et l’acompte éventuellement versé est restitué à l’acquéreur sauf stipulation contraire écrite.',
            { showIf: filled('values.conditionsSuspensives') }
          ),
          para('Aucune condition suspensive n’est stipulée à la date du présent compromis.', {
            showIf: empty('values.conditionsSuspensives')
          })
        ]
      },
      {
        heading: 'Article 6 – Déclarations du vendeur',
        blocks: [
          para(
            'Le vendeur déclare que le bien est libre de toute charge, hypothèque, saisie, litige ou occupation non révélés aux présentes, et qu’il a la capacité et le pouvoir de le vendre. Il s’engage à informer l’acquéreur de tout changement avant l’acte authentique.'
          )
        ]
      },
      {
        heading: 'Article 7 – Date de l’acte authentique et notaire',
        blocks: [
          para(
            'L’acte authentique de vente sera signé au plus tard le {{values.dateLimiteActe | date}}, devant {{values.notaire | default:le notaire désigné d’un commun accord par les parties}}. Le transfert de propriété ne sera parfait qu’à la signature de l’acte authentique et à l’accomplissement des formalités de mutation requises par la réglementation en vigueur.'
          )
        ]
      },
      {
        heading: 'Article 8 – Frais et commission',
        blocks: [
          para('Les frais d’acte sont à la charge de : {{values.fraisCharge}}.', {
            showIf: filled('values.fraisCharge')
          }),
          para(
            'La commission de l’agence est de {{values.commissionAgence | money}}, à la charge de : {{values.commissionCharge | default:la partie convenue entre les parties}}. Elle est due à la conclusion effective de la vente.',
            { showIf: filled('values.commissionAgence') }
          ),
          para(
            'La répartition des frais d’acte et de la commission d’agence est celle convenue par écrit entre les parties.',
            { showIf: { all: [empty('values.fraisCharge'), empty('values.commissionAgence')] } }
          )
        ]
      },
      {
        heading: 'Article 9 – Entrée en jouissance et transfert des risques',
        blocks: [
          para(
            'L’acquéreur aura la jouissance du bien à compter du {{values.dateEntreeJouissance | date}}. Les risques lui sont transférés à cette date.',
            { showIf: filled('values.dateEntreeJouissance') }
          ),
          para(
            'L’entrée en jouissance et le transfert des risques interviendront à la signature de l’acte authentique, sauf accord contraire des parties.',
            { showIf: empty('values.dateEntreeJouissance') }
          )
        ]
      },
      {
        heading: 'Article 10 – Clause pénale',
        blocks: [
          para(
            'Si l’une des parties refuse de signer l’acte authentique alors que les conditions suspensives sont levées, elle devra à l’autre une indemnité égale à {{values.clausePenale}} % du prix de vente, sans préjudice de l’exécution forcée de la vente.',
            { showIf: filled('values.clausePenale') }
          ),
          para(
            'Les conséquences d’un refus de signer l’acte authentique sont régies par le droit commun applicable aux ventes.',
            { showIf: empty('values.clausePenale') }
          )
        ]
      },
      {
        heading: 'Article 11 – Litiges et droit applicable',
        blocks: [
          para(
            'Le présent compromis est soumis au droit applicable en Côte d’Ivoire. Les parties s’efforcent de régler à l’amiable tout différend avant de saisir la juridiction compétente.'
          ),
          ...dating('dateSignature', 'lieuSignature')
        ]
      }
    ],
    signatures: [sellerSignature, buyerSignature, agencySignature],
    closing: contractClosing
  }
});

const saleDecompteCommission = sale({
  key: 'sale-decompte-commission',
  label: 'Décompte de commission de vente',
  description:
    'Détail de la commission de l’agence : base de calcul, taux, taxes, acomptes déjà encaissés et solde à payer.',
  keywords: ['commission', 'décompte', 'honoraires', 'agence', 'vente', 'facture', 'TVA'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    propertyStep('Bien vendu'),
    contactStep('Redevable'),
    userStep('Négociateur'),
    form('Commission', [
      moneyField('prixVente', 'Prix de vente retenu', true),
      numberField('tauxCommission', 'Taux de commission (%)', true),
      selectField('baseCalcul', 'Base de calcul', ['Prix net vendeur', 'Prix frais d’agence inclus', 'Forfait']),
      moneyField('montantCommissionHt', 'Montant de la commission hors taxes', false, {
        helpText: 'À calculer par vos soins : base de calcul × taux. Laissez vide pour le compléter à la main.'
      }),
      { key: 'tvaApplicable', label: 'TVA applicable', type: 'checkbox' },
      numberField('tauxTva', 'Taux de TVA (%)', false, { showIf: { field: 'tvaApplicable', equals: true } }),
      moneyField('montantCommissionTtc', 'Montant de la commission toutes taxes comprises'),
      areaField('repartition', 'Répartition entre apporteurs'),
      moneyField('acompteRecu', 'Acompte déjà encaissé'),
      dateField('echeance', 'Échéance de paiement', false),
      selectField('redevable', 'Redevable', PARTY_SPLIT),
      dateField('dateDecompte', 'Date du décompte', true, true)
    ])
  ],
  template: {
    title: 'Décompte de commission de vente',
    sections: [
      {
        heading: 'Article 1 – Référence de la vente et du mandat',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Agence', value: '{{agency.name}}' },
              { label: 'Redevable', value: '{{contact.fullName}}', showIf: filled('contact.fullName') },
              { label: 'Part redevable', value: '{{values.redevable}}', showIf: filled('values.redevable') },
              { label: 'Négociateur', value: '{{user.fullName}}', showIf: filled('user.fullName') },
              { label: 'Date du décompte', value: '{{values.dateDecompte | date}}' }
            ]
          }
        ]
      },
      bienSection('Bien vendu'),
      {
        heading: 'Article 2 – Base et taux',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Prix de vente retenu', value: '{{values.prixVente | money}}' },
              { label: 'Base de calcul', value: '{{values.baseCalcul}}', showIf: filled('values.baseCalcul') },
              { label: 'Taux de commission', value: '{{values.tauxCommission}} %' }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Montant hors taxes, taxe et toutes taxes comprises',
        blocks: [
          {
            type: 'table',
            columns: ['Désignation', 'Montant'],
            showIf: filled('values.tvaApplicable'),
            rows: [
              ['Commission hors taxes', '{{values.montantCommissionHt | money | default:}}'],
              ['TVA ({{values.tauxTva | default:taux à préciser}} %)', ''],
              ['Commission toutes taxes comprises', '{{values.montantCommissionTtc | money | default:}}']
            ]
          },
          {
            type: 'table',
            columns: ['Désignation', 'Montant'],
            showIf: empty('values.tvaApplicable'),
            rows: [['Commission (sans TVA applicable)', '{{values.montantCommissionHt | money | default:}}']]
          },
          para('Les montants laissés vides sont à compléter à la main selon le régime de TVA applicable.', {
            align: 'left'
          })
        ]
      },
      {
        heading: 'Répartition entre apporteurs',
        showIf: filled('values.repartition'),
        blocks: [para('{{values.repartition}}')]
      },
      {
        heading: 'Article 4 – Acomptes, solde et échéance',
        blocks: [
          para('Acompte déjà encaissé : {{values.acompteRecu | money}}.', { showIf: filled('values.acompteRecu') }),
          para('Aucun acompte n’a été encaissé à la date du présent décompte.', {
            showIf: empty('values.acompteRecu')
          }),
          para('Le solde est payable au plus tard le {{values.echeance | date}}.', {
            showIf: filled('values.echeance')
          }),
          para('Solde à payer : ………………………………………………')
        ]
      },
      {
        heading: 'Article 5 – Mentions de l’agence',
        blocks: [
          para('Rémunération due à la conclusion effective de la vente, selon le mandat conclu avec l’agence.'),
          {
            type: 'keyValue',
            rows: [
              { label: 'Raison sociale', value: '{{agency.legalName}}', showIf: filled('agency.legalName') },
              { label: 'N° de contribuable', value: '{{agency.taxId}}', showIf: filled('agency.taxId') }
            ]
          },
          ...dating('dateDecompte')
        ]
      }
    ],
    signatures: [agencySignature, { role: 'Pour accord du redevable', name: '{{contact.fullName | default:}}' }],
    closing: 'Décompte établi sous réserve du régime de TVA applicable.'
  }
});

const saleOffreAchat = sale({
  key: 'sale-offre-achat',
  label: 'Offre d’achat',
  description:
    'Proposition écrite d’un acquéreur potentiel au vendeur, avec prix, financement, conditions et délai de validité.',
  keywords: ['offre', 'promesse d’achat', 'proposition', 'acquéreur', 'achat', 'prix proposé'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    propertyStep('Bien visé'),
    contactStep('Acquéreur'),
    ownerStep('Vendeur', false),
    form('Offre', [
      moneyField('prixPropose', 'Prix proposé', true),
      numberField('validiteJours', 'Validité de l’offre (jours)', true),
      selectField('financement', 'Mode de financement', FINANCING),
      moneyField('apport', 'Apport personnel'),
      multiField('conditions', 'Conditions de l’offre', CONDITIONS),
      dateField('dateSouhaiteeActe', 'Date souhaitée de signature', false),
      areaField('mobilier', 'Mobilier / équipements inclus'),
      areaField('commentaire', 'Observations'),
      dateField('dateOffre', 'Date de l’offre', true, true)
    ])
  ],
  template: {
    title: 'Offre d’achat',
    sections: [
      partiesSection('Article 1 – Identité de l’offrant', { seller: 'Vendeur', buyer: 'Offrant (acquéreur)' }),
      bienSection('Article 2 – Désignation du bien'),
      {
        heading: 'Article 3 – Prix et financement',
        blocks: [
          para('L’offrant propose d’acquérir le bien au prix de {{values.prixPropose | money}}.'),
          para('Mode de financement : {{values.financement}}.', { showIf: filled('values.financement') }),
          para('Apport personnel : {{values.apport | money}}.', { showIf: filled('values.apport') }),
          para('Date souhaitée de signature : {{values.dateSouhaiteeActe | date}}.', {
            showIf: filled('values.dateSouhaiteeActe')
          }),
          para('Mobilier et équipements inclus : {{values.mobilier}}', { showIf: filled('values.mobilier') })
        ]
      },
      {
        heading: 'Article 4 – Conditions de l’offre',
        blocks: [
          para('La présente offre est faite sous les conditions suivantes : {{values.conditions | list}}.', {
            showIf: filled('values.conditions')
          }),
          para('La présente offre n’est assortie d’aucune condition particulière.', {
            showIf: empty('values.conditions')
          }),
          para('Observations : {{values.commentaire}}', { showIf: filled('values.commentaire') })
        ]
      },
      {
        heading: 'Article 5 – Délai de validité',
        blocks: [
          para(
            'Cette offre est valable {{values.validiteJours}} jours à compter du {{values.dateOffre | date}}. Passé ce délai sans réponse écrite du vendeur, elle devient caduque. Elle ne devient contractuelle qu’après acceptation écrite du vendeur.'
          )
        ]
      },
      {
        heading: 'Article 6 – Acceptation du vendeur',
        blocks: [
          para('Le vendeur déclare : ☐ accepter l’offre   ☐ refuser l’offre   ☐ faire une contre-offre.', {
            align: 'left'
          }),
          para('Date et observations : ……………………………………………………………………………………', { align: 'left' }),
          ...dating('dateOffre')
        ]
      }
    ],
    signatures: [
      { role: 'L’offrant', name: '{{contact.fullName | default:}}' },
      { role: 'Le vendeur (acceptation)', name: '{{owner.fullName | default:}}' },
      agencySignature
    ],
    closing: LEGAL_MENTION
  }
});

const salePromesseUnilaterale = sale({
  key: 'sale-promesse-unilaterale',
  label: 'Promesse unilatérale de vente',
  description:
    'Le vendeur s’engage à vendre pendant un délai ; le bénéficiaire reste libre de lever l’option contre une indemnité d’immobilisation.',
  keywords: ['promesse unilatérale', 'option', 'bénéficiaire', 'indemnité d’immobilisation', 'promettant', 'vente'],
  requiredPermission: 'CRM_DEALS_EDIT',
  viewPermission: 'CRM_DEALS_VIEW',
  steps: [
    propertyStep('Bien promis'),
    ownerStep('Promettant (vendeur)'),
    contactStep('Bénéficiaire'),
    form('Promesse', [
      moneyField('prixVente', 'Prix convenu', true),
      moneyField('indemniteImmobilisation', 'Indemnité d’immobilisation', true),
      dateField('dateDebutOption', 'Début du délai d’option'),
      dateField('dateFinOption', 'Fin du délai d’option'),
      selectField('modeLevee', 'Mode de levée de l’option', [
        'Lettre recommandée',
        'Acte d’huissier',
        'Notification chez le notaire',
        'Écrit remis contre récépissé'
      ]),
      multiField('conditionsSuspensives', 'Conditions suspensives', CONDITIONS),
      textField('notaire', 'Notaire'),
      selectField('sortIndemnite', 'Sort de l’indemnité si non-levée', [
        'Acquise au promettant',
        'Restituée',
        'Imputée sur le prix si levée'
      ]),
      dateField('dateSignature', 'Date de signature', true, true),
      textField('lieuSignature', 'Lieu de signature')
    ])
  ],
  template: {
    title: 'Promesse unilatérale de vente',
    sections: [
      partiesSection('Article 1 – Parties', { seller: 'Promettant (vendeur)', buyer: 'Bénéficiaire' }),
      bienSection('Article 2 – Bien promis'),
      {
        heading: 'Article 3 – Engagement du promettant',
        blocks: [
          para(
            'Le promettant s’engage de manière ferme et irrévocable à vendre le bien désigné ci-dessus au bénéficiaire, au prix de {{values.prixVente | money}}, si celui-ci lève l’option dans le délai prévu à l’article suivant. Le bénéficiaire reste libre d’acheter ou de renoncer.'
          )
        ]
      },
      {
        heading: 'Article 4 – Durée de l’option',
        blocks: [
          para(
            'L’option court du {{values.dateDebutOption | date}} au {{values.dateFinOption | date}} inclus. À l’expiration de ce délai sans levée de l’option, la promesse est caduque de plein droit.'
          )
        ]
      },
      {
        heading: 'Article 5 – Indemnité d’immobilisation',
        blocks: [
          para(
            'En contrepartie de l’immobilisation du bien, le bénéficiaire verse au promettant une indemnité de {{values.indemniteImmobilisation | money}}.'
          ),
          para('Si l’option n’est pas levée : {{values.sortIndemnite}}.', { showIf: filled('values.sortIndemnite') })
        ]
      },
      {
        heading: 'Article 6 – Modalités de levée de l’option',
        blocks: [
          para(
            'Le bénéficiaire lève l’option par notification écrite au promettant : {{values.modeLevee | default:selon la forme convenue entre les parties}}, avant l’expiration du délai d’option.'
          )
        ]
      },
      {
        heading: 'Article 7 – Prix et paiement',
        blocks: [
          para(
            'Le prix de {{values.prixVente | money}} est payable à la signature de l’acte authentique de vente, établi par {{values.notaire | default:le notaire désigné d’un commun accord par les parties}}. Le transfert de propriété ne sera parfait qu’à la signature de cet acte et à l’accomplissement des formalités de mutation requises par la réglementation en vigueur.'
          )
        ]
      },
      {
        heading: 'Article 8 – Conditions suspensives',
        blocks: [
          para('La vente est soumise aux conditions suspensives suivantes : {{values.conditionsSuspensives | list}}.', {
            showIf: filled('values.conditionsSuspensives')
          }),
          para('Aucune condition suspensive n’est stipulée à la date de la présente promesse.', {
            showIf: empty('values.conditionsSuspensives')
          })
        ]
      },
      {
        heading: 'Article 9 – Interdiction de disposer pendant l’option',
        blocks: [
          para(
            'Pendant toute la durée de l’option, le promettant s’interdit de vendre, hypothéquer, louer ou grever le bien de quelque droit que ce soit au profit d’un tiers.'
          )
        ]
      },
      {
        heading: 'Article 10 – Caducité et droit applicable',
        blocks: [
          para(
            'La promesse devient caduque à l’expiration du délai d’option sans levée de celle-ci. Elle est soumise au droit applicable en Côte d’Ivoire.'
          ),
          ...dating('dateSignature', 'lieuSignature')
        ]
      }
    ],
    signatures: [
      { role: 'Le promettant', name: '{{owner.fullName | default:}}' },
      { role: 'Le bénéficiaire', name: '{{contact.fullName | default:}}' },
      agencySignature
    ],
    closing: contractClosing
  }
});

const salePvRemiseCles = sale({
  key: 'sale-pv-remise-cles',
  label: 'Procès-verbal de remise de clés et de livraison',
  description:
    'Constate la remise du bien et des clés à l’acquéreur, avec relevé des compteurs, réserves éventuelles et décharge.',
  keywords: ['remise des clés', 'livraison', 'pv', 'procès-verbal', 'réception', 'acquéreur'],
  requiredPermission: 'PROPERTIES_EDIT',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    propertyStep('Bien livré'),
    ownerStep('Vendeur ou promoteur'),
    contactStep('Acquéreur'),
    form('Livraison', [
      dateField('dateRemise', 'Date de remise', true, true),
      textField('heureRemise', 'Heure'),
      numberField('nbCles', 'Nombre de jeux de clés'),
      multiField('elementsRemis', 'Éléments remis', [
        'Clés',
        'Badges / télécommandes',
        'Notices équipements',
        'Plans et dossier technique',
        'Garanties constructeur',
        'Copie du titre / attestation',
        'Carnet d’entretien'
      ]),
      numberField('releveEau', 'Relevé compteur eau'),
      numberField('releveElec', 'Relevé compteur électricité'),
      multiField('reserves', 'Réserves de l’acquéreur', [
        'Peinture / enduits',
        'Carrelage',
        'Menuiserie',
        'Plomberie / sanitaires',
        'Électricité',
        'Étanchéité',
        'Serrurerie',
        'Finitions générales',
        'Nettoyage'
      ]),
      numberField('delaiLeveeReserves', 'Délai de levée des réserves (jours)'),
      areaField('observations', 'Observations')
    ])
  ],
  template: {
    title: 'Procès-verbal de remise de clés et de livraison',
    sections: [
      partiesSection('Article 1 – Identification des parties', { seller: 'Vendeur ou promoteur' }),
      bienSection('Bien livré'),
      {
        heading: 'Article 2 – Date et heure de remise',
        blocks: [
          para(
            'Le {{values.dateRemise | date}}, le vendeur a remis le bien à l’acquéreur, qui l’a visité en sa présence.'
          ),
          para('Heure de la remise : {{values.heureRemise}}.', { showIf: filled('values.heureRemise') })
        ]
      },
      {
        heading: 'Article 3 – Clés et éléments remis',
        blocks: [
          para('Nombre de jeux de clés remis : {{values.nbCles}}.', { showIf: filled('values.nbCles') }),
          para('Éléments remis : {{values.elementsRemis | list}}.', { showIf: filled('values.elementsRemis') }),
          para('Clés et éléments remis : à compléter à la main.', {
            align: 'left',
            showIf: { all: [empty('values.nbCles'), empty('values.elementsRemis')] }
          })
        ]
      },
      {
        heading: 'Article 4 – Relevés de compteurs',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Eau', value: '{{values.releveEau}}', showIf: filled('values.releveEau') },
              { label: 'Électricité', value: '{{values.releveElec}}', showIf: filled('values.releveElec') }
            ]
          },
          para('Aucun index n’est relevé à ce jour : à compléter à la main.', {
            showIf: { all: [empty('values.releveEau'), empty('values.releveElec')] }
          })
        ]
      },
      {
        heading: 'Article 5 – Réserves',
        blocks: [
          para('Réserves formulées par l’acquéreur : {{values.reserves | list}}.', {
            showIf: filled('values.reserves')
          }),
          para('L’acquéreur ne formule aucune réserve à la date du présent procès-verbal.', {
            showIf: empty('values.reserves')
          }),
          para('Observations : {{values.observations}}', { showIf: filled('values.observations') })
        ]
      },
      {
        heading: 'Article 6 – Délai de levée des réserves',
        blocks: [
          para(
            'Le vendeur s’engage à lever les réserves ci-dessus dans un délai de {{values.delaiLeveeReserves}} jours à compter de ce jour.',
            { showIf: filled('values.delaiLeveeReserves') }
          ),
          para('Aucun délai de levée des réserves n’est fixé à ce stade.', {
            showIf: empty('values.delaiLeveeReserves')
          })
        ]
      },
      {
        heading: 'Article 7 – Décharge',
        blocks: [
          para(
            'L’acquéreur reconnaît avoir reçu le bien et les clés dans l’état décrit ci-dessus, sous réserve des points mentionnés à l’article 5, et en donne décharge au vendeur pour la remise. Pour un bien vendu en l’état futur d’achèvement, la livraison déclenche les garanties applicables selon la réglementation en vigueur.'
          ),
          ...dating('dateRemise')
        ]
      }
    ],
    signatures: [
      { role: 'Le vendeur ou promoteur', name: '{{owner.fullName | default:}}' },
      buyerSignature,
      agencySignature
    ],
    closing: contractClosing
  }
});

const saleRecuAcompte = sale({
  key: 'sale-recu-acompte',
  label: 'Reçu d’acompte ou de séquestre',
  description: 'Reçu remis à l’acquéreur pour une somme versée à titre d’acompte, d’arrhes ou déposée en séquestre.',
  keywords: ['reçu', 'acompte', 'séquestre', 'dépôt', 'arrhes', 'versement'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    propertyStep('Bien concerné'),
    contactStep('Déposant'),
    userStep('Encaisseur'),
    form('Versement', [
      moneyField('montant', 'Montant reçu', true),
      selectField(
        'nature',
        'Nature de la somme',
        ['Acompte', 'Arrhes', 'Dépôt en séquestre', 'Réservation', 'Provision sur frais', 'Commission'],
        true
      ),
      selectField('modeReglement', 'Mode de règlement', PAYMENT_MODES, true),
      textField('referencePaiement', 'Référence du paiement'),
      dateField('dateReception', 'Date de réception', true, true),
      textField('imputation', 'Imputation'),
      areaField('conditionRestitution', 'Conditions de restitution')
    ])
  ],
  template: {
    title: 'Reçu d’acompte ou de séquestre',
    sections: [
      {
        heading: 'Article 1 – Identité du déposant',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              ...personRows('Déposant', 'contact'),
              { label: 'Reçu par', value: '{{user.fullName}}', showIf: filled('user.fullName') },
              { label: 'Agence', value: '{{agency.name}}' }
            ]
          }
        ]
      },
      bienSection('Bien concerné'),
      {
        heading: 'Article 2 – Montant',
        blocks: [
          para(
            'L’agence reconnaît avoir reçu de {{contact.fullName}} la somme de {{values.montant | money}}, à titre de {{values.nature}}.',
            { bold: true }
          ),
          para('Montant en lettres : ……………………………………………………………………………………', { align: 'left' })
        ]
      },
      {
        heading: 'Article 3 – Nature et imputation',
        blocks: [
          para('Nature de la somme : {{values.nature}}.', { align: 'left' }),
          para('Imputation : {{values.imputation}}.', { align: 'left', showIf: filled('values.imputation') })
        ]
      },
      {
        heading: 'Article 4 – Mode de paiement',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Mode de règlement', value: '{{values.modeReglement}}' },
              {
                label: 'Référence',
                value: '{{values.referencePaiement}}',
                showIf: filled('values.referencePaiement')
              },
              { label: 'Date de réception', value: '{{values.dateReception | date}}' }
            ]
          }
        ]
      },
      {
        heading: 'Article 5 – Conditions de restitution',
        blocks: [
          para('{{values.conditionRestitution}}', { showIf: filled('values.conditionRestitution') }),
          para(
            'Les conditions de restitution sont celles prévues au contrat de vente ou, à défaut, convenues par écrit entre les parties. Les fonds reçus pour le compte d’un tiers sont tenus à la disposition de leur bénéficiaire, sur un compte distinct de ceux de l’agence.',
            { showIf: empty('values.conditionRestitution') }
          ),
          ...dating('dateReception')
        ]
      }
    ],
    signatures: [
      { role: 'Le déposant', name: '{{contact.fullName | default:}}' },
      { role: 'Pour l’agence (signature et cachet)', name: '{{agency.name}}' }
    ],
    closing: `Reçu établi en deux exemplaires, un pour chaque partie. ${LEGAL_MENTION}`
  }
});

const saleReservationVefa = sale({
  key: 'sale-reservation-vefa',
  label: 'Contrat de réservation (VEFA / vente sur plan)',
  description:
    'Contrat préliminaire par lequel un promoteur réserve un lot de son programme à un acquéreur contre un dépôt de garantie encadré.',
  keywords: ['réservation', 'VEFA', 'vente sur plan', 'promoteur', 'immeuble à construire', 'lot', 'réservataire'],
  requiredPermission: 'CRM_DEALS_EDIT',
  viewPermission: 'CRM_DEALS_VIEW',
  steps: [
    propertyStep('Lot réservé'),
    contactStep('Réservataire'),
    userStep('Commercial'),
    form('Réservation', [
      textField('promoteur', 'Promoteur / vendeur', true),
      textField('programme', 'Programme / résidence', true),
      textField('lot', 'Lot / numéro', true),
      selectField('typeLot', 'Type de lot', PROPERTY_TYPES),
      moneyField('prixVente', 'Prix de vente prévu', true),
      moneyField('depotReservation', 'Dépôt de garantie', true),
      selectField('modeReglement', 'Mode de règlement', PAYMENT_MODES),
      textField('compteSequestre', 'Compte de consignation / séquestre'),
      numberField('delaiReflexion', 'Délai de réflexion / rétractation (jours)'),
      dateField('dateLimiteVente', 'Date limite de signature de la VEFA'),
      dateField('dateLivraisonPrevue', 'Livraison prévisionnelle', false),
      selectField('modePaiement', 'Échéancier envisagé', [
        'Vente à terme par tranches',
        'Comptant à la signature',
        'Paiement différé'
      ]),
      textField('garantie', 'Garantie d’achèvement / remboursement'),
      dateField('dateSignature', 'Date de signature', true, true),
      textField('lieuSignature', 'Lieu de signature')
    ])
  ],
  template: {
    title: 'Contrat de réservation',
    subtitle: 'Vente d’immeuble à construire (VEFA)',
    sections: [
      {
        heading: 'Article 1 – Désignation du promoteur et du réservataire',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Promoteur / vendeur', value: '{{values.promoteur}}' },
              ...personRows('Réservataire', 'contact'),
              { label: 'Commercial', value: '{{user.fullName}}', showIf: filled('user.fullName') },
              { label: 'Agence', value: '{{agency.name}}' }
            ]
          }
        ]
      },
      bienSection('Article 2 – Description du lot et du programme', [
        {
          type: 'keyValue',
          rows: [
            { label: 'Programme / résidence', value: '{{values.programme}}' },
            { label: 'Lot n°', value: '{{values.lot}}' },
            { label: 'Type de lot', value: '{{values.typeLot}}', showIf: filled('values.typeLot') }
          ]
        }
      ]),
      {
        heading: 'Article 3 – Prix prévisionnel',
        blocks: [
          para(
            'Le prix de vente prévu du lot est de {{values.prixVente | money}}. L’échéancier envisagé est : {{values.modePaiement | default:à convenir lors de la vente}}. Toute révision éventuelle du prix devra être prévue par écrit dans le contrat de vente.'
          )
        ]
      },
      {
        heading: 'Article 4 – Dépôt de garantie et consignation',
        blocks: [
          para(
            'À la réservation, le réservataire verse un dépôt de garantie de {{values.depotReservation | money}}, par {{values.modeReglement | default:le mode de règlement convenu entre les parties}}. Ce dépôt est consigné sur le compte suivant : {{values.compteSequestre | default:compte de consignation à préciser par le promoteur}}, et ne peut être utilisé par le promoteur avant la signature de la vente.'
          )
        ]
      },
      {
        heading: 'Article 5 – Délai de réflexion et de rétractation',
        blocks: [
          para(
            'Le réservataire dispose d’un délai de {{values.delaiReflexion}} jours à compter de la signature du présent contrat pour y renoncer par écrit et obtenir la restitution de son dépôt.',
            { showIf: filled('values.delaiReflexion') }
          ),
          para(
            'Le délai de réflexion et de rétractation applicable est celui prévu par la réglementation en vigueur.',
            {
              showIf: empty('values.delaiReflexion')
            }
          )
        ]
      },
      {
        heading: 'Article 6 – Restitution du dépôt',
        blocks: [
          para(
            'Le dépôt de garantie est restitué au réservataire dans les cas prévus par la réglementation en vigueur, notamment en cas de rétractation dans le délai, de non-conclusion de la vente du fait du promoteur ou de modification substantielle des caractéristiques du lot.'
          )
        ]
      },
      {
        heading: 'Article 7 – Date limite de la vente et notice descriptive',
        blocks: [
          para(
            'Le contrat de vente doit être signé au plus tard le {{values.dateLimiteVente | date}}. Une notice descriptive et les plans du lot sont annexés ou remis au réservataire avant cette signature.'
          )
        ]
      },
      {
        heading: 'Article 8 – Garantie d’achèvement et livraison',
        blocks: [
          para('Garantie d’achèvement ou de remboursement : {{values.garantie}}.', {
            showIf: filled('values.garantie')
          }),
          para('La livraison est prévue pour le {{values.dateLivraisonPrevue | date}}, à titre prévisionnel.', {
            showIf: filled('values.dateLivraisonPrevue')
          }),
          para(
            'Le présent contrat est soumis au droit applicable en Côte d’Ivoire, notamment à la réglementation sur la vente d’immeuble à construire.'
          ),
          ...dating('dateSignature', 'lieuSignature')
        ]
      }
    ],
    signatures: [
      { role: 'Le promoteur', name: '{{values.promoteur}}' },
      { role: 'Le réservataire', name: '{{contact.fullName | default:}}' },
      agencySignature
    ],
    closing: contractClosing
  }
});

// ---------------------------------------------------------------------------
// P2
// ---------------------------------------------------------------------------

const saleAttestationVente = sale({
  key: 'sale-attestation-vente',
  label: 'Attestation de vente',
  description:
    'Attestation certifiant qu’une vente est conclue et son prix, pour des démarches (banque, mutation, administration).',
  keywords: ['attestation', 'vente conclue', 'justificatif', 'mutation', 'prix de vente'],
  requiredPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    propertyStep('Bien vendu'),
    ownerStep('Vendeur'),
    contactStep('Acquéreur'),
    form('Vente', [
      dateField('dateVente', 'Date de la vente'),
      moneyField('prixVente', 'Prix de vente', true),
      selectField(
        'stade',
        'État de la vente',
        ['Compromis signé', 'Acte authentique signé', 'Prix intégralement payé', 'Mutation en cours'],
        true
      ),
      selectField(
        'destination',
        'Destinataire de l’attestation',
        ['Banque', 'Conservation foncière', 'Notaire', 'Administration', 'Acquéreur'],
        false,
        true
      ),
      areaField('observations', 'Observations')
    ])
  ],
  template: {
    title: 'Attestation de vente',
    sections: [
      partiesSection('Article 1 – Identification des parties'),
      bienSection('Article 2 – Description du bien'),
      {
        heading: 'Article 3 – Prix et date',
        blocks: [
          para(
            'L’agence {{agency.name}} atteste que la vente du bien désigné ci-dessus, par {{owner.fullName}} à {{contact.fullName}}, est intervenue le {{values.dateVente | date}} pour un prix de {{values.prixVente | money}}.'
          )
        ]
      },
      {
        heading: 'Article 4 – État d’avancement',
        blocks: [para('État actuel de la vente : {{values.stade}}.')]
      },
      {
        heading: 'Article 5 – Usage de l’attestation',
        blocks: [
          para(
            'La présente attestation est délivrée pour servir et valoir ce que de droit, auprès de : {{values.destination}}.',
            {
              showIf: filled('values.destination')
            }
          ),
          para('La présente attestation est délivrée pour servir et valoir ce que de droit.', {
            showIf: empty('values.destination')
          }),
          para('Observations : {{values.observations}}', { showIf: filled('values.observations') }),
          para(
            'Ce document est informatif : il ne remplace ni l’acte authentique de vente ni le certificat de mutation.'
          ),
          ...dating('dateVente')
        ]
      }
    ],
    signatures: [agencySignature],
    closing: LEGAL_MENTION
  }
});

const saleAvenant = sale({
  key: 'sale-avenant',
  label: 'Avenant à un contrat de vente',
  description:
    'Modification d’une clause d’un compromis, d’une promesse ou d’une réservation (prix, délai, conditions, parties).',
  keywords: ['avenant', 'modification', 'prorogation', 'délai', 'vente', 'compromis'],
  requiredPermission: 'CRM_DEALS_EDIT',
  viewPermission: 'CRM_DEALS_VIEW',
  steps: [
    propertyStep('Bien'),
    ownerStep('Vendeur'),
    contactStep('Acquéreur'),
    form('Avenant', [
      selectField(
        'contratInitial',
        'Contrat modifié',
        ['Compromis', 'Promesse unilatérale', 'Réservation'],
        true,
        true
      ),
      dateField('dateContratInitial', 'Date du contrat initial'),
      multiField(
        'objetAvenant',
        'Objet de l’avenant',
        [
          'Modification du prix',
          'Prorogation du délai de l’acte',
          'Prorogation de l’option',
          'Conditions suspensives',
          'Plan de financement',
          'Date d’entrée en jouissance',
          'Changement de partie',
          'Substitution d’acquéreur'
        ],
        true
      ),
      areaField('nouvelleValeur', 'Nouvelle valeur / nouvelles conditions', true),
      dateField('dateEffet', 'Date d’effet'),
      { key: 'autresClausesInchangees', label: 'Autres clauses inchangées', type: 'checkbox', default: true }
    ])
  ],
  template: {
    title: 'Avenant au contrat de vente',
    sections: [
      partiesSection('Article 1 – Parties'),
      bienSection('Bien concerné'),
      {
        heading: 'Article 2 – Rappel du contrat initial',
        blocks: [
          para(
            'Les parties ont conclu le {{values.dateContratInitial | date}} un contrat de type « {{values.contratInitial}} » portant sur le bien désigné ci-dessus (le « contrat initial »).'
          )
        ]
      },
      {
        heading: 'Article 3 – Objet de l’avenant',
        blocks: [para('Le présent avenant a pour objet : {{values.objetAvenant | list}}.')]
      },
      {
        heading: 'Article 4 – Nouvelles stipulations',
        blocks: [para('{{values.nouvelleValeur}}')]
      },
      {
        heading: 'Article 5 – Maintien des autres clauses',
        blocks: [
          para(
            'Toutes les autres clauses du contrat initial demeurent inchangées et continuent de produire leurs effets.',
            {
              showIf: filled('values.autresClausesInchangees')
            }
          ),
          para(
            'Les clauses du contrat initial non modifiées par le présent avenant demeurent applicables, sauf stipulation contraire ci-dessus.',
            { showIf: empty('values.autresClausesInchangees') }
          )
        ]
      },
      {
        heading: 'Article 6 – Date d’effet',
        blocks: [para('Le présent avenant prend effet le {{values.dateEffet | date}}.'), ...dating('dateEffet')]
      }
    ],
    signatures: [sellerSignature, buyerSignature, agencySignature],
    closing: contractClosing
  }
});

const saleContreOffre = sale({
  key: 'sale-contre-offre',
  label: 'Acceptation ou contre-offre',
  description: 'Réponse du vendeur à une offre d’achat : acceptation pure, refus ou contre-proposition chiffrée.',
  keywords: ['contre-offre', 'acceptation', 'réponse offre', 'négociation', 'refus', 'vendeur'],
  requiredPermission: 'CRM_DEALS_EDIT',
  viewPermission: 'CRM_DEALS_VIEW',
  steps: [
    propertyStep('Bien'),
    ownerStep('Vendeur'),
    contactStep('Acquéreur'),
    form('Réponse', [
      selectField('decision', 'Décision du vendeur', ['Acceptation', 'Contre-offre', 'Refus'], true),
      moneyField('prixContrePropose', 'Prix de la contre-offre', false, {
        showIf: { field: 'decision', equals: 'Contre-offre' }
      }),
      areaField('conditionsModifiees', 'Conditions modifiées'),
      selectField(
        'motifRefus',
        'Motif du refus',
        [
          'Prix insuffisant',
          'Conditions inacceptables',
          'Financement incertain',
          'Autre offre retenue',
          'Bien retiré de la vente'
        ],
        false,
        true
      ),
      numberField('validiteJours', 'Validité de la réponse (jours)'),
      dateField('dateReponse', 'Date de la réponse', true, true)
    ])
  ],
  template: {
    title: 'Réponse à l’offre d’achat',
    subtitle: '{{values.decision}}',
    sections: [
      partiesSection('Parties', { seller: 'Vendeur', buyer: 'Auteur de l’offre' }),
      bienSection('Référence à l’offre'),
      {
        heading: 'Article 1 – Décision',
        blocks: [
          para('Le vendeur répond à l’offre d’achat relative au bien désigné ci-dessus : {{values.decision}}.', {
            bold: true
          })
        ]
      },
      {
        heading: 'Article 2 – Prix et conditions',
        blocks: [
          para('Le vendeur accepte l’offre dans les termes proposés par l’acquéreur.', {
            showIf: { path: 'values.decision', equals: 'Acceptation' }
          }),
          para('Le vendeur propose un prix de {{values.prixContrePropose | money}}.', {
            showIf: { all: [{ path: 'values.decision', equals: 'Contre-offre' }, filled('values.prixContrePropose')] }
          }),
          para('Conditions modifiées : {{values.conditionsModifiees}}', {
            showIf: filled('values.conditionsModifiees')
          }),
          para('Motif du refus : {{values.motifRefus}}.', {
            showIf: { all: [{ path: 'values.decision', equals: 'Refus' }, filled('values.motifRefus')] }
          }),
          para('Précisions complémentaires : ………………………………………………', { align: 'left' })
        ]
      },
      {
        heading: 'Article 3 – Délai de validité',
        blocks: [
          para(
            'Cette réponse est valable {{values.validiteJours}} jours à compter du {{values.dateReponse | date}}. Passé ce délai sans réponse de l’acquéreur, elle est caduque.',
            { showIf: filled('values.validiteJours') }
          ),
          para(
            'L’accord sur la chose et sur le prix, constaté par écrit, forme le contrat ; l’acquéreur est invité à confirmer par écrit son accord.',
            { showIf: { path: 'values.decision', notEquals: 'Refus' } }
          ),
          ...dating('dateReponse')
        ]
      }
    ],
    signatures: [sellerSignature, { role: 'L’acquéreur (pour accord)', name: '{{contact.fullName | default:}}' }],
    closing: LEGAL_MENTION
  }
});

const saleConventionSequestre = sale({
  key: 'sale-convention-sequestre',
  label: 'Convention de séquestre',
  description:
    'Accord désignant un tiers qui détient des fonds ou des documents jusqu’à la réalisation des conditions de la vente.',
  keywords: ['séquestre', 'consignation', 'convention', 'fonds', 'dépôt', 'vente'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    propertyStep('Bien'),
    ownerStep('Vendeur'),
    contactStep('Acquéreur'),
    form('Séquestre', [
      moneyField('montantSequestre', 'Montant placé en séquestre', true),
      selectField('sequestre', 'Séquestre désigné', ['Notaire', 'Agence', 'Avocat', 'Banque'], true, true),
      textField('compte', 'Compte de dépôt', false, {
        helpText: 'Ne saisissez jamais de code d’accès bancaire.'
      }),
      multiField(
        'conditionLiberation',
        'Conditions de libération',
        [
          'Signature de l’acte authentique',
          'Remise du titre',
          'Mainlevée hypothécaire',
          'Libération des lieux',
          'Accord écrit des parties'
        ],
        true
      ),
      dateField('dateLimite', 'Date limite'),
      selectField('sortFonds', 'Sort des fonds à défaut', [
        'Restitution à l’acquéreur',
        'Acquise au vendeur',
        'Décision de justice'
      ]),
      moneyField('remuneration', 'Rémunération du séquestre'),
      dateField('dateSignature', 'Date de signature', true, true)
    ])
  ],
  template: {
    title: 'Convention de séquestre',
    sections: [
      partiesSection('Article 1 – Parties'),
      bienSection('Bien concerné par la vente'),
      {
        heading: 'Article 2 – Objet et montant',
        blocks: [
          para(
            'Les parties conviennent de placer en séquestre la somme de {{values.montantSequestre | money}}, en garantie de l’exécution de la vente du bien désigné ci-dessus.'
          )
        ]
      },
      {
        heading: 'Article 3 – Désignation du séquestre',
        blocks: [
          para('Est désigné comme séquestre : {{values.sequestre}}.'),
          para('Compte de dépôt : {{values.compte}}.', { showIf: filled('values.compte') })
        ]
      },
      {
        heading: 'Article 4 – Conditions de libération',
        blocks: [
          para(
            'Les fonds ne seront libérés qu’après réalisation des conditions suivantes : {{values.conditionLiberation | list}}.'
          )
        ]
      },
      {
        heading: 'Article 5 – Durée',
        blocks: [
          para(
            'Le séquestre prend fin au plus tard le {{values.dateLimite | date}}. Les parties peuvent le proroger par écrit.'
          )
        ]
      },
      {
        heading: 'Article 6 – Sort des fonds',
        blocks: [
          para('À défaut de réalisation des conditions à la date limite : {{values.sortFonds}}.', {
            showIf: filled('values.sortFonds')
          }),
          para(
            'À défaut de réalisation des conditions à la date limite, les fonds sont remis selon l’accord écrit des parties ou, à défaut, selon la décision de la juridiction compétente.',
            { showIf: empty('values.sortFonds') }
          )
        ]
      },
      {
        heading: 'Article 7 – Responsabilité et rémunération',
        blocks: [
          para(
            'Le séquestre conserve les fonds sur un compte distinct, ne les utilise pas pour son propre compte et répond de leur garde. Sa rémunération est de {{values.remuneration | money}}.',
            { showIf: filled('values.remuneration') }
          ),
          para(
            'Le séquestre conserve les fonds sur un compte distinct, ne les utilise pas pour son propre compte et répond de leur garde. Aucune rémunération n’est prévue.',
            { showIf: empty('values.remuneration') }
          ),
          ...dating('dateSignature')
        ]
      }
    ],
    signatures: [sellerSignature, buyerSignature, { role: 'Le séquestre', name: '{{values.sequestre}}' }],
    closing: contractClosing
  }
});

const saleFicheAcquereur = sale({
  key: 'sale-fiche-acquereur',
  label: 'Fiche de renseignements acquéreur',
  description: 'Recueille le projet, le budget, le financement et les justificatifs d’un acquéreur.',
  keywords: ['fiche acquéreur', 'budget', 'projet', 'dossier acquéreur', 'recherche', 'financement'],
  requiredPermission: 'CRM_CONTACTS_EDIT',
  viewPermission: 'CRM_CONTACTS_VIEW',
  steps: [
    contactStep('Acquéreur'),
    form('Projet d’achat', [
      moneyField('budgetMax', 'Budget maximum', true),
      moneyField('apport', 'Apport personnel'),
      selectField('financement', 'Financement', FINANCING),
      multiField('typeRecherche', 'Type de bien recherché', PROPERTY_TYPES),
      areaField('zones', 'Zones souhaitées'),
      numberField('nbPieces', 'Nombre de pièces minimal'),
      selectField('delaiAchat', 'Délai d’achat souhaité', ['Immédiat', 'Sous 3 mois', 'Sous 6 mois', 'Sous 12 mois']),
      selectField('usage', 'Usage', [
        'Résidence principale',
        'Investissement locatif',
        'Résidence secondaire',
        'Usage professionnel'
      ]),
      multiField('justificatifs', 'Justificatifs remis', [
        'Pièce d’identité',
        'Bulletins / revenus',
        'Relevés bancaires',
        'Accord de principe',
        'Attestation employeur'
      ]),
      dateField('dateFiche', 'Date de la fiche', true, true)
    ])
  ],
  template: {
    title: 'Fiche de renseignements acquéreur',
    sections: [
      partiesSection('Article 1 – Identité', { only: 'contact', buyer: 'Nom' }),
      {
        heading: 'Article 2 – Projet et critères',
        blocks: [
          para('Critères complémentaires : ………………………………………………', { align: 'left' }),
          {
            type: 'keyValue',
            rows: [
              {
                label: 'Type de bien recherché',
                value: '{{values.typeRecherche | list}}',
                showIf: filled('values.typeRecherche')
              },
              { label: 'Zones souhaitées', value: '{{values.zones}}', showIf: filled('values.zones') },
              { label: 'Nombre de pièces minimal', value: '{{values.nbPieces}}', showIf: filled('values.nbPieces') },
              { label: 'Usage', value: '{{values.usage}}', showIf: filled('values.usage') },
              { label: 'Délai d’achat souhaité', value: '{{values.delaiAchat}}', showIf: filled('values.delaiAchat') }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Budget et financement',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Budget maximum', value: '{{values.budgetMax | money}}' },
              { label: 'Apport personnel', value: '{{values.apport | money}}', showIf: filled('values.apport') },
              { label: 'Financement', value: '{{values.financement}}', showIf: filled('values.financement') }
            ]
          }
        ]
      },
      {
        heading: 'Article 4 – Justificatifs',
        blocks: [
          para('Justificatifs remis : {{values.justificatifs | list}}.', { showIf: filled('values.justificatifs') }),
          para(
            'Aucun justificatif n’a encore été remis. L’agence peut demander la justification de l’origine des fonds avant toute vente.',
            {
              showIf: empty('values.justificatifs')
            }
          ),
          {
            type: 'table',
            columns: ['Biens visités / suivi', 'Date', 'Suite donnée'],
            rows: Array.from({ length: 5 }, () => ['', '', ''])
          }
        ]
      },
      {
        heading: 'Article 5 – Consentement relatif aux données personnelles',
        blocks: [
          para(
            'Je consens à ce que l’agence {{agency.name}} traite les informations ci-dessus pour la gestion de mon dossier et la recherche d’un bien, conformément à la réglementation en vigueur sur la protection des données personnelles. Je peux demander l’accès à ces données, leur rectification ou leur suppression.'
          ),
          ...dating('dateFiche')
        ]
      }
    ],
    signatures: [{ role: 'L’acquéreur', name: '{{contact.fullName | default:}}' }, agencySignature],
    closing: 'Document de gestion interne.'
  }
});

const saleFicheVendeur = sale({
  key: 'sale-fiche-vendeur',
  label: 'Fiche de renseignements vendeur',
  description:
    'Recueille l’identité, la situation du bien, le titre de propriété et les pièces du vendeur avant la mise en vente.',
  keywords: ['fiche vendeur', 'renseignements', 'dossier vendeur', 'titre de propriété', 'mise en vente'],
  requiredPermission: 'CRM_CONTACTS_EDIT',
  viewPermission: 'CRM_CONTACTS_VIEW',
  steps: [
    ownerStep('Vendeur'),
    propertyStep('Bien'),
    form('Vendeur et bien', [
      selectField('situationFamiliale', 'Situation familiale', [
        'Célibataire',
        'Marié(e)',
        'Divorcé(e)',
        'Veuf / veuve',
        'Union libre'
      ]),
      selectField(
        'regimeMatrimonial',
        'Régime matrimonial',
        ['Communauté', 'Séparation de biens', 'Autre'],
        false,
        false
      ),
      selectField(
        'titrePropriete',
        'Titre de propriété',
        ['Titre foncier', 'Arrêté de concession définitive', 'Attestation villageoise', 'Permis d’habiter', 'Autre'],
        true,
        true
      ),
      textField('referenceTitre', 'Référence du titre'),
      multiField('charges', 'Charges sur le bien', [
        'Hypothèque',
        'Servitude',
        'Bail en cours',
        'Litige',
        'Saisie',
        'Aucune'
      ]),
      selectField(
        'motifVente',
        'Motif de la vente',
        ['Besoin de liquidités', 'Succession', 'Mutation professionnelle', 'Réinvestissement', 'Autre'],
        false,
        true
      ),
      moneyField('prixSouhaite', 'Prix souhaité'),
      multiField('piecesRemises', 'Pièces remises', [
        'Pièce d’identité',
        'Titre de propriété',
        'Plan / bornage',
        'Quittances de taxes',
        'Quitus de charges',
        'Diagnostics'
      ]),
      dateField('dateFiche', 'Date de la fiche', true, true)
    ])
  ],
  template: {
    title: 'Fiche de renseignements vendeur',
    sections: [
      partiesSection('Article 1 – Identité du vendeur', { only: 'owner', seller: 'Nom' }),
      {
        heading: 'Article 2 – Situation matrimoniale',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              {
                label: 'Situation familiale',
                value: '{{values.situationFamiliale}}',
                showIf: filled('values.situationFamiliale')
              },
              {
                label: 'Régime matrimonial',
                value: '{{values.regimeMatrimonial}}',
                showIf: filled('values.regimeMatrimonial')
              }
            ]
          },
          para('Situation matrimoniale non renseignée : à compléter à la main.', {
            align: 'left',
            showIf: { all: [empty('values.situationFamiliale'), empty('values.regimeMatrimonial')] }
          })
        ]
      },
      bienSection('Bien mis en vente'),
      {
        heading: 'Article 3 – Titre et origine de propriété',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Titre de propriété', value: '{{values.titrePropriete}}' },
              {
                label: 'Référence du titre',
                value: '{{values.referenceTitre}}',
                showIf: filled('values.referenceTitre')
              }
            ]
          },
          para('Origine de propriété (achat, héritage, donation…) : ………………………………………………', { align: 'left' })
        ]
      },
      {
        heading: 'Article 4 – Charges et litiges',
        blocks: [
          para('Charges sur le bien : {{values.charges | list}}.', { showIf: filled('values.charges') }),
          para('Aucune charge n’est déclarée à ce stade.', { showIf: empty('values.charges') })
        ]
      },
      {
        heading: 'Article 5 – Prix et motif',
        blocks: [
          para('Précisions : ………………………………………………', { align: 'left' }),
          {
            type: 'keyValue',
            rows: [
              {
                label: 'Prix souhaité',
                value: '{{values.prixSouhaite | money}}',
                showIf: filled('values.prixSouhaite')
              },
              { label: 'Motif de la vente', value: '{{values.motifVente}}', showIf: filled('values.motifVente') }
            ]
          }
        ]
      },
      {
        heading: 'Article 6 – Pièces remises',
        blocks: [
          para('Pièces remises : {{values.piecesRemises | list}}.', { showIf: filled('values.piecesRemises') }),
          para(
            'Aucune pièce n’a encore été remise. L’agence vérifiera l’origine de propriété et les pouvoirs du vendeur avant la mise en vente.',
            {
              showIf: empty('values.piecesRemises')
            }
          )
        ]
      },
      {
        heading: 'Article 7 – Consentement relatif aux données personnelles',
        blocks: [
          para(
            'Je consens à ce que l’agence {{agency.name}} traite les informations ci-dessus pour la gestion de mon dossier et la commercialisation du bien, conformément à la réglementation en vigueur sur la protection des données personnelles.'
          ),
          ...dating('dateFiche')
        ]
      }
    ],
    signatures: [sellerSignature, agencySignature],
    closing: 'Document de gestion interne.'
  }
});

const saleLeveeOption = sale({
  key: 'sale-levee-option',
  label: 'Levée d’option (promesse de vente)',
  description:
    'Notification par le bénéficiaire de sa décision d’acheter ou de renoncer, dans le délai de la promesse de vente.',
  keywords: ['levée d’option', 'promesse', 'notification', 'bénéficiaire', 'option', 'renonciation'],
  requiredPermission: 'CRM_DEALS_EDIT',
  viewPermission: 'CRM_DEALS_VIEW',
  steps: [
    propertyStep('Bien'),
    ownerStep('Promettant'),
    contactStep('Bénéficiaire'),
    form('Levée d’option', [
      dateField('datePromesse', 'Date de la promesse'),
      selectField('decisionBeneficiaire', 'Décision', ['Option levée', 'Renonciation'], true),
      dateField('dateLevee', 'Date de la levée', true, true),
      selectField('modeNotification', 'Mode de notification', [
        'Lettre recommandée',
        'Acte d’huissier',
        'Courriel avec accusé',
        'Remise en main propre'
      ]),
      dateField('dateActeSouhaitee', 'Date souhaitée de l’acte', false),
      textField('notaire', 'Notaire')
    ])
  ],
  template: {
    title: 'Notification de levée d’option',
    subtitle: '{{values.decisionBeneficiaire}}',
    sections: [
      partiesSection('Parties', { seller: 'Promettant', buyer: 'Bénéficiaire' }),
      bienSection('Article 1 – Référence à la promesse', [
        para('Promesse unilatérale de vente signée le {{values.datePromesse | date}}.', { align: 'left' })
      ]),
      {
        heading: 'Article 2 – Déclaration',
        blocks: [
          para(
            'Je soussigné(e) {{contact.fullName}}, bénéficiaire de la promesse visée ci-dessus, déclare lever l’option et acquérir le bien aux conditions de la promesse.',
            { showIf: { path: 'values.decisionBeneficiaire', equals: 'Option levée' } }
          ),
          para(
            'Je soussigné(e) {{contact.fullName}}, bénéficiaire de la promesse visée ci-dessus, déclare renoncer à lever l’option et à acquérir le bien.',
            { showIf: { path: 'values.decisionBeneficiaire', equals: 'Renonciation' } }
          ),
          para('Mode de notification : {{values.modeNotification}}.', { showIf: filled('values.modeNotification') })
        ]
      },
      {
        heading: 'Rappel des conditions et demande de convocation chez le notaire',
        showIf: { path: 'values.decisionBeneficiaire', equals: 'Option levée' },
        blocks: [
          para(
            'Les conditions de la promesse (prix, conditions suspensives, délais) restent applicables. Je vous demande de bien vouloir convoquer les parties chez {{values.notaire | default:le notaire désigné}} en vue de la signature de l’acte authentique, si possible le {{values.dateActeSouhaitee | date}}.',
            { showIf: filled('values.dateActeSouhaitee') }
          ),
          para(
            'Les conditions de la promesse (prix, conditions suspensives, délais) restent applicables. Je vous demande de bien vouloir convoquer les parties chez {{values.notaire | default:le notaire désigné}} en vue de la signature de l’acte authentique.',
            { showIf: empty('values.dateActeSouhaitee') }
          )
        ]
      },
      {
        heading: 'Article 3 – Date et validité',
        blocks: [
          para(
            'La levée d’option doit intervenir dans le délai et selon la forme prévus par la promesse, sous peine de caducité.'
          ),
          ...dating('dateLevee')
        ]
      }
    ],
    signatures: [
      { role: 'Le bénéficiaire', name: '{{contact.fullName | default:}}' },
      { role: 'Accusé de réception du promettant', name: '{{owner.fullName | default:}}' }
    ],
    closing: LEGAL_MENTION
  }
});

// ---------------------------------------------------------------------------
// P3
// ---------------------------------------------------------------------------

const saleAttestationPaiementPrix = sale({
  key: 'sale-attestation-paiement-prix',
  label: 'Attestation de paiement du prix (quitus)',
  description:
    'Constate le paiement du prix par l’acquéreur et donne quittance au vendeur à hauteur des sommes reçues.',
  keywords: ['quittance', 'solde', 'quitus', 'paiement prix', 'attestation', 'acquéreur'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    propertyStep('Bien'),
    ownerStep('Vendeur'),
    contactStep('Acquéreur'),
    form('Paiement du prix', [
      moneyField('prixTotal', 'Prix total', true),
      moneyField('montantPaye', 'Montant payé', true),
      areaField('datesPaiements', 'Dates et modes de paiement'),
      dateField('datePaiementSolde', 'Date du dernier paiement'),
      areaField('reservesVendeur', 'Réserves du vendeur')
    ])
  ],
  template: {
    title: 'Attestation de paiement du prix',
    sections: [
      partiesSection('Article 1 – Parties'),
      bienSection('Bien vendu'),
      {
        heading: 'Article 2 – Prix et paiements',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Prix total', value: '{{values.prixTotal | money}}' },
              { label: 'Montant payé', value: '{{values.montantPaye | money}}' },
              { label: 'Date du dernier paiement', value: '{{values.datePaiementSolde | date}}' }
            ]
          },
          para('Dates et modes de paiement : {{values.datesPaiements}}', { showIf: filled('values.datesPaiements') })
        ]
      },
      {
        heading: 'Article 3 – Déclaration de quittance',
        blocks: [
          para(
            'Le vendeur reconnaît avoir reçu de l’acquéreur la somme de {{values.montantPaye | money}} au titre du prix de {{values.prixTotal | money}}, et lui en donne quittance à hauteur de cette somme.'
          )
        ]
      },
      {
        heading: 'Article 4 – Réserves',
        blocks: [
          para('Réserves du vendeur : {{values.reservesVendeur}}', { showIf: filled('values.reservesVendeur') }),
          para('Le vendeur ne formule aucune réserve.', { showIf: empty('values.reservesVendeur') }),
          para('Cette attestation complète l’acte notarié et ne le remplace pas.'),
          ...dating('datePaiementSolde')
        ]
      }
    ],
    signatures: [sellerSignature, buyerSignature],
    closing: contractClosing
  }
});

const saleLettreIntention = sale({
  key: 'sale-lettre-intention',
  label: 'Lettre d’intention d’achat',
  description:
    'Lettre non engageante exprimant l’intérêt d’un acquéreur ou d’un investisseur pour un bien, avant toute offre ferme.',
  keywords: ['lettre d’intention', 'LOI', 'intérêt', 'investisseur', 'achat', 'non engageante'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    propertyStep('Bien visé'),
    contactStep('Auteur de la lettre'),
    form('Lettre d’intention', [
      moneyField('prixIndicatif', 'Prix indicatif'),
      numberField('delaiReponse', 'Délai de réponse demandé (jours)'),
      multiField('conditionsPrealables', 'Conditions préalables', CONDITIONS),
      areaField('calendrier', 'Calendrier envisagé'),
      { key: 'exclusivite', label: 'Demande d’exclusivité de négociation', type: 'checkbox' },
      numberField('dureeExclusivite', 'Durée d’exclusivité (jours)', false, {
        showIf: { field: 'exclusivite', equals: true }
      }),
      dateField('dateLettre', 'Date de la lettre', true, true)
    ])
  ],
  template: {
    title: 'Lettre d’intention d’achat',
    sections: [
      {
        heading: 'Expéditeur',
        blocks: [
          {
            type: 'keyValue',
            rows: [...personRows('Auteur', 'contact'), { label: 'Agence', value: '{{agency.name}}' }]
          }
        ]
      },
      {
        blocks: [
          ...dating('dateLettre'),
          {
            type: 'paragraph',
            bold: true,
            text: 'Objet : lettre d’intention d’achat du bien {{property.title | default:désigné ci-dessous}}'
          },
          { type: 'paragraph', text: 'Madame, Monsieur,' },
          para(
            'Je me permets de vous faire part de mon intérêt pour le bien situé {{property.address | default:à l’adresse indiquée par l’agence}}, et vous adresse la présente lettre d’intention, qui précède toute offre ferme.'
          )
        ]
      },
      bienSection('Description du bien'),
      {
        heading: 'Prix indicatif, conditions et calendrier',
        blocks: [
          para('Prix indicatif envisagé : {{values.prixIndicatif | money}}.', {
            showIf: filled('values.prixIndicatif')
          }),
          para('Conditions préalables : {{values.conditionsPrealables | list}}.', {
            showIf: filled('values.conditionsPrealables')
          }),
          para('Calendrier envisagé : {{values.calendrier}}', { showIf: filled('values.calendrier') }),
          para('Je vous remercie de me répondre dans un délai de {{values.delaiReponse}} jours.', {
            showIf: filled('values.delaiReponse')
          }),
          para(
            'Je sollicite une exclusivité de négociation de {{values.dureeExclusivite}} jours pendant laquelle le bien ne serait pas proposé à un autre acquéreur.',
            { showIf: { all: [filled('values.exclusivite'), filled('values.dureeExclusivite')] } }
          )
        ]
      },
      {
        heading: 'Confidentialité et caractère non engageant',
        blocks: [
          para(
            'Les informations échangées à l’occasion de ce projet sont confidentielles. La présente lettre n’emporte aucune obligation d’acheter ni de vendre : seule une offre ou un compromis signé engagera les parties.'
          ),
          para('Dans l’attente de votre réponse, je vous prie d’agréer, Madame, Monsieur, mes salutations distinguées.')
        ]
      }
    ],
    signatures: [{ role: 'L’auteur', name: '{{contact.fullName | default:}}' }],
    closing: LEGAL_MENTION
  }
});

const saleOrdreVirement = sale({
  key: 'sale-ordre-virement',
  label: 'Ordre de virement (prix de vente)',
  description: 'Instruction de virement du prix, des frais ou des fonds séquestrés vers le bénéficiaire désigné.',
  keywords: ['ordre de virement', 'instruction', 'fonds', 'paiement du prix', 'virement', 'bénéficiaire'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    contactStep('Donneur d’ordre'),
    ownerStep('Bénéficiaire', false),
    propertyStep('Bien concerné', false),
    form('Virement', [
      moneyField('montant', 'Montant à virer', true),
      selectField(
        'objet',
        'Objet du virement',
        ['Solde du prix', 'Acompte', 'Frais d’acte', 'Commission', 'Restitution'],
        true,
        true
      ),
      textField('beneficiaireNom', 'Nom du bénéficiaire', true, { prefill: 'owner.fullName' }),
      textField('banque', 'Banque du bénéficiaire', true),
      textField('iban', 'IBAN / RIB du bénéficiaire', true, {
        helpText: 'Coordonnées bancaires du bénéficiaire uniquement ; ne saisissez jamais de code d’accès bancaire.'
      }),
      dateField('dateExecution', 'Date d’exécution souhaitée', false),
      textField('reference', 'Référence'),
      dateField('dateOrdre', 'Date de l’ordre', true, true)
    ])
  ],
  template: {
    title: 'Ordre de virement',
    subtitle: '{{values.objet}}',
    sections: [
      {
        heading: 'Article 1 – Donneur d’ordre',
        blocks: [
          {
            type: 'keyValue',
            rows: [...personRows('Donneur d’ordre', 'contact'), { label: 'Agence', value: '{{agency.name}}' }]
          }
        ]
      },
      {
        heading: 'Article 2 – Bénéficiaire et coordonnées',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Bénéficiaire', value: '{{values.beneficiaireNom}}' },
              { label: 'Banque', value: '{{values.banque}}' },
              { label: 'IBAN / RIB', value: '{{values.iban}}' }
            ]
          }
        ]
      },
      {
        heading: 'Article 3 – Montant et objet',
        blocks: [
          para(
            'Je vous prie de bien vouloir virer la somme de {{values.montant | money}} au titre de : {{values.objet}}.',
            {
              bold: true
            }
          ),
          {
            type: 'keyValue',
            rows: [
              { label: 'Bien concerné', value: '{{property.title}}', showIf: filled('property.title') },
              { label: 'Adresse du bien', value: '{{property.address}}', showIf: filled('property.address') },
              { label: 'Référence', value: '{{values.reference}}', showIf: filled('values.reference') }
            ]
          }
        ]
      },
      {
        heading: 'Article 4 – Date et signature',
        blocks: [
          para('Date d’exécution souhaitée : {{values.dateExecution | date}}.', {
            showIf: filled('values.dateExecution')
          }),
          ...dating('dateOrdre')
        ]
      }
    ],
    signatures: [{ role: 'Le donneur d’ordre', name: '{{contact.fullName | default:}}' }, agencySignature],
    closing: `Ordre établi sur instruction écrite du donneur d’ordre. ${LEGAL_MENTION}`
  }
});

export const venteDefinitions: DocumentDefinition[] = [
  // P1
  saleAvantContratReservation,
  saleCompromis,
  saleDecompteCommission,
  saleOffreAchat,
  salePromesseUnilaterale,
  salePvRemiseCles,
  saleRecuAcompte,
  saleReservationVefa,
  // P2
  saleAttestationVente,
  saleAvenant,
  saleContreOffre,
  saleConventionSequestre,
  saleFicheAcquereur,
  saleFicheVendeur,
  saleLeveeOption,
  // P3
  saleAttestationPaiementPrix,
  saleLettreIntention,
  saleOrdreVirement
];
