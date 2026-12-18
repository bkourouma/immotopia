import type {
  DocumentDefinition,
  EngineBlock,
  EngineCondition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityKind,
  EntityStepDef,
  FieldDef,
  FormStepDef
} from '../types';

/** Définitions de la catégorie « assurance » : sinistres, constats, attestations et courriers aux assureurs. */

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : pour que le document
 * imprimé soit lisible, la valeur de chaque option de cette catégorie est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

// Les permissions « sinistres » du catalogue n'existent pas encore : MAINTENANCE_ADMIN (gestion des sinistres et
// de la maintenance côté agence) en tient lieu.
const CLAIMS_PERMISSIONS = {
  requiredPermission: 'MAINTENANCE_ADMIN',
  viewPermission: 'MAINTENANCE_ADMIN',
  voidPermission: 'MAINTENANCE_ADMIN'
};

const LEGAL_NOTICE = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';

const GUARANTEES = [
  'Multirisque habitation',
  'Propriétaire non occupant (PNO)',
  'Responsabilité civile locative',
  'Multirisque immeuble (copropriété)',
  'Responsabilité civile du syndic',
  'Garantie décennale',
  'Dommages-ouvrage',
  'Loyers impayés',
  'Autre'
];

const CLAIM_TYPES = [
  'Dégât des eaux',
  'Incendie, explosion',
  'Foudre, surtension',
  'Vol, effraction, vandalisme',
  'Tempête, inondation, intempéries',
  'Bris de glace',
  'Effondrement, éboulement',
  'Responsabilité civile (dommage à un tiers)',
  'Catastrophe naturelle',
  'Autre'
];

const ROOMS = [
  'Entrée, hall',
  'Salon, séjour',
  'Cuisine',
  'Chambre',
  'Salle de bain',
  'WC, toilettes',
  'Couloir, dégagement',
  'Balcon, terrasse, véranda',
  'Cour, jardin',
  'Garage, parking',
  'Toiture, combles',
  'Escalier, cage d’escalier',
  'Parties communes',
  'Cabine ou local ascenseur',
  'Local technique (groupe, surpresseur, compteurs)',
  'Façade, clôture, portail',
  'Local commercial, bureau',
  'Logement entier',
  'Immeuble entier',
  'Autre'
];

const CAUSES = [
  'Usure normale, vétusté',
  'Défaut d’entretien',
  'Malfaçon ou défaut de construction',
  'Mauvais usage ou négligence de l’occupant',
  'Intempéries (pluies, orage, vent)',
  'Surtension, coupure ou instabilité du réseau électrique',
  'Vandalisme, effraction, vol',
  'Fait d’un tiers ou d’un voisin',
  'Incendie',
  'Animaux, nuisibles',
  'Cause inconnue, à diagnostiquer',
  'Autre (préciser)'
];

const WATER_ORIGINS = [
  'Canalisation, tuyauterie',
  'Appareil sanitaire ou électroménager',
  'Toiture, terrasse',
  'Façade, fenêtre',
  'Logement du dessus',
  'Partie commune',
  'Engorgement, évacuation',
  'Inconnue'
];

const WATER_DAMAGES = [
  'Plafond, faux plafond',
  'Murs, peinture',
  'Sol, parquet, carrelage',
  'Mobilier',
  'Électroménager',
  'Installation électrique',
  'Documents, effets personnels',
  'Autre'
];

const CLAIM_ATTACHMENTS = [
  'Photos',
  'Devis de réparation',
  'Factures',
  'Constat amiable',
  'PV de police',
  'Attestation d’assurance'
];

const PROOFS = ['Photos', 'Devis', 'Factures d’achat', 'Garanties'];

const REMINDER_LEVELS = ['Première relance', 'Deuxième relance', 'Dernière relance avant mise en demeure'];

// ---------------------------------------------------------------------------
// Étapes et champs communs
// ---------------------------------------------------------------------------

const entityStep = (key: EntityKind, label: string, required: boolean, dependsOn?: string): EntityStepDef => ({
  kind: 'entity',
  key,
  entity: key,
  label,
  required,
  ...(dependsOn ? { dependsOn } : {})
});

const propertyStep = (label: string): EntityStepDef => entityStep('property', label, true);
const leaseStep: EntityStepDef = entityStep('lease', 'Bail concerné (facultatif)', false, 'property');

const formStep = (label: string, fields: FieldDef[], key = 'sinistre'): FormStepDef => ({
  kind: 'form',
  key,
  label,
  fields
});

const text = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'text',
  required,
  ...extra
});
const textarea = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'textarea',
  required,
  ...extra
});
const date = (key: string, label: string, required = false, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'date',
  required,
  ...extra
});
const money = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'money', required });
const checkbox = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'checkbox',
  required: false,
  ...extra
});
const select = (key: string, label: string, labels: string[], required = false, allowOther = false): FieldDef => ({
  key,
  label,
  type: 'select',
  required,
  options: options(labels),
  ...(allowOther ? { allowOther: true } : {})
});
const multiselect = (key: string, label: string, labels: string[], required = false): FieldDef => ({
  key,
  label,
  type: 'multiselect',
  required,
  options: options(labels),
  allowOther: true
});

const policyNumberField = (required: boolean): FieldDef =>
  text('policyNumber', 'Numéro de police', required, {
    helpText: 'Figure sur les conditions particulières du contrat d’assurance.'
  });

// ---------------------------------------------------------------------------
// Blocs de gabarit communs
// ---------------------------------------------------------------------------

const filled = (path: string, value = true): EngineCondition => ({ path, filled: value });
const row = (label: string, path: string) => ({ label, value: `{{${path}}}`, showIf: filled(path) });
const para = (textValue: string, showIf?: EngineCondition): EngineBlock => ({
  type: 'paragraph',
  align: 'justify',
  text: textValue,
  ...(showIf ? { showIf } : {})
});
const section = (heading: string, ...blocks: EngineBlock[]): EngineSection => ({ heading, blocks });
const keyValue = (rows: { label: string; value: string; showIf?: EngineCondition }[]): EngineBlock => ({
  type: 'keyValue',
  rows
});

const agencyRows = [
  row('Agence', 'agency.name'),
  row('Adresse', 'agency.address'),
  row('Téléphone', 'agency.phone'),
  row('E-mail', 'agency.email')
];

const propertyRows = [
  row('Désignation', 'property.title'),
  row('Référence', 'property.reference'),
  row('Adresse', 'property.address'),
  row('Type', 'property.type')
];

const personRows = (root: string) => [
  row('Nom', `${root}.fullName`),
  row('Téléphone', `${root}.phone`),
  row('E-mail', `${root}.email`),
  row('Adresse', `${root}.address`)
];

const agencySection = (heading = 'Émetteur'): EngineSection => section(heading, keyValue(agencyRows));
const personSection = (heading: string, root: string): EngineSection => ({
  heading,
  showIf: filled(`${root}.id`),
  blocks: [keyValue(personRows(root))]
});

/** Ligne « Fait à … le … » : la ville de l'agence n'est pas toujours connue. */
const datedLine: EngineBlock[] = [
  {
    type: 'paragraph',
    align: 'right',
    text: 'Fait à {{agency.city}}, le {{today | date}}',
    showIf: filled('agency.city')
  },
  { type: 'paragraph', align: 'right', text: 'Fait le {{today | date}}', showIf: filled('agency.city', false) }
];

/**
 * Le filtre `money` n'imprime la devise que si le bail (facultatif) est choisi : sans bail, on ajoute FCFA.
 */
const moneyParas = (template: (amount: string) => string, field: string): EngineBlock[] => [
  para(template(`{{values.${field} | money}}`), { all: [filled(`values.${field}`), filled('lease.id')] }),
  para(template(`{{values.${field} | money}} FCFA`), { all: [filled(`values.${field}`), filled('lease.id', false)] })
];

const issuerSignature = (role: string): EngineSignature[] => [
  { role, name: '{{actor.fullName}}' },
  { role: 'Cachet de l’agence' }
];

// ---------------------------------------------------------------------------
// 1. Déclaration de sinistre
// ---------------------------------------------------------------------------

const claimDeclaration: EngineDefinition = {
  key: 'claim-declaration',
  categoryKey: 'assurance',
  label: 'Déclaration de sinistre',
  description:
    'Déclaration écrite d’un sinistre adressée à l’assureur : assuré et police, nature et date, circonstances, dommages, mesures prises, tiers éventuel et pièces jointes.',
  keywords: [
    'déclaration de sinistre',
    'declaration de sinistre',
    'sinistre',
    'assureur',
    'assurance',
    'courtier',
    'dégât des eaux',
    'incendie',
    'vol',
    'police d’assurance'
  ],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien sinistré'),
    entityStep('owner', 'Assuré propriétaire (facultatif)', false),
    entityStep('contact', 'Assureur ou courtier (facultatif)', false),
    leaseStep,
    formStep('Sinistre', [
      policyNumberField(true),
      select('garantie', 'Garantie concernée', GUARANTEES, false, true),
      select('sinistreType', 'Nature du sinistre', CLAIM_TYPES, true, true),
      date('claimDate', 'Date du sinistre', true),
      date('discoveryDate', 'Date de découverte'),
      text('claimTime', 'Heure approximative'),
      multiselect('pieces', 'Pièces touchées', ROOMS),
      select('cause', 'Cause supposée', CAUSES, false, true),
      textarea('circonstances', 'Circonstances', true, {
        placeholder: 'Que s’est-il passé, où, dans quel ordre, qui a constaté les faits…'
      }),
      textarea('dommages', 'Dommages constatés', true),
      money('estimatedLoss', 'Estimation du préjudice'),
      textarea('conservatoryMeasures', 'Mesures conservatoires prises', false, {
        placeholder: 'Ex. coupure d’eau, mise en sécurité, bâchage, gardiennage…'
      }),
      checkbox('thirdParty', 'Tiers impliqué ou lésé'),
      textarea('thirdPartyDetail', 'Identité du tiers', false, { showIf: { field: 'thirdParty', equals: true } }),
      checkbox('policeReport', 'Plainte ou procès-verbal de police déposé'),
      multiselect('piecesJointes', 'Pièces jointes', CLAIM_ATTACHMENTS)
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Déclaration de sinistre',
    subtitle: 'Police n° {{values.policyNumber}}',
    sections: [
      personSection('Destinataire (assureur ou courtier)', 'contact'),
      section(
        '1. Assuré et police',
        keyValue([
          row('Assuré', 'owner.fullName'),
          row('Téléphone', 'owner.phone'),
          row('Adresse', 'owner.address'),
          { label: 'Déclaré par', value: '{{actor.fullName}} ({{agency.name}})' },
          { label: 'Numéro de police', value: '{{values.policyNumber}}' },
          row('Garantie concernée', 'values.garantie'),
          row('Bien sinistré', 'property.title'),
          row('Adresse du bien', 'property.address'),
          row('Bail concerné', 'lease.number'),
          row('Locataire', 'lease.renterName')
        ])
      ),
      section(
        '2. Nature et date du sinistre',
        keyValue([
          { label: 'Nature du sinistre', value: '{{values.sinistreType}}' },
          { label: 'Date du sinistre', value: '{{values.claimDate | date}}' },
          {
            label: 'Date de découverte',
            value: '{{values.discoveryDate | date}}',
            showIf: filled('values.discoveryDate')
          },
          row('Heure approximative', 'values.claimTime'),
          row('Cause supposée', 'values.cause'),
          { label: 'Pièces touchées', value: '{{values.pieces | list}}', showIf: filled('values.pieces') }
        ])
      ),
      section('3. Circonstances', para('{{values.circonstances}}')),
      section(
        '4. Dommages',
        para('{{values.dommages}}'),
        ...moneyParas(amount => `Estimation du préjudice : ${amount}.`, 'estimatedLoss')
      ),
      section(
        '5. Mesures conservatoires',
        para('{{values.conservatoryMeasures}}', filled('values.conservatoryMeasures')),
        para('Aucune mesure conservatoire n’est indiquée à ce jour.', filled('values.conservatoryMeasures', false))
      ),
      section(
        '6. Tiers',
        para('Un tiers est impliqué ou lésé.', filled('values.thirdParty')),
        para('{{values.thirdPartyDetail}}', filled('values.thirdPartyDetail')),
        para('Aucun tiers impliqué ou lésé n’est signalé.', filled('values.thirdParty', false)),
        para('Une plainte ou un procès-verbal de police a été déposé.', filled('values.policeReport'))
      ),
      section(
        '7. Pièces jointes',
        para('{{values.piecesJointes | list}}.', filled('values.piecesJointes')),
        para('Aucune pièce jointe n’est indiquée pour le moment.', filled('values.piecesJointes', false))
      ),
      section(
        '8. Signature',
        para(
          'Je vous prie de bien vouloir enregistrer ce sinistre, d’en accuser réception et de m’indiquer les suites à donner à ce dossier, notamment la désignation éventuelle d’un expert.'
        ),
        ...datedLine
      )
    ],
    signatures: issuerSignature('Le déclarant'),
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 2. Demande d'attestation d'assurance
// ---------------------------------------------------------------------------

const insuranceCertificateRequest: EngineDefinition = {
  key: 'insurance-certificate-request',
  categoryKey: 'assurance',
  label: 'Demande d’attestation d’assurance',
  description:
    'Courrier demandant à un locataire, un prestataire ou un copropriétaire de fournir son attestation d’assurance avant une date donnée.',
  keywords: [
    'attestation d’assurance',
    'attestation assurance',
    'demande d’attestation',
    'justificatif',
    'police',
    'assurance locataire',
    'renouvellement assurance'
  ],
  requiredPermission: 'RENTAL_DOCUMENTS_GENERATE',
  viewPermission: 'RENTAL_DOCUMENTS_VIEW',
  voidPermission: 'RENTAL_DOCUMENTS_EDIT',
  steps: [
    entityStep('contact', 'Destinataire (locataire, prestataire, copropriétaire)', true),
    entityStep('property', 'Bien (facultatif)', false),
    entityStep('lease', 'Bail (facultatif)', false, 'property'),
    formStep(
      'Demande',
      [
        select('typeAttestation', 'Attestation demandée', GUARANTEES, true, true),
        date('deadline', 'À fournir avant le', true),
        checkbox('renewal', 'Renouvellement annuel'),
        textarea('mentions', 'Mentions attendues (période, risques couverts, plafonds)')
      ],
      'demande'
    )
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Demande d’attestation d’assurance',
    subtitle: '{{values.typeAttestation}}',
    sections: [
      section('Destinataire', keyValue(personRows('contact'))),
      section(
        'Références',
        keyValue([
          row('Bien', 'property.title'),
          row('Adresse du bien', 'property.address'),
          row('Bail', 'lease.number')
        ])
      ),
      section(
        '1. Objet',
        para(
          'Dans le cadre de la gestion du bien mentionné ci-dessus, nous vous demandons de bien vouloir nous remettre une attestation d’assurance en cours de validité.'
        ),
        para('Cette attestation devra être renouvelée et transmise chaque année à l’agence.', filled('values.renewal'))
      ),
      section(
        '2. Attestation requise',
        para('Attestation demandée : {{values.typeAttestation}}.'),
        para('Mentions attendues : {{values.mentions}}', filled('values.mentions'))
      ),
      section('3. Délai', para('Merci de nous faire parvenir ce document au plus tard le {{values.deadline | date}}.')),
      section(
        '4. Conséquences du défaut',
        para(
          'À défaut de réception de l’attestation dans ce délai, l’agence se réserve le droit de vous relancer, puis de tirer les conséquences prévues par votre contrat et par la réglementation en vigueur.'
        )
      ),
      section(
        '5. Contact',
        para('Pour toute question, vous pouvez joindre l’agence :'),
        keyValue([row('Agence', 'agency.name'), row('Téléphone', 'agency.phone'), row('E-mail', 'agency.email')]),
        ...datedLine
      )
    ],
    signatures: issuerSignature('Pour l’agence'),
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 3. Constat amiable de dégât des eaux
// ---------------------------------------------------------------------------

const waterDamageReport: EngineDefinition = {
  key: 'water-damage-report',
  categoryKey: 'assurance',
  label: 'Constat amiable de dégât des eaux',
  description:
    'Constat établi entre l’occupant sinistré et le voisin ou la copropriété : parties, date, origine supposée, pièces et dommages, état de la fuite, assureurs et observations de chacun.',
  keywords: [
    'constat amiable',
    'dégât des eaux',
    'degat des eaux',
    'infiltration',
    'fuite',
    'voisin',
    'syndic',
    'sinistre',
    'assurance'
  ],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Logement sinistré'),
    entityStep('contact', 'Partie adverse (voisin, syndic)', true),
    entityStep('owner', 'Assuré (facultatif)', false),
    formStep('Constat', [
      date('claimDate', 'Date du dégât', true),
      date('discoveryDate', 'Date de découverte'),
      select('origin', 'Origine supposée', WATER_ORIGINS, true, true),
      text('originLocation', 'Local d’où provient la fuite'),
      multiselect('piecesTouchees', 'Pièces touchées', ROOMS, true),
      multiselect('dommages', 'Dommages', WATER_DAMAGES, true),
      checkbox('leakStopped', 'Fuite arrêtée'),
      text('policyNumberVictim', 'Police de l’occupant sinistré'),
      text('policyNumberOther', 'Police de la partie adverse'),
      textarea('observations', 'Observations de chaque partie')
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Constat amiable de dégât des eaux',
    subtitle: '{{property.address | default:Logement sinistré}}',
    sections: [
      section(
        '1. Identification des parties',
        keyValue([
          { label: 'Partie sinistrée', value: '{{owner.fullName}}', showIf: filled('owner.id') },
          row('Téléphone', 'owner.phone'),
          { label: 'Logement sinistré', value: '{{property.title}}', showIf: filled('property.title') },
          row('Adresse', 'property.address'),
          { label: 'Partie adverse', value: '{{contact.fullName}}' },
          row('Téléphone de la partie adverse', 'contact.phone'),
          row('Adresse de la partie adverse', 'contact.address'),
          { label: 'Constat établi par', value: '{{actor.fullName}} ({{agency.name}})' }
        ])
      ),
      section(
        '2. Date et lieu',
        keyValue([
          { label: 'Date du dégât', value: '{{values.claimDate | date}}' },
          {
            label: 'Date de découverte',
            value: '{{values.discoveryDate | date}}',
            showIf: filled('values.discoveryDate')
          },
          row('Lieu', 'property.address')
        ])
      ),
      section(
        '3. Origine',
        keyValue([
          { label: 'Origine supposée', value: '{{values.origin}}' },
          row('Local d’où provient la fuite', 'values.originLocation')
        ])
      ),
      section(
        '4. Dommages',
        keyValue([
          { label: 'Pièces touchées', value: '{{values.piecesTouchees | list}}' },
          { label: 'Dommages constatés', value: '{{values.dommages | list}}' }
        ])
      ),
      section(
        '5. Fuite arrêtée',
        para('La fuite a été arrêtée.', filled('values.leakStopped')),
        para('La fuite n’est pas indiquée comme arrêtée à la date du constat.', filled('values.leakStopped', false))
      ),
      section(
        '6. Assureurs',
        keyValue([
          { label: 'Police de la partie sinistrée', value: '{{values.policyNumberVictim | default:Non renseignée}}' },
          { label: 'Police de la partie adverse', value: '{{values.policyNumberOther | default:Non renseignée}}' }
        ])
      ),
      section(
        '7. Observations',
        para('{{values.observations}}', filled('values.observations')),
        {
          type: 'table',
          columns: ['Partie', 'Observations'],
          rows: [
            ['Partie sinistrée', ''],
            ['Partie adverse', '']
          ]
        },
        para(
          'Chaque partie déclare avoir pris connaissance du présent constat. Il ne préjuge pas des conclusions des assureurs ni de l’éventuelle expertise.'
        ),
        ...datedLine
      )
    ],
    signatures: [
      { role: 'La partie sinistrée', name: '{{owner.fullName}}', showIf: filled('owner.fullName') },
      { role: 'La partie sinistrée', showIf: filled('owner.fullName', false) },
      { role: 'La partie adverse', name: '{{contact.fullName}}' }
    ],
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 4. Attestation de sinistre
// ---------------------------------------------------------------------------

const claimCertificate: EngineDefinition = {
  key: 'claim-certificate',
  categoryKey: 'assurance',
  label: 'Attestation de sinistre',
  description:
    'Attestation de l’agence certifiant la survenance d’un sinistre dans un bien géré, à remettre à un assureur, une banque ou un tiers.',
  keywords: [
    'attestation de sinistre',
    'certificat de sinistre',
    'sinistre',
    'attestation',
    'assureur',
    'justificatif'
  ],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien'),
    entityStep('contact', 'Bénéficiaire (facultatif)', false),
    entityStep('owner', 'Propriétaire (facultatif)', false),
    formStep('Attestation', [
      date('claimDate', 'Date du sinistre', true),
      select('sinistreType', 'Nature', CLAIM_TYPES, true, true),
      textarea('facts', 'Faits constatés', true),
      checkbox('inspected', 'Constat sur place effectué'),
      date('inspectionDate', 'Date du constat', false, { showIf: { field: 'inspected', equals: true } }),
      text('purpose', 'Objet de l’attestation (ex. assureur, banque)')
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Attestation de sinistre',
    subtitle: '{{values.sinistreType}}',
    sections: [
      agencySection('1. Émetteur'),
      section('2. Bien', keyValue([...propertyRows, row('Propriétaire', 'owner.fullName')])),
      personSection('Bénéficiaire', 'contact'),
      section(
        '3. Faits',
        para(
          'L’agence {{agency.name}} atteste qu’un sinistre de nature « {{values.sinistreType}} » est survenu le {{values.claimDate | date}} dans le bien désigné ci-dessus.'
        ),
        para('Faits constatés : {{values.facts}}')
      ),
      section(
        '4. Date du constat',
        para('Un constat sur place a été effectué le {{values.inspectionDate | date}}.', {
          all: [filled('values.inspected'), filled('values.inspectionDate')]
        }),
        para('Un constat sur place a été effectué.', {
          all: [filled('values.inspected'), filled('values.inspectionDate', false)]
        }),
        para('Aucun constat sur place n’a été effectué par l’agence à ce jour.', filled('values.inspected', false))
      ),
      section(
        '5. Objet',
        para(
          'La présente attestation est délivrée pour servir auprès de : {{values.purpose}}.',
          filled('values.purpose')
        ),
        para(
          'La présente attestation est délivrée pour servir et valoir ce que de droit.',
          filled('values.purpose', false)
        ),
        para(
          'Elle est établie sur la base des informations dont l’agence dispose ; elle ne remplace ni un procès-verbal de police ni un rapport d’expertise.'
        )
      ),
      section('6. Signature et cachet', ...datedLine)
    ],
    signatures: issuerSignature('Pour l’agence'),
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 5. Relance d'indemnisation
// ---------------------------------------------------------------------------

const compensationReminder: EngineDefinition = {
  key: 'compensation-reminder',
  categoryKey: 'assurance',
  label: 'Relance d’indemnisation',
  description:
    'Relance adressée à l’assureur lorsque l’indemnisation d’un sinistre tarde : rappel du dossier, pièces déjà transmises, demande de règlement et délai de réponse.',
  keywords: ['relance assureur', 'relance', 'indemnisation', 'règlement sinistre', 'indemnité', 'assureur', 'sinistre'],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien'),
    entityStep('owner', 'Assuré (facultatif)', false),
    entityStep('contact', 'Assureur (facultatif)', false),
    leaseStep,
    formStep('Relance', [
      policyNumberField(true),
      text('claimNumber', 'Numéro de dossier'),
      date('declarationDate', 'Date de déclaration', true),
      date('lastExchange', 'Dernier échange'),
      money('amountExpected', 'Montant attendu'),
      textarea('piecesSent', 'Pièces déjà transmises', false, {
        placeholder: 'Ex. déclaration, photos, devis, factures, constat…'
      }),
      select('reminderLevel', 'Niveau de relance', REMINDER_LEVELS, true),
      {
        key: 'responseDays',
        label: 'Délai de réponse souhaité (jours)',
        type: 'number',
        required: true,
        default: 15
      }
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Relance d’indemnisation',
    subtitle: '{{values.reminderLevel}}',
    sections: [
      personSection('Destinataire (assureur)', 'contact'),
      section(
        'Références',
        keyValue([
          { label: 'Numéro de police', value: '{{values.policyNumber}}' },
          row('Numéro de dossier', 'values.claimNumber'),
          row('Assuré', 'owner.fullName'),
          row('Bien sinistré', 'property.title'),
          row('Adresse du bien', 'property.address')
        ])
      ),
      section(
        '1. Rappel du dossier',
        para(
          'Nous avons déclaré le sinistre concernant le bien désigné ci-dessus le {{values.declarationDate | date}}.'
        ),
        para('Le dernier échange à ce sujet date du {{values.lastExchange | date}}.', filled('values.lastExchange')),
        para('À ce jour, l’indemnisation attendue ne nous est pas parvenue.')
      ),
      section(
        '2. Pièces déjà transmises',
        para('{{values.piecesSent}}', filled('values.piecesSent')),
        para(
          'Les pièces demandées vous ont été transmises ; merci de nous signaler toute pièce manquante.',
          filled('values.piecesSent', false)
        )
      ),
      section(
        '3. Demande de règlement',
        para('Nous vous demandons de procéder au règlement de l’indemnité due au titre de ce sinistre.'),
        ...moneyParas(amount => `Montant attendu : ${amount}.`, 'amountExpected')
      ),
      section(
        '4. Délai',
        para(
          'Nous vous remercions de nous répondre dans un délai de {{values.responseDays}} jours à compter de la réception de ce courrier.'
        ),
        para('À défaut de réponse ou de règlement dans ce délai, une mise en demeure vous sera adressée.', {
          path: 'values.reminderLevel',
          equals: 'Dernière relance avant mise en demeure'
        }),
        ...datedLine
      )
    ],
    signatures: issuerSignature('Pour l’agence'),
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 6. Fiche d'estimation de dommages
// ---------------------------------------------------------------------------

const damageEstimateSheet: EngineDefinition = {
  key: 'damage-estimate-sheet',
  categoryKey: 'assurance',
  label: 'Fiche d’estimation de dommages',
  description:
    'Inventaire chiffré des dommages au bâti et au contenu, avec total estimé, justificatifs disponibles et tableaux à compléter, pour appuyer une déclaration de sinistre.',
  keywords: ['estimation dommages', 'inventaire sinistre', 'chiffrage', 'dommages', 'sinistre', 'devis', 'expertise'],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien'),
    entityStep('owner', 'Assuré (facultatif)', false),
    leaseStep,
    formStep('Estimation', [
      date('claimDate', 'Date du sinistre', true),
      select('sinistreType', 'Nature du sinistre', CLAIM_TYPES, true),
      textarea('buildingDamage', 'Dommages au bâti (poste, quantité, coût)', true, {
        placeholder: 'Un poste par ligne : désignation, quantité, coût estimé.'
      }),
      textarea('contentsDamage', 'Dommages au contenu (bien, âge, valeur)', false, {
        placeholder: 'Un bien par ligne : désignation, âge, valeur estimée.'
      }),
      money('totalEstimate', 'Total estimé', true),
      checkbox('expertNeeded', 'Expertise souhaitée'),
      multiselect('justificatifs', 'Justificatifs disponibles', PROOFS)
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Fiche d’estimation de dommages',
    subtitle: '{{values.sinistreType}} du {{values.claimDate | date}}',
    sections: [
      section(
        '1. Identification',
        keyValue([
          row('Assuré', 'owner.fullName'),
          row('Bien', 'property.title'),
          row('Adresse', 'property.address'),
          { label: 'Nature du sinistre', value: '{{values.sinistreType}}' },
          { label: 'Date du sinistre', value: '{{values.claimDate | date}}' },
          { label: 'Établie par', value: '{{actor.fullName}} ({{agency.name}})' }
        ])
      ),
      section('2. Dommages au bâti', para('{{values.buildingDamage}}'), {
        type: 'table',
        columns: ['Poste', 'Quantité', 'Coût estimé'],
        rows: [
          ['', '', ''],
          ['', '', ''],
          ['', '', '']
        ]
      }),
      section(
        '3. Dommages au contenu',
        para('{{values.contentsDamage}}', filled('values.contentsDamage')),
        para('Aucun dommage au contenu n’est indiqué à ce jour.', filled('values.contentsDamage', false)),
        {
          type: 'table',
          columns: ['Bien endommagé', 'Âge', 'Valeur estimée'],
          rows: [
            ['', '', ''],
            ['', '', ''],
            ['', '', '']
          ]
        }
      ),
      section(
        '4. Total estimé',
        keyValue([
          { label: 'Total estimé des dommages', value: '{{values.totalEstimate | money}}', showIf: filled('lease.id') },
          {
            label: 'Total estimé des dommages',
            value: '{{values.totalEstimate | money}} FCFA',
            showIf: filled('lease.id', false)
          }
        ]),
        para('Une expertise est souhaitée pour établir le montant du préjudice.', filled('values.expertNeeded')),
        para('La vétusté éventuelle est appliquée par l’assureur selon les stipulations de la police.')
      ),
      section(
        '5. Justificatifs',
        para('Justificatifs disponibles : {{values.justificatifs | list}}.', filled('values.justificatifs')),
        para('Aucun justificatif n’est indiqué pour le moment.', filled('values.justificatifs', false))
      ),
      section('6. Signature', ...datedLine)
    ],
    signatures: [
      { role: 'L’assuré', name: '{{owner.fullName}}', showIf: filled('owner.fullName') },
      { role: 'L’assuré', showIf: filled('owner.fullName', false) },
      { role: 'L’agence', name: '{{actor.fullName}}' }
    ]
  }
};

// ---------------------------------------------------------------------------
// 7. Procès-verbal de constat de dommages
// ---------------------------------------------------------------------------

const damageReportMinutes: EngineDefinition = {
  key: 'damage-report-minutes',
  categoryKey: 'assurance',
  label: 'Procès-verbal de constat de dommages',
  description:
    'Procès-verbal contradictoire décrivant les dommages observés sur un bien : personnes présentes, lieu et date, constatations pièce par pièce, cause apparente et déclarations.',
  keywords: [
    'PV constat',
    'procès-verbal',
    'constat de dommages',
    'expertise',
    'dégradations',
    'sinistre',
    'contradictoire'
  ],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien'),
    entityStep('contact', 'Témoin ou partie présente (facultatif)', false),
    entityStep('user', 'Agent constatant (facultatif)', false),
    formStep('Constat', [
      date('observationDate', 'Date du constat', true, { prefill: 'today' }),
      text('observationTime', 'Heure'),
      select('sinistreType', 'Nature des dommages', CLAIM_TYPES, true, true),
      multiselect('pieces', 'Pièces visitées', ROOMS, true),
      textarea('findings', 'Constatations par pièce', true, {
        placeholder: 'Pour chaque pièce : état, dommages, mesures, dimensions si utile.'
      }),
      select('cause', 'Cause apparente', CAUSES, false, true),
      checkbox('photos', 'Photos annexées'),
      textarea('statements', 'Déclarations des présents')
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Procès-verbal de constat de dommages',
    subtitle: '{{values.sinistreType}}',
    sections: [
      section(
        '1. Parties présentes',
        keyValue([
          { label: 'Agent constatant', value: '{{user.fullName}}', showIf: filled('user.id') },
          { label: 'Agent constatant', value: '{{actor.fullName}}', showIf: filled('user.id', false) },
          { label: 'Agence', value: '{{agency.name}}' },
          { label: 'Témoin ou partie présente', value: '{{contact.fullName}}', showIf: filled('contact.id') },
          row('Téléphone', 'contact.phone')
        ])
      ),
      section(
        '2. Lieu et date',
        keyValue([
          row('Bien', 'property.title'),
          row('Adresse', 'property.address'),
          { label: 'Date du constat', value: '{{values.observationDate | date}}' },
          row('Heure', 'values.observationTime')
        ])
      ),
      section(
        '3. Constatations',
        para('Nature des dommages : {{values.sinistreType}}.'),
        para('Pièces visitées : {{values.pieces | list}}.'),
        para('{{values.findings}}')
      ),
      section(
        '4. Cause apparente',
        para('{{values.cause}}', filled('values.cause')),
        para(
          'Aucune cause apparente n’est retenue à ce stade ; des investigations complémentaires pourront être nécessaires.',
          filled('values.cause', false)
        )
      ),
      section(
        '5. Photos',
        para('Des photographies sont annexées au présent procès-verbal.', filled('values.photos')),
        para('Aucune photographie n’est annexée au présent procès-verbal.', filled('values.photos', false))
      ),
      section(
        '6. Déclarations',
        para('{{values.statements}}', filled('values.statements')),
        para('Aucune déclaration n’a été recueillie.', filled('values.statements', false))
      ),
      section(
        '7. Signatures',
        para('Le présent procès-verbal est établi contradictoirement, en présence des personnes ci-dessus.'),
        ...datedLine
      )
    ],
    signatures: [
      { role: 'L’agent constatant', name: '{{user.fullName}}', showIf: filled('user.id') },
      { role: 'L’agent constatant', name: '{{actor.fullName}}', showIf: filled('user.id', false) },
      { role: 'Témoin ou partie présente', name: '{{contact.fullName}}', showIf: filled('contact.id') },
      { role: 'Témoin ou partie présente', showIf: filled('contact.id', false) }
    ],
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 8. Mise en demeure à l'assureur
// ---------------------------------------------------------------------------

const insurerFormalNotice: EngineDefinition = {
  key: 'insurer-formal-notice',
  categoryKey: 'assurance',
  label: 'Mise en demeure à l’assureur',
  description:
    'Mise en demeure adressée à l’assureur de prendre en charge un sinistre ou de régler une indemnité, avec rappel des faits, montant réclamé, délai de réponse et suites envisagées.',
  keywords: ['mise en demeure', 'assureur', 'indemnité', 'refus de garantie', 'sinistre', 'réclamation', 'recommandé'],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien sinistré'),
    entityStep('owner', 'Assuré (facultatif)', false),
    entityStep('contact', 'Assureur (facultatif)', false),
    leaseStep,
    formStep('Mise en demeure', [
      policyNumberField(true),
      text('claimNumber', 'Numéro de dossier sinistre'),
      date('claimDate', 'Date du sinistre', true),
      date('declarationDate', 'Date de déclaration'),
      money('amountClaimed', 'Montant réclamé', true),
      {
        key: 'deadlineDays',
        label: 'Délai accordé (jours)',
        type: 'number',
        required: true,
        default: 15,
        helpText: 'Délai de réponse laissé à l’assureur à compter de la réception.'
      },
      textarea('grievance', 'Motifs de la réclamation', true),
      checkbox('registeredMail', 'Envoi en recommandé ou avec accusé de réception')
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Mise en demeure à l’assureur',
    subtitle: 'Police n° {{values.policyNumber}}',
    sections: [
      personSection('Destinataire (assureur)', 'contact'),
      section(
        'Références',
        keyValue([
          { label: 'Numéro de police', value: '{{values.policyNumber}}' },
          row('Numéro de dossier', 'values.claimNumber'),
          row('Assuré', 'owner.fullName'),
          row('Bien sinistré', 'property.title'),
          row('Adresse du bien', 'property.address')
        ])
      ),
      section(
        '1. Rappel des faits',
        para('Un sinistre est survenu le {{values.claimDate | date}} dans le bien désigné ci-dessus.'),
        para('Il vous a été déclaré le {{values.declarationDate | date}}.', filled('values.declarationDate'))
      ),
      section(
        '2. Garantie souscrite',
        para(
          'Le bien est couvert par le contrat d’assurance référencé sous le numéro de police {{values.policyNumber}}, déclaré comme souscrit auprès de vous.'
        )
      ),
      section(
        '3. Réclamation',
        ...moneyParas(
          amount => `Nous vous mettons en demeure de prendre en charge ce sinistre et de régler la somme de ${amount}.`,
          'amountClaimed'
        ),
        para('{{values.grievance}}')
      ),
      section(
        '4. Délai de réponse',
        para(
          'Vous disposez d’un délai de {{values.deadlineDays}} jours à compter de la réception de la présente pour exécuter cette demande ou nous faire connaître, par écrit, vos motifs.'
        ),
        para('La présente est envoyée en recommandé avec accusé de réception.', filled('values.registeredMail'))
      ),
      section(
        '5. Suites contentieuses',
        para(
          'À défaut de réponse satisfaisante dans ce délai, nous nous réservons le droit de saisir l’autorité de contrôle compétente en matière d’assurances et les juridictions compétentes, sans autre avis, pour obtenir l’exécution de vos engagements et la réparation du préjudice subi.'
        ),
        ...datedLine
      )
    ],
    signatures: issuerSignature('Pour l’assuré ou mandataire'),
    closing: LEGAL_NOTICE
  }
};

// ---------------------------------------------------------------------------
// 9. Attestation de non-sinistre
// ---------------------------------------------------------------------------

const noClaimCertificate: EngineDefinition = {
  key: 'no-claim-certificate',
  categoryKey: 'assurance',
  label: 'Attestation de non-sinistre',
  description:
    'Attestation de l’agence indiquant qu’aucun sinistre ne lui a été déclaré sur un bien pendant une période donnée.',
  keywords: ['non-sinistre', 'non sinistre', 'attestation', 'relevé d’information', 'absence de sinistre', 'assurance'],
  ...CLAIMS_PERMISSIONS,
  steps: [
    propertyStep('Bien'),
    entityStep('owner', 'Propriétaire (facultatif)', false),
    entityStep('contact', 'Bénéficiaire (facultatif)', false),
    formStep('Attestation', [
      date('periodStart', 'Du', true),
      date('periodEnd', 'Au', true),
      policyNumberField(false),
      text('purpose', 'Destinataire ou usage')
    ])
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: {
    title: 'Attestation de non-sinistre',
    subtitle: 'Du {{values.periodStart | date}} au {{values.periodEnd | date}}',
    sections: [
      agencySection('1. Identification de l’agence'),
      section(
        '2. Bien et propriétaire',
        keyValue([
          ...propertyRows,
          row('Propriétaire', 'owner.fullName'),
          row('Numéro de police', 'values.policyNumber')
        ])
      ),
      personSection('Bénéficiaire', 'contact'),
      section(
        '3. Période',
        keyValue([
          { label: 'Du', value: '{{values.periodStart | date}}' },
          { label: 'Au', value: '{{values.periodEnd | date}}' }
        ])
      ),
      section(
        '4. Déclaration d’absence de sinistre',
        para(
          'L’agence {{agency.name}} atteste que, d’après ses registres de gestion, aucun sinistre ne lui a été déclaré concernant le bien désigné ci-dessus du {{values.periodStart | date}} au {{values.periodEnd | date}}.'
        ),
        para('Attestation délivrée pour : {{values.purpose}}.', filled('values.purpose')),
        para(
          'Cette attestation repose sur les seules données de l’agence ; elle ne remplace pas le relevé d’information délivré par l’assureur.'
        )
      ),
      section('5. Signature', ...datedLine)
    ],
    signatures: issuerSignature('Pour l’agence'),
    closing: LEGAL_NOTICE
  }
};

export const assuranceDefinitions: DocumentDefinition[] = [
  claimDeclaration,
  insuranceCertificateRequest,
  waterDamageReport,
  claimCertificate,
  compensationReminder,
  damageEstimateSheet,
  damageReportMinutes,
  insurerFormalNotice,
  noClaimCertificate
];
