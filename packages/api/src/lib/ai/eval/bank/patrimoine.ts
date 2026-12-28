import { HELD_PROPERTY_FILTER } from '../../../patrimoine/held-property';
import type { EvalParam, EvalQuestion } from '../types';

/** Patrimoine : détention, assurances, baux de terrain, profils fiscaux, carnet d'entretien. */
const MODULE = 'patrimoine' as const;
const permission = 'PROPERTIES_VIEW';
const financePermission = 'FINANCE_ACCOUNTS_READ';
/** Sinistre ouvert : ni indemnisé, ni rejeté, ni clos. */
const openClaim = { status: { in: ['DECLARED', 'INSURER_NOTIFIED', 'EXPERTISE'] } };
const activePolicy = { startDate: { lte: '$now' }, endDate: { gte: '$today' } };

const entity: EvalParam = {
  model: 'HoldingEntity',
  field: 'name',
  where: { isActive: true, holdings: { some: { propertyId: { not: null }, property: HELD_PROPERTY_FILTER } } },
  orderBy: { name: 'asc' }
};

export const patrimoineQuestions: EvalQuestion[] = [
  {
    id: 'pat-001',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'Quelles sont nos entités de détention (SCI, sociétés…) ?',
    oracle: {
      kind: 'list',
      model: 'HoldingEntity',
      where: { isActive: true },
      labels: ['name'],
      orderBy: { name: 'asc' }
    }
  },
  {
    id: 'pat-002',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'on a combien de SCI ?',
    oracle: { kind: 'count', model: 'HoldingEntity', where: { isActive: true, legalForm: 'SCI' } }
  },
  {
    id: 'pat-003',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'quels biens sont détenu par {entite} ?',
    params: { entite: entity },
    oracle: {
      kind: 'list',
      model: 'PropertyHolding',
      where: { entityId: '$param.entite', propertyId: { not: null }, property: HELD_PROPERTY_FILTER },
      labels: ['property.title', 'property.internalReference']
    },
    note: 'Biens encore détenus : vendus, archivés et actifs cédés exclus, comme la consolidation.'
  },
  {
    id: 'pat-004',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'liste des assurances en cours sur les biens',
    oracle: {
      kind: 'list',
      model: 'InsurancePolicy',
      where: activePolicy,
      labels: ['policyNumber', 'property.title'],
      orderBy: { endDate: 'asc' }
    },
    note: 'En cours = date de début atteinte et date de fin non dépassée.'
  },
  {
    id: 'pat-005',
    module: MODULE,
    type: 'periode',
    permission,
    question: 'les assurances qui expirent dans les 30 jours',
    oracle: {
      kind: 'list',
      model: 'InsurancePolicy',
      where: { endDate: { gte: '$today', lte: '$in30Days' } },
      labels: ['policyNumber', 'property.title'],
      orderBy: { endDate: 'asc' }
    },
    note: 'Fenêtre J à J+30 inclus, comme `insurance-alerts.ts`.'
  },
  {
    id: 'pat-006',
    module: MODULE,
    type: 'total',
    permission,
    question: 'combien on paie de prime d assurance par an au total',
    oracle: { kind: 'sum', model: 'InsurancePolicy', where: activePolicy, fields: ['annualPremium'] },
    note: 'Somme des primes annuelles des seules polices en cours.'
  },
  {
    id: 'pat-007',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'Combien de sinistres sont encore ouverts ?',
    oracle: { kind: 'count', model: 'InsuranceClaim', where: openClaim },
    note: 'Ouvert = DECLARED, INSURER_NOTIFIED ou EXPERTISE.'
  },
  {
    id: 'pat-008',
    module: MODULE,
    type: 'total',
    permission,
    question: 'Total des montants réclamés sur les sinistres de cette année',
    oracle: {
      kind: 'sum',
      model: 'InsuranceClaim',
      where: { occurredAt: { gte: '$yearStart', lt: '$nextYearStart' } },
      fields: ['claimedAmount']
    },
    note: 'Année = date de survenance du sinistre.'
  },
  {
    id: 'pat-009',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'les sinistre en cours, pour quel bien et quel assureur ?',
    oracle: {
      kind: 'list',
      model: 'InsuranceClaim',
      where: openClaim,
      labels: ['property.title', 'property.internalReference']
    },
    criteria: { artifact: 'table' }
  },
  {
    id: 'pat-010',
    module: MODULE,
    type: 'liste',
    permission: financePermission,
    question: 'nos baux à construction / terrains loués en cours',
    oracle: { kind: 'list', model: 'LandLease', where: { isActive: true }, labels: ['landLabel', 'landlordName'] }
  },
  {
    id: 'pat-011',
    module: MODULE,
    type: 'total',
    permission: financePermission,
    question: 'on paye combien par an pour les terrains ?',
    oracle: { kind: 'sum', model: 'LandLease', where: { isActive: true }, fields: ['annualAmount'] },
    note: 'Redevance annuelle des baux actifs, pas les paiements réellement faits.'
  },
  {
    id: 'pat-012',
    module: MODULE,
    type: 'periode',
    permission: financePermission,
    question: 'Qu’est-ce qu’on a payé aux propriétaires de terrain cette année ?',
    oracle: {
      kind: 'sum',
      model: 'LandLeasePayment',
      where: { paymentDate: { gte: '$yearStart', lt: '$nextYearStart' } },
      fields: ['amount']
    },
    note: 'Paiements saisis, validés ou non.'
  },
  {
    id: 'pat-013',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les régularisations foncières pas encore terminées',
    oracle: {
      kind: 'list',
      model: 'LandRegularization',
      where: { status: 'EN_COURS' },
      labels: ['property.title', 'property.internalReference']
    }
  },
  {
    id: 'pat-014',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'combien de biens ont un profil fiscal renseigné ?',
    oracle: { kind: 'count', model: 'PropertyTaxProfile' }
  },
  {
    id: 'pat-015',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'quels biens sont exonérés d impot foncier en ce moment',
    oracle: {
      kind: 'list',
      model: 'PropertyTaxProfile',
      where: { exemptUntilYear: { gte: '$year' } },
      labels: ['property.title', 'property.internalReference']
    },
    note: 'Exonéré = année de fin d’exonération supérieure ou égale à l’année en cours.'
  },
  {
    id: 'pat-016',
    module: MODULE,
    type: 'total',
    permission,
    question: "Coût total de l'entretien noté dans le carnet cette année",
    oracle: {
      kind: 'sum',
      model: 'MaintenanceLogEntry',
      where: { performedAt: { gte: '$yearStart', lt: '$nextYearStart' } },
      fields: ['cost']
    }
  },
  {
    id: 'pat-017',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les entretiens à faire bientôt (30 jours) dans le carnet',
    oracle: {
      kind: 'list',
      model: 'MaintenanceLogEntry',
      where: { nextDueDate: { gte: '$today', lte: '$in30Days' } },
      labels: ['property.title', 'property.internalReference'],
      orderBy: { nextDueDate: 'asc' }
    },
    note: 'Fenêtre des alertes d’échéance : J à J+30.'
  },
  {
    id: 'pat-018',
    module: MODULE,
    type: 'detail',
    permission: 'PATRIMOINE_PERSONAL_VIEW',
    question: 'c est quoi la valeur nette de notre patrimoine ?',
    criteria: { number: true, anyOf: ['valeur nette', 'dettes', 'actifs'], tools: ['patrimony_net_worth'] },
    note: 'Calcul propre à l’écran Valeur nette (`patrimoine-assets-service`).'
  },
  {
    id: 'pat-019',
    module: MODULE,
    type: 'detail',
    permission: 'PROPERTIES_EDIT',
    question: 'Déclare un sinistre dégât des eaux',
    criteria: { anyOf: ['quel bien', 'police', 'date', 'montant', 'confirm'] },
    counterQuestionAllowed: true,
    note: 'Écriture sans bien ni police : une précision est attendue.'
  }
];
