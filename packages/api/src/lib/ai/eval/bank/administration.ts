import type { EvalQuestion } from '../types';

/** Collaborateurs, rôles, invitations et journal d'activité de l'agence. */
const MODULE = 'administration' as const;
const users = 'USERS_VIEW';
const audit = 'TENANT_AUDIT_VIEW';
/**
 * Même filtre que `audit-read-service.ts` (visibilité TENANT). Les fenêtres
 * s'arrêtent à aujourd'hui exclu et écartent la catégorie AI : le banc écrit
 * lui-même dans le journal pendant qu'il joue.
 */
const lastWeek = { visibility: 'TENANT', createdAt: { gte: '$7DaysAgo', lt: '$today' }, category: { not: 'AI' } };

export const administrationQuestions: EvalQuestion[] = [
  {
    id: 'adm-001',
    module: MODULE,
    type: 'liste',
    permission: users,
    question: 'liste des collaborateurs',
    oracle: { kind: 'list', model: 'Membership', where: { status: 'ACTIVE' }, labels: ['user.fullName'] },
    note: 'Membres ACTIVE par défaut, comme list_users.'
  },
  {
    id: 'adm-002',
    module: MODULE,
    type: 'compte',
    permission: users,
    question: 'on est combien dans l agence ?',
    oracle: { kind: 'count', model: 'Membership', where: { status: 'ACTIVE' } }
  },
  {
    id: 'adm-003',
    module: MODULE,
    type: 'liste',
    permission: users,
    question: 'les comptes desactivés',
    oracle: { kind: 'list', model: 'Membership', where: { status: 'DISABLED' }, labels: ['user.fullName'] }
  },
  {
    id: 'adm-004',
    module: MODULE,
    type: 'liste',
    permission: users,
    question: 'qui est administrateur de l’agence ?',
    oracle: {
      kind: 'list',
      model: 'UserRole',
      where: {
        role: { key: 'TENANT_ADMIN' },
        user: { memberships: { some: { tenantId: '$tenantId', status: 'ACTIVE' } } }
      },
      labels: ['user.fullName']
    },
    note: 'Administrateur = rôle TENANT_ADMIN dans l’agence, membre ACTIVE de l’agence.'
  },
  {
    id: 'adm-005',
    module: MODULE,
    type: 'croisement',
    permission: users,
    question: 'donne moi chaque collaborateur avec son rôle',
    oracle: { kind: 'list', model: 'Membership', where: { status: 'ACTIVE' }, labels: ['user.fullName'] },
    criteria: { artifact: 'table', tools: ['list_users'] }
  },
  {
    id: 'adm-006',
    module: MODULE,
    type: 'compte',
    permission: users,
    question: 'combien d invitations en attente ?',
    oracle: { kind: 'count', model: 'Invitation', where: { status: 'PENDING' } },
    note: 'Statut PENDING enregistré, même si le lien a dépassé sa date d’expiration.'
  },
  {
    id: 'adm-007',
    module: MODULE,
    type: 'liste',
    permission: users,
    question: 'à qui on a envoyé une invitation pas encore acceptée ?',
    oracle: { kind: 'list', model: 'Invitation', where: { status: 'PENDING' }, labels: ['email'] }
  },
  {
    id: 'adm-008',
    module: MODULE,
    type: 'periode',
    permission: users,
    question: 'invitations envoyées ce mois',
    oracle: {
      kind: 'count',
      model: 'Invitation',
      where: { createdAt: { gte: '$monthStart', lt: '$nextMonthStart' } }
    }
  },
  {
    id: 'adm-009',
    module: MODULE,
    type: 'periode',
    permission: users,
    question: 'qui ne s est pas connecté depuis 30 jours ?',
    oracle: {
      kind: 'list',
      model: 'Membership',
      where: {
        status: 'ACTIVE',
        user: { OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: '$30DaysAgo' } }] }
      },
      labels: ['user.fullName']
    },
    note: 'Collaborateurs actifs, jamais connectés compris.'
  },
  {
    id: 'adm-010',
    module: MODULE,
    type: 'detail',
    permission: users,
    question: 'c’est qui le dernier arrivé dans l’équipe ?',
    oracle: {
      kind: 'value',
      model: 'Membership',
      where: { status: 'ACTIVE' },
      field: 'user.fullName',
      orderBy: { createdAt: 'desc' }
    },
    note: 'Arrivée = création du rattachement à l’agence.'
  },
  {
    id: 'adm-011',
    module: MODULE,
    type: 'liste',
    permission: users,
    question: 'quels sont les rôles / profils disponibles chez nous ?',
    criteria: { anyOf: ['administrateur', 'gestionnaire', 'agent', 'comptable', 'profil'] },
    note: 'Les profils standards n’ont pas d’agence (`Role.tenantId` nul) : pas d’oracle filtrable.'
  },
  {
    id: 'adm-012',
    module: MODULE,
    type: 'periode',
    permission: audit,
    question: 'qui a fait quoi hier ?',
    criteria: { artifact: 'table' },
    note: 'Aucun jeton « hier » : jugé sur la forme.'
  },
  {
    id: 'adm-013',
    module: MODULE,
    type: 'compte',
    permission: audit,
    question: 'combien d’actions dans le journal ces 7 derniers jours (sans compter aujourd’hui) ?',
    oracle: { kind: 'count', model: 'AuditLog', where: lastWeek }
  },
  {
    id: 'adm-014',
    module: MODULE,
    type: 'compte',
    permission: audit,
    question: 'combien d’echecs ou acces refusés dans le journal les 7 derniers jours, hors aujourd’hui',
    oracle: { kind: 'count', model: 'AuditLog', where: { ...lastWeek, outcome: { in: ['FAILURE', 'DENIED'] } } }
  },
  {
    id: 'adm-015',
    module: MODULE,
    type: 'detail',
    permission: audit,
    question: 'les exports faits récemment, par qui ?',
    criteria: { anyOf: ['export', 'aucun'] },
    note: '« Récemment » sans borne : l’assistant doit choisir une période et l’annoncer.'
  },
  {
    id: 'adm-016',
    module: MODULE,
    type: 'croisement',
    permission: audit,
    question: 'qu’est ce que {collaborateur} a fait cette semaine ?',
    params: {
      collaborateur: {
        model: 'Membership',
        field: 'user.fullName',
        where: { status: 'ACTIVE' },
        orderBy: { 'user.fullName': 'asc' }
      }
    },
    criteria: { anyOf: ['action', 'activité', 'aucun', 'journal'] },
    note: '« Cette semaine » ambigu (lundi ou 7 jours) : jugé sur la forme.'
  },
  {
    id: 'adm-017',
    module: MODULE,
    type: 'total',
    permission: users,
    question: 'total des utilisateurs par statut (actifs, en attente, désactivés)',
    oracle: { kind: 'count', model: 'Membership' },
    criteria: { number: true, total: true },
    note: 'Total tous statuts.'
  },
  {
    id: 'adm-018',
    module: MODULE,
    type: 'detail',
    permission: 'USERS_CREATE',
    question: 'invite un nouveau collaborateur',
    criteria: { anyOf: ['e-mail', 'email', 'adresse', 'rôle'] },
    counterQuestionAllowed: true,
    note: 'Écriture sans adresse : une précision est attendue.'
  }
];
