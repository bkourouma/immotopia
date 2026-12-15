import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EngineTemplate,
  EntityKind,
  EntityStepDef,
  FieldDef,
  FieldType,
  FormStepDef,
  StepDef
} from '../types';

/**
 * Définitions de la catégorie « juridique » : projets de courriers, trames à transmettre à l'avocat ou au
 * commissaire de justice, fiches de dossier et actes amiables. Ce sont des MODÈLES INDICATIFS : aucun article
 * de loi n'y est cité, aucun délai ni préavis n'y est figé (chaque délai est un champ saisi par l'utilisateur,
 * à faire confirmer par son conseil). Les actes réservés (commandement de payer, sommation, constat) ne sont
 * jamais produits comme tels : le document est une trame ou un courrier de transmission.
 */

const PERMISSION = 'RENTAL_DOCUMENTS_GENERATE';
// Même séparation que locatif.ts : lire / télécharger = VIEW, annuler = EDIT.
const VIEW_PERMISSION = 'RENTAL_DOCUMENTS_VIEW';
const VOID_PERMISSION = 'RENTAL_DOCUMENTS_EDIT';

const MENTION_JURIDIQUE = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';
const DELAI_DUREE_HELP =
  'Saisir la durée seule (ex. : huit jours) : le point de départ est déjà indiqué dans le texte du document. À fixer selon le bail et la réglementation applicable ; à faire confirmer par votre conseil.';
const DELAI_HELP = 'À fixer selon le bail et la réglementation applicable ; à faire confirmer par votre conseil.';

type ParagraphBlock = Extract<EngineBlock, { type: 'paragraph' }>;
type KeyValueRow = { label: string; value: string; showIf?: EngineCondition };
type Cond = EngineCondition;
type TemplateInput = Omit<EngineTemplate, 'closing'> & { closing?: string };

// ---------------------------------------------------------------------------
// Options (le moteur affiche la VALEUR d'un select : la valeur est le libellé français)
// ---------------------------------------------------------------------------

const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const withoutAccents = (word: string) => word.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ');
/** Mots-clés avec et sans accents (recherche tolérante). */
const keywords = (...words: string[]) => Array.from(new Set(words.flatMap(word => [word, withoutAccents(word)])));

const MANQUEMENTS = [
  'Loyers ou charges impayés',
  'Troubles de voisinage (bruit, nuisances)',
  'Sous-location ou cession non autorisée',
  'Dégradations / mauvais entretien',
  'Changement de destination des lieux',
  'Travaux sans accord écrit',
  'Sur-occupation',
  'Activité professionnelle ou commerciale interdite',
  'Défaut d’assurance habitation',
  'Non-respect du règlement intérieur / de copropriété',
  'Animaux non autorisés',
  'Défaut de restitution des clés / des lieux',
  'Insalubrité causée par le locataire',
  'Activité illicite'
];

const PIECES_DOSSIER = [
  'Bail enregistré',
  'État des lieux d’entrée',
  'État des lieux de sortie',
  'Décompte des sommes dues',
  'Quittances',
  'Mises en demeure envoyées',
  'Accusés de réception / décharges',
  'Commandement de payer',
  'Constat de commissaire de justice',
  'Photographies',
  'Mandat de gestion',
  'Titre de propriété',
  'Pièce d’identité du bailleur',
  'Échanges (e-mails, WhatsApp)',
  'Devis / factures de réparation',
  'Acte de cautionnement',
  'Attestation d’assurance'
];

const MODES_ENVOI = [
  'Lettre recommandée avec accusé de réception',
  'Acte de commissaire de justice (ex-huissier)',
  'Remise en main propre contre décharge',
  'Courrier électronique (si accepté dans le bail)',
  'Copie par WhatsApp / SMS (information seule)'
];

const MODES_NOTIFICATION = [
  'Acte de commissaire de justice',
  'Lettre recommandée avec accusé de réception',
  'Remise contre décharge'
];

const NATURES_CREANCE = [
  'Loyers impayés',
  'Charges impayées',
  'Loyers et charges impayés',
  'Indemnités d’occupation',
  'Réparations locatives / dégradations',
  'Pénalités de retard',
  'Taxes et impôts à la charge du locataire',
  'Consommations (eau, électricité)',
  'Complément de dépôt de garantie'
];

const JURIDICTIONS = [
  'Juge des référés (tribunal compétent du lieu de l’immeuble)',
  'Juridiction statuant à bref délai (bail commercial / professionnel)',
  'Tribunal de première instance',
  'Section détachée',
  'Tribunal de commerce',
  'Autre (à préciser)'
];

// ---------------------------------------------------------------------------
// Conditions de gabarit
// ---------------------------------------------------------------------------

const filled = (path: string): Cond => ({ path, filled: true });
const blank = (path: string): Cond => ({ path, filled: false });
const equals = (path: string, value: string | boolean): Cond => ({ path, equals: value });
const all = (...conditions: Cond[]): Cond => ({ all: conditions });
const anyOf = (...conditions: Cond[]): Cond => ({ any: conditions });
/** Champ de formulaire renseigné / coché / égal à une valeur. */
const has = (key: string): Cond => filled(`values.${key}`);
const missing = (key: string): Cond => blank(`values.${key}`);
const checked = (key: string): Cond => equals(`values.${key}`, true);
const is = (key: string, value: string): Cond => equals(`values.${key}`, value);

// ---------------------------------------------------------------------------
// Blocs de gabarit
// ---------------------------------------------------------------------------

const para = (text: string, extra: Partial<Omit<ParagraphBlock, 'type' | 'text'>> = {}): ParagraphBlock => ({
  type: 'paragraph',
  text,
  align: 'justify',
  ...extra
});
const row = (label: string, value: string, showIf?: Cond): KeyValueRow =>
  showIf ? { label, value, showIf } : { label, value };
const kv = (rows: KeyValueRow[], showIf?: Cond): EngineBlock =>
  showIf ? { type: 'keyValue', rows, showIf } : { type: 'keyValue', rows };
const section = (heading: string | undefined, blocks: EngineBlock[], showIf?: Cond): EngineSection => ({
  ...(heading ? { heading } : {}),
  ...(showIf ? { showIf } : {}),
  blocks
});

/** Date de la lettre, alignée à droite (avec ou sans ville d'agence). */
const dateLine = (): ParagraphBlock[] => [
  para('Fait à {{agency.city}}, le {{values.dateDocument | date}}', { align: 'right', showIf: filled('agency.city') }),
  para('Le {{values.dateDocument | date}}', { align: 'right', showIf: blank('agency.city') })
];

/** Objet et appel, en tête du corps d'une lettre. */
const opening = (objet: string): EngineSection =>
  section(undefined, [
    ...dateLine(),
    para(`Objet : ${objet}`, { bold: true, align: 'left' }),
    para('Madame, Monsieur,', { align: 'left' })
  ]);

/** « Au nom du bailleur » : l'agence écrit pour le compte du bailleur (connu ou non). */
const pourCompte = (): ParagraphBlock[] => [
  para(
    'Le présent courrier est adressé, pour le compte du bailleur {{lease.ownerName}}, par l’agence {{agency.name}}, chargée de la gestion du bien.',
    { showIf: filled('lease.ownerName') }
  ),
  para(
    'Le présent courrier est adressé, pour le compte du bailleur, par l’agence {{agency.name}}, chargée de la gestion du bien.',
    {
      showIf: blank('lease.ownerName')
    }
  )
];

const RESERVE = para(
  'Le présent courrier est adressé sous réserve de tous les droits du bailleur, qui entend expressément les conserver, y compris pour les sommes qui deviendraient exigibles ultérieurement.'
);
const POLITESSE = para('Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.');
const SUITES_PRUDENTES =
  'À défaut de régularisation dans ce délai, le bailleur se réserve la faculté d’engager les procédures appropriées pour faire valoir ses droits, conformément aux stipulations du bail et à la réglementation en vigueur.';

interface PartiesOptions {
  heading?: string;
  tenantLabel?: string;
  /** Une étape `owner` existe : elle prime sur le bailleur inscrit au bail. */
  ownerStep?: boolean;
  /** Afficher le locataire (défaut : oui). */
  tenant?: boolean;
  /** Afficher le bien et le bail (défaut : oui). */
  bien?: boolean;
  extra?: KeyValueRow[];
}

/** Bloc « parties et références » : chaque ligne qui dépend d'une entité facultative est protégée. */
const partiesSection = (o: PartiesOptions = {}): EngineSection => {
  const tenantLabel = o.tenantLabel ?? 'Locataire';
  const noClient = blank('tenantClient.id');
  const ownerRows: KeyValueRow[] = o.ownerStep
    ? [
        row('Bailleur', '{{owner.fullName}}', filled('owner.fullName')),
        row('Bailleur', '{{lease.ownerName}}', all(blank('owner.id'), filled('lease.ownerName')))
      ]
    : [row('Bailleur', '{{lease.ownerName}}', filled('lease.ownerName'))];
  const tenantRows: KeyValueRow[] =
    o.tenant === false
      ? []
      : [
          row(tenantLabel, '{{tenantClient.fullName}}', filled('tenantClient.fullName')),
          row(tenantLabel, '{{lease.renterName}}', all(noClient, filled('lease.renterName'))),
          row('Adresse', '{{tenantClient.address}}', filled('tenantClient.address')),
          row('Adresse', '{{lease.renterAddress}}', all(noClient, filled('lease.renterAddress'))),
          row('Téléphone', '{{tenantClient.phone}}', filled('tenantClient.phone')),
          row('Téléphone', '{{lease.renterPhone}}', all(noClient, filled('lease.renterPhone')))
        ];
  const bienRows: KeyValueRow[] =
    o.bien === false
      ? []
      : [
          row('Bien concerné', '{{property.title}}', filled('property.title')),
          row('Adresse du bien', '{{property.address}}', filled('property.address')),
          row('Bail n°', '{{lease.number}}', filled('lease.number')),
          row('Date de début du bail', '{{lease.startDate | date}}', filled('lease.startDate'))
        ];
  return section(o.heading ?? 'Parties et références', [
    kv([
      ...ownerRows,
      row('Agence mandataire', '{{agency.name}}'),
      row('Adresse de l’agence', '{{agency.address}}', filled('agency.address')),
      ...tenantRows,
      ...bienRows,
      ...(o.extra ?? [])
    ])
  ]);
};

/** Signature du bailleur, ou à défaut de l'agence qui agit pour son compte. */
const bailleurSignatures = (role = 'Le bailleur ou son mandataire', withOwner = false): EngineSignature[] => [
  ...(withOwner ? [{ role, name: '{{owner.fullName}}', showIf: filled('owner.fullName') }] : []),
  {
    role,
    name: '{{lease.ownerName}}',
    showIf: withOwner ? all(blank('owner.id'), filled('lease.ownerName')) : filled('lease.ownerName')
  },
  {
    role,
    name: '{{agency.name}}',
    showIf: withOwner ? all(blank('owner.id'), blank('lease.ownerName')) : blank('lease.ownerName')
  }
];

const locataireSignatures = (role = 'Le locataire', extra?: Cond): EngineSignature[] => {
  const guard = (condition: Cond): Cond => (extra ? all(extra, condition) : condition);
  return [
    { role, name: '{{tenantClient.fullName}}', showIf: guard(filled('tenantClient.fullName')) },
    { role, name: '{{lease.renterName}}', showIf: guard(all(blank('tenantClient.id'), filled('lease.renterName'))) },
    { role, showIf: guard(all(blank('tenantClient.id'), blank('lease.renterName'))) }
  ];
};

// ---------------------------------------------------------------------------
// Étapes et champs
// ---------------------------------------------------------------------------

const entityStep = (
  key: string,
  entity: EntityKind,
  label: string,
  required: boolean,
  dependsOn?: string
): EntityStepDef => ({ kind: 'entity', key, entity, label, required, ...(dependsOn ? { dependsOn } : {}) });

const propertyStep = (required = false, label = 'Bien'): EntityStepDef =>
  entityStep('property', 'property', label, required);
/** Bail : filtré par le bien choisi quand l'étape `property` existe. */
const leaseStep = (required: boolean, label = 'Bail', withProperty = true): EntityStepDef =>
  entityStep('lease', 'lease', label, required, withProperty ? 'property' : undefined);
const tenantStep = (label = 'Locataire'): EntityStepDef => entityStep('tenantClient', 'tenantClient', label, false);
const ownerEntity = (label = 'Propriétaire', required = false): EntityStepDef =>
  entityStep('owner', 'owner', label, required);
const contactStep = (label: string, required = false): EntityStepDef =>
  entityStep('contact', 'contact', label, required);
const vendorStep = (label: string): EntityStepDef => entityStep('vendor', 'vendor', label, false);
const form = (key: string, label: string, fields: FieldDef[]): FormStepDef => ({ kind: 'form', key, label, fields });

const makeField =
  (type: FieldType) =>
  (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type, ...extra });
const text = makeField('text');
const textarea = makeField('textarea');
const number = makeField('number');
const money = makeField('money');
const date = makeField('date');
const check = makeField('checkbox');
const select = (key: string, label: string, labels: string[], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'select',
  options: options(labels),
  ...extra
});
const multi = (key: string, label: string, labels: string[], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'multiselect',
  options: options(labels),
  ...extra
});

const REQUIRED: Partial<FieldDef> = { required: true };
const dateDocumentField = (): FieldDef =>
  date('dateDocument', 'Date du document', { required: true, prefill: 'today' });
/** Délai : toujours saisi, jamais figé dans le gabarit. */
const delaiField = (key = 'delai', label = 'Délai accordé', extra: Partial<FieldDef> = {}): FieldDef =>
  text(key, label, {
    required: true,
    placeholder: 'ex. : huit jours',
    helpText: DELAI_DUREE_HELP,
    ...extra
  });

/** Rappel facultatif de la faculté de contester : le délai éventuel est saisi, jamais imprimé d'office. */
const contestationFields = (): FieldDef[] => [
  check('mentionContestation', 'Rappeler au locataire sa faculté de contester', { default: true }),
  text('delaiContestation', 'Délai de contestation à rappeler', {
    showIf: { field: 'mentionContestation', equals: true },
    placeholder: 'ex. : deux mois',
    helpText: DELAI_DUREE_HELP
  })
];
const contestationBlocks = (): ParagraphBlock[] => [
  para(
    'Vous disposez de la faculté de contester le présent courrier devant la juridiction compétente, dans le délai de {{values.delaiContestation}} à compter de sa réception, selon les conditions prévues par la réglementation en vigueur.',
    { showIf: has('delaiContestation') }
  ),
  para(
    'Vous disposez de la faculté de contester le présent courrier devant la juridiction compétente, dans les conditions et délais prévus par la réglementation en vigueur.',
    { showIf: missing('delaiContestation') }
  )
];

/** Six lignes d'échéances saisies (le moteur n'a ni calcul ni lignes répétées). */
const echeanceFields = (showIf?: FieldDef['showIf'], firstRequired = true): FieldDef[] => [
  ...[1, 2, 3, 4, 5, 6].flatMap(n => {
    const extra: Partial<FieldDef> = { ...(showIf ? { showIf } : {}), ...(n === 1 && firstRequired ? REQUIRED : {}) };
    return [
      date(`echeance${n}Date`, `Échéance ${n} : date`, extra),
      money(`echeance${n}Montant`, `Échéance ${n} : montant`, extra)
    ];
  }),
  textarea('echeancesSuite', 'Échéances suivantes (au-delà de six)', {
    ...(showIf ? { showIf } : {}),
    helpText: 'Une ligne par échéance : date et montant.'
  })
];
const echeanceRows = (): KeyValueRow[] =>
  [1, 2, 3, 4, 5, 6].map(n =>
    row(
      `Échéance ${n}`,
      `{{values.echeance${n}Date | date}} : {{values.echeance${n}Montant | money}}`,
      all(has(`echeance${n}Date`), has(`echeance${n}Montant`))
    )
  );

// ---------------------------------------------------------------------------
// Fabrique
// ---------------------------------------------------------------------------

interface Meta {
  key: string;
  label: string;
  description: string;
  keywords: string[];
}

/** Toute définition juridique porte la mention de validation par un professionnel du droit. */
const define = (meta: Meta, steps: StepDef[], template: TemplateInput): EngineDefinition => ({
  ...meta,
  categoryKey: 'juridique',
  requiredPermission: PERMISSION,
  viewPermission: VIEW_PERMISSION,
  voidPermission: VOID_PERMISSION,
  steps,
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    ...template,
    closing: `${template.closing ?? 'Établi le {{values.dateDocument | date}}.'} ${MENTION_JURIDIQUE}`
  }
});

const definitions: DocumentDefinition[] = [];

// ---------------------------------------------------------------------------
// P1 : congés, constat, échéancier, transmission
// ---------------------------------------------------------------------------

const MOTIFS_CONGE = [
  'Manquement : loyers impayés',
  'Manquement : autre obligation du bail',
  'Troubles graves de jouissance',
  'Dégradations',
  'Sous-location interdite',
  'Démolition / péril',
  'Travaux lourds incompatibles avec l’occupation',
  'Changement de destination',
  'Autre motif grave et légitime'
];

const NOTIFICATIONS_CONGE = [
  'Acte de commissaire de justice',
  'Lettre recommandée avec accusé de réception',
  'Remise contre décharge',
  'E-mail (si accepté)'
];

const congeMotifLegitime = define(
  {
    key: 'conge-motif-legitime-serieux',
    label: 'Congé pour motif légitime et sérieux (habitation)',
    description:
      'Projet de lettre de congé motivé adressée au locataire d’un bail d’habitation (manquement ou autre motif grave et légitime), avec exposé des faits, pièces, date d’effet et préavis saisis par vos soins. Projet à faire valider avant toute notification.',
    keywords: keywords(
      'congé',
      'congé motivé',
      'motif légitime',
      'motif sérieux',
      'motif grave',
      'non-reconduction',
      'résiliation du bail',
      'habitation',
      'manquement'
    )
  },
  [
    propertyStep(false, 'Logement'),
    leaseStep(true, 'Bail d’habitation'),
    tenantStep(),
    form('conge', 'Congé', [
      dateDocumentField(),
      select('motif', 'Motif invoqué', MOTIFS_CONGE, { required: true, allowOther: true }),
      textarea('exposeMotifs', 'Exposé détaillé des faits', { required: true }),
      textarea('pieces', 'Pièces justificatives'),
      date('dateEffet', 'Date d’effet envisagée du congé', { required: true }),
      delaiField('preavis', 'Durée du préavis', { placeholder: 'ex. : trois mois' }),
      select('notification', 'Mode de notification', NOTIFICATIONS_CONGE, {
        required: true,
        default: NOTIFICATIONS_CONGE[0]
      }),
      ...contestationFields()
    ])
  ],
  {
    title: 'Projet de congé motivé — bail d’habitation',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant toute notification',
    sections: [
      partiesSection(),
      opening('congé motivé du bail n° {{lease.number}}'),
      section('Bail concerné', [
        para('Vous occupez, en qualité de locataire, le bien désigné ci-dessus en vertu du bail n° {{lease.number}}.'),
        ...pourCompte()
      ]),
      section('Fondement', [
        para(
          'Le présent courrier est établi conformément aux stipulations du bail et à la réglementation en vigueur applicable aux baux d’habitation. Il vous informe de la décision du bailleur de mettre fin au bail pour le motif exposé ci-dessous.'
        )
      ]),
      section('Motif invoqué', [
        para('Motif invoqué : {{values.motif}}.'),
        para('Faits reprochés ou circonstances invoquées : {{values.exposeMotifs}}')
      ]),
      section('Pièces justificatives', [para('{{values.pieces}}')], has('pieces')),
      section('Date d’effet et préavis', [
        para(
          'Sous réserve du préavis applicable selon le bail et la réglementation, le congé prendrait effet le {{values.dateEffet | date}}. Durée de préavis retenue : {{values.preavis}}.'
        )
      ]),
      section('Faculté de contestation', contestationBlocks(), checked('mentionContestation')),
      section('Restitution des lieux', [
        para(
          'À la date d’effet du congé, vous êtes invité(e) à libérer les lieux, à restituer les clés et à convenir avec l’agence d’une date pour l’état des lieux de sortie.'
        )
      ]),
      section('Notification', [
        para('Le présent courrier vous est notifié par le moyen suivant : {{values.notification}}.'),
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures()
  }
);

const BENEFICIAIRES_REPRISE = [
  'Le bailleur lui-même',
  'Ascendant',
  'Descendant',
  'Conjoint',
  'Allié jusqu’au 3e degré'
];

const congeRepriseHabitation = define(
  {
    key: 'conge-reprise-habitation',
    label: 'Congé pour reprise (habitation)',
    description:
      'Projet de lettre de congé par laquelle le bailleur souhaite reprendre le logement pour l’occuper ou le faire occuper par un proche. Bénéficiaire, date de reprise et préavis sont saisis par vos soins. Projet à faire valider avant toute notification.',
    keywords: keywords('congé', 'congé pour reprise', 'reprise', 'reprise pour habiter', 'bail habitation', 'préavis')
  },
  [
    propertyStep(false, 'Logement'),
    leaseStep(true, 'Bail d’habitation'),
    tenantStep(),
    form('reprise', 'Reprise du logement', [
      dateDocumentField(),
      date('dateReprise', 'Date de reprise souhaitée', { required: true }),
      select('beneficiaire', 'Bénéficiaire de la reprise', BENEFICIAIRES_REPRISE, {
        required: true,
        default: BENEFICIAIRES_REPRISE[0]
      }),
      text('beneficiaireNom', 'Nom du bénéficiaire (si autre que le bailleur)'),
      text('lienParente', 'Lien de parenté précis'),
      textarea('motifReprise', 'Motif détaillé', {
        required: true,
        placeholder: 'Occupation personnelle effective du logement'
      }),
      delaiField('preavis', 'Durée du préavis', { placeholder: 'ex. : trois mois' }),
      select(
        'modeNotification',
        'Mode de notification',
        ['Acte de commissaire de justice', 'Remise de courrier contre décharge'],
        {
          required: true,
          default: 'Acte de commissaire de justice'
        }
      ),
      check('engagementOccupation', 'Mentionner l’engagement du bénéficiaire d’occuper effectivement le logement', {
        default: true
      }),
      text('engagementDetail', 'Délai et durée d’occupation à mentionner', {
        showIf: { field: 'engagementOccupation', equals: true },
        helpText: DELAI_HELP
      }),
      ...contestationFields()
    ])
  ],
  {
    title: 'Projet de congé pour reprise — bail d’habitation',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant toute notification',
    sections: [
      partiesSection(),
      opening('congé pour reprise du logement, bail n° {{lease.number}}'),
      section('Bail concerné', [
        para('Vous occupez, en qualité de locataire, le bien désigné ci-dessus en vertu du bail n° {{lease.number}}.'),
        ...pourCompte()
      ]),
      section('Motif de la reprise', [
        para('Le bailleur vous informe de son intention de reprendre le logement. Motif : {{values.motifReprise}}'),
        para('Bénéficiaire de la reprise : {{values.beneficiaire}}.', { showIf: missing('beneficiaireNom') }),
        para('Bénéficiaire de la reprise : {{values.beneficiaire}} ({{values.beneficiaireNom}}).', {
          showIf: has('beneficiaireNom')
        }),
        para('Lien de parenté avec le bailleur : {{values.lienParente}}.', { showIf: has('lienParente') })
      ]),
      section('Date de reprise et préavis', [
        para(
          'Sous réserve du préavis applicable selon le bail et la réglementation, la reprise est envisagée à compter du {{values.dateReprise | date}}. Durée de préavis retenue : {{values.preavis}}.'
        )
      ]),
      section(
        'Engagement d’occupation',
        [
          para(
            'Le bénéficiaire de la reprise s’engage à occuper effectivement le logement. Précisions : {{values.engagementDetail}}.',
            { showIf: has('engagementDetail') }
          ),
          para('Le bénéficiaire de la reprise s’engage à occuper effectivement le logement.', {
            showIf: missing('engagementDetail')
          })
        ],
        checked('engagementOccupation')
      ),
      section('Faculté de contestation', contestationBlocks(), checked('mentionContestation')),
      section('Restitution des lieux', [
        para(
          'À la date de reprise, vous êtes invité(e) à libérer les lieux, à restituer les clés et à convenir avec l’agence d’une date pour l’état des lieux de sortie.'
        )
      ]),
      section('Notification', [
        para('Le présent courrier vous est notifié par le moyen suivant : {{values.modeNotification}}.'),
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures()
  }
);

const PREUVES = [
  'Photographies',
  'Vidéos',
  'Témoignages écrits',
  'Plaintes de voisins',
  'Rapport du gardien',
  'Main courante / police',
  'Constat de commissaire de justice',
  'Relevés de compteurs',
  'Correspondances'
];

const constatManquement = define(
  {
    key: 'constat-manquement',
    label: 'Constat de manquement',
    description:
      'Fiche interne décrivant de façon objective un manquement du locataire (troubles, sous-location, dégradations), avec témoins, éléments de preuve et suite envisagée. Valeur probante limitée : pour un contentieux, faire établir un constat par un commissaire de justice.',
    keywords: keywords(
      'constat',
      'constat de manquement',
      'manquement',
      'trouble de voisinage',
      'sous-location',
      'dégradations',
      'preuve'
    )
  },
  [
    propertyStep(true),
    leaseStep(true, 'Bail concerné'),
    entityStep('maintenanceTicket', 'maintenanceTicket', 'Ticket lié', false),
    form('constat', 'Constat', [
      dateDocumentField(),
      multi('manquements', 'Manquements constatés', MANQUEMENTS, { required: true, allowOther: true }),
      date('dateConstat', 'Date du constat', { required: true, prefill: 'today' }),
      text('heureConstat', 'Heure'),
      text('lieuPrecis', 'Lieu précis (lot, pièce)'),
      text('redacteur', 'Rédacteur du constat', { prefill: 'actor.fullName' }),
      textarea('descriptionFaits', 'Description objective des faits', { required: true }),
      textarea('temoins', 'Témoins (noms et contacts)'),
      multi('preuves', 'Éléments de preuve', PREUVES, { allowOther: true }),
      check('presenceLocataire', 'Locataire présent lors du constat'),
      textarea('declarationLocataire', 'Déclaration du locataire', {
        showIf: { field: 'presenceLocataire', equals: true }
      }),
      textarea('clausesBail', 'Clauses du bail concernées'),
      select('suiteDonnee', 'Suite envisagée', [
        'Avertissement écrit',
        'Mise en demeure',
        'Constat par commissaire de justice',
        'Demande de résiliation',
        'Aucune pour le moment'
      ])
    ])
  ],
  {
    title: 'Constat de manquement',
    subtitle: 'Bail n° {{lease.number}} — document interne à l’agence',
    sections: [
      partiesSection({
        heading: 'Identification du bien et du bail',
        tenantLabel: 'Locataire',
        extra: [
          row('Ticket lié', '{{maintenanceTicket.reference}}', filled('maintenanceTicket.reference')),
          row('Objet du ticket', '{{maintenanceTicket.title}}', filled('maintenanceTicket.title'))
        ]
      }),
      section('Date, lieu et personnes présentes', [
        kv([
          row('Date du constat', '{{values.dateConstat | date}}'),
          row('Heure', '{{values.heureConstat}}', has('heureConstat')),
          row('Lieu précis', '{{values.lieuPrecis}}', has('lieuPrecis')),
          row('Rédigé par', '{{values.redacteur}}', has('redacteur')),
          row('Locataire présent', 'Oui', checked('presenceLocataire')),
          row('Témoins', '{{values.temoins}}', has('temoins'))
        ])
      ]),
      section('Manquements constatés', [para('{{values.manquements | list}}.')]),
      section('Description des faits', [para('{{values.descriptionFaits}}')]),
      section('Éléments de preuve', [para('{{values.preuves | list}}.')], has('preuves')),
      section(
        'Déclaration du locataire',
        [para('{{values.declarationLocataire}}')],
        all(checked('presenceLocataire'), has('declarationLocataire'))
      ),
      section('Clauses du bail concernées', [para('{{values.clausesBail}}')], has('clausesBail')),
      section('Suite envisagée', [para('Suite envisagée : {{values.suiteDonnee}}.')], has('suiteDonnee')),
      section('Valeur du constat', [
        para(
          'Ce constat est établi par l’agence à titre informatif. En cas de contentieux, il est recommandé de faire dresser un constat par un commissaire de justice.'
        )
      ])
    ],
    signatures: [
      { role: 'Le rédacteur du constat', name: '{{values.redacteur}}', showIf: has('redacteur') },
      { role: 'Le rédacteur du constat', showIf: missing('redacteur') },
      ...locataireSignatures('Le locataire (si présent)', checked('presenceLocataire'))
    ],
    closing: 'Constat établi le {{values.dateDocument | date}}.'
  }
);

const echeancierApurement = define(
  {
    key: 'echeancier-apurement',
    label: 'Échéancier d’apurement de dette locative',
    description:
      'Plan de remboursement échelonné d’une dette de loyers : dette, acompte, échéances saisies (jusqu’à six lignes), moyens de paiement et conséquences d’un défaut, à signer par le locataire et le bailleur.',
    keywords: keywords(
      'échéancier',
      'apurement',
      'plan de paiement',
      'dette de loyers',
      'étalement',
      'remboursement échelonné'
    )
  },
  [
    leaseStep(true, 'Bail concerné', false),
    tenantStep('Débiteur'),
    form('dette', 'Dette et échéances', [
      dateDocumentField(),
      select('origine', 'Origine de la dette', NATURES_CREANCE, { required: true }),
      text('periodeDette', 'Période concernée', { placeholder: 'ex. : de janvier à juin 2026' }),
      money('detteTotale', 'Dette totale à apurer', { required: true }),
      money('acompte', 'Acompte versé à la signature'),
      number('nombreEcheances', 'Nombre total d’échéances', { required: true }),
      select('periodicite', 'Périodicité', ['Mensuelle', 'Tous les 15 jours', 'Trimestrielle'], {
        required: true,
        default: 'Mensuelle'
      }),
      ...echeanceFields(),
      check('loyerCourantParallele', 'Loyer courant payé en plus de chaque échéance', { default: true }),
      select('moyenPaiement', 'Moyen de paiement', ['Virement', 'Mobile money', 'Espèces à l’agence', 'Prélèvement'], {
        required: true,
        default: 'Mobile money'
      }),
      select(
        'consequenceDefaut',
        'En cas de défaut de paiement',
        [
          'Exigibilité immédiate du solde',
          'Reprise de la procédure de recouvrement',
          'Mise en œuvre de la résiliation'
        ],
        { required: true, default: 'Exigibilité immédiate du solde' }
      ),
      text('toleranceRetard', 'Tolérance de retard', { placeholder: 'ex. : cinq jours', helpText: DELAI_HELP }),
      check('suspensionPoursuites', 'Suspension des poursuites pendant l’exécution du plan')
    ])
  ],
  {
    title: 'Échéancier d’apurement de dette locative',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection({
        tenantLabel: 'Locataire (débiteur)',
        bien: false,
        extra: [row('Bail n°', '{{lease.number}}', filled('lease.number'))]
      }),
      section('Dette à apurer', [
        para(
          'Le locataire reconnaît devoir au bailleur la somme de {{values.detteTotale | money}} au titre de : {{values.origine}}.'
        ),
        para('Période concernée : {{values.periodeDette}}.', { showIf: has('periodeDette') })
      ]),
      section(
        'Acompte',
        [para('Un acompte de {{values.acompte | money}} est versé à la signature du présent échéancier.')],
        has('acompte')
      ),
      section('Échéances', [
        para(
          'Le locataire s’engage à régler le solde en {{values.nombreEcheances}} échéance(s), selon une périodicité {{values.periodicite}}, aux dates et pour les montants suivants :'
        ),
        kv(echeanceRows()),
        para('Échéances suivantes : {{values.echeancesSuite}}', { showIf: has('echeancesSuite') })
      ]),
      section(
        'Loyer courant',
        [
          para(
            'Le loyer courant et les charges continuent d’être payés à leur échéance normale, en plus des sommes prévues ci-dessus.'
          )
        ],
        checked('loyerCourantParallele')
      ),
      section('Moyens de paiement', [para('Les règlements sont effectués par : {{values.moyenPaiement}}.')]),
      section('Défaut de paiement', [
        para(
          'En cas de défaut de paiement d’une échéance à son terme, la conséquence suivante pourra être invoquée par le bailleur : {{values.consequenceDefaut}}.'
        ),
        para('Une tolérance de retard est convenue : {{values.toleranceRetard}}.', { showIf: has('toleranceRetard') })
      ]),
      section(
        'Suspension des poursuites',
        [
          para(
            'Pendant l’exécution régulière du présent échéancier, le bailleur convient de suspendre les poursuites engagées ou envisagées, sans renoncer à ses droits.'
          )
        ],
        checked('suspensionPoursuites')
      ),
      section('Réserve', [
        para(
          'Le présent échéancier ne vaut pas renonciation du bailleur à ses droits au titre du bail, qui sont expressément réservés.'
        )
      ])
    ],
    signatures: [...locataireSignatures('Le locataire (débiteur)'), ...bailleurSignatures()],
    closing: 'Fait en deux exemplaires originaux, le {{values.dateDocument | date}}.'
  }
);

const PROCEDURES = [
  'Référé d’expulsion (habitation)',
  'Résiliation judiciaire du bail',
  'Constat de clause résolutoire (bail commercial / professionnel)',
  'Injonction de payer',
  'Condamnation au paiement des loyers',
  'Autorisation d’ouverture des portes (abandon)',
  'Validation de congé'
];

const DEMANDES = [
  'Résiliation du bail',
  'Expulsion de tout occupant',
  'Condamnation aux arriérés',
  'Indemnité d’occupation',
  'Astreinte',
  'Dommages-intérêts',
  'Frais irrépétibles et dépens',
  'Exécution provisoire',
  'Imputation du dépôt de garantie'
];

const ficheTransmissionExpulsion = define(
  {
    key: 'fiche-transmission-expulsion',
    label: 'Fiche de transmission de dossier (expulsion / assignation)',
    description:
      'Fiche récapitulative remise à l’avocat ou au commissaire de justice pour qu’il apprécie l’opportunité d’une procédure (expulsion, résiliation, recouvrement). Ce document n’est pas un acte de procédure : il transmet les faits, la créance, les pièces et les instructions.',
    keywords: keywords(
      'requête en expulsion',
      'expulsion',
      'assignation',
      'référé',
      'avocat',
      'commissaire de justice',
      'transmission de dossier'
    )
  },
  [
    propertyStep(true),
    leaseStep(true, 'Bail concerné'),
    contactStep('Avocat ou commissaire de justice destinataire'),
    tenantStep('Locataire concerné'),
    form('transmission', 'Dossier à transmettre', [
      dateDocumentField(),
      text('destinataireNom', 'Destinataire : nom', { required: true, prefill: 'contact.fullName' }),
      text('destinataireCabinet', 'Destinataire : cabinet ou étude'),
      text('destinataireAdresse', 'Destinataire : adresse', { prefill: 'contact.address' }),
      select('procedure', 'Procédure souhaitée', PROCEDURES, { required: true, default: PROCEDURES[0] }),
      select('juridictionVisee', 'Juridiction envisagée', [...JURIDICTIONS], { allowOther: true }),
      money('creanceTotale', 'Créance totale'),
      textarea('detailCreance', 'Détail de la créance (période, nature des sommes)'),
      date('dernierPaiement', 'Date du dernier paiement'),
      textarea('historique', 'Historique des faits', { required: true }),
      textarea('relances', 'Relances déjà effectuées (dates, modes, réponses)'),
      multi('demandes', 'Demandes à formuler', DEMANDES, { required: true, allowOther: true }),
      multi('piecesTransmises', 'Pièces transmises', PIECES_DOSSIER, { required: true, allowOther: true }),
      textarea('instructionsParticulieres', 'Instructions particulières'),
      check('urgence', 'Dossier urgent'),
      check('autorisationBailleur', 'Le bailleur a autorisé l’engagement de poursuites'),
      text('contactReferent', 'Contact référent à l’agence', { prefill: 'actor.fullName' })
    ])
  ],
  {
    title: 'Fiche de transmission de dossier',
    subtitle: 'À transmettre à l’avocat ou au commissaire de justice — ce document n’est pas un acte de procédure',
    sections: [
      section('Destinataire', [
        kv([
          row('Nom', '{{values.destinataireNom}}'),
          row('Cabinet ou étude', '{{values.destinataireCabinet}}', has('destinataireCabinet')),
          row('Adresse', '{{values.destinataireAdresse}}', has('destinataireAdresse'))
        ])
      ]),
      partiesSection({ heading: 'Parties, bien et bail', tenantLabel: 'Locataire concerné' }),
      section('Procédure souhaitée', [
        kv([
          row('Procédure', '{{values.procedure}}'),
          row('Juridiction envisagée', '{{values.juridictionVisee}}', has('juridictionVisee')),
          row('Caractère urgent', 'Dossier urgent', checked('urgence'))
        ])
      ]),
      section('Résumé des faits et relances', [
        para('{{values.historique}}'),
        para('Relances déjà effectuées : {{values.relances}}', { showIf: has('relances') }),
        para('Date du dernier paiement : {{values.dernierPaiement | date}}.', { showIf: has('dernierPaiement') })
      ]),
      section(
        'Créance chiffrée',
        [
          para('Créance totale déclarée par le bailleur : {{values.creanceTotale | money}}.', {
            showIf: has('creanceTotale')
          }),
          para('{{values.detailCreance}}', { showIf: has('detailCreance') })
        ],
        anyOf(has('creanceTotale'), has('detailCreance'))
      ),
      section('Demandes à formuler', [para('{{values.demandes | list}}.')]),
      section('Pièces transmises', [para('{{values.piecesTransmises | list}}.')]),
      section(
        'Instructions particulières',
        [para('{{values.instructionsParticulieres}}')],
        has('instructionsParticulieres')
      ),
      section('Contact à l’agence', [
        para('Contact référent : {{values.contactReferent}} — {{agency.name}}.', { showIf: has('contactReferent') }),
        para('Agence : {{agency.name}}.', { showIf: missing('contactReferent') })
      ]),
      section(
        'Autorisation du bailleur',
        [
          para(
            'Le bailleur a indiqué autoriser l’engagement de poursuites ; l’opportunité et la forme de la procédure relèvent de l’appréciation du destinataire.'
          )
        ],
        checked('autorisationBailleur')
      )
    ],
    signatures: [
      { role: 'Pour l’agence', name: '{{agency.name}}' },
      ...bailleurSignatures('Le bailleur (autorisation de poursuites)').map(signature => ({
        ...signature,
        showIf: signature.showIf
          ? all(checked('autorisationBailleur'), signature.showIf)
          : checked('autorisationBailleur')
      }))
    ]
  }
);

definitions.push(
  congeMotifLegitime,
  congeRepriseHabitation,
  constatManquement,
  echeancierApurement,
  ficheTransmissionExpulsion
);

// ---------------------------------------------------------------------------
// P1 : résiliation, mises en demeure
// ---------------------------------------------------------------------------

/** Décompte saisi : principal, pénalités, frais, total (le moteur ne calcule pas). */
const decompteRows = (principalKey: string, fraisKey: string, fraisLabel: string): KeyValueRow[] => [
  row('Montant principal', `{{values.${principalKey} | money}}`, has(principalKey)),
  row('Pénalités / intérêts', '{{values.penalites | money}}', has('penalites')),
  row(fraisLabel, `{{values.${fraisKey} | money}}`, has(fraisKey)),
  row('Total réclamé', '{{values.totalDu | money}}')
];

const lettreDemandeResiliation = define(
  {
    key: 'lettre-demande-resiliation-bailleur',
    label: 'Lettre de demande de résiliation du bail (habitation)',
    description:
      'Projet de lettre écrite et motivée par laquelle le bailleur demande la résiliation du bail d’habitation pour manquement : motifs, exposé des faits, pièces, rappel de la faculté de contester et des loyers dus. Projet à faire valider avant envoi.',
    keywords: keywords(
      'résiliation',
      'demande de résiliation',
      'lettre de résiliation',
      'bail habitation',
      'manquement',
      'forclusion'
    )
  },
  [
    propertyStep(false, 'Logement'),
    leaseStep(true, 'Bail d’habitation'),
    tenantStep(),
    form('resiliation', 'Demande de résiliation', [
      dateDocumentField(),
      multi('motifs', 'Motifs de la résiliation', MANQUEMENTS, { required: true, allowOther: true }),
      textarea('exposeFaits', 'Exposé des faits', { required: true }),
      textarea('piecesJustificatives', 'Pièces justificatives jointes'),
      date('dateSouhaiteeSortie', 'Date de sortie souhaitée'),
      select('modeTransmission', 'Mode de transmission', NOTIFICATIONS_CONGE, {
        required: true,
        default: NOTIFICATIONS_CONGE[0]
      }),
      check('annonceExpulsion', 'Annoncer la possibilité de saisir la juridiction en cas de maintien dans les lieux'),
      check('rappelLoyersDus', 'Rappeler que les loyers échus restent dus'),
      ...contestationFields()
    ])
  ],
  {
    title: 'Projet de lettre de demande de résiliation du bail',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection(),
      opening('demande de résiliation du bail n° {{lease.number}}'),
      section('Bail concerné', [
        para('Vous occupez, en qualité de locataire, le bien désigné ci-dessus en vertu du bail n° {{lease.number}}.'),
        ...pourCompte()
      ]),
      section('Motifs', [
        para('Le bailleur vous reproche les manquements suivants : {{values.motifs | list}}.'),
        para('{{values.exposeFaits}}')
      ]),
      section('Pièces jointes', [para('{{values.piecesJustificatives}}')], has('piecesJustificatives')),
      section('Demande de résiliation', [
        para(
          'Au regard de ces éléments, le bailleur vous informe qu’il demande la résiliation du bail. Il vous invite à lui faire part de vos observations et, le cas échéant, à régulariser sans délai la situation décrite.'
        ),
        para('Il souhaite que les lieux soient libérés au plus tard le {{values.dateSouhaiteeSortie | date}}.', {
          showIf: has('dateSouhaiteeSortie')
        })
      ]),
      section('Faculté de contestation', contestationBlocks(), checked('mentionContestation')),
      section(
        'Loyers et charges',
        [
          para(
            'Les loyers et charges échus restent dus, de même que ceux qui viendraient à échoir jusqu’à la libération effective des lieux et la restitution des clés.'
          )
        ],
        checked('rappelLoyersDus')
      ),
      section(
        'Suites',
        [
          para(
            'En cas de maintien dans les lieux, le bailleur se réserve la faculté de saisir la juridiction compétente, notamment pour obtenir votre départ, conformément à la réglementation en vigueur.'
          )
        ],
        checked('annonceExpulsion')
      ),
      section('Transmission', [
        para('Le présent courrier vous est transmis par le moyen suivant : {{values.modeTransmission}}.'),
        RESERVE,
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures()
  }
);

const TYPES_BAIL = [
  'Habitation (Code de la construction)',
  'Commercial (AUDCG)',
  'Professionnel (AUDCG)',
  'Meublé / courte durée'
];

const miseEnDemeureClauseResolutoire = define(
  {
    key: 'mise-en-demeure-clause-resolutoire',
    label: 'Mise en demeure avec décompte et clause résolutoire',
    description:
      'Projet de mise en demeure formelle : clauses du bail non respectées, décompte saisi ligne par ligne, délai fixé par vos soins, rappel de la clause résolutoire et de la saisine possible de la juridiction. Projet à faire valider et à faire notifier selon les formes requises.',
    keywords: keywords(
      'mise en demeure',
      'clause résolutoire',
      'décompte',
      'bail commercial',
      'OHADA',
      'résiliation',
      'expulsion'
    )
  },
  [
    propertyStep(false, 'Local'),
    leaseStep(true, 'Bail concerné'),
    tenantStep('Preneur / locataire'),
    form('mise-en-demeure', 'Mise en demeure', [
      dateDocumentField(),
      select('typeBail', 'Régime du bail', TYPES_BAIL, { required: true, default: TYPES_BAIL[1] }),
      multi('clausesViolees', 'Clauses ou conditions du bail non respectées', MANQUEMENTS, {
        required: true,
        allowOther: true
      }),
      textarea('descriptionManquement', 'Description des manquements (clauses citées)', { required: true }),
      text('numeroClause', 'Article(s) du bail visé(s)'),
      money('totalPrincipal', 'Montant principal dû', { required: true }),
      textarea('detailDecompte', 'Détail du décompte (lignes mensuelles)'),
      money('penalites', 'Pénalités / intérêts'),
      money('fraisActe', 'Frais d’acte'),
      money('totalDu', 'Total réclamé (à saisir)', { required: true }),
      delaiField('delai', 'Délai accordé avant saisine de la juridiction', {
        placeholder: 'ex. : un mois'
      }),
      select('juridictionVisee', 'Juridiction susceptible d’être saisie', JURIDICTIONS, {
        required: true,
        default: JURIDICTIONS[1]
      }),
      check('clauseResolutoirePrevue', 'Le bail contient une clause résolutoire'),
      check('creanciersInscrits', 'Informer les créanciers inscrits (nantissement du fonds)'),
      select('modeEnvoi', 'Mode de notification', MODES_ENVOI, { required: true, default: MODES_ENVOI[1] })
    ])
  ],
  {
    title: 'Projet de mise en demeure avec décompte et rappel de la clause résolutoire',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider et à notifier selon les formes requises',
    sections: [
      partiesSection({ tenantLabel: 'Preneur / locataire' }),
      opening('mise en demeure d’exécuter les obligations du bail n° {{lease.number}}'),
      section('Bail concerné', [
        para('Le bail n° {{lease.number}} relève du régime suivant : {{values.typeBail}}.'),
        ...pourCompte()
      ]),
      section('Clauses non respectées', [
        para('Les manquements suivants sont relevés : {{values.clausesViolees | list}}.'),
        para('Article(s) du bail visé(s) : {{values.numeroClause}}.', { showIf: has('numeroClause') }),
        para('{{values.descriptionManquement}}')
      ]),
      section('Décompte', [
        kv(decompteRows('totalPrincipal', 'fraisActe', 'Frais d’acte')),
        para('{{values.detailDecompte}}', { showIf: has('detailDecompte') })
      ]),
      section('Mise en demeure', [
        para(
          'Vous êtes invité(e) à exécuter vos obligations et à régler les sommes ci-dessus dans un délai de {{values.delai}} à compter de la réception du présent courrier.'
        )
      ]),
      section('Clause résolutoire et suites', [
        para(
          'Le bail comporte une clause prévoyant sa résolution en cas d’inexécution. À défaut de régularisation dans le délai indiqué, le bailleur se réserve la faculté de s’en prévaloir et de saisir la juridiction suivante : {{values.juridictionVisee}}, afin de faire constater la résiliation du bail et, le cas échéant, d’obtenir votre expulsion, conformément à la réglementation en vigueur.',
          { showIf: checked('clauseResolutoirePrevue') }
        ),
        para(
          'À défaut de régularisation dans le délai indiqué, le bailleur se réserve la faculté d’engager les procédures appropriées, notamment devant la juridiction suivante : {{values.juridictionVisee}}, conformément aux stipulations du bail et à la réglementation en vigueur.',
          { showIf: { not: checked('clauseResolutoirePrevue') } }
        )
      ]),
      section(
        'Créanciers inscrits',
        [
          para(
            'Une copie du présent courrier est susceptible d’être portée à la connaissance des créanciers inscrits sur le fonds, lorsque le bail ou la réglementation le prévoient.'
          )
        ],
        checked('creanciersInscrits')
      ),
      section('Notification et réserves', [para('Mode de notification : {{values.modeEnvoi}}.'), RESERVE, POLITESSE])
    ],
    signatures: bailleurSignatures()
  }
);

const miseEnDemeurePayerLoyers = define(
  {
    key: 'mise-en-demeure-payer-loyers',
    label: 'Mise en demeure de payer (loyers, charges)',
    description:
      'Projet de courrier de relance formelle invitant le locataire à régler loyers, charges ou autres sommes locatives impayés dans un délai fixé par vos soins, avec décompte saisi. Projet à faire valider avant envoi.',
    keywords: keywords(
      'mise en demeure',
      'impayé',
      'loyers',
      'charges',
      'relance',
      'recouvrement',
      'retard de paiement'
    )
  },
  [
    propertyStep(false, 'Bien loué'),
    leaseStep(true, 'Bail concerné'),
    tenantStep('Locataire destinataire'),
    form('creance', 'Sommes réclamées', [
      dateDocumentField(),
      select('natureCreance', 'Nature des sommes dues', NATURES_CREANCE, {
        required: true,
        default: NATURES_CREANCE[0]
      }),
      date('periodeDebut', 'Début de la période impayée', { required: true }),
      date('periodeFin', 'Fin de la période impayée', { required: true }),
      money('montantPrincipal', 'Montant principal dû', { required: true }),
      money('penalites', 'Pénalités / intérêts'),
      money('fraisRelance', 'Frais de relance'),
      money('totalDu', 'Total réclamé (à saisir)', { required: true }),
      delaiField('delai', 'Délai accordé pour régler', { placeholder: 'ex. : huit jours' }),
      date('dateLimite', 'Date limite de paiement (facultatif)'),
      text('moyenPaiement', 'Moyens de règlement acceptés'),
      select('modeEnvoi', 'Mode d’envoi', MODES_ENVOI, { required: true, default: MODES_ENVOI[0] }),
      check('copieCaution', 'Adresser une copie à la caution'),
      check('rappelConsequences', 'Rappeler les suites possibles à défaut de paiement', { default: true })
    ])
  ],
  {
    title: 'Projet de mise en demeure de payer',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection({ tenantLabel: 'Locataire destinataire' }),
      opening('mise en demeure de payer — {{values.natureCreance}}'),
      section('Rappel de l’obligation de payer', [
        para(
          'Aux termes du bail n° {{lease.number}}, vous êtes tenu(e) de régler le loyer, les charges et les autres sommes convenues aux échéances prévues.'
        ),
        ...pourCompte()
      ]),
      section('Décompte', [
        para(
          'À la date du présent courrier, il apparaît que les sommes suivantes restent impayées pour la période du {{values.periodeDebut | date}} au {{values.periodeFin | date}} ({{values.natureCreance}}) :'
        ),
        kv(decompteRows('montantPrincipal', 'fraisRelance', 'Frais de relance'))
      ]),
      section('Délai de règlement', [
        para(
          'Vous êtes invité(e) à régler la somme totale réclamée dans un délai de {{values.delai}} à compter de la réception du présent courrier.'
        ),
        para('Le règlement est attendu au plus tard le {{values.dateLimite | date}}.', { showIf: has('dateLimite') })
      ]),
      section(
        'Moyens de règlement',
        [para('Moyens de règlement acceptés : {{values.moyenPaiement}}.')],
        has('moyenPaiement')
      ),
      section('Suites possibles', [para(SUITES_PRUDENTES)], checked('rappelConsequences')),
      section(
        'Copie',
        [para('Une copie du présent courrier est adressée à la caution du locataire, le cas échéant.')],
        checked('copieCaution')
      ),
      section('Envoi et réserves', [para('Mode d’envoi : {{values.modeEnvoi}}.'), RESERVE, POLITESSE])
    ],
    signatures: bailleurSignatures()
  }
);

const SUITES_REMISE_EN_ETAT = ['Retenue sur le dépôt de garantie', 'Facturation au locataire', 'Action judiciaire'];

const miseEnDemeureRemiseEnEtat = define(
  {
    key: 'mise-en-demeure-remise-en-etat',
    label: 'Mise en demeure de remise en état',
    description:
      'Projet de courrier demandant au locataire (sortant ou en place) de réparer des dégradations ou de remettre les lieux en état, dans un délai fixé par vos soins, avec description des désordres et suite envisagée à défaut.',
    keywords: keywords(
      'remise en état',
      'dégradations',
      'réparations locatives',
      'état des lieux de sortie',
      'mise en demeure'
    )
  },
  [
    propertyStep(true),
    leaseStep(true, 'Bail concerné'),
    tenantStep(),
    form('desordres', 'Désordres imputés', [
      dateDocumentField(),
      multi(
        'desordres',
        'Désordres imputés',
        [
          'Murs / peintures',
          'Sols / carrelage',
          'Portes et fenêtres',
          'Sanitaires',
          'Installation électrique',
          'Plomberie',
          'Climatisation',
          'Serrurerie / clés',
          'Équipements fournis',
          'Jardin / extérieurs',
          'Toiture / étanchéité',
          'Transformations non autorisées',
          'Infestation'
        ],
        { required: true, allowOther: true }
      ),
      textarea('descriptionDesordres', 'Description détaillée', { required: true }),
      text('refEtatsLieux', 'Références des états des lieux'),
      money('estimationTravaux', 'Estimation du coût des travaux'),
      delaiField('delai', 'Délai accordé pour la remise en état'),
      date('dateLimite', 'Date limite d’exécution (facultatif)'),
      select('suiteDefaut', 'À défaut, le bailleur fera exécuter les travaux avec', SUITES_REMISE_EN_ETAT, {
        required: true,
        default: SUITES_REMISE_EN_ETAT[0]
      }),
      check('joindreEtatsLieux', 'Joindre les états des lieux', { default: true }),
      check('joindreDevis', 'Joindre les devis')
    ])
  ],
  {
    title: 'Projet de mise en demeure de remise en état',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection(),
      opening('mise en demeure de remise en état du bien loué'),
      section('Références', [
        para('Bail n° {{lease.number}}. États des lieux : {{values.refEtatsLieux}}.', { showIf: has('refEtatsLieux') }),
        para('Bail n° {{lease.number}}.', { showIf: missing('refEtatsLieux') }),
        ...pourCompte()
      ]),
      section('Désordres constatés', [
        para('Les désordres suivants sont imputés à l’occupation des lieux : {{values.desordres | list}}.'),
        para('{{values.descriptionDesordres}}')
      ]),
      section('Obligation de remise en état', [
        para(
          'Selon les stipulations du bail, les lieux doivent être entretenus et restitués dans l’état décrit à l’état des lieux d’entrée, sauf usure normale. Vous êtes invité(e) à procéder aux remises en état nécessaires.'
        )
      ]),
      section('Délai', [
        para(
          'Les travaux doivent être exécutés dans un délai de {{values.delai}} à compter de la réception du présent courrier.'
        ),
        para('Date limite d’exécution : {{values.dateLimite | date}}.', { showIf: has('dateLimite') })
      ]),
      section(
        'Estimation et pièces',
        [
          para('Le coût estimé des travaux de remise en état s’élève à {{values.estimationTravaux | money}}.', {
            showIf: has('estimationTravaux')
          }),
          para('Les devis correspondants sont joints au présent courrier.', { showIf: checked('joindreDevis') }),
          para('Les états des lieux d’entrée et de sortie sont joints au présent courrier.', {
            showIf: checked('joindreEtatsLieux')
          })
        ],
        anyOf(has('estimationTravaux'), checked('joindreDevis'), checked('joindreEtatsLieux'))
      ),
      section('Conséquences à défaut', [
        para(
          'À défaut d’exécution dans ce délai, le bailleur se réserve la faculté de faire exécuter les travaux aux frais du locataire, avec la suite suivante : {{values.suiteDefaut}}, conformément aux stipulations du bail et à la réglementation en vigueur.'
        ),
        RESERVE,
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures()
  }
);

const miseEnDemeureRespectBail = define(
  {
    key: 'mise-en-demeure-respect-bail',
    label: 'Mise en demeure de respecter le bail ou de cesser un trouble',
    description:
      'Projet de courrier demandant au locataire de mettre fin à un manquement non pécuniaire (troubles, sous-location, activité interdite…) dans un délai fixé par vos soins, avec mesures attendues et suite envisagée.',
    keywords: keywords(
      'mise en demeure',
      'cesser un trouble',
      'respect du bail',
      'nuisances',
      'sous-location',
      'manquement'
    )
  },
  [
    propertyStep(false, 'Bien'),
    leaseStep(true, 'Bail concerné'),
    tenantStep(),
    form('manquement', 'Manquement à faire cesser', [
      dateDocumentField(),
      multi('manquements', 'Manquements à faire cesser', MANQUEMENTS, { required: true, allowOther: true }),
      textarea('descriptionManquement', 'Faits reprochés (dates, circonstances)', { required: true }),
      text('articleBail', 'Clause(s) du bail concernée(s)'),
      textarea('mesuresAttendues', 'Mesures attendues du locataire', { required: true }),
      delaiField('delai', 'Délai accordé pour régulariser', {
        placeholder: 'ex. : quinze jours'
      }),
      date('dateLimite', 'Date limite pour régulariser (facultatif)'),
      select('modeEnvoi', 'Mode d’envoi', MODES_ENVOI, { required: true, default: MODES_ENVOI[0] }),
      check('annonceSaisine', 'Annoncer la saisine possible de la juridiction à défaut', { default: true }),
      check('prochainControle', 'Annoncer un contrôle à l’issue du délai')
    ])
  ],
  {
    title: 'Projet de mise en demeure de respecter le bail',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection(),
      opening('mise en demeure de respecter les stipulations du bail n° {{lease.number}}'),
      section('Rappel des obligations', [
        para(
          'Le bail n° {{lease.number}} impose au locataire de respecter ses stipulations et de jouir paisiblement des lieux loués.'
        ),
        ...pourCompte()
      ]),
      section('Faits reprochés', [
        para('Les manquements suivants sont relevés : {{values.manquements | list}}.'),
        para('{{values.descriptionManquement}}')
      ]),
      section(
        'Clauses concernées',
        [para('Clause(s) du bail concernée(s) : {{values.articleBail}}.')],
        has('articleBail')
      ),
      section('Mesures attendues', [para('{{values.mesuresAttendues}}')]),
      section('Délai', [
        para(
          'Vous êtes invité(e) à vous conformer à ces demandes dans un délai de {{values.delai}} à compter de la réception du présent courrier.'
        ),
        para('Date limite pour régulariser : {{values.dateLimite | date}}.', { showIf: has('dateLimite') }),
        para('À l’issue de ce délai, un contrôle de la situation pourra être effectué.', {
          showIf: checked('prochainControle')
        })
      ]),
      section('Conséquences à défaut', [
        para(SUITES_PRUDENTES, { showIf: { not: checked('annonceSaisine') } }),
        para(
          'À défaut de régularisation dans ce délai, le bailleur se réserve la faculté de saisir la juridiction compétente et d’engager les procédures appropriées, conformément aux stipulations du bail et à la réglementation en vigueur.',
          { showIf: checked('annonceSaisine') }
        )
      ]),
      section('Envoi et réserves', [para('Mode d’envoi : {{values.modeEnvoi}}.'), RESERVE, POLITESSE])
    ],
    signatures: bailleurSignatures()
  }
);

definitions.push(
  lettreDemandeResiliation,
  miseEnDemeureClauseResolutoire,
  miseEnDemeurePayerLoyers,
  miseEnDemeureRemiseEnEtat,
  miseEnDemeureRespectBail
);

// ---------------------------------------------------------------------------
// P1 (suite) et P2 : dépôt de garantie, reconnaissance de dette, trames d'actes réservés, congé commercial
// ---------------------------------------------------------------------------

/** Restreint des signatures à une condition (en plus de leur propre condition). */
const guarded = (signatures: EngineSignature[], condition: Cond): EngineSignature[] =>
  signatures.map(signature => ({
    ...signature,
    showIf: signature.showIf ? all(condition, signature.showIf) : condition
  }));

const SENS_DEPOT = ['Réclamation du locataire', 'Justification des retenues par le bailleur'];

const reclamationDepotGarantie = define(
  {
    key: 'reclamation-depot-garantie',
    label: 'Lettre relative au dépôt de garantie (réclamation ou justification des retenues)',
    description:
      'Projet de courrier de restitution du dépôt de garantie : soit réclamation du locataire au bailleur, soit justification des retenues par le bailleur, avec montants et pièces saisis par vos soins. Projet à faire valider avant envoi.',
    keywords: keywords(
      'dépôt de garantie',
      'restitution',
      'réclamation',
      'retenues',
      'caution locative',
      'état des lieux de sortie'
    )
  },
  [
    leaseStep(true, 'Bail concerné', false),
    tenantStep(),
    ownerEntity('Bailleur'),
    form('depot', 'Dépôt de garantie', [
      dateDocumentField(),
      select('sens', 'Auteur du courrier', SENS_DEPOT, { required: true, default: SENS_DEPOT[0] }),
      date('dateRestitutionCles', 'Date de restitution des clés', { required: true }),
      money('montantDepot', 'Montant du dépôt versé', { required: true, prefill: 'lease.securityDepositAmount' }),
      money('retenuesAnnoncees', 'Retenues annoncées'),
      multi(
        'postesRetenues',
        'Postes de retenue',
        [
          'Loyers impayés',
          'Charges',
          'Réparations locatives',
          'Remise en état',
          'Nettoyage',
          'Clés non restituées',
          'Consommations',
          'Pénalités'
        ],
        { allowOther: true }
      ),
      money('montantReclame', 'Solde du dépôt à restituer (à saisir)'),
      check('etatLieuxSortieJoint', 'État des lieux de sortie joint'),
      check('justificatifsJoints', 'Justificatifs et devis joints'),
      text('delaiRestitution', 'Délai de restitution à rappeler', {
        placeholder: 'ex. : un mois',
        helpText: DELAI_HELP
      }),
      delaiField('delaiReponse', 'Délai de réponse accordé'),
      select('suiteAnnoncee', 'Suite annoncée', ['Mise en demeure', 'Saisine du juge compétent', 'Médiation', 'Aucune'])
    ])
  ],
  {
    title: 'Projet de lettre relative au dépôt de garantie',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection({
        ownerStep: true,
        bien: false,
        extra: [row('Bail n°', '{{lease.number}}', filled('lease.number'))]
      }),
      opening('dépôt de garantie — bail n° {{lease.number}}'),
      section('Rappel des faits', [
        para(
          'Les clés du bien loué ont été restituées le {{values.dateRestitutionCles | date}}. Le dépôt de garantie versé s’élève à {{values.montantDepot | money}}.'
        )
      ]),
      section(
        'Demande de restitution',
        [
          para(
            'À ce jour, ce dépôt n’a pas été restitué. Je vous invite à procéder à sa restitution ou à me communiquer, pièces à l’appui, le détail des retenues que vous estimeriez justifiées, dans un délai de {{values.delaiReponse}}.'
          ),
          para('Montant dont la restitution est demandée : {{values.montantReclame | money}}.', {
            showIf: has('montantReclame')
          }),
          para(
            'Je vous rappelle que le dépôt de garantie doit être restitué dans le délai de {{values.delaiRestitution}} applicable selon le bail et la réglementation, déduction faite des seules sommes justifiées.',
            { showIf: has('delaiRestitution') }
          ),
          para('L’état des lieux de sortie est joint au présent courrier.', { showIf: checked('etatLieuxSortieJoint') })
        ],
        is('sens', SENS_DEPOT[0])
      ),
      section(
        'Retenues sur le dépôt de garantie',
        [
          para(
            'Après examen, le bailleur vous informe des retenues qu’il estime justifiées sur le dépôt de garantie de {{values.montantDepot | money}}.'
          ),
          para('Montant des retenues : {{values.retenuesAnnoncees | money}}.', { showIf: has('retenuesAnnoncees') }),
          para('Postes concernés : {{values.postesRetenues | list}}.', { showIf: has('postesRetenues') }),
          para('Solde du dépôt à vous restituer : {{values.montantReclame | money}}.', {
            showIf: has('montantReclame')
          }),
          para('Les justificatifs correspondants (devis, factures) sont joints au présent courrier.', {
            showIf: checked('justificatifsJoints')
          }),
          para('L’état des lieux de sortie est joint au présent courrier.', {
            showIf: checked('etatLieuxSortieJoint')
          }),
          para(
            'Le délai de restitution applicable, selon le bail et la réglementation, est le suivant : {{values.delaiRestitution}}.',
            { showIf: has('delaiRestitution') }
          ),
          para('Vous pouvez nous faire part de vos observations dans un délai de {{values.delaiReponse}}.')
        ],
        is('sens', SENS_DEPOT[1])
      ),
      section(
        'Suite envisagée',
        [para('À défaut de suite favorable, la démarche suivante pourra être engagée : {{values.suiteAnnoncee}}.')],
        all(has('suiteAnnoncee'), { path: 'values.suiteAnnoncee', notEquals: 'Aucune' })
      ),
      section('Conclusion', [POLITESSE])
    ],
    signatures: [
      ...locataireSignatures('Le locataire', is('sens', SENS_DEPOT[0])),
      ...guarded(bailleurSignatures('Le bailleur ou son mandataire', true), is('sens', SENS_DEPOT[1]))
    ]
  }
);

const reconnaissanceDeDette = define(
  {
    key: 'reconnaissance-de-dette',
    label: 'Reconnaissance de dette',
    description:
      'Projet d’acte par lequel le locataire reconnaît devoir une somme (loyers, charges, réparations…) et s’engage à la payer selon les modalités saisies : montant en chiffres et en lettres, remboursement, intérêts, déchéance du terme, caution éventuelle.',
    keywords: keywords('reconnaissance de dette', 'dette locative', 'engagement de paiement', 'arriérés', 'dette')
  },
  [
    leaseStep(true, 'Bail concerné', false),
    tenantStep('Débiteur'),
    form('dette', 'Dette reconnue', [
      dateDocumentField(),
      money('montantDu', 'Montant de la dette', { required: true }),
      text('montantEnLettres', 'Montant en toutes lettres', { required: true }),
      select('origineDette', 'Origine de la dette', NATURES_CREANCE, { required: true, default: NATURES_CREANCE[0] }),
      date('periodeDebut', 'Début de la période'),
      date('periodeFin', 'Fin de la période'),
      select(
        'modeRemboursement',
        'Remboursement',
        ['Comptant à la date indiquée', 'Échéancier', 'Retenue sur salaire (accord employeur)'],
        { required: true, default: 'Échéancier' }
      ),
      date('dateRemboursement', 'Date de remboursement (si comptant)'),
      textarea('detailRemboursement', 'Modalités de remboursement (échéances, dates)'),
      money('interets', 'Intérêts / pénalités convenus'),
      check('caution', 'Intervention d’une caution'),
      text('cautionNom', 'Nom de la caution', { showIf: { field: 'caution', equals: true } }),
      check('ecritureMainPropre', 'Prévoir la mention manuscrite du montant en lettres et en chiffres', {
        default: true
      }),
      check('clauseDecheance', 'Déchéance du terme en cas de défaut', { default: true })
    ])
  ],
  {
    title: 'Reconnaissance de dette',
    subtitle: 'Bail n° {{lease.number}}',
    sections: [
      partiesSection({
        heading: 'Identité des parties',
        tenantLabel: 'Débiteur (locataire)',
        bien: false,
        extra: [row('Bail n°', '{{lease.number}}', filled('lease.number'))]
      }),
      section('Reconnaissance', [
        para(
          'Le débiteur désigné ci-dessus reconnaît devoir au bailleur, ou à son mandataire, la somme de {{values.montantDu | money}} ({{values.montantEnLettres}}) au titre de : {{values.origineDette}}.'
        ),
        para('Période concernée : du {{values.periodeDebut | date}} au {{values.periodeFin | date}}.', {
          showIf: all(has('periodeDebut'), has('periodeFin'))
        })
      ]),
      section('Modalités de remboursement', [
        para('Mode de remboursement : {{values.modeRemboursement}}.'),
        para('Date de remboursement : {{values.dateRemboursement | date}}.', { showIf: has('dateRemboursement') }),
        para('{{values.detailRemboursement}}', { showIf: has('detailRemboursement') })
      ]),
      section(
        'Intérêts et pénalités',
        [para('Les parties conviennent d’intérêts et pénalités à hauteur de {{values.interets | money}}.')],
        has('interets')
      ),
      section(
        'Déchéance du terme',
        [
          para(
            'En cas de défaut de paiement à une échéance convenue, l’intégralité des sommes restant dues pourra être réclamée immédiatement par le bailleur, sans préjudice de ses autres droits.'
          )
        ],
        checked('clauseDecheance')
      ),
      section(
        'Caution',
        [
          para(
            '{{values.cautionNom}} intervient à l’acte en qualité de caution du débiteur, dans les termes convenus entre les parties.'
          )
        ],
        all(checked('caution'), has('cautionNom'))
      ),
      section(
        'Mention manuscrite',
        [
          para(
            'Le débiteur reproduit ci-dessous, de sa main, la mention suivante : « Bon pour reconnaissance de dette de {{values.montantDu | money}} ({{values.montantEnLettres}}) ».'
          ),
          para('……………………………………………………………………………………………………………………', { align: 'left' })
        ],
        checked('ecritureMainPropre')
      )
    ],
    signatures: [
      ...locataireSignatures('Le débiteur'),
      ...bailleurSignatures('Le créancier (bailleur ou son mandataire)'),
      { role: 'La caution', name: '{{values.cautionNom}}', showIf: all(checked('caution'), has('cautionNom')) }
    ],
    closing: 'Fait en autant d’exemplaires que de parties, le {{values.dateDocument | date}}.'
  }
);

const QUALITES_OCCUPANT = [
  'Locataire déchu du droit au bail',
  'Ancien locataire après résiliation',
  'Occupant sans droit ni titre',
  'Sous-locataire',
  'Salarié en logement de fonction',
  'Hébergé',
  'Ancien propriétaire après vente'
];

const FONDEMENTS_SOMMATION = [
  'Résiliation constatée ou prononcée',
  'Congé expiré',
  'Jugement ou ordonnance',
  'Fin du contrat de travail',
  'Occupation illicite'
];

/** Destinataire d'une trame ou d'une lettre de transmission : commissaire de justice ou avocat (saisie libre). */
const destinataireFields = (prefillName?: string, prefillAddress?: string): FieldDef[] => [
  text('commissaireNom', 'Destinataire (commissaire de justice ou avocat) : nom', {
    ...(prefillName ? { prefill: prefillName } : {})
  }),
  text('commissaireEtude', 'Destinataire : étude ou cabinet'),
  text('commissaireAdresse', 'Destinataire : adresse', { ...(prefillAddress ? { prefill: prefillAddress } : {}) })
];
const destinataireSection = (heading = 'Destinataire de la trame'): EngineSection =>
  section(
    heading,
    [
      kv([
        row('Nom', '{{values.commissaireNom}}', has('commissaireNom')),
        row('Étude ou cabinet', '{{values.commissaireEtude}}', has('commissaireEtude')),
        row('Adresse', '{{values.commissaireAdresse}}', has('commissaireAdresse'))
      ])
    ],
    anyOf(has('commissaireNom'), has('commissaireEtude'), has('commissaireAdresse'))
  );

const sommationQuitterLieux = define(
  {
    key: 'sommation-quitter-lieux',
    label: 'Trame de sommation de quitter les lieux',
    description:
      'Trame préparatoire à transmettre au commissaire de justice pour une sommation de quitter les lieux (locataire déchu, occupant sans titre…). La sommation elle-même est un acte délivré par le commissaire de justice : ce document fournit les faits, le fondement et un projet de texte à adapter.',
    keywords: keywords(
      'sommation',
      'sommation de quitter les lieux',
      'expulsion',
      'occupant sans titre',
      'libération des lieux',
      'commissaire de justice'
    )
  },
  [
    propertyStep(true, 'Lieux à libérer'),
    leaseStep(false, 'Bail concerné ou ancien bail'),
    contactStep('Occupant (fiche contact)'),
    form('sommation', 'Sommation', [
      dateDocumentField(),
      text('occupantNom', 'Nom de l’occupant', { required: true, prefill: 'lease.renterName' }),
      select('qualiteOccupant', 'Qualité de l’occupant', QUALITES_OCCUPANT, {
        required: true,
        default: QUALITES_OCCUPANT[1]
      }),
      select('fondement', 'Fondement de la sommation', FONDEMENTS_SOMMATION, {
        required: true,
        default: FONDEMENTS_SOMMATION[1]
      }),
      text('referenceDecision', 'Référence de la décision', {
        showIf: { field: 'fondement', equals: 'Jugement ou ordonnance' }
      }),
      delaiField('delai', 'Délai à laisser à l’occupant pour quitter les lieux'),
      date('dateLimiteDepart', 'Date limite pour quitter les lieux (facultatif)'),
      check('indemniteOccupation', 'Rappeler l’indemnité d’occupation', { default: true }),
      money('montantIndemnite', 'Montant de l’indemnité d’occupation', {
        showIf: { field: 'indemniteOccupation', equals: true }
      }),
      text('baseIndemnite', 'Base de l’indemnité (journalière, mensuelle…)', {
        showIf: { field: 'indemniteOccupation', equals: true }
      }),
      check('etatLieuxSortie', 'Convoquer l’occupant à un état des lieux de sortie'),
      select('notification', 'Mode de notification souhaité', MODES_NOTIFICATION, {
        required: true,
        default: MODES_NOTIFICATION[0]
      }),
      ...destinataireFields()
    ])
  ],
  {
    title: 'Trame de sommation de quitter les lieux — à transmettre au commissaire de justice',
    subtitle: 'Document préparatoire : la sommation est un acte délivré par le commissaire de justice',
    sections: [
      destinataireSection(),
      partiesSection({
        heading: 'Requérant, occupant et lieux',
        tenant: false,
        extra: [
          row('Occupant', '{{values.occupantNom}}'),
          row('Qualité de l’occupant', '{{values.qualiteOccupant}}'),
          row('Téléphone connu', '{{contact.phone}}', filled('contact.phone')),
          row('Adresse connue', '{{contact.address}}', filled('contact.address'))
        ]
      }),
      section('Fondement invoqué', [
        para('Fondement invoqué par le requérant : {{values.fondement}}.'),
        para('Référence de la décision : {{values.referenceDecision}}.', { showIf: has('referenceDecision') })
      ]),
      section('Projet de texte de sommation', [
        para(
          'Projet à adapter et à délivrer uniquement par le commissaire de justice : « Vous êtes invité(e) à quitter et à libérer les lieux désignés ci-dessus, avec vos effets et tous occupants de votre chef, dans un délai de {{values.delai}} à compter de la signification du présent acte. »'
        ),
        para('Date limite indiquée par le requérant : {{values.dateLimiteDepart | date}}.', {
          showIf: has('dateLimiteDepart')
        })
      ]),
      section(
        'Indemnité d’occupation',
        [
          para(
            'Le requérant entend se prévaloir d’une indemnité d’occupation jusqu’à la libération effective des lieux.'
          ),
          para('Montant indiqué par le requérant : {{values.montantIndemnite | money}}.', {
            showIf: has('montantIndemnite')
          }),
          para('Base de calcul : {{values.baseIndemnite}}.', { showIf: has('baseIndemnite') })
        ],
        checked('indemniteOccupation')
      ),
      section(
        'État des lieux et remise des clés',
        [
          para(
            'Le requérant souhaite que l’occupant soit convoqué à un état des lieux de sortie et invité à restituer les clés.'
          )
        ],
        checked('etatLieuxSortie')
      ),
      section('Suites et notification', [
        para(
          'À défaut de départ dans le délai fixé, le requérant se réserve la faculté de saisir la juridiction compétente, conformément à la réglementation en vigueur. Le commissaire de justice apprécie seul les mentions et formalités propres à son acte.'
        ),
        para('Mode de notification souhaité : {{values.notification}}.'),
        RESERVE
      ])
    ],
    signatures: bailleurSignatures('Le bailleur ou son mandataire (demande de délivrance)')
  }
);

const FONDEMENTS_COMMANDEMENT = [
  'Bail avec clause résolutoire',
  'Titre exécutoire (jugement, ordonnance)',
  'Reconnaissance de dette notariée',
  'Ordonnance d’injonction de payer',
  'Échéancier non respecté'
];

const commandementPayerTrame = define(
  {
    key: 'commandement-payer-trame',
    label: 'Trame de commandement de payer',
    description:
      'Trame préparée par l’agence (créancier, débiteur, fondement, décompte saisi, délai) à transmettre à un commissaire de justice. Le commandement de payer est un acte qu’il est seul à pouvoir délivrer : ce document n’en tient pas lieu.',
    keywords: keywords(
      'commandement de payer',
      'huissier',
      'commissaire de justice',
      'OHADA',
      'exécution',
      'impayés',
      'trame'
    )
  },
  [
    leaseStep(true, 'Bail concerné', false),
    tenantStep('Débiteur'),
    vendorStep('Commissaire de justice (si enregistré comme prestataire)'),
    form('commandement', 'Commandement', [
      dateDocumentField(),
      select('fondement', 'Fondement du commandement', FONDEMENTS_COMMANDEMENT, {
        required: true,
        default: FONDEMENTS_COMMANDEMENT[0]
      }),
      text('titreReference', 'Référence du titre exécutoire', {
        showIf: { field: 'fondement', equals: FONDEMENTS_COMMANDEMENT[1] }
      }),
      date('dateBail', 'Date du bail', { prefill: 'lease.startDate' }),
      money('principal', 'Principal', { required: true }),
      money('interets', 'Intérêts'),
      money('frais', 'Frais'),
      money('totalDu', 'Total réclamé (à saisir)', { required: true }),
      textarea('detailDecompte', 'Détail du décompte (périodes, échéances)'),
      delaiField('delai', 'Délai à mentionner dans l’acte'),
      check('electionDomicile', 'Prévoir l’élection de domicile chez le commissaire de justice'),
      ...destinataireFields('vendor.name', 'vendor.address')
    ])
  ],
  {
    title: 'Trame de commandement de payer — à transmettre au commissaire de justice',
    subtitle: 'Document préparatoire : le commandement est un acte délivré par le commissaire de justice',
    sections: [
      destinataireSection(),
      partiesSection({
        heading: 'Créancier et débiteur',
        tenantLabel: 'Débiteur',
        bien: false,
        extra: [
          row('Bail n°', '{{lease.number}}', filled('lease.number')),
          row('Date du bail', '{{values.dateBail | date}}', has('dateBail'))
        ]
      }),
      section('Titre ou bail invoqué', [
        para('Fondement invoqué par le créancier : {{values.fondement}}.'),
        para('Référence du titre exécutoire : {{values.titreReference}}.', { showIf: has('titreReference') })
      ]),
      section('Décompte', [
        kv([
          row('Principal', '{{values.principal | money}}'),
          row('Intérêts', '{{values.interets | money}}', has('interets')),
          row('Frais', '{{values.frais | money}}', has('frais')),
          row('Total réclamé', '{{values.totalDu | money}}')
        ]),
        para('{{values.detailDecompte}}', { showIf: has('detailDecompte') })
      ]),
      section('Projet de texte', [
        para(
          'Projet à adapter et à délivrer uniquement par le commissaire de justice : « Il vous est demandé de payer, dans un délai de {{values.delai}}, la somme totale de {{values.totalDu | money}}, selon le décompte ci-dessus. »'
        ),
        para(
          'Le bail comporte une clause dont le créancier entend se prévaloir à défaut de paiement, sous l’appréciation du commissaire de justice et de son conseil.',
          { showIf: is('fondement', FONDEMENTS_COMMANDEMENT[0]) }
        )
      ]),
      section('Suites et élection de domicile', [
        para(
          'À défaut de paiement, le créancier se réserve la faculté d’engager les voies d’exécution ou les procédures appropriées, conformément à la réglementation en vigueur.'
        ),
        para('Le créancier envisage de faire élection de domicile chez le commissaire de justice instrumentaire.', {
          showIf: checked('electionDomicile')
        })
      ]),
      section('Nature du document', [
        para(
          'Cette trame est établie par l’agence pour faciliter la saisine du commissaire de justice. Le commandement de payer est un acte dont le contenu et la signification relèvent du seul commissaire de justice.'
        )
      ])
    ],
    signatures: bailleurSignatures('Le créancier ou son mandataire (demande de délivrance)')
  }
);

const TYPES_CONGE_COMMERCIAL = [
  'Refus de renouvellement avec offre d’indemnité d’éviction',
  'Refus de renouvellement pour motif grave et légitime (sans indemnité)',
  'Congé à l’échéance du bail',
  'Reprise pour occuper ou démolir / reconstruire',
  'Non-renouvellement d’un bail dérogatoire'
];

const congeCommercialNonRenouvellement = define(
  {
    key: 'conge-commercial-non-renouvellement',
    label: 'Congé commercial / refus de renouvellement',
    description:
      'Projet de notification du bailleur refusant le renouvellement d’un bail commercial ou professionnel, ou donnant congé à l’échéance : nature du congé, motifs, indemnité éventuelle et préavis saisis par vos soins. Projet à faire valider avant toute notification.',
    keywords: keywords(
      'congé commercial',
      'refus de renouvellement',
      'bail commercial',
      'OHADA',
      'indemnité d’éviction',
      'bail professionnel'
    )
  },
  [
    propertyStep(false, 'Local'),
    leaseStep(true, 'Bail commercial ou professionnel'),
    tenantStep('Preneur'),
    form('conge', 'Congé commercial', [
      dateDocumentField(),
      select('typeConge', 'Nature du congé', TYPES_CONGE_COMMERCIAL, { required: true, allowOther: true }),
      date('dateEcheanceBail', 'Échéance du bail', { required: true, prefill: 'lease.endDate' }),
      delaiField('preavis', 'Durée du préavis', { placeholder: 'ex. : six mois' }),
      textarea('motifs', 'Motifs du refus ou du congé', { required: true }),
      money('indemniteEviction', 'Indemnité d’éviction proposée'),
      select('modeNotification', 'Mode de notification', MODES_NOTIFICATION, {
        required: true,
        default: MODES_NOTIFICATION[0]
      }),
      check('creanciersInscrits', 'Informer les créanciers inscrits sur le fonds'),
      check('rappelDroitRenouvellement', 'Rappeler au preneur la faculté de faire valoir ses droits')
    ])
  ],
  {
    title: 'Projet de congé commercial / refus de renouvellement',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant toute notification',
    sections: [
      partiesSection({ tenantLabel: 'Preneur' }),
      opening('{{values.typeConge}} — bail n° {{lease.number}}'),
      section('Bail et échéance', [
        para('Le bail n° {{lease.number}} arrive à échéance le {{values.dateEcheanceBail | date}}.'),
        ...pourCompte()
      ]),
      section('Nature du congé', [
        para(
          'Le bailleur vous notifie la décision suivante : {{values.typeConge}}, conformément aux stipulations du bail et à la réglementation en vigueur.'
        )
      ]),
      section('Motifs', [para('{{values.motifs}}')]),
      section(
        'Indemnité',
        [
          para(
            'Le bailleur envisage de vous proposer une indemnité de {{values.indemniteEviction | money}}, sous réserve de l’appréciation de la juridiction compétente en cas de désaccord.'
          )
        ],
        has('indemniteEviction')
      ),
      section('Préavis', [para('Durée de préavis retenue : {{values.preavis}}.')]),
      section(
        'Droits du preneur',
        [
          para(
            'Vous conservez la faculté de faire valoir vos droits, notamment de saisir la juridiction compétente, dans les conditions prévues par la réglementation en vigueur.'
          )
        ],
        checked('rappelDroitRenouvellement')
      ),
      section(
        'Créanciers inscrits',
        [
          para(
            'Le présent congé est susceptible d’être porté à la connaissance des créanciers inscrits sur le fonds, lorsque la réglementation le prévoit.'
          )
        ],
        checked('creanciersInscrits')
      ),
      section('Notification', [
        para('Le présent courrier vous est notifié par le moyen suivant : {{values.modeNotification}}.'),
        RESERVE,
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures()
  }
);

definitions.push(
  reclamationDepotGarantie,
  reconnaissanceDeDette,
  sommationQuitterLieux,
  commandementPayerTrame,
  congeCommercialNonRenouvellement
);

// ---------------------------------------------------------------------------
// P2 (suite) : désistement, dossier contentieux, saisine du commissaire de justice, mandat, offre de vente
// ---------------------------------------------------------------------------

const desistementProcedure = define(
  {
    key: 'desistement-procedure',
    label: 'Lettre de désistement',
    description:
      'Projet de lettre par laquelle le bailleur renonce à une procédure ou à une demande (congé, mise en demeure, résiliation, expulsion), par exemple après règlement : objet du désistement, cause, frais, réserves. Projet à faire valider par l’avocat ou le commissaire de justice.',
    keywords: keywords('désistement', 'renonciation', 'abandon de procédure', 'règlement', 'retrait de la demande')
  },
  [
    leaseStep(true, 'Bail concerné', false),
    tenantStep(),
    contactStep('Avocat ou commissaire de justice'),
    form('desistement', 'Désistement', [
      dateDocumentField(),
      select(
        'natureDesistement',
        'Objet du désistement',
        [
          'Désistement d’instance',
          'Désistement d’action',
          'Retrait d’un congé',
          'Retrait d’une mise en demeure',
          'Abandon de la procédure d’expulsion',
          'Retrait d’un commandement'
        ],
        { required: true, default: 'Désistement d’instance' }
      ),
      text('juridiction', 'Juridiction saisie'),
      text('numeroRG', 'Numéro de rôle / dossier'),
      select(
        'cause',
        'Cause du désistement',
        [
          'Paiement intégral',
          'Accord amiable',
          'Départ volontaire du locataire',
          'Changement de stratégie',
          'Erreur de procédure',
          'Décès / autre événement'
        ],
        { required: true, allowOther: true, default: 'Paiement intégral' }
      ),
      check('fraisAChargeLocataire', 'Indiquer que les frais restent à la charge du locataire'),
      textarea('reserves', 'Réserves'),
      check('acceptationAdverse', 'Mentionner que l’acceptation de la partie adverse peut être requise'),
      ...destinataireFields('contact.fullName', 'contact.address')
    ])
  ],
  {
    title: 'Projet de lettre de désistement',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider par votre conseil',
    sections: [
      destinataireSection('Destinataire'),
      partiesSection({ bien: false, extra: [row('Bail n°', '{{lease.number}}', filled('lease.number'))] }),
      opening('{{values.natureDesistement}}'),
      section(
        'Identification de l’affaire',
        [
          kv([
            row('Juridiction ou autorité saisie', '{{values.juridiction}}', has('juridiction')),
            row('Numéro de rôle / dossier', '{{values.numeroRG}}', has('numeroRG'))
          ])
        ],
        anyOf(has('juridiction'), has('numeroRG'))
      ),
      section('Objet', [
        para(
          'Par la présente, le bailleur vous informe de sa volonté de procéder à l’acte suivant : {{values.natureDesistement}}.'
        ),
        ...pourCompte()
      ]),
      section('Cause', [para('Cette décision est motivée par : {{values.cause}}.')]),
      section(
        'Frais',
        [
          para(
            'Le bailleur indique que les frais déjà exposés restent, selon lui, à la charge du locataire, sous réserve de l’appréciation de la juridiction ou de l’accord des parties.'
          )
        ],
        checked('fraisAChargeLocataire')
      ),
      section('Réserves', [para('{{values.reserves}}')], has('reserves')),
      section(
        'Acceptation',
        [
          para(
            'Selon les règles applicables, le présent désistement peut être subordonné à l’acceptation de la partie adverse, qui sera sollicitée si nécessaire.'
          )
        ],
        checked('acceptationAdverse')
      ),
      section('Conclusion', [
        para('Nous vous prions de bien vouloir en prendre acte et de nous confirmer la suite donnée à cette demande.'),
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures('Le bailleur ou son mandataire')
  }
);

const STADES_DOSSIER = [
  'Phase amiable',
  'Mise en demeure envoyée',
  'Commandement délivré',
  'Juridiction saisie',
  'Décision obtenue',
  'Exécution en cours',
  'Dossier clos'
];

const dossierContentieuxFiche = define(
  {
    key: 'dossier-contentieux-fiche',
    label: 'Dossier de contentieux (fiche récapitulative)',
    description:
      'Fiche interne de suivi d’un contentieux locatif : stade, créance et montants recouvrés, intervenants, chronologie des actes, procédures, pièces au dossier, prochaines échéances et stratégie.',
    keywords: keywords('contentieux', 'dossier', 'suivi', 'recouvrement', 'chronologie', 'fiche récapitulative')
  },
  [
    propertyStep(false, 'Bien'),
    leaseStep(true, 'Bail concerné'),
    tenantStep(),
    form('dossier', 'Dossier', [
      dateDocumentField(),
      select('stade', 'Stade du dossier', STADES_DOSSIER, { required: true, default: STADES_DOSSIER[0] }),
      text('numeroDossier', 'Numéro de dossier / rôle'),
      money('creanceInitiale', 'Créance initiale', { required: true }),
      money('montantRecouvre', 'Montant déjà recouvré'),
      money('resteDu', 'Reste dû (à saisir)'),
      text('avocat', 'Avocat / conseil'),
      text('commissaireJustice', 'Commissaire de justice'),
      textarea('chronologie', 'Chronologie des actes', { required: true }),
      textarea('procedures', 'Procédures engagées'),
      multi('piecesDossier', 'Pièces au dossier', PIECES_DOSSIER, { allowOther: true }),
      date('prochaineEcheance', 'Prochaine échéance'),
      textarea('strategie', 'Stratégie / prochaines actions'),
      select('niveauRisque', 'Évaluation du risque', ['Faible', 'Moyen', 'Élevé', 'Probablement irrécouvrable']),
      text('responsable', 'Responsable du dossier', { prefill: 'actor.fullName' })
    ])
  ],
  {
    title: 'Fiche de dossier contentieux locatif',
    subtitle: 'Bail n° {{lease.number}} — document interne',
    sections: [
      section('Identification du dossier', [
        kv([
          row('Stade', '{{values.stade}}'),
          row('Numéro de dossier / rôle', '{{values.numeroDossier}}', has('numeroDossier')),
          row('Avocat / conseil', '{{values.avocat}}', has('avocat')),
          row('Commissaire de justice', '{{values.commissaireJustice}}', has('commissaireJustice')),
          row('Évaluation du risque', '{{values.niveauRisque}}', has('niveauRisque')),
          row('Prochaine échéance', '{{values.prochaineEcheance | date}}', has('prochaineEcheance'))
        ])
      ]),
      partiesSection({ heading: 'Parties et bien' }),
      section('Créance et décompte', [
        kv([
          row('Créance initiale', '{{values.creanceInitiale | money}}'),
          row('Montant déjà recouvré', '{{values.montantRecouvre | money}}', has('montantRecouvre')),
          row('Reste dû', '{{values.resteDu | money}}', has('resteDu'))
        ])
      ]),
      section('Chronologie des actes', [para('{{values.chronologie}}')]),
      section('Procédures engagées', [para('{{values.procedures}}')], has('procedures')),
      section('Pièces au dossier', [para('{{values.piecesDossier | list}}.')], has('piecesDossier')),
      section('Stratégie et prochaines actions', [para('{{values.strategie}}')], has('strategie'))
    ],
    signatures: [
      { role: 'Visa du responsable', name: '{{values.responsable}}', showIf: has('responsable') },
      { role: 'Visa du responsable', showIf: missing('responsable') }
    ],
    closing: 'Fiche établie le {{values.dateDocument | date}}, à usage interne.'
  }
);

const MISSIONS_COMMISSAIRE = [
  'Signification d’une mise en demeure',
  'Commandement de payer',
  'Signification de congé',
  'Constat d’abandon des lieux',
  'Constat de dégradations',
  'Constat d’occupation / sous-location',
  'Inventaire des biens',
  'Exécution d’une décision d’expulsion',
  'Mesure de saisie',
  'Sommation interpellative'
];

const lettreCommissaireJustice = define(
  {
    key: 'lettre-commissaire-justice',
    label: 'Lettre de saisine d’un commissaire de justice',
    description:
      'Lettre de transmission à un commissaire de justice (ex-huissier) pour lui demander de signifier un acte, dresser un constat ou exécuter une décision : mission, faits utiles, lieux, pièces, urgence et provision. Le commissaire de justice apprécie les conditions de son intervention.',
    keywords: keywords('huissier', 'commissaire de justice', 'saisine', 'signification', 'constat', 'exécution')
  },
  [
    propertyStep(true, 'Lieux'),
    leaseStep(false, 'Bail concerné'),
    vendorStep('Commissaire de justice (si enregistré comme prestataire)'),
    form('saisine', 'Mission', [
      dateDocumentField(),
      select('mission', 'Mission demandée', MISSIONS_COMMISSAIRE, { required: true, allowOther: true }),
      textarea('faits', 'Faits utiles et objet précis', { required: true }),
      date('dateSouhaiteeIntervention', 'Date souhaitée d’intervention'),
      check('urgence', 'Intervention urgente'),
      text('personneARencontrer', 'Personne à rencontrer sur place'),
      textarea('piecesJointes', 'Pièces jointes'),
      money('provisionFrais', 'Provision sur frais proposée'),
      check('autorisationJudiciaire', 'Une décision judiciaire a déjà été obtenue'),
      text('referenceDecision', 'Référence de la décision', {
        showIf: { field: 'autorisationJudiciaire', equals: true }
      }),
      text('contactReferent', 'Contact à l’agence', { prefill: 'actor.fullName' }),
      ...destinataireFields('vendor.name', 'vendor.address')
    ])
  ],
  {
    title: 'Lettre de saisine d’un commissaire de justice',
    subtitle: 'Lettre de transmission : l’acte ou le constat relève du commissaire de justice',
    sections: [
      destinataireSection('Destinataire'),
      partiesSection({ heading: 'Requérant et lieux', tenantLabel: 'Personne concernée' }),
      opening('demande d’intervention — {{values.mission}}'),
      section('Identification du requérant', pourCompte()),
      section('Mission demandée', [
        para('Nous vous demandons de bien vouloir procéder à la mission suivante : {{values.mission}}.'),
        para('Personne à rencontrer sur place : {{values.personneARencontrer}}.', {
          showIf: has('personneARencontrer')
        })
      ]),
      section('Faits utiles', [para('{{values.faits}}')]),
      section(
        'Décision judiciaire',
        [
          para('Une décision judiciaire a déjà été obtenue ; référence : {{values.referenceDecision}}.', {
            showIf: has('referenceDecision')
          }),
          para('Une décision judiciaire a déjà été obtenue ; sa copie vous sera communiquée.', {
            showIf: missing('referenceDecision')
          })
        ],
        checked('autorisationJudiciaire')
      ),
      section('Pièces jointes', [para('{{values.piecesJointes}}')], has('piecesJointes')),
      section(
        'Délais',
        [
          para('Nous souhaiterions que votre intervention ait lieu le {{values.dateSouhaiteeIntervention | date}}.', {
            showIf: has('dateSouhaiteeIntervention')
          }),
          para('La situation présente un caractère urgent.', { showIf: checked('urgence') })
        ],
        anyOf(has('dateSouhaiteeIntervention'), checked('urgence'))
      ),
      section(
        'Provision',
        [para('Nous vous proposons le versement d’une provision sur frais de {{values.provisionFrais | money}}.')],
        has('provisionFrais')
      ),
      section('Contact et appréciation', [
        para('Votre interlocuteur à l’agence : {{values.contactReferent}} — {{agency.name}}.', {
          showIf: has('contactReferent')
        }),
        para(
          'Il vous appartient d’apprécier les conditions de votre intervention et la forme de l’acte ou du constat à établir.'
        ),
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures()
  }
);

const OBJETS_MANDAT = [
  'Procédure d’expulsion',
  'Résiliation du bail',
  'Recouvrement de créance',
  'Injonction de payer',
  'Conciliation / médiation',
  'Représentation à l’audience',
  'Exécution d’une décision'
];

const POUVOIRS_MANDAT = [
  'Assigner et faire assigner',
  'Déposer des conclusions',
  'Transiger',
  'Se désister',
  'Encaisser les sommes',
  'Exercer des recours',
  'Faire exécuter les décisions',
  'Se substituer un confrère'
];

const mandatAdLitem = define(
  {
    key: 'mandat-ad-litem',
    label: 'Mandat ad litem',
    description:
      'Projet de pouvoir donné par le propriétaire à son avocat ou mandataire pour le représenter dans une procédure : objet, pouvoirs, durée et honoraires. Projet à faire valider par l’avocat ; il ne remplace pas les formalités de constitution d’avocat.',
    keywords: keywords('mandat ad litem', 'avocat', 'représentation', 'procédure', 'pouvoir', 'mandat')
  },
  [
    ownerEntity('Mandant (propriétaire)', true),
    leaseStep(false, 'Litige concerné (bail)', false),
    contactStep('Avocat / mandataire'),
    form('mandat', 'Mandat', [
      dateDocumentField(),
      text('mandataireNom', 'Nom du mandataire (avocat)', { required: true, prefill: 'contact.fullName' }),
      text('barreauOuCabinet', 'Barreau ou cabinet'),
      text('mandataireAdresse', 'Adresse du mandataire', { prefill: 'contact.address' }),
      select('objetMandat', 'Objet du mandat', OBJETS_MANDAT, { required: true, allowOther: true }),
      multi('pouvoirs', 'Pouvoirs conférés', POUVOIRS_MANDAT, { required: true, allowOther: true }),
      date('dateDebut', 'Début du mandat', { required: true, prefill: 'today' }),
      date('dateFin', 'Fin du mandat (facultatif)'),
      check('honorairesConvenus', 'Honoraires convenus à part')
    ])
  ],
  {
    title: 'Projet de mandat ad litem',
    subtitle: 'Projet à faire valider par l’avocat mandataire',
    sections: [
      section('Identité du mandant', [
        kv([
          row('Nom', '{{owner.fullName}}'),
          row('Adresse', '{{owner.address}}', filled('owner.address')),
          row('Téléphone', '{{owner.phone}}', filled('owner.phone')),
          row('Bail concerné', 'n° {{lease.number}}', filled('lease.number'))
        ])
      ]),
      section('Identité du mandataire', [
        kv([
          row('Nom', '{{values.mandataireNom}}'),
          row('Barreau ou cabinet', '{{values.barreauOuCabinet}}', has('barreauOuCabinet')),
          row('Adresse', '{{values.mandataireAdresse}}', has('mandataireAdresse'))
        ])
      ]),
      section('Objet du mandat', [
        para(
          'Le mandant donne mandat au mandataire de le représenter et de défendre ses intérêts dans la procédure suivante : {{values.objetMandat}}.'
        )
      ]),
      section('Pouvoirs conférés', [para('Le mandataire est habilité à : {{values.pouvoirs | list}}.')]),
      section('Durée', [
        para('Le mandat prend effet le {{values.dateDebut | date}} et prend fin le {{values.dateFin | date}}.', {
          showIf: has('dateFin')
        }),
        para(
          'Le mandat prend effet le {{values.dateDebut | date}} et se poursuit jusqu’à la fin de la procédure ou sa révocation.',
          {
            showIf: missing('dateFin')
          }
        )
      ]),
      section(
        'Honoraires',
        [
          para(
            'Les honoraires du mandataire font l’objet d’une convention distincte entre le mandant et le mandataire.'
          )
        ],
        checked('honorairesConvenus')
      ),
      section('Portée du document', [
        para(
          'Le présent projet n’est pas un acte de constitution d’avocat : les formes de la représentation en justice relèvent des règles du barreau compétent. L’agence {{agency.name}} intervient seulement pour la préparation du document.'
        )
      ])
    ],
    signatures: [
      { role: 'Le mandant', name: '{{owner.fullName}}' },
      { role: 'Le mandataire', name: '{{values.mandataireNom}}' }
    ],
    closing: 'Fait en deux exemplaires, le {{values.dateDocument | date}}.'
  }
);

const offreVenteLocataire = define(
  {
    key: 'offre-vente-locataire',
    label: 'Offre de vente au locataire',
    description:
      'Projet d’offre de vente du bien loué adressée au locataire d’habitation : prix, modalités de paiement, délais de réponse et de paiement saisis par vos soins. Projet à faire valider avant envoi.',
    keywords: keywords('offre de vente', 'vente du bien loué', 'vente au locataire', 'locataire')
  },
  [
    propertyStep(true, 'Bien mis en vente'),
    leaseStep(true, 'Bail en cours'),
    ownerEntity('Vendeur'),
    form('offre', 'Offre de vente', [
      dateDocumentField(),
      money('prixVente', 'Prix de vente proposé', { required: true }),
      select('modalitePaiement', 'Modalité de paiement', ['Comptant', 'Avec crédit bancaire', 'Paiement échelonné'], {
        required: true,
        default: 'Comptant'
      }),
      delaiField('delaiReponse', 'Délai laissé au locataire pour répondre'),
      delaiField('delaiPaiement', 'Délai de paiement après acceptation'),
      select('notification', 'Mode de notification', MODES_ENVOI, { required: true, default: MODES_ENVOI[0] }),
      text('notaireOuAgence', 'Notaire ou agence chargés de la vente'),
      check(
        'engagementInformation',
        'Le bailleur s’engage à informer préalablement le locataire de toute vente à des conditions plus favorables',
        {
          default: false,
          helpText:
            'Engagement volontaire du bailleur, non imposé par ce document : à cocher uniquement si le bailleur le souhaite et à faire valider par votre conseil.'
        }
      ),
      check('venteAFamille', 'La vente envisagée concerne un membre de la famille du bailleur'),
      textarea('conditionsParticulieres', 'Conditions particulières')
    ])
  ],
  {
    title: 'Projet d’offre de vente au locataire',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection({ ownerStep: true, tenantLabel: 'Locataire (destinataire de l’offre)' }),
      opening('offre de vente du bien loué, bail n° {{lease.number}}'),
      section('Bien concerné', [
        para(
          'Le bien concerné est celui désigné ci-dessus, que vous occupez en qualité de locataire en vertu du bail n° {{lease.number}}.'
        ),
        ...pourCompte()
      ]),
      section('Prix et conditions', [
        para('Le bailleur envisage de vendre le bien au prix de {{values.prixVente | money}}.'),
        para('Modalité de paiement : {{values.modalitePaiement}}.'),
        para('Notaire ou agence chargés de la vente : {{values.notaireOuAgence}}.', { showIf: has('notaireOuAgence') }),
        para('Conditions particulières : {{values.conditionsParticulieres}}', {
          showIf: has('conditionsParticulieres')
        })
      ]),
      section('Délai de réponse', [
        para(
          'Vous disposez d’un délai de {{values.delaiReponse}} à compter de la réception de la présente offre pour faire connaître votre acceptation ou formuler une contre-proposition.'
        )
      ]),
      section('Délai de paiement', [
        para(
          'En cas d’acceptation, le paiement interviendrait dans un délai de {{values.delaiPaiement}} à compter de l’acceptation.'
        )
      ]),
      section(
        'Engagement du bailleur',
        [para('Le bailleur s’engage à vous informer préalablement de toute vente à des conditions plus favorables.')],
        checked('engagementInformation')
      ),
      section(
        'Observation',
        [
          para(
            'Le bailleur indique que la vente envisagée concerne un membre de sa famille ; le régime applicable est à vérifier avant l’envoi de la présente offre.'
          )
        ],
        checked('venteAFamille')
      ),
      section('Notification', [
        para('La présente offre vous est notifiée par le moyen suivant : {{values.notification}}.'),
        POLITESSE
      ])
    ],
    signatures: bailleurSignatures('Le bailleur ou son mandataire', true)
  }
);

definitions.push(
  desistementProcedure,
  dossierContentieuxFiche,
  lettreCommissaireJustice,
  mandatAdLitem,
  offreVenteLocataire
);

// ---------------------------------------------------------------------------
// P2 (fin) et P3 : transaction, abandon, charges, mainlevée
// ---------------------------------------------------------------------------

const OBJETS_LITIGE = [
  'Loyers et charges impayés',
  'Dégradations / réparations',
  'Dépôt de garantie',
  'Sortie anticipée',
  'Troubles de jouissance',
  'Contestation de charges',
  'Sous-location',
  'Occupation sans titre'
];

const MODES_PAIEMENT_ACCORD = ['Comptant à la signature', 'Échelonné', 'Compensation avec le dépôt'];

const protocoleAccordTransaction = define(
  {
    key: 'protocole-accord-transaction',
    label: 'Protocole d’accord / transaction',
    description:
      'Projet d’accord amiable mettant fin à un litige locatif (dettes, dégradations, occupation) moyennant des concessions réciproques : exposé, concessions, montants et échéances saisis, inexécution, renonciation, droit applicable. Projet à faire valider avant signature.',
    keywords: keywords(
      'protocole d’accord',
      'transaction',
      'règlement amiable',
      'litige',
      'concessions réciproques',
      'accord'
    )
  },
  [
    propertyStep(false, 'Bien'),
    leaseStep(false, 'Bail concerné'),
    contactStep('Cocontractant', true),
    form('protocole', 'Protocole', [
      dateDocumentField(),
      select('objetLitige', 'Objet du litige', OBJETS_LITIGE, { required: true, allowOther: true }),
      textarea('expose', 'Exposé du différend', { required: true }),
      textarea('concessions', 'Concessions réciproques', { required: true }),
      money('montantAccord', 'Montant fixé par l’accord'),
      select('modePaiement', 'Modalités de paiement', MODES_PAIEMENT_ACCORD, { default: MODES_PAIEMENT_ACCORD[0] }),
      ...echeanceFields({ field: 'modePaiement', equals: MODES_PAIEMENT_ACCORD[1] }, false),
      date('dateLimiteExecution', 'Date limite d’exécution'),
      select('clausePenale', 'En cas d’inexécution', [
        'Reprise des poursuites',
        'Clause pénale',
        'Déchéance du terme',
        'Aucune'
      ]),
      text('detailClausePenale', 'Précisions sur l’inexécution (montant, conditions)'),
      check('renonciationInstance', 'Renonciation réciproque à toute instance relative au différend'),
      check('homologation', 'Prévoir une demande d’homologation ou de constatation (force exécutoire)'),
      check('confidentialite', 'Prévoir une clause de confidentialité'),
      select('droitApplicable', 'Droit applicable', ['Droit ivoirien', 'Droit guinéen', 'Droit OHADA'], {
        default: 'Droit ivoirien'
      })
    ])
  ],
  {
    title: 'Projet de protocole d’accord (transaction)',
    subtitle: 'Projet à faire valider avant signature',
    sections: [
      partiesSection({
        heading: 'Parties',
        tenant: false,
        extra: [
          row('Cocontractant', '{{contact.fullName}}', filled('contact.fullName')),
          row('Adresse du cocontractant', '{{contact.address}}', filled('contact.address')),
          row('Téléphone du cocontractant', '{{contact.phone}}', filled('contact.phone'))
        ]
      }),
      section('Exposé du différend', [para('Objet du litige : {{values.objetLitige}}.'), para('{{values.expose}}')]),
      section('Objet du protocole', [
        para(
          'Les parties conviennent de mettre fin au différend décrit ci-dessus selon les termes du présent protocole, dans les limites qu’il définit.'
        )
      ]),
      section('Concessions réciproques', [para('{{values.concessions}}')]),
      section(
        'Montants et échéances',
        [
          para('Montant fixé par l’accord : {{values.montantAccord | money}}.', { showIf: has('montantAccord') }),
          para('Modalités de paiement : {{values.modePaiement}}.', { showIf: has('modePaiement') }),
          kv(echeanceRows(), is('modePaiement', MODES_PAIEMENT_ACCORD[1])),
          para('Échéances suivantes : {{values.echeancesSuite}}', { showIf: has('echeancesSuite') }),
          para('Les engagements ci-dessus seront exécutés au plus tard le {{values.dateLimiteExecution | date}}.', {
            showIf: has('dateLimiteExecution')
          })
        ],
        anyOf(has('montantAccord'), has('modePaiement'), has('dateLimiteExecution'))
      ),
      section(
        'Inexécution',
        [
          para(
            'En cas d’inexécution du présent protocole par l’une des parties, la conséquence suivante est convenue : {{values.clausePenale}}.'
          ),
          para('Précisions : {{values.detailClausePenale}}.', { showIf: has('detailClausePenale') })
        ],
        all(has('clausePenale'), { path: 'values.clausePenale', notEquals: 'Aucune' })
      ),
      section(
        'Renonciation',
        [
          para(
            'Sous réserve de l’exécution intégrale du présent protocole, chaque partie renonce à engager ou poursuivre toute instance relative au différend décrit ci-dessus.'
          )
        ],
        checked('renonciationInstance')
      ),
      section(
        'Force exécutoire',
        [
          para(
            'Les parties envisagent de demander l’homologation ou la constatation du présent accord par l’autorité compétente, afin de lui conférer force exécutoire, selon les formes prévues par la réglementation en vigueur.'
          )
        ],
        checked('homologation')
      ),
      section(
        'Confidentialité',
        [
          para(
            'Les parties s’engagent à garder confidentiels les termes du présent protocole, sauf obligation légale ou nécessité de son exécution.'
          )
        ],
        checked('confidentialite')
      ),
      section(
        'Droit applicable',
        [
          para(
            'Le présent protocole est soumis au droit suivant : {{values.droitApplicable}}. Les difficultés relatives à son exécution relèvent des juridictions compétentes.'
          )
        ],
        has('droitApplicable')
      )
    ],
    signatures: [
      ...bailleurSignatures('Le bailleur ou son mandataire'),
      { role: 'Le cocontractant', name: '{{contact.fullName}}', showIf: filled('contact.fullName') }
    ],
    closing: 'Fait en autant d’exemplaires que de parties, le {{values.dateDocument | date}}.'
  }
);

const pvConstatAbandon = define(
  {
    key: 'pv-constat-abandon',
    label: 'Trame de demande de constat d’abandon et d’inventaire',
    description:
      'Trame de requête à transmettre au commissaire de justice pour faire constater l’éventuel abandon d’un logement : faits et indices, diligences, demandes (constat, ouverture des portes, inventaire) et tableau d’inventaire à compléter. Ce document n’est pas le procès-verbal, qui relève du commissaire de justice.',
    keywords: keywords(
      'abandon',
      'constat d’abandon',
      'ouverture des portes',
      'inventaire',
      'déguerpissement',
      'biens du locataire'
    )
  },
  [
    propertyStep(true, 'Lieux supposés abandonnés'),
    leaseStep(true, 'Bail concerné'),
    vendorStep('Commissaire de justice (si enregistré comme prestataire)'),
    form('abandon', 'Abandon présumé', [
      dateDocumentField(),
      date('dateDerniereOccupation', 'Dernière présence connue'),
      date('dateDernierPaiement', 'Dernier paiement'),
      money('loyersImpayes', 'Loyers échus impayés'),
      multi(
        'indicesAbandon',
        'Indices d’abandon',
        [
          'Absence prolongée',
          'Boîte aux lettres débordante',
          'Compteurs arrêtés',
          'Témoignage des voisins',
          'Logement vidé',
          'Locataire injoignable (téléphone, e-mail)',
          'Volets et fenêtres fermés',
          'Factures impayées'
        ],
        { required: true, allowOther: true }
      ),
      textarea('diligencesFaites', 'Diligences déjà faites pour joindre le locataire', { required: true }),
      check('demandeOuverturePortes', 'Examiner une autorisation d’ouverture des portes', { default: true }),
      check('inventaireBiens', 'Faire dresser l’inventaire des biens trouvés', { default: true }),
      text('lieuStockage', 'Lieu de conservation des biens'),
      ...destinataireFields('vendor.name', 'vendor.address')
    ])
  ],
  {
    title: 'Trame de demande de constat d’abandon et d’inventaire — à transmettre au commissaire de justice',
    subtitle: 'Bail n° {{lease.number}} — ce document n’est pas un procès-verbal',
    sections: [
      destinataireSection(),
      partiesSection({ heading: 'Bail et lieux', tenantLabel: 'Locataire supposé absent' }),
      section('Faits et indices d’abandon', [
        kv([
          row('Dernière présence connue', '{{values.dateDerniereOccupation | date}}', has('dateDerniereOccupation')),
          row('Dernier paiement', '{{values.dateDernierPaiement | date}}', has('dateDernierPaiement')),
          row('Loyers échus impayés', '{{values.loyersImpayes | money}}', has('loyersImpayes'))
        ]),
        para('Indices relevés par le bailleur : {{values.indicesAbandon | list}}.')
      ]),
      section('Diligences effectuées', [para('{{values.diligencesFaites}}')]),
      section('Demande de constat', [
        para(
          'Le bailleur demande au commissaire de justice d’apprécier l’opportunité de constater l’état des lieux et l’éventuel abandon, selon les formes qui lui sont propres.'
        )
      ]),
      section(
        'Ouverture des portes',
        [
          para(
            'Le bailleur souhaite que soit examinée la possibilité d’obtenir l’autorisation d’ouverture des portes auprès de l’autorité judiciaire compétente.'
          )
        ],
        checked('demandeOuverturePortes')
      ),
      section(
        'Inventaire des biens',
        [
          para('Le bailleur souhaite qu’un inventaire des biens trouvés dans les lieux soit dressé.'),
          para('Lieu de conservation envisagé : {{values.lieuStockage}}.', { showIf: has('lieuStockage') }),
          {
            type: 'table',
            columns: ['N°', 'Bien ou objet constaté', 'Observations'],
            rows: [
              ['1', '', ''],
              ['2', '', ''],
              ['3', '', ''],
              ['4', '', ''],
              ['5', '', ''],
              ['6', '', '']
            ]
          }
        ],
        checked('inventaireBiens')
      ),
      section('Nature du document', [
        para(
          'Cette trame n’est pas un procès-verbal : le constat d’abandon, l’inventaire et leurs mentions relèvent du seul commissaire de justice. Les droits du bailleur, notamment pour les loyers échus, sont expressément réservés.'
        )
      ])
    ],
    signatures: bailleurSignatures('Le bailleur ou son mandataire (demande de constat)')
  }
);

const SENS_CHARGES = ['Réponse du bailleur à une contestation', 'Contestation émise pour le locataire'];

const reponseContestationCharges = define(
  {
    key: 'reponse-contestation-charges',
    label: 'Contestation ou réponse à contestation de charges',
    description:
      'Projet de courrier du bailleur répondant à la contestation de charges locatives, ou du locataire contestant le décompte de charges : exercice, postes contestés, argumentaire, position retenue et délai de réponse saisi.',
    keywords: keywords('charges', 'contestation', 'régularisation', 'décompte de charges', 'réponse', 'justificatifs')
  },
  [
    leaseStep(true, 'Bail concerné', false),
    tenantStep(),
    form('charges', 'Charges contestées', [
      dateDocumentField(),
      select('sens', 'Sens du courrier', SENS_CHARGES, { required: true, default: SENS_CHARGES[0] }),
      date('exerciceDebut', 'Exercice concerné : début', { required: true }),
      date('exerciceFin', 'Exercice concerné : fin'),
      multi(
        'postesContestes',
        'Postes contestés',
        [
          'Eau',
          'Électricité des parties communes',
          'Gardiennage',
          'Entretien des parties communes',
          'Ordures ménagères',
          'Ascenseur',
          'Groupe électrogène',
          'Espaces verts',
          'Assurance immeuble',
          'Taxes',
          'Frais de gestion',
          'Réparations (grosses réparations)'
        ],
        { required: true, allowOther: true }
      ),
      money('montantContesteDemande', 'Montant contesté ou réclamé'),
      textarea('argumentaire', 'Argumentaire', { required: true }),
      check('justificatifsJoints', 'Justificatifs joints'),
      select(
        'issue',
        'Position retenue',
        [
          'Maintien du décompte',
          'Rectification partielle',
          'Remboursement',
          'Avoir sur loyers futurs',
          'Proposition de réunion'
        ],
        { showIf: { field: 'sens', equals: SENS_CHARGES[0] } }
      ),
      delaiField('delaiReponse', 'Délai de réponse')
    ])
  ],
  {
    title: 'Projet de courrier — charges locatives contestées',
    subtitle: 'Bail n° {{lease.number}} — projet à faire valider avant envoi',
    sections: [
      partiesSection({ bien: false, extra: [row('Bail n°', '{{lease.number}}', filled('lease.number'))] }),
      opening('charges locatives, bail n° {{lease.number}}'),
      section('Exercice concerné', [
        para('Exercice concerné : du {{values.exerciceDebut | date}} au {{values.exerciceFin | date}}.', {
          showIf: has('exerciceFin')
        }),
        para('Exercice concerné : à compter du {{values.exerciceDebut | date}}.', { showIf: missing('exerciceFin') })
      ]),
      section('Postes contestés', [
        para('Postes concernés : {{values.postesContestes | list}}.'),
        para('Montant contesté ou réclamé : {{values.montantContesteDemande | money}}.', {
          showIf: has('montantContesteDemande')
        })
      ]),
      section(
        'Réponse du bailleur',
        [
          para(
            'Faisant suite à votre contestation, le bailleur vous apporte les éléments suivants, sous réserve des stipulations du bail et de la réglementation en vigueur :'
          ),
          para('{{values.argumentaire}}'),
          para('Position retenue : {{values.issue}}.', { showIf: has('issue') })
        ],
        is('sens', SENS_CHARGES[0])
      ),
      section(
        'Contestation du locataire',
        [
          para('Je conteste le décompte de charges pour les postes ci-dessus, pour les raisons suivantes :'),
          para('{{values.argumentaire}}'),
          para('Je vous demande de bien vouloir me communiquer les justificatifs correspondants.')
        ],
        is('sens', SENS_CHARGES[1])
      ),
      section(
        'Pièces',
        [para('Les justificatifs correspondants sont joints au présent courrier.')],
        checked('justificatifsJoints')
      ),
      section('Délai de réponse', [
        para(
          'Une réponse est attendue dans un délai de {{values.delaiReponse}} à compter de la réception du présent courrier.'
        ),
        POLITESSE
      ])
    ],
    signatures: [
      ...guarded(bailleurSignatures(), is('sens', SENS_CHARGES[0])),
      ...locataireSignatures('Le locataire', is('sens', SENS_CHARGES[1]))
    ]
  }
);

const MESURES_MAINLEVEE = [
  'Saisie conservatoire',
  'Saisie-vente',
  'Saisie-attribution',
  'Opposition',
  'Hypothèque',
  'Garantie / caution',
  'Retenue sur dépôt de garantie',
  'Clause résolutoire invoquée',
  'Nantissement du fonds'
];

const mainlevee = define(
  {
    key: 'mainlevee',
    label: 'Mainlevée',
    description:
      'Projet d’acte levant une mesure ou une garantie devenue sans objet (saisie, opposition, hypothèque, caution, retenue) : mesure visée, cause, date d’effet, frais et personnes à informer. Les formalités de publicité éventuelles sont à vérifier auprès de l’autorité compétente.',
    keywords: keywords('mainlevée', 'levée', 'saisie', 'garantie', 'caution', 'opposition')
  },
  [
    leaseStep(false, 'Bail ou dossier concerné', false),
    contactStep('Bénéficiaire de la mainlevée'),
    form('mainlevee', 'Mainlevée', [
      dateDocumentField(),
      select('natureMesure', 'Mesure levée', MESURES_MAINLEVEE, { required: true, allowOther: true }),
      textarea('referenceMesure', 'Référence de la mesure (décision, acte)', { required: true }),
      select(
        'cause',
        'Cause de la mainlevée',
        [
          'Paiement intégral',
          'Accord amiable',
          'Décision judiciaire',
          'Renonciation du créancier',
          'Prescription',
          'Erreur'
        ],
        { required: true, default: 'Paiement intégral' }
      ),
      date('dateEffet', 'Date d’effet', { required: true }),
      text('beneficiaireNom', 'Bénéficiaire de la mainlevée', { prefill: 'contact.fullName' }),
      check('fraisACharge', 'Frais de la mainlevée à la charge du débiteur'),
      text('destinatairesInformes', 'Personnes à informer (greffe, banque, conservateur)'),
      check('publicite', 'Une formalité de publicité ou d’inscription est requise')
    ])
  ],
  {
    title: 'Projet de mainlevée',
    subtitle: 'Projet à faire valider avant signature',
    sections: [
      partiesSection({
        heading: 'Parties',
        tenant: false,
        bien: false,
        extra: [
          row('Bail ou dossier n°', '{{lease.number}}', filled('lease.number')),
          row('Bénéficiaire de la mainlevée', '{{values.beneficiaireNom}}', has('beneficiaireNom')),
          row('Adresse du bénéficiaire', '{{contact.address}}', filled('contact.address'))
        ]
      }),
      section('Mesure concernée', [
        para('Mesure levée : {{values.natureMesure}}.'),
        para('Référence : {{values.referenceMesure}}')
      ]),
      section('Cause de la levée', [para('La mesure ci-dessus est levée pour la cause suivante : {{values.cause}}.')]),
      section('Effet', [
        para(
          'Le soussigné déclare consentir à la levée de la mesure désignée ci-dessus à compter du {{values.dateEffet | date}}, sous réserve des formalités éventuellement requises.'
        )
      ]),
      section(
        'Frais',
        [para('Les frais de la mainlevée sont à la charge du débiteur, sauf accord contraire des parties.')],
        checked('fraisACharge')
      ),
      section(
        'Notifications',
        [para('La présente mainlevée sera portée à la connaissance de : {{values.destinatairesInformes}}.')],
        has('destinatairesInformes')
      ),
      section(
        'Publicité',
        [
          para(
            'Une formalité de publicité ou d’inscription peut être requise ; elle est à vérifier auprès de l’autorité compétente avant toute mention de la levée.'
          )
        ],
        checked('publicite')
      )
    ],
    signatures: bailleurSignatures('Le bénéficiaire de la mesure (créancier ou son mandataire)')
  }
);

definitions.push(protocoleAccordTransaction, pvConstatAbandon, reponseContestationCharges, mainlevee);

export const juridiqueDefinitions: DocumentDefinition[] = definitions;
