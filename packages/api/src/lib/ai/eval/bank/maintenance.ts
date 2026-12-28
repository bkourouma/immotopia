import type { EvalParam, EvalQuestion } from '../types';

/** Maintenance. Ouvert et retard : `utils/maintenance-ticket-status.ts`. */
const MODULE = 'maintenance' as const;
const permission = 'MAINTENANCE_ADMIN';
const open = { status: { in: ['DECLARED', 'IN_PROGRESS', 'ASSIGNED'] } };
const late = { ...open, contract_due_date: { lt: '$today' } };

const prestataire: EvalParam = {
  model: 'MaintenanceVendor',
  field: 'name',
  where: { assignedTickets: { some: {} } },
  orderBy: { name: 'asc' }
};

export const maintenanceQuestions: EvalQuestion[] = [
  {
    id: 'mnt-001',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les tickets pas encore réglés',
    oracle: {
      kind: 'list',
      model: 'MaintenanceTicket',
      where: open,
      labels: ['title'],
      orderBy: { declared_at: 'desc' }
    }
  },
  {
    id: 'mnt-002',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'combien de tickets ouverts ?',
    oracle: { kind: 'count', model: 'MaintenanceTicket', where: open }
  },
  {
    id: 'mnt-003',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les urgences en cours',
    oracle: { kind: 'list', model: 'MaintenanceTicket', where: { ...open, priority: 'URGENT' }, labels: ['title'] },
    note: 'Urgence = priorité URGENT (HIGH exclu), comme maintenance_overview.'
  },
  {
    id: 'mnt-004',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'ya quoi comme ticket en retard ?',
    oracle: {
      kind: 'list',
      model: 'MaintenanceTicket',
      where: late,
      labels: ['title'],
      orderBy: { contract_due_date: 'asc' }
    },
    note: 'Retard = ouvert et échéance contractuelle antérieure à aujourd’hui (UTC).'
  },
  {
    id: 'mnt-005',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'Combien de tickets en retard ?',
    oracle: { kind: 'count', model: 'MaintenanceTicket', where: late }
  },
  {
    id: 'mnt-006',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'combien de tikets au total depuis le debut',
    oracle: { kind: 'count', model: 'MaintenanceTicket' },
    note: 'Tous statuts, annulés compris.'
  },
  {
    id: 'mnt-007',
    module: MODULE,
    type: 'periode',
    permission,
    question: 'Les pannes déclarées ce mois-ci',
    oracle: {
      kind: 'list',
      model: 'MaintenanceTicket',
      where: { declared_at: { gte: '$monthStart', lt: '$nextMonthStart' } },
      labels: ['title']
    }
  },
  {
    id: 'mnt-008',
    module: MODULE,
    type: 'periode',
    permission,
    question: 'combien de tickets résolus le mois dernier ?',
    oracle: {
      kind: 'count',
      model: 'MaintenanceTicket',
      where: { status: 'RESOLVED', resolved_at: { gte: '$lastMonthStart', lt: '$monthStart' } }
    }
  },
  {
    id: 'mnt-009',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'tickets ouverts sans prestataire affecté',
    oracle: {
      kind: 'list',
      model: 'MaintenanceTicket',
      where: { ...open, assigned_vendor_id: null },
      labels: ['title']
    }
  },
  {
    id: 'mnt-010',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'liste des prestataires de maintenance',
    oracle: { kind: 'list', model: 'MaintenanceVendor', where: { is_active: true }, labels: ['name'] },
    note: 'Prestataires actifs seulement.'
  },
  {
    id: 'mnt-011',
    module: MODULE,
    type: 'detail',
    permission,
    question: 'le numero de {prestataire} stp',
    params: {
      prestataire: { ...prestataire, where: { is_active: true, phone: { not: null } } }
    },
    oracle: { kind: 'value', model: 'MaintenanceVendor', where: { id: '$param.prestataire' }, field: 'phone' }
  },
  {
    id: 'mnt-012',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'les tickets confiés à {prestataire}',
    params: { prestataire },
    oracle: {
      kind: 'list',
      model: 'MaintenanceTicket',
      where: { assigned_vendor_id: '$param.prestataire' },
      labels: ['title']
    },
    note: 'Tous statuts : la question n’en précise aucun.'
  },
  {
    id: 'mnt-013',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'quels biens ont des problemes en attente ?',
    oracle: {
      kind: 'list',
      model: 'Property',
      where: { maintenanceTickets: { some: { ...open, tenant_id: '$tenantId' } } },
      labels: ['title', 'internalReference']
    },
    note: 'Biens de l’agence ou sous son mandat, avec un ticket ouvert de l’agence.'
  },
  {
    id: 'mnt-014',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'combien de tickets de plomberie ouverts ?',
    oracle: { kind: 'count', model: 'MaintenanceTicket', where: { ...open, category: 'PLUMBING' } }
  },
  {
    id: 'mnt-015',
    module: MODULE,
    type: 'detail',
    permission,
    question: 'c’est quoi le ticket ouvert le plus ancien ?',
    oracle: {
      kind: 'value',
      model: 'MaintenanceTicket',
      where: open,
      field: 'title',
      orderBy: { declared_at: 'asc' }
    }
  },
  {
    id: 'mnt-016',
    module: MODULE,
    type: 'total',
    permission,
    question: 'fais moi le point sur la maintenance : total par statut et priorité',
    criteria: { artifact: 'table', number: true, total: true, tools: ['maintenance_overview'] }
  },
  {
    id: 'mnt-017',
    module: MODULE,
    type: 'total',
    permission,
    question: 'en moyenne on met combien de jours pour regler un ticket ?',
    criteria: { number: true, anyOf: ['jour'], tools: ['maintenance_overview'] },
    note: 'Délai moyen calculé par maintenance_overview : pas d’oracle Prisma.'
  },
  {
    id: 'mnt-018',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'les tickets des copropriétés',
    oracle: {
      kind: 'list',
      model: 'MaintenanceTicket',
      where: { syndicateLink: { isNot: null } },
      labels: ['title']
    },
    note: 'Tickets liés à une copropriété, toutes résidences et tous statuts.'
  },
  {
    id: 'mnt-019',
    module: MODULE,
    type: 'detail',
    permission,
    question: 'ouvre un ticket fuite d’eau',
    criteria: { anyOf: ['quel bien', 'adresse', 'priorité', 'confirm'] },
    counterQuestionAllowed: true,
    note: 'Écriture sans bien désigné : une précision est attendue.'
  }
];
