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

/** Définitions de la catégorie « travaux ». */

/**
 * Le moteur n'affiche que la VALEUR choisie d'un select (pas son libellé) : pour que le document
 * imprimé soit lisible, la valeur de chaque option de cette définition est donc son libellé français.
 */
const options = (labels: string[]) => labels.map(label => ({ value: label, label }));

// ---------------------------------------------------------------------------
// Listes de choix
// ---------------------------------------------------------------------------

/** Niveaux d’urgence de la fiche d’intervention (historiques, conservés tels quels). */
const SHEET_URGENCY_LEVELS = [
  'Normale',
  'Urgente',
  'Très urgente (intervention immédiate)',
  'Planifiable (sans délai impératif)',
  'Préventive (entretien programmé)'
];

/** Niveaux d’urgence des autres documents de la catégorie. */
const URGENCY = options([
  'Critique : danger immédiat pour les personnes ou le bâti (intervention sous 4 h)',
  'Urgent : intervention sous 24 à 48 h',
  'Normal : intervention sous 5 à 7 jours',
  'Planifiable : à programmer sans délai impératif',
  'Préventif : entretien programmé'
]);

/** Métiers de la fiche d’intervention. */
const CATEGORIES = options([
  'Plomberie',
  'Électricité',
  'Serrurerie',
  'Peinture',
  'Climatisation',
  'Menuiserie',
  'Maçonnerie',
  'Toiture, étanchéité',
  'Ascenseur',
  'Groupe électrogène',
  'Sécurité incendie',
  'Dératisation, désinsectisation',
  'Nettoyage',
  'Jardinage',
  'Autre'
]);

const TVA = { normal: 'TVA 18 % (taux normal CI)', none: 'Exonéré ou sans TVA', other: 'Autre taux' };

const PAYMENT_MODES = options([
  'Virement bancaire',
  'Mobile money (Orange, MTN, Moov, Wave)',
  'Chèque',
  'Espèces',
  'Compensation sur charges',
  'Échelonné par situations'
]);

const PERIODICITIES = options([
  'Mensuelle',
  'Bimestrielle',
  'Trimestrielle',
  'Semestrielle',
  'Annuelle',
  'À la demande'
]);

const PRICE_TYPES = { fixed: 'Forfaitaire', schedule: 'Sur bordereau de prix', regie: 'En régie' };

const RESULTS = {
  solved: 'Résolu',
  partial: 'Résolu en partie',
  unsolved: 'Non résolu',
  follow: 'À suivre, nouvelle intervention'
};

const DECISIONS = {
  clean: 'Réception sans réserve',
  reserves: 'Réception avec réserves',
  refused: 'Refus de réception motivé',
  postponed: 'Réception reportée'
};

const GENERAL_STATES = options(['Bon', 'Moyen', 'Mauvais', 'Dégradé, à traiter rapidement']);

const WEATHER = options([
  'Ensoleillé',
  'Nuageux',
  'Pluie (arrêt possible)',
  'Orage, arrêt de chantier',
  'Forte chaleur'
]);

const REQUESTED_DOCUMENTS = options([
  'Extrait RCCM',
  'Attestation de régularité fiscale',
  'Attestation d’assurance',
  'Références de chantiers',
  'Planning d’exécution',
  'Garanties proposées'
]);

const NOTICE_MOTIVES = {
  water: 'Coupure d’eau',
  power: 'Coupure d’électricité',
  lift: 'Arrêt de l’ascenseur',
  pest: 'Dératisation ou désinsectisation'
};

// ---------------------------------------------------------------------------
// Mentions et clôtures
// ---------------------------------------------------------------------------

const LEGAL_MENTION = 'Modèle indicatif — à faire valider par un professionnel du droit avant usage';
const LEGAL_CLOSING = `Fait le {{today | date}}, en deux exemplaires originaux. ${LEGAL_MENTION}.`;
const SIMPLE_CLOSING = 'Fait le {{today | date}}.';

// ---------------------------------------------------------------------------
// Conditions, lignes et blocs
// ---------------------------------------------------------------------------

type Row = Extract<EngineBlock, { type: 'keyValue' }>['rows'][number];

const filled = (path: string): EngineCondition => ({ path, filled: true });
const empty = (path: string): EngineCondition => ({ path, filled: false });
const isTrue = (path: string): EngineCondition => ({ path, equals: true });
const notTrue = (path: string): EngineCondition => ({ path, notEquals: true });
const is = (path: string, value: string): EngineCondition => ({ path, equals: value });

const row = (label: string, path: string, filter?: string): Row => ({
  label,
  value: `{{${path}${filter ? ` | ${filter}` : ''}}}`,
  showIf: filled(path)
});
const dateRow = (label: string, path: string): Row => row(label, path, 'date');
/** Montant : la monnaie du contexte n'existe que pour un bail ; la devise par défaut est donc imprimée ici. */
const moneyRow = (label: string, path: string): Row => ({
  label,
  value: `{{${path} | money}} FCFA`,
  showIf: filled(path)
});
const percentRow = (label: string, path: string): Row => ({ label, value: `{{${path}}} %`, showIf: filled(path) });
const yesNoRow = (label: string, path: string): Row => ({ label, value: `{{${path} | default:Non}}` });

const facts = (...rows: Row[]): EngineBlock => ({ type: 'keyValue', rows });
const text = (value: string, showIf?: EngineCondition): EngineBlock => ({
  type: 'paragraph',
  align: 'justify',
  text: value,
  ...(showIf ? { showIf } : {})
});
const bullets = (items: string[], showIf?: EngineCondition): EngineBlock => ({
  type: 'list',
  items,
  ...(showIf ? { showIf } : {})
});
const blankTable = (columns: string[], rowCount: number): EngineBlock => ({
  type: 'table',
  columns,
  rows: Array.from({ length: rowCount }, () => columns.map(() => ''))
});

const section = (heading: string | undefined, blocks: EngineBlock[], showIf?: EngineCondition): EngineSection => ({
  ...(heading ? { heading } : {}),
  ...(showIf ? { showIf } : {}),
  blocks
});
const article = (n: number, title: string, blocks: EngineBlock[], showIf?: EngineCondition): EngineSection =>
  section(`Article ${n} — ${title}`, blocks, showIf);

// ---------------------------------------------------------------------------
// Sections « parties » (chaque section disparaît quand l’entité n’est pas renseignée)
// ---------------------------------------------------------------------------

const propertyRows = (): Row[] => [
  row('Désignation', 'property.title'),
  row('Référence', 'property.reference'),
  row('Adresse', 'property.address'),
  row('Type', 'property.type')
];
const propertySection = (heading = 'Bien concerné', extra: Row[] = []): EngineSection =>
  section(heading, [facts(...propertyRows(), ...extra)], filled('property.id'));

const vendorSection = (heading = 'Prestataire'): EngineSection =>
  section(
    heading,
    [
      facts(
        row('Nom', 'vendor.name'),
        row('Spécialité', 'vendor.specialty'),
        row('Téléphone', 'vendor.phone'),
        row('E-mail', 'vendor.email'),
        row('Adresse', 'vendor.address')
      )
    ],
    filled('vendor.id')
  );

const personSection = (heading: string, root: 'contact' | 'owner'): EngineSection =>
  section(
    heading,
    [
      facts(
        row('Nom', `${root}.fullName`),
        row('Téléphone', `${root}.phone`),
        row('E-mail', `${root}.email`),
        row('Adresse', `${root}.address`)
      )
    ],
    filled(`${root}.id`)
  );

const syndicateSection = (heading = 'Copropriété'): EngineSection =>
  section(heading, [facts(row('Nom', 'syndicate.name'), row('Adresse', 'syndicate.address'))], filled('syndicate.id'));

const agencySection = (heading = 'Agence', showIf?: EngineCondition): EngineSection =>
  section(
    heading,
    [
      facts(
        row('Nom', 'agency.name'),
        row('Dénomination', 'agency.legalName'),
        row('Adresse', 'agency.address'),
        row('Téléphone', 'agency.phone'),
        row('E-mail', 'agency.email'),
        row('RCCM', 'agency.rccm'),
        row('N° de contribuable', 'agency.taxId')
      )
    ],
    showIf
  );

const ticketSection = (heading = 'Ticket de maintenance'): EngineSection =>
  section(
    heading,
    [
      facts(
        row('Référence', 'maintenanceTicket.reference'),
        row('Objet', 'maintenanceTicket.title'),
        row('Catégorie', 'maintenanceTicket.category'),
        row('Priorité', 'maintenanceTicket.priority'),
        row('Statut', 'maintenanceTicket.status')
      )
    ],
    filled('maintenanceTicket.id')
  );

/**
 * Maître d’ouvrage / client : la copropriété et/ou le propriétaire s’ils sont renseignés,
 * sinon l’agence qui établit le document.
 */
const clientSections = (): EngineSection[] => [
  syndicateSection('Copropriété (maître d’ouvrage)'),
  personSection('Propriétaire (maître d’ouvrage)', 'owner'),
  agencySection('Agence (maître d’ouvrage ou mandataire)', { all: [empty('syndicate.id'), empty('owner.id')] })
];

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

/** Signataire dont le nom est imprimé s’il est connu, sinon une case vide. */
const signer = (role: string, root: string, field: string): EngineSignature[] => [
  { role, name: `{{${root}.${field}}}`, showIf: filled(`${root}.${field}`) },
  { role, showIf: empty(`${root}.${field}`) }
];

const clientSigner = (role: string): EngineSignature[] => [
  { role, name: '{{syndicate.name}}', showIf: filled('syndicate.name') },
  { role, name: '{{owner.fullName}}', showIf: { all: [empty('syndicate.name'), filled('owner.fullName')] } },
  { role, name: '{{agency.name}}', showIf: { all: [empty('syndicate.name'), empty('owner.fullName')] } }
];

const agencySigner = (role = 'Pour l’agence'): EngineSignature => ({ role, name: '{{actor.fullName}}' });

// ---------------------------------------------------------------------------
// Étapes et champs
// ---------------------------------------------------------------------------

const entityStep = (entity: EntityKind, label: string, required: boolean, dependsOn?: string): EntityStepDef => ({
  kind: 'entity',
  key: entity,
  entity,
  label,
  required,
  ...(dependsOn ? { dependsOn } : {})
});

const formStep = (label: string, fields: FieldDef[], key = 'details'): FormStepDef => ({
  kind: 'form',
  key,
  label,
  fields
});

const field = (type: FieldType, key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type,
  ...extra
});

/** TVA : le taux est un choix ; « Autre taux » ouvre une saisie libre. */
const vatFields = (): FieldDef[] => [
  field('select', 'tva', 'TVA', { options: options(Object.values(TVA)), default: TVA.normal }),
  field('text', 'tvaRate', 'Taux de TVA appliqué', {
    placeholder: 'Ex. 9 %',
    showIf: { field: 'tva', equals: TVA.other }
  })
];
const vatRows = (): Row[] => [row('TVA', 'values.tva'), row('Taux de TVA appliqué', 'values.tvaRate')];

const SUBTITLE = 'N° {{number}} — {{property.address | default:Bien concerné}}';

interface Spec {
  key: string;
  label: string;
  description: string;
  keywords: string[];
  permission: string;
  steps: StepDef[];
  template: EngineTemplate;
  /** Faux : pas de `voidPermission` dédié (ex. fiche d’intervention, annulation = droit d’écriture par défaut). */
  withVoid?: boolean;
}

const define = (spec: Spec): EngineDefinition => ({
  key: spec.key,
  categoryKey: 'travaux',
  label: spec.label,
  description: spec.description,
  keywords: spec.keywords,
  requiredPermission: spec.permission,
  viewPermission: spec.permission,
  ...(spec.withVoid === false ? {} : { voidPermission: spec.permission }),
  steps: spec.steps,
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: spec.template
});

const PANNES = options([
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
]);

const PIECES = options([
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
]);

const LOTS = options([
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
]);

const CAUSES = options([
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
]);

const NATURE_TRAVAUX = options([
  'Réparation (remise en état)',
  'Remplacement d’équipement',
  'Entretien courant',
  'Rénovation',
  'Amélioration ou embellissement',
  'Mise aux normes, mise en conformité',
  'Remise en état après départ du locataire',
  'Réparation suite à sinistre',
  'Gros travaux (copropriété ou propriétaire)',
  'Construction ou extension'
]);

const TYPES_ENTRETIEN = options([
  'Ascenseur',
  'Groupe électrogène',
  'Climatisation',
  'Espaces verts',
  'Nettoyage des parties communes',
  'Gardiennage, sécurité',
  'Plomberie, surpresseur',
  'Électricité, éclairage',
  'Sécurité incendie',
  'Piscine',
  'Dératisation, désinsectisation',
  'Vidange fosse, curage',
  'Autre'
]);

const MOTIFS_AVIS = options([
  'Travaux',
  'Visite technique',
  'Coupure d’eau',
  'Coupure d’électricité',
  'Arrêt de l’ascenseur',
  'Dératisation ou désinsectisation',
  'Nettoyage ou peinture des parties communes',
  'Contrôle réglementaire',
  'Autre'
]);

const MOTIFS_ACCES = options([
  'Intervention de maintenance',
  'Visite technique',
  'Diagnostic',
  'Visite pour vente ou location',
  'Expertise sinistre',
  'Contrôle réglementaire',
  'Autre'
]);

const RESPONSABLES = options([
  'Propriétaire / bailleur',
  'Locataire (réparations locatives)',
  'Copropriété (parties communes)',
  'Assureur',
  'Prestataire (garantie)',
  'À déterminer'
]);

const CRITERES = options([
  'Prix',
  'Délai',
  'Garantie',
  'Références',
  'Qualité des matériaux',
  'Proximité, réactivité',
  'Assurance décennale ou RC'
]);

// ---------------------------------------------------------------------------
// P1 — Maintenance courante
// ---------------------------------------------------------------------------

const breakdownReport = define({
  key: 'breakdown-report',
  label: 'Déclaration de panne ou de désordre',
  description:
    'Déclaration, par un occupant, un gardien ou un copropriétaire, d’une panne ou d’un désordre constaté dans un bien : nature, lieu, urgence, danger éventuel, mesures déjà prises et accusé de réception de l’agence.',
  keywords: [
    'panne',
    'déclaration de panne',
    'declaration de panne',
    'signalement',
    'désordre',
    'desordre',
    'sinistre',
    'fuite',
    'dépannage',
    'depannage',
    'maintenance',
    'occupant',
    'gardien'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien concerné', true),
    entityStep('contact', 'Déclarant (locataire, gardien, copropriétaire)', true),
    formStep('Déclaration', [
      field('date', 'observedDate', 'Date de constatation', { required: true, prefill: 'today' }),
      field('multiselect', 'pannes', 'Panne ou désordre', { required: true, options: PANNES, allowOther: true }),
      field('multiselect', 'pieces', 'Lieu', { required: true, options: PIECES, allowOther: true }),
      field('select', 'urgency', 'Urgence perçue', { required: true, options: URGENCY }),
      field('textarea', 'description', 'Description du problème', { required: true }),
      field('checkbox', 'dangerImmediate', 'Danger immédiat pour les personnes'),
      field('checkbox', 'mesuresConservatoires', 'Mesures conservatoires déjà prises'),
      field('textarea', 'mesuresDetail', 'Mesures prises', {
        showIf: { field: 'mesuresConservatoires', equals: true }
      }),
      field('checkbox', 'photosJointes', 'Photos jointes'),
      field('phone', 'declarantPhone', 'Téléphone de contact', { prefill: 'contact.phone' })
    ])
  ],
  template: {
    title: 'Déclaration de panne ou de désordre',
    subtitle: SUBTITLE,
    sections: [
      section('Déclarant', [
        facts(
          row('Nom', 'contact.fullName'),
          row('Téléphone', 'values.declarantPhone'),
          row('E-mail', 'contact.email'),
          row('Adresse', 'contact.address')
        )
      ]),
      propertySection('Bien et localisation', [row('Lieu concerné', 'values.pieces', 'list')]),
      section('Nature du désordre', [
        facts(dateRow('Date de constatation', 'values.observedDate')),
        text('Désordre signalé : {{values.pannes | list}}.'),
        text('{{values.description}}')
      ]),
      section('Urgence et danger', [
        facts(
          row('Urgence perçue', 'values.urgency'),
          yesNoRow('Danger immédiat pour les personnes', 'values.dangerImmediate')
        ),
        text(
          'Le déclarant signale un danger immédiat pour les personnes : la déclaration doit être traitée en priorité et, si nécessaire, les secours compétents doivent être alertés sans attendre.',
          isTrue('values.dangerImmediate')
        )
      ]),
      section(
        'Mesures conservatoires',
        [text('Mesures déjà prises par le déclarant : {{values.mesuresDetail | default:non détaillées}}.')],
        isTrue('values.mesuresConservatoires')
      ),
      section('Pièces jointes', [
        text('Des photographies sont jointes à la présente déclaration.', isTrue('values.photosJointes')),
        text('Aucune photographie n’est jointe à la présente déclaration.', notTrue('values.photosJointes'))
      ]),
      section('Accusé de réception de l’agence', [
        text(
          'L’agence {{agency.name | default:gestionnaire}} accuse réception de la présente déclaration le {{today | date}}. Elle la transmet au service de maintenance et informera le déclarant des suites données.'
        )
      ])
    ],
    signatures: [...signer('Le déclarant', 'contact', 'fullName'), agencySigner('Pour l’agence')],
    closing: SIMPLE_CLOSING
  }
});

const interventionReport = define({
  key: 'intervention-report',
  label: 'Rapport d’intervention',
  description:
    'Compte rendu d’une intervention réalisée dans un bien : désordres traités, cause, travaux effectués, matériel utilisé, résultat, suite à donner et coût.',
  keywords: [
    'rapport d’intervention',
    'rapport d intervention',
    'compte rendu',
    'intervention',
    'maintenance',
    'réparation',
    'reparation',
    'dépannage',
    'depannage',
    'technicien',
    'prestataire'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('maintenanceTicket', 'Ticket de maintenance (facultatif)', false, 'property'),
    entityStep('vendor', 'Intervenant (facultatif)', false),
    formStep('Intervention', [
      field('date', 'interventionDate', 'Date', { required: true, prefill: 'today' }),
      field('text', 'arrivalTime', 'Heure d’arrivée', { placeholder: 'Ex. 08 h 30' }),
      field('text', 'departureTime', 'Heure de départ', { placeholder: 'Ex. 11 h 15' }),
      field('multiselect', 'pannes', 'Désordres traités', { required: true, options: PANNES, allowOther: true }),
      field('select', 'cause', 'Cause identifiée', { options: CAUSES, allowOther: true }),
      field('textarea', 'actions', 'Travaux effectués', { required: true }),
      field('textarea', 'materials', 'Matériel et pièces utilisés'),
      field('select', 'result', 'Résultat', { required: true, options: options(Object.values(RESULTS)) }),
      field('textarea', 'followUp', 'Suite à donner', { showIf: { field: 'result', equals: RESULTS.follow } }),
      field('money', 'cost', 'Coût de l’intervention'),
      field('checkbox', 'occupantSigned', 'Signé par l’occupant')
    ])
  ],
  template: {
    title: 'Rapport d’intervention',
    subtitle: SUBTITLE,
    sections: [
      section('Références', [
        facts(
          dateRow('Date de l’intervention', 'values.interventionDate'),
          row('Arrivée', 'values.arrivalTime'),
          row('Départ', 'values.departureTime')
        )
      ]),
      propertySection(),
      ticketSection(),
      vendorSection('Intervenant'),
      section('Constat', [
        text('Désordres traités : {{values.pannes | list}}.'),
        text('Cause identifiée : {{values.cause}}.', filled('values.cause'))
      ]),
      section('Actions réalisées', [text('{{values.actions}}')]),
      section('Matériel et pièces utilisés', [text('{{values.materials}}')], filled('values.materials')),
      section('Résultat', [facts(row('Résultat de l’intervention', 'values.result'))]),
      section('Suite à donner', [text('{{values.followUp}}')], filled('values.followUp')),
      section('Coût', [facts(moneyRow('Coût de l’intervention', 'values.cost'))], filled('values.cost'))
    ],
    signatures: [
      ...signer('L’intervenant', 'vendor', 'name'),
      agencySigner('Pour l’agence'),
      { role: 'L’occupant', showIf: isTrue('values.occupantSigned') }
    ],
    closing: SIMPLE_CLOSING
  }
});

const interventionSheet = define({
  key: 'intervention-sheet',
  label: 'Fiche d’intervention',
  description:
    'Fiche à remettre à un prestataire ou à un technicien pour une intervention dans un bien : problèmes constatés par métier, urgence, cause, imputation des frais, description et coût estimé, avec un cadre à remplir à la main après l’intervention.',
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
    'serrurerie',
    'menuiserie',
    'peinture',
    'climatisation',
    'prestataire',
    'technicien',
    'ordre de travail',
    'bon d’intervention'
  ],
  permission: 'MAINTENANCE_ADMIN',
  withVoid: false,
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('lease', 'Bail (facultatif)', false, 'property'),
    entityStep('contact', 'Occupant ou demandeur (facultatif)', false),
    entityStep('maintenanceTicket', 'Ticket de maintenance à documenter (facultatif)', false, 'property'),
    entityStep('vendor', 'Prestataire (facultatif)', false),
    formStep(
      'Intervention',
      [
        field('date', 'interventionDate', 'Date de la demande', { required: true, prefill: 'today' }),
        field('select', 'urgency', 'Urgence', {
          required: true,
          default: 'Normale',
          options: options(SHEET_URGENCY_LEVELS)
        }),
        field('select', 'category', 'Catégorie', { options: CATEGORIES, allowOther: true }),
        field('multiselect', 'problems', 'Problèmes constatés', { options: PANNES, allowOther: true }),
        field('multiselect', 'pieces', 'Pièces ou zones concernées', { options: PIECES, allowOther: true }),
        field('select', 'cause', 'Cause probable', { options: CAUSES, allowOther: true }),
        field('select', 'responsable', 'Charge des frais', { options: RESPONSABLES }),
        field('select', 'natureTravaux', 'Nature des travaux', { options: NATURE_TRAVAUX }),
        field('textarea', 'description', 'Description de l’intervention', {
          required: true,
          placeholder: 'Où se situe le problème, depuis quand, ce qui a déjà été essayé…'
        }),
        field('date', 'plannedDate', 'Date d’intervention prévue'),
        field('money', 'estimatedCost', 'Coût estimé'),
        field('checkbox', 'accessRequired', 'Accès au logement nécessaire'),
        field('text', 'occupantAvailability', 'Disponibilités de l’occupant', {
          showIf: { field: 'accessRequired', equals: true },
          placeholder: 'Jours et créneaux horaires'
        }),
        field('text', 'technician', 'Technicien / intervenant', {
          prefill: 'vendor.name',
          helpText: 'Prérempli avec le prestataire choisi ; à modifier si un autre technicien intervient.'
        })
      ],
      'intervention'
    )
  ],
  template: {
    title: 'Fiche d’intervention',
    subtitle: '{{property.address | default:Bien concerné}}',
    sections: [
      propertySection('Bien'),
      section(
        'Locataire',
        [facts(row('Nom', 'lease.renterName'), row('Téléphone', 'lease.renterPhone'))],
        filled('lease.id')
      ),
      personSection('Occupant ou demandeur', 'contact'),
      ticketSection(),
      vendorSection(),
      section('Demande', [
        facts(
          dateRow('Date de la demande', 'values.interventionDate'),
          row('Urgence', 'values.urgency'),
          row('Catégorie', 'values.category'),
          row('Nature des travaux', 'values.natureTravaux'),
          row('Charge des frais', 'values.responsable'),
          dateRow('Intervention prévue le', 'values.plannedDate'),
          row('Intervenant', 'values.technician')
        )
      ]),
      section('Problèmes constatés', [text('{{values.problems | list}}.')], filled('values.problems')),
      section('Pièces ou zones concernées', [text('{{values.pieces | list}}.')], filled('values.pieces')),
      section('Cause probable', [text('{{values.cause}}')], filled('values.cause')),
      section('Description', [text('{{values.description}}')]),
      section(
        'Accès au logement',
        [
          text('Un accès au logement est nécessaire pour cette intervention.'),
          text('Disponibilités de l’occupant : {{values.occupantAvailability}}.', filled('values.occupantAvailability'))
        ],
        isTrue('values.accessRequired')
      ),
      section(
        'Coût estimé',
        [
          text('{{values.estimatedCost | money}}', filled('lease.id')),
          text('{{values.estimatedCost | money}} FCFA', empty('lease.id'))
        ],
        filled('values.estimatedCost')
      ),
      section('Compte rendu (à remplir après l’intervention)', [
        blankTable(['Intervention réalisée le', 'Coût final', 'Observations'], 2)
      ])
    ],
    signatures: [{ role: 'Le demandeur', name: '{{actor.fullName}}' }, ...signer('Le prestataire', 'vendor', 'name')]
  }
});

const maintenanceContract = define({
  key: 'maintenance-contract',
  label: 'Contrat d’entretien',
  description:
    'Contrat d’entretien périodique d’un équipement ou d’un service d’un immeuble (ascenseur, groupe électrogène, climatisation, espaces verts, nettoyage, gardiennage…) : durée, visites, délai d’intervention, redevance, pénalités et résiliation.',
  keywords: [
    'contrat d’entretien',
    'contrat d entretien',
    'entretien',
    'maintenance',
    'ascenseur',
    'groupe électrogène',
    'groupe electrogene',
    'climatisation',
    'espaces verts',
    'nettoyage',
    'gardiennage',
    'prestataire',
    'contrat'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('vendor', 'Prestataire d’entretien', true),
    entityStep('property', 'Bien ou immeuble (facultatif)', false),
    entityStep('syndicate', 'Copropriété cliente (facultatif)', false),
    entityStep('owner', 'Propriétaire client (facultatif)', false),
    formStep('Contrat', [
      field('select', 'typeContrat', 'Type d’entretien', {
        required: true,
        options: TYPES_ENTRETIEN,
        allowOther: true
      }),
      field('date', 'startDate', 'Date de début', { required: true, prefill: 'today' }),
      field('number', 'durationMonths', 'Durée (mois)', { required: true, default: 12 }),
      field('checkbox', 'tacitRenewal', 'Reconduction tacite', { default: true }),
      field('number', 'noticeDays', 'Préavis de résiliation (jours)', { default: 90 }),
      field('select', 'periodicite', 'Périodicité des visites', { required: true, options: PERIODICITIES }),
      field('money', 'fee', 'Redevance par période (HT)', { required: true }),
      ...vatFields(),
      field('number', 'interventionDelayHours', 'Délai d’intervention en cas de panne (h)'),
      field('checkbox', 'pieces', 'Pièces détachées incluses'),
      field('textarea', 'perimetre', 'Équipements et périmètre couverts', { required: true }),
      field('money', 'penalty', 'Pénalité de retard par jour')
    ])
  ],
  template: {
    title: 'Contrat d’entretien',
    subtitle: 'N° {{number}} — {{values.typeContrat}}',
    sections: [
      ...clientSections(),
      vendorSection('Le prestataire'),
      propertySection('Bien ou immeuble concerné'),
      article(1, 'Objet et périmètre', [
        text(
          'Le client confie au prestataire, qui l’accepte, l’entretien suivant : {{values.typeContrat}}. Le périmètre des équipements couverts est le suivant :'
        ),
        text('{{values.perimetre}}')
      ]),
      article(2, 'Durée et reconduction', [
        text('Le contrat prend effet le {{values.startDate | date}} pour une durée de {{values.durationMonths}} mois.'),
        text(
          'À son terme, il est reconduit tacitement pour des périodes identiques, sauf dénonciation par l’une des parties par écrit moyennant un préavis de {{values.noticeDays | default:quatre-vingt-dix}} jours.',
          isTrue('values.tacitRenewal')
        ),
        text('À son terme, le contrat prend fin de plein droit, sans reconduction.', notTrue('values.tacitRenewal'))
      ]),
      article(3, 'Obligations du prestataire', [
        text('Le prestataire s’engage à :'),
        bullets([
          'exécuter les prestations avec diligence, selon les règles de l’art et avec un personnel qualifié ;',
          'fournir les produits et le petit matériel nécessaires à l’entretien courant, sauf stipulation contraire ;',
          'respecter les consignes de sécurité et d’accès du site ;',
          'signaler sans délai tout défaut, danger ou risque de panne constaté lors de ses visites ;',
          'remettre, après chaque visite, un compte rendu écrit indiquant les opérations réalisées et les anomalies relevées.'
        ])
      ]),
      article(4, 'Périodicité et rapports', [
        text(
          'Le prestataire effectue ses visites selon la périodicité suivante : {{values.periodicite}}. Chaque visite donne lieu à un rapport daté et signé, transmis au client ou à son mandataire.'
        )
      ]),
      article(5, 'Délai d’intervention', [
        text(
          'En cas de panne signalée par le client, le prestataire intervient dans un délai maximal de {{values.interventionDelayHours}} heures à compter de l’appel.',
          filled('values.interventionDelayHours')
        ),
        text(
          'En cas de panne signalée par le client, le prestataire intervient dans les meilleurs délais, en fonction de l’urgence indiquée.',
          empty('values.interventionDelayHours')
        )
      ]),
      article(6, 'Redevance et révision', [
        text(
          'En contrepartie des prestations, le client verse au prestataire une redevance de {{values.fee | money}} FCFA hors taxes par période.'
        ),
        facts(...vatRows()),
        text(
          'Toute révision de la redevance requiert l’accord écrit des deux parties et ne s’applique qu’à compter de la période suivante.'
        )
      ]),
      article(7, 'Pièces et exclusions', [
        text('Les pièces détachées sont incluses dans la redevance.', isTrue('values.pieces')),
        text(
          'Les pièces détachées ne sont pas incluses dans la redevance : elles sont facturées en sus, sur devis préalablement accepté par le client.',
          notTrue('values.pieces')
        ),
        text(
          'Sont exclus du contrat les dommages résultant d’un usage anormal, d’un acte de vandalisme, d’un sinistre ou de l’intervention d’un tiers non autorisé.'
        )
      ]),
      article(8, 'Assurance', [
        text(
          'Le prestataire déclare être couvert par une assurance de responsabilité civile professionnelle en cours de validité et en remet l’attestation au client sur simple demande.'
        )
      ]),
      article(9, 'Pénalités', [
        text(
          'En cas de retard d’intervention ou de visite non réalisée sans motif légitime, une pénalité de {{values.penalty | money}} FCFA par jour de retard est due par le prestataire, après mise en demeure restée sans effet.',
          filled('values.penalty')
        ),
        text(
          'Aucune pénalité forfaitaire n’est prévue : les manquements du prestataire ouvrent droit à réparation dans les conditions du droit commun.',
          empty('values.penalty')
        )
      ]),
      article(10, 'Résiliation', [
        text(
          'Chaque partie peut résilier le contrat à tout moment par écrit, moyennant un préavis de {{values.noticeDays | default:quatre-vingt-dix}} jours. En cas de manquement grave de l’une des parties, l’autre peut résilier sans préavis, après mise en demeure restée sans effet à l’issue d’un délai raisonnable.'
        )
      ]),
      article(11, 'Droit applicable et tribunal compétent', [
        text(
          'Le contrat est régi par le droit applicable en Côte d’Ivoire, conformément à la réglementation en vigueur. Les parties recherchent d’abord une solution amiable ; à défaut, le litige est porté devant la juridiction compétente.'
        )
      ])
    ],
    signatures: [...signer('Le prestataire', 'vendor', 'name'), ...clientSigner('Le client')],
    closing: LEGAL_CLOSING
  }
});

const occupantNotice = define({
  key: 'occupant-notice',
  label: 'Avis de passage et information aux occupants',
  description:
    'Avis informant les occupants d’un bien ou d’un immeuble de travaux, d’une visite technique, d’une coupure de service ou d’un contrôle : dates, horaires, impacts, consignes et contact.',
  keywords: [
    'avis aux occupants',
    'avis de passage',
    'information aux occupants',
    'coupure d’eau',
    'coupure d eau',
    'coupure électricité',
    'coupure electricite',
    'ascenseur',
    'travaux',
    'visite technique',
    'dératisation',
    'deratisation',
    'affichage'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien ou immeuble', true),
    entityStep('contact', 'Occupant destinataire (facultatif)', false),
    entityStep('syndicate', 'Copropriété (facultatif)', false),
    formStep('Avis', [
      field('select', 'motif', 'Motif', { required: true, options: MOTIFS_AVIS, allowOther: true }),
      field('date', 'startDate', 'Date de début', { required: true }),
      field('date', 'endDate', 'Date de fin'),
      field('text', 'timeSlot', 'Créneau horaire', { required: true, placeholder: 'Ex. de 8 h à 12 h' }),
      field('textarea', 'details', 'Précisions et consignes aux occupants'),
      field('checkbox', 'accessNeeded', 'Présence ou accès au logement requis'),
      field('phone', 'contactPhone', 'Contact de l’agence', { prefill: 'agency.phone' })
    ])
  ],
  template: {
    title: 'Avis aux occupants',
    subtitle: SUBTITLE,
    sections: [
      section('Destinataires', [
        text('À l’attention de {{contact.fullName}}.', filled('contact.fullName')),
        text('À l’attention des occupants de {{property.address | default:l’immeuble}}.', empty('contact.fullName')),
        text('Copropriété : {{syndicate.name}}.', filled('syndicate.name'))
      ]),
      section('Objet', [
        text(
          'Nous vous informons que le motif suivant donnera lieu à une intervention dans votre immeuble : {{values.motif}}.'
        )
      ]),
      section('Dates et horaires', [
        facts(
          dateRow('À partir du', 'values.startDate'),
          dateRow('Jusqu’au', 'values.endDate'),
          row('Créneau horaire', 'values.timeSlot')
        )
      ]),
      section('Impacts', [
        text(
          'L’alimentation en eau sera interrompue pendant la durée indiquée ci-dessus.',
          is('values.motif', NOTICE_MOTIVES.water)
        ),
        text(
          'L’alimentation en électricité sera interrompue pendant la durée indiquée ci-dessus.',
          is('values.motif', NOTICE_MOTIVES.power)
        ),
        text(
          'L’ascenseur sera hors service pendant la durée indiquée ci-dessus.',
          is('values.motif', NOTICE_MOTIVES.lift)
        ),
        text(
          'Le traitement peut nécessiter de quitter temporairement certaines pièces ; les consignes ci-après doivent être respectées.',
          is('values.motif', NOTICE_MOTIVES.pest)
        ),
        text(
          'Cette intervention peut entraîner une gêne passagère (bruit, poussière, circulation limitée). Nous nous efforçons de la réduire au minimum et vous remercions de votre compréhension.',
          {
            not: {
              any: [
                is('values.motif', NOTICE_MOTIVES.water),
                is('values.motif', NOTICE_MOTIVES.power),
                is('values.motif', NOTICE_MOTIVES.lift),
                is('values.motif', NOTICE_MOTIVES.pest)
              ]
            }
          }
        )
      ]),
      section('Consignes', [text('{{values.details}}')], filled('values.details')),
      section(
        'Accès au logement',
        [
          text(
            'La présence d’un occupant ou l’accès au logement est nécessaire pendant le créneau indiqué. Merci de prendre vos dispositions ou de prévenir l’agence en cas d’impossibilité.'
          )
        ],
        isTrue('values.accessNeeded')
      ),
      section('Contact', [
        facts(row('Agence', 'agency.name'), row('Téléphone', 'values.contactPhone'), row('E-mail', 'agency.email')),
        text('Pour toute question, vous pouvez contacter l’agence aux coordonnées ci-dessus.')
      ])
    ],
    signatures: [agencySigner('Pour l’agence')],
    closing: 'Affiché ou remis le {{today | date}}.'
  }
});

// ---------------------------------------------------------------------------
// P1 — Devis, commandes et ordres de service
// ---------------------------------------------------------------------------

const quote = define({
  key: 'quote',
  label: 'Devis',
  description:
    'Devis détaillé de travaux ou de prestation, établi par l’agence ou saisi pour un prestataire : postes, totaux HT et TVA, validité, délais, acompte, mode de paiement et garantie.',
  keywords: [
    'devis',
    'chiffrage',
    'travaux',
    'prestation',
    'estimation',
    'bon pour accord',
    'prestataire',
    'proposition'
  ],
  permission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    entityStep('vendor', 'Prestataire émetteur (facultatif)', false),
    entityStep('property', 'Bien', true),
    entityStep('contact', 'Client (facultatif)', false),
    formStep('Devis', [
      field('date', 'quoteDate', 'Date du devis', { required: true, prefill: 'today' }),
      field('number', 'validityDays', 'Validité (jours)', { default: 30 }),
      field('textarea', 'lines', 'Postes (désignation, quantité, unité, prix unitaire)', {
        required: true,
        placeholder: 'Un poste par ligne : désignation, quantité, unité, prix unitaire'
      }),
      field('money', 'totalHt', 'Total HT', { required: true }),
      field('money', 'discount', 'Remise'),
      ...vatFields(),
      field('money', 'totalTtc', 'Total TTC', {
        helpText: 'À saisir si vous souhaitez le faire figurer sur le devis.'
      }),
      field('number', 'durationDays', 'Délai d’exécution (jours)'),
      field('number', 'depositPercent', 'Acompte (%)'),
      field('select', 'paymentMode', 'Mode de paiement', { options: PAYMENT_MODES }),
      field('number', 'warrantyMonths', 'Garantie (mois)')
    ])
  ],
  template: {
    title: 'Devis',
    subtitle: SUBTITLE,
    sections: [
      section('Informations du devis', [
        facts(dateRow('Date du devis', 'values.quoteDate'), row('Validité (jours)', 'values.validityDays'))
      ]),
      vendorSection('Émetteur'),
      agencySection('Émetteur', empty('vendor.id')),
      personSection('Client', 'contact'),
      propertySection('Bien concerné'),
      section('Détail des postes', [text('{{values.lines}}')]),
      section('Totaux', [
        facts(
          moneyRow('Total HT', 'values.totalHt'),
          moneyRow('Remise', 'values.discount'),
          ...vatRows(),
          moneyRow('Total TTC', 'values.totalTtc')
        )
      ]),
      section(
        'Validité',
        [text('Le présent devis est valable {{values.validityDays}} jours à compter de sa date d’établissement.')],
        filled('values.validityDays')
      ),
      section(
        'Délais',
        [text('Délai d’exécution prévu : {{values.durationDays}} jours à compter de l’acceptation du devis.')],
        filled('values.durationDays')
      ),
      section('Acompte et paiement', [
        facts(
          percentRow('Acompte à la commande', 'values.depositPercent'),
          row('Mode de paiement', 'values.paymentMode')
        )
      ]),
      section(
        'Garantie',
        [text('Les travaux sont garantis {{values.warrantyMonths}} mois à compter de leur réception.')],
        filled('values.warrantyMonths')
      ),
      section('Bon pour accord', [
        text('Pour accepter ce devis, le client y porte la mention « Bon pour accord », la date et sa signature.')
      ])
    ],
    signatures: [
      ...signer('L’émetteur du devis', 'vendor', 'name'),
      { role: 'Bon pour accord — le client', name: '{{contact.fullName}}', showIf: filled('contact.fullName') },
      { role: 'Bon pour accord — le client', showIf: empty('contact.fullName') }
    ],
    closing: LEGAL_CLOSING
  }
});

const quoteAcceptance = define({
  key: 'quote-acceptance',
  label: 'Acceptation de devis',
  description:
    'Acceptation écrite d’un devis de travaux par le propriétaire, le syndic ou l’agence : référence du devis, montant accepté, conditions, calendrier, acompte et mention « Bon pour accord ».',
  keywords: [
    'acceptation de devis',
    'accord',
    'bon pour accord',
    'devis accepté',
    'devis accepte',
    'commande',
    'travaux'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('vendor', 'Prestataire', true),
    entityStep('owner', 'Propriétaire qui accepte (facultatif)', false),
    entityStep('syndicate', 'Copropriété (maître d’ouvrage)', false),
    entityStep('property', 'Bien', true),
    formStep('Acceptation', [
      field('text', 'quoteRef', 'Référence du devis', { required: true }),
      field('date', 'quoteDate', 'Date du devis'),
      field('money', 'acceptedAmount', 'Montant accepté TTC', { required: true }),
      field('date', 'startDate', 'Date de démarrage convenue'),
      field('number', 'depositPercent', 'Acompte à verser (%)'),
      field('textarea', 'conditions', 'Réserves ou conditions particulières'),
      field('checkbox', 'partial', 'Acceptation partielle')
    ])
  ],
  template: {
    title: 'Acceptation de devis',
    subtitle: SUBTITLE,
    sections: [
      personSection('Le soussigné (propriétaire)', 'owner'),
      agencySection('Le soussigné (agence)', empty('owner.id')),
      vendorSection('Le prestataire'),
      propertySection('Bien concerné'),
      section('Référence du devis', [
        facts(row('Référence', 'values.quoteRef'), dateRow('Date du devis', 'values.quoteDate'))
      ]),
      section('Montant accepté', [
        text(
          'Le soussigné déclare avoir pris connaissance du devis référencé ci-dessus et l’accepter pour un montant de {{values.acceptedAmount | money}} FCFA toutes taxes comprises.'
        ),
        text(
          'L’acceptation est partielle : seuls les postes expressément identifiés dans les conditions ci-dessous sont acceptés.',
          isTrue('values.partial')
        )
      ]),
      section('Conditions', [text('{{values.conditions}}')], filled('values.conditions')),
      section(
        'Calendrier',
        [text('Les travaux démarreront le {{values.startDate | date}}.')],
        filled('values.startDate')
      ),
      section(
        'Acompte',
        [text('Un acompte de {{values.depositPercent}} % du montant accepté est versé à la commande.')],
        filled('values.depositPercent')
      ),
      section('Mention « Bon pour accord »', [
        text(
          'Le signataire reporte, de sa main, la mention « Bon pour accord » avant de dater et signer le présent document.'
        )
      ])
    ],
    signatures: [...clientSigner('Le donneur d’ordre'), ...signer('Le prestataire', 'vendor', 'name')],
    closing: LEGAL_CLOSING
  }
});

const quoteRequest = define({
  key: 'quote-request',
  label: 'Demande de devis',
  description:
    'Demande de chiffrage adressée à un prestataire : description du besoin, visite sur site, pièces à joindre à l’offre, date limite de réponse et critères de choix.',
  keywords: [
    'demande de devis',
    'consultation',
    'appel d’offres',
    'appel d offres',
    'chiffrage',
    'prestataire',
    'travaux',
    'devis'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('vendor', 'Prestataire consulté', true),
    entityStep('property', 'Bien concerné', true),
    formStep('Demande', [
      field('select', 'lot', 'Corps d’état', { required: true, options: LOTS, allowOther: true }),
      field('multiselect', 'pannes', 'Désordres à traiter', { options: PANNES, allowOther: true }),
      field('textarea', 'scope', 'Description du besoin', { required: true }),
      field('date', 'responseDeadline', 'Réponse attendue avant le', { required: true }),
      field('date', 'visitDate', 'Visite sur site proposée'),
      field('checkbox', 'visitMandatory', 'Visite obligatoire avant devis'),
      field('multiselect', 'piecesDemandees', 'Pièces à joindre au devis', {
        options: REQUESTED_DOCUMENTS,
        allowOther: true
      })
    ])
  ],
  template: {
    title: 'Demande de devis',
    subtitle: SUBTITLE,
    sections: [
      agencySection('Demandeur'),
      vendorSection('Destinataire'),
      propertySection('Bien concerné'),
      section('Objet', [
        text(
          'Nous vous prions de bien vouloir nous remettre un devis pour des travaux relevant du corps d’état suivant : {{values.lot}}.'
        )
      ]),
      section('Description du besoin', [
        text('{{values.scope}}'),
        text('Désordres à traiter : {{values.pannes | list}}.', filled('values.pannes'))
      ]),
      section('Visite sur site', [
        text('Une visite sur site est proposée le {{values.visitDate | date}}.', filled('values.visitDate')),
        text('Cette visite est obligatoire avant la remise du devis.', isTrue('values.visitMandatory')),
        text(
          'Merci de nous contacter pour convenir d’un rendez-vous si vous souhaitez visiter le site.',
          empty('values.visitDate')
        )
      ]),
      section(
        'Pièces à fournir',
        [text('Votre offre devra être accompagnée des pièces suivantes : {{values.piecesDemandees | list}}.')],
        filled('values.piecesDemandees')
      ),
      section('Délai de réponse', [
        text('Votre offre doit nous parvenir au plus tard le {{values.responseDeadline | date}}.')
      ]),
      section('Critères de choix', [
        text(
          'Les offres seront comparées selon le prix, le délai d’exécution, les garanties proposées, les références du prestataire et la qualité des matériaux. L’agence n’est pas tenue de retenir l’offre la moins chère.'
        )
      ]),
      section('Confidentialité', [
        text(
          'Les informations communiquées dans le cadre de cette consultation sont confidentielles et ne peuvent être utilisées à d’autres fins que l’établissement de votre offre.'
        )
      ])
    ],
    signatures: [agencySigner('Le demandeur')],
    closing: SIMPLE_CLOSING
  }
});

const reservesLifting = define({
  key: 'reserves-lifting',
  label: 'Levée de réserves',
  description:
    'Constat que les réserves émises à la réception des travaux ont été levées : rappel du procès-verbal d’origine, réserves levées, réserves persistantes et libération éventuelle de la retenue de garantie.',
  keywords: [
    'levée de réserves',
    'levee de reserves',
    'réserves',
    'reserves',
    'réception',
    'reception',
    'retenue de garantie',
    'travaux',
    'entreprise'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('vendor', 'Entreprise', true),
    entityStep('owner', 'Maître d’ouvrage (facultatif)', false),
    entityStep('syndicate', 'Copropriété (maître d’ouvrage)', false),
    formStep('Levée de réserves', [
      field('date', 'receptionDate', 'Date du PV de réception d’origine', { required: true }),
      field('date', 'liftingDate', 'Date de levée', { required: true, prefill: 'today' }),
      field('textarea', 'reservesLifted', 'Réserves levées', { required: true }),
      field('textarea', 'reservesRemaining', 'Réserves persistantes'),
      field('checkbox', 'retentionReleased', 'Retenue de garantie libérée'),
      field('money', 'retentionAmount', 'Montant libéré', { showIf: { field: 'retentionReleased', equals: true } })
    ])
  ],
  template: {
    title: 'Levée de réserves',
    subtitle: SUBTITLE,
    sections: [
      propertySection('Bien concerné'),
      vendorSection('Entreprise'),
      personSection('Maître d’ouvrage', 'owner'),
      section('Rappel du procès-verbal de réception', [
        text(
          'Les travaux ont fait l’objet d’un procès-verbal de réception en date du {{values.receptionDate | date}}, assorti de réserves.'
        )
      ]),
      section('Réserves levées', [
        text('Il a été constaté le {{values.liftingDate | date}} que les réserves suivantes ont été levées :'),
        text('{{values.reservesLifted}}')
      ]),
      section(
        'Réserves persistantes',
        [
          text('Les réserves suivantes n’ont pas été levées et demeurent à traiter par l’entreprise :'),
          text('{{values.reservesRemaining}}')
        ],
        filled('values.reservesRemaining')
      ),
      section(
        'Libération de la retenue de garantie',
        [
          text(
            'La retenue de garantie est libérée à hauteur de {{values.retentionAmount | money}} FCFA.',
            filled('values.retentionAmount')
          ),
          text('La retenue de garantie est libérée.', empty('values.retentionAmount'))
        ],
        isTrue('values.retentionReleased')
      )
    ],
    signatures: [...signer('L’entreprise', 'vendor', 'name'), ...clientSigner('Le maître d’ouvrage')],
    closing: LEGAL_CLOSING
  }
});

const serviceOrder = define({
  key: 'service-order',
  label: 'Ordre de service',
  description:
    'Ordre donné à un prestataire de commencer ou d’exécuter une prestation précise : objet, délais, plafond budgétaire, consignes de sécurité et d’accès.',
  keywords: [
    'ordre de service',
    'ordre de travail',
    'démarrage',
    'demarrage',
    'prestataire',
    'travaux',
    'intervention',
    'commande'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('vendor', 'Prestataire destinataire', true),
    entityStep('property', 'Bien', true),
    entityStep('maintenanceTicket', 'Ticket de maintenance lié (facultatif)', false, 'property'),
    formStep('Ordre', [
      field('text', 'reference', 'Référence du marché ou devis'),
      field('select', 'lot', 'Lot ou corps d’état', { required: true, options: LOTS, allowOther: true }),
      field('textarea', 'objet', 'Objet de l’ordre', { required: true }),
      field('date', 'startDate', 'Date de démarrage', { required: true }),
      field('number', 'durationDays', 'Durée prévue (jours)'),
      field('money', 'budgetCap', 'Plafond autorisé'),
      field('select', 'urgency', 'Urgence', { options: URGENCY }),
      field('textarea', 'instructions', 'Consignes particulières (accès, horaires, sécurité)')
    ])
  ],
  template: {
    title: 'Ordre de service',
    subtitle: SUBTITLE,
    sections: [
      section('Références', [
        facts(
          row('Référence du marché ou du devis', 'values.reference'),
          row('Lot ou corps d’état', 'values.lot'),
          row('Urgence', 'values.urgency')
        )
      ]),
      agencySection('Donneur d’ordre'),
      vendorSection('Destinataire'),
      propertySection('Lieu d’exécution'),
      ticketSection(),
      section('Objet', [
        text('Le prestataire est invité à exécuter la prestation suivante :'),
        text('{{values.objet}}')
      ]),
      section('Délais d’exécution', [
        text('Date de démarrage : {{values.startDate | date}}.'),
        text('Durée prévue : {{values.durationDays}} jours.', filled('values.durationDays'))
      ]),
      section(
        'Plafond budgétaire',
        [
          text(
            'Le montant de la prestation ne peut excéder {{values.budgetCap | money}} FCFA sans accord écrit préalable du donneur d’ordre.'
          )
        ],
        filled('values.budgetCap')
      ),
      section('Consignes de sécurité et d’accès', [
        text('{{values.instructions}}', filled('values.instructions')),
        text(
          'Le prestataire respecte les consignes de sécurité du site, s’assure des accès avec l’occupant ou le gardien et laisse les lieux propres à l’issue de la prestation.'
        )
      ]),
      section('Pénalités éventuelles', [
        text(
          'Les pénalités de retard éventuelles sont celles prévues par le marché ou le devis de référence ; à défaut, tout retard doit être justifié par écrit auprès du donneur d’ordre.'
        )
      ])
    ],
    signatures: [agencySigner('Le donneur d’ordre'), ...signer('Reçu par le prestataire', 'vendor', 'name')],
    closing: LEGAL_CLOSING
  }
});

const subcontractorContract = define({
  key: 'subcontractor-contract',
  label: 'Contrat de prestataire ou de sous-traitance',
  description:
    'Contrat confiant à un prestataire ou à un sous-traitant l’exécution de travaux ou de services : objet, prix, délais et pénalités, sécurité, assurances, réception, garanties, résiliation et litiges.',
  keywords: [
    'sous-traitance',
    'sous traitance',
    'sous-traitant',
    'prestataire',
    'contrat de prestation',
    'contrat',
    'travaux',
    'entreprise',
    'chantier'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('vendor', 'Prestataire ou sous-traitant', true),
    entityStep('property', 'Bien ou chantier (facultatif)', false),
    entityStep('owner', 'Maître d’ouvrage (facultatif)', false),
    entityStep('syndicate', 'Copropriété (maître d’ouvrage)', false),
    formStep('Contrat', [
      field('select', 'lot', 'Nature de la prestation', { required: true, options: LOTS, allowOther: true }),
      field('textarea', 'scope', 'Description des prestations', { required: true }),
      field('money', 'price', 'Prix HT', { required: true }),
      field('select', 'priceType', 'Type de prix', { required: true, options: options(Object.values(PRICE_TYPES)) }),
      field('date', 'startDate', 'Début', { required: true }),
      field('date', 'endDate', 'Fin prévue'),
      field('number', 'retentionPercent', 'Retenue de garantie (%)', { default: 5 }),
      field('money', 'penaltyPerDay', 'Pénalité de retard par jour'),
      field('checkbox', 'insuranceProof', 'Attestation d’assurance exigée'),
      field('checkbox', 'subcontractAllowed', 'Sous-traitance de second rang autorisée')
    ])
  ],
  template: {
    title: 'Contrat de prestataire ou de sous-traitance',
    subtitle: 'N° {{number}} — {{values.lot}}',
    sections: [
      ...clientSections(),
      vendorSection('Le prestataire'),
      propertySection('Lieu d’exécution'),
      article(1, 'Objet', [
        text(
          'Le maître d’ouvrage confie au prestataire, qui l’accepte, l’exécution de la prestation suivante : {{values.lot}}.'
        ),
        text('{{values.scope}}'),
        text(
          'Le prestataire peut faire exécuter une partie des prestations par un sous-traitant de second rang, sous sa seule responsabilité et avec l’accord écrit préalable du maître d’ouvrage.',
          isTrue('values.subcontractAllowed')
        ),
        text(
          'Le prestataire s’interdit de sous-traiter tout ou partie des prestations sans l’accord écrit préalable du maître d’ouvrage.',
          notTrue('values.subcontractAllowed')
        )
      ]),
      article(2, 'Prix et modalités de paiement', [
        facts(moneyRow('Prix HT', 'values.price'), row('Type de prix', 'values.priceType')),
        text(
          'Le prix est global et forfaitaire : il couvre l’ensemble des prestations décrites, sauf modification acceptée par écrit.',
          is('values.priceType', PRICE_TYPES.fixed)
        ),
        text(
          'Le prix est calculé à partir des quantités réellement exécutées, valorisées au bordereau de prix annexé au contrat.',
          is('values.priceType', PRICE_TYPES.schedule)
        ),
        text(
          'Les prestations sont rémunérées en régie, sur la base du temps passé et des fournitures justifiées.',
          is('values.priceType', PRICE_TYPES.regie)
        ),
        text(
          'Une retenue de garantie de {{values.retentionPercent}} % est opérée sur chaque paiement et libérée à la levée des réserves éventuelles.',
          filled('values.retentionPercent')
        ),
        text(
          'Les sommes dues sont réglées sur présentation de factures conformes, dans les délais convenus entre les parties.'
        )
      ]),
      article(3, 'Délais et pénalités', [
        facts(dateRow('Début', 'values.startDate'), dateRow('Fin prévue', 'values.endDate')),
        text(
          'En cas de retard imputable au prestataire, une pénalité de {{values.penaltyPerDay | money}} FCFA par jour de retard est applicable, après mise en demeure restée sans effet.',
          filled('values.penaltyPerDay')
        ),
        text(
          'En l’absence de pénalité forfaitaire, tout retard imputable au prestataire ouvre droit à réparation dans les conditions du droit commun.',
          empty('values.penaltyPerDay')
        )
      ]),
      article(4, 'Sécurité du chantier', [
        text(
          'Le prestataire est responsable de la sécurité de son personnel et des tiers sur la zone de ses travaux. Il met en place les protections et signalisations nécessaires, impose le port des équipements de protection et se conforme aux consignes de sécurité du maître d’ouvrage.'
        )
      ]),
      article(5, 'Assurances', [
        text(
          'Avant tout démarrage, le prestataire remet au maître d’ouvrage une attestation d’assurance en cours de validité couvrant sa responsabilité civile et, le cas échéant, sa responsabilité décennale.',
          isTrue('values.insuranceProof')
        ),
        text(
          'Le prestataire déclare être couvert par les assurances requises pour son activité et en justifie sur simple demande.',
          notTrue('values.insuranceProof')
        )
      ]),
      article(6, 'Réception', [
        text(
          'À l’achèvement des prestations, une réception est organisée contradictoirement et fait l’objet d’un procès-verbal signé, avec ou sans réserves. Le prestataire lève les réserves dans le délai fixé au procès-verbal.'
        )
      ]),
      article(7, 'Garanties', [
        text(
          'Le prestataire garantit la conformité et la bonne exécution des prestations. Il reprend à ses frais tout défaut ou malfaçon signalé après la réception, dans les conditions de garantie légales et contractuelles applicables.'
        )
      ]),
      article(8, 'Résiliation', [
        text(
          'Le contrat peut être résilié par l’une des parties en cas de manquement grave de l’autre à ses obligations, après mise en demeure par écrit restée sans effet à l’issue d’un délai raisonnable. Les prestations déjà exécutées et conformes restent dues.'
        )
      ]),
      article(9, 'Litiges', [
        text(
          'Le contrat est régi par le droit applicable en Côte d’Ivoire, conformément à la réglementation en vigueur. Les parties recherchent d’abord une solution amiable ; à défaut, le litige est porté devant la juridiction compétente.'
        )
      ])
    ],
    signatures: [...clientSigner('Le maître d’ouvrage'), ...signer('Le prestataire', 'vendor', 'name')],
    closing: LEGAL_CLOSING
  }
});

const workOrder = define({
  key: 'work-order',
  label: 'Bon de travaux',
  description:
    'Bon autorisant et chiffrant des travaux sur un bien avant intervention : nature des travaux, corps d’état, montant HT et TVA, délais, imputation des frais et accord du propriétaire.',
  keywords: [
    'bon de travaux',
    'bon de commande travaux',
    'autorisation de travaux',
    'travaux',
    'prestataire',
    'réparation',
    'reparation',
    'chiffrage'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('vendor', 'Prestataire', true),
    entityStep('owner', 'Propriétaire qui autorise (facultatif)', false),
    formStep('Travaux', [
      field('select', 'natureTravaux', 'Nature des travaux', { required: true, options: NATURE_TRAVAUX }),
      field('select', 'lot', 'Corps d’état', { required: true, options: LOTS, allowOther: true }),
      field('textarea', 'description', 'Travaux à réaliser', { required: true }),
      field('money', 'amountHt', 'Montant HT', { required: true }),
      ...vatFields(),
      field('date', 'startDate', 'Début prévu'),
      field('date', 'endDate', 'Fin prévue'),
      field('select', 'responsable', 'Imputation des frais', { options: RESPONSABLES }),
      field('checkbox', 'ownerApproval', 'Accord du propriétaire obtenu')
    ])
  ],
  template: {
    title: 'Bon de travaux',
    subtitle: SUBTITLE,
    sections: [
      agencySection('Donneur d’ordre'),
      vendorSection('Prestataire'),
      personSection('Propriétaire', 'owner'),
      propertySection('Bien concerné'),
      section('Description des travaux', [
        facts(row('Nature des travaux', 'values.natureTravaux'), row('Corps d’état', 'values.lot')),
        text('{{values.description}}')
      ]),
      section('Montant et TVA', [facts(moneyRow('Montant HT', 'values.amountHt'), ...vatRows())]),
      section('Délais', [facts(dateRow('Début prévu', 'values.startDate'), dateRow('Fin prévue', 'values.endDate'))]),
      section(
        'Imputation des frais',
        [text('Les frais sont imputés à : {{values.responsable}}.')],
        filled('values.responsable')
      ),
      section('Autorisation du propriétaire', [
        text(
          'Le propriétaire a donné son accord pour la réalisation des travaux décrits ci-dessus.',
          isTrue('values.ownerApproval')
        ),
        text(
          'L’accord du propriétaire reste à obtenir avant le démarrage des travaux, notamment au-delà du plafond prévu par le mandat de gestion.',
          notTrue('values.ownerApproval')
        )
      ])
    ],
    signatures: [
      agencySigner('Le donneur d’ordre'),
      ...signer('Le propriétaire', 'owner', 'fullName'),
      ...signer('Le prestataire', 'vendor', 'name')
    ],
    closing: LEGAL_CLOSING
  }
});

const worksAcceptanceReport = define({
  key: 'works-acceptance-report',
  label: 'Procès-verbal de réception de travaux',
  description:
    'Procès-verbal constatant l’achèvement des travaux, avec ou sans réserves : décision de réception, réserves et délai de levée, retenue de garantie, remise des clés et documents, garantie de parfait achèvement.',
  keywords: [
    'procès-verbal de réception',
    'proces-verbal de reception',
    'pv de réception',
    'pv de reception',
    'réception de travaux',
    'reception de travaux',
    'réserves',
    'reserves',
    'achèvement',
    'achevement',
    'travaux'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('vendor', 'Entreprise', true),
    entityStep('owner', 'Maître d’ouvrage (facultatif)', false),
    entityStep('syndicate', 'Copropriété (maître d’ouvrage)', false),
    formStep('Réception', [
      field('date', 'receptionDate', 'Date de réception', { required: true, prefill: 'today' }),
      field('select', 'decision', 'Décision', { required: true, options: options(Object.values(DECISIONS)) }),
      field('textarea', 'reserves', 'Liste des réserves (localisation, description)', {
        showIf: { field: 'decision', equals: DECISIONS.reserves }
      }),
      field('date', 'reservesDeadline', 'Délai de levée des réserves', {
        showIf: { field: 'decision', equals: DECISIONS.reserves }
      }),
      field('money', 'retention', 'Retenue de garantie'),
      field('checkbox', 'keysHanded', 'Clés remises'),
      field('checkbox', 'docsHanded', 'Dossier des ouvrages exécutés remis'),
      field('number', 'warrantyMonths', 'Garantie de parfait achèvement (mois)', { default: 12 }),
      field('textarea', 'observations', 'Observations')
    ])
  ],
  template: {
    title: 'Procès-verbal de réception de travaux',
    subtitle: SUBTITLE,
    sections: [
      section('Parties et marché', [facts(dateRow('Date de la réception', 'values.receptionDate'))]),
      personSection('Maître d’ouvrage', 'owner'),
      agencySection('Maître d’ouvrage (représenté par l’agence)', empty('owner.id')),
      vendorSection('Entreprise'),
      propertySection('Ouvrage ou bien concerné'),
      section('Constat d’achèvement', [
        text(
          'Les soussignés se sont réunis sur place le {{values.receptionDate | date}} afin de constater l’état d’achèvement des travaux exécutés par l’entreprise et d’en prononcer la réception.'
        )
      ]),
      section('Décision de réception', [
        facts(row('Décision', 'values.decision')),
        text('Les travaux sont reçus sans réserve.', is('values.decision', DECISIONS.clean)),
        text(
          'Les travaux sont reçus avec les réserves listées ci-après, que l’entreprise s’engage à lever dans le délai indiqué.',
          is('values.decision', DECISIONS.reserves)
        ),
        text(
          'La réception est refusée pour les motifs exposés dans les observations ci-après ; l’entreprise doit y remédier avant toute nouvelle réception.',
          is('values.decision', DECISIONS.refused)
        ),
        text(
          'La réception est reportée à une date ultérieure, selon les observations ci-après.',
          is('values.decision', DECISIONS.postponed)
        )
      ]),
      section(
        'Réserves et délais',
        [
          text('{{values.reserves}}', filled('values.reserves')),
          text(
            'Les réserves devront être levées au plus tard le {{values.reservesDeadline | date}}.',
            filled('values.reservesDeadline')
          )
        ],
        is('values.decision', DECISIONS.reserves)
      ),
      section(
        'Retenue de garantie',
        [
          text(
            'Une retenue de garantie de {{values.retention | money}} FCFA est conservée jusqu’à la levée des réserves et l’expiration de la garantie de parfait achèvement.'
          )
        ],
        filled('values.retention')
      ),
      section('Remise des clés et documents', [
        facts(
          yesNoRow('Clés remises', 'values.keysHanded'),
          yesNoRow('Dossier des ouvrages exécutés remis', 'values.docsHanded')
        )
      ]),
      section(
        'Garanties',
        [
          text(
            'L’entreprise reste tenue d’une garantie de parfait achèvement de {{values.warrantyMonths}} mois à compter de la réception, sans préjudice des autres garanties applicables à son activité.'
          )
        ],
        filled('values.warrantyMonths')
      ),
      section('Observations', [text('{{values.observations}}')], filled('values.observations'))
    ],
    signatures: [
      ...signer('L’entreprise', 'vendor', 'name'),
      ...clientSigner('Le maître d’ouvrage'),
      agencySigner('Pour l’agence')
    ],
    closing: LEGAL_CLOSING
  }
});

// ---------------------------------------------------------------------------
// P2
// ---------------------------------------------------------------------------

const accessAuthorization = define({
  key: 'access-authorization',
  label: 'Autorisation d’accès au logement',
  description:
    'Autorisation donnée par l’occupant à une personne ou à une entreprise d’entrer dans son logement : motif, période, plage horaire, conditions, clés confiées et signature de l’occupant.',
  keywords: [
    'autorisation d’accès',
    'autorisation d acces',
    'accès au logement',
    'acces au logement',
    'visite',
    'occupant',
    'clés',
    'cles',
    'intervention',
    'locataire'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Logement', true),
    entityStep('contact', 'Occupant qui autorise', true),
    entityStep('vendor', 'Intervenant autorisé (facultatif)', false),
    formStep('Autorisation', [
      field('select', 'motif', 'Motif', { required: true, options: MOTIFS_ACCES, allowOther: true }),
      field('date', 'startDate', 'Du', { required: true }),
      field('date', 'endDate', 'Au'),
      field('text', 'timeSlot', 'Plage horaire', { placeholder: 'Ex. de 8 h à 17 h' }),
      field('checkbox', 'absentOccupant', 'Occupant absent lors de la visite'),
      field('checkbox', 'keysLeft', 'Clés confiées'),
      field('textarea', 'conditions', 'Conditions (pièces concernées, accompagnement)')
    ])
  ],
  template: {
    title: 'Autorisation d’accès au logement',
    subtitle: SUBTITLE,
    sections: [
      personSection('L’occupant', 'contact'),
      propertySection('Logement concerné'),
      section('Identité de la personne autorisée', [
        text(
          'L’occupant autorise l’entreprise ou l’intervenant ci-dessous à pénétrer dans le logement :',
          filled('vendor.id')
        ),
        text(
          'L’occupant autorise l’agence {{agency.name | default:gestionnaire}}, ses représentants et les intervenants qu’elle mandate à pénétrer dans le logement.',
          empty('vendor.id')
        )
      ]),
      vendorSection('Intervenant autorisé'),
      section('Motif', [text('Motif de l’accès : {{values.motif}}.')]),
      section('Période', [
        text(
          'L’accès est autorisé du {{values.startDate | date}} au {{values.endDate | date}}.',
          filled('values.endDate')
        ),
        text('L’accès est autorisé le {{values.startDate | date}}.', empty('values.endDate')),
        text('Plage horaire : {{values.timeSlot}}.', filled('values.timeSlot'))
      ]),
      section('Conditions', [
        text('{{values.conditions}}', filled('values.conditions')),
        text(
          'L’occupant sera absent lors de la visite ; l’accès se fera hors de sa présence.',
          isTrue('values.absentOccupant')
        ),
        text(
          'L’intervenant s’engage à respecter les lieux et les biens de l’occupant et à laisser le logement fermé à clé à son départ.'
        )
      ]),
      section('Clés', [
        text(
          'Des clés du logement sont confiées pour la durée de l’autorisation et seront restituées à l’occupant à son issue.',
          isTrue('values.keysLeft')
        ),
        text('Aucune clé n’est confiée : l’occupant ouvre ou fait ouvrir le logement.', notTrue('values.keysLeft'))
      ])
    ],
    signatures: [...signer('L’occupant', 'contact', 'fullName'), agencySigner('Pour l’agence')],
    closing: LEGAL_CLOSING
  }
});

const deliveryNote = define({
  key: 'delivery-note',
  label: 'Bon de livraison',
  description:
    'Bon attestant la livraison et la réception de fournitures ou de matériel : commande liée, articles livrés, conformité, anomalies constatées et signatures du livreur et du réceptionnaire.',
  keywords: [
    'bon de livraison',
    'livraison',
    'réception de matériel',
    'reception de materiel',
    'fournitures',
    'fournisseur',
    'matériel',
    'materiel',
    'stock'
  ],
  permission: 'STOCK_RECEIVE',
  steps: [
    entityStep('vendor', 'Fournisseur', true),
    entityStep('property', 'Site de livraison (facultatif)', false),
    formStep('Livraison', [
      field('text', 'poRef', 'Référence de la commande'),
      field('date', 'deliveryDate', 'Date de livraison', { required: true, prefill: 'today' }),
      field('textarea', 'items', 'Articles livrés (quantité, état)', { required: true }),
      field('checkbox', 'conforme', 'Livraison conforme à la commande', { default: true }),
      field('textarea', 'anomalies', 'Anomalies constatées', { showIf: { field: 'conforme', equals: false } }),
      field('text', 'receivedBy', 'Réceptionnaire', { required: true, prefill: 'actor.fullName' })
    ])
  ],
  template: {
    title: 'Bon de livraison',
    subtitle: 'N° {{number}} — {{values.deliveryDate | date}}',
    sections: [
      section('Commande liée', [
        facts(row('Référence de la commande', 'values.poRef'), dateRow('Date de livraison', 'values.deliveryDate'))
      ]),
      vendorSection('Fournisseur'),
      propertySection('Site de livraison'),
      section('Articles livrés', [text('{{values.items}}')]),
      section('Conformité', [
        facts(yesNoRow('Livraison conforme à la commande', 'values.conforme')),
        text('La livraison a été contrôlée et déclarée conforme à la commande.', isTrue('values.conforme'))
      ]),
      section('Anomalies constatées', [text('{{values.anomalies}}')], filled('values.anomalies')),
      section('Réceptionnaire', [facts(row('Nom', 'values.receivedBy'))])
    ],
    signatures: [
      ...signer('Le livreur', 'vendor', 'name'),
      { role: 'Le réceptionnaire', name: '{{values.receivedBy}}' }
    ],
    closing: SIMPLE_CLOSING
  }
});

const progressInvoice = define({
  key: 'progress-invoice',
  label: 'Facture-situation d’avancement',
  description:
    'Situation de travaux facturant l’avancement cumulé d’un chantier : références du marché, montant cumulé, situations précédentes, retenue de garantie, TVA et net à payer.',
  keywords: [
    'situation de travaux',
    'facture situation',
    'facture d’avancement',
    'facture d avancement',
    'avancement',
    'chantier',
    'décompte',
    'decompte',
    'entreprise'
  ],
  permission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    entityStep('vendor', 'Entreprise', true),
    entityStep('property', 'Chantier', true),
    formStep('Situation', [
      field('number', 'situationNumber', 'Numéro de situation', { required: true }),
      field('date', 'periodEnd', 'Arrêtée au', { required: true, prefill: 'today' }),
      field('number', 'progressPercent', 'Avancement cumulé (%)', { required: true }),
      field('money', 'cumulativeHt', 'Montant cumulé HT', { required: true }),
      field('money', 'previousHt', 'Situations précédentes HT', { required: true }),
      field('money', 'currentHt', 'Montant de la situation HT', {
        helpText: 'Montant cumulé moins situations précédentes.'
      }),
      field('number', 'retentionPercent', 'Retenue de garantie (%)'),
      ...vatFields(),
      field('money', 'netToPay', 'Net à payer TTC', { helpText: 'À saisir si vous souhaitez le faire figurer.' }),
      field('textarea', 'details', 'Détail des postes réalisés')
    ])
  ],
  template: {
    title: 'Facture-situation d’avancement n° {{values.situationNumber}}',
    subtitle: SUBTITLE,
    sections: [
      vendorSection('Entreprise'),
      agencySection('Maître d’ouvrage ou mandataire'),
      propertySection('Chantier'),
      section('Références du marché', [
        facts(row('Numéro de situation', 'values.situationNumber'), dateRow('Situation arrêtée au', 'values.periodEnd'))
      ]),
      section('Avancement par poste', [
        facts(percentRow('Avancement cumulé', 'values.progressPercent')),
        text('{{values.details}}', filled('values.details'))
      ]),
      section('Cumul et situations précédentes', [
        facts(
          moneyRow('Montant cumulé HT', 'values.cumulativeHt'),
          moneyRow('Situations précédentes HT', 'values.previousHt'),
          moneyRow('Montant de la présente situation HT', 'values.currentHt')
        )
      ]),
      section(
        'Retenue de garantie',
        [facts(percentRow('Taux de retenue de garantie', 'values.retentionPercent'))],
        filled('values.retentionPercent')
      ),
      section('TVA', [facts(...vatRows())]),
      section('Net à payer', [facts(moneyRow('Net à payer TTC', 'values.netToPay'))], filled('values.netToPay')),
      section('Visa du maître d’œuvre', [text('Situation vérifiée et visée pour paiement.')])
    ],
    signatures: [
      ...signer('L’entreprise', 'vendor', 'name'),
      { role: 'Visa du maître d’œuvre' },
      agencySigner('Pour l’agence')
    ],
    closing: SIMPLE_CLOSING
  }
});

const purchaseOrderVendor = define({
  key: 'purchase-order-vendor',
  label: 'Bon de commande fournisseur',
  description:
    'Commande de fournitures ou de matériel auprès d’un fournisseur : articles et prix, livraison, mode et conditions de paiement, garantie et retours.',
  keywords: [
    'bon de commande',
    'commande fournisseur',
    'fournisseur',
    'fournitures',
    'matériel',
    'materiel',
    'achat',
    'livraison',
    'approvisionnement'
  ],
  permission: 'STOCK_RECEIVE',
  steps: [
    entityStep('vendor', 'Fournisseur', true),
    entityStep('property', 'Bien ou chantier de destination (facultatif)', false),
    formStep('Commande', [
      field('text', 'poNumber', 'Numéro de commande'),
      field('textarea', 'items', 'Articles commandés (désignation, quantité, prix unitaire)', { required: true }),
      field('money', 'totalHt', 'Total HT', { required: true }),
      ...vatFields(),
      field('date', 'deliveryDate', 'Date de livraison souhaitée', { required: true }),
      field('text', 'deliveryPlace', 'Lieu de livraison'),
      field('select', 'paymentMode', 'Mode de paiement', { options: PAYMENT_MODES }),
      field('text', 'paymentTerms', 'Conditions de paiement (ex. 30 jours)')
    ])
  ],
  template: {
    title: 'Bon de commande fournisseur',
    subtitle: 'N° {{number}}',
    sections: [
      agencySection('Acheteur'),
      vendorSection('Fournisseur'),
      propertySection('Bien ou chantier de destination'),
      section('Références', [facts(row('Numéro de commande', 'values.poNumber'))], filled('values.poNumber')),
      section('Articles et prix', [
        text('{{values.items}}'),
        facts(moneyRow('Total HT', 'values.totalHt'), ...vatRows())
      ]),
      section('Livraison', [
        facts(
          dateRow('Date de livraison souhaitée', 'values.deliveryDate'),
          row('Lieu de livraison', 'values.deliveryPlace')
        )
      ]),
      section('Conditions de paiement', [
        facts(row('Mode de paiement', 'values.paymentMode'), row('Conditions', 'values.paymentTerms'))
      ]),
      section('Garantie et retours', [
        text(
          'Le fournisseur garantit la conformité des articles livrés. Tout article non conforme, endommagé ou manquant peut être refusé ou retourné à ses frais et remplacé dans les meilleurs délais.'
        )
      ])
    ],
    signatures: [agencySigner('L’acheteur'), ...signer('Le fournisseur', 'vendor', 'name')],
    closing: LEGAL_CLOSING
  }
});

const quoteComparison = define({
  key: 'quote-comparison',
  label: 'Comparatif de devis',
  description:
    'Tableau d’analyse comparant plusieurs devis, avec critères, offre recommandée et motifs, à soumettre à la décision du propriétaire. Document interne d’aide à la décision.',
  keywords: [
    'comparatif de devis',
    'comparaison de devis',
    'analyse des offres',
    'recommandation',
    'consultation',
    'devis',
    'prestataire',
    'offres'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('vendor', 'Prestataire retenu ou pressenti', true),
    entityStep('owner', 'Destinataire de la recommandation (facultatif)', false),
    formStep('Comparatif', [
      field('textarea', 'objet', 'Objet de la consultation', { required: true }),
      field('textarea', 'offers', 'Offres reçues (prestataire, montant HT, délai, garantie)', {
        required: true,
        placeholder: 'Une offre par ligne : prestataire, montant HT, délai, garantie'
      }),
      field('multiselect', 'criteres', 'Critères d’analyse', { required: true, options: CRITERES, allowOther: true }),
      field('text', 'retenu', 'Offre recommandée', { required: true }),
      field('textarea', 'justification', 'Motifs de la recommandation', { required: true }),
      field('money', 'economie', 'Écart avec l’offre la plus chère')
    ])
  ],
  template: {
    title: 'Comparatif de devis',
    subtitle: SUBTITLE,
    sections: [
      propertySection('Bien concerné'),
      section('Objet', [text('{{values.objet}}')]),
      section('Tableau des offres', [text('{{values.offers}}')]),
      section('Critères d’analyse', [
        text('Les offres ont été analysées selon les critères suivants : {{values.criteres | list}}.')
      ]),
      section('Analyse et recommandation', [
        facts(
          row('Offre recommandée', 'values.retenu'),
          row('Prestataire pressenti', 'vendor.name'),
          moneyRow('Écart avec l’offre la plus chère', 'values.economie')
        ),
        text('{{values.justification}}')
      ]),
      section('Décision du propriétaire', [blankTable(['Décision (accepté / refusé)', 'Date', 'Observations'], 1)])
    ],
    signatures: [agencySigner('L’agence'), ...signer('Le propriétaire', 'owner', 'fullName')],
    closing: 'Document interne d’aide à la décision, sans valeur contractuelle. Établi le {{today | date}}.'
  }
});

const siteAgreement = define({
  key: 'site-agreement',
  label: 'Convention de chantier',
  description:
    'Convention fixant les règles de vie et de sécurité d’un chantier dans un immeuble occupé : périmètre, horaires, accès et stockage, nuisances, sécurité, assurances, responsabilités et sanctions.',
  keywords: [
    'convention de chantier',
    'protocole de chantier',
    'règles de chantier',
    'regles de chantier',
    'chantier',
    'immeuble occupé',
    'immeuble occupe',
    'nuisances',
    'sécurité',
    'securite',
    'entreprise'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('vendor', 'Entreprise', true),
    entityStep('property', 'Bien ou immeuble', true),
    entityStep('syndicate', 'Copropriété (facultatif)', false),
    formStep('Chantier', [
      field('date', 'startDate', 'Début du chantier', { required: true }),
      field('date', 'endDate', 'Fin prévue'),
      field('text', 'workHours', 'Horaires autorisés', { default: '8 h - 17 h, jours ouvrables' }),
      field('textarea', 'accessRules', 'Accès, stockage, ascenseur, parkings'),
      field('textarea', 'noiseRules', 'Nuisances, poussières, propreté'),
      field('textarea', 'safetyRules', 'Sécurité et équipements de protection'),
      field('text', 'siteContact', 'Responsable de chantier', { required: true }),
      field('phone', 'siteContactPhone', 'Téléphone du responsable')
    ])
  ],
  template: {
    title: 'Convention de chantier',
    subtitle: SUBTITLE,
    sections: [
      agencySection('Le maître d’ouvrage ou son mandataire'),
      syndicateSection('Copropriété'),
      vendorSection('L’entreprise'),
      article(1, 'Parties', [
        text(
          'La présente convention lie le maître d’ouvrage ou son mandataire et l’entreprise désignée ci-dessus pour la durée du chantier.'
        )
      ]),
      article(2, 'Périmètre du chantier', [
        text(
          'Le chantier se déroule dans l’immeuble ou le bien décrit ci-dessus, du {{values.startDate | date}} au {{values.endDate | date}}.',
          filled('values.endDate')
        ),
        text('Le chantier démarre le {{values.startDate | date}}.', empty('values.endDate')),
        text(
          'Les travaux sont limités aux zones convenues ; l’entreprise ne pénètre pas dans les autres parties de l’immeuble sans autorisation.'
        )
      ]),
      article(3, 'Horaires', [
        text(
          'Les travaux bruyants sont exécutés pendant les horaires suivants : {{values.workHours | default:horaires convenus avec le maître d’ouvrage}}.'
        )
      ]),
      article(4, 'Accès et stockage', [
        text('{{values.accessRules}}', filled('values.accessRules')),
        text(
          'Les matériaux et le matériel sont stockés aux seuls emplacements autorisés, sans gêner la circulation ni les issues de secours.'
        )
      ]),
      article(5, 'Nuisances', [
        text('{{values.noiseRules}}', filled('values.noiseRules')),
        text(
          'L’entreprise limite le bruit, les poussières et les déchets, protège les parties communes et les nettoie chaque jour.'
        )
      ]),
      article(6, 'Sécurité', [
        text('{{values.safetyRules}}', filled('values.safetyRules')),
        text(
          'Le personnel porte les équipements de protection adaptés ; la zone de travaux est balisée et interdite au public.'
        )
      ]),
      article(7, 'Assurances', [
        text(
          'L’entreprise justifie d’une assurance de responsabilité civile en cours de validité couvrant les dommages causés aux occupants, à l’immeuble et aux tiers.'
        )
      ]),
      article(8, 'Responsabilités', [
        text(
          'L’entreprise répond des dommages causés par son personnel ou ses sous-traitants. Son responsable de chantier est : {{values.siteContact}}.'
        ),
        text('Téléphone : {{values.siteContactPhone}}.', filled('values.siteContactPhone'))
      ]),
      article(9, 'Sanctions', [
        text(
          'Le non-respect de la présente convention peut entraîner, après mise en demeure, la suspension du chantier ou la mise à la charge de l’entreprise des frais de remise en état, sans préjudice des autres recours.'
        )
      ])
    ],
    signatures: [agencySigner('Le maître d’ouvrage'), ...signer('L’entreprise', 'vendor', 'name')],
    closing: LEGAL_CLOSING
  }
});

const technicalVisitSheet = define({
  key: 'technical-visit-sheet',
  label: 'Fiche de visite technique',
  description:
    'Grille d’inspection technique d’un bien ou d’un immeuble, par poste : état général, désordres relevés, observations, travaux recommandés, priorité et budget estimé.',
  keywords: [
    'visite technique',
    'fiche de visite',
    'inspection',
    'diagnostic',
    'état général',
    'etat general',
    'désordres',
    'desordres',
    'travaux recommandés',
    'bâtiment',
    'batiment'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien visité', true),
    entityStep('user', 'Visiteur (facultatif)', false),
    formStep('Visite', [
      field('date', 'visitDate', 'Date de visite', { required: true, prefill: 'today' }),
      field('multiselect', 'postes', 'Postes inspectés', { required: true, options: LOTS, allowOther: true }),
      field('multiselect', 'desordres', 'Désordres relevés', { options: PANNES, allowOther: true }),
      field('select', 'etatGeneral', 'État général', { required: true, options: GENERAL_STATES }),
      field('textarea', 'observations', 'Observations par poste'),
      field('textarea', 'recommandations', 'Travaux recommandés'),
      field('select', 'urgency', 'Priorité des travaux', { options: URGENCY }),
      field('money', 'budgetEstime', 'Budget estimé')
    ])
  ],
  template: {
    title: 'Fiche de visite technique',
    subtitle: SUBTITLE,
    sections: [
      section('Identification', [
        facts(dateRow('Date de visite', 'values.visitDate'), row('Visiteur', 'user.fullName'))
      ]),
      propertySection('Bien visité'),
      section('Grille par poste', [
        text('Postes inspectés : {{values.postes | list}}.'),
        facts(row('État général', 'values.etatGeneral')),
        text('{{values.observations}}', filled('values.observations')),
        blankTable(['Poste', 'État (bon, moyen, mauvais)', 'Observations'], 4)
      ]),
      section('Désordres', [text('Désordres relevés : {{values.desordres | list}}.')], filled('values.desordres')),
      section('Photos', [text('Les photographies prises lors de la visite sont à joindre à la présente fiche.')]),
      section('Recommandations', [
        text('{{values.recommandations}}', filled('values.recommandations')),
        facts(row('Priorité des travaux', 'values.urgency'))
      ]),
      section('Budget', [facts(moneyRow('Budget estimé', 'values.budgetEstime'))], filled('values.budgetEstime'))
    ],
    signatures: [...signer('Le visiteur', 'user', 'fullName'), agencySigner('Pour l’agence')],
    closing: SIMPLE_CLOSING
  }
});

const worksCompletionCertificate = define({
  key: 'works-completion-certificate',
  label: 'Attestation de fin de travaux',
  description:
    'Attestation de l’entreprise ou du maître d’œuvre confirmant l’achèvement des travaux : travaux exécutés, conformité aux plans et au permis, référence du permis et signature du professionnel.',
  keywords: [
    'attestation de fin de travaux',
    'fin de travaux',
    'achèvement',
    'achevement',
    'conformité',
    'conformite',
    'permis de construire',
    'maître d’œuvre',
    'maitre d oeuvre'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('vendor', 'Entreprise ou maître d’œuvre', true),
    entityStep('owner', 'Maître d’ouvrage (facultatif)', false),
    formStep('Attestation', [
      field('date', 'completionDate', 'Date d’achèvement', { required: true, prefill: 'today' }),
      field('textarea', 'works', 'Travaux exécutés', { required: true }),
      field('select', 'lot', 'Corps d’état', { options: LOTS, allowOther: true }),
      field('checkbox', 'conformPlans', 'Conformes aux plans et au permis'),
      field('text', 'permitRef', 'Référence du permis de construire', {
        showIf: { field: 'conformPlans', equals: true }
      }),
      field('text', 'controlOffice', 'Bureau de contrôle ou ingénieur-conseil')
    ])
  ],
  template: {
    title: 'Attestation de fin de travaux',
    subtitle: SUBTITLE,
    sections: [
      section('Identification du chantier', [
        facts(dateRow('Date d’achèvement', 'values.completionDate'), row('Corps d’état', 'values.lot'))
      ]),
      propertySection('Ouvrage ou bien concerné'),
      vendorSection('Le professionnel attestant'),
      personSection('Maître d’ouvrage', 'owner'),
      section('Travaux achevés', [
        text(
          'Le professionnel soussigné atteste que les travaux décrits ci-après ont été achevés le {{values.completionDate | date}} :'
        ),
        text('{{values.works}}')
      ]),
      section('Conformité', [
        text(
          'Les travaux ont été réalisés conformément aux plans et au permis de construire applicables.',
          isTrue('values.conformPlans')
        ),
        text(
          'Aucune conformité aux plans et au permis n’est attestée par le présent document.',
          notTrue('values.conformPlans')
        )
      ]),
      section('Références du permis', [
        facts(
          row('Permis de construire', 'values.permitRef'),
          row('Bureau de contrôle ou ingénieur-conseil', 'values.controlOffice')
        )
      ]),
      section('Portée de l’attestation', [
        text(
          'La présente attestation est établie à titre privé ; elle ne remplace pas le certificat de conformité délivré, le cas échéant, par l’autorité administrative compétente.'
        )
      ])
    ],
    signatures: signer('Le professionnel', 'vendor', 'name'),
    closing: LEGAL_CLOSING
  }
});

const worksSchedule = define({
  key: 'works-schedule',
  label: 'Planning de travaux',
  description:
    'Calendrier des phases de travaux avec responsables, jalons et contraintes (saison des pluies, accès, coupures), pour un bien libre ou occupé.',
  keywords: [
    'planning de travaux',
    'calendrier',
    'phasage',
    'jalons',
    'chantier',
    'planification',
    'travaux',
    'échéancier',
    'echeancier'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien ou chantier', true),
    entityStep('vendor', 'Entreprise principale (facultatif)', false),
    formStep('Planning', [
      field('date', 'startDate', 'Début', { required: true }),
      field('date', 'endDate', 'Fin prévue', { required: true }),
      field('textarea', 'phases', 'Phases (intitulé, début, fin, intervenant)', {
        required: true,
        placeholder: 'Une phase par ligne : intitulé, début, fin, intervenant'
      }),
      field('multiselect', 'lots', 'Corps d’état concernés', { options: LOTS, allowOther: true }),
      field('textarea', 'milestones', 'Jalons et points de contrôle'),
      field('checkbox', 'occupied', 'Bien occupé pendant les travaux'),
      field('textarea', 'constraints', 'Contraintes (saison des pluies, accès, coupures)')
    ])
  ],
  template: {
    title: 'Planning de travaux',
    subtitle: SUBTITLE,
    sections: [
      propertySection('Bien ou chantier'),
      section('Période', [
        facts(
          dateRow('Début', 'values.startDate'),
          dateRow('Fin prévue', 'values.endDate'),
          row('Corps d’état concernés', 'values.lots', 'list'),
          yesNoRow('Bien occupé pendant les travaux', 'values.occupied')
        )
      ]),
      section('Phases', [text('{{values.phases}}'), blankTable(['Phase', 'Début', 'Fin', 'Intervenant'], 3)]),
      vendorSection('Responsables (entreprise principale)'),
      section('Jalons et points de contrôle', [text('{{values.milestones}}')], filled('values.milestones')),
      section(
        'Contraintes',
        [
          text('{{values.constraints}}', filled('values.constraints')),
          text(
            'Le bien étant occupé pendant les travaux, les occupants sont informés à l’avance des interventions les concernant.',
            isTrue('values.occupied')
          )
        ],
        { any: [filled('values.constraints'), isTrue('values.occupied')] }
      ),
      section('Validation', [
        text(
          'Le présent planning est validé par les signataires ; toute modification fait l’objet d’une mise à jour datée.'
        )
      ])
    ],
    signatures: [agencySigner('Pour l’agence'), ...signer('L’entreprise', 'vendor', 'name')],
    closing: SIMPLE_CLOSING
  }
});

const worksStatement = define({
  key: 'works-statement',
  label: 'Décompte de travaux',
  description:
    'Décompte récapitulant les travaux exécutés, les travaux supplémentaires, les moins-values, les acomptes versés, la retenue de garantie, les pénalités et le solde à payer.',
  keywords: [
    'décompte de travaux',
    'decompte de travaux',
    'décompte',
    'decompte',
    'solde',
    'acomptes',
    'retenue de garantie',
    'marché',
    'marche',
    'entreprise'
  ],
  permission: 'FINANCE_DOCUMENTS_CREATE',
  steps: [
    entityStep('vendor', 'Entreprise', true),
    entityStep('property', 'Bien', true),
    entityStep('owner', 'Maître d’ouvrage (facultatif)', false),
    entityStep('syndicate', 'Copropriété (maître d’ouvrage)', false),
    formStep('Décompte', [
      field('text', 'marketRef', 'Référence du marché', { required: true }),
      field('money', 'marketAmount', 'Montant du marché HT', { required: true }),
      field('money', 'additionalWork', 'Travaux supplémentaires HT'),
      field('money', 'deductions', 'Moins-values HT'),
      field('money', 'depositsPaid', 'Acomptes déjà versés', { required: true }),
      field('number', 'retentionPercent', 'Retenue de garantie (%)'),
      field('money', 'penalties', 'Pénalités de retard'),
      ...vatFields(),
      field('money', 'balanceDue', 'Solde à payer', {
        helpText: 'À saisir si vous souhaitez le faire figurer sur le décompte.'
      }),
      field('date', 'statementDate', 'Date du décompte', { required: true, prefill: 'today' })
    ])
  ],
  template: {
    title: 'Décompte de travaux',
    subtitle: SUBTITLE,
    sections: [
      vendorSection('Entreprise'),
      personSection('Maître d’ouvrage', 'owner'),
      propertySection('Bien concerné'),
      section('Marché', [
        facts(
          row('Référence du marché', 'values.marketRef'),
          moneyRow('Montant du marché HT', 'values.marketAmount'),
          dateRow('Date du décompte', 'values.statementDate')
        )
      ]),
      section(
        'Travaux supplémentaires et moins-values',
        [
          facts(
            moneyRow('Travaux supplémentaires HT', 'values.additionalWork'),
            moneyRow('Moins-values HT', 'values.deductions')
          )
        ],
        { any: [filled('values.additionalWork'), filled('values.deductions')] }
      ),
      section('Acomptes', [facts(moneyRow('Acomptes déjà versés', 'values.depositsPaid'))]),
      section(
        'Retenue de garantie',
        [facts(percentRow('Taux de retenue de garantie', 'values.retentionPercent'))],
        filled('values.retentionPercent')
      ),
      section('Pénalités', [facts(moneyRow('Pénalités de retard', 'values.penalties'))], filled('values.penalties')),
      section('TVA', [facts(...vatRows())]),
      section('Solde à payer', [facts(moneyRow('Solde à payer', 'values.balanceDue'))], filled('values.balanceDue'))
    ],
    signatures: [...signer('L’entreprise', 'vendor', 'name'), ...clientSigner('Le maître d’ouvrage')],
    closing: LEGAL_CLOSING
  }
});

// ---------------------------------------------------------------------------
// P3
// ---------------------------------------------------------------------------

const keyHandoverAfterWorks = define({
  key: 'key-handover-after-works',
  label: 'Réception des clés après travaux',
  description:
    'Procès-verbal de restitution des clés et du logement à la fin des travaux : clés et accès remis, état du bien, documents remis et observations.',
  keywords: [
    'remise des clés',
    'remise des cles',
    'restitution des clés',
    'restitution des cles',
    'clés',
    'cles',
    'fin de travaux',
    'travaux',
    'badges'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Bien', true),
    entityStep('vendor', 'Entreprise qui restitue (facultatif)', false),
    entityStep('owner', 'Destinataire des clés (facultatif)', false),
    entityStep('syndicate', 'Copropriété (maître d’ouvrage)', false),
    formStep('Remise', [
      field('date', 'handoverDate', 'Date de remise', { required: true, prefill: 'today' }),
      field('number', 'keysCount', 'Nombre de clés remises', { required: true }),
      field('textarea', 'keysDetail', 'Détail (portes, portail, boîte aux lettres, badges)'),
      field('checkbox', 'cleanBuilding', 'Chantier nettoyé, déchets évacués'),
      field('checkbox', 'docsHanded', 'Notices, garanties et plans remis'),
      field('textarea', 'observations', 'Observations')
    ])
  ],
  template: {
    title: 'Réception des clés après travaux',
    subtitle: SUBTITLE,
    sections: [
      vendorSection('Entreprise qui restitue'),
      personSection('Destinataire des clés', 'owner'),
      agencySection('Agence destinataire', empty('owner.id')),
      propertySection('Bien concerné'),
      section('Clés et accès remis', [
        facts(dateRow('Date de remise', 'values.handoverDate'), row('Nombre de clés remises', 'values.keysCount')),
        text('{{values.keysDetail}}', filled('values.keysDetail'))
      ]),
      section('État du bien', [facts(yesNoRow('Chantier nettoyé, déchets évacués', 'values.cleanBuilding'))]),
      section('Documents remis', [facts(yesNoRow('Notices, garanties et plans remis', 'values.docsHanded'))]),
      section('Observations', [text('{{values.observations}}')], filled('values.observations'))
    ],
    signatures: [...signer('L’entreprise', 'vendor', 'name'), ...clientSigner('Le destinataire des clés')],
    closing: SIMPLE_CLOSING
  }
});

const siteJournal = define({
  key: 'site-journal',
  label: 'Journal de chantier',
  description:
    'Registre chronologique des événements du chantier : date, météo, effectifs, travaux réalisés, incidents, visites, décisions et instructions.',
  keywords: [
    'journal de chantier',
    'registre de chantier',
    'suivi de chantier',
    'chantier',
    'météo',
    'meteo',
    'effectif',
    'avancement',
    'incidents'
  ],
  permission: 'MAINTENANCE_ADMIN',
  steps: [
    entityStep('property', 'Chantier', true),
    entityStep('vendor', 'Entreprise (facultatif)', false),
    formStep('Journal', [
      field('date', 'entryDate', 'Date', { required: true, prefill: 'today' }),
      field('select', 'meteo', 'Météo', { options: WEATHER }),
      field('number', 'workers', 'Effectif présent'),
      field('textarea', 'progress', 'Travaux réalisés', { required: true }),
      field('textarea', 'incidents', 'Incidents, retards, accidents'),
      field('textarea', 'visitors', 'Visites (maître d’œuvre, bureau de contrôle)'),
      field('textarea', 'decisions', 'Décisions et instructions')
    ])
  ],
  template: {
    title: 'Journal de chantier',
    subtitle: SUBTITLE,
    sections: [
      propertySection('Chantier'),
      vendorSection('Entreprise'),
      section('Date et météo', [facts(dateRow('Date', 'values.entryDate'), row('Météo', 'values.meteo'))]),
      section('Effectifs', [facts(row('Effectif présent', 'values.workers'))], filled('values.workers')),
      section('Avancement', [text('{{values.progress}}')]),
      section('Incidents', [text('{{values.incidents}}')], filled('values.incidents')),
      section('Visites', [text('{{values.visitors}}')], filled('values.visitors')),
      section('Instructions', [text('{{values.decisions}}')], filled('values.decisions'))
    ],
    signatures: [...signer('Visa de l’entreprise', 'vendor', 'name'), agencySigner('Visa du maître d’ouvrage')],
    closing: SIMPLE_CLOSING
  }
});

export const travauxDefinitions: DocumentDefinition[] = [
  breakdownReport,
  interventionReport,
  interventionSheet,
  maintenanceContract,
  occupantNotice,
  quote,
  quoteAcceptance,
  quoteRequest,
  reservesLifting,
  serviceOrder,
  subcontractorContract,
  workOrder,
  worksAcceptanceReport,
  accessAuthorization,
  deliveryNote,
  progressInvoice,
  purchaseOrderVendor,
  quoteComparison,
  siteAgreement,
  technicalVisitSheet,
  worksCompletionCertificate,
  worksSchedule,
  worksStatement,
  keyHandoverAfterWorks,
  siteJournal
];
