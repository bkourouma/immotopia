import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityKind,
  FieldDef,
  FieldType,
  StepDef
} from '../types';

/**
 * Définitions de la catégorie « financier ».
 *
 * Limite du moteur : ni lignes répétées ni calcul. Les documents à lignes (facture, avoir, journal de
 * caisse, relevé, échéancier…) utilisent une zone de texte « une ligne par … » imprimée telle quelle, et
 * leurs totaux (HT, TVA, TTC, solde) sont SAISIS par l'utilisateur.
 */

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : pour que le document
 * imprimé soit lisible, la valeur de chaque option de cette catégorie est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const DEVISES = ['Franc CFA (XOF)', 'Franc guinéen (GNF)', 'Euro', 'Dollar US'];
const TAUX_TVA = ['Exonéré (0 %)', 'Taux réduit 9 %', 'Taux normal 18 %'];
const MODES_PAIEMENT = [
  'Espèces',
  'Chèque',
  'Virement bancaire',
  'Mobile money (Orange, MTN, Moov, Wave)',
  'Carte bancaire',
  'Prélèvement',
  'Compensation'
];
const TVA_HELP =
  'Taux à vérifier auprès de l’administration fiscale ; le montant de TVA est saisi, il n’est pas calculé.';
const FISCAL_CLOSING =
  'Document établi à partir des informations saisies — à vérifier avec votre conseil fiscal avant usage.';
const SOBER_CLOSING = 'Document établi le {{today | date}}.';
const LINES_HELP =
  'Une ligne par élément : désignation ; quantité ; prix unitaire ; montant. Les totaux se saisissent ci-dessous.';

// ---------------------------------------------------------------------------
// Fabriques de champs et d'étapes
// ---------------------------------------------------------------------------

const field = (type: FieldType, key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type,
  ...extra
});

const entity = (kind: EntityKind, label: string, required: boolean, dependsOn?: string): StepDef => ({
  kind: 'entity',
  key: kind,
  entity: kind,
  label,
  required,
  ...(dependsOn ? { dependsOn } : {})
});

const form = (key: string, label: string, fields: FieldDef[]): StepDef => ({ kind: 'form', key, label, fields });

const deviseField = (): FieldDef =>
  field('select', 'devise', 'Devise', {
    required: true,
    default: DEVISES[0],
    options: options(DEVISES)
  });

const tvaField = (key = 'tauxTva'): FieldDef =>
  field('select', key, 'Taux de TVA', {
    required: true,
    default: TAUX_TVA[0],
    options: options(TAUX_TVA),
    allowOther: true,
    helpText: TVA_HELP
  });

const modeField = (key: string, label: string, required: boolean): FieldDef =>
  field('select', key, label, { required, options: options(MODES_PAIEMENT) });

// ---------------------------------------------------------------------------
// Fabriques de blocs de gabarit
// ---------------------------------------------------------------------------

type KeyValueRow = Extract<EngineBlock, { type: 'keyValue' }>['rows'][number];

const filled = (path: string): EngineCondition => ({ path, filled: true });

const row = (label: string, path: string, filter?: string): KeyValueRow => ({
  label,
  value: `{{${path}${filter ? ` | ${filter}` : ''}}}`,
  showIf: filled(path)
});
/** Devise saisie : masquée dès qu'un bail fixe la devise (le filtre `money` imprime déjà celle du bail). */
const deviseRow = (): KeyValueRow => ({
  label: 'Devise',
  value: '{{values.devise}}',
  showIf: { path: 'lease.currency', filled: false }
});
const dateRow = (label: string, path: string) => row(label, path, 'date');
const moneyRow = (label: string, path: string) => row(label, path, 'money');

const para = (text: string, showIf?: EngineCondition, bold = false): EngineBlock => ({
  type: 'paragraph',
  text,
  align: 'justify',
  ...(bold ? { bold: true } : {}),
  ...(showIf ? { showIf } : {})
});

const section = (heading: string, blocks: EngineBlock[], showIf?: EngineCondition): EngineSection => ({
  heading,
  ...(showIf ? { showIf } : {}),
  blocks
});

const kvSection = (heading: string, rows: KeyValueRow[], showIf?: EngineCondition): EngineSection =>
  section(heading, [{ type: 'keyValue', rows }], showIf);

/** Section de texte libre (zone de texte) : absente si le champ est vide. */
const textSection = (heading: string, path: string): EngineSection =>
  section(heading, [para(`{{${path}}}`)], filled(path));

const issuerSection = (heading = 'Émetteur'): EngineSection =>
  kvSection(heading, [
    row('Agence', 'agency.name'),
    row('Raison sociale', 'agency.legalName'),
    row('Adresse', 'agency.address'),
    row('Téléphone', 'agency.phone'),
    row('E-mail', 'agency.email'),
    row('RCCM', 'agency.rccm'),
    row('N° de contribuable', 'agency.taxId')
  ]);

const personSection = (heading: string, root: string, nameKey = 'fullName', optional = false): EngineSection =>
  kvSection(
    heading,
    [
      row('Nom', `${root}.${nameKey}`),
      row('Téléphone', `${root}.phone`),
      row('E-mail', `${root}.email`),
      row('Adresse', `${root}.address`)
    ],
    optional ? filled(`${root}.id`) : undefined
  );

const propertySection = (heading = 'Bien concerné'): EngineSection =>
  kvSection(
    heading,
    [row('Désignation', 'property.title'), row('Référence', 'property.reference'), row('Adresse', 'property.address')],
    filled('property.id')
  );

/**
 * Droits internes par type (table de correspondance). Le droit de génération `requiredPermission` reste
 * celui du module d'origine ; `viewPermission` (historique, téléchargement) en est le droit de lecture ;
 * `voidPermission` (annulation, VOID) est TOUJOURS un droit d'écriture, jamais un droit de lecture seule.
 *
 *   requiredPermission            viewPermission                voidPermission
 *   FINANCE_DOCUMENTS_CREATE      identique (écriture)          identique
 *   RENTAL_PAYMENTS_CREATE        identique (écriture)          identique
 *   RENTAL_INSTALLMENTS_GENERATE  identique (écriture)          identique
 *   RENTAL_PAYMENTS_VIEW          RENTAL_PAYMENTS_VIEW          RENTAL_DOCUMENTS_EDIT
 *   OWNER_STATEMENTS_VIEW         OWNER_STATEMENTS_VIEW         OWNER_STATEMENTS_EDIT
 *   FINANCE_ACCOUNTS_READ         FINANCE_ACCOUNTS_READ         FINANCE_DOCUMENTS_CREATE
 *   FINANCE_REPORTS_READ          FINANCE_REPORTS_READ          FINANCE_DOCUMENTS_CREATE
 */
const VOID_PERMISSION_BY_REQUIRED: Record<string, string> = {
  FINANCE_DOCUMENTS_CREATE: 'FINANCE_DOCUMENTS_CREATE',
  RENTAL_PAYMENTS_CREATE: 'RENTAL_PAYMENTS_CREATE',
  RENTAL_INSTALLMENTS_GENERATE: 'RENTAL_INSTALLMENTS_GENERATE',
  RENTAL_PAYMENTS_VIEW: 'RENTAL_DOCUMENTS_EDIT',
  OWNER_STATEMENTS_VIEW: 'OWNER_STATEMENTS_EDIT',
  FINANCE_ACCOUNTS_READ: 'FINANCE_DOCUMENTS_CREATE',
  FINANCE_REPORTS_READ: 'FINANCE_DOCUMENTS_CREATE'
};

const permissionsFor = (required: string): { viewPermission: string; voidPermission: string } => {
  const voidPermission = VOID_PERMISSION_BY_REQUIRED[required];
  if (!voidPermission) throw new Error(`Droit d'annulation non défini pour ${required}.`);
  return { viewPermission: required, voidPermission };
};

const agencySignature: EngineSignature = { role: 'L’agence', name: '{{agency.name}}' };

const financierEngine = (def: Omit<EngineDefinition, 'categoryKey' | 'source' | 'formats'>): EngineDefinition => ({
  ...def,
  categoryKey: 'financier',
  source: 'engine',
  formats: ['pdf', 'docx']
});

// ---------------------------------------------------------------------------
// P1
// ---------------------------------------------------------------------------

const MOTIFS_AVOIR = [
  'Erreur de facturation',
  'Remise accordée',
  'Annulation de prestation',
  'Retour ou résiliation',
  'Trop-perçu',
  'Geste commercial'
];
const TRAITEMENTS_AVOIR = ['Imputation sur facture future', 'Remboursement', 'Compensation d’une dette'];

const finAvoir = financierEngine({
  key: 'fin-avoir',
  label: 'Avoir / note de crédit',
  description:
    'Annule ou corrige tout ou partie d’une facture émise : référence de la facture d’origine, motif, montants et traitement de l’avoir.',
  keywords: [
    'avoir',
    'note de crédit',
    'note de credit',
    'remboursement',
    'annulation',
    'facture annulée',
    'correction'
  ],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Client', true),
    form('avoir', 'Avoir', [
      field('text', 'factureOrigine', 'Numéro de la facture d’origine', { required: true }),
      field('date', 'dateFactureOrigine', 'Date de la facture d’origine'),
      field('date', 'dateAvoir', 'Date de l’avoir', { required: true, prefill: 'today' }),
      field('select', 'motif', 'Motif', { required: true, options: options(MOTIFS_AVOIR), allowOther: true }),
      field('textarea', 'motifPrecision', 'Précisions sur le motif'),
      deviseField(),
      field('money', 'montantHT', 'Montant HT'),
      tvaField(),
      field('money', 'montantTva', 'Montant de la TVA'),
      field('money', 'montantAvoir', 'Montant TTC de l’avoir', { required: true }),
      field('select', 'traitement', 'Traitement', {
        required: true,
        default: TRAITEMENTS_AVOIR[0],
        options: options(TRAITEMENTS_AVOIR)
      })
    ])
  ],
  template: {
    title: 'Avoir',
    subtitle: 'Avoir du {{values.dateAvoir | date}}',
    sections: [
      issuerSection(),
      personSection('Client', 'contact'),
      kvSection('Facture d’origine', [
        row('Facture n°', 'values.factureOrigine'),
        dateRow('Date de la facture', 'values.dateFactureOrigine')
      ]),
      section('Motif', [
        para('Le présent avoir est établi pour le motif suivant : {{values.motif}}.'),
        para('{{values.motifPrecision}}', filled('values.motifPrecision'))
      ]),
      kvSection('Montants', [
        deviseRow(),
        moneyRow('Montant HT', 'values.montantHT'),
        row('Taux de TVA', 'values.tauxTva'),
        moneyRow('Montant de la TVA', 'values.montantTva'),
        moneyRow('Montant TTC de l’avoir', 'values.montantAvoir')
      ]),
      section('Traitement', [
        para('L’avoir est imputé sur une prochaine facture du client.', {
          path: 'values.traitement',
          equals: TRAITEMENTS_AVOIR[0]
        }),
        para('Le montant de l’avoir est remboursé au client.', {
          path: 'values.traitement',
          equals: TRAITEMENTS_AVOIR[1]
        }),
        para('Le montant de l’avoir est compensé avec une somme due par le client.', {
          path: 'values.traitement',
          equals: TRAITEMENTS_AVOIR[2]
        })
      ])
    ],
    signatures: [agencySignature, { role: 'Le client (pour accord)', name: '{{contact.fullName}}' }],
    closing: FISCAL_CLOSING
  }
});

const POSTES_DEPENSES = [
  'Travaux et réparations',
  'Taxes foncières',
  'Assurance',
  'Charges de copropriété',
  'Frais d’agence',
  'Eau et électricité',
  'Gardiennage'
];

const finDecompteGestion = financierEngine({
  key: 'fin-decompte-gestion',
  label: 'Décompte de gestion',
  description:
    'Récapitulatif des encaissements, dépenses et commissions d’un mandat de gestion sur une période, avec le net à reverser au propriétaire.',
  keywords: [
    'décompte',
    'decompte',
    'gestion',
    'mandat',
    'compte rendu de gérance',
    'compte rendu de gerance',
    'propriétaire',
    'proprietaire',
    'commission'
  ],
  requiredPermission: 'OWNER_STATEMENTS_VIEW',
  ...permissionsFor('OWNER_STATEMENTS_VIEW'),
  steps: [
    entity('owner', 'Propriétaire mandant', true),
    entity('property', 'Bien (facultatif)', false),
    form('decompte', 'Décompte', [
      field('date', 'debut', 'Début de période', { required: true }),
      field('date', 'fin', 'Fin de période', { required: true }),
      field('number', 'commissionTaux', 'Taux de commission de gestion (%)'),
      field('money', 'soldeReporte', 'Solde reporté'),
      field('money', 'totalEncaissements', 'Total des encaissements', { required: true }),
      field('textarea', 'detailEncaissements', 'Détail des encaissements', {
        helpText: 'Une ligne par encaissement : date ; locataire ou bien ; montant.'
      }),
      field('multiselect', 'postesDepenses', 'Postes de dépenses à inclure', {
        options: options(POSTES_DEPENSES),
        allowOther: true
      }),
      field('money', 'totalDepenses', 'Total des dépenses'),
      field('textarea', 'detailDepenses', 'Détail des dépenses', {
        helpText: 'Une ligne par dépense : date ; poste ; montant.'
      }),
      field('money', 'montantCommission', 'Montant de la commission de gestion'),
      field('money', 'netAReverser', 'Net à reverser', { required: true }),
      field('checkbox', 'inclureImpayes', 'Faire apparaître les impayés', { default: true }),
      field('money', 'montantImpayes', 'Montant des impayés', { showIf: { field: 'inclureImpayes', equals: true } }),
      field('textarea', 'detailImpayes', 'Détail des impayés', {
        showIf: { field: 'inclureImpayes', equals: true }
      })
    ])
  ],
  template: {
    title: 'Décompte de gestion',
    subtitle: 'Période du {{values.debut | date}} au {{values.fin | date}}',
    sections: [
      issuerSection('Agence gestionnaire'),
      personSection('Propriétaire mandant', 'owner'),
      propertySection(),
      kvSection('Période et mandat', [
        dateRow('Début de période', 'values.debut'),
        dateRow('Fin de période', 'values.fin'),
        row('Taux de commission de gestion (%)', 'values.commissionTaux'),
        moneyRow('Solde reporté', 'values.soldeReporte')
      ]),
      section('Encaissements', [
        { type: 'keyValue', rows: [moneyRow('Total des encaissements', 'values.totalEncaissements')] },
        para('{{values.detailEncaissements}}', filled('values.detailEncaissements'))
      ]),
      section(
        'Dépenses',
        [
          para('Postes concernés : {{values.postesDepenses | list}}.', filled('values.postesDepenses')),
          { type: 'keyValue', rows: [moneyRow('Total des dépenses', 'values.totalDepenses')] },
          para('{{values.detailDepenses}}', filled('values.detailDepenses'))
        ],
        { any: [filled('values.totalDepenses'), filled('values.detailDepenses'), filled('values.postesDepenses')] }
      ),
      kvSection('Commission', [moneyRow('Commission de gestion', 'values.montantCommission')]),
      kvSection('Net à reverser', [moneyRow('Net à reverser au propriétaire', 'values.netAReverser')]),
      section(
        'Impayés',
        [
          { type: 'keyValue', rows: [moneyRow('Montant des impayés', 'values.montantImpayes')] },
          para('{{values.detailImpayes}}', filled('values.detailImpayes'))
        ],
        {
          all: [
            { path: 'values.inclureImpayes', equals: true },
            { any: [filled('values.montantImpayes'), filled('values.detailImpayes')] }
          ]
        }
      )
    ],
    signatures: [agencySignature, { role: 'Le propriétaire (pour accord)', name: '{{owner.fullName}}' }],
    closing: SOBER_CLOSING
  }
});

const POSTES_CHARGES = [
  'Eau',
  'Électricité commune',
  'Ordures',
  'Gardiennage',
  'Entretien des parties communes',
  'Ascenseur',
  'Espaces verts',
  'Taxe d’enlèvement des ordures'
];
const SENS_SOLDE_CHARGES = ['Solde dû par le locataire', 'Trop-perçu à restituer au locataire', 'Solde nul'];

const finDecompteRegularisationCharges = financierEngine({
  key: 'fin-decompte-regularisation-charges',
  label: 'Décompte de régularisation de charges locatives',
  description:
    'Décompte annuel entre les provisions versées et les charges réelles du locataire, avec le solde à régler ou à restituer.',
  keywords: [
    'régularisation',
    'regularisation',
    'charges locatives',
    'provisions',
    'décompte',
    'decompte',
    'solde de charges',
    'locataire'
  ],
  requiredPermission: 'RENTAL_PAYMENTS_VIEW',
  ...permissionsFor('RENTAL_PAYMENTS_VIEW'),
  steps: [
    entity('lease', 'Bail', true),
    entity('tenantClient', 'Locataire', true),
    form('regularisation', 'Régularisation', [
      field('date', 'debut', 'Début de période', { required: true }),
      field('date', 'fin', 'Fin de période', { required: true }),
      field('money', 'provisionsVersees', 'Provisions versées', { required: true }),
      field('money', 'chargesReelles', 'Charges réelles', { required: true }),
      field('multiselect', 'postes', 'Postes de charges', {
        required: true,
        options: options(POSTES_CHARGES),
        allowOther: true
      }),
      field('textarea', 'detailPostes', 'Détail par poste', { helpText: 'Une ligne par poste : poste ; montant.' }),
      field('select', 'sensSolde', 'Nature du solde', {
        required: true,
        default: SENS_SOLDE_CHARGES[0],
        options: options(SENS_SOLDE_CHARGES)
      }),
      field('money', 'solde', 'Montant du solde', { required: true }),
      field('date', 'delaiPaiement', 'Délai de règlement'),
      field('textarea', 'justificatifs', 'Justificatifs joints')
    ])
  ],
  template: {
    title: 'Décompte de régularisation de charges locatives',
    subtitle: 'Bail n° {{lease.number | default:non précisé}}',
    sections: [
      issuerSection('Agence'),
      personSection('Locataire', 'tenantClient'),
      kvSection('Bail', [
        row('Bail n°', 'lease.number'),
        dateRow('Début du bail', 'lease.startDate'),
        dateRow('Fin du bail', 'lease.endDate')
      ]),
      kvSection('Période', [dateRow('Du', 'values.debut'), dateRow('Au', 'values.fin')]),
      section('Charges par poste', [
        para('Postes de charges pris en compte : {{values.postes | list}}.'),
        para('{{values.detailPostes}}', filled('values.detailPostes'))
      ]),
      kvSection('Provisions et charges', [
        moneyRow('Provisions versées', 'values.provisionsVersees'),
        moneyRow('Charges réelles', 'values.chargesReelles')
      ]),
      kvSection('Solde', [row('Nature du solde', 'values.sensSolde'), moneyRow('Montant du solde', 'values.solde')]),
      section(
        'Règlement',
        [para('Le règlement du solde est attendu au plus tard le {{values.delaiPaiement | date}}.')],
        filled('values.delaiPaiement')
      ),
      textSection('Justificatifs', 'values.justificatifs')
    ],
    signatures: [agencySignature, { role: 'Le locataire', name: '{{tenantClient.fullName}}' }],
    closing: SOBER_CLOSING
  }
});

const PERIODICITES = ['Hebdomadaire', 'Mensuelle', 'Trimestrielle'];

const finEcheancier = financierEngine({
  key: 'fin-echeancier',
  label: 'Échéancier de paiement',
  description:
    'Plan de règlement échelonné d’une dette : montant à apurer, nombre et périodicité des échéances, calendrier et clause de déchéance du terme.',
  keywords: [
    'échéancier',
    'echeancier',
    'plan de paiement',
    'étalement',
    'etalement',
    'apurement',
    'dette',
    'arriérés',
    'arrieres'
  ],
  requiredPermission: 'RENTAL_INSTALLMENTS_GENERATE',
  ...permissionsFor('RENTAL_INSTALLMENTS_GENERATE'),
  steps: [
    entity('contact', 'Débiteur', true),
    entity('lease', 'Bail concerné (facultatif)', false),
    form('echeancier', 'Échéancier', [
      field('date', 'dateEcheancier', 'Date de l’échéancier', { required: true, prefill: 'today' }),
      field('text', 'objetDette', 'Origine de la dette', { placeholder: 'Loyers impayés de…' }),
      field('money', 'montantTotal', 'Montant total à apurer', { required: true }),
      field('money', 'interets', 'Intérêts ou pénalités'),
      field('number', 'nombreEcheances', 'Nombre d’échéances', { required: true }),
      field('date', 'premiereEcheance', 'Première échéance', { required: true }),
      field('select', 'periodicite', 'Périodicité', {
        required: true,
        default: PERIODICITES[1],
        options: options(PERIODICITES)
      }),
      field('money', 'montantEcheance', 'Montant de chaque échéance', { required: true }),
      field('textarea', 'detailEcheances', 'Tableau des échéances', {
        helpText: 'Une échéance par ligne : n° ; date ; montant.'
      }),
      modeField('modeReglement', 'Mode de règlement', false),
      field('checkbox', 'clauseDecheance', 'Clause de déchéance du terme', { default: true })
    ])
  ],
  template: {
    title: 'Échéancier de paiement',
    subtitle: 'Échéancier établi le {{values.dateEcheancier | date}}',
    sections: [
      issuerSection('Créancier'),
      personSection('Débiteur', 'contact'),
      kvSection(
        'Bail concerné',
        [row('Bail n°', 'lease.number'), row('Locataire', 'lease.renterName')],
        filled('lease.id')
      ),
      kvSection('Dette', [
        row('Origine de la dette', 'values.objetDette'),
        moneyRow('Montant total à apurer', 'values.montantTotal'),
        moneyRow('Intérêts ou pénalités', 'values.interets')
      ]),
      kvSection('Plan de règlement', [
        row('Nombre d’échéances', 'values.nombreEcheances'),
        row('Périodicité', 'values.periodicite'),
        dateRow('Première échéance', 'values.premiereEcheance'),
        moneyRow('Montant de chaque échéance', 'values.montantEcheance'),
        row('Mode de règlement', 'values.modeReglement')
      ]),
      textSection('Tableau des échéances', 'values.detailEcheances'),
      section(
        'Clause de déchéance du terme',
        [
          para(
            'Le non-paiement d’une seule échéance à sa date rend immédiatement exigible la totalité des sommes restant dues, sans autre formalité qu’une mise en demeure restée sans effet.'
          )
        ],
        { path: 'values.clauseDecheance', filled: true }
      )
    ],
    signatures: [
      { role: 'Le débiteur (bon pour accord)', name: '{{contact.fullName}}' },
      { role: 'Le créancier', name: '{{agency.name}}' }
    ],
    closing: SOBER_CLOSING
  }
});

const PERIMETRES = ['Toute l’agence', 'Un propriétaire', 'Une copropriété', 'Un immeuble'];
const TRANCHES_AGE = ['0 à 30 jours', '31 à 60 jours', '61 à 90 jours', 'Plus de 90 jours'];

const finEtatImpayes = financierEngine({
  key: 'fin-etat-impayes',
  label: 'État des impayés',
  description:
    'Liste des sommes dues avec l’ancienneté de chaque créance, totaux par tranche d’ancienneté et actions menées.',
  keywords: ['impayés', 'impayes', 'arriérés', 'arrieres', 'balance âgée', 'balance agee', 'recouvrement', 'créances'],
  requiredPermission: 'RENTAL_PAYMENTS_VIEW',
  ...permissionsFor('RENTAL_PAYMENTS_VIEW'),
  steps: [
    entity('owner', 'Propriétaire (filtre, facultatif)', false),
    entity('syndicate', 'Copropriété (filtre, facultatif)', false),
    form('impayes', 'État des impayés', [
      field('date', 'dateArrete', 'Date d’arrêté', { required: true, prefill: 'today' }),
      field('select', 'perimetre', 'Périmètre', {
        required: true,
        default: PERIMETRES[0],
        options: options(PERIMETRES)
      }),
      field('money', 'seuilMinimum', 'Montant minimum'),
      field('multiselect', 'tranchesAge', 'Tranches d’ancienneté', {
        options: options(TRANCHES_AGE),
        default: TRANCHES_AGE
      }),
      field('checkbox', 'inclureContentieux', 'Inclure les dossiers en contentieux', { default: true }),
      field('textarea', 'detailImpayes', 'Impayés', {
        required: true,
        helpText: 'Une ligne par créance : débiteur ; lot ou bien ; montant ; ancienneté.'
      }),
      field('money', 'totalImpayes', 'Total des impayés', { required: true }),
      field('textarea', 'totauxTranches', 'Totaux par tranche', {
        helpText: 'Une ligne par tranche : tranche ; montant.'
      }),
      field('textarea', 'actionsMenees', 'Actions menées')
    ])
  ],
  template: {
    title: 'État des impayés',
    sections: [
      issuerSection('Agence'),
      kvSection('Périmètre', [
        dateRow('Date d’arrêté', 'values.dateArrete'),
        row('Périmètre', 'values.perimetre'),
        moneyRow('Montant minimum retenu', 'values.seuilMinimum'),
        row('Tranches d’ancienneté', 'values.tranchesAge')
      ]),
      personSection('Propriétaire concerné', 'owner', 'fullName', true),
      kvSection(
        'Copropriété concernée',
        [row('Nom', 'syndicate.name'), row('Adresse', 'syndicate.address')],
        filled('syndicate.id')
      ),
      section('Débiteurs, lots, montants et ancienneté', [
        para('{{values.detailImpayes}}'),
        para('Les dossiers en contentieux sont inclus dans cet état.', {
          path: 'values.inclureContentieux',
          filled: true
        })
      ]),
      kvSection('Totaux', [moneyRow('Total des impayés', 'values.totalImpayes')]),
      textSection('Totaux par tranche d’ancienneté', 'values.totauxTranches'),
      textSection('Actions menées', 'values.actionsMenees')
    ],
    signatures: [{ role: 'Établi par', name: '{{actor.fullName}}' }],
    closing: SOBER_CLOSING
  }
});

const NATURES_FACTURE = [
  'Honoraires de gestion locative',
  'Honoraires de transaction',
  'Honoraires de syndic',
  'Commission de mise en location',
  'Travaux',
  'Frais de dossier',
  'Autre prestation'
];

const finFacture = financierEngine({
  key: 'fin-facture',
  label: 'Facture',
  description:
    'Facture de prestation ou de vente avec désignation des lignes, TVA saisie, conditions et modes de paiement. Les mentions légales (RCCM, contribuable, régime) sont à vérifier par l’utilisateur.',
  keywords: ['facture', 'invoice', 'TVA', 'honoraires', 'vente', 'prestation', 'facturation'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Client facturé', true),
    entity('property', 'Bien concerné (facultatif)', false),
    form('facture', 'Facture', [
      field('date', 'dateFacture', 'Date de facture', { required: true, prefill: 'today' }),
      field('date', 'dateEcheance', 'Date d’échéance', { required: true }),
      deviseField(),
      field('select', 'natureFacture', 'Nature', {
        required: true,
        options: options(NATURES_FACTURE),
        allowOther: true
      }),
      field('textarea', 'lignes', 'Lignes (désignation, quantité, prix unitaire)', {
        required: true,
        helpText: LINES_HELP
      }),
      field('money', 'totalHT', 'Total HT', { required: true }),
      tvaField(),
      field('money', 'montantTva', 'Montant de la TVA'),
      field('money', 'totalTTC', 'Total TTC', { required: true }),
      field('checkbox', 'retenueSource', 'Retenue à la source applicable', { default: false }),
      field('money', 'montantRetenue', 'Montant de la retenue à la source', {
        showIf: { field: 'retenueSource', equals: true }
      }),
      field('multiselect', 'modesPaiement', 'Modes de paiement acceptés', {
        required: true,
        options: options(MODES_PAIEMENT)
      }),
      field('text', 'regimeImposition', 'Régime d’imposition de l’émetteur'),
      field('text', 'referenceBonCommande', 'Référence bon de commande'),
      field('text', 'referenceFne', 'Référence de facture normalisée (FNE), le cas échéant'),
      field('textarea', 'conditionsPaiement', 'Conditions et pénalités de retard'),
      field('textarea', 'coordonneesBancaires', 'Coordonnées bancaires')
    ])
  ],
  template: {
    title: 'Facture',
    sections: [
      kvSection('Émetteur', [
        row('Agence', 'agency.name'),
        row('Raison sociale', 'agency.legalName'),
        row('Adresse', 'agency.address'),
        row('Téléphone', 'agency.phone'),
        row('E-mail', 'agency.email'),
        row('RCCM', 'agency.rccm'),
        row('N° de contribuable', 'agency.taxId'),
        row('Régime d’imposition', 'values.regimeImposition')
      ]),
      personSection('Client', 'contact'),
      propertySection(),
      kvSection('Références', [
        dateRow('Date de facture', 'values.dateFacture'),
        dateRow('Date d’échéance', 'values.dateEcheance'),
        row('Nature', 'values.natureFacture'),
        row('Bon de commande', 'values.referenceBonCommande'),
        row('Facture normalisée (FNE)', 'values.referenceFne')
      ]),
      section('Désignation', [para('{{values.lignes}}')]),
      kvSection('Totaux', [
        deviseRow(),
        moneyRow('Total HT', 'values.totalHT'),
        row('Taux de TVA', 'values.tauxTva'),
        moneyRow('Montant de la TVA', 'values.montantTva'),
        moneyRow('Total TTC', 'values.totalTTC'),
        moneyRow('Retenue à la source', 'values.montantRetenue')
      ]),
      section('Conditions de paiement', [
        para('Modes de paiement acceptés : {{values.modesPaiement | list}}.'),
        para('Une retenue à la source est applicable à cette facture, conformément à la réglementation en vigueur.', {
          path: 'values.retenueSource',
          filled: true
        }),
        para('{{values.conditionsPaiement}}', filled('values.conditionsPaiement'))
      ]),
      textSection('Coordonnées bancaires', 'values.coordonneesBancaires')
    ],
    signatures: [agencySignature],
    closing: FISCAL_CLOSING
  }
});

const MOTIFS_PAIEMENT = [
  'Loyer',
  'Charges',
  'Dépôt de garantie',
  'Avances de loyer',
  'Frais d’agence',
  'Frais de dossier',
  'Honoraires',
  'Cotisation de copropriété',
  'Pénalités',
  'Arriérés'
];

const finRecuPaiement = financierEngine({
  key: 'fin-recu-paiement',
  label: 'Reçu de paiement',
  description:
    'Reçu remis à un payeur pour une somme encaissée (loyer, caution, frais) : montant, objet, mode de paiement et solde restant dû.',
  keywords: ['reçu', 'recu', 'encaissement', 'paiement', 'acquit', 'quittance', 'loyer', 'caution'],
  requiredPermission: 'RENTAL_PAYMENTS_CREATE',
  ...permissionsFor('RENTAL_PAYMENTS_CREATE'),
  steps: [
    entity('contact', 'Payeur', true),
    entity('lease', 'Bail concerné (facultatif)', false),
    form('recu', 'Paiement', [
      field('date', 'datePaiement', 'Date', { required: true, prefill: 'today' }),
      field('money', 'montant', 'Montant', { required: true, prefill: 'lease.rentAmount' }),
      field('text', 'montantEnLettres', 'Montant en lettres', { placeholder: 'Cent cinquante mille francs CFA' }),
      deviseField(),
      modeField('mode', 'Mode de paiement', true),
      field('text', 'reference', 'Référence (n° chèque, transaction)'),
      field('multiselect', 'motifs', 'Objet du paiement', {
        required: true,
        options: options(MOTIFS_PAIEMENT),
        allowOther: true
      }),
      field('text', 'periode', 'Période concernée'),
      field('money', 'solde', 'Solde restant dû')
    ])
  ],
  template: {
    title: 'Reçu de paiement',
    subtitle: 'Paiement du {{values.datePaiement | date}}',
    sections: [
      issuerSection('Bénéficiaire du paiement'),
      personSection('Payeur', 'contact'),
      kvSection('Bail concerné', [row('Bail n°', 'lease.number')], filled('lease.id')),
      section('Somme reçue', [
        para('Nous avons reçu de {{contact.fullName}} la somme de {{values.montant | money}}.'),
        para('Soit, en lettres : {{values.montantEnLettres}}.', filled('values.montantEnLettres'))
      ]),
      kvSection('Détails du paiement', [
        deviseRow(),
        row('Objet', 'values.motifs'),
        row('Période concernée', 'values.periode'),
        row('Mode de paiement', 'values.mode'),
        row('Référence', 'values.reference')
      ]),
      kvSection('Solde', [moneyRow('Solde restant dû', 'values.solde')])
    ],
    signatures: [{ role: 'Le bénéficiaire (signature et cachet)', name: '{{agency.name}}' }],
    closing: SOBER_CLOSING
  }
});

const TYPES_COMPTE = ['Propriétaire', 'Locataire', 'Copropriétaire', 'Fournisseur'];
const SENS_SOLDE_COMPTE = ['Solde débiteur (dû par le tiers)', 'Solde créditeur (dû au tiers)', 'Solde nul'];

const finReleveCompte = financierEngine({
  key: 'fin-releve-compte',
  label: 'Relevé de compte (propriétaire, locataire, copropriétaire)',
  description:
    'Relevé détaillé des écritures et du solde d’un tiers sur une période : solde d’ouverture, écritures débit / crédit, solde final.',
  keywords: ['relevé de compte', 'releve de compte', 'solde', 'compte tiers', 'extrait', 'écritures', 'ecritures'],
  requiredPermission: 'FINANCE_ACCOUNTS_READ',
  ...permissionsFor('FINANCE_ACCOUNTS_READ'),
  steps: [
    entity('contact', 'Tiers concerné', true),
    entity('lease', 'Bail (facultatif)', false),
    entity('syndicate', 'Copropriété (facultatif)', false),
    form('releve', 'Relevé', [
      field('select', 'typeCompte', 'Type de compte', {
        required: true,
        default: TYPES_COMPTE[1],
        options: options(TYPES_COMPTE)
      }),
      field('date', 'debut', 'Début', { required: true }),
      field('date', 'fin', 'Fin', { required: true, prefill: 'today' }),
      field('checkbox', 'afficherSoldeInitial', 'Afficher le solde d’ouverture', { default: true }),
      field('money', 'soldeInitial', 'Solde d’ouverture', { showIf: { field: 'afficherSoldeInitial', equals: true } }),
      field('checkbox', 'inclureDetail', 'Détail des écritures', { default: true }),
      field('textarea', 'ecritures', 'Écritures', {
        showIf: { field: 'inclureDetail', equals: true },
        helpText: 'Une écriture par ligne : date ; libellé ; débit ; crédit.'
      }),
      field('money', 'totalDebit', 'Total des débits'),
      field('money', 'totalCredit', 'Total des crédits'),
      field('select', 'sensSolde', 'Nature du solde final', {
        required: true,
        default: SENS_SOLDE_COMPTE[0],
        options: options(SENS_SOLDE_COMPTE)
      }),
      field('money', 'soldeFinal', 'Solde final', { required: true }),
      field('textarea', 'mentionsPaiement', 'Mentions de paiement')
    ])
  ],
  template: {
    title: 'Relevé de compte',
    subtitle: 'Compte {{values.typeCompte}} — du {{values.debut | date}} au {{values.fin | date}}',
    sections: [
      issuerSection('Agence'),
      personSection('Titulaire du compte', 'contact'),
      kvSection('Bail', [row('Bail n°', 'lease.number')], filled('lease.id')),
      kvSection('Copropriété', [row('Nom', 'syndicate.name')], filled('syndicate.id')),
      kvSection('Période', [
        row('Type de compte', 'values.typeCompte'),
        dateRow('Du', 'values.debut'),
        dateRow('Au', 'values.fin'),
        moneyRow('Solde d’ouverture', 'values.soldeInitial')
      ]),
      textSection('Écritures (débit / crédit)', 'values.ecritures'),
      kvSection('Solde', [
        moneyRow('Total des débits', 'values.totalDebit'),
        moneyRow('Total des crédits', 'values.totalCredit'),
        row('Nature du solde', 'values.sensSolde'),
        moneyRow('Solde final', 'values.soldeFinal')
      ]),
      textSection('Mentions de paiement', 'values.mentionsPaiement')
    ],
    signatures: [{ role: 'Cachet de l’agence', name: '{{agency.name}}' }],
    closing: SOBER_CLOSING
  }
});

const MODES_VIREMENT = ['Virement bancaire', 'Chèque', 'Mobile money', 'Espèces'];
const DEDUCTIONS = [
  'Commission de gestion',
  'Travaux',
  'Charges de copropriété',
  'Taxes',
  'Frais bancaires',
  'Avances antérieures'
];

const finReleveReversement = financierEngine({
  key: 'fin-releve-reversement',
  label: 'Relevé de reversement au propriétaire',
  description:
    'Détail du net reversé au propriétaire après déduction des frais et commissions : encaissements, déductions, net et modalités.',
  keywords: ['reversement', 'propriétaire', 'proprietaire', 'virement', 'loyers', 'net reversé', 'net reverse'],
  requiredPermission: 'OWNER_STATEMENTS_VIEW',
  ...permissionsFor('OWNER_STATEMENTS_VIEW'),
  steps: [
    entity('owner', 'Bénéficiaire', true),
    entity('property', 'Bien (facultatif)', false),
    form('reversement', 'Reversement', [
      field('text', 'periode', 'Période', { required: true }),
      field('date', 'dateVirement', 'Date du virement', { required: true, prefill: 'today' }),
      field('select', 'modeVirement', 'Mode', {
        required: true,
        default: MODES_VIREMENT[0],
        options: options(MODES_VIREMENT)
      }),
      field('text', 'referenceVirement', 'Référence du virement'),
      field('money', 'totalEncaisse', 'Total encaissé', { required: true }),
      field('multiselect', 'deductions', 'Déductions', { options: options(DEDUCTIONS), allowOther: true }),
      field('textarea', 'detailDeductions', 'Détail des déductions', {
        helpText: 'Une ligne par déduction : nature ; montant.'
      }),
      field('money', 'totalDeductions', 'Total des déductions'),
      field('number', 'retenuePourcent', 'Retenue ou prélèvement à la source (%)'),
      field('money', 'montantRetenue', 'Montant de la retenue ou du prélèvement'),
      field('money', 'netReverse', 'Net reversé', { required: true })
    ])
  ],
  template: {
    title: 'Relevé de reversement',
    subtitle: 'Période : {{values.periode}}',
    sections: [
      issuerSection('Agence'),
      personSection('Bénéficiaire', 'owner'),
      propertySection(),
      kvSection('Période', [row('Période', 'values.periode')]),
      kvSection('Encaissé', [moneyRow('Total encaissé', 'values.totalEncaisse')]),
      section(
        'Déductions',
        [
          para('Déductions appliquées : {{values.deductions | list}}.', filled('values.deductions')),
          para('{{values.detailDeductions}}', filled('values.detailDeductions')),
          {
            type: 'keyValue',
            rows: [
              moneyRow('Total des déductions', 'values.totalDeductions'),
              row('Retenue ou prélèvement à la source (%)', 'values.retenuePourcent'),
              moneyRow('Montant de la retenue ou du prélèvement', 'values.montantRetenue')
            ]
          }
        ],
        {
          any: [
            filled('values.deductions'),
            filled('values.detailDeductions'),
            filled('values.totalDeductions'),
            filled('values.retenuePourcent')
          ]
        }
      ),
      kvSection('Net reversé', [moneyRow('Net reversé au propriétaire', 'values.netReverse')]),
      kvSection('Modalités', [
        dateRow('Date du virement', 'values.dateVirement'),
        row('Mode', 'values.modeVirement'),
        row('Référence', 'values.referenceVirement')
      ])
    ],
    signatures: [agencySignature, { role: 'Le propriétaire (accusé de réception)', name: '{{owner.fullName}}' }],
    closing: SOBER_CLOSING
  }
});

// ---------------------------------------------------------------------------
// P2
// ---------------------------------------------------------------------------

const OBJETS_ATTESTATION = ['Loyers', 'Dépôt de garantie', 'Charges', 'Honoraires', 'Acompte', 'Solde de tout compte'];
const USAGES_ATTESTATION = ['Banque', 'Visa ou ambassade', 'Employeur', 'Administration', 'Assurance'];

const finAttestationPaiement = financierEngine({
  key: 'fin-attestation-paiement',
  label: 'Attestation de paiement',
  description:
    'Atteste qu’une somme a bien été réglée sur une période, pour servir de justificatif à son bénéficiaire.',
  keywords: ['attestation', 'paiement', 'loyers payés', 'loyers payes', 'justificatif', 'attestation de loyer'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Payeur', true),
    entity('lease', 'Bail (facultatif)', false),
    form('attestation', 'Attestation', [
      field('date', 'dateAttestation', 'Date de l’attestation', { required: true, prefill: 'today' }),
      field('money', 'montantAtteste', 'Montant attesté', { required: true }),
      field('text', 'periode', 'Période', { required: true, placeholder: 'Janvier à décembre 2026' }),
      field('select', 'objet', 'Objet', { required: true, options: options(OBJETS_ATTESTATION), allowOther: true }),
      field('select', 'usage', 'Usage', { options: options(USAGES_ATTESTATION), allowOther: true })
    ])
  ],
  template: {
    title: 'Attestation de paiement',
    subtitle: 'Attestation du {{values.dateAttestation | date}}',
    sections: [
      issuerSection('Émetteur'),
      personSection('Payeur', 'contact'),
      kvSection(
        'Bail concerné',
        [row('Bail n°', 'lease.number'), row('Locataire', 'lease.renterName')],
        filled('lease.id')
      ),
      section('Attestation', [
        para(
          'Nous soussignés, {{agency.name}}, attestons avoir reçu de {{contact.fullName}} la somme de {{values.montantAtteste | money}} au titre de : {{values.objet}}, pour la période : {{values.periode}}.'
        ),
        para('Cette attestation est délivrée à l’intéressé(e) pour servir et valoir ce que de droit.'),
        para('Usage prévu : {{values.usage}}.', filled('values.usage'))
      ])
    ],
    signatures: [{ role: 'L’émetteur (signature et cachet)', name: '{{agency.name}}' }],
    closing: SOBER_CLOSING
  }
});

const SENS_CAISSE = ['Sortie de caisse', 'Entrée en caisse'];
const MOTIFS_CAISSE = [
  'Achat de fournitures',
  'Petit entretien',
  'Transport',
  'Avance sur salaire',
  'Remboursement de frais',
  'Versement en banque',
  'Encaissement client'
];

const finBonDeCaisse = financierEngine({
  key: 'fin-bon-de-caisse',
  label: 'Bon de caisse (entrée / sortie)',
  description: 'Pièce justifiant un mouvement d’espèces de la caisse : sens, motif, montant, imputation et signatures.',
  keywords: ['bon de caisse', 'caisse', 'petite caisse', 'décaissement', 'decaissement', 'encaissement', 'espèces'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Bénéficiaire ou déposant (facultatif)', false),
    form('bon', 'Mouvement de caisse', [
      field('select', 'sens', 'Sens', { required: true, default: SENS_CAISSE[0], options: options(SENS_CAISSE) }),
      field('date', 'dateMouvement', 'Date', { required: true, prefill: 'today' }),
      field('money', 'montant', 'Montant', { required: true }),
      field('text', 'montantEnLettres', 'Montant en lettres'),
      field('text', 'tiers', 'Bénéficiaire ou déposant', { prefill: 'contact.fullName' }),
      field('select', 'motif', 'Motif', { required: true, options: options(MOTIFS_CAISSE), allowOther: true }),
      field('text', 'imputation', 'Imputation comptable'),
      field('text', 'justificatif', 'Justificatif joint')
    ])
  ],
  template: {
    title: 'Bon de caisse',
    subtitle: '{{values.sens}}',
    sections: [
      issuerSection('Caisse de l’agence'),
      kvSection('Mouvement', [
        row('Sens', 'values.sens'),
        dateRow('Date', 'values.dateMouvement'),
        {
          label: 'Bénéficiaire',
          value: '{{values.tiers}}',
          showIf: { all: [filled('values.tiers'), { path: 'values.sens', equals: SENS_CAISSE[0] }] }
        },
        {
          label: 'Déposant',
          value: '{{values.tiers}}',
          showIf: { all: [filled('values.tiers'), { path: 'values.sens', equals: SENS_CAISSE[1] }] }
        },
        row('Motif', 'values.motif'),
        moneyRow('Montant', 'values.montant'),
        row('Montant en lettres', 'values.montantEnLettres'),
        row('Imputation comptable', 'values.imputation'),
        row('Justificatif joint', 'values.justificatif')
      ])
    ],
    signatures: [{ role: 'Le demandeur' }, { role: 'Le caissier' }, { role: 'L’approbateur' }],
    closing: SOBER_CLOSING
  }
});

const NATURES_REMISE = ['Chèques', 'Espèces', 'Chèques et espèces'];
const TYPES_COMPTE_CREDITE = [
  'Compte de l’agence',
  'Compte mandants / propriétaires',
  'Compte du syndicat',
  'Compte séquestre loyers'
];

const finBordereauRemise = financierEngine({
  key: 'fin-bordereau-remise',
  label: 'Bordereau de remise de chèques / d’espèces',
  description: 'Bordereau de dépôt en banque listant les chèques ou les espèces versés, avec le compte à créditer.',
  keywords: ['bordereau', 'remise', 'chèque', 'cheque', 'dépôt', 'depot', 'banque', 'versement', 'billetage'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('user', 'Déposant (facultatif)', false),
    form('bordereau', 'Remise', [
      field('date', 'dateRemise', 'Date de remise', { required: true, prefill: 'today' }),
      field('select', 'nature', 'Nature', { required: true, options: options(NATURES_REMISE) }),
      field('text', 'banque', 'Banque', { required: true }),
      field('text', 'compteCredite', 'Compte crédité', { required: true }),
      field('select', 'typeCompte', 'Type de compte', { options: options(TYPES_COMPTE_CREDITE), allowOther: true }),
      field('textarea', 'detail', 'Détail des chèques (n°, tireur, banque, montant) ou billetage', {
        required: true,
        helpText: 'Un chèque par ligne : n° ; tireur ; banque ; montant. Pour des espèces : coupure × nombre.'
      }),
      field('number', 'nombreCheques', 'Nombre de chèques'),
      field('money', 'totalRemise', 'Total remis', { required: true }),
      field('text', 'totalEnLettres', 'Total en lettres')
    ])
  ],
  template: {
    title: 'Bordereau de remise',
    subtitle: 'Remise de {{values.nature}}',
    sections: [
      issuerSection('Remettant'),
      kvSection('Banque et compte', [
        row('Banque', 'values.banque'),
        row('Compte crédité', 'values.compteCredite'),
        row('Type de compte', 'values.typeCompte'),
        dateRow('Date de remise', 'values.dateRemise'),
        row('Nature de la remise', 'values.nature')
      ]),
      section('Liste détaillée', [para('{{values.detail}}')]),
      kvSection('Total', [
        row('Nombre de chèques', 'values.nombreCheques'),
        moneyRow('Total remis', 'values.totalRemise'),
        row('Total en lettres', 'values.totalEnLettres')
      ])
    ],
    signatures: [
      { role: 'Le déposant', name: '{{user.fullName}}', showIf: filled('user.fullName') },
      { role: 'Le déposant', showIf: { path: 'user.fullName', filled: false } },
      { role: 'Cachet de la banque' }
    ],
    closing: SOBER_CLOSING
  }
});

const ECARTS_RAPPROCHEMENT = [
  'Chèques émis non encaissés',
  'Remises non créditées',
  'Frais bancaires non comptabilisés',
  'Virements non saisis',
  'Erreur de saisie',
  'Opérations mobile money'
];

const finEtatRapprochement = financierEngine({
  key: 'fin-etat-rapprochement',
  label: 'État de rapprochement bancaire',
  description: 'Compare le solde comptable au solde du relevé bancaire et détaille les écarts jusqu’au solde ajusté.',
  keywords: ['rapprochement', 'banque', 'comptabilité', 'comptabilite', 'écarts', 'ecarts', 'relevé bancaire'],
  requiredPermission: 'FINANCE_REPORTS_READ',
  ...permissionsFor('FINANCE_REPORTS_READ'),
  steps: [
    form('rapprochement', 'Rapprochement', [
      field('text', 'compte', 'Compte bancaire', { required: true }),
      field('date', 'dateArrete', 'Date d’arrêté', { required: true, prefill: 'today' }),
      field('money', 'soldeBanque', 'Solde du relevé bancaire', { required: true }),
      field('money', 'soldeComptable', 'Solde comptable', { required: true }),
      field('multiselect', 'ecarts', 'Nature des écarts', { options: options(ECARTS_RAPPROCHEMENT), allowOther: true }),
      field('textarea', 'detailEcarts', 'Détail des écarts', {
        helpText: 'Un écart par ligne : nature ; date ; référence ; montant.'
      }),
      field('money', 'totalEcarts', 'Total des écarts'),
      field('money', 'soldeAjuste', 'Solde ajusté'),
      field('text', 'etabliPar', 'Établi par', { prefill: 'actor.fullName' })
    ])
  ],
  template: {
    title: 'État de rapprochement bancaire',
    sections: [
      issuerSection('Agence'),
      kvSection('Compte et date', [
        row('Compte bancaire', 'values.compte'),
        dateRow('Date d’arrêté', 'values.dateArrete')
      ]),
      kvSection('Soldes', [
        moneyRow('Solde du relevé bancaire', 'values.soldeBanque'),
        moneyRow('Solde comptable', 'values.soldeComptable')
      ]),
      section(
        'Écarts',
        [
          para('Nature des écarts constatés : {{values.ecarts | list}}.', filled('values.ecarts')),
          para('{{values.detailEcarts}}', filled('values.detailEcarts')),
          { type: 'keyValue', rows: [moneyRow('Total des écarts', 'values.totalEcarts')] }
        ],
        { any: [filled('values.ecarts'), filled('values.detailEcarts'), filled('values.totalEcarts')] }
      ),
      kvSection('Solde ajusté', [moneyRow('Solde ajusté', 'values.soldeAjuste')])
    ],
    signatures: [
      { role: 'Le comptable (visa)', name: '{{values.etabliPar}}', showIf: filled('values.etabliPar') },
      { role: 'Le responsable' }
    ],
    closing: SOBER_CLOSING
  }
});

const finFactureProforma = financierEngine({
  key: 'fin-facture-proforma',
  label: 'Facture proforma',
  description:
    'Document préalable chiffré, sans valeur de facture, établi avant commande ou paiement : lignes, totaux saisis, validité et acompte.',
  keywords: ['proforma', 'pro forma', 'devis', 'offre', 'acompte', 'facture proforma'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Client', true),
    entity('property', 'Bien concerné (facultatif)', false),
    form('proforma', 'Proforma', [
      field('date', 'dateProforma', 'Date', { required: true, prefill: 'today' }),
      field('number', 'validiteJours', 'Validité (jours)', { required: true, default: 30 }),
      deviseField(),
      field('textarea', 'lignes', 'Lignes', { required: true, helpText: LINES_HELP }),
      field('money', 'totalHT', 'Total HT', { required: true }),
      tvaField(),
      field('money', 'montantTva', 'Montant de la TVA'),
      field('money', 'totalTTC', 'Total TTC', { required: true }),
      field('number', 'acomptePourcent', 'Acompte demandé (%)'),
      field('money', 'montantAcompte', 'Montant de l’acompte'),
      field('text', 'delaiRealisation', 'Délai de réalisation'),
      field('textarea', 'conditions', 'Conditions particulières')
    ])
  ],
  template: {
    title: 'Facture proforma',
    sections: [
      section('Mention', [
        para(
          'Proforma : ce document n’est pas valable comme facture et ne constitue pas une demande de paiement définitive.',
          undefined,
          true
        )
      ]),
      issuerSection('Émetteur'),
      personSection('Client', 'contact'),
      propertySection(),
      section('Lignes', [para('{{values.lignes}}')]),
      kvSection('Totaux', [
        deviseRow(),
        moneyRow('Total HT', 'values.totalHT'),
        row('Taux de TVA', 'values.tauxTva'),
        moneyRow('Montant de la TVA', 'values.montantTva'),
        moneyRow('Total TTC', 'values.totalTTC')
      ]),
      section('Validité', [
        para(
          'La présente offre est valable {{values.validiteJours}} jours à compter du {{values.dateProforma | date}}.'
        )
      ]),
      section(
        'Acompte',
        [
          para(
            'Un acompte de {{values.acomptePourcent}} % est demandé à la commande.',
            filled('values.acomptePourcent')
          ),
          { type: 'keyValue', rows: [moneyRow('Montant de l’acompte', 'values.montantAcompte')] }
        ],
        { any: [filled('values.acomptePourcent'), filled('values.montantAcompte')] }
      ),
      kvSection('Conditions', [row('Délai de réalisation', 'values.delaiRealisation')]),
      textSection('Conditions particulières', 'values.conditions')
    ],
    signatures: [agencySignature, { role: 'Bon pour accord du client', name: '{{contact.fullName}}' }],
    closing: SOBER_CLOSING
  }
});

const finJournalCaisse = financierEngine({
  key: 'fin-journal-caisse',
  label: 'Journal de caisse',
  description:
    'Journal chronologique des entrées et sorties d’espèces sur une période : solde initial, écritures, totaux et solde final saisis.',
  keywords: ['journal de caisse', 'livre de caisse', 'espèces', 'especes', 'comptabilité', 'comptabilite', 'caisse'],
  requiredPermission: 'FINANCE_ACCOUNTS_READ',
  ...permissionsFor('FINANCE_ACCOUNTS_READ'),
  steps: [
    entity('user', 'Caissier (facultatif)', false),
    form('journal', 'Journal', [
      field('date', 'debut', 'Début', { required: true }),
      field('date', 'fin', 'Fin', { required: true, prefill: 'today' }),
      field('money', 'soldeInitial', 'Solde initial', { required: true }),
      field('textarea', 'ecritures', 'Écritures', {
        required: true,
        helpText: 'Une écriture par ligne : date ; libellé ; entrée ; sortie.'
      }),
      field('money', 'totalEntrees', 'Total des entrées'),
      field('money', 'totalSorties', 'Total des sorties'),
      field('money', 'soldeFinal', 'Solde final', { required: true }),
      field('checkbox', 'inclureBons', 'Joindre les références des bons de caisse', { default: true }),
      field('textarea', 'referencesBons', 'Références des bons de caisse', {
        showIf: { field: 'inclureBons', equals: true }
      }),
      field('checkbox', 'controlePhysique', 'Contrôle physique de caisse', { default: false }),
      field('money', 'montantCompte', 'Montant compté', { showIf: { field: 'controlePhysique', equals: true } }),
      field('money', 'ecartCaisse', 'Écart constaté', { showIf: { field: 'controlePhysique', equals: true } })
    ])
  ],
  template: {
    title: 'Journal de caisse',
    subtitle: 'Période du {{values.debut | date}} au {{values.fin | date}}',
    sections: [
      issuerSection('Agence'),
      kvSection('Période', [
        dateRow('Du', 'values.debut'),
        dateRow('Au', 'values.fin'),
        moneyRow('Solde initial', 'values.soldeInitial'),
        row('Caissier', 'user.fullName')
      ]),
      section('Écritures', [para('{{values.ecritures}}')]),
      kvSection('Totaux', [
        moneyRow('Total des entrées', 'values.totalEntrees'),
        moneyRow('Total des sorties', 'values.totalSorties'),
        moneyRow('Solde final', 'values.soldeFinal')
      ]),
      section('Bons de caisse', [para('{{values.referencesBons}}')], {
        all: [{ path: 'values.inclureBons', filled: true }, filled('values.referencesBons')]
      }),
      section(
        'Contrôle physique de caisse',
        [
          {
            type: 'keyValue',
            rows: [moneyRow('Montant compté', 'values.montantCompte'), moneyRow('Écart constaté', 'values.ecartCaisse')]
          }
        ],
        { path: 'values.controlePhysique', filled: true }
      )
    ],
    signatures: [
      { role: 'Le caissier', name: '{{user.fullName}}', showIf: filled('user.fullName') },
      { role: 'Le caissier', showIf: { path: 'user.fullName', filled: false } },
      { role: 'Visa du responsable' }
    ],
    closing: SOBER_CLOSING
  }
});

const CATEGORIES_FRAIS = [
  'Transport et carburant',
  'Taxi',
  'Repas',
  'Hébergement',
  'Téléphone et données',
  'Fournitures',
  'Frais de visite',
  'Huissier ou greffe',
  'Réception'
];

const finNoteDeFrais = financierEngine({
  key: 'fin-note-de-frais',
  label: 'Note de frais',
  description:
    'Récapitulatif des dépenses avancées par un collaborateur ou un gestionnaire, avec total à rembourser et mode de remboursement.',
  keywords: ['note de frais', 'remboursement', 'dépenses', 'depenses', 'déplacement', 'deplacement', 'frais'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('user', 'Demandeur', true),
    form('frais', 'Frais', [
      field('date', 'debut', 'Début de période', { required: true }),
      field('date', 'fin', 'Fin de période', { required: true, prefill: 'today' }),
      field('multiselect', 'categories', 'Catégories de frais', {
        required: true,
        options: options(CATEGORIES_FRAIS),
        allowOther: true
      }),
      field('textarea', 'lignes', 'Lignes de dépenses', {
        required: true,
        helpText: 'Une dépense par ligne : date ; nature ; montant ; justificatif.'
      }),
      field('money', 'totalAvance', 'Total à rembourser', { required: true }),
      modeField('modeRemboursement', 'Mode de remboursement', false),
      field('checkbox', 'rattachementBien', 'Frais refacturables au propriétaire', { default: false }),
      field('text', 'bienRefacturation', 'Bien ou propriétaire concerné', {
        showIf: { field: 'rattachementBien', equals: true }
      })
    ])
  ],
  template: {
    title: 'Note de frais',
    subtitle: 'Période du {{values.debut | date}} au {{values.fin | date}}',
    sections: [
      issuerSection('Agence'),
      kvSection('Demandeur', [row('Nom', 'user.fullName'), row('E-mail', 'user.email')]),
      kvSection('Période', [
        dateRow('Du', 'values.debut'),
        dateRow('Au', 'values.fin'),
        row('Catégories de frais', 'values.categories')
      ]),
      section('Dépenses (date, nature, montant, justificatif)', [para('{{values.lignes}}')]),
      kvSection('Total', [
        moneyRow('Total à rembourser', 'values.totalAvance'),
        row('Mode de remboursement', 'values.modeRemboursement')
      ]),
      section(
        'Refacturation',
        [
          para('Ces frais sont refacturables au propriétaire.'),
          para('Concerné : {{values.bienRefacturation}}.', filled('values.bienRefacturation'))
        ],
        { path: 'values.rattachementBien', filled: true }
      )
    ],
    signatures: [{ role: 'Le demandeur', name: '{{user.fullName}}' }, { role: 'Approbation de la direction' }],
    closing: SOBER_CLOSING
  }
});

const MISSIONS_HONORAIRES = [
  'Estimation',
  'Mise en location',
  'Vente',
  'Gestion',
  'Syndic',
  'Conseil',
  'État des lieux',
  'Recouvrement',
  'Expertise'
];
const BASES_CALCUL = ['Forfait', 'Pourcentage', 'Taux horaire'];

const finNoteHonoraires = financierEngine({
  key: 'fin-note-honoraires',
  label: 'Note d’honoraires',
  description:
    'Demande de règlement des honoraires de l’agence pour une mission : base de calcul, montants HT et TTC saisis, échéance et coordonnées de paiement.',
  keywords: ['honoraires', 'note d’honoraires', 'note d honoraires', 'mission', 'facturation', 'frais d’agence'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Client', true),
    entity('property', 'Bien (facultatif)', false),
    form('honoraires', 'Honoraires', [
      field('date', 'dateNote', 'Date de la note', { required: true, prefill: 'today' }),
      field('select', 'mission', 'Mission', {
        required: true,
        options: options(MISSIONS_HONORAIRES),
        allowOther: true
      }),
      field('textarea', 'detailMission', 'Détail de la mission'),
      field('select', 'baseCalcul', 'Base de calcul', { required: true, options: options(BASES_CALCUL) }),
      field('number', 'taux', 'Taux ou tarif'),
      deviseField(),
      field('money', 'montantHT', 'Montant HT', { required: true }),
      tvaField(),
      field('money', 'montantTva', 'Montant de la TVA'),
      field('money', 'montantTTC', 'Montant TTC', { required: true }),
      field('date', 'dateEcheance', 'Échéance', { required: true }),
      field('textarea', 'coordonneesPaiement', 'Coordonnées de paiement')
    ])
  ],
  template: {
    title: 'Note d’honoraires',
    subtitle: 'Note du {{values.dateNote | date}}',
    sections: [
      issuerSection('Émetteur'),
      personSection('Client', 'contact'),
      propertySection(),
      section('Mission', [
        para('Mission : {{values.mission}}.'),
        para('{{values.detailMission}}', filled('values.detailMission'))
      ]),
      kvSection('Calcul', [row('Base de calcul', 'values.baseCalcul'), row('Taux ou tarif', 'values.taux')]),
      kvSection('Montants', [
        deviseRow(),
        moneyRow('Montant HT', 'values.montantHT'),
        row('Taux de TVA', 'values.tauxTva'),
        moneyRow('Montant de la TVA', 'values.montantTva'),
        moneyRow('Montant TTC', 'values.montantTTC')
      ]),
      kvSection('Échéance', [dateRow('À régler avant le', 'values.dateEcheance')]),
      textSection('Coordonnées de paiement', 'values.coordonneesPaiement')
    ],
    signatures: [agencySignature],
    closing: FISCAL_CLOSING
  }
});

const NATURES_COMMISSION = [
  'Commission de location',
  'Commission de vente',
  'Commission de gestion',
  'Commission de recherche',
  'Renouvellement de bail'
];

const finQuittanceCommission = financierEngine({
  key: 'fin-quittance-commission',
  label: 'Quittance de commission',
  description:
    'Reçu de la commission d’agence perçue sur une transaction ou une location : parties, opération, montant et mode de paiement.',
  keywords: ['commission', 'quittance', 'agence', 'honoraires', 'quittance de commission', 'reçu de commission'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('contact', 'Payeur', true),
    entity('property', 'Bien (facultatif)', false),
    entity('lease', 'Bail (facultatif)', false, 'property'),
    form('commission', 'Commission', [
      field('date', 'datePaiement', 'Date de paiement', { required: true, prefill: 'today' }),
      field('select', 'natureCommission', 'Nature', {
        required: true,
        options: options(NATURES_COMMISSION),
        allowOther: true
      }),
      field('money', 'montantCommission', 'Montant de la commission', { required: true }),
      field('text', 'montantEnLettres', 'Montant en lettres'),
      field('number', 'tauxCommission', 'Taux (%)'),
      modeField('mode', 'Mode de paiement', true),
      field('checkbox', 'tvaIncluse', 'TVA incluse'),
      field('money', 'montantTva', 'Dont montant de la TVA', { showIf: { field: 'tvaIncluse', equals: true } })
    ])
  ],
  template: {
    title: 'Quittance de commission',
    sections: [
      issuerSection('Bénéficiaire de la commission'),
      personSection('Payeur', 'contact'),
      section('Opération', [
        {
          type: 'keyValue',
          rows: [
            row('Nature', 'values.natureCommission'),
            row('Bien', 'property.title'),
            row('Adresse du bien', 'property.address'),
            row('Bail n°', 'lease.number')
          ]
        }
      ]),
      section('Montant', [
        para(
          'Nous avons reçu de {{contact.fullName}} la somme de {{values.montantCommission | money}} à titre de commission.'
        ),
        para('Soit, en lettres : {{values.montantEnLettres}}.', filled('values.montantEnLettres')),
        {
          type: 'keyValue',
          rows: [
            row('Taux appliqué (%)', 'values.tauxCommission'),
            {
              label: 'TVA',
              value: 'Incluse',
              showIf: { path: 'values.tvaIncluse', filled: true }
            },
            moneyRow('Dont montant de la TVA', 'values.montantTva')
          ]
        }
      ]),
      kvSection('Mode de paiement', [dateRow('Date de paiement', 'values.datePaiement'), row('Mode', 'values.mode')])
    ],
    signatures: [{ role: 'Le bénéficiaire (signature et cachet)', name: '{{agency.name}}' }],
    closing: FISCAL_CLOSING
  }
});

// ---------------------------------------------------------------------------
// P3
// ---------------------------------------------------------------------------

const INDICATEURS_BILAN = [
  'Loyers encaissés',
  'Taux d’occupation',
  'Impayés',
  'Dépenses de travaux',
  'Charges',
  'Commission d’agence',
  'Rendement brut',
  'Rendement net'
];

const finBilanSimplifieGestion = financierEngine({
  key: 'fin-bilan-simplifie-gestion',
  label: 'Bilan simplifié de gestion d’immeuble',
  description:
    'Synthèse annuelle des recettes, dépenses, résultat et indicateurs d’un immeuble, avec commentaire et perspectives.',
  keywords: ['bilan', 'synthèse', 'synthese', 'rentabilité', 'rentabilite', 'immeuble', 'annuel', 'rendement'],
  requiredPermission: 'FINANCE_REPORTS_READ',
  ...permissionsFor('FINANCE_REPORTS_READ'),
  steps: [
    entity('property', 'Immeuble', true),
    entity('owner', 'Propriétaire (facultatif)', false),
    form('bilan', 'Bilan', [
      field('text', 'exercice', 'Exercice', { required: true, placeholder: '2026' }),
      field('money', 'totalRecettes', 'Total des recettes'),
      field('textarea', 'detailRecettes', 'Détail des recettes', {
        helpText: 'Une ligne par poste : poste ; montant.'
      }),
      field('money', 'totalDepenses', 'Total des dépenses'),
      field('textarea', 'detailDepenses', 'Détail des dépenses', {
        helpText: 'Une ligne par poste : poste ; montant.'
      }),
      field('money', 'resultat', 'Résultat de l’exercice'),
      field('multiselect', 'indicateurs', 'Indicateurs', {
        required: true,
        options: options(INDICATEURS_BILAN),
        allowOther: true
      }),
      field('textarea', 'valeursIndicateurs', 'Valeur des indicateurs', {
        helpText: 'Une ligne par indicateur : indicateur ; valeur.'
      }),
      field('textarea', 'commentaire', 'Commentaire'),
      field('textarea', 'perspectives', 'Perspectives')
    ])
  ],
  template: {
    title: 'Bilan simplifié de gestion',
    subtitle: 'Exercice {{values.exercice}}',
    sections: [
      issuerSection('Agence gestionnaire'),
      kvSection('Immeuble', [
        row('Désignation', 'property.title'),
        row('Référence', 'property.reference'),
        row('Adresse', 'property.address')
      ]),
      personSection('Propriétaire', 'owner', 'fullName', true),
      kvSection('Période', [row('Exercice', 'values.exercice')]),
      section(
        'Recettes',
        [
          { type: 'keyValue', rows: [moneyRow('Total des recettes', 'values.totalRecettes')] },
          para('{{values.detailRecettes}}', filled('values.detailRecettes'))
        ],
        { any: [filled('values.totalRecettes'), filled('values.detailRecettes')] }
      ),
      section(
        'Dépenses',
        [
          { type: 'keyValue', rows: [moneyRow('Total des dépenses', 'values.totalDepenses')] },
          para('{{values.detailDepenses}}', filled('values.detailDepenses'))
        ],
        { any: [filled('values.totalDepenses'), filled('values.detailDepenses')] }
      ),
      kvSection('Résultat', [moneyRow('Résultat de l’exercice', 'values.resultat')]),
      section('Indicateurs', [
        para('Indicateurs suivis : {{values.indicateurs | list}}.'),
        para('{{values.valeursIndicateurs}}', filled('values.valeursIndicateurs'))
      ]),
      textSection('Commentaire', 'values.commentaire'),
      textSection('Perspectives', 'values.perspectives')
    ],
    signatures: [agencySignature],
    closing: SOBER_CLOSING
  }
});

const NATURES_REVENU = ['Prestation de service', 'Loyer', 'Honoraires', 'Commission'];

const finCertificatRetenueSource = financierEngine({
  key: 'fin-certificat-retenue-source',
  label: 'Certificat de retenue à la source',
  description:
    'Atteste une retenue fiscale opérée sur une facture ou un paiement : base, taux, montant retenu et date. À vérifier avec un conseil fiscal.',
  keywords: ['retenue à la source', 'retenue a la source', 'WHT', 'certificat', 'fiscalité', 'fiscalite', 'impôt'],
  requiredPermission: 'FINANCE_DOCUMENTS_CREATE',
  ...permissionsFor('FINANCE_DOCUMENTS_CREATE'),
  steps: [
    entity('vendor', 'Fournisseur retenu (facultatif)', false),
    entity('contact', 'Bénéficiaire (facultatif)', false),
    form('retenue', 'Retenue', [
      field('text', 'beneficiaireNom', 'Nom du bénéficiaire', {
        prefill: 'vendor.name',
        helpText: 'À saisir si aucune fiche fournisseur ou contact n’est choisie.'
      }),
      field('text', 'beneficiaireIdentifiant', 'N° de contribuable du bénéficiaire'),
      field('select', 'natureRevenu', 'Nature du revenu', {
        required: true,
        options: options(NATURES_REVENU),
        allowOther: true
      }),
      field('text', 'facture', 'Facture concernée'),
      field('money', 'baseImposable', 'Base imposable', { required: true }),
      field('number', 'tauxRetenue', 'Taux de retenue (%)', { required: true }),
      field('money', 'montantRetenue', 'Montant retenu', { required: true }),
      field('date', 'dateRetenue', 'Date de retenue', { required: true, prefill: 'today' })
    ])
  ],
  template: {
    title: 'Certificat de retenue à la source',
    sections: [
      issuerSection('Auteur de la retenue'),
      personSection('Bénéficiaire (fournisseur)', 'vendor', 'name', true),
      personSection('Bénéficiaire', 'contact', 'fullName', true),
      kvSection('Bénéficiaire', [row('Nom', 'values.beneficiaireNom')], {
        all: [
          { path: 'vendor.id', filled: false },
          { path: 'contact.id', filled: false }
        ]
      }),
      kvSection('Identification fiscale du bénéficiaire', [
        row('N° de contribuable', 'values.beneficiaireIdentifiant')
      ]),
      kvSection('Retenue', [
        row('Nature du revenu', 'values.natureRevenu'),
        row('Facture concernée', 'values.facture'),
        moneyRow('Base imposable', 'values.baseImposable'),
        row('Taux de retenue (%)', 'values.tauxRetenue'),
        moneyRow('Montant retenu', 'values.montantRetenue'),
        dateRow('Date de retenue', 'values.dateRetenue')
      ]),
      section('Attestation', [
        para(
          'Nous certifions avoir opéré la retenue indiquée ci-dessus sur les sommes dues au bénéficiaire, conformément à la réglementation en vigueur.'
        )
      ])
    ],
    signatures: [{ role: 'L’auteur de la retenue (signature et cachet)', name: '{{agency.name}}' }],
    closing: FISCAL_CLOSING
  }
});

export const financierDefinitions: DocumentDefinition[] = [
  finAvoir,
  finDecompteGestion,
  finDecompteRegularisationCharges,
  finEcheancier,
  finEtatImpayes,
  finFacture,
  finRecuPaiement,
  finReleveCompte,
  finReleveReversement,
  finAttestationPaiement,
  finBonDeCaisse,
  finBordereauRemise,
  finEtatRapprochement,
  finFactureProforma,
  finJournalCaisse,
  finNoteDeFrais,
  finNoteHonoraires,
  finQuittanceCommission,
  finBilanSimplifieGestion,
  finCertificatRetenueSource
];
