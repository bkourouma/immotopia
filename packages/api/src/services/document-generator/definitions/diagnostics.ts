import type {
  DocumentDefinition,
  EngineDefinition,
  EngineSection,
  EngineSignature,
  EntityStepDef,
  FieldDef
} from '../types';

/** Définitions de la catégorie « diagnostics » : fiches de constat et attestations à compléter. */

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : pour que le document
 * imprimé soit lisible, la valeur de chaque option de cette définition est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

const POSTES = [
  'Gros œuvre, maçonnerie',
  'Toiture, étanchéité',
  'Plomberie, sanitaires',
  'Électricité',
  'Peinture, enduits',
  'Carrelage, revêtements de sol',
  'Menuiserie bois',
  'Menuiserie aluminium, vitrerie',
  'Serrurerie, métallerie',
  'Climatisation, ventilation',
  'Faux plafond, plâtrerie',
  'Ascenseur',
  'Groupe électrogène',
  'Espaces verts, aménagement extérieur',
  'Voirie, réseaux divers',
  'Sécurité incendie',
  'Nettoyage de fin de chantier',
  'Démolition, dépose',
  'Autre'
];

const DESORDRES = [
  'Plomberie : fuite d’eau (canalisation, joint, flexible)',
  'Plomberie : engorgement, évacuation bouchée',
  'Plomberie : robinetterie, mécanisme de chasse défaillant',
  'Plomberie : chauffe-eau en panne ou fuyant',
  'Plomberie : surpresseur, pompe ou groupe hydrophore en panne',
  'Plomberie : citerne, château d’eau, flotteur',
  'Assainissement : fosse septique, puisard, regard saturé',
  'Plomberie : coupure d’eau ou faible pression',
  'Électricité : panne générale, disjoncteur qui saute',
  'Électricité : prise ou interrupteur défectueux',
  'Électricité : éclairage (intérieur, parties communes, extérieur)',
  'Électricité : tableau, différentiel, compteur',
  'Électricité : court-circuit, odeur de brûlé, surchauffe',
  'Électricité : parafoudre, mise à la terre',
  'Groupe électrogène : ne démarre pas, panne, bascule automatique',
  'Onduleur, batteries, installation solaire',
  'Ascenseur : en panne, bloqué, arrêt entre étages',
  'Ascenseur : porte, bruit, à-coups, mise à niveau',
  'Serrurerie : serrure bloquée, clé cassée ou perdue',
  'Portail, portillon ou rideau métallique défaillant',
  'Interphone, digicode, vidéophone, badge',
  'Climatisation : ne refroidit pas, panne totale',
  'Climatisation : fuite d’eau du split ou de la condensation',
  'Climatisation : bruit, vibration, odeur',
  'Ventilation, VMC, extracteur, hotte',
  'Toiture : infiltration, tôle ou tuile abîmée',
  'Terrasse, étanchéité, gouttière, descente d’eau pluviale',
  'Humidité : infiltration par mur, plafond ou fenêtre',
  'Humidité : remontée capillaire, salpêtre',
  'Moisissures, champignons, condensation',
  'Fissures, lézardes, affaissement',
  'Menuiserie : porte, placard, cloison',
  'Menuiserie : fenêtre, jalousie, vitre cassée, moustiquaire',
  'Peinture, enduit, revêtement mural dégradé',
  'Carrelage, sol décollé, plinthe, faux plafond',
  'Nuisibles : termites, insectes xylophages',
  'Nuisibles : rats, souris',
  'Nuisibles : cafards, moustiques, fourmis, guêpes',
  'Sécurité incendie : extincteur, détecteur, alarme, issues',
  'Sécurité : effraction, caméra, éclairage de sécurité, clôture',
  'Espaces verts, élagage, arrosage, clôture végétale',
  'Piscine, pompe, filtration',
  'Propreté, ordures, évacuation de déchets, nettoyage',
  'Câblage télécom, antenne, fibre, réseau interne',
  'Équipement : cuisine équipée, sanitaires, électroménager fourni',
  'Dommage causé par un tiers ou un voisin',
  'Autre désordre (préciser)'
];

const PRIORITES = [
  'Critique : danger immédiat pour les personnes ou le bâti (intervention sous 4 h)',
  'Urgent : intervention sous 24 à 48 h',
  'Normal : intervention sous 5 à 7 jours',
  'Planifiable : à programmer sans délai impératif',
  'Préventif : entretien programmé'
];

const ZONES = [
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

const CONCLUSIONS_CONFORMITE = ['Conforme', 'Conforme avec réserves', 'Non conforme'];
const ETATS = ['Bon état', 'État d’usage', 'Médiocre', 'Mauvais', 'Hors service'];

const ANOMALIES_ELECTRICITE = [
  'Fils dénudés',
  'Surcharge, section insuffisante',
  'Absence de terre',
  'Tableau vétuste',
  'Prises défectueuses',
  'Matériel inadapté en zone humide',
  'Autre'
];
const ANOMALIES_ASCENSEUR = [
  'Portes palières',
  'Freins, parachute',
  'Câbles, poulies',
  'Mise à niveau',
  'Alarme, éclairage de secours',
  'Local de machinerie',
  'Autre'
];
const EQUIPEMENTS_INCENDIE = [
  'Extincteurs',
  'Alarme, détecteurs',
  'Éclairage de secours',
  'Issues de secours',
  'Colonne sèche, bouches d’incendie',
  'Désenfumage',
  'Signalétique',
  'Plans d’évacuation'
];
const CRITERES_SALUBRITE = [
  'Alimentation en eau potable',
  'Assainissement, évacuation',
  'Électricité',
  'Aération, éclairement naturel',
  'Absence d’humidité grave',
  'Solidité du bâti',
  'Absence de nuisibles'
];
const ELEMENTS_TOUCHES = ['Charpente', 'Menuiseries', 'Plinthes, parquet', 'Mobilier', 'Poteaux, coffrages', 'Autre'];
const EQUIPEMENTS_FONCTIONNEMENT = [
  'Climatisation',
  'Chauffe-eau',
  'Groupe électrogène',
  'Surpresseur',
  'Ascenseur',
  'Portail',
  'Électroménager',
  'Autre'
];
const PIECES_DOSSIER = [
  'Attestation de bonne exécution',
  'Plans de récolement',
  'Titre foncier ou ACD',
  'Copie du permis',
  'Rapport du bureau de contrôle',
  'Photos'
];

/** Mention imprimée sous les signatures des attestations, certificats et demandes. */
const MENTION_JURIDIQUE = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage.';
/** Mention imprimée sous les signatures des fiches de constat. */
const MENTION_FICHE = 'Fiche de constat indicative, à compléter et à faire valider par un professionnel qualifié.';

const RESERVE =
  'Le présent document est une fiche de constat à compléter par son signataire. Il ne se substitue pas à un diagnostic ou à un contrôle réglementaire réalisé par un professionnel qualifié et agréé, et ne constitue pas une garantie sur l’état du bien.';

// ---------------------------------------------------------------------------
// Briques communes
// ---------------------------------------------------------------------------

const propertyStep = (label = 'Bien'): EntityStepDef => ({
  kind: 'entity',
  key: 'property',
  entity: 'property',
  label,
  required: true
});
const vendorStep = (label: string): EntityStepDef => ({
  kind: 'entity',
  key: 'vendor',
  entity: 'vendor',
  label: `${label} (facultatif)`,
  required: false
});
const syndicateStep = (): EntityStepDef => ({
  kind: 'entity',
  key: 'syndicate',
  entity: 'syndicate',
  label: 'Copropriété (facultatif)',
  required: false
});

const filled = (path: string) => ({ path, filled: true });

const row = (label: string, path: string) => ({ label, value: `{{${path}}}`, showIf: filled(path) });

/** Désignation du bien (références du document, adresse, type, surface). */
const propertySection = (heading = 'Identification du bien'): EngineSection => ({
  heading,
  blocks: [
    {
      type: 'keyValue',
      rows: [
        { label: 'Référence du document', value: '{{number}}' },
        row('Désignation', 'property.title'),
        row('Référence du bien', 'property.reference'),
        row('Adresse', 'property.address'),
        row('Zone', 'property.zone'),
        row('Type', 'property.type'),
        { label: 'Surface', value: '{{property.surface}} m²', showIf: filled('property.surface') },
        row('Nombre de pièces', 'property.rooms')
      ]
    }
  ]
});

const vendorSection = (heading: string): EngineSection => ({
  heading,
  showIf: filled('vendor.id'),
  blocks: [
    {
      type: 'keyValue',
      rows: [
        row('Nom', 'vendor.name'),
        row('Spécialité', 'vendor.specialty'),
        row('Téléphone', 'vendor.phone'),
        row('E-mail', 'vendor.email'),
        row('Adresse', 'vendor.address')
      ]
    }
  ]
});

const syndicateSection = (): EngineSection => ({
  heading: 'Copropriété',
  showIf: filled('syndicate.id'),
  blocks: [{ type: 'keyValue', rows: [row('Copropriété', 'syndicate.name'), row('Adresse', 'syndicate.address')] }]
});

const reserveSection = (): EngineSection => ({
  heading: 'Réserve',
  blocks: [{ type: 'paragraph', align: 'justify', text: RESERVE }]
});

/** Section « liste » d'un multiselect, toujours imprimée : la liste, ou le texte de repli quand rien n'est coché. */
const listSection = (heading: string, key: string, intro: string, emptyText: string): EngineSection => ({
  heading,
  blocks: [
    {
      type: 'paragraph',
      align: 'justify',
      showIf: filled(`values.${key}`),
      text: `${intro} {{values.${key} | list}}.`
    },
    { type: 'paragraph', showIf: { path: `values.${key}`, filled: false }, text: emptyText }
  ]
});

/** Section de texte libre toujours imprimée : le texte saisi, ou le texte de repli. */
const freeTextSection = (heading: string, key: string, emptyText: string): EngineSection => ({
  heading,
  blocks: [
    { type: 'paragraph', align: 'justify', showIf: filled(`values.${key}`), text: `{{values.${key}}}` },
    { type: 'paragraph', showIf: { path: `values.${key}`, filled: false }, text: emptyText }
  ]
});

/** Section de texte libre facultative (non numérotée, imprimée seulement si le champ est rempli). */
const textSection = (heading: string, key: string): EngineSection => ({
  heading,
  showIf: filled(`values.${key}`),
  blocks: [{ type: 'paragraph', align: 'justify', text: `{{values.${key}}}` }]
});

/** Numérote les sections toujours imprimées (1, 2, 3…) ; une section conditionnelle reste sans numéro. */
const numbered = (sections: EngineSection[]): EngineSection[] => {
  let n = 0;
  return sections.map(section => {
    if (section.showIf || !section.heading) return section;
    n += 1;
    return { ...section, heading: `${n}. ${section.heading}` };
  });
};

const yesNo = (key: string) => `{{values.${key} | default:Non}}`;

const blankRows = (columns: number, count: number): string[][] =>
  Array.from({ length: count }, () => Array.from({ length: columns }, () => ''));

/** Signatures : l'opérateur (prestataire choisi, sinon case vierge) et la personne qui établit la fiche. */
const signatures = (operatorRole: string): EngineSignature[] => [
  { role: operatorRole, name: '{{vendor.name}}', showIf: filled('vendor.name') },
  { role: operatorRole, showIf: { path: 'vendor.name', filled: false } },
  { role: 'Établi par', name: '{{actor.fullName}}' }
];

const dateField = (key: string, label: string, required = true): FieldDef => ({
  key,
  label,
  type: 'date',
  required,
  ...(required ? { prefill: 'today' } : {})
});

const diagnostic = (
  def: Omit<EngineDefinition, 'categoryKey' | 'formats' | 'source' | 'requiredPermission'> & {
    requiredPermission?: string;
  }
): EngineDefinition => {
  const requiredPermission = def.requiredPermission ?? 'MAINTENANCE_ADMIN';
  const edition = requiredPermission === 'PROPERTIES_EDIT';
  return {
    categoryKey: 'diagnostics',
    formats: ['pdf', 'docx'],
    source: 'engine',
    requiredPermission,
    viewPermission: edition ? 'PROPERTIES_VIEW' : requiredPermission,
    voidPermission: requiredPermission,
    ...def
  };
};

// ---------------------------------------------------------------------------
// Attestations et certificats
// ---------------------------------------------------------------------------

const electricalConformityCertificate = diagnostic({
  key: 'electrical-conformity-certificate',
  label: 'Attestation de conformité de l’installation électrique',
  description:
    'Attestation de contrôle d’une installation électrique : points vérifiés, anomalies, conclusion et validité, à signer par l’électricien ou le contrôleur.',
  keywords: [
    'conformité électrique',
    'conformite electrique',
    'installation électrique',
    'installation electrique',
    'attestation',
    'CIE',
    'électricien',
    'diagnostic',
    'mise à la terre'
  ],
  steps: [
    propertyStep(),
    vendorStep('Électricien ou bureau de contrôle'),
    {
      kind: 'form',
      key: 'controle',
      label: 'Contrôle de l’installation',
      fields: [
        dateField('inspectionDate', 'Date de contrôle'),
        { key: 'amperage', label: 'Puissance souscrite', type: 'text', placeholder: 'Ex. 15 kVA' },
        { key: 'earthing', label: 'Mise à la terre vérifiée', type: 'checkbox' },
        { key: 'differentialDevice', label: 'Différentiel présent', type: 'checkbox' },
        { key: 'boardConform', label: 'Tableau conforme', type: 'checkbox' },
        {
          key: 'anomalies',
          label: 'Anomalies',
          type: 'multiselect',
          options: options(ANOMALIES_ELECTRICITE),
          allowOther: true
        },
        {
          key: 'conclusion',
          label: 'Conclusion',
          type: 'select',
          required: true,
          options: options(CONCLUSIONS_CONFORMITE)
        }
      ]
    }
  ],
  template: {
    title: 'Attestation de conformité de l’installation électrique',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: numbered([
      propertySection('Identification'),
      vendorSection('Installateur ou contrôleur'),
      {
        heading: 'Contrôles réalisés',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le contrôle de l’installation électrique du bien désigné ci-dessus a été effectué le {{values.inspectionDate | date}}.'
          },
          {
            type: 'table',
            columns: ['Point de contrôle', 'Constat'],
            rows: [
              ['Puissance souscrite', '{{values.amperage | default:Non renseignée}}'],
              ['Mise à la terre vérifiée', yesNo('earthing')],
              ['Dispositif différentiel présent', yesNo('differentialDevice')],
              ['Tableau électrique conforme', yesNo('boardConform')]
            ]
          }
        ]
      },
      listSection(
        'Anomalies',
        'anomalies',
        'Les anomalies suivantes ont été relevées :',
        'Aucune anomalie n’a été déclarée lors du contrôle.'
      ),
      {
        heading: 'Conclusion',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Au terme du contrôle, l’installation est jugée : {{values.conclusion}}.'
          }
        ]
      },
      {
        heading: 'Validité',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'La présente attestation reflète l’état de l’installation à la date du contrôle. Elle doit être renouvelée après toute modification importante de l’installation ou selon la périodicité recommandée par le contrôleur.'
          }
        ]
      },
      reserveSection()
    ]),
    signatures: signatures('L’installateur/contrôleur'),
    closing: MENTION_JURIDIQUE
  }
});

const gasConformityCertificate = diagnostic({
  key: 'gas-conformity-certificate',
  label: 'Attestation de conformité de l’installation gaz',
  description:
    'Attestation de contrôle d’une installation de gaz (bonbonne, cuisinière, chauffe-eau) : équipements, ventilation, anomalies et conclusion.',
  keywords: [
    'conformité gaz',
    'conformite gaz',
    'bonbonne',
    'installation gaz',
    'attestation',
    'cuisinière',
    'ventilation',
    'détecteur de gaz'
  ],
  steps: [
    propertyStep(),
    vendorStep('Installateur'),
    {
      kind: 'form',
      key: 'controle',
      label: 'Contrôle de l’installation',
      fields: [
        dateField('inspectionDate', 'Date de contrôle'),
        {
          key: 'gazType',
          label: 'Type de gaz',
          type: 'select',
          required: true,
          options: options(['Butane (bonbonne)', 'Propane', 'Gaz de réseau'])
        },
        { key: 'tubeConform', label: 'Tuyau et raccords conformes', type: 'checkbox' },
        { key: 'ventilation', label: 'Ventilation du local conforme', type: 'checkbox' },
        { key: 'detector', label: 'Détecteur de gaz présent', type: 'checkbox' },
        {
          key: 'conclusion',
          label: 'Conclusion',
          type: 'select',
          required: true,
          options: options(CONCLUSIONS_CONFORMITE)
        },
        { key: 'anomalies', label: 'Anomalies', type: 'textarea' }
      ]
    }
  ],
  template: {
    title: 'Attestation de conformité de l’installation gaz',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: numbered([
      propertySection('Identification'),
      vendorSection('Installateur'),
      {
        heading: 'Équipements contrôlés',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'L’installation de gaz du bien désigné ci-dessus a été contrôlée le {{values.inspectionDate | date}}. Type de gaz utilisé : {{values.gazType}}.'
          },
          {
            type: 'table',
            columns: ['Point de contrôle', 'Constat'],
            rows: [
              ['Tuyau et raccords conformes', yesNo('tubeConform')],
              ['Détecteur de gaz présent', yesNo('detector')]
            ]
          }
        ]
      },
      {
        heading: 'Ventilation',
        blocks: [{ type: 'paragraph', text: 'Ventilation du local conforme : {{values.ventilation | default:Non}}.' }]
      },
      freeTextSection('Anomalies', 'anomalies', 'Aucune anomalie n’a été déclarée lors du contrôle.'),
      {
        heading: 'Conclusion',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Au terme du contrôle, l’installation est jugée : {{values.conclusion}}.'
          }
        ]
      },
      reserveSection()
    ]),
    signatures: signatures('L’installateur'),
    closing: MENTION_JURIDIQUE
  }
});

const elevatorConformityCertificate = diagnostic({
  key: 'elevator-conformity-certificate',
  label: 'Attestation de conformité d’ascenseur',
  description:
    'Attestation du contrôle technique périodique d’un ascenseur : identification de l’appareil, essais, anomalies, conclusion et prochaine échéance.',
  keywords: ['ascenseur', 'contrôle technique', 'controle technique', 'conformité', 'ascensoriste', 'monte-charge'],
  steps: [
    propertyStep('Immeuble'),
    vendorStep('Organisme de contrôle ou ascensoriste'),
    syndicateStep(),
    {
      kind: 'form',
      key: 'controle',
      label: 'Contrôle de l’ascenseur',
      fields: [
        dateField('inspectionDate', 'Date du contrôle'),
        { key: 'elevatorId', label: 'Identification de l’appareil', type: 'text' },
        { key: 'stops', label: 'Nombre de niveaux desservis', type: 'number' },
        { key: 'capacityKg', label: 'Charge nominale (kg)', type: 'number' },
        {
          key: 'anomalies',
          label: 'Anomalies relevées',
          type: 'multiselect',
          options: options(ANOMALIES_ASCENSEUR),
          allowOther: true
        },
        {
          key: 'conclusion',
          label: 'Conclusion',
          type: 'select',
          required: true,
          options: options(['Conforme', 'Avec réserves', 'Mise à l’arrêt'])
        },
        { key: 'nextInspection', label: 'Prochain contrôle', type: 'date' }
      ]
    }
  ],
  template: {
    title: 'Attestation de conformité d’ascenseur',
    subtitle: '{{property.address | default:Immeuble concerné}}',
    sections: numbered([
      propertySection('Identification de l’appareil'),
      syndicateSection(),
      vendorSection('Organisme de contrôle ou ascensoriste'),
      {
        heading: 'Appareil contrôlé',
        showIf: { any: [filled('values.elevatorId'), filled('values.stops'), filled('values.capacityKg')] },
        blocks: [
          {
            type: 'keyValue',
            rows: [
              row('Identification de l’appareil', 'values.elevatorId'),
              row('Niveaux desservis', 'values.stops'),
              row('Charge nominale (kg)', 'values.capacityKg')
            ]
          }
        ]
      },
      {
        heading: 'Essais',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le contrôle technique de l’ascenseur a été effectué le {{values.inspectionDate | date}}. Les essais de fonctionnement et de sécurité sont consignés dans le tableau ci-dessous.'
          },
          {
            type: 'table',
            columns: ['Essai', 'Résultat', 'Observations'],
            rows: [
              ['Portes palières et de cabine', '', ''],
              ['Freinage, dispositif de sécurité', '', ''],
              ['Alarme et éclairage de secours', '', ''],
              ['Mise à niveau des étages', '', '']
            ]
          }
        ]
      },
      listSection(
        'Anomalies',
        'anomalies',
        'Les anomalies suivantes ont été relevées :',
        'Aucune anomalie n’a été déclarée lors du contrôle.'
      ),
      {
        heading: 'Conclusion',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Au terme du contrôle, l’appareil est jugé : {{values.conclusion}}.'
          }
        ]
      },
      {
        heading: 'Prochaine échéance',
        showIf: filled('values.nextInspection'),
        blocks: [
          { type: 'paragraph', text: 'Prochain contrôle à effectuer avant le {{values.nextInspection | date}}.' }
        ]
      },
      reserveSection()
    ]),
    signatures: signatures('Contrôleur / ascensoriste'),
    closing: MENTION_JURIDIQUE
  }
});

const salubrityCertificate = diagnostic({
  key: 'salubrity-certificate',
  label: 'Attestation de salubrité',
  description:
    'Attestation constatant que le logement répond aux conditions de salubrité : critères vérifiés, conclusion et observations.',
  keywords: ['salubrité', 'salubrite', 'décence', 'decence', 'habitabilité', 'habitabilite', 'logement', 'attestation'],
  steps: [
    propertyStep('Logement'),
    { kind: 'entity', key: 'contact', entity: 'contact', label: 'Bénéficiaire (facultatif)', required: false },
    {
      kind: 'form',
      key: 'constat',
      label: 'Constat de salubrité',
      fields: [
        dateField('date', 'Date'),
        {
          key: 'criteres',
          label: 'Critères vérifiés',
          type: 'multiselect',
          required: true,
          options: options(CRITERES_SALUBRITE),
          allowOther: true
        },
        {
          key: 'conclusion',
          label: 'Conclusion',
          type: 'select',
          required: true,
          options: options(['Salubre', 'Salubre avec réserves', 'Insalubre'])
        },
        { key: 'observations', label: 'Observations', type: 'textarea' }
      ]
    }
  ],
  template: {
    title: 'Attestation de salubrité',
    subtitle: '{{property.address | default:Logement concerné}}',
    sections: numbered([
      propertySection('Identification'),
      {
        heading: 'Bénéficiaire',
        showIf: filled('contact.id'),
        blocks: [
          {
            type: 'keyValue',
            rows: [row('Nom', 'contact.fullName'), row('Téléphone', 'contact.phone'), row('Adresse', 'contact.address')]
          }
        ]
      },
      {
        heading: 'Critères vérifiés',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Une visite du logement désigné ci-dessus a été effectuée le {{values.date | date}}. Les critères suivants ont été vérifiés : {{values.criteres | list}}.'
          }
        ]
      },
      {
        heading: 'Conclusion',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'À l’issue de la visite, le logement est déclaré : {{values.conclusion}}.'
          }
        ]
      },
      textSection('Observations', 'observations'),
      reserveSection()
    ]),
    signatures: [{ role: 'Établi par', name: '{{actor.fullName}}' }, { role: 'Le bénéficiaire' }],
    closing: MENTION_JURIDIQUE
  }
});

const workingOrderCertificate = diagnostic({
  key: 'working-order-certificate',
  label: 'Attestation de bon état de fonctionnement',
  description:
    'Attestation qu’un équipement ou une installation fonctionne correctement : équipement, essais réalisés, résultat et garantie éventuelle.',
  keywords: ['bon fonctionnement', 'bon état de fonctionnement', 'équipement', 'equipement', 'attestation', 'essais'],
  steps: [
    propertyStep(),
    vendorStep('Technicien'),
    {
      kind: 'form',
      key: 'controle',
      label: 'Équipement contrôlé',
      fields: [
        dateField('date', 'Date'),
        {
          key: 'equipment',
          label: 'Équipement',
          type: 'select',
          required: true,
          options: options(EQUIPEMENTS_FONCTIONNEMENT),
          allowOther: true
        },
        { key: 'tests', label: 'Essais réalisés', type: 'textarea', required: true },
        {
          key: 'result',
          label: 'Résultat',
          type: 'select',
          required: true,
          options: options(['Fonctionne correctement', 'Fonctionne avec réserves', 'Hors service'])
        },
        { key: 'warrantyMonths', label: 'Garantie (mois)', type: 'number' }
      ]
    }
  ],
  template: {
    title: 'Attestation de bon état de fonctionnement',
    subtitle: '{{values.equipment | default:Équipement}} — {{property.address | default:Bien concerné}}',
    sections: numbered([
      propertySection('Identification'),
      vendorSection('Technicien'),
      {
        heading: 'Équipement',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Équipement', value: '{{values.equipment}}' },
              { label: 'Date', value: '{{values.date | date}}' }
            ]
          }
        ]
      },
      {
        heading: 'Essais',
        blocks: [{ type: 'paragraph', align: 'justify', text: '{{values.tests}}' }]
      },
      {
        heading: 'Résultat',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'À l’issue des essais, l’équipement est jugé : {{values.result}}.'
          }
        ]
      },
      {
        heading: 'Garantie',
        showIf: filled('values.warrantyMonths'),
        blocks: [
          {
            type: 'paragraph',
            text: 'Une garantie de {{values.warrantyMonths}} mois est accordée à compter du {{values.date | date}}.'
          }
        ]
      },
      reserveSection()
    ]),
    signatures: signatures('Le technicien'),
    closing: MENTION_JURIDIQUE
  }
});

const conformityCertificateFile = diagnostic({
  key: 'conformity-certificate-file',
  label: 'Dossier de certificat de conformité de construction',
  description:
    'Dossier de demande de certificat de conformité après achèvement des travaux : permis, date d’achèvement, pièces jointes et demande.',
  keywords: [
    'certificat de conformité',
    'certificat de conformite',
    'permis de construire',
    'GUPC',
    'ACD',
    'achèvement des travaux',
    'maître d’ouvrage'
  ],
  requiredPermission: 'PROPERTIES_EDIT',
  steps: [
    propertyStep('Bien construit'),
    { kind: 'entity', key: 'owner', entity: 'owner', label: 'Maître d’ouvrage', required: true },
    vendorStep('Architecte ou bureau de contrôle'),
    {
      kind: 'form',
      key: 'dossier',
      label: 'Dossier',
      fields: [
        { key: 'permitNumber', label: 'Numéro du permis de construire', type: 'text', required: true },
        { key: 'permitDate', label: 'Date du permis', type: 'date', required: true },
        { key: 'completionDate', label: 'Date d’achèvement', type: 'date', required: true },
        { key: 'architect', label: 'Architecte ou maître d’œuvre', type: 'text', prefill: 'vendor.name' },
        { key: 'controlOffice', label: 'Bureau de contrôle', type: 'text' },
        {
          key: 'pieces',
          label: 'Pièces jointes',
          type: 'multiselect',
          options: options(PIECES_DOSSIER),
          allowOther: true
        }
      ]
    }
  ],
  template: {
    title: 'Dossier de demande de certificat de conformité',
    subtitle: '{{property.address | default:Bien construit}}',
    sections: numbered([
      propertySection('Identification de la construction'),
      {
        heading: 'Maître d’ouvrage',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Nom', value: '{{owner.fullName}}' },
              row('Téléphone', 'owner.phone'),
              row('Adresse', 'owner.address')
            ]
          }
        ]
      },
      {
        heading: 'Permis de construire',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Numéro du permis', value: '{{values.permitNumber}}' },
              { label: 'Date du permis', value: '{{values.permitDate | date}}' },
              row('Architecte ou maître d’œuvre', 'values.architect'),
              row('Bureau de contrôle', 'values.controlOffice')
            ]
          }
        ]
      },
      {
        heading: 'Achèvement des travaux',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les travaux de construction du bien désigné ci-dessus ont été achevés le {{values.completionDate | date}}.'
          }
        ]
      },
      listSection(
        'Pièces jointes',
        'pieces',
        'Sont joints au présent dossier :',
        'Aucune pièce jointe n’est mentionnée à ce stade.'
      ),
      {
        heading: 'Demande',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Le maître d’ouvrage sollicite de l’autorité compétente la délivrance du certificat de conformité de la construction réalisée en exécution du permis visé ci-dessus, conformément à la réglementation en vigueur, et se tient à disposition pour toute visite de contrôle.'
          },
          { type: 'paragraph', text: 'Fait le {{today | date}}.' }
        ]
      },
      reserveSection()
    ]),
    signatures: [
      { role: 'Le maître d’ouvrage', name: '{{owner.fullName}}' },
      {
        role: 'L’architecte ou le contrôleur',
        name: '{{values.architect}}',
        showIf: filled('values.architect')
      },
      { role: 'L’architecte ou le contrôleur', showIf: { path: 'values.architect', filled: false } }
    ],
    closing: MENTION_JURIDIQUE
  }
});

// ---------------------------------------------------------------------------
// Fiches de constat et rapports
// ---------------------------------------------------------------------------

const areaSurveySheet = diagnostic({
  key: 'area-survey-sheet',
  label: 'Fiche de relevé de superficie',
  description: 'Relevé des surfaces par pièce d’un bien : surface totale, méthode de mesure et annexes.',
  keywords: ['superficie', 'métrage', 'metrage', 'surface', 'relevé', 'releve', 'mesurage', 'm²'],
  requiredPermission: 'PROPERTIES_EDIT',
  steps: [
    propertyStep(),
    {
      kind: 'form',
      key: 'releve',
      label: 'Relevé de surfaces',
      fields: [
        dateField('date', 'Date de relevé'),
        {
          key: 'rooms',
          label: 'Surfaces par pièce (nom, m²)',
          type: 'textarea',
          required: true,
          placeholder: 'Séjour : 28 m²\nChambre 1 : 14 m²'
        },
        { key: 'totalArea', label: 'Surface totale (m²)', type: 'number', required: true, prefill: 'property.surface' },
        {
          key: 'method',
          label: 'Méthode',
          type: 'select',
          required: true,
          options: options(['Mesure laser', 'D’après plans', 'Déclaratif'])
        },
        { key: 'surveyor', label: 'Géomètre ou opérateur', type: 'text', prefill: 'actor.fullName' },
        { key: 'annexes', label: 'Annexes incluses', type: 'checkbox' }
      ]
    }
  ],
  template: {
    title: 'Fiche de relevé de superficie',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: numbered([
      propertySection('Identification'),
      {
        heading: 'Surfaces par pièce',
        blocks: [
          { type: 'paragraph', align: 'justify', text: '{{values.rooms}}' },
          {
            type: 'table',
            columns: ['Pièce', 'Surface (m²)', 'Observations'],
            rows: blankRows(3, 6)
          }
        ]
      },
      {
        heading: 'Total',
        blocks: [
          {
            type: 'paragraph',
            text: 'Surface totale relevée : {{values.totalArea}} m². Annexes incluses dans ce total : {{values.annexes | default:Non}}.'
          }
        ]
      },
      {
        heading: 'Méthode',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Relevé effectué le', value: '{{values.date | date}}' },
              { label: 'Méthode', value: '{{values.method}}' },
              row('Opérateur', 'values.surveyor')
            ]
          }
        ]
      },
      {
        heading: 'Réserve',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Les surfaces ci-dessus sont données à titre indicatif d’après la méthode indiquée. Elles ne se substituent pas à un mesurage réalisé par un professionnel qualifié lorsque la réglementation l’exige.'
          }
        ]
      }
    ]),
    signatures: [
      { role: 'L’opérateur', name: '{{values.surveyor}}', showIf: filled('values.surveyor') },
      { role: 'Le propriétaire/mandataire' }
    ],
    closing: MENTION_FICHE
  }
});

const fireSafetyVisitReport = diagnostic({
  key: 'fire-safety-visit-report',
  label: 'Rapport de visite de sécurité incendie',
  description:
    'Rapport de contrôle des moyens de prévention incendie d’un immeuble : équipements contrôlés, anomalies, avis et prochaine visite.',
  keywords: [
    'sécurité incendie',
    'securite incendie',
    'extincteurs',
    'issues de secours',
    'visite',
    'prévention incendie',
    'désenfumage'
  ],
  steps: [
    propertyStep('Immeuble'),
    syndicateStep(),
    vendorStep('Contrôleur'),
    {
      kind: 'form',
      key: 'visite',
      label: 'Visite de sécurité',
      fields: [
        dateField('visitDate', 'Date de visite'),
        {
          key: 'equipements',
          label: 'Équipements contrôlés',
          type: 'multiselect',
          required: true,
          options: options(EQUIPEMENTS_INCENDIE),
          allowOther: true
        },
        { key: 'anomalies', label: 'Anomalies', type: 'textarea' },
        {
          key: 'conclusion',
          label: 'Avis',
          type: 'select',
          required: true,
          options: options(['Favorable', 'Favorable avec prescriptions', 'Défavorable'])
        },
        { key: 'nextVisit', label: 'Prochaine visite', type: 'date' }
      ]
    }
  ],
  template: {
    title: 'Rapport de visite de sécurité incendie',
    subtitle: '{{property.address | default:Immeuble concerné}}',
    sections: numbered([
      propertySection('Identification'),
      syndicateSection(),
      vendorSection('Contrôleur'),
      {
        heading: 'Moyens de prévention',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Une visite de l’immeuble a été effectuée le {{values.visitDate | date}}. Équipements contrôlés : {{values.equipements | list}}.'
          },
          {
            type: 'table',
            columns: ['Moyen de prévention', 'Constat', 'Observations'],
            rows: [
              ['Extincteurs', '', ''],
              ['Alarme et détecteurs', '', ''],
              ['Éclairage de secours', '', ''],
              ['Issues de secours et signalétique', '', '']
            ]
          }
        ]
      },
      freeTextSection('Anomalies', 'anomalies', 'Aucune anomalie n’a été déclarée lors de la visite.'),
      {
        heading: 'Avis',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'À l’issue de la visite, l’avis rendu est : {{values.conclusion}}.'
          }
        ]
      },
      {
        heading: 'Échéance',
        showIf: filled('values.nextVisit'),
        blocks: [{ type: 'paragraph', text: 'Prochaine visite à effectuer avant le {{values.nextVisit | date}}.' }]
      },
      reserveSection()
    ]),
    signatures: signatures('Le contrôleur'),
    closing: MENTION_FICHE
  }
});

const propertyConditionSheet = diagnostic({
  key: 'property-condition-sheet',
  label: 'Fiche d’état du bien',
  description:
    'Fiche synthétique de l’état d’un bien par poste : état général, postes dégradés, désordres et budget de remise en état.',
  keywords: ['état du bien', 'etat du bien', 'fiche état', 'bilan', 'désordres', 'remise en état'],
  steps: [
    propertyStep(),
    {
      kind: 'form',
      key: 'etat',
      label: 'État du bien',
      fields: [
        dateField('date', 'Date'),
        {
          key: 'etatGeneral',
          label: 'État général',
          type: 'select',
          required: true,
          options: options(ETATS)
        },
        { key: 'postes', label: 'Postes dégradés', type: 'multiselect', options: options(POSTES), allowOther: true },
        { key: 'desordres', label: 'Désordres', type: 'multiselect', options: options(DESORDRES), allowOther: true },
        { key: 'observations', label: 'Observations', type: 'textarea' },
        { key: 'budgetRemiseEnEtat', label: 'Budget de remise en état', type: 'money' }
      ]
    }
  ],
  template: {
    title: 'Fiche d’état du bien',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: numbered([
      propertySection('Identification'),
      {
        heading: 'État par poste',
        blocks: [
          {
            type: 'keyValue',
            rows: [
              { label: 'Date de la fiche', value: '{{values.date | date}}' },
              { label: 'État général', value: '{{values.etatGeneral}}' }
            ]
          },
          {
            type: 'paragraph',
            align: 'justify',
            showIf: filled('values.postes'),
            text: 'Postes dégradés : {{values.postes | list}}.'
          },
          {
            type: 'paragraph',
            showIf: { path: 'values.postes', filled: false },
            text: 'Aucun poste dégradé n’a été signalé.'
          }
        ]
      },
      listSection('Désordres', 'desordres', 'Désordres constatés :', 'Aucun désordre n’a été signalé.'),
      textSection('Observations', 'observations'),
      {
        heading: 'Budget',
        showIf: filled('values.budgetRemiseEnEtat'),
        blocks: [
          {
            type: 'paragraph',
            text: 'Budget estimatif de remise en état : {{values.budgetRemiseEnEtat | money}} FCFA.'
          }
        ]
      },
      reserveSection()
    ]),
    signatures: [{ role: 'Établi par', name: '{{actor.fullName}}' }, { role: 'Le propriétaire/mandataire' }],
    closing: MENTION_FICHE
  }
});

const technicalDiagnosisSheet = diagnostic({
  key: 'technical-diagnosis-sheet',
  label: 'Fiche de diagnostic technique',
  description:
    'Synthèse des diagnostics techniques d’un bien (structure, réseaux, équipements) : constatations, désordres, préconisations et priorité.',
  keywords: [
    'diagnostic technique',
    'état technique',
    'etat technique',
    'audit bâtiment',
    'audit batiment',
    'préconisations'
  ],
  steps: [
    propertyStep('Bien diagnostiqué'),
    vendorStep('Diagnostiqueur ou bureau de contrôle'),
    {
      kind: 'form',
      key: 'diagnostic',
      label: 'Diagnostic',
      fields: [
        dateField('diagnosticDate', 'Date'),
        {
          key: 'postes',
          label: 'Postes examinés',
          type: 'multiselect',
          required: true,
          options: options(POSTES),
          allowOther: true
        },
        {
          key: 'desordres',
          label: 'Désordres relevés',
          type: 'multiselect',
          options: options(DESORDRES),
          allowOther: true
        },
        { key: 'etat', label: 'État global', type: 'select', required: true, options: options(ETATS) },
        { key: 'findings', label: 'Constatations', type: 'textarea', required: true },
        { key: 'recommendations', label: 'Préconisations', type: 'textarea' },
        { key: 'urgency', label: 'Priorité', type: 'select', options: options(PRIORITES) },
        { key: 'inspector', label: 'Diagnostiqueur ou bureau de contrôle', type: 'text', prefill: 'vendor.name' }
      ]
    }
  ],
  template: {
    title: 'Fiche de diagnostic technique',
    subtitle: '{{property.address | default:Bien diagnostiqué}}',
    sections: numbered([
      propertySection('Identification du bien'),
      vendorSection('Diagnostiqueur ou bureau de contrôle'),
      {
        heading: 'Méthode',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Examen visuel du bien le {{values.diagnosticDate | date}}. Postes examinés : {{values.postes | list}}.'
          }
        ]
      },
      {
        heading: 'Constatations par poste',
        blocks: [
          {
            type: 'keyValue',
            rows: [{ label: 'État global', value: '{{values.etat}}' }, row('Priorité', 'values.urgency')]
          },
          { type: 'paragraph', align: 'justify', text: '{{values.findings}}' }
        ]
      },
      listSection('Désordres', 'desordres', 'Désordres relevés :', 'Aucun désordre n’a été relevé.'),
      textSection('Préconisations', 'recommendations'),
      reserveSection()
    ]),
    signatures: [
      { role: 'Le diagnostiqueur', name: '{{values.inspector}}', showIf: filled('values.inspector') },
      { role: 'Le diagnostiqueur', showIf: { path: 'values.inspector', filled: false } },
      { role: 'Établi par', name: '{{actor.fullName}}' }
    ],
    closing: MENTION_FICHE
  }
});

const safetyRegister = diagnostic({
  key: 'safety-register',
  label: 'Registre de sécurité',
  description:
    'Registre de suivi des contrôles et interventions de sécurité d’un immeuble : une première entrée renseignée et des lignes vierges à compléter dans le temps.',
  keywords: ['registre sécurité', 'registre securite', 'suivi contrôles', 'registre', 'sécurité immeuble', 'visas'],
  steps: [
    propertyStep('Immeuble'),
    syndicateStep(),
    {
      kind: 'form',
      key: 'entree',
      label: 'Entrée du registre',
      fields: [
        dateField('entryDate', 'Date'),
        {
          key: 'entryType',
          label: 'Nature de l’entrée',
          type: 'select',
          required: true,
          options: options([
            'Vérification périodique',
            'Travaux de sécurité',
            'Exercice, formation',
            'Incident',
            'Autre'
          ])
        },
        { key: 'details', label: 'Détail', type: 'textarea', required: true },
        { key: 'by', label: 'Intervenant', type: 'text' },
        { key: 'next', label: 'Prochaine échéance', type: 'date' }
      ]
    }
  ],
  template: {
    title: 'Registre de sécurité',
    subtitle: '{{property.address | default:Immeuble concerné}}',
    sections: numbered([
      propertySection('Identification de l’immeuble'),
      syndicateSection(),
      {
        heading: 'Contrôles, travaux, exercices et incidents',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Ce registre consigne, par ordre chronologique, les vérifications périodiques, les travaux de sécurité, les exercices et formations, ainsi que les incidents survenus dans l’immeuble.'
          },
          {
            type: 'table',
            columns: ['Date', 'Nature', 'Détail', 'Intervenant', 'Échéance'],
            rows: [
              [
                '{{values.entryDate | date}}',
                '{{values.entryType}}',
                '{{values.details}}',
                '{{values.by | default:—}}',
                '{{values.next | date | default:—}}'
              ],
              ...blankRows(5, 6)
            ]
          }
        ]
      },
      {
        heading: 'Visas',
        blocks: [{ type: 'table', columns: ['Date', 'Nom', 'Qualité', 'Visa'], rows: blankRows(4, 3) }]
      },
      reserveSection()
    ]),
    signatures: [{ role: 'Le responsable de la sécurité' }, { role: 'Établi par', name: '{{actor.fullName}}' }],
    closing: MENTION_FICHE
  }
});

const termiteReport = diagnostic({
  key: 'termite-report',
  label: 'Constat parasitaire ou termites',
  description:
    'Constat de la présence de termites ou d’insectes xylophages dans un bien : zones inspectées, indices relevés, éléments touchés et traitement préconisé.',
  keywords: ['termites', 'parasites', 'xylophages', 'état parasitaire', 'etat parasitaire', 'traitement', 'insectes'],
  steps: [
    propertyStep(),
    vendorStep('Entreprise de traitement'),
    {
      kind: 'form',
      key: 'constat',
      label: 'Constat',
      fields: [
        dateField('inspectionDate', 'Date'),
        {
          key: 'zones',
          label: 'Zones inspectées',
          type: 'multiselect',
          required: true,
          options: options(ZONES),
          allowOther: true
        },
        {
          key: 'presence',
          label: 'Présence constatée',
          type: 'select',
          required: true,
          options: options(['Aucun indice', 'Indices anciens', 'Infestation active', 'Dommages structurels'])
        },
        {
          key: 'elements',
          label: 'Éléments touchés',
          type: 'multiselect',
          options: options(ELEMENTS_TOUCHES),
          allowOther: true
        },
        { key: 'traitement', label: 'Traitement préconisé', type: 'textarea' },
        { key: 'guaranteeEnd', label: 'Garantie du traitement jusqu’au', type: 'date' }
      ]
    }
  ],
  template: {
    title: 'Constat parasitaire (termites et insectes xylophages)',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: numbered([
      propertySection('Identification'),
      vendorSection('Entreprise de traitement'),
      {
        heading: 'Méthode',
        blocks: [
          {
            type: 'paragraph',
            align: 'justify',
            text: 'Examen visuel et sondage des éléments accessibles du bien, réalisés le {{values.inspectionDate | date}}. Les parties non accessibles lors de la visite n’ont pas pu être examinées.'
          }
        ]
      },
      {
        heading: 'Zones inspectées',
        blocks: [{ type: 'paragraph', align: 'justify', text: '{{values.zones | list}}.' }]
      },
      {
        heading: 'Constat',
        blocks: [
          { type: 'paragraph', align: 'justify', text: 'Présence constatée : {{values.presence}}.' },
          {
            type: 'paragraph',
            align: 'justify',
            showIf: filled('values.elements'),
            text: 'Éléments touchés : {{values.elements | list}}.'
          }
        ]
      },
      textSection('Préconisations', 'traitement'),
      {
        heading: 'Garantie du traitement',
        showIf: filled('values.guaranteeEnd'),
        blocks: [{ type: 'paragraph', text: 'Traitement garanti jusqu’au {{values.guaranteeEnd | date}}.' }]
      },
      reserveSection()
    ]),
    signatures: signatures('Le professionnel'),
    closing: MENTION_FICHE
  }
});

export const diagnosticsDefinitions: DocumentDefinition[] = [
  electricalConformityCertificate,
  areaSurveySheet,
  elevatorConformityCertificate,
  fireSafetyVisitReport,
  gasConformityCertificate,
  propertyConditionSheet,
  technicalDiagnosisSheet,
  conformityCertificateFile,
  safetyRegister,
  salubrityCertificate,
  termiteReport,
  workingOrderCertificate
];
