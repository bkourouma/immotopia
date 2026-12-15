import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityStepDef,
  FieldDef
} from '../types';

/**
 * Définitions de la catégorie « gestion » : mandats, comptes rendus et documents de relation avec
 * les propriétaires et les mandants. Aucun taux, montant ni durée n’est écrit en dur : tout vient des
 * champs saisis. Droit de référence : Côte d’Ivoire / OHADA, formulé de façon générique.
 *
 * Le moteur n’affiche que la VALEUR choisie d’un select : la valeur de chaque option est donc son
 * libellé français.
 */

const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const MODEL_MENTION = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';

const DURATIONS = ['3 mois', '6 mois', '12 mois', '24 mois', 'Durée indéterminée'];

// ---------------------------------------------------------------------------
// Étapes et champs communs
// ---------------------------------------------------------------------------

const entityStep = (
  entity: EntityStepDef['entity'],
  label: string,
  required: boolean,
  dependsOn?: string
): EntityStepDef => ({ kind: 'entity', key: entity, entity, label, required, ...(dependsOn ? { dependsOn } : {}) });

const dateSignatureField: FieldDef = {
  key: 'dateSignature',
  label: 'Date de signature',
  type: 'date',
  required: true,
  prefill: 'today'
};
const lieuSignatureField: FieldDef = {
  key: 'lieuSignature',
  label: 'Lieu de signature',
  type: 'text',
  prefill: 'agency.city'
};

// ---------------------------------------------------------------------------
// Blocs de gabarit communs
// ---------------------------------------------------------------------------

type Row = { label: string; value: string; showIf?: EngineCondition };

const filledRow = (label: string, path: string): Row => ({
  label,
  value: `{{${path}}}`,
  showIf: { path, filled: true }
});

const AGENCY_ROWS: Row[] = [
  { label: 'Dénomination', value: '{{agency.name}}' },
  filledRow('Raison sociale', 'agency.legalName'),
  filledRow('Adresse', 'agency.address'),
  filledRow('Téléphone', 'agency.phone'),
  filledRow('E-mail', 'agency.email'),
  filledRow('RCCM', 'agency.rccm'),
  filledRow('N° de contribuable', 'agency.taxId')
];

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
  { label: 'Surface', value: '{{property.surface}} m²', showIf: { path: 'property.surface', filled: true } }
];

const para = (text: string, extra: Partial<Extract<EngineBlock, { type: 'paragraph' }>> = {}): EngineBlock => ({
  type: 'paragraph',
  align: 'justify',
  text,
  ...extra
});

const rows = (list: Row[]): EngineBlock => ({ type: 'keyValue', rows: list });

/** Section numérotée de paragraphes. */
const article = (heading: string, ...texts: string[]): EngineSection => ({
  heading,
  blocks: texts.map(text => para(text))
});

/** Parties : le principal (mandant, client…) puis l’agence, avec un interlocuteur facultatif. */
const partiesSection = (heading: string, principalLabel: string, root: string, userLabel?: string): EngineSection => ({
  heading,
  blocks: [
    para(principalLabel, { bold: true, align: 'left' }),
    rows(personRows(root)),
    para('Le mandataire (l’agence)', { bold: true, align: 'left' }),
    rows([
      ...AGENCY_ROWS,
      ...(userLabel
        ? [
            {
              label: userLabel,
              value: '{{user.fullName}}',
              showIf: { path: 'user.id', filled: true }
            } as Row
          ]
        : [])
    ])
  ]
});

const propertySection = (heading: string, intro?: string): EngineSection => ({
  heading,
  blocks: [...(intro ? [para(intro)] : []), rows(PROPERTY_ROWS)]
});

const lawSection = (heading: string): EngineSection =>
  article(
    heading,
    'Le présent document est soumis au droit applicable en Côte d’Ivoire et, le cas échéant, aux actes uniformes de l’OHADA. Les parties s’efforcent de régler à l’amiable tout différend ; à défaut, il est porté devant les juridictions compétentes.'
  );

const dataSection = (heading: string): EngineSection =>
  article(
    heading,
    'Les données personnelles recueillies sont traitées par l’agence pour l’exécution du présent document et ses obligations légales, conformément à la réglementation en vigueur sur la protection des données personnelles. Chaque partie dispose d’un droit d’accès et de rectification sur les données qui la concernent.'
  );

/** Mention de fin des documents juridiques signés. */
const SIGNED_CLOSING = `Fait en deux exemplaires originaux, à {{values.lieuSignature | default:__________}}, le {{values.dateSignature | date}}. Précédé de la mention « Lu et approuvé ». ${MODEL_MENTION}`;

const mandatSignatures = (principalRole: string, root: string): EngineSignature[] => [
  { role: principalRole, name: `{{${root}.fullName}}` },
  { role: 'Le mandataire (agence)', name: '{{agency.name}}' }
];

// ===========================================================================
// P1
// ===========================================================================

const bonVisite: EngineDefinition = {
  key: 'mgmt-bon-visite',
  categoryKey: 'gestion',
  label: 'Bon de visite',
  description:
    'Atteste qu’un prospect a visité un bien présenté par l’agence, à faire signer par le visiteur pour protéger la commission de l’agence.',
  keywords: ['bon de visite', 'visite', 'prospect', 'visiteur', 'non-contournement', 'commission', 'agence'],
  requiredPermission: 'PROPERTIES_VISITS_SCHEDULE',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('property', 'Bien visité', true),
    entityStep('contact', 'Visiteur', true),
    entityStep('user', 'Agent accompagnateur (facultatif)', false),
    {
      kind: 'form',
      key: 'visite',
      label: 'Visite',
      fields: [
        { key: 'dateVisite', label: 'Date de la visite', type: 'date', required: true, prefill: 'today' },
        { key: 'heureVisite', label: 'Heure de la visite', type: 'text', placeholder: 'Ex. 10 h 30' },
        {
          key: 'prixPresente',
          label: 'Prix présenté',
          type: 'money',
          helpText: 'Prix annoncé au visiteur le jour de la visite.'
        },
        {
          key: 'commissionRappel',
          label: 'Commission applicable',
          type: 'text',
          placeholder: 'Taux ou montant convenu avec le propriétaire'
        },
        {
          key: 'engagement',
          label: 'Engagement du visiteur',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Passer par l’agence pour toute transaction',
            'Ne pas contourner l’agence',
            'Confidentialité des coordonnées'
          ])
        },
        {
          key: 'interet',
          label: 'Niveau d’intérêt',
          type: 'select',
          options: options(['Fort', 'Moyen', 'Faible', 'Aucun'])
        },
        { key: 'observations', label: 'Observations', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Bon de visite',
    subtitle: 'N° {{number}}',
    sections: [
      { heading: 'Identité du visiteur', blocks: [rows(personRows('contact'))] },
      {
        heading: 'Bien visité et date',
        blocks: [
          rows(PROPERTY_ROWS),
          rows([
            { label: 'Date de la visite', value: '{{values.dateVisite | date}}' },
            filledRow('Heure', 'values.heureVisite'),
            { label: 'Agence', value: '{{agency.name}}' },
            { label: 'Agent accompagnateur', value: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } }
          ])
        ]
      },
      {
        heading: 'Présentation du prix',
        showIf: {
          any: [
            { path: 'values.prixPresente', filled: true },
            { path: 'values.commissionRappel', filled: true }
          ]
        },
        blocks: [
          rows([
            {
              label: 'Prix présenté',
              value: '{{values.prixPresente | money}}',
              showIf: { path: 'values.prixPresente', filled: true }
            },
            filledRow('Commission applicable', 'values.commissionRappel')
          ])
        ]
      },
      {
        heading: 'Engagement de non-contournement',
        blocks: [
          para(
            'Le visiteur reconnaît avoir visité, par l’intermédiaire de l’agence {{agency.name}}, le bien désigné ci-dessus et en avoir reçu la présentation. Il déclare que cette visite est à l’origine de sa connaissance du bien.'
          ),
          para('Il s’engage à : {{values.engagement | list}}.', {
            showIf: { path: 'values.engagement', filled: true }
          }),
          para(
            'En conséquence, toute transaction portant sur ce bien, directe ou indirecte, conclue avec le propriétaire ou un tiers par suite de cette visite, doit intervenir avec le concours de l’agence, qui conserve son droit à rémunération conformément au mandat qu’elle détient.'
          )
        ]
      },
      {
        heading: 'Appréciation de la visite',
        showIf: {
          any: [
            { path: 'values.interet', filled: true },
            { path: 'values.observations', filled: true }
          ]
        },
        blocks: [
          rows([filledRow('Niveau d’intérêt', 'values.interet')]),
          para('{{values.observations}}', { showIf: { path: 'values.observations', filled: true } })
        ]
      }
    ],
    signatures: [
      { role: 'Le visiteur', name: '{{contact.fullName}}' },
      { role: 'Pour l’agence', name: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } },
      { role: 'Pour l’agence', name: '{{agency.name}}', showIf: { path: 'user.id', filled: false } }
    ],
    closing: `Fait en deux exemplaires, le {{values.dateVisite | date}}. ${MODEL_MENTION}`
  }
};

const crg: EngineDefinition = {
  key: 'mgmt-crg',
  categoryKey: 'gestion',
  label: 'Compte rendu de gestion (CRG)',
  description:
    'État périodique remis au propriétaire : encaissements, dépenses, honoraires, solde à reverser, impayés, travaux et perspectives, pour un bien ou un portefeuille.',
  keywords: ['crg', 'compte rendu de gestion', 'compte rendu', 'gestion', 'propriétaire', 'reversement', 'période'],
  requiredPermission: 'OWNER_STATEMENTS_VIEW',
  viewPermission: 'OWNER_STATEMENTS_VIEW',
  voidPermission: 'OWNER_STATEMENTS_EDIT',
  steps: [
    entityStep('owner', 'Propriétaire', true),
    entityStep('property', 'Bien (facultatif)', false),
    entityStep('lease', 'Bail (facultatif)', false, 'property'),
    {
      kind: 'form',
      key: 'periode',
      label: 'Période',
      fields: [
        { key: 'periodeDebut', label: 'Début de période', type: 'date', required: true },
        { key: 'periodeFin', label: 'Fin de période', type: 'date', required: true },
        {
          key: 'periodicite',
          label: 'Périodicité',
          type: 'select',
          options: options(['Mensuelle', 'Trimestrielle', 'Semestrielle', 'Annuelle'])
        }
      ]
    },
    {
      kind: 'form',
      key: 'chiffres',
      label: 'Chiffres et commentaires',
      fields: [
        { key: 'loyersEncaisses', label: 'Recettes encaissées (loyers et charges)', type: 'money' },
        { key: 'depensesPayees', label: 'Dépenses payées pour le bien', type: 'money' },
        { key: 'honorairesAgence', label: 'Honoraires de l’agence', type: 'money' },
        { key: 'soldeReverse', label: 'Solde reversé au propriétaire', type: 'money' },
        { key: 'inclureImpayes', label: 'Détailler les impayés', type: 'checkbox', default: true },
        {
          key: 'detailImpayes',
          label: 'Détail des impayés et contentieux',
          type: 'textarea',
          showIf: { field: 'inclureImpayes', equals: true }
        },
        { key: 'inclureTravaux', label: 'Détailler les travaux', type: 'checkbox', default: true },
        {
          key: 'detailTravaux',
          label: 'Détail des travaux',
          type: 'textarea',
          showIf: { field: 'inclureTravaux', equals: true }
        },
        { key: 'commentaires', label: 'Commentaires du gestionnaire', type: 'textarea' },
        {
          key: 'perspectives',
          label: 'Perspectives (relocation, révision, travaux)',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Révision du loyer',
            'Relocation prévue',
            'Travaux à prévoir',
            'Suivi d’impayé',
            'Renouvellement de bail',
            'Projet de vente'
          ])
        }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Compte rendu de gestion',
    subtitle: 'Période du {{values.periodeDebut | date}} au {{values.periodeFin | date}}',
    sections: [
      {
        heading: 'Identification du mandat et de la période',
        blocks: [
          rows([
            { label: 'Propriétaire', value: '{{owner.fullName}}' },
            filledRow('Bien', 'property.title'),
            filledRow('Adresse du bien', 'property.address'),
            filledRow('Bail', 'lease.number'),
            filledRow('Locataire', 'lease.renterName'),
            { label: 'Période', value: 'du {{values.periodeDebut | date}} au {{values.periodeFin | date}}' },
            filledRow('Périodicité', 'values.periodicite'),
            { label: 'Établi par', value: '{{agency.name}}' }
          ])
        ]
      },
      {
        heading: 'Synthèse chiffrée',
        blocks: [
          {
            type: 'table',
            columns: ['Poste', 'Montant'],
            rows: [
              ['Recettes encaissées', '{{values.loyersEncaisses | money | default:à compléter}}'],
              ['Dépenses payées', '{{values.depensesPayees | money | default:à compléter}}'],
              ['Honoraires de l’agence', '{{values.honorairesAgence | money | default:à compléter}}'],
              ['Solde reversé au propriétaire', '{{values.soldeReverse | money | default:à compléter}}']
            ]
          },
          para(
            'Le solde correspond aux recettes encaissées, diminuées des dépenses payées pour le compte du propriétaire et des honoraires de l’agence, conformément au mandat de gestion.'
          )
        ]
      },
      {
        heading: 'Impayés et contentieux',
        showIf: { path: 'values.inclureImpayes', equals: true },
        blocks: [para('{{values.detailImpayes | default:Aucun impayé ni contentieux signalé sur la période.}}')]
      },
      {
        heading: 'Travaux',
        showIf: { path: 'values.inclureTravaux', equals: true },
        blocks: [para('{{values.detailTravaux | default:Aucun travaux à signaler sur la période.}}')]
      },
      {
        heading: 'Observations et perspectives',
        showIf: {
          any: [
            { path: 'values.commentaires', filled: true },
            { path: 'values.perspectives', filled: true }
          ]
        },
        blocks: [
          para('{{values.commentaires}}', { showIf: { path: 'values.commentaires', filled: true } }),
          para('Perspectives : {{values.perspectives | list}}.', {
            showIf: { path: 'values.perspectives', filled: true }
          })
        ]
      }
    ],
    signatures: [{ role: 'Le mandataire (agence)', name: '{{agency.name}}' }],
    closing: 'Compte rendu établi le {{today | date}} par {{agency.name}} à l’attention de {{owner.fullName}}.'
  }
};

const mandatGestionLocative: EngineDefinition = {
  key: 'mgmt-mandat-gestion-locative',
  categoryKey: 'gestion',
  label: 'Mandat de gestion locative',
  description:
    'Contrat par lequel le propriétaire confie à l’agence la gestion de son bien loué : loyers, charges, entretien, états des lieux, reversements et comptes rendus.',
  keywords: [
    'mandat de gestion',
    'gestion locative',
    'gérance',
    'propriétaire',
    'mandant',
    'honoraires',
    'reversement'
  ],
  requiredPermission: 'OWNER_STATEMENTS_EDIT',
  viewPermission: 'OWNER_STATEMENTS_VIEW',
  steps: [
    entityStep('owner', 'Mandant (propriétaire)', true),
    entityStep('property', 'Bien géré', true),
    entityStep('user', 'Gestionnaire (facultatif)', false),
    {
      kind: 'form',
      key: 'mandat',
      label: 'Conditions du mandat',
      fields: [
        { key: 'dateDebut', label: 'Date de début', type: 'date', required: true },
        { key: 'duree', label: 'Durée', type: 'select', required: true, options: options(DURATIONS) },
        { key: 'tauxHonoraires', label: 'Honoraires de gestion (%)', type: 'number', required: true },
        {
          key: 'baseHonoraires',
          label: 'Base des honoraires',
          type: 'select',
          options: options([
            'Pourcentage des loyers encaissés',
            'Pourcentage des loyers quittancés',
            'Forfait mensuel',
            'Mixte'
          ])
        },
        {
          key: 'missions',
          label: 'Missions confiées',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options([
            'Encaissement des loyers et charges',
            'Émission des quittances',
            'Relances et impayés',
            'États des lieux',
            'Petits travaux et entretien',
            'Suivi des assurances',
            'Rédaction et renouvellement des baux',
            'Recherche de locataire',
            'Comptabilité propriétaire'
          ])
        },
        { key: 'plafondTravaux', label: 'Plafond de travaux sans accord (montant)', type: 'money' },
        {
          key: 'periodiciteReversement',
          label: 'Périodicité de reversement',
          type: 'select',
          required: true,
          options: options(['Mensuelle', 'Trimestrielle', 'Semestrielle'])
        },
        { key: 'compteReversement', label: 'Compte de reversement', type: 'text' },
        { key: 'fraisMiseEnLocation', label: 'Honoraires de mise en location', type: 'money' },
        { key: 'garantieLoyers', label: 'Garantie loyers impayés', type: 'checkbox' },
        { key: 'preavis', label: 'Préavis de résiliation (jours)', type: 'number', default: 90 },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mandat de gestion locative',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Article 1 — Parties', 'Le mandant (propriétaire)', 'owner', 'Gestionnaire désigné'),
      propertySection(
        'Article 2 — Bien et biens associés',
        'Le mandant confie au mandataire la gestion du bien désigné ci-après, ainsi que de ses dépendances et accessoires (parkings, caves, annexes) le cas échéant :'
      ),
      {
        heading: 'Article 3 — Missions et limites de pouvoir',
        blocks: [
          para('Le mandant confie au mandataire les missions suivantes : {{values.missions | list}}.'),
          para(
            'Le mandataire agit au nom et pour le compte du mandant, dans la limite des pouvoirs définis au présent mandat. Toute décision qui excède ces pouvoirs requiert l’accord préalable et écrit du mandant.'
          )
        ]
      },
      {
        heading: 'Article 4 — Honoraires et frais',
        blocks: [
          rows([
            { label: 'Honoraires de gestion', value: '{{values.tauxHonoraires}} %' },
            filledRow('Base de calcul', 'values.baseHonoraires'),
            {
              label: 'Honoraires de mise en location',
              value: '{{values.fraisMiseEnLocation | money}}',
              showIf: { path: 'values.fraisMiseEnLocation', filled: true }
            },
            {
              label: 'Garantie des loyers impayés',
              value: 'Souscrite',
              showIf: { path: 'values.garantieLoyers', equals: true }
            }
          ]),
          para(
            'Les honoraires du mandataire sont prélevés sur les sommes encaissées pour le compte du mandant. Aucun autre frais n’est dû sans accord préalable et écrit du mandant.'
          )
        ]
      },
      {
        heading: 'Article 5 — Encaissement et reversement',
        blocks: [
          para(
            'Le mandataire encaisse les loyers et charges pour le compte du mandant et lui reverse les sommes perçues, déduction faite de ses honoraires et des dépenses engagées pour le bien.'
          ),
          rows([
            { label: 'Périodicité de reversement', value: '{{values.periodiciteReversement}}' },
            filledRow('Compte de reversement', 'values.compteReversement')
          ])
        ]
      },
      article(
        'Article 6 — Compte de tiers séparé',
        'Les fonds encaissés pour le compte du mandant sont portés sur un compte de tiers distinct des fonds propres du mandataire et ne peuvent être employés à d’autres fins que l’exécution du mandat.'
      ),
      {
        heading: 'Article 7 — Travaux et plafond',
        blocks: [
          para(
            'Le mandataire peut faire exécuter, sans accord préalable du mandant, les travaux d’entretien et de réparation dans la limite de {{values.plafondTravaux | money}}. Au-delà de ce plafond, l’accord préalable du mandant est requis, sauf urgence pour la sécurité des personnes et des biens.',
            { showIf: { path: 'values.plafondTravaux', filled: true } }
          ),
          para(
            'Aucun plafond n’a été fixé : tous travaux nécessitent l’accord préalable du mandant, sauf urgence pour la sécurité des personnes et des biens.',
            { showIf: { path: 'values.plafondTravaux', filled: false } }
          )
        ]
      },
      article(
        'Article 8 — Compte rendu de gestion',
        'Le mandataire rend compte de sa gestion au mandant à la périodicité de reversement convenue, par un compte rendu détaillant les recettes, les dépenses, les honoraires et le solde reversé. Il tient à sa disposition les justificatifs.'
      ),
      {
        heading: 'Article 9 — Durée et résiliation',
        blocks: [
          rows([
            { label: 'Date de début', value: '{{values.dateDebut | date}}' },
            { label: 'Durée', value: '{{values.duree}}' }
          ]),
          para(
            'Chaque partie peut mettre fin au mandat par notification écrite, moyennant un préavis de {{values.preavis}} jours.',
            { showIf: { path: 'values.preavis', filled: true } }
          ),
          para('Chaque partie peut mettre fin au mandat par notification écrite, dans le respect du préavis convenu.', {
            showIf: { path: 'values.preavis', filled: false }
          }),
          para(
            'À la fin du mandat, le mandataire rend les comptes, reverse le solde et restitue au mandant les documents et clés qui lui ont été confiés.'
          )
        ]
      },
      article(
        'Article 10 — Responsabilité et assurance',
        'Le mandataire répond de l’exécution de sa mission dans les conditions du droit commun du mandat. Le mandant déclare disposer d’une assurance couvrant le bien ; le mandataire déclare être couvert pour sa responsabilité professionnelle.'
      ),
      dataSection('Article 11 — Données personnelles'),
      lawSection('Article 12 — Droit applicable')
    ],
    signatures: mandatSignatures('Le mandant', 'owner'),
    closing: SIGNED_CLOSING
  }
};

const mandatLocation: EngineDefinition = {
  key: 'mgmt-mandat-location',
  categoryKey: 'gestion',
  label: 'Mandat de location (mise en location)',
  description:
    'Le propriétaire charge l’agence de trouver un locataire et de rédiger le bail, sans gestion courante : loyer souhaité, honoraires, prestations, durée et exclusivité.',
  keywords: ['mandat de location', 'mise en location', 'bail', 'recherche de locataire', 'propriétaire', 'honoraires'],
  requiredPermission: 'RENTAL_LEASES_CREATE',
  viewPermission: 'RENTAL_LEASES_VIEW',
  voidPermission: 'RENTAL_LEASES_EDIT',
  steps: [
    entityStep('owner', 'Mandant (propriétaire)', true),
    entityStep('property', 'Bien à louer', true),
    {
      kind: 'form',
      key: 'mandat',
      label: 'Conditions du mandat',
      fields: [
        { key: 'loyerSouhaite', label: 'Loyer souhaité', type: 'money', required: true },
        {
          key: 'typeBail',
          label: 'Type de bail',
          type: 'select',
          required: true,
          options: options(['Habitation', 'Meublé', 'Commercial', 'Professionnel', 'Saisonnier'])
        },
        { key: 'honorairesLocation', label: 'Honoraires de mise en location', type: 'money', required: true },
        { key: 'partLocataire', label: 'Part supportée par le locataire (%)', type: 'number' },
        {
          key: 'prestations',
          label: 'Prestations incluses',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Annonce',
            'Visites',
            'Étude du dossier locataire',
            'Rédaction du bail',
            'État des lieux d’entrée',
            'Premier encaissement'
          ])
        },
        { key: 'duree', label: 'Durée du mandat', type: 'select', required: true, options: options(DURATIONS) },
        { key: 'exclusif', label: 'Exclusivité', type: 'checkbox' },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mandat de location',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Article 1 — Parties', 'Le mandant (propriétaire)', 'owner'),
      propertySection(
        'Article 2 — Bien et loyer',
        'Le mandant donne mandat à l’agence de mettre en location le bien suivant :'
      ),
      {
        blocks: [
          rows([
            { label: 'Loyer souhaité', value: '{{values.loyerSouhaite | money}}' },
            { label: 'Type de bail', value: '{{values.typeBail}}' }
          ])
        ]
      },
      {
        heading: 'Article 3 — Missions',
        blocks: [
          para(
            'Le mandataire recherche un locataire pour le bien, à l’exclusion de toute gestion courante, et prépare la conclusion du bail.'
          ),
          para('Les prestations incluses sont : {{values.prestations | list}}.', {
            showIf: { path: 'values.prestations', filled: true }
          }),
          para(
            'Le mandataire ne peut signer le bail au nom du mandant que si celui-ci l’y a expressément autorisé par écrit.'
          )
        ]
      },
      {
        heading: 'Article 4 — Honoraires et répartition',
        blocks: [
          rows([
            { label: 'Honoraires de mise en location', value: '{{values.honorairesLocation | money}}' },
            {
              label: 'Part supportée par le locataire',
              value: '{{values.partLocataire}} %',
              showIf: { path: 'values.partLocataire', filled: true }
            }
          ]),
          para(
            'Les honoraires sont dus au mandataire à la conclusion du bail avec un locataire présenté par lui ; la part qui n’est pas supportée par le locataire est à la charge du mandant.'
          )
        ]
      },
      {
        heading: 'Article 5 — Durée',
        blocks: [rows([{ label: 'Durée du mandat', value: '{{values.duree}}' }])]
      },
      {
        heading: 'Article 6 — Exclusivité',
        blocks: [
          para(
            'Le mandat est exclusif : pendant sa durée, le mandant s’interdit de confier la location du bien à un autre intermédiaire et de la conclure directement sans en informer le mandataire.',
            { showIf: { path: 'values.exclusif', equals: true } }
          ),
          para(
            'Le mandat est non exclusif : le mandant conserve la faculté de louer directement ou par un autre intermédiaire, à charge d’en informer le mandataire.',
            { showIf: { path: 'values.exclusif', notEquals: true } }
          )
        ]
      },
      article(
        'Article 7 — Résiliation',
        'Chaque partie peut mettre fin au mandat par notification écrite, dans le respect de sa durée et sans préjudice des honoraires dus pour un bail conclu avec un locataire présenté par le mandataire avant la fin du mandat.'
      ),
      lawSection('Article 8 — Droit applicable')
    ],
    signatures: mandatSignatures('Le mandant', 'owner'),
    closing: SIGNED_CLOSING
  }
};

/** Champs communs aux deux mandats de vente. */
const venteCommonFields = (): FieldDef[] => [
  { key: 'prixNetVendeur', label: 'Prix net vendeur', type: 'money', required: true },
  { key: 'prixAffiche', label: 'Prix de commercialisation', type: 'money' },
  { key: 'tauxCommission', label: 'Commission (%)', type: 'number', required: true },
  {
    key: 'chargeCommission',
    label: 'Commission à la charge de',
    type: 'select',
    required: true,
    options: options(['Le vendeur', 'L’acquéreur', 'Partagée entre le vendeur et l’acquéreur'])
  },
  { key: 'duree', label: 'Durée', type: 'select', required: true, options: options(DURATIONS) },
  { key: 'dateDebut', label: 'Date de début', type: 'date', required: true }
];

const mandatVenteExclusif: EngineDefinition = {
  key: 'mgmt-mandat-vente-exclusif',
  categoryKey: 'gestion',
  label: 'Mandat de vente exclusif',
  description:
    'Le vendeur confie la vente de son bien à une seule agence pour une durée donnée ; la commission est due si la vente se conclut pendant le mandat.',
  keywords: ['mandat exclusif', 'mandat de vente', 'vente', 'exclusivité', 'vendeur', 'commission', 'négociateur'],
  requiredPermission: 'PROPERTIES_EDIT',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('owner', 'Mandant vendeur', true),
    entityStep('property', 'Bien à vendre', true),
    entityStep('user', 'Négociateur (facultatif)', false),
    {
      kind: 'form',
      key: 'mandat',
      label: 'Conditions du mandat',
      fields: [
        ...venteCommonFields(),
        {
          key: 'diligences',
          label: 'Diligences de l’agence',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options([
            'Reportage photo',
            'Annonces en ligne',
            'Organisation des visites',
            'Panneau sur le bien',
            'Mailing acquéreurs',
            'Compte rendu périodique',
            'Estimation',
            'Constitution du dossier de vente'
          ])
        },
        {
          key: 'frequenceCompteRendu',
          label: 'Fréquence des comptes rendus',
          type: 'select',
          options: options(['Hebdomadaire', 'Tous les 15 jours', 'Mensuelle'])
        },
        { key: 'clauseProtection', label: 'Clause de protection après mandat', type: 'checkbox' },
        {
          key: 'dureeProtection',
          label: 'Durée de la protection (mois)',
          type: 'number',
          showIf: { field: 'clauseProtection', equals: true }
        },
        { key: 'clausePenale', label: 'Clause pénale en cas de vente directe (%)', type: 'number' },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mandat de vente exclusif',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Article 1 — Parties', 'Le mandant (vendeur)', 'owner', 'Négociateur'),
      propertySection(
        'Article 2 — Désignation du bien',
        'Le mandant donne mandat exclusif de vendre le bien suivant :'
      ),
      article(
        'Article 3 — Exclusivité et engagements',
        'Le mandant confie la vente du bien en exclusivité au seul mandataire. Pendant la durée du mandat, il s’interdit de confier la vente à un autre intermédiaire, de publier lui-même une annonce et de vendre directement sans le concours du mandataire.',
        'Il s’engage à transmettre au mandataire toutes les informations et pièces utiles à la vente et à lui adresser tout acquéreur qui se manifesterait.'
      ),
      {
        heading: 'Article 4 — Prix et commission',
        blocks: [
          rows([
            { label: 'Prix net vendeur', value: '{{values.prixNetVendeur | money}}' },
            {
              label: 'Prix de commercialisation',
              value: '{{values.prixAffiche | money}}',
              showIf: { path: 'values.prixAffiche', filled: true }
            },
            { label: 'Commission', value: '{{values.tauxCommission}} %' },
            { label: 'Commission à la charge de', value: '{{values.chargeCommission}}' }
          ]),
          para(
            'La commission est due au mandataire si la vente est conclue pendant la durée du mandat, y compris lorsqu’elle intervient sans son intervention directe.'
          )
        ]
      },
      {
        heading: 'Article 5 — Diligences de l’agence',
        blocks: [
          para('Le mandataire s’engage à mettre en œuvre les diligences suivantes : {{values.diligences | list}}.'),
          para('Il rend compte de ses actions au mandant à la fréquence suivante : {{values.frequenceCompteRendu}}.', {
            showIf: { path: 'values.frequenceCompteRendu', filled: true }
          })
        ]
      },
      {
        heading: 'Article 6 — Durée et renouvellement',
        blocks: [
          rows([
            { label: 'Date de début', value: '{{values.dateDebut | date}}' },
            { label: 'Durée', value: '{{values.duree}}' }
          ]),
          para('Le mandat ne se renouvelle que par accord écrit des parties.')
        ]
      },
      {
        heading: 'Article 7 — Clause pénale et protection',
        blocks: [
          para('Aucune clause pénale ni clause de protection après mandat n’est stipulée.', {
            showIf: {
              all: [
                { path: 'values.clausePenale', filled: false },
                { path: 'values.clauseProtection', notEquals: true }
              ]
            }
          }),
          para(
            'Si le mandant vend le bien directement ou par un autre intermédiaire pendant le mandat, il doit au mandataire une indemnité égale à {{values.clausePenale}} % du prix de vente.',
            { showIf: { path: 'values.clausePenale', filled: true } }
          ),
          para(
            'Pendant {{values.dureeProtection}} mois après la fin du mandat, la commission reste due si le bien est vendu à un acquéreur présenté par le mandataire pendant la durée du mandat.',
            {
              showIf: {
                all: [
                  { path: 'values.clauseProtection', equals: true },
                  { path: 'values.dureeProtection', filled: true }
                ]
              }
            }
          )
        ]
      },
      article(
        'Article 8 — Résiliation',
        'Chaque partie peut mettre fin au mandat avant son terme en cas de manquement de l’autre partie à ses obligations, par notification écrite précisant le manquement invoqué, sans préjudice de la commission due pour une vente conclue avec un acquéreur présenté par le mandataire.'
      ),
      article(
        'Article 9 — Comptes rendus',
        'Le mandataire tient le mandant informé des visites, des offres reçues et de l’avancement de la commercialisation, et lui remet un compte rendu à la fréquence convenue.'
      ),
      lawSection('Article 10 — Droit applicable')
    ],
    signatures: mandatSignatures('Le mandant (vendeur)', 'owner'),
    closing: SIGNED_CLOSING
  }
};

const mandatVenteSimple: EngineDefinition = {
  key: 'mgmt-mandat-vente-simple',
  categoryKey: 'gestion',
  label: 'Mandat de vente simple',
  description:
    'Le vendeur confie la vente à l’agence sans exclusivité : il garde la possibilité de vendre lui-même ou par d’autres agences.',
  keywords: ['mandat simple', 'mandat de vente', 'vente', 'non exclusif', 'vendeur', 'commission', 'agence'],
  requiredPermission: 'PROPERTIES_EDIT',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('owner', 'Mandant vendeur', true),
    entityStep('property', 'Bien à vendre', true),
    entityStep('user', 'Négociateur (facultatif)', false),
    {
      kind: 'form',
      key: 'mandat',
      label: 'Conditions du mandat',
      fields: [
        ...venteCommonFields(),
        {
          key: 'supports',
          label: 'Supports de diffusion autorisés',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Site internet',
            'Portails d’annonces',
            'Réseaux sociaux',
            'Vitrine / panneau',
            'Mailing acquéreurs',
            'Groupes WhatsApp'
          ])
        },
        { key: 'clauseVenteDirecte', label: 'Réserve de vente directe', type: 'checkbox', default: true },
        { key: 'conditionsVisite', label: 'Conditions de visite', type: 'textarea' },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mandat de vente simple',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Article 1 — Parties', 'Le mandant (vendeur)', 'owner', 'Négociateur'),
      propertySection('Article 2 — Désignation du bien', 'Le mandant donne mandat simple de vendre le bien suivant :'),
      {
        heading: 'Article 3 — Prix de vente et net vendeur',
        blocks: [
          rows([
            { label: 'Prix net vendeur', value: '{{values.prixNetVendeur | money}}' },
            {
              label: 'Prix de commercialisation',
              value: '{{values.prixAffiche | money}}',
              showIf: { path: 'values.prixAffiche', filled: true }
            }
          ]),
          para('Le net vendeur est la somme que le mandant entend percevoir, hors commission du mandataire.')
        ]
      },
      {
        heading: 'Article 4 — Commission et débiteur',
        blocks: [
          rows([
            { label: 'Commission', value: '{{values.tauxCommission}} %' },
            { label: 'Commission à la charge de', value: '{{values.chargeCommission}}' }
          ]),
          para(
            'La commission n’est due au mandataire que si la vente est conclue avec un acquéreur qu’il a présenté ou dont il a favorisé la rencontre avec le mandant.'
          )
        ]
      },
      {
        heading: 'Article 5 — Durée et non-exclusivité',
        blocks: [
          rows([
            { label: 'Date de début', value: '{{values.dateDebut | date}}' },
            { label: 'Durée', value: '{{values.duree}}' }
          ]),
          para('Le mandat n’est pas exclusif : le mandant peut confier la vente à d’autres intermédiaires.'),
          para(
            'Le mandant se réserve la faculté de vendre lui-même le bien à un acquéreur qu’il aurait trouvé sans le concours du mandataire ; il en informe alors le mandataire sans délai.',
            { showIf: { path: 'values.clauseVenteDirecte', equals: true } }
          )
        ]
      },
      article(
        'Article 6 — Diligences de l’agence',
        'Le mandataire s’efforce de trouver un acquéreur, de présenter le bien et de transmettre au mandant les offres reçues. Il n’est tenu qu’à une obligation de moyens.'
      ),
      {
        heading: 'Article 7 — Publicité',
        blocks: [
          para('Le mandant autorise la diffusion du bien sur les supports suivants : {{values.supports | list}}.', {
            showIf: { path: 'values.supports', filled: true }
          }),
          para('Les supports de diffusion sont convenus entre les parties.', {
            showIf: { path: 'values.supports', filled: false }
          })
        ]
      },
      {
        heading: 'Article 8 — Visites',
        blocks: [
          para('{{values.conditionsVisite}}', { showIf: { path: 'values.conditionsVisite', filled: true } }),
          para('Les visites sont organisées en accord avec le mandant.', {
            showIf: { path: 'values.conditionsVisite', filled: false }
          })
        ]
      },
      article(
        'Article 9 — Fin du mandat',
        'Chaque partie peut mettre fin au mandat par notification écrite, dans le respect de sa durée, sans préjudice de la commission due pour une vente conclue avec un acquéreur présenté par le mandataire.'
      ),
      lawSection('Article 10 — Droit applicable')
    ],
    signatures: mandatSignatures('Le mandant (vendeur)', 'owner'),
    closing: SIGNED_CLOSING
  }
};

// ===========================================================================
// P2
// ===========================================================================

const MANDATE_TYPES = ['Mandat de gestion', 'Vente simple', 'Vente exclusif', 'Location', 'Recherche'];

const avenantMandat: EngineDefinition = {
  key: 'mgmt-avenant-mandat',
  categoryKey: 'gestion',
  label: 'Avenant de mandat',
  description:
    'Modifie un mandat de gestion, de vente, de location ou de recherche : honoraires, prix, durée, pouvoirs, diffusion ou passage en exclusivité.',
  keywords: ['avenant', 'avenant de mandat', 'modification de mandat', 'mandat', 'honoraires', 'prix', 'durée'],
  requiredPermission: 'PROPERTIES_EDIT',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('owner', 'Mandant', true),
    entityStep('property', 'Bien', true),
    {
      kind: 'form',
      key: 'avenant',
      label: 'Avenant',
      fields: [
        {
          key: 'typeMandat',
          label: 'Mandat modifié',
          type: 'select',
          required: true,
          options: options(MANDATE_TYPES)
        },
        { key: 'dateMandatInitial', label: 'Date du mandat initial', type: 'date', required: true },
        {
          key: 'objet',
          label: 'Objet de l’avenant',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options([
            'Baisse / hausse du prix',
            'Honoraires',
            'Durée',
            'Pouvoirs et plafond de travaux',
            'Diffusion',
            'Compte de reversement',
            'Passage en exclusivité'
          ])
        },
        { key: 'nouvelleValeur', label: 'Nouvelles dispositions', type: 'textarea', required: true },
        { key: 'dateEffet', label: 'Date d’effet', type: 'date', required: true }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Avenant au mandat',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Entre les soussignés', 'Le mandant', 'owner'),
      {
        heading: 'Rappel du mandat',
        blocks: [
          rows([
            { label: 'Mandat modifié', value: '{{values.typeMandat}}' },
            { label: 'Date du mandat initial', value: '{{values.dateMandatInitial | date}}' }
          ]),
          rows(PROPERTY_ROWS)
        ]
      },
      article(
        'Objet',
        'Le présent avenant a pour objet de modifier le mandat désigné ci-dessus sur les points suivants : {{values.objet | list}}.'
      ),
      article('Nouvelles dispositions', '{{values.nouvelleValeur}}'),
      article(
        'Maintien des autres clauses',
        'Toutes les autres clauses et conditions du mandat initial demeurent inchangées et continuent de s’appliquer entre les parties.'
      ),
      article('Date d’effet', 'Le présent avenant prend effet le {{values.dateEffet | date}}.')
    ],
    signatures: mandatSignatures('Le mandant', 'owner'),
    closing: `Fait en deux exemplaires originaux, le {{today | date}}. ${MODEL_MENTION}`
  }
};

const avisValeur: EngineDefinition = {
  key: 'mgmt-avis-valeur',
  categoryKey: 'gestion',
  label: 'Avis de valeur / estimation',
  description:
    'Estimation motivée de la valeur vénale ou locative d’un bien par comparaison avec le marché : méthode, fourchette, facteurs et réserves.',
  keywords: ['avis de valeur', 'estimation', 'expertise', 'valeur vénale', 'valeur locative', 'fourchette de prix'],
  requiredPermission: 'PROPERTIES_VIEW',
  voidPermission: 'PROPERTIES_EDIT',
  steps: [
    entityStep('property', 'Bien estimé', true),
    entityStep('owner', 'Demandeur (facultatif)', false),
    entityStep('user', 'Estimateur (facultatif)', false),
    {
      kind: 'form',
      key: 'estimation',
      label: 'Estimation',
      fields: [
        {
          key: 'typeEstimation',
          label: 'Type d’estimation',
          type: 'select',
          required: true,
          options: options(['Valeur vénale', 'Valeur locative', 'Valeur vénale et valeur locative'])
        },
        {
          key: 'methode',
          label: 'Méthode',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options(['Comparaison de ventes', 'Capitalisation des loyers', 'Coût de remplacement', 'Rendement'])
        },
        { key: 'valeurBasse', label: 'Fourchette basse', type: 'money', required: true },
        { key: 'valeurHaute', label: 'Fourchette haute', type: 'money', required: true },
        { key: 'valeurRetenue', label: 'Valeur retenue', type: 'money' },
        {
          key: 'comparables',
          label: 'Biens de comparaison',
          type: 'textarea',
          helpText: 'Un bien par ligne : adresse ou quartier, surface, prix ou loyer constaté.'
        },
        {
          key: 'facteursPlus',
          label: 'Facteurs valorisants',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Titre foncier sécurisé',
            'Quartier recherché',
            'Bon état',
            'Accès et voirie',
            'Sécurité',
            'Équipements'
          ])
        },
        {
          key: 'facteursMoins',
          label: 'Facteurs pénalisants',
          type: 'multiselect',
          allowOther: true,
          options: options(['Titre fragile', 'Risque d’inondation', 'Vétusté', 'Nuisances', 'Enclave', 'Litige'])
        },
        { key: 'dateValidite', label: 'Validité de l’avis', type: 'date' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Avis de valeur',
    subtitle: '{{values.typeEstimation}}',
    sections: [
      {
        heading: 'Bien et méthode',
        blocks: [
          rows(PROPERTY_ROWS),
          rows([
            { label: 'Demandeur', value: '{{owner.fullName}}', showIf: { path: 'owner.id', filled: true } },
            { label: 'Date de l’avis', value: '{{today | date}}' }
          ]),
          para('Méthode d’estimation retenue : {{values.methode | list}}.')
        ]
      },
      article(
        'Analyse du marché',
        'L’estimation repose sur la connaissance du marché local par l’agence et sur les éléments de comparaison indiqués ci-après. Elle reflète l’état du marché à la date de l’avis.'
      ),
      {
        heading: 'Biens de comparaison',
        showIf: { path: 'values.comparables', filled: true },
        blocks: [para('{{values.comparables}}', { align: 'left' })]
      },
      {
        heading: 'Fourchette de valeur',
        blocks: [
          {
            type: 'table',
            columns: ['Fourchette basse', 'Fourchette haute', 'Valeur retenue'],
            rows: [
              [
                '{{values.valeurBasse | money}}',
                '{{values.valeurHaute | money}}',
                '{{values.valeurRetenue | money | default:non précisée}}'
              ]
            ]
          }
        ]
      },
      {
        heading: 'Facteurs d’appréciation',
        showIf: {
          any: [
            { path: 'values.facteursPlus', filled: true },
            { path: 'values.facteursMoins', filled: true }
          ]
        },
        blocks: [
          para('Facteurs valorisants : {{values.facteursPlus | list}}.', {
            showIf: { path: 'values.facteursPlus', filled: true }
          }),
          para('Facteurs pénalisants : {{values.facteursMoins | list}}.', {
            showIf: { path: 'values.facteursMoins', filled: true }
          })
        ]
      },
      {
        heading: 'Réserves et validité',
        blocks: [
          para(
            'Cet avis de valeur est une estimation indicative établie par l’agence ; il ne constitue pas une expertise au sens juridique et n’engage pas l’agence sur le prix auquel une transaction sera conclue. Il est établi sur la base des informations communiquées et sous réserve de la situation juridique et technique du bien (titre de propriété, état réel, servitudes).'
          ),
          para('Cet avis est valable jusqu’au {{values.dateValidite | date}}.', {
            showIf: { path: 'values.dateValidite', filled: true }
          })
        ]
      }
    ],
    signatures: [
      { role: 'L’estimateur', name: '{{user.fullName}}', showIf: { path: 'user.id', filled: true } },
      { role: 'L’estimateur', name: '{{actor.fullName}}', showIf: { path: 'user.id', filled: false } }
    ],
    closing: 'Avis établi le {{today | date}} par {{agency.name}}.'
  }
};

const ficheHonoraires: EngineDefinition = {
  key: 'mgmt-fiche-honoraires',
  categoryKey: 'gestion',
  label: 'Fiche d’honoraires',
  description:
    'Barème des honoraires de l’agence, à annexer à un mandat ou à remettre à un client : prestations facturées, taux, forfaits et conditions.',
  keywords: ['honoraires', 'barème', 'tarifs', 'commission', 'fiche d’honoraires', 'prestations', 'tva'],
  requiredPermission: 'OWNER_STATEMENTS_VIEW',
  viewPermission: 'OWNER_STATEMENTS_VIEW',
  voidPermission: 'OWNER_STATEMENTS_EDIT',
  steps: [
    entityStep('owner', 'Client (facultatif)', false),
    entityStep('property', 'Bien (facultatif)', false),
    {
      kind: 'form',
      key: 'honoraires',
      label: 'Honoraires',
      fields: [
        {
          key: 'prestation',
          label: 'Prestations facturées',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options([
            'Gestion courante',
            'Mise en location',
            'Transaction de vente',
            'État des lieux',
            'Estimation',
            'Renouvellement de bail',
            'Suivi contentieux',
            'Suivi de travaux'
          ])
        },
        { key: 'tauxGestion', label: 'Taux gestion (%)', type: 'number' },
        { key: 'tauxVente', label: 'Taux vente (%)', type: 'number' },
        { key: 'fraisFixes', label: 'Frais fixes', type: 'money' },
        { key: 'tvaIncluse', label: 'TVA incluse', type: 'checkbox' },
        { key: 'validiteDebut', label: 'Valable à partir du', type: 'date', required: true, prefill: 'today' },
        { key: 'conditions', label: 'Conditions particulières', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Fiche d’honoraires',
    subtitle: '{{agency.name}}',
    sections: [
      {
        heading: 'Client et bien',
        showIf: {
          any: [
            { path: 'owner.id', filled: true },
            { path: 'property.id', filled: true }
          ]
        },
        blocks: [
          rows([
            { label: 'Client', value: '{{owner.fullName}}', showIf: { path: 'owner.id', filled: true } },
            filledRow('Bien', 'property.title'),
            filledRow('Adresse du bien', 'property.address')
          ])
        ]
      },
      {
        heading: 'Prestations',
        blocks: [para('Les prestations facturées par l’agence sont : {{values.prestation | list}}.')]
      },
      {
        heading: 'Taux et forfaits',
        blocks: [
          rows([
            {
              label: 'Honoraires de gestion',
              value: '{{values.tauxGestion}} %',
              showIf: { path: 'values.tauxGestion', filled: true }
            },
            {
              label: 'Honoraires de vente',
              value: '{{values.tauxVente}} %',
              showIf: { path: 'values.tauxVente', filled: true }
            },
            {
              label: 'Frais fixes',
              value: '{{values.fraisFixes | money}}',
              showIf: { path: 'values.fraisFixes', filled: true }
            }
          ])
        ]
      },
      {
        heading: 'TVA',
        blocks: [
          rows([
            { label: 'TVA incluse dans les montants indiqués', value: '{{values.tvaIncluse | default:Non précisé}}' }
          ])
        ]
      },
      {
        heading: 'Conditions de facturation',
        blocks: [
          para(
            'Les honoraires sont facturés selon les modalités prévues au mandat ou à la lettre de mission qui s’y rattache. Toute prestation non listée fait l’objet d’un accord préalable.'
          ),
          para('{{values.conditions}}', { showIf: { path: 'values.conditions', filled: true } })
        ]
      },
      {
        heading: 'Durée de validité',
        blocks: [
          para(
            'Cette fiche est valable à compter du {{values.validiteDebut | date}}, jusqu’à son remplacement par une nouvelle version.'
          )
        ]
      }
    ],
    closing: 'Fiche établie le {{today | date}} par {{agency.name}}.'
  }
};

const mandatRechercheAcquereur: EngineDefinition = {
  key: 'mgmt-mandat-recherche-acquereur',
  categoryKey: 'gestion',
  label: 'Mandat de recherche (acquéreur)',
  description:
    'Un acquéreur charge l’agence de rechercher un bien répondant à ses critères : types de bien, zones, budget, honoraires de recherche et durée.',
  keywords: ['mandat de recherche', 'acquéreur', 'achat', 'recherche de bien', 'chasseur', 'honoraires', 'budget'],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('contact', 'Mandant acquéreur', true),
    entityStep('user', 'Chargé de recherche (facultatif)', false),
    {
      kind: 'form',
      key: 'recherche',
      label: 'Cahier des charges',
      fields: [
        {
          key: 'typeBien',
          label: 'Types de bien recherchés',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options([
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
          ])
        },
        { key: 'zones', label: 'Zones recherchées', type: 'textarea', required: true },
        { key: 'budgetMax', label: 'Budget maximum', type: 'money', required: true },
        { key: 'criteres', label: 'Critères', type: 'textarea' },
        { key: 'tauxCommission', label: 'Honoraires de recherche (%)', type: 'number', required: true },
        { key: 'exclusif', label: 'Exclusivité', type: 'checkbox' },
        { key: 'duree', label: 'Durée', type: 'select', required: true, options: options(DURATIONS) },
        { key: 'acompteHonoraires', label: 'Acompte sur honoraires', type: 'money' },
        {
          key: 'declencheHonoraires',
          label: 'Fait générateur des honoraires',
          type: 'select',
          options: options(['Signature du compromis', 'Signature de l’acte', 'Réservation'])
        },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mandat de recherche (acquéreur)',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Article 1 — Parties', 'Le mandant (acquéreur)', 'contact', 'Chargé de recherche'),
      {
        heading: 'Article 2 — Critères de recherche',
        blocks: [
          para(
            'Le mandant charge le mandataire de rechercher, pour son compte, un bien répondant aux critères suivants.'
          ),
          rows([
            { label: 'Types de bien', value: '{{values.typeBien | list}}' },
            { label: 'Zones recherchées', value: '{{values.zones}}' },
            { label: 'Budget maximum', value: '{{values.budgetMax | money}}' },
            filledRow('Autres critères', 'values.criteres')
          ])
        ]
      },
      article(
        'Article 3 — Obligations de l’agence',
        'Le mandataire recherche des biens correspondant au cahier des charges, les présente au mandant, organise les visites et l’assiste dans la négociation. Il n’est tenu qu’à une obligation de moyens et ne peut conclure aucun engagement au nom du mandant sans son accord écrit.'
      ),
      {
        heading: 'Article 4 — Honoraires et fait générateur',
        blocks: [
          rows([
            { label: 'Honoraires de recherche', value: '{{values.tauxCommission}} %' },
            filledRow('Fait générateur', 'values.declencheHonoraires'),
            {
              label: 'Acompte sur honoraires',
              value: '{{values.acompteHonoraires | money}}',
              showIf: { path: 'values.acompteHonoraires', filled: true }
            }
          ]),
          para(
            'Les honoraires ne sont dus qu’à la survenance du fait générateur indiqué, pour un bien présenté par le mandataire.'
          )
        ]
      },
      {
        heading: 'Article 5 — Durée et exclusivité',
        blocks: [
          rows([{ label: 'Durée du mandat', value: '{{values.duree}}' }]),
          para(
            'Le mandat est exclusif : pendant sa durée, le mandant ne charge aucun autre intermédiaire de la même recherche.',
            {
              showIf: { path: 'values.exclusif', equals: true }
            }
          ),
          para('Le mandat est non exclusif.', { showIf: { path: 'values.exclusif', notEquals: true } })
        ]
      },
      article(
        'Article 6 — Confidentialité',
        'Les parties s’engagent à garder confidentielles les informations échangées, notamment le budget du mandant et les coordonnées des propriétaires des biens présentés.'
      ),
      article(
        'Article 7 — Résiliation',
        'Chaque partie peut mettre fin au mandat par notification écrite. Les honoraires restent dus si le mandant acquiert, après la fin du mandat, un bien que le mandataire lui avait présenté pendant sa durée.'
      ),
      lawSection('Article 8 — Droit applicable')
    ],
    signatures: mandatSignatures('Le mandant (acquéreur)', 'contact'),
    closing: SIGNED_CLOSING
  }
};

const rapportMensuel: EngineDefinition = {
  key: 'mgmt-rapport-mensuel',
  categoryKey: 'gestion',
  label: 'Rapport mensuel de gestion',
  description:
    'Synthèse mensuelle remise au propriétaire : occupation, loyers attendus et encaissés, incidents, actions menées et à venir, recommandations.',
  keywords: ['rapport mensuel', 'rapport de gestion', 'synthèse', 'propriétaire', 'loyers', 'incidents', 'occupation'],
  requiredPermission: 'OWNER_STATEMENTS_VIEW',
  viewPermission: 'OWNER_STATEMENTS_VIEW',
  voidPermission: 'OWNER_STATEMENTS_EDIT',
  steps: [
    entityStep('owner', 'Propriétaire', true),
    entityStep('property', 'Bien (facultatif)', false),
    {
      kind: 'form',
      key: 'rapport',
      label: 'Rapport du mois',
      fields: [
        { key: 'mois', label: 'Mois concerné', type: 'text', required: true, placeholder: 'Ex. Décembre 2026' },
        { key: 'tauxOccupation', label: 'Taux d’occupation (%)', type: 'number' },
        { key: 'loyersAttendus', label: 'Loyers attendus', type: 'money' },
        { key: 'loyersEncaisses', label: 'Loyers encaissés', type: 'money' },
        {
          key: 'incidents',
          label: 'Incidents du mois',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Fuite',
            'Panne électrique',
            'Climatisation',
            'Serrurerie',
            'Impayé',
            'Litige de voisinage',
            'Dégradation',
            'Nuisibles'
          ])
        },
        { key: 'actionsMenees', label: 'Actions menées', type: 'textarea' },
        { key: 'actionsPrevues', label: 'Actions prévues', type: 'textarea' },
        { key: 'recommandations', label: 'Recommandations', type: 'textarea' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Rapport mensuel de gestion',
    subtitle: '{{values.mois}}',
    sections: [
      {
        heading: 'Propriétaire et bien',
        blocks: [
          rows([
            { label: 'Propriétaire', value: '{{owner.fullName}}' },
            filledRow('Bien', 'property.title'),
            filledRow('Adresse', 'property.address'),
            { label: 'Mois concerné', value: '{{values.mois}}' }
          ])
        ]
      },
      {
        heading: 'Synthèse chiffrée',
        blocks: [
          {
            type: 'table',
            columns: ['Indicateur', 'Valeur'],
            rows: [
              ['Taux d’occupation (%)', '{{values.tauxOccupation | default:à compléter}}'],
              ['Loyers attendus', '{{values.loyersAttendus | money | default:à compléter}}'],
              ['Loyers encaissés', '{{values.loyersEncaisses | money | default:à compléter}}']
            ]
          }
        ]
      },
      {
        heading: 'Incidents et interventions',
        blocks: [
          para('Incidents du mois : {{values.incidents | list}}.', {
            showIf: { path: 'values.incidents', filled: true }
          }),
          para('Aucun incident signalé sur la période.', { showIf: { path: 'values.incidents', filled: false } }),
          para('{{values.actionsMenees}}', { showIf: { path: 'values.actionsMenees', filled: true } })
        ]
      },
      {
        heading: 'Actions à venir',
        showIf: { path: 'values.actionsPrevues', filled: true },
        blocks: [para('{{values.actionsPrevues}}')]
      },
      {
        heading: 'Recommandations',
        showIf: { path: 'values.recommandations', filled: true },
        blocks: [para('{{values.recommandations}}')]
      }
    ],
    closing: 'Rapport établi le {{today | date}} par {{agency.name}} à l’attention de {{owner.fullName}}.'
  }
};

const resiliationMandat: EngineDefinition = {
  key: 'mgmt-resiliation-mandat',
  categoryKey: 'gestion',
  label: 'Résiliation de mandat',
  description:
    'Notification de fin d’un mandat par le mandant, par l’agence ou d’un commun accord, avec la restitution des fonds et des documents.',
  keywords: ['résiliation', 'résiliation de mandat', 'fin de mandat', 'mandat', 'préavis', 'restitution', 'solde'],
  requiredPermission: 'PROPERTIES_EDIT',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('owner', 'Mandant', true),
    entityStep('property', 'Bien', true),
    {
      kind: 'form',
      key: 'resiliation',
      label: 'Résiliation',
      fields: [
        {
          key: 'typeMandat',
          label: 'Mandat concerné',
          type: 'select',
          required: true,
          options: options(['Gestion', 'Vente', 'Location', 'Recherche'])
        },
        {
          key: 'initiateur',
          label: 'Initiative',
          type: 'select',
          required: true,
          options: options(['Mandant', 'Agence', 'Accord amiable'])
        },
        {
          key: 'motif',
          label: 'Motif',
          type: 'select',
          required: true,
          allowOther: true,
          options: options([
            'Arrivée du terme',
            'Vente du bien',
            'Reprise par le propriétaire',
            'Insatisfaction',
            'Manquement du mandataire',
            'Accord amiable',
            'Décès du mandant'
          ])
        },
        { key: 'dateReception', label: 'Date de notification', type: 'date', required: true, prefill: 'today' },
        { key: 'dateFinEffective', label: 'Date de fin effective', type: 'date', required: true },
        { key: 'preavisJours', label: 'Préavis (jours)', type: 'number', default: 30 },
        {
          key: 'restitutionDocuments',
          label: 'Documents à restituer',
          type: 'multiselect',
          allowOther: true,
          options: options(['Baux', 'États des lieux', 'Clés', 'Dossier locataire', 'Relevés et justificatifs'])
        },
        { key: 'soldeDu', label: 'Solde à régler', type: 'money' }
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Résiliation de mandat',
    subtitle: 'Notification du {{values.dateReception | date}}',
    sections: [
      partiesSection('Parties', 'Le mandant', 'owner'),
      {
        heading: 'Référence du mandat',
        blocks: [rows([{ label: 'Mandat concerné', value: '{{values.typeMandat}}' }, ...PROPERTY_ROWS])]
      },
      {
        heading: 'Motif et date d’effet',
        blocks: [
          rows([
            { label: 'Initiative', value: '{{values.initiateur}}' },
            { label: 'Motif', value: '{{values.motif}}' },
            { label: 'Date de notification', value: '{{values.dateReception | date}}' },
            {
              label: 'Préavis',
              value: '{{values.preavisJours}} jours',
              showIf: { path: 'values.preavisJours', filled: true }
            },
            { label: 'Fin effective du mandat', value: '{{values.dateFinEffective | date}}' }
          ]),
          para(
            'Le mandat désigné ci-dessus prend fin à la date indiquée. Jusqu’à cette date, le mandataire poursuit l’exécution de sa mission dans le cadre du mandat.'
          )
        ]
      },
      {
        heading: 'Restitution des fonds et des documents',
        blocks: [
          para('Le mandataire restitue au mandant, à la fin du mandat : {{values.restitutionDocuments | list}}.', {
            showIf: { path: 'values.restitutionDocuments', filled: true }
          }),
          para('Solde à régler entre les parties : {{values.soldeDu | money}}.', {
            showIf: { path: 'values.soldeDu', filled: true }
          }),
          para(
            'Les fonds détenus pour le compte du mandant sont reversés après règlement des sommes dues au mandataire au titre du mandat.'
          )
        ]
      },
      {
        heading: 'Transfert des baux',
        showIf: { path: 'values.typeMandat', equals: 'Gestion' },
        blocks: [
          para(
            'Les baux en cours sont repris par le mandant ou par le nouveau mandataire qu’il désigne ; le mandataire informe les locataires du changement d’interlocuteur et du nouveau lieu de paiement des loyers.'
          )
        ]
      },
      article(
        'Dernier compte rendu',
        'Le mandataire remet au mandant un dernier compte rendu de sa mission arrêté à la date de fin effective du mandat.'
      )
    ],
    signatures: mandatSignatures('Le mandant', 'owner'),
    closing: `Fait en deux exemplaires, le {{values.dateReception | date}}. ${MODEL_MENTION}`
  }
};

// ===========================================================================
// P3
// ===========================================================================

const lettreMission: EngineDefinition = {
  key: 'mgmt-lettre-mission',
  categoryKey: 'gestion',
  label: 'Lettre de mission',
  description:
    'Cadre une mission ponctuelle confiée à l’agence : estimation, audit de patrimoine, recherche, suivi de chantier ou conseil, avec livrables et rémunération.',
  keywords: ['lettre de mission', 'mission', 'audit', 'conseil', 'estimation', 'suivi de chantier', 'rémunération'],
  requiredPermission: 'PROPERTIES_EDIT',
  viewPermission: 'PROPERTIES_VIEW',
  steps: [
    entityStep('owner', 'Client', true),
    entityStep('property', 'Bien concerné (facultatif)', false),
    entityStep('user', 'Responsable (facultatif)', false),
    {
      kind: 'form',
      key: 'mission',
      label: 'Mission',
      fields: [
        {
          key: 'natureMission',
          label: 'Nature de la mission',
          type: 'select',
          required: true,
          allowOther: true,
          options: options([
            'Estimation',
            'Audit de patrimoine',
            'Recherche de bien',
            'Suivi de chantier',
            'Conseil',
            'Gestion ponctuelle'
          ])
        },
        { key: 'descriptif', label: 'Descriptif', type: 'textarea', required: true },
        {
          key: 'livrables',
          label: 'Livrables',
          type: 'multiselect',
          allowOther: true,
          options: options(['Rapport écrit', 'Présentation', 'Avis de valeur', 'Tableau de suivi'])
        },
        { key: 'remuneration', label: 'Rémunération', type: 'money', required: true },
        {
          key: 'modeFacturation',
          label: 'Mode de facturation',
          type: 'select',
          options: options(['Forfait', 'Taux horaire', 'Au succès'])
        },
        { key: 'dateDebut', label: 'Début', type: 'date', required: true },
        { key: 'dateFin', label: 'Fin prévue', type: 'date' },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Lettre de mission',
    subtitle: '{{values.natureMission}}',
    sections: [
      partiesSection('Parties', 'Le client', 'owner', 'Responsable de la mission'),
      {
        heading: 'Objet et périmètre',
        blocks: [
          para('Le client confie à l’agence la mission suivante : {{values.natureMission}}.'),
          para('{{values.descriptif}}'),
          rows(PROPERTY_ROWS)
        ]
      },
      {
        heading: 'Livrables',
        showIf: { path: 'values.livrables', filled: true },
        blocks: [para('L’agence remet au client : {{values.livrables | list}}.')]
      },
      {
        heading: 'Rémunération et délais',
        blocks: [
          rows([
            { label: 'Rémunération', value: '{{values.remuneration | money}}' },
            filledRow('Mode de facturation', 'values.modeFacturation'),
            { label: 'Début de la mission', value: '{{values.dateDebut | date}}' },
            {
              label: 'Fin prévue',
              value: '{{values.dateFin | date}}',
              showIf: { path: 'values.dateFin', filled: true }
            }
          ])
        ]
      },
      article(
        'Confidentialité',
        'L’agence s’engage à garder confidentielles les informations qui lui sont communiquées dans le cadre de la mission et à ne les utiliser que pour son exécution.'
      ),
      article(
        'Résiliation',
        'Chaque partie peut mettre fin à la mission par notification écrite ; les travaux déjà accomplis restent dus au prorata de leur avancement.'
      ),
      lawSection('Droit applicable')
    ],
    signatures: mandatSignatures('Le client', 'owner'),
    closing: SIGNED_CLOSING
  }
};

const mandatRechercheLocataire: EngineDefinition = {
  key: 'mgmt-mandat-recherche-locataire',
  categoryKey: 'gestion',
  label: 'Mandat de recherche (locataire)',
  description:
    'Un candidat locataire charge l’agence de chercher un logement ou un local conforme à son cahier des charges : type, zones, loyer maximum, critères et honoraires.',
  keywords: [
    'mandat de recherche',
    'locataire',
    'recherche de logement',
    'location',
    'cahier des charges',
    'honoraires'
  ],
  requiredPermission: 'CRM_DEALS_CREATE',
  viewPermission: 'CRM_DEALS_VIEW',
  voidPermission: 'CRM_DEALS_EDIT',
  steps: [
    entityStep('contact', 'Mandant locataire', true),
    entityStep('user', 'Chargé de recherche (facultatif)', false),
    {
      kind: 'form',
      key: 'recherche',
      label: 'Cahier des charges',
      fields: [
        {
          key: 'typeBien',
          label: 'Type recherché',
          type: 'multiselect',
          required: true,
          allowOther: true,
          options: options([
            'Studio',
            'F2',
            'F3',
            'F4 et plus',
            'Villa',
            'Logement meublé',
            'Bureau',
            'Boutique',
            'Entrepôt'
          ])
        },
        { key: 'zones', label: 'Zones', type: 'textarea', required: true },
        { key: 'loyerMax', label: 'Loyer maximum', type: 'money', required: true },
        { key: 'dateEmmenagement', label: 'Date d’emménagement souhaitée', type: 'date' },
        {
          key: 'criteres',
          label: 'Critères',
          type: 'multiselect',
          allowOther: true,
          options: options([
            'Parking',
            'Groupe électrogène',
            'Climatisation',
            'Gardiennage',
            'Proximité école',
            'Proximité transports',
            'Jardin',
            'Forage / eau continue'
          ])
        },
        { key: 'honoraires', label: 'Honoraires de recherche', type: 'money', required: true },
        {
          key: 'fraisPayablesA',
          label: 'Honoraires payables',
          type: 'select',
          options: options(['À la signature du bail', 'À la signature du mandat', 'À la première visite'])
        },
        { key: 'duree', label: 'Durée du mandat', type: 'select', options: options(DURATIONS) },
        dateSignatureField,
        lieuSignatureField
      ]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mandat de recherche (locataire)',
    subtitle: 'N° {{number}}',
    sections: [
      partiesSection('Article 1 — Parties', 'Le mandant (locataire)', 'contact', 'Chargé de recherche'),
      {
        heading: 'Article 2 — Cahier des charges',
        blocks: [
          rows([
            { label: 'Type recherché', value: '{{values.typeBien | list}}' },
            { label: 'Zones', value: '{{values.zones}}' },
            { label: 'Loyer maximum', value: '{{values.loyerMax | money}}' },
            {
              label: 'Emménagement souhaité',
              value: '{{values.dateEmmenagement | date}}',
              showIf: { path: 'values.dateEmmenagement', filled: true }
            },
            {
              label: 'Critères',
              value: '{{values.criteres | list}}',
              showIf: { path: 'values.criteres', filled: true }
            }
          ])
        ]
      },
      article(
        'Article 3 — Obligations de l’agence',
        'Le mandataire recherche des logements ou locaux conformes au cahier des charges, organise les visites et assiste le mandant dans la conclusion du bail. Il n’est tenu qu’à une obligation de moyens.'
      ),
      {
        heading: 'Article 4 — Honoraires',
        blocks: [
          rows([
            { label: 'Honoraires de recherche', value: '{{values.honoraires | money}}' },
            filledRow('Payables', 'values.fraisPayablesA')
          ])
        ]
      },
      {
        heading: 'Article 5 — Durée',
        blocks: [
          para('Durée du mandat : {{values.duree}}.', { showIf: { path: 'values.duree', filled: true } }),
          para('La durée du mandat est celle convenue entre les parties.', {
            showIf: { path: 'values.duree', filled: false }
          })
        ]
      },
      article(
        'Article 6 — Résiliation',
        'Chaque partie peut mettre fin au mandat par notification écrite, sans préjudice des honoraires dus si le mandant loue, après la fin du mandat, un bien que le mandataire lui avait présenté pendant sa durée.'
      ),
      lawSection('Article 7 — Droit applicable')
    ],
    signatures: mandatSignatures('Le mandant (locataire)', 'contact'),
    closing: SIGNED_CLOSING
  }
};

export const gestionDefinitions: DocumentDefinition[] = [
  // P1
  mandatGestionLocative,
  mandatLocation,
  mandatVenteExclusif,
  mandatVenteSimple,
  crg,
  bonVisite,
  // P2
  avenantMandat,
  avisValeur,
  ficheHonoraires,
  mandatRechercheAcquereur,
  rapportMensuel,
  resiliationMandat,
  // P3
  lettreMission,
  mandatRechercheLocataire
];
