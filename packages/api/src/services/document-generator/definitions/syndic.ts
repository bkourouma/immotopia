import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineTemplate,
  EntityStepDef,
  FieldDef,
  FieldType,
  StepDef
} from '../types';

/** Définitions de la catégorie « syndic » (copropriété). */

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : pour que le document
 * imprimé soit lisible, la valeur de chaque option est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const LEGAL_NOTICE = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';
const MAX_ITEMS = 20;

// ---------------------------------------------------------------------------
// Constructeurs communs
// ---------------------------------------------------------------------------

const fld = (type: FieldType, key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type,
  ...extra
});

const filled = (path: string): EngineCondition => ({ path, filled: true });
const blank = (path: string): EngineCondition => ({ path, filled: false });
const is = (path: string, equals: string | boolean): EngineCondition => ({ path, equals });

const para = (text: string, showIf?: EngineCondition): EngineBlock => ({
  type: 'paragraph',
  text,
  align: 'justify',
  ...(showIf ? { showIf } : {})
});
const bold = (text: string, showIf?: EngineCondition): EngineBlock => ({
  type: 'paragraph',
  text,
  bold: true,
  ...(showIf ? { showIf } : {})
});
const kv = (
  rows: { label: string; value: string; showIf?: EngineCondition }[],
  showIf?: EngineCondition
): EngineBlock => ({
  type: 'keyValue',
  rows,
  ...(showIf ? { showIf } : {})
});
const table = (columns: string[], rows: string[][], showIf?: EngineCondition): EngineBlock => ({
  type: 'table',
  columns,
  rows,
  ...(showIf ? { showIf } : {})
});
const list = (items: string[], ordered = false, showIf?: EngineCondition): EngineBlock => ({
  type: 'list',
  items,
  ordered,
  ...(showIf ? { showIf } : {})
});
const section = (heading: string | undefined, blocks: EngineBlock[], showIf?: EngineCondition): EngineSection => ({
  ...(heading ? { heading } : {}),
  ...(showIf ? { showIf } : {}),
  blocks
});

const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index);
/** Lignes vides à remplir à la main. */
const blankRows = (count: number, columns: number): string[][] =>
  range(count).map(() => Array<string>(columns).fill(''));
/** Éléments d'un multiselect, un par ligne : les éléments absents rendent un texte vide (ignoré par la liste). */
const itemsOf = (path: string): string[] => range(MAX_ITEMS).map(index => `{{${path}.${index} | default:}}`);
/** Un bloc par élément renseigné d'un multiselect (le moteur n'a pas de boucle). */
const perItem = (path: string, build: (index: number) => EngineBlock[]): EngineBlock[] =>
  range(MAX_ITEMS).flatMap(index =>
    build(index).map(block => ({ ...block, showIf: filled(`${path}.${index}`) }) as EngineBlock)
  );

// ---------------------------------------------------------------------------
// Étapes et blocs partagés
// ---------------------------------------------------------------------------

const syndicateStep: EntityStepDef = {
  kind: 'entity',
  key: 'syndicate',
  entity: 'syndicate',
  label: 'Copropriété',
  required: true
};
const coOwnerStep = (label: string, required: boolean): EntityStepDef => ({
  kind: 'entity',
  key: 'coOwner',
  entity: 'coOwner',
  label,
  required,
  dependsOn: 'syndicate'
});
const entityStep = (entity: 'vendor' | 'user' | 'contact', label: string): EntityStepDef => ({
  kind: 'entity',
  key: entity,
  entity,
  label,
  required: false
});

const SYNDICATE_ROWS = [
  { label: 'Copropriété', value: '{{syndicate.name}}', showIf: filled('syndicate.name') },
  { label: 'Adresse de l’immeuble', value: '{{syndicate.address}}', showIf: filled('syndicate.address') }
];
const SYNDIC_ROWS = [
  { label: 'Syndic', value: '{{agency.name}}' },
  { label: 'Adresse du syndic', value: '{{agency.address}}', showIf: filled('agency.address') },
  { label: 'Téléphone', value: '{{agency.phone}}', showIf: filled('agency.phone') },
  { label: 'E-mail', value: '{{agency.email}}', showIf: filled('agency.email') }
];
const coOwnerRows = (label = 'Copropriétaire') => [
  { label, value: '{{coOwner.fullName}}', showIf: filled('coOwner.id') },
  { label: 'Lot(s)', value: '{{coOwner.lotLabel}}', showIf: filled('coOwner.lotLabel') },
  { label: 'Téléphone', value: '{{coOwner.phone}}', showIf: filled('coOwner.phone') },
  { label: 'E-mail', value: '{{coOwner.email}}', showIf: filled('coOwner.email') }
];

/** Copropriété et syndic émetteur (l’agence fait office de syndic). */
const syndicSection = (heading = 'Copropriété et syndic'): EngineSection =>
  section(heading, [kv([...SYNDICATE_ROWS, ...SYNDIC_ROWS])]);
/** Copropriétaire : facultatif => la section n’existe que s’il est choisi. */
const coOwnerSection = (heading: string, required: boolean, label = 'Copropriétaire'): EngineSection =>
  section(heading, [kv(coOwnerRows(label))], required ? undefined : filled('coOwner.id'));

/** Montant : pas de bail dans cette catégorie, donc la devise par défaut est imprimée ici ; repli si non renseigné. */
const moneyRows = (label: string, path: string, fallback: string) => [
  { label, value: `{{${path} | money}} FCFA`, showIf: filled(path) },
  { label, value: fallback, showIf: blank(path) }
];

const SYNDIC_SIGNATURE = { role: 'Le syndic', name: '{{actor.fullName}}' };
const SIGNATURE_PLACE = 'Établi le {{today | date}}.';

interface Spec {
  key: string;
  label: string;
  description: string;
  keywords: string[];
  /** SYNDIC_EDIT par défaut ; SYNDIC_VIEW pour les états purement consultatifs. */
  permission?: 'SYNDIC_EDIT' | 'SYNDIC_VIEW';
  steps: StepDef[];
  template: EngineTemplate;
  /** Ajoute la mention « Modèle indicatif ». */
  legal?: boolean;
  closing?: string;
}

const define = (spec: Spec): EngineDefinition => ({
  key: spec.key,
  categoryKey: 'syndic',
  label: spec.label,
  description: spec.description,
  keywords: spec.keywords,
  requiredPermission: spec.permission ?? 'SYNDIC_EDIT',
  viewPermission: 'SYNDIC_VIEW',
  voidPermission: 'SYNDIC_EDIT',
  steps: spec.steps,
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    ...spec.template,
    closing: [spec.closing ?? spec.template.closing ?? SIGNATURE_PLACE, spec.legal ? LEGAL_NOTICE : '']
      .filter(Boolean)
      .join(' ')
  }
});

const CONVOQUE_PAR = [
  'Conseil syndical',
  'Syndic mandaté par le conseil syndical',
  'Président du conseil syndical',
  'Copropriétaires à titre exceptionnel'
];
const TYPE_AG = ['Ordinaire', 'Extraordinaire'];

// ---------------------------------------------------------------------------
// P1 : finances de la copropriété
// ---------------------------------------------------------------------------

const appelDeFonds = define({
  key: 'syndic-appel-de-fonds',
  label: 'Appel de fonds / de cotisations de copropriété',
  description:
    'Appel de cotisations de charges de copropriété adressé à un copropriétaire ou à l’ensemble des copropriétaires : période, échéance, nature des charges, base de répartition et modes de paiement.',
  keywords: [
    'appel de fonds',
    'appel de charges',
    'cotisation',
    'charges de copropriété',
    'syndic',
    'échéance',
    'tantièmes'
  ],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire (facultatif : sinon appel pour tous les lots)', false),
    {
      kind: 'form',
      key: 'appel',
      label: 'Appel de fonds',
      fields: [
        fld('select', 'periodicite', 'Périodicité', {
          required: true,
          default: 'Mensuelle (cotisation ordinaire)',
          options: options([
            'Mensuelle (cotisation ordinaire)',
            'Trimestrielle',
            'Semestrielle',
            'Annuelle',
            'Appel spécial grosses réparations'
          ])
        }),
        fld('text', 'periode', 'Période appelée', {
          required: true,
          placeholder: 'Ex. Janvier 2027, ou 1er trimestre 2027'
        }),
        fld('date', 'dateEcheance', 'Date d’échéance', { required: true }),
        fld('multiselect', 'natureAppel', 'Nature des charges', {
          required: true,
          allowOther: true,
          options: options([
            'Eau parties communes',
            'Électricité parties communes',
            'Gardiennage et sécurité',
            'Nettoyage et entretien',
            'Espaces verts',
            'Ascenseur',
            'Ramassage des ordures',
            'Assurance de l’immeuble',
            'Honoraires du syndic',
            'Fonds de travaux',
            'Groupe électrogène et carburant',
            'Petites réparations'
          ])
        }),
        fld('money', 'montantAppel', 'Montant à payer (si forfait)'),
        fld('select', 'baseCalcul', 'Base de répartition', {
          required: true,
          default: 'Tantièmes de charges',
          options: options(['Tantièmes de charges', 'Forfait par lot', 'Surface', 'Parts égales'])
        }),
        fld('text', 'resolutionRef', 'Résolution d’assemblée générale de référence'),
        fld('multiselect', 'modesPaiement', 'Modes de paiement acceptés', {
          required: true,
          allowOther: true,
          options: options([
            'Virement sur le compte du syndicat',
            'Chèque',
            'Espèces contre reçu',
            'Mobile money',
            'Prélèvement'
          ])
        }),
        fld('text', 'penaliteRetard', 'Mention de pénalité de retard')
      ]
    }
  ],
  template: {
    title: 'Appel de fonds de copropriété',
    subtitle: 'Période : {{values.periode}} — échéance le {{values.dateEcheance | date}}',
    sections: [
      syndicSection(),
      coOwnerSection('Destinataire', false),
      section(
        'Destinataires',
        [para('Le présent appel est adressé à l’ensemble des copropriétaires, à proportion de leurs lots.')],
        blank('coOwner.id')
      ),
      section('Objet', [
        para(
          'Le syndic appelle, au titre des charges de la copropriété {{syndicate.name}}, la contribution due pour la période « {{values.periode}} » ({{values.periodicite}}). Le règlement est attendu au plus tard le {{values.dateEcheance | date}}.'
        ),
        para(
          'Cet appel est émis en application de la décision d’assemblée générale suivante : {{values.resolutionRef}}.',
          filled('values.resolutionRef')
        )
      ]),
      section('Détail de l’appel', [
        kv([
          { label: 'Nature des charges', value: '{{values.natureAppel | list}}' },
          { label: 'Base de répartition', value: '{{values.baseCalcul}}' },
          ...moneyRows('Montant appelé', 'values.montantAppel', 'Selon la quote-part du lot'),
          { label: 'Solde antérieur éventuel', value: 'À reporter le cas échéant' },
          ...moneyRows('Total à régler', 'values.montantAppel', 'À calculer selon la quote-part du lot')
        ])
      ]),
      section('Modalités de paiement', [
        para('Le règlement peut être effectué par : {{values.modesPaiement | list}}.'),
        para('Merci de rappeler le numéro de lot et la période sur tout règlement.')
      ]),
      section('Retard de paiement', [
        para('À défaut de règlement à l’échéance : {{values.penaliteRetard}}.', filled('values.penaliteRetard')),
        para(
          'À défaut de règlement à l’échéance, le syndic pourra engager les mesures de recouvrement prévues par le règlement de copropriété et par la réglementation en vigueur.',
          blank('values.penaliteRetard')
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const budgetPrevisionnel = define({
  key: 'syndic-budget-previsionnel',
  label: 'Budget prévisionnel de la copropriété',
  description:
    'Budget prévisionnel d’un exercice soumis à l’assemblée générale : postes de dépenses, montants, total, cotisation moyenne par lot, comparaison avec l’exercice précédent et rémunération du syndic.',
  keywords: [
    'budget',
    'budget prévisionnel',
    'exercice',
    'postes de dépenses',
    'cotisation',
    'copropriété',
    'assemblée générale'
  ],
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'budget',
      label: 'Budget',
      fields: [
        fld('text', 'exercice', 'Exercice budgété', { required: true, placeholder: 'Ex. Exercice 2027' }),
        fld('multiselect', 'postes', 'Postes de dépenses', {
          required: true,
          allowOther: true,
          options: options([
            'Eau',
            'Électricité',
            'Gardiennage',
            'Nettoyage',
            'Ascenseur',
            'Espaces verts',
            'Ordures',
            'Assurance',
            'Réparations courantes',
            'Rémunération du syndic',
            'Frais bancaires',
            'Fonds de travaux',
            'Provision pour impayés'
          ])
        }),
        fld('textarea', 'montantsParPoste', 'Montant par poste', {
          required: true,
          placeholder: 'Un poste par ligne : Eau — 1 200 000 FCFA'
        }),
        fld('money', 'totalBudget', 'Total du budget'),
        fld('money', 'cotisationMensuelleType', 'Cotisation mensuelle moyenne par lot'),
        fld('checkbox', 'comparaisonN1', 'Inclure la comparaison avec l’exercice précédent', { default: true }),
        fld('number', 'partSyndic', 'Rémunération du syndic (% des cotisations)')
      ]
    }
  ],
  template: {
    title: 'Budget prévisionnel de la copropriété',
    subtitle: '{{values.exercice}}',
    sections: [
      syndicSection(),
      section('Postes de dépenses retenus', [para('{{values.postes | list}}.')]),
      section('Montants prévus par poste', [para('{{values.montantsParPoste}}')]),
      section(
        'Comparaison avec l’exercice précédent',
        [
          table(
            ['Poste', 'Budget prévu', 'Réalisé exercice précédent', 'Écart'],
            range(12).map(index => [`{{values.postes.${index} | default:}}`, '', '', ''])
          )
        ],
        filled('values.comparaisonN1')
      ),
      section('Totaux', [
        kv([
          {
            label: 'Total du budget',
            value: '{{values.totalBudget | money}} FCFA',
            showIf: filled('values.totalBudget')
          },
          {
            label: 'Cotisation mensuelle moyenne par lot',
            value: '{{values.cotisationMensuelleType | money}} FCFA',
            showIf: filled('values.cotisationMensuelleType')
          },
          {
            label: 'Rémunération du syndic',
            value: '{{values.partSyndic}} % des cotisations',
            showIf: filled('values.partSyndic')
          }
        ])
      ]),
      section('Hypothèses et adoption', [
        para(
          'La rémunération du syndic s’inscrit dans la limite fixée par la réglementation en vigueur et par la décision de l’assemblée générale. Ce budget est soumis au vote de l’assemblée générale après avis du conseil syndical.'
        ),
        para('Avis du conseil syndical : ………………………………………………………………………………………………')
      ])
    ],
    signatures: [SYNDIC_SIGNATURE, { role: 'Pour le conseil syndical' }]
  }
});

const SITUATION_A_JOUR = 'À jour';
const SITUATION_SOLDE = 'Solde dû (à préciser)';
const SITUATION_CONTESTATION = 'Contestation en cours';

const attestationNonRedevance = define({
  key: 'syndic-attestation-non-redevance',
  label: 'Attestation de non-redevance / quitus de charges',
  description:
    'Attestation délivrée par le syndic à un copropriétaire sur sa situation de charges à une date donnée : à jour, solde dû ou contestation en cours, avec durée de validité.',
  keywords: ['non-redevance', 'quitus', 'attestation', 'charges', 'copropriétaire', 'solde', 'vente', 'mutation'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire', true),
    {
      kind: 'form',
      key: 'attestation',
      label: 'Attestation',
      fields: [
        fld('date', 'dateArrete', 'Arrêté des comptes au', { required: true, prefill: 'today' }),
        fld('select', 'motif', 'Motif de la demande', {
          required: true,
          allowOther: true,
          options: options([
            'Vente du lot',
            'Mutation ou donation',
            'Dossier de location',
            'Dossier bancaire',
            'Candidature au conseil syndical',
            'Autre'
          ])
        }),
        fld('select', 'situation', 'Situation', {
          required: true,
          options: options([SITUATION_A_JOUR, SITUATION_SOLDE, SITUATION_CONTESTATION])
        }),
        fld('money', 'soldeDu', 'Solde dû', { showIf: { field: 'situation', equals: SITUATION_SOLDE } }),
        fld('number', 'validiteJours', 'Validité (jours)', { default: 30 })
      ]
    }
  ],
  template: {
    title: 'Attestation de non-redevance de charges',
    subtitle: '{{syndicate.name}}',
    sections: [
      syndicSection('Syndic et copropriété'),
      coOwnerSection('Copropriétaire concerné', true),
      section('Attestation', [
        para(
          'Le syndic de la copropriété {{syndicate.name}} certifie, au vu de la comptabilité du syndicat des copropriétaires arrêtée au {{values.dateArrete | date}}, la situation de {{coOwner.fullName}} au regard des charges de copropriété.'
        ),
        para(
          'À cette date, le copropriétaire est à jour du paiement de ses charges et cotisations : aucune somme n’est due au syndicat des copropriétaires.',
          is('values.situation', SITUATION_A_JOUR)
        ),
        para(
          'À cette date, le copropriétaire reste redevable au syndicat des copropriétaires de la somme de {{values.soldeDu | money}} FCFA au titre des charges et cotisations.',
          { all: [is('values.situation', SITUATION_SOLDE), filled('values.soldeDu')] }
        ),
        para(
          'À cette date, un solde reste dû au syndicat des copropriétaires au titre des charges et cotisations ; son montant est à préciser.',
          { all: [is('values.situation', SITUATION_SOLDE), blank('values.soldeDu')] }
        ),
        para(
          'À cette date, une contestation portant sur les charges est en cours : la présente attestation ne vaut pas constat d’apurement du compte.',
          is('values.situation', SITUATION_CONTESTATION)
        ),
        para('Cette attestation est délivrée à la demande de l’intéressé pour : {{values.motif}}.')
      ]),
      section('Validité', [
        para(
          'La présente attestation est valable {{values.validiteJours | default:30}} jours à compter de sa date de délivrance.'
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const avisCoproprietaires = define({
  key: 'syndic-avis-coproprietaires',
  label: 'Avis aux copropriétaires',
  description:
    'Avis d’information à afficher ou diffuser aux copropriétaires : coupure d’eau ou d’électricité, rappel du règlement, rappel de paiement, sécurité, réunion, changement de gardien.',
  keywords: ['avis', 'affichage', 'information', 'copropriétaires', 'coupure', 'rappel', 'communiqué'],
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'avis',
      label: 'Avis',
      fields: [
        fld('text', 'objet', 'Objet', { required: true }),
        fld('select', 'typeAvis', 'Type d’avis', {
          required: true,
          allowOther: true,
          options: options([
            'Information générale',
            'Coupure d’eau',
            'Coupure d’électricité',
            'Rappel du règlement',
            'Rappel de paiement',
            'Rappel de sécurité',
            'Désinsectisation ou dératisation',
            'Annonce de réunion',
            'Changement de gardien'
          ])
        }),
        fld('textarea', 'message', 'Message', { required: true }),
        fld('date', 'dateEffet', 'Date d’effet')
      ]
    }
  ],
  template: {
    title: 'Avis aux copropriétaires',
    subtitle: '{{values.objet}}',
    sections: [
      section(undefined, [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Type d’avis', value: '{{values.typeAvis}}' },
          { label: 'Date d’effet', value: '{{values.dateEffet | date}}', showIf: filled('values.dateEffet') }
        ])
      ]),
      section('Message', [para('{{values.message}}')]),
      section('Contact', [para('Pour toute information, le syndic reste à votre disposition.'), kv(SYNDIC_ROWS)])
    ],
    signatures: [SYNDIC_SIGNATURE],
    closing: 'Affiché et diffusé le {{today | date}}.'
  }
});

const avisTravaux = define({
  key: 'syndic-avis-travaux',
  legal: true,
  label: 'Avis de travaux / d’affichage',
  description:
    'Avis affiché dans l’immeuble avant des travaux : nature, zones concernées, dates, entreprise, gênes prévues, horaires de chantier et consignes de sécurité.',
  keywords: ['avis de travaux', 'affichage', 'travaux', 'chantier', 'ravalement', 'coupure', 'gênes', 'copropriété'],
  steps: [
    syndicateStep,
    entityStep('vendor', 'Entreprise intervenante (facultatif)'),
    {
      kind: 'form',
      key: 'travaux',
      label: 'Travaux',
      fields: [
        fld('multiselect', 'natureTravaux', 'Nature des travaux', {
          required: true,
          allowOther: true,
          options: options([
            'Ravalement de façade',
            'Peinture des parties communes',
            'Toiture et étanchéité',
            'Ascenseur',
            'Plomberie',
            'Électricité',
            'Château d’eau ou groupe hydrophore',
            'Assainissement',
            'Espaces verts',
            'Sécurité et portail',
            'Nettoyage de citerne'
          ])
        }),
        fld('date', 'dateDebut', 'Début', { required: true }),
        fld('date', 'dateFin', 'Fin prévue'),
        fld('text', 'zonesConcernees', 'Zones concernées', { required: true }),
        fld('multiselect', 'gene', 'Gênes prévues', {
          allowOther: true,
          options: options([
            'Bruit',
            'Coupure d’eau',
            'Coupure d’électricité',
            'Accès limité',
            'Stationnement restreint'
          ])
        }),
        fld('text', 'horairesChantier', 'Horaires du chantier'),
        fld('text', 'referenceResolution', 'Décision d’assemblée générale de référence')
      ]
    }
  ],
  template: {
    title: 'Avis de travaux',
    subtitle: '{{values.natureTravaux | list}}',
    sections: [
      section('Nature et lieu', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Travaux', value: '{{values.natureTravaux | list}}' },
          { label: 'Zones concernées', value: '{{values.zonesConcernees}}' },
          {
            label: 'Décision de référence',
            value: '{{values.referenceResolution}}',
            showIf: filled('values.referenceResolution')
          }
        ])
      ]),
      section('Dates et horaires', [
        kv([
          { label: 'Début', value: '{{values.dateDebut | date}}' },
          { label: 'Fin prévue', value: '{{values.dateFin | date}}', showIf: filled('values.dateFin') },
          {
            label: 'Horaires du chantier',
            value: '{{values.horairesChantier}}',
            showIf: filled('values.horairesChantier')
          }
        ])
      ]),
      section(
        'Entreprise intervenante',
        [
          kv([
            { label: 'Entreprise', value: '{{vendor.name}}', showIf: filled('vendor.name') },
            { label: 'Téléphone', value: '{{vendor.phone}}', showIf: filled('vendor.phone') },
            { label: 'Spécialité', value: '{{vendor.specialty}}', showIf: filled('vendor.specialty') }
          ])
        ],
        filled('vendor.id')
      ),
      section(
        'Gênes prévues',
        [
          para(
            'Les occupants sont informés des désagréments suivants : {{values.gene | list}}. Le syndic remercie les résidents de leur compréhension.'
          )
        ],
        filled('values.gene')
      ),
      section('Consignes de sécurité', [
        list([
          'Ne pas pénétrer dans la zone de chantier balisée.',
          'Surveiller les enfants à proximité du chantier.',
          'Signaler au syndic toute situation dangereuse constatée.'
        ])
      ]),
      section('Contact', [kv(SYNDIC_ROWS)])
    ],
    signatures: [SYNDIC_SIGNATURE],
    closing: 'Affiché le {{today | date}}.'
  }
});

const contratSyndic = define({
  key: 'syndic-contrat-syndic',
  label: 'Contrat de syndic / mandat de syndic',
  description:
    'Contrat de mandat entre le syndicat des copropriétaires et le syndic : désignation, missions, rémunération, durée, compte bancaire séparé, responsabilité, résiliation et litiges.',
  keywords: ['contrat de syndic', 'mandat', 'syndic', 'rémunération', 'missions', 'copropriété', 'désignation'],
  legal: true,
  steps: [
    syndicateStep,
    entityStep('user', 'Représentant du syndic (facultatif)'),
    {
      kind: 'form',
      key: 'contrat',
      label: 'Contrat',
      fields: [
        fld('date', 'dateEffet', 'Date de prise d’effet', { required: true }),
        fld('number', 'dureeMois', 'Durée (mois)', { required: true, default: 12 }),
        fld('money', 'remuneration', 'Rémunération', { required: true }),
        fld('select', 'periodiciteRemuneration', 'Périodicité', {
          required: true,
          default: 'Mensuelle',
          options: options(['Mensuelle', 'Trimestrielle', 'Annuelle'])
        }),
        fld('text', 'referenceAgrement', 'Agrément ministériel / arrêté de désignation', { required: true }),
        fld('multiselect', 'missions', 'Missions confiées', {
          required: true,
          allowOther: true,
          options: options([
            'Secrétariat de l’assemblée générale',
            'Budget et comptabilité',
            'Recouvrement des cotisations',
            'Entretien des parties communes',
            'Gestion du personnel',
            'Exécution des décisions d’assemblée générale',
            'Représentation en justice',
            'Assurances',
            'Contrats de maintenance'
          ])
        }),
        fld('date', 'dateAgNomination', 'Date de l’assemblée générale de nomination', { required: true }),
        fld('textarea', 'conditionsResiliation', 'Conditions de résiliation')
      ]
    }
  ],
  template: {
    title: 'Contrat de syndic',
    subtitle: 'Mandat de gestion de la copropriété {{syndicate.name}}',
    sections: [
      section('Article 1 — Parties', [
        para('Entre les soussignés :'),
        kv([
          { label: 'Le syndicat des copropriétaires', value: '{{syndicate.name}}', showIf: filled('syndicate.name') },
          { label: 'Adresse de l’immeuble', value: '{{syndicate.address}}', showIf: filled('syndicate.address') },
          { label: 'Le syndic', value: '{{agency.name}}' },
          { label: 'Adresse du syndic', value: '{{agency.address}}', showIf: filled('agency.address') },
          { label: 'Représenté par', value: '{{user.fullName}}', showIf: filled('user.id') },
          { label: 'Représenté par', value: '{{actor.fullName}}', showIf: blank('user.id') }
        ])
      ]),
      section('Article 2 — Désignation et agrément', [
        para(
          'Le syndic est désigné par l’assemblée générale des copropriétaires du {{values.dateAgNomination | date}}. Il exerce ses fonctions au titre de l’agrément ou de l’arrêté de désignation suivant : {{values.referenceAgrement}}.'
        )
      ]),
      section('Article 3 — Missions', [
        para('Le syndic est chargé des missions suivantes, dans le respect du règlement de copropriété :'),
        para('{{values.missions | list}}.'),
        para('Il rend compte de sa gestion à l’assemblée générale et applique les décisions qu’elle prend.')
      ]),
      section('Article 4 — Rémunération', [
        kv([
          { label: 'Rémunération', value: '{{values.remuneration | money}} FCFA' },
          { label: 'Périodicité', value: '{{values.periodiciteRemuneration}}' }
        ]),
        para(
          'Cette rémunération respecte le plafond fixé par la réglementation en vigueur. Aucune autre somme ne peut être prélevée sans décision de l’assemblée générale.'
        )
      ]),
      section('Article 5 — Compte bancaire séparé', [
        para(
          'Les fonds du syndicat des copropriétaires sont déposés sur un compte bancaire ouvert au nom du syndicat et distinct du patrimoine du syndic. Le syndic ne mélange jamais ces fonds avec les siens.'
        )
      ]),
      section('Article 6 — Durée et renouvellement', [
        para(
          'Le présent contrat prend effet le {{values.dateEffet | date}} pour une durée de {{values.dureeMois}} mois. Il peut être renouvelé par décision expresse de l’assemblée générale.'
        )
      ]),
      section('Article 7 — Responsabilité', [
        para(
          'Le syndic répond de sa gestion et des fautes commises dans l’exercice de son mandat. Il souscrit les assurances de responsabilité nécessaires à son activité.'
        )
      ]),
      section('Article 8 — Résiliation', [
        para('{{values.conditionsResiliation}}', filled('values.conditionsResiliation')),
        para(
          'Le contrat peut être résilié par décision de l’assemblée générale ou par le syndic, moyennant un préavis écrit raisonnable, sans préjudice des dispositions de la réglementation en vigueur.',
          blank('values.conditionsResiliation')
        )
      ]),
      section('Article 9 — Litiges', [
        para(
          'Les parties s’efforcent de résoudre à l’amiable tout différend lié au présent contrat. À défaut, il est porté devant les juridictions compétentes du lieu de l’immeuble.'
        )
      ])
    ],
    signatures: [
      { role: 'Le syndic', name: '{{user.fullName}}', showIf: filled('user.id') },
      { role: 'Le syndic', name: '{{actor.fullName}}', showIf: blank('user.id') },
      { role: 'Pour le syndicat', name: '{{syndicate.name}}' }
    ]
  },
  closing: 'Fait en deux exemplaires originaux, le {{today | date}}.'
});

// ---------------------------------------------------------------------------
// P1 : assemblées générales
// ---------------------------------------------------------------------------

const convocationCommon = (kind: 'ordinaire' | 'extraordinaire'): EngineSection[] => [
  section('Auteur de la convocation', [
    kv([
      ...SYNDICATE_ROWS,
      { label: 'Convocation émise par', value: '{{values.convoquePar}}' },
      { label: 'Syndic', value: '{{agency.name}}' }
    ])
  ]),
  coOwnerSection('Destinataire', false),
  section('Destinataires', [para('À l’attention de l’ensemble des copropriétaires.')], blank('coOwner.id')),
  section('Date, heure et lieu', [
    para(
      kind === 'ordinaire'
        ? 'Les copropriétaires sont convoqués à l’assemblée générale ordinaire du syndicat des copropriétaires {{syndicate.name}}, qui se tiendra :'
        : 'Les copropriétaires sont convoqués à une assemblée générale EXTRAORDINAIRE du syndicat des copropriétaires {{syndicate.name}}, qui se tiendra :'
    ),
    kv([
      { label: 'Date', value: '{{values.dateAg | date}}' },
      { label: 'Heure', value: '{{values.heureAg}}' },
      { label: 'Lieu', value: '{{values.lieuAg}}' }
    ])
  ])
];

const convocationClosing: EngineSection[] = [
  section('Représentation par pouvoir', [
    para(
      'Tout copropriétaire qui ne peut assister à l’assemblée peut se faire représenter par un mandataire de son choix, muni d’un pouvoir écrit et signé, remis au syndic avant l’ouverture de la séance.'
    )
  ]),
  section('Quorum et seconde convocation', [
    para(
      'L’assemblée délibère valablement si le quorum prévu par le règlement de copropriété est atteint. À défaut, une seconde assemblée pourra être convoquée avec le même ordre du jour, dans les conditions fixées par le règlement de copropriété et la réglementation en vigueur.'
    )
  ]),
  section('Modalités de remise', [
    para('La présente convocation est remise par : {{values.modeDistribution | list}}.'),
    para(
      'Elle est adressée au moins {{values.delaiEnvoiJours}} jours avant la date de l’assemblée.',
      filled('values.delaiEnvoiJours')
    )
  ])
];

const convocationAgOrdinaire = define({
  key: 'syndic-convocation-ag-ordinaire',
  label: 'Convocation à l’assemblée générale ordinaire',
  description:
    'Convocation des copropriétaires à l’assemblée générale ordinaire : auteur, date, heure, lieu, ordre du jour numéroté, pièces jointes, consultation des pièces, pouvoir, quorum et seconde convocation.',
  keywords: [
    'convocation',
    'assemblée générale',
    'AG ordinaire',
    'ordre du jour',
    'copropriétaires',
    'syndic',
    'pouvoir'
  ],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Destinataire (facultatif : sinon envoi à tous les copropriétaires)', false),
    {
      kind: 'form',
      key: 'convocation',
      label: 'Convocation',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('text', 'heureAg', 'Heure', { required: true, default: '09:00' }),
        fld('text', 'lieuAg', 'Lieu de réunion', { required: true, prefill: 'syndicate.address' }),
        fld('select', 'convoquePar', 'Convocation émise par', {
          required: true,
          default: 'Conseil syndical',
          options: options(CONVOQUE_PAR)
        }),
        fld('text', 'exerciceConcerne', 'Exercice concerné', { required: true, placeholder: 'Ex. Exercice 2026' }),
        fld('multiselect', 'modeDistribution', 'Mode de remise', {
          required: true,
          allowOther: true,
          options: options([
            'Remise en main propre contre émargement',
            'Courrier recommandé avec accusé de réception',
            'E-mail avec accusé de lecture',
            'Message WhatsApp',
            'Affichage dans le hall',
            'Dépôt en boîte aux lettres'
          ])
        }),
        fld('multiselect', 'pointsOrdreJour', 'Points à l’ordre du jour', {
          required: true,
          allowOther: true,
          options: options([
            'Approbation des comptes de l’exercice',
            'Rapport du conseil syndical (commissaire aux comptes)',
            'Vote du budget prévisionnel',
            'Fixation des cotisations mensuelles ordinaires',
            'Cotisations spéciales pour grosses réparations',
            'Quitus au syndic',
            'Renouvellement ou désignation du syndic',
            'Fixation de la rémunération du syndic',
            'Désignation des membres du conseil syndical',
            'Travaux sur parties communes',
            'Contrats de maintenance (ascenseur, gardiennage, nettoyage)',
            'Point sur les impayés et recouvrement',
            'Questions diverses'
          ])
        }),
        fld('number', 'delaiEnvoiJours', 'Délai entre convocation et assemblée (jours)', { default: 15 }),
        fld('multiselect', 'piecesJointes', 'Pièces jointes', {
          allowOther: true,
          options: options([
            'Ordre du jour détaillé',
            'Comptes de l’exercice',
            'Projet de budget',
            'Modèle de pouvoir',
            'Bulletin de vote par correspondance',
            'Devis de travaux',
            'Projet de contrat de syndic',
            'Relevé individuel de charges'
          ])
        }),
        fld('text', 'lieuConsultationPieces', 'Lieu et horaires de consultation des pièces')
      ]
    }
  ],
  template: {
    title: 'Convocation à l’assemblée générale ordinaire',
    subtitle: '{{syndicate.name}} — exercice {{values.exerciceConcerne}}',
    sections: [
      ...convocationCommon('ordinaire'),
      section('Ordre du jour', [list(itemsOf('values.pointsOrdreJour'), true)]),
      section('Documents joints et consultation', [
        para(
          'Sont joints à la présente convocation : {{values.piecesJointes | list}}.',
          filled('values.piecesJointes')
        ),
        para(
          'Les pièces peuvent être consultées : {{values.lieuConsultationPieces}}.',
          filled('values.lieuConsultationPieces')
        )
      ]),
      ...convocationClosing
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const convocationAgExtraordinaire = define({
  key: 'syndic-convocation-ag-extraordinaire',
  label: 'Convocation à l’assemblée générale extraordinaire',
  description:
    'Convocation des copropriétaires à une assemblée générale extraordinaire : motif et justification de l’urgence, date, heure, lieu, ordre du jour limité au motif, documents joints et pouvoir.',
  keywords: [
    'convocation',
    'assemblée générale extraordinaire',
    'AG extraordinaire',
    'urgence',
    'copropriétaires',
    'motif'
  ],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Destinataire (facultatif : sinon envoi à tous les copropriétaires)', false),
    {
      kind: 'form',
      key: 'convocation',
      label: 'Convocation',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('text', 'heureAg', 'Heure', { required: true, default: '09:00' }),
        fld('text', 'lieuAg', 'Lieu de réunion', { required: true, prefill: 'syndicate.address' }),
        fld('select', 'convoquePar', 'Convocation émise par', {
          required: true,
          default: 'Conseil syndical',
          options: options(CONVOQUE_PAR)
        }),
        fld('multiselect', 'motifsAg', 'Motif(s) de l’assemblée extraordinaire', {
          required: true,
          allowOther: true,
          options: options([
            'Travaux de gros entretien ou de ravalement',
            'Cotisations spéciales pour grosses réparations',
            'Désignation ou destitution du syndic',
            'Modification du règlement de copropriété',
            'Modification de la liste ou de la répartition des charges',
            'Droit de surélévation ou de construction',
            'Action en justice',
            'Cession de parties communes',
            'Sinistre majeur',
            'Autre motif urgent'
          ])
        }),
        fld('textarea', 'exposeMotifs', 'Exposé des motifs', { required: true }),
        fld('checkbox', 'urgence', 'Caractère d’urgence', { default: false }),
        fld('number', 'delaiEnvoiJours', 'Délai de convocation (jours)'),
        fld('multiselect', 'modeDistribution', 'Mode de remise', {
          required: true,
          allowOther: true,
          options: options([
            'Remise en main propre contre émargement',
            'Courrier recommandé',
            'E-mail',
            'WhatsApp',
            'Affichage'
          ])
        }),
        fld('textarea', 'piecesJointes', 'Pièces jointes')
      ]
    }
  ],
  template: {
    title: 'Convocation à l’assemblée générale extraordinaire',
    subtitle: '{{syndicate.name}}',
    sections: [
      ...convocationCommon('extraordinaire'),
      section('Motif de la convocation', [
        para('Motif(s) : {{values.motifsAg | list}}.'),
        para('{{values.exposeMotifs}}'),
        para(
          'La convocation est émise en urgence, ce qui justifie un délai de convocation réduit.',
          filled('values.urgence')
        )
      ]),
      section('Ordre du jour', [
        para('L’ordre du jour est limité au(x) motif(s) ci-dessus :'),
        list(itemsOf('values.motifsAg'), true),
        para('Un projet de résolution est joint pour chaque point soumis au vote.')
      ]),
      section('Documents joints', [para('{{values.piecesJointes}}')], filled('values.piecesJointes')),
      ...convocationClosing
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const etatDepenses = define({
  key: 'syndic-etat-depenses',
  label: 'État des dépenses de la copropriété',
  description:
    'État des dépenses de la copropriété sur une période : tableau date, pièce, fournisseur, poste et montant, sous-totaux, total, visa du syndic et du conseil syndical.',
  keywords: [
    'état des dépenses',
    'dépenses',
    'comptabilité',
    'fournisseur',
    'poste de charges',
    'période',
    'copropriété'
  ],
  permission: 'SYNDIC_VIEW',
  steps: [
    syndicateStep,
    entityStep('vendor', 'Fournisseur (facultatif : filtre)'),
    {
      kind: 'form',
      key: 'etat',
      label: 'État des dépenses',
      fields: [
        fld('date', 'debut', 'Début de période', { required: true }),
        fld('date', 'fin', 'Fin de période', { required: true, prefill: 'today' }),
        fld('select', 'groupement', 'Regrouper par', {
          required: true,
          default: 'Poste de charges',
          options: options(['Poste de charges', 'Fournisseur', 'Mois'])
        }),
        fld('checkbox', 'inclurePieces', 'Mentionner les références des pièces', { default: true })
      ]
    }
  ],
  template: {
    title: 'État des dépenses de la copropriété',
    subtitle: 'Du {{values.debut | date}} au {{values.fin | date}}',
    sections: [
      section('Période', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Période', value: 'Du {{values.debut | date}} au {{values.fin | date}}' },
          { label: 'Regroupement', value: '{{values.groupement}}' },
          { label: 'Fournisseur', value: '{{vendor.name}}', showIf: filled('vendor.id') }
        ])
      ]),
      section('Détail des dépenses', [
        table(['Date', 'Pièce', 'Fournisseur', 'Poste', 'Montant'], blankRows(14, 5), filled('values.inclurePieces')),
        table(['Date', 'Fournisseur', 'Poste', 'Montant'], blankRows(14, 4), blank('values.inclurePieces'))
      ]),
      section('Sous-totaux et total', [
        table(['{{values.groupement}}', 'Sous-total'], [...blankRows(5, 2), ['TOTAL DES DÉPENSES', '']])
      ])
    ],
    signatures: [SYNDIC_SIGNATURE, { role: 'Visa du conseil syndical' }],
    closing:
      'État arrêté le {{today | date}}. Les lignes sont à compléter à partir de la comptabilité de la copropriété.'
  }
});

const PRESENCE_COLUMNS: { value: string; column: string }[] = [
  { value: 'lot', column: 'Lot' },
  { value: 'tantiemes', column: 'Tantièmes' },
  { value: 'situation-charges', column: 'Situation des charges' },
  { value: 'mandataire', column: 'Mandataire' },
  { value: 'signature', column: 'Signature' }
];

/** Une variante de tableau par combinaison de colonnes cochées (le moteur n'a pas de colonne conditionnelle). */
const presenceTables = (): EngineBlock[] =>
  range(2 ** PRESENCE_COLUMNS.length).map(mask => {
    const chosen = PRESENCE_COLUMNS.filter((_, bit) => (mask >> bit) & 1);
    const condition: EngineCondition = {
      all: PRESENCE_COLUMNS.map((col, bit) => {
        const includes: EngineCondition = { path: 'values.colonnes', includes: col.value };
        return (mask >> bit) & 1 ? includes : { not: includes };
      })
    };
    return table(
      ['N°', 'Nom du copropriétaire', ...chosen.map(col => col.column)],
      range(18).map(row => [String(row + 1), ...Array<string>(chosen.length + 1).fill('')]),
      condition
    );
  });

const feuillePresenceAg = define({
  key: 'syndic-feuille-presence-ag',
  label: 'Feuille de présence et d’émargement d’assemblée générale',
  description:
    'Feuille d’émargement de l’assemblée générale : tableau des copropriétaires avec lot, tantièmes, mandataire et signature, totaux présents et représentés, constat du quorum.',
  keywords: [
    'feuille de présence',
    'émargement',
    'assemblée générale',
    'quorum',
    'tantièmes',
    'présents',
    'représentés'
  ],
  permission: 'SYNDIC_VIEW',
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'presence',
      label: 'Feuille de présence',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('text', 'lieuAg', 'Lieu', { prefill: 'syndicate.address' }),
        fld('select', 'modeCalculQuorum', 'Base de calcul du quorum', {
          required: true,
          default: 'Tantièmes',
          options: options(['Tantièmes', 'Nombre de copropriétaires', 'Les deux'])
        }),
        // Valeurs techniques (jamais imprimées telles quelles : elles pilotent les colonnes du tableau).
        fld('multiselect', 'colonnes', 'Colonnes à imprimer', {
          default: ['lot', 'tantiemes', 'signature'],
          options: [
            { value: 'lot', label: 'Numéro de lot' },
            { value: 'tantiemes', label: 'Tantièmes' },
            { value: 'situation-charges', label: 'Situation des charges' },
            { value: 'mandataire', label: 'Mandataire' },
            { value: 'signature', label: 'Signature' }
          ]
        }),
        fld('checkbox', 'signalerDebiteurs', 'Signaler les copropriétaires non à jour', { default: true })
      ]
    }
  ],
  template: {
    title: 'Feuille de présence et d’émargement',
    subtitle: 'Assemblée générale du {{values.dateAg | date}}',
    sections: [
      section('Assemblée', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Date', value: '{{values.dateAg | date}}' },
          { label: 'Lieu', value: '{{values.lieuAg}}', showIf: filled('values.lieuAg') },
          { label: 'Base de calcul du quorum', value: '{{values.modeCalculQuorum}}' },
          { label: 'Syndic', value: '{{agency.name}}' }
        ])
      ]),
      section('Copropriétaires présents ou représentés', [
        ...presenceTables(),
        para(
          'Les copropriétaires qui ne sont pas à jour de leurs charges sont signalés par le syndic dans la marge (mention « non à jour »).',
          filled('values.signalerDebiteurs')
        )
      ]),
      section('Totaux et quorum', [
        table(
          ['Désignation', 'Nombre de copropriétaires', 'Tantièmes'],
          [
            ['Total des copropriétaires', '', ''],
            ['Présents', '', ''],
            ['Représentés', '', ''],
            ['Total présents et représentés', '', '']
          ]
        ),
        para('Le quorum est atteint / n’est pas atteint (rayer la mention inutile).')
      ])
    ],
    signatures: [SYNDIC_SIGNATURE, { role: 'Le président de séance' }, { role: 'Le secrétaire de séance' }],
    closing: 'Feuille arrêtée à l’ouverture de la séance.'
  }
});

const miseEnDemeureCharges = define({
  key: 'syndic-mise-en-demeure-charges',
  label: 'Mise en demeure de charges impayées',
  description:
    'Mise en demeure adressée à un copropriétaire débiteur : montant et période impayés, relances restées vaines, délai de règlement, conséquences et suites envisagées.',
  keywords: ['mise en demeure', 'charges impayées', 'recouvrement', 'copropriétaire', 'débiteur', 'impayés', 'syndic'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire débiteur', true),
    {
      kind: 'form',
      key: 'miseEnDemeure',
      label: 'Mise en demeure',
      fields: [
        fld('money', 'montantPrincipal', 'Principal dû', { required: true }),
        fld('text', 'periodeImpayee', 'Période concernée', { required: true }),
        fld('number', 'delaiJours', 'Délai de règlement (jours)', { required: true, default: 8 }),
        fld('multiselect', 'relancesPrecedentes', 'Relances antérieures', {
          options: options(['Appel téléphonique', 'SMS', 'E-mail', 'Courrier simple', 'Visite'])
        }),
        fld('money', 'penalites', 'Pénalités ou intérêts'),
        fld('multiselect', 'suiteEnvisagee', 'Suite en cas de non-paiement', {
          required: true,
          allowOther: true,
          options: options([
            'Action en recouvrement forcé',
            'Cabinet de recouvrement désigné par l’assemblée générale',
            'Intervention d’un huissier',
            'Arbitrage du ministère'
          ])
        }),
        fld('select', 'modeNotification', 'Mode de notification', {
          required: true,
          default: 'Courrier recommandé avec accusé',
          options: options([
            'Courrier recommandé avec accusé',
            'Acte d’huissier',
            'Remise en main propre contre décharge'
          ])
        })
      ]
    }
  ],
  template: {
    title: 'Mise en demeure de payer les charges de copropriété',
    subtitle: 'Notifiée par : {{values.modeNotification}}',
    sections: [
      syndicSection(),
      coOwnerSection('Destinataire', true, 'Copropriétaire débiteur'),
      section('Rappel', [
        para(
          'Vous êtes copropriétaire au sein de la copropriété {{syndicate.name}}. À ce titre, vous devez contribuer aux charges communes selon les appels de fonds régulièrement émis par le syndic.'
        ),
        para('Or, à ce jour, les sommes relatives à la période « {{values.periodeImpayee}} » restent impayées.'),
        para(
          'Malgré nos relances précédentes ({{values.relancesPrecedentes | list}}), restées sans effet, la situation n’a pas été régularisée.',
          filled('values.relancesPrecedentes')
        )
      ]),
      section('Sommes réclamées', [
        kv([
          {
            label: 'Principal dû — période : {{values.periodeImpayee}}',
            value: '{{values.montantPrincipal | money}} FCFA'
          },
          ...moneyRows('Pénalités ou intérêts', 'values.penalites', 'Néant')
        ]),
        para('Ces montants sont arrêtés à la date de la présente, sous réserve des règlements intervenus depuis.')
      ]),
      section('Mise en demeure', [
        para(
          'Par la présente, nous vous mettons en demeure de régler l’intégralité des sommes dues dans un délai de {{values.delaiJours}} jours à compter de la réception de ce courrier.'
        ),
        para(
          'À défaut de règlement dans ce délai, le syndic engagera, sans nouvel avis, la suite suivante : {{values.suiteEnvisagee | list}}. Les frais de recouvrement pourront être mis à votre charge dans les limites permises par la réglementation en vigueur.'
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const ordreDuJourAg = define({
  key: 'syndic-ordre-du-jour-ag',
  label: 'Ordre du jour et projet de résolutions',
  description:
    'Ordre du jour numéroté d’une assemblée générale avec projet de résolutions : libellé et enjeu, majorité requise et cases de vote pour, contre et abstention.',
  keywords: ['ordre du jour', 'résolutions', 'projet de résolutions', 'assemblée générale', 'vote', 'majorité'],
  legal: true,
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'ordreDuJour',
      label: 'Ordre du jour',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('select', 'typeAg', 'Type d’assemblée', {
          required: true,
          default: 'Ordinaire',
          options: options(TYPE_AG)
        }),
        fld('multiselect', 'resolutions', 'Résolutions', {
          required: true,
          allowOther: true,
          options: options([
            'Désignation du président et du secrétaire de séance',
            'Approbation des comptes',
            'Adoption du budget',
            'Fixation des cotisations mensuelles',
            'Quitus au syndic',
            'Désignation ou reconduction du syndic',
            'Rémunération du syndic',
            'Élection du conseil syndical',
            'Autorisation de travaux',
            'Contrat d’entretien ou de gardiennage',
            'Gestion du compte bancaire séparé',
            'Mandat de recouvrement contre un défaillant',
            'Modification du règlement',
            'Assurance de l’immeuble'
          ])
        }),
        fld('textarea', 'detailResolutions', 'Libellé et enjeu de chaque résolution', {
          required: true,
          placeholder: 'Une résolution par paragraphe : libellé, exposé des motifs, pièces de référence'
        }),
        fld('textarea', 'majoriteRequise', 'Majorité requise (par résolution)')
      ]
    }
  ],
  template: {
    title: 'Ordre du jour et projet de résolutions',
    subtitle: 'Assemblée générale {{values.typeAg | upper}} du {{values.dateAg | date}}',
    sections: [
      section('Références de l’assemblée', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Type d’assemblée', value: '{{values.typeAg}}' },
          { label: 'Date', value: '{{values.dateAg | date}}' },
          { label: 'Syndic', value: '{{agency.name}}' }
        ])
      ]),
      section('Ordre du jour', [list(itemsOf('values.resolutions'), true)]),
      section('Exposé des résolutions', [para('{{values.detailResolutions}}')]),
      section('Majorité requise', [para('{{values.majoriteRequise}}')], filled('values.majoriteRequise')),
      section('Projet de résolutions et votes', [
        para('Pour chaque résolution, le résultat du vote est consigné dans le tableau correspondant.'),
        ...perItem('values.resolutions', index => [
          bold(`Résolution n° ${index + 1} — {{values.resolutions.${index}}}`),
          table(['Pour', 'Contre', 'Abstention'], [['', '', '']])
        ])
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const PORTEE_LIBRE = 'Toutes les résolutions, libre vote';
const PORTEE_INSTRUCTIONS = 'Avec instructions de vote par résolution';
const PORTEE_UNE_AG = 'Cette assemblée seulement';
const PORTEE_REPRISE = 'Y compris assemblée reconvoquée';

const pouvoirAg = define({
  key: 'syndic-pouvoir-ag',
  label: 'Pouvoir (procuration) pour l’assemblée générale',
  description:
    'Pouvoir donné par un copropriétaire à un mandataire pour le représenter à l’assemblée générale : identité, étendue du pouvoir, instructions de vote et faculté de substitution.',
  keywords: ['pouvoir', 'procuration', 'mandataire', 'assemblée générale', 'représentation', 'copropriétaire', 'vote'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Mandant (copropriétaire)', true),
    {
      kind: 'form',
      key: 'pouvoir',
      label: 'Pouvoir',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('text', 'mandataire', 'Nom du mandataire'),
        fld('select', 'lienMandataire', 'Qualité du mandataire', {
          allowOther: true,
          options: options([
            'Autre copropriétaire',
            'Conjoint',
            'Membre de la famille',
            'Locataire',
            'Tiers de confiance',
            'Pouvoir laissé en blanc'
          ])
        }),
        fld('select', 'portee', 'Portée', {
          required: true,
          default: PORTEE_LIBRE,
          options: options([PORTEE_LIBRE, PORTEE_INSTRUCTIONS, PORTEE_UNE_AG, PORTEE_REPRISE])
        }),
        fld('checkbox', 'substitutionAutorisee', 'Substitution autorisée', { default: false }),
        fld('textarea', 'instructions', 'Instructions de vote', {
          showIf: { field: 'portee', equals: PORTEE_INSTRUCTIONS }
        })
      ]
    }
  ],
  template: {
    title: 'Pouvoir pour l’assemblée générale',
    subtitle: '{{syndicate.name}} — assemblée du {{values.dateAg | date}}',
    sections: [
      section('Mandant', [
        kv([...coOwnerRows('Je soussigné(e)'), ...SYNDICATE_ROWS]),
        para('Propriétaire au sein du syndicat des copropriétaires {{syndicate.name}}.')
      ]),
      section('Mandataire', [
        kv([
          { label: 'Donne pouvoir à', value: '{{values.mandataire}}', showIf: filled('values.mandataire') },
          { label: 'Qualité', value: '{{values.lienMandataire}}', showIf: filled('values.lienMandataire') }
        ]),
        para('Donne pouvoir à : ……………………………………………………………………………………', blank('values.mandataire'))
      ]),
      section('Étendue du pouvoir', [
        para(
          'Pour me représenter à l’assemblée générale du {{values.dateAg | date}} et prendre part, en mon nom, à toutes les délibérations et à tous les votes.'
        ),
        para(
          'Le mandataire vote librement sur l’ensemble des résolutions inscrites à l’ordre du jour.',
          is('values.portee', PORTEE_LIBRE)
        ),
        para(
          'Le mandataire vote conformément aux instructions suivantes : {{values.instructions}}',
          is('values.portee', PORTEE_INSTRUCTIONS)
        ),
        para('Le présent pouvoir ne vaut que pour cette assemblée.', is('values.portee', PORTEE_UNE_AG)),
        para(
          'Le présent pouvoir vaut également pour toute assemblée reconvoquée sur le même ordre du jour.',
          is('values.portee', PORTEE_REPRISE)
        ),
        para(
          'Le mandataire peut substituer un autre mandataire dans l’exercice du présent pouvoir.',
          filled('values.substitutionAutorisee')
        ),
        para('Le mandataire ne peut pas substituer un autre mandataire.', blank('values.substitutionAutorisee'))
      ]),
      section('Signature', [
        para('Fait à ……………………………………, le ……………………………………'),
        para('Signature précédée de la mention manuscrite « Bon pour pouvoir ».'),
        para('Document établi par le syndic {{agency.name}}.')
      ])
    ],
    signatures: [{ role: 'Le mandant', name: '{{coOwner.fullName}}' }, { role: 'Le mandataire' }]
  },
  closing: 'Pouvoir à remettre au syndic avant l’ouverture de la séance.'
});

const procesVerbalAg = define({
  key: 'syndic-proces-verbal-ag',
  label: 'Procès-verbal d’assemblée générale',
  description:
    'Procès-verbal d’assemblée générale : bureau de séance, quorum, résolutions et résultats des votes, décisions prises, questions diverses, signatures du président et du secrétaire.',
  keywords: ['procès-verbal', 'PV', 'assemblée générale', 'résolutions', 'votes', 'quorum', 'décisions'],
  legal: true,
  steps: [
    syndicateStep,
    entityStep('user', 'Secrétaire de séance — syndic (facultatif)'),
    {
      kind: 'form',
      key: 'pv',
      label: 'Procès-verbal',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('text', 'heureOuverture', 'Heure d’ouverture', { required: true }),
        fld('text', 'heureCloture', 'Heure de clôture'),
        fld('text', 'lieuAg', 'Lieu', { prefill: 'syndicate.address' }),
        fld('select', 'typeAg', 'Type', {
          required: true,
          default: 'Ordinaire',
          options: options(['Ordinaire', 'Extraordinaire', 'Seconde convocation'])
        }),
        fld('text', 'presidentSeance', 'Président de séance', { required: true }),
        fld('text', 'secretaire', 'Secrétaire de séance', { required: true, prefill: 'user.fullName' }),
        fld('checkbox', 'quorumAtteint', 'Quorum atteint', { required: true }),
        fld('number', 'tantiemesPresents', 'Tantièmes présents ou représentés'),
        fld('textarea', 'resultatsVotes', 'Résolutions et résultats (pour / contre / abstentions)', {
          required: true,
          placeholder: 'Résolution 1 : libellé — pour : …, contre : …, abstentions : … — adoptée ou rejetée'
        }),
        fld('multiselect', 'decisionsPrises', 'Principales décisions', {
          allowOther: true,
          options: options([
            'Comptes approuvés',
            'Budget voté',
            'Quitus donné',
            'Syndic désigné ou reconduit',
            'Conseil syndical élu',
            'Travaux votés',
            'Cotisations fixées',
            'Décision reportée'
          ])
        }),
        fld('textarea', 'questionsDiverses', 'Questions diverses')
      ]
    }
  ],
  template: {
    title: 'Procès-verbal d’assemblée générale',
    subtitle: '{{syndicate.name}} — assemblée {{values.typeAg}} du {{values.dateAg | date}}',
    sections: [
      section('Ouverture de la séance', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Date', value: '{{values.dateAg | date}}' },
          { label: 'Lieu', value: '{{values.lieuAg}}', showIf: filled('values.lieuAg') },
          { label: 'Type d’assemblée', value: '{{values.typeAg}}' },
          { label: 'Heure d’ouverture', value: '{{values.heureOuverture}}' },
          { label: 'Heure de clôture', value: '{{values.heureCloture}}', showIf: filled('values.heureCloture') },
          { label: 'Syndic', value: '{{agency.name}}' }
        ]),
        para(
          'L’assemblée a été régulièrement convoquée par le syndic, dans les formes et délais prévus par le règlement de copropriété et la réglementation en vigueur.'
        )
      ]),
      section('Bureau de séance', [
        kv([
          { label: 'Président de séance', value: '{{values.presidentSeance}}' },
          { label: 'Secrétaire de séance', value: '{{values.secretaire}}' }
        ])
      ]),
      section('Feuille de présence et quorum', [
        para(
          'Au vu de la feuille de présence, le quorum est atteint : l’assemblée peut valablement délibérer.',
          filled('values.quorumAtteint')
        ),
        para(
          'Au vu de la feuille de présence, le quorum n’est pas atteint : l’assemblée ne peut pas délibérer valablement et une nouvelle convocation est nécessaire.',
          blank('values.quorumAtteint')
        ),
        para('Tantièmes présents ou représentés : {{values.tantiemesPresents}}.', filled('values.tantiemesPresents'))
      ]),
      section('Résolutions et résultats des votes', [para('{{values.resultatsVotes}}')]),
      section(
        'Décisions principales',
        [list(itemsOf('values.decisionsPrises'), true)],
        filled('values.decisionsPrises')
      ),
      section('Questions diverses', [para('{{values.questionsDiverses}}')], filled('values.questionsDiverses')),
      section('Clôture', [
        para(
          'L’ordre du jour étant épuisé, la séance est levée. Une copie du présent procès-verbal est transmise aux copropriétaires et, conformément à la réglementation en vigueur, à l’autorité de tutelle compétente et à la mairie.'
        )
      ])
    ],
    signatures: [
      { role: 'Le président de séance', name: '{{values.presidentSeance}}' },
      { role: 'Le secrétaire de séance', name: '{{values.secretaire}}' },
      SYNDIC_SIGNATURE
    ]
  }
});

// ---------------------------------------------------------------------------
// P1 : charges individuelles
// ---------------------------------------------------------------------------

const SENS_COMPLEMENT = 'Complément à payer';
const SENS_AVOIR = 'Trop-perçu reporté';
const SENS_REVERSEMENT = 'Trop-perçu remboursé';
const SENS_NUL = 'Solde nul';

const regularisationCharges = define({
  key: 'syndic-regularisation-charges',
  label: 'Régularisation annuelle des charges de copropriété',
  description:
    'Décompte de régularisation des charges d’un exercice : charges réelles, cotisations versées, solde créditeur ou débiteur et modalités de règlement.',
  keywords: [
    'régularisation',
    'charges',
    'exercice',
    'décompte',
    'solde',
    'copropriétaire',
    'complément',
    'trop-perçu'
  ],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire (facultatif)', false),
    {
      kind: 'form',
      key: 'regularisation',
      label: 'Régularisation',
      fields: [
        fld('text', 'exercice', 'Exercice', { required: true, placeholder: 'Ex. Exercice 2026' }),
        fld('date', 'dateArrete', 'Date d’arrêté', { required: true, prefill: 'today' }),
        fld('money', 'chargesReelles', 'Total des charges réelles'),
        fld('money', 'cotisationsVersees', 'Cotisations déjà versées'),
        fld('select', 'sensSolde', 'Résultat', {
          options: options([SENS_COMPLEMENT, SENS_AVOIR, SENS_REVERSEMENT, SENS_NUL])
        }),
        fld('number', 'delaiPaiementJours', 'Délai de règlement (jours)', { default: 30 }),
        fld('textarea', 'commentaire', 'Observations')
      ]
    }
  ],
  template: {
    title: 'Régularisation annuelle des charges',
    subtitle: '{{values.exercice}} — arrêté au {{values.dateArrete | date}}',
    sections: [
      syndicSection(),
      coOwnerSection('Copropriétaire', false),
      section('Décompte', [
        kv([
          ...moneyRows('Total des charges réelles de l’exercice', 'values.chargesReelles', 'Non renseigné'),
          { label: 'Quote-part du lot', value: 'Selon les tantièmes du lot' },
          ...moneyRows('Cotisations déjà versées', 'values.cotisationsVersees', 'Non renseigné'),
          { label: 'Résultat', value: '{{values.sensSolde}}', showIf: filled('values.sensSolde') }
        ])
      ]),
      section('Solde et règlement', [
        para(
          'Le décompte fait apparaître un complément à payer, à régler dans un délai de {{values.delaiPaiementJours | default:30}} jours à compter de la présente.',
          is('values.sensSolde', SENS_COMPLEMENT)
        ),
        para(
          'Le décompte fait apparaître un trop-perçu, reporté sur les prochains appels de fonds.',
          is('values.sensSolde', SENS_AVOIR)
        ),
        para(
          'Le décompte fait apparaître un trop-perçu, qui sera remboursé au copropriétaire.',
          is('values.sensSolde', SENS_REVERSEMENT)
        ),
        para('Le décompte est soldé : aucune somme n’est due de part ni d’autre.', is('values.sensSolde', SENS_NUL))
      ]),
      section('Observations', [para('{{values.commentaire}}')], filled('values.commentaire')),
      section('Consultation des pièces', [
        para('Les pièces justificatives des charges peuvent être consultées auprès du syndic sur simple demande.')
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const NIVEAU_AMIABLE = 'Rappel amiable';
const NIVEAU_DEUXIEME = 'Deuxième relance';
const NIVEAU_DERNIER = 'Dernier avis avant mise en demeure';

const relanceCharges = define({
  key: 'syndic-relance-charges',
  label: 'Relance de charges de copropriété',
  description:
    'Relance graduée à un copropriétaire en retard de paiement : rappel amiable, deuxième relance ou dernier avis avant mise en demeure, avec montant dû et date limite.',
  keywords: ['relance', 'rappel', 'charges impayées', 'retard de paiement', 'copropriétaire', 'dernier avis', 'syndic'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire', true),
    {
      kind: 'form',
      key: 'relance',
      label: 'Relance',
      fields: [
        fld('select', 'niveauRelance', 'Niveau', {
          required: true,
          default: NIVEAU_AMIABLE,
          options: options([NIVEAU_AMIABLE, NIVEAU_DEUXIEME, NIVEAU_DERNIER])
        }),
        fld('money', 'montantDu', 'Montant dû', { required: true }),
        fld('text', 'echeancesImpayees', 'Échéances impayées', {
          required: true,
          placeholder: 'Ex. Octobre, novembre et décembre 2026'
        }),
        fld('date', 'dateLimite', 'Date limite de règlement', { required: true }),
        fld('select', 'canal', 'Canal', {
          default: 'Courrier',
          options: options(['Courrier', 'E-mail', 'SMS', 'WhatsApp'])
        })
      ]
    }
  ],
  template: {
    title: 'Relance de charges de copropriété',
    subtitle: '{{values.niveauRelance}}',
    sections: [
      syndicSection(),
      coOwnerSection('Destinataire', true),
      section('Objet', [
        para(
          'Sauf erreur ou omission de notre part, les échéances de charges de copropriété suivantes demeurent impayées : {{values.echeancesImpayees}}.'
        ),
        para(
          'Il s’agit d’un simple rappel : si vous avez déjà effectué ce règlement, nous vous prions de ne pas tenir compte de ce courrier.',
          is('values.niveauRelance', NIVEAU_AMIABLE)
        ),
        para(
          'Cette situation fait suite à un premier rappel resté sans réponse. Nous vous invitons à régulariser sans délai.',
          is('values.niveauRelance', NIVEAU_DEUXIEME)
        ),
        para(
          'Ce courrier constitue un dernier avis avant mise en demeure : à défaut de règlement, le syndic engagera la procédure de recouvrement.',
          is('values.niveauRelance', NIVEAU_DERNIER)
        )
      ]),
      section('Montant et échéance', [
        kv([
          { label: 'Montant dû', value: '{{values.montantDu | money}} FCFA' },
          { label: 'Date limite de règlement', value: '{{values.dateLimite | date}}' },
          { label: 'Canal d’envoi', value: '{{values.canal}}', showIf: filled('values.canal') }
        ]),
        para(
          'Le règlement peut être effectué auprès du syndic {{agency.name}} selon les modes de paiement habituels de la copropriété.'
        )
      ]),
      section('Avertissement', [
        para(
          'Passé le délai indiqué, des pénalités de retard et des frais de recouvrement pourront être appliqués conformément au règlement de copropriété et à la réglementation en vigueur.'
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const releveIndividuelCharges = define({
  key: 'syndic-releve-individuel-charges',
  label: 'Relevé individuel de charges d’un copropriétaire',
  description:
    'Relevé de compte d’un copropriétaire sur une période : appels de fonds, paiements reçus, solde et coordonnées de paiement.',
  keywords: ['relevé', 'compte copropriétaire', 'charges', 'appels', 'paiements', 'solde', 'copropriété'],
  permission: 'SYNDIC_VIEW',
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire', true),
    {
      kind: 'form',
      key: 'releve',
      label: 'Relevé',
      fields: [
        fld('date', 'debut', 'Début de période', { required: true }),
        fld('date', 'fin', 'Fin de période', { required: true, prefill: 'today' }),
        fld('checkbox', 'inclureDetail', 'Détail des appels et paiements', { default: true }),
        fld('checkbox', 'mentionRelance', 'Ajouter un rappel en cas de solde dû', { default: false })
      ]
    }
  ],
  template: {
    title: 'Relevé individuel de charges',
    subtitle: 'Du {{values.debut | date}} au {{values.fin | date}}',
    sections: [
      syndicSection(),
      coOwnerSection('Copropriétaire', true),
      section(
        'Appels de fonds',
        [table(['Date', 'Nature', 'Montant appelé'], blankRows(8, 3))],
        filled('values.inclureDetail')
      ),
      section(
        'Paiements reçus',
        [table(['Date', 'Mode de paiement', 'Montant payé'], blankRows(8, 3))],
        filled('values.inclureDetail')
      ),
      section('Solde', [
        table(['Total des appels', 'Total des paiements', 'Solde à la date du relevé'], [['', '', '']])
      ]),
      section(
        'Rappel',
        [
          para(
            'En cas de solde dû, nous vous prions de bien vouloir régulariser votre situation auprès du syndic dans les meilleurs délais.'
          )
        ],
        filled('values.mentionRelance')
      ),
      section('Coordonnées de paiement', [
        para('Règlement auprès du syndic {{agency.name}}, selon les modes de paiement de la copropriété.'),
        kv(SYNDIC_ROWS.filter(row => row.label !== 'Syndic'))
      ])
    ],
    signatures: [{ role: 'Le syndic (cachet)', name: '{{actor.fullName}}' }],
    closing: 'Relevé établi le {{today | date}}.'
  }
});

// ---------------------------------------------------------------------------
// P2
// ---------------------------------------------------------------------------

const DECISION_ACCORD = 'Accord';
const DECISION_RESERVES = 'Accord avec réserves';
const DECISION_REFUS = 'Refus';
const DECISION_RENVOI = 'Renvoi à l’assemblée générale';

const autorisationTravauxPrivatifs = define({
  key: 'syndic-autorisation-travaux-privatifs',
  label: 'Autorisation de travaux privatifs',
  description:
    'Décision du syndic sur une demande de travaux dans un lot privatif : accord, accord avec réserves, refus ou renvoi à l’assemblée générale, avec conditions, horaires et remise en état.',
  keywords: [
    'autorisation de travaux',
    'travaux privatifs',
    'copropriétaire',
    'lot',
    'climatiseur',
    'véranda',
    'syndic'
  ],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire demandeur', true),
    entityStep('vendor', 'Entreprise (facultatif)'),
    {
      kind: 'form',
      key: 'autorisation',
      label: 'Autorisation',
      fields: [
        fld('multiselect', 'natureTravaux', 'Nature des travaux', {
          required: true,
          allowOther: true,
          options: options([
            'Cloisons',
            'Climatiseur en façade',
            'Véranda',
            'Carrelage',
            'Salle de bain',
            'Cuisine',
            'Ouverture de baie',
            'Clôture de terrasse',
            'Antenne ou parabole',
            'Panneaux solaires',
            'Groupe électrogène'
          ])
        }),
        fld('select', 'decision', 'Décision', {
          required: true,
          options: options([DECISION_ACCORD, DECISION_RESERVES, DECISION_REFUS, DECISION_RENVOI])
        }),
        fld('textarea', 'conditions', 'Conditions'),
        fld('text', 'horaires', 'Horaires autorisés'),
        fld('date', 'dateDebut', 'Début'),
        fld('checkbox', 'assuranceExigee', 'Assurance de l’entreprise exigée', { default: true })
      ]
    }
  ],
  template: {
    title: 'Autorisation de travaux privatifs',
    subtitle: '{{values.natureTravaux | list}}',
    sections: [
      syndicSection(),
      coOwnerSection('Demandeur et lot concerné', true, 'Copropriétaire demandeur'),
      section('Description de la demande', [
        para(
          'Le copropriétaire a sollicité l’autorisation de réaliser, dans son lot, les travaux suivants : {{values.natureTravaux | list}}.'
        ),
        kv([
          { label: 'Entreprise', value: '{{vendor.name}}', showIf: filled('vendor.id') },
          { label: 'Début envisagé', value: '{{values.dateDebut | date}}', showIf: filled('values.dateDebut') }
        ])
      ]),
      section('Décision', [
        para('Le syndic donne son accord à la réalisation de ces travaux.', is('values.decision', DECISION_ACCORD)),
        para(
          'Le syndic donne son accord à la réalisation de ces travaux, sous réserve du respect des conditions ci-dessous.',
          is('values.decision', DECISION_RESERVES)
        ),
        para(
          'Le syndic refuse l’autorisation demandée : les travaux ne peuvent pas être entrepris en l’état.',
          is('values.decision', DECISION_REFUS)
        ),
        para(
          'La demande relève de l’assemblée générale des copropriétaires : elle sera inscrite à l’ordre du jour de la prochaine assemblée et aucun travail ne doit commencer avant sa décision.',
          is('values.decision', DECISION_RENVOI)
        )
      ]),
      section('Conditions', [
        para('{{values.conditions}}', filled('values.conditions')),
        kv([{ label: 'Horaires autorisés', value: '{{values.horaires}}', showIf: filled('values.horaires') }]),
        para(
          'L’entreprise intervenante doit justifier d’une assurance en cours de validité avant le début du chantier.',
          filled('values.assuranceExigee')
        )
      ]),
      section('Responsabilité et remise en état', [
        para(
          'Le copropriétaire reste responsable des dommages causés aux parties communes ou aux autres lots du fait des travaux. Il fait remettre en état, à ses frais, les parties communes éventuellement dégradées.'
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE, { role: 'Le copropriétaire', name: '{{coOwner.fullName}}' }]
  }
});

const bulletinVoteCorrespondance = define({
  key: 'syndic-bulletin-vote-correspondance',
  label: 'Bulletin de vote par correspondance',
  description:
    'Bulletin de vote par correspondance pour une assemblée générale : identité du votant, tableau résolution / pour / contre / abstention, date limite et mode de retour.',
  keywords: ['bulletin de vote', 'vote par correspondance', 'assemblée générale', 'résolutions', 'copropriétaire'],
  legal: true,
  permission: 'SYNDIC_EDIT',
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire votant', true),
    {
      kind: 'form',
      key: 'bulletin',
      label: 'Bulletin',
      fields: [
        fld('date', 'dateAg', 'Date de l’assemblée', { required: true }),
        fld('date', 'dateLimiteRetour', 'Date limite de retour', { required: true }),
        fld('textarea', 'resolutions', 'Résolutions à voter', {
          required: true,
          placeholder: 'Une résolution par ligne, dans l’ordre de l’ordre du jour'
        }),
        fld('multiselect', 'modeRetour', 'Modes de retour acceptés', {
          allowOther: true,
          options: options(['Dépôt au bureau du syndic', 'E-mail', 'Courrier recommandé'])
        })
      ]
    }
  ],
  template: {
    title: 'Bulletin de vote par correspondance',
    subtitle: '{{syndicate.name}} — assemblée du {{values.dateAg | date}}',
    sections: [
      syndicSection(),
      coOwnerSection('Identité du votant', true, 'Copropriétaire votant'),
      section('Résolutions soumises au vote', [para('{{values.resolutions}}')]),
      section('Mon vote', [
        para(
          'Cochez ou inscrivez une croix dans une seule colonne par résolution. Ne remplir que les lignes correspondant aux résolutions ci-dessus.'
        ),
        table(
          ['Résolution', 'Pour', 'Contre', 'Abstention'],
          range(10).map(index => [`Résolution n° ${index + 1}`, '', '', ''])
        ),
        para('Tantièmes du lot : ……………………'),
        para(
          'Le traitement d’une résolution sans instruction de vote est celui prévu par le règlement de copropriété et la réglementation en vigueur.'
        )
      ]),
      section('Retour du bulletin', [
        para('Le bulletin signé doit parvenir au syndic au plus tard le {{values.dateLimiteRetour | date}}.'),
        para('Modes de retour acceptés : {{values.modeRetour | list}}.', filled('values.modeRetour'))
      ])
    ],
    signatures: [{ role: 'Le copropriétaire votant', name: '{{coOwner.fullName}}' }],
    closing: 'Fait à ……………………………………, le ……………………………………'
  }
});

const carnetEntretien = define({
  key: 'syndic-carnet-entretien',
  label: 'Carnet d’entretien de l’immeuble',
  description:
    'Carnet d’entretien de l’immeuble : équipements suivis, interventions datées, entreprises, coûts et prochaines échéances, sur une période donnée.',
  keywords: ['carnet d’entretien', 'entretien', 'équipements', 'maintenance', 'ascenseur', 'immeuble', 'interventions'],
  permission: 'SYNDIC_VIEW',
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'carnet',
      label: 'Carnet d’entretien',
      fields: [
        fld('multiselect', 'equipements', 'Équipements suivis', {
          required: true,
          allowOther: true,
          options: options([
            'Ascenseur',
            'Groupe électrogène',
            'Pompe et surpresseur',
            'Citerne',
            'Toiture',
            'Extincteurs',
            'Portail automatique',
            'Éclairage commun',
            'Assainissement',
            'Climatisation commune',
            'Vidéosurveillance'
          ])
        }),
        fld('date', 'periodeDebut', 'Début', { required: true }),
        fld('date', 'periodeFin', 'Fin', { required: true, prefill: 'today' })
      ]
    }
  ],
  template: {
    title: 'Carnet d’entretien de l’immeuble',
    subtitle: 'Du {{values.periodeDebut | date}} au {{values.periodeFin | date}}',
    sections: [
      syndicSection('Identification de l’immeuble'),
      section('Équipements suivis', [
        table(
          ['Équipement', 'Entreprise ou contrat', 'Dernière visite', 'Prochaine échéance'],
          range(12).map(index => [`{{values.equipements.${index} | default:}}`, '', '', ''])
        )
      ]),
      section('Interventions datées', [
        table(['Date', 'Équipement', 'Nature de l’intervention', 'Entreprise', 'Coût'], blankRows(10, 5))
      ])
    ],
    signatures: [SYNDIC_SIGNATURE],
    closing: 'Carnet édité le {{today | date}}. Les interventions sont à reporter au fur et à mesure.'
  }
});

const certificatCopropriete = define({
  key: 'syndic-certificat-copropriete',
  label: 'Certificat de copropriétaire / de propriété',
  description:
    'Certificat délivré par le syndic attestant la qualité de copropriétaire : identité, lot, tantièmes, référence du titre foncier et usage du certificat.',
  keywords: ['certificat', 'copropriétaire', 'propriété', 'lot', 'tantièmes', 'titre foncier', 'attestation'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire', true),
    {
      kind: 'form',
      key: 'certificat',
      label: 'Certificat',
      fields: [
        fld('text', 'numeroLot', 'Numéro de lot', {
          required: true,
          prefill: 'coOwner.lotLabel',
          helpText: 'Prérempli avec les lots du copropriétaire ; à ajuster si le certificat ne concerne qu’un lot.'
        }),
        fld('number', 'tantiemes', 'Tantièmes'),
        fld('text', 'titreFoncier', 'Référence du titre foncier'),
        fld('select', 'usageCertificat', 'Usage', {
          options: options(['Banque', 'Administration', 'Assurance', 'Vente', 'Autre'])
        })
      ]
    }
  ],
  template: {
    title: 'Certificat de copropriétaire',
    subtitle: '{{syndicate.name}}',
    sections: [
      syndicSection('Syndicat et syndic'),
      coOwnerSection('Copropriétaire', true),
      section('Lot', [
        kv([
          { label: 'Lot', value: '{{values.numeroLot}}' },
          { label: 'Tantièmes', value: '{{values.tantiemes}}', showIf: filled('values.tantiemes') },
          { label: 'Titre foncier', value: '{{values.titreFoncier}}', showIf: filled('values.titreFoncier') }
        ])
      ]),
      section('Certification', [
        para(
          'Le syndic de la copropriété {{syndicate.name}} certifie que {{coOwner.fullName}} figure sur les registres du syndicat en qualité de copropriétaire du lot : {{values.numeroLot}}.'
        ),
        para(
          'Ce certificat est délivré pour servir et valoir ce que de droit, auprès de : {{values.usageCertificat}}.',
          filled('values.usageCertificat')
        ),
        para('Ce certificat est délivré pour servir et valoir ce que de droit.', blank('values.usageCertificat'))
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const compteRenduVisite = define({
  key: 'syndic-compte-rendu-visite',
  label: 'Compte rendu de visite de l’immeuble',
  description:
    'Compte rendu de visite des parties communes : zones visitées, anomalies constatées, actions recommandées et calendrier, avec signatures.',
  keywords: ['compte rendu', 'visite', 'immeuble', 'parties communes', 'anomalies', 'fissures', 'inspection'],
  steps: [
    syndicateStep,
    entityStep('user', 'Visiteur (facultatif)'),
    {
      kind: 'form',
      key: 'visite',
      label: 'Visite',
      fields: [
        fld('date', 'dateVisite', 'Date de visite', { required: true, prefill: 'today' }),
        fld('text', 'participants', 'Participants'),
        fld('multiselect', 'zones', 'Zones visitées', {
          required: true,
          allowOther: true,
          options: options([
            'Façade',
            'Toiture',
            'Escaliers',
            'Hall d’entrée',
            'Ascenseur',
            'Parking',
            'Citerne et surpresseur',
            'Local compteurs',
            'Local à ordures',
            'Espaces verts',
            'Clôture et portail',
            'Éclairage commun'
          ])
        }),
        fld('multiselect', 'anomalies', 'Anomalies constatées', {
          allowOther: true,
          options: options([
            'Fissures',
            'Infiltrations',
            'Défaut électrique',
            'Éclairage en panne',
            'Fuite d’eau',
            'Corrosion',
            'Défaut de propreté',
            'Sécurité défaillante',
            'Extincteur manquant ou périmé'
          ])
        }),
        fld('textarea', 'actionsRecommandees', 'Actions recommandées')
      ]
    }
  ],
  template: {
    title: 'Compte rendu de visite de l’immeuble',
    subtitle: 'Visite du {{values.dateVisite | date}}',
    sections: [
      section('Contexte', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Date de la visite', value: '{{values.dateVisite | date}}' },
          { label: 'Visiteur', value: '{{user.fullName}}', showIf: filled('user.id') },
          { label: 'Participants', value: '{{values.participants}}', showIf: filled('values.participants') },
          { label: 'Syndic', value: '{{agency.name}}' }
        ])
      ]),
      section('Zones visitées et état', [
        table(
          ['Zone', 'État (bon / à surveiller / défaillant)', 'Observations'],
          range(14).map(index => [`{{values.zones.${index} | default:}}`, '', ''])
        )
      ]),
      section('Anomalies constatées', [para('{{values.anomalies | list}}.')], filled('values.anomalies')),
      section('Actions recommandées', [para('{{values.actionsRecommandees}}')], filled('values.actionsRecommandees')),
      section('Calendrier', [table(['Action', 'Responsable', 'Échéance'], blankRows(4, 3))])
    ],
    signatures: [{ role: 'Le visiteur', name: '{{user.fullName}}', showIf: filled('user.id') }, SYNDIC_SIGNATURE]
  }
});

const constatTroublesVoisinage = define({
  key: 'syndic-constat-troubles-voisinage',
  label: 'Constat de troubles de voisinage',
  description:
    'Constat établi par le syndic sur des troubles de voisinage : nature, faits, témoins, parties concernées, mesures déjà prises et mesures demandées.',
  keywords: ['troubles de voisinage', 'constat', 'bruit', 'nuisances', 'plainte', 'copropriété', 'incivilité'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Auteur présumé du trouble (facultatif)', false),
    entityStep('contact', 'Plaignant (facultatif)'),
    {
      kind: 'form',
      key: 'constat',
      label: 'Constat',
      fields: [
        fld('date', 'dateConstat', 'Date du constat', { required: true, prefill: 'today' }),
        fld('multiselect', 'nature', 'Nature du trouble', {
          required: true,
          allowOther: true,
          options: options([
            'Bruit excessif',
            'Musique tardive',
            'Odeurs',
            'Infiltration d’eau',
            'Animaux',
            'Encombrement des parties communes',
            'Stationnement gênant',
            'Activité commerciale non autorisée',
            'Dépôt d’ordures',
            'Incivilité',
            'Atteinte à la sécurité'
          ])
        }),
        fld('textarea', 'descriptionFaits', 'Description des faits', { required: true }),
        fld('text', 'temoins', 'Témoins'),
        fld('multiselect', 'mesuresPrises', 'Mesures déjà prises', {
          allowOther: true,
          options: options([
            'Entretien verbal',
            'Courrier d’avertissement',
            'Médiation du conseil syndical',
            'Arbitrage du ministère'
          ])
        })
      ]
    }
  ],
  template: {
    title: 'Constat de troubles de voisinage',
    subtitle: 'Constat du {{values.dateConstat | date}}',
    sections: [
      section('Date, lieu et constatant', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Date du constat', value: '{{values.dateConstat | date}}' },
          { label: 'Constat établi par', value: '{{actor.fullName}}' },
          { label: 'Syndic', value: '{{agency.name}}' }
        ])
      ]),
      coOwnerSection('Partie mise en cause', false, 'Copropriétaire mis en cause'),
      section(
        'Plaignant',
        [
          kv([
            { label: 'Nom', value: '{{contact.fullName}}', showIf: filled('contact.fullName') },
            { label: 'Téléphone', value: '{{contact.phone}}', showIf: filled('contact.phone') }
          ])
        ],
        filled('contact.id')
      ),
      section('Faits constatés', [
        para('Nature du trouble : {{values.nature | list}}.'),
        para('{{values.descriptionFaits}}'),
        para('Témoins : {{values.temoins}}.', filled('values.temoins'))
      ]),
      section('Mesures déjà prises', [para('{{values.mesuresPrises | list}}.')], filled('values.mesuresPrises')),
      section('Règles concernées et mesures demandées', [
        para(
          'Les faits décrits paraissent contraires aux règles de bon voisinage et au règlement de copropriété. Le syndic demande la cessation du trouble et le respect du règlement ; à défaut, il se réserve la possibilité de saisir l’assemblée générale ou les autorités compétentes.'
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE, { role: 'Le plaignant', name: '{{contact.fullName}}', showIf: filled('contact.id') }]
  }
});

const etatDate = define({
  key: 'syndic-etat-date',
  label: 'État daté (mutation d’un lot)',
  description:
    'État daté remis à l’occasion de la vente d’un lot : charges impayées, quote-part des travaux votés, fonds de réserve, procédures en cours, arrêté à une date donnée.',
  keywords: ['état daté', 'mutation', 'vente', 'lot', 'notaire', 'charges', 'fonds de réserve'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Vendeur (copropriétaire)', true),
    entityStep('contact', 'Acquéreur (facultatif)'),
    {
      kind: 'form',
      key: 'etatDate',
      label: 'État daté',
      fields: [
        fld('date', 'dateEtat', 'Date de l’état', { required: true, prefill: 'today' }),
        fld('text', 'notaire', 'Notaire destinataire'),
        fld('money', 'chargesCourantes', 'Charges courantes impayées'),
        fld('money', 'travauxVotes', 'Travaux votés non payés (quote-part)'),
        fld('money', 'fondsReserve', 'Quote-part du fonds de réserve ou de travaux'),
        fld('multiselect', 'procedures', 'Procédures en cours', {
          default: ['Aucune'],
          options: options([
            'Aucune',
            'Recouvrement de charges',
            'Contentieux du syndicat',
            'Sinistre assurance',
            'Arbitrage ministériel'
          ])
        }),
        fld('textarea', 'observations', 'Observations')
      ]
    }
  ],
  template: {
    title: 'État daté',
    subtitle: 'Mutation d’un lot — arrêté au {{values.dateEtat | date}}',
    sections: [
      syndicSection(),
      coOwnerSection('Vendeur', true, 'Vendeur'),
      section(
        'Acquéreur',
        [
          kv([
            { label: 'Acquéreur', value: '{{contact.fullName}}', showIf: filled('contact.fullName') },
            { label: 'Téléphone', value: '{{contact.phone}}', showIf: filled('contact.phone') }
          ])
        ],
        filled('contact.id')
      ),
      section('Destinataire', [para('Notaire : {{values.notaire}}.')], filled('values.notaire')),
      section('Situation financière du lot', [
        kv([
          ...moneyRows('Charges courantes impayées', 'values.chargesCourantes', 'Néant'),
          ...moneyRows('Travaux votés non payés (quote-part)', 'values.travauxVotes', 'Néant'),
          ...moneyRows('Quote-part du fonds de réserve ou de travaux', 'values.fondsReserve', 'Non renseignée')
        ])
      ]),
      section('Procédures en cours', [para('{{values.procedures | list}}.')], filled('values.procedures')),
      section('Observations', [para('{{values.observations}}')], filled('values.observations')),
      section('Certification', [
        para(
          'Le syndic certifie l’exactitude des informations ci-dessus à la date du {{values.dateEtat | date}}, d’après la comptabilité du syndicat des copropriétaires.'
        )
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const MODE_EXTRAIT = 'Extrait pour un copropriétaire';
const MODE_AVENANT = 'Projet d’avenant';
const MODE_LOCATAIRE = 'Copie remise à un locataire';

const extraitReglementCopropriete = define({
  key: 'syndic-extrait-reglement-copropriete',
  label: 'Extrait ou avenant au règlement de copropriété',
  description:
    'Extrait du règlement de copropriété remis à un copropriétaire ou à un locataire, ou projet d’avenant avec texte proposé, motif et vote requis.',
  keywords: ['règlement de copropriété', 'extrait', 'avenant', 'modification', 'copropriété', 'locataire'],
  legal: true,
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'reglement',
      label: 'Règlement de copropriété',
      fields: [
        fld('select', 'mode', 'Document', {
          required: true,
          default: MODE_EXTRAIT,
          options: options([MODE_EXTRAIT, MODE_AVENANT, MODE_LOCATAIRE])
        }),
        fld('multiselect', 'themes', 'Thèmes concernés', {
          required: true,
          allowOther: true,
          options: options([
            'Destination de l’immeuble',
            'Usage des parties privatives',
            'Parties communes',
            'Répartition des charges',
            'Travaux',
            'Nuisances et bon voisinage',
            'Animaux',
            'Stationnement',
            'Location meublée ou saisonnière',
            'Activité professionnelle',
            'Assurance',
            'Assemblée générale'
          ])
        }),
        fld('text', 'articlesVises', 'Articles du règlement visés', {
          placeholder: 'Ex. articles 5 à 8 du règlement de copropriété'
        }),
        fld('textarea', 'textePropose', 'Texte proposé (avenant)', { showIf: { field: 'mode', equals: MODE_AVENANT } })
      ]
    }
  ],
  template: {
    title: 'Règlement de copropriété',
    subtitle: '{{values.mode}}',
    sections: [
      syndicSection('Références du règlement'),
      section('Thèmes concernés', [
        para('Thèmes : {{values.themes | list}}.'),
        para('Articles visés : {{values.articlesVises}}.', filled('values.articlesVises'))
      ]),
      section(
        'Articles reproduits',
        [
          para('Texte des articles du règlement de copropriété reproduits ci-dessous :'),
          table(['Article', 'Texte reproduit'], blankRows(6, 2))
        ],
        { not: is('values.mode', MODE_AVENANT) }
      ),
      section(
        'Projet de modification',
        [
          para('{{values.textePropose}}', filled('values.textePropose')),
          para(
            'Ce projet d’avenant est soumis au vote de l’assemblée générale, à la majorité requise par le règlement de copropriété et par la réglementation en vigueur.'
          )
        ],
        is('values.mode', MODE_AVENANT)
      ),
      section(
        'Mention de remise',
        [
          para(
            'Document remis le {{today | date}} par le syndic {{agency.name}}. Il ne remplace pas le règlement de copropriété complet, seul opposable.'
          )
        ],
        { not: is('values.mode', MODE_AVENANT) }
      )
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

const ficheControlePartiesCommunes = define({
  key: 'syndic-fiche-controle-parties-communes',
  label: 'Fiche de contrôle des parties communes',
  description:
    'Fiche de contrôle périodique des parties communes : points contrôlés avec statut (OK, à surveiller, défaillant), observations et actions.',
  keywords: ['fiche de contrôle', 'parties communes', 'contrôle', 'ronde', 'propreté', 'extincteurs', 'gardien'],
  steps: [
    syndicateStep,
    entityStep('user', 'Contrôleur (facultatif)'),
    {
      kind: 'form',
      key: 'controle',
      label: 'Contrôle',
      fields: [
        fld('date', 'dateControle', 'Date', { required: true, prefill: 'today' }),
        fld('select', 'frequence', 'Fréquence', {
          default: 'Mensuelle',
          options: options(['Quotidienne', 'Hebdomadaire', 'Mensuelle', 'Trimestrielle'])
        }),
        fld('multiselect', 'points', 'Points de contrôle', {
          required: true,
          allowOther: true,
          options: options([
            'Propreté',
            'Éclairage',
            'Portail',
            'Interphone',
            'Ascenseur',
            'Extincteurs',
            'Issues de secours',
            'Ordures',
            'Espaces verts',
            'Fuites',
            'Nuisibles'
          ])
        }),
        fld('textarea', 'observations', 'Observations')
      ]
    }
  ],
  template: {
    title: 'Fiche de contrôle des parties communes',
    subtitle: 'Contrôle du {{values.dateControle | date}}',
    sections: [
      section('Date et contrôleur', [
        kv([
          ...SYNDICATE_ROWS,
          { label: 'Date', value: '{{values.dateControle | date}}' },
          { label: 'Fréquence', value: '{{values.frequence}}', showIf: filled('values.frequence') },
          { label: 'Contrôleur', value: '{{user.fullName}}', showIf: filled('user.id') },
          { label: 'Syndic', value: '{{agency.name}}' }
        ])
      ]),
      section('Points de contrôle', [
        table(
          ['Point de contrôle', 'OK', 'À surveiller', 'Défaillant', 'Remarque'],
          range(14).map(index => [`{{values.points.${index} | default:}}`, '', '', '', ''])
        )
      ]),
      section('Observations', [para('{{values.observations}}')], filled('values.observations')),
      section('Actions à mener', [table(['Action', 'Responsable', 'Échéance'], blankRows(3, 3))])
    ],
    signatures: [{ role: 'Le contrôleur', name: '{{user.fullName}}', showIf: filled('user.id') }, SYNDIC_SIGNATURE]
  }
});

const lettreMissionConseilSyndical = define({
  key: 'syndic-lettre-mission-conseil-syndical',
  label: 'Lettre de mission du conseil syndical',
  description:
    'Lettre de mission fixant la composition, la durée, les attributions, les pouvoirs de contrôle et la suppléance du conseil syndical, désigné par l’assemblée générale.',
  keywords: ['conseil syndical', 'lettre de mission', 'mandat', 'attributions', 'contrôle', 'copropriété'],
  legal: true,
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'mission',
      label: 'Mission',
      fields: [
        fld('textarea', 'membres', 'Membres désignés', {
          required: true,
          placeholder: 'Un membre par ligne, avec sa fonction'
        }),
        fld('number', 'dureeMandat', 'Durée du mandat (mois)', { required: true, default: 12 }),
        fld('multiselect', 'missions', 'Missions', {
          required: true,
          allowOther: true,
          options: options([
            'Contrôle de la gestion du syndic',
            'Contrôle des comptes (fait office de commissaire aux comptes)',
            'Avis sur les contrats et le personnel',
            'Suppléance du syndic en cas de carence',
            'Convocation de l’assemblée générale',
            'Suivi des travaux'
          ])
        }),
        fld('money', 'seuilDepenseAvis', 'Seuil de dépense soumis à son avis'),
        fld('date', 'dateAgDesignation', 'Date de l’assemblée générale de désignation', { required: true })
      ]
    }
  ],
  template: {
    title: 'Lettre de mission du conseil syndical',
    subtitle: '{{syndicate.name}}',
    sections: [
      syndicSection(),
      section('Composition', [
        para(
          'Par décision de l’assemblée générale du {{values.dateAgDesignation | date}}, le conseil syndical est composé de :'
        ),
        para('{{values.membres}}')
      ]),
      section('Durée', [
        para('Le mandat du conseil syndical est de {{values.dureeMandat}} mois à compter de sa désignation.')
      ]),
      section('Attributions', [
        para(
          'Le conseil syndical assiste et contrôle le syndic. Ses missions sont les suivantes : {{values.missions | list}}.'
        ),
        para(
          'Le syndic recueille l’avis du conseil syndical avant toute dépense supérieure à {{values.seuilDepenseAvis | money}} FCFA.',
          filled('values.seuilDepenseAvis')
        )
      ]),
      section('Pouvoirs de contrôle et communication des pièces', [
        para(
          'Le syndic met à la disposition du conseil syndical, sur demande, les pièces comptables, les contrats et les documents de gestion nécessaires à l’exercice de sa mission.'
        )
      ]),
      section('Suppléance du syndic', [
        para(
          'En cas de carence du syndic, le conseil syndical peut agir dans les conditions prévues par le règlement de copropriété et la réglementation en vigueur.'
        )
      ]),
      section('Compte rendu à l’assemblée générale', [
        para('Le conseil syndical rend compte de sa mission à l’assemblée générale annuelle.')
      ])
    ],
    signatures: [SYNDIC_SIGNATURE, { role: 'Le conseil syndical' }]
  }
});

const rapportConseilSyndical = define({
  key: 'syndic-rapport-conseil-syndical',
  label: 'Rapport du conseil syndical',
  description:
    'Rapport annuel du conseil syndical à l’assemblée générale : vérifications menées, avis sur les comptes, constats, recommandations et avis sur le quitus du syndic.',
  keywords: ['rapport', 'conseil syndical', 'commissaire aux comptes', 'quitus', 'comptes', 'exercice', 'avis'],
  steps: [
    syndicateStep,
    {
      kind: 'form',
      key: 'rapport',
      label: 'Rapport',
      fields: [
        fld('text', 'exercice', 'Exercice', { required: true, placeholder: 'Ex. Exercice 2026' }),
        fld('multiselect', 'verificationsFaites', 'Vérifications menées', {
          required: true,
          allowOther: true,
          options: options([
            'Pièces comptables',
            'Relevés bancaires',
            'Contrats fournisseurs',
            'Suivi des impayés',
            'Réalisation des travaux',
            'Compte bancaire séparé',
            'Plafond de rémunération du syndic'
          ])
        }),
        fld('select', 'avisComptes', 'Avis sur les comptes', {
          required: true,
          options: options(['Favorable', 'Favorable avec réserves', 'Défavorable'])
        }),
        fld('textarea', 'constats', 'Constats et recommandations', { required: true }),
        fld('select', 'avisQuitus', 'Avis sur le quitus', {
          options: options(['Quitus recommandé', 'Quitus non recommandé', 'À ajourner'])
        })
      ]
    }
  ],
  template: {
    title: 'Rapport du conseil syndical',
    subtitle: '{{syndicate.name}} — {{values.exercice}}',
    sections: [
      section('Exercice', [kv([...SYNDICATE_ROWS, { label: 'Exercice', value: '{{values.exercice}}' }])]),
      section('Travaux de vérification', [
        para('Le conseil syndical a vérifié : {{values.verificationsFaites | list}}.')
      ]),
      section('Avis sur les comptes', [
        para('Avis du conseil syndical sur les comptes de l’exercice : {{values.avisComptes}}.')
      ]),
      section('Constats et recommandations', [para('{{values.constats}}')]),
      section(
        'Avis sur le quitus',
        [para('Avis sur le quitus à donner au syndic : {{values.avisQuitus}}.')],
        filled('values.avisQuitus')
      )
    ],
    signatures: [{ role: 'Le président' }, { role: 'Les membres' }],
    closing: 'Rapport établi le {{today | date}} pour présentation à l’assemblée générale.'
  }
});

// ---------------------------------------------------------------------------
// P3
// ---------------------------------------------------------------------------

const attestationCoproprietaire = define({
  key: 'syndic-attestation-coproprietaire',
  label: 'Attestation de résidence / de qualité de copropriétaire',
  description:
    'Attestation courte délivrée par le syndic à un copropriétaire : résidence, occupation ou non-opposition de travaux, avec texte complémentaire libre.',
  keywords: ['attestation', 'résidence', 'copropriétaire', 'occupation', 'non-opposition', 'syndic'],
  legal: true,
  steps: [
    syndicateStep,
    coOwnerStep('Copropriétaire bénéficiaire', true),
    {
      kind: 'form',
      key: 'attestation',
      label: 'Attestation',
      fields: [
        fld('select', 'objet', 'Objet', {
          required: true,
          allowOther: true,
          options: options([
            'Attestation de résidence',
            'Attestation d’occupation',
            'Attestation de non-opposition de travaux'
          ])
        }),
        fld('textarea', 'texteLibre', 'Texte complémentaire')
      ]
    }
  ],
  template: {
    title: 'Attestation du syndic',
    subtitle: '{{values.objet}}',
    sections: [
      syndicSection(),
      coOwnerSection('Bénéficiaire', true),
      section('Attestation', [
        para(
          'Le syndic de la copropriété {{syndicate.name}} atteste que {{coOwner.fullName}} est copropriétaire au sein de la copropriété. Objet de l’attestation : {{values.objet}}.'
        ),
        para('{{values.texteLibre}}', filled('values.texteLibre')),
        para('La présente attestation est délivrée pour servir et valoir ce que de droit.')
      ])
    ],
    signatures: [SYNDIC_SIGNATURE]
  }
});

export const syndicDefinitions: DocumentDefinition[] = [
  // P1
  appelDeFonds,
  attestationNonRedevance,
  avisCoproprietaires,
  avisTravaux,
  budgetPrevisionnel,
  contratSyndic,
  convocationAgExtraordinaire,
  convocationAgOrdinaire,
  etatDepenses,
  feuillePresenceAg,
  miseEnDemeureCharges,
  ordreDuJourAg,
  pouvoirAg,
  procesVerbalAg,
  regularisationCharges,
  relanceCharges,
  releveIndividuelCharges,
  // P2
  autorisationTravauxPrivatifs,
  bulletinVoteCorrespondance,
  carnetEntretien,
  certificatCopropriete,
  compteRenduVisite,
  constatTroublesVoisinage,
  etatDate,
  extraitReglementCopropriete,
  ficheControlePartiesCommunes,
  lettreMissionConseilSyndical,
  rapportConseilSyndical,
  // P3
  attestationCoproprietaire
];
