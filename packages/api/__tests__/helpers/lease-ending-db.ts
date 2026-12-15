/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Base en mémoire et jeu de données COMPLET pour les tests des documents de fin de bail
 * (spec 053, lot 5). S'appuie sur `fake-prisma.ts` (vrais filtres `where`), accepte
 * n'importe quel nom de modèle (créé à la demande) et applique `{ increment }` sur les
 * compteurs de numéros.
 *
 * Règle d'usage pour le code testé : lire chaque modèle par sa propre requête
 * (`findFirst` / `findMany` avec `{ id, tenantId }`, `{ leaseId, tenantId }`…) ; les
 * relations imbriquées (`include`) ne sont résolues que si la ligne les porte déjà, ce
 * qui n'est le cas que du bail (bien, locataire, propriétaire, agence).
 *
 * Colonnes : le bail et ses voisins historiques sont en snake_case (`tenant_id`,
 * `lease_id`) ; les modèles de la spec 053 (congé, sortie, dossier, échéancier, événement)
 * en camelCase (`tenantId`, `leaseId`).
 */
import { randomUUID } from 'crypto';
import { createFakePrisma, createModel } from './fake-prisma';

export const AGENCY = 'agency-1';
export const OTHER_AGENCY = 'agency-2';
export const USER = 'user-1';

/** Identifiants fixes (UUID valides) du jeu de données. */
export const IDS = {
  lease: '10000000-0000-4000-8000-000000000001',
  otherLease: '10000000-0000-4000-8000-000000000002',
  foreignLease: '10000000-0000-4000-8000-000000000003',
  professionalLease: '10000000-0000-4000-8000-000000000004',
  noticeLandlord: '20000000-0000-4000-8000-000000000001',
  noticeTenant: '20000000-0000-4000-8000-000000000002',
  noticeRenewalRequest: '20000000-0000-4000-8000-000000000003',
  noticeOtherLease: '20000000-0000-4000-8000-000000000004',
  noticeTermination: '20000000-0000-4000-8000-000000000005',
  noticeForeign: '20000000-0000-4000-8000-000000000006',
  exit: '30000000-0000-4000-8000-000000000001',
  exitUnbalanced: '30000000-0000-4000-8000-000000000002',
  exitOtherLease: '30000000-0000-4000-8000-000000000003',
  exitNoStatement: '30000000-0000-4000-8000-000000000004',
  legalCase: '40000000-0000-4000-8000-000000000001',
  legalCaseOtherLease: '40000000-0000-4000-8000-000000000002',
  legalCaseForeign: '40000000-0000-4000-8000-000000000003',
  plan: '50000000-0000-4000-8000-000000000001',
  planOtherLease: '50000000-0000-4000-8000-000000000002',
  /** Échéancier d'une AUTRE agence, rattaché au même identifiant de bail : doit rester introuvable. */
  planForeign: '50000000-0000-4000-8000-000000000003',
  eventRenewal: '60000000-0000-4000-8000-000000000001',
  eventAmendment: '60000000-0000-4000-8000-000000000002',
  eventOtherLease: '60000000-0000-4000-8000-000000000003',
  partnerBailiff: '70000000-0000-4000-8000-000000000001',
  partnerLawyer: '70000000-0000-4000-8000-000000000002',
  attachmentA: '80000000-0000-4000-8000-000000000001',
  attachmentB: '80000000-0000-4000-8000-000000000002',
  attachmentOtherLease: '80000000-0000-4000-8000-000000000003',
  template: '90000000-0000-4000-8000-000000000001'
} as const;

export interface LeaseEndingDb {
  [model: string]: any;
}

/** Date fixe (UTC) : le jeu de données ne dépend pas de l'horloge. */
export const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

export function createLeaseEndingDb(): LeaseEndingDb {
  const base: any = createFakePrisma();
  const wrapCreate = (model: any) => {
    const original = model.create;
    model.create = jest.fn(async (args: any) =>
      original({ ...args, data: { created_at: new Date(), updated_at: new Date(), ...args.data } })
    );
    return model;
  };
  const db: any = new Proxy(base, {
    get(target, key: string | symbol) {
      if (typeof key !== 'string' || key.startsWith('$') || key in target) return target[key as any];
      target[key] = wrapCreate(createModel(key));
      return target[key];
    }
  });
  // Compteur de numéros : `upsert` avec `{ increment: 1 }` (le faux modèle ne l'applique pas).
  const counter = db.documentCounter;
  counter.upsert = jest.fn(async (args: any) => {
    const row = counter.rows.find((r: any) =>
      Object.entries(args.where.tenant_id_doc_type_period_key).every(([k, v]) => r[k] === v)
    );
    if (row) {
      row.last_number += 1;
      return { ...row };
    }
    const created = { id: randomUUID(), ...args.create };
    counter.rows.push(created);
    return { ...created };
  });
  db.$transaction = jest.fn(async (arg: any) => (typeof arg === 'function' ? arg(db) : Promise.all(arg)));
  return db as LeaseEndingDb;
}

const agencyRow = {
  id: AGENCY,
  name: 'Agence Test',
  legalName: 'Agence Test SARL',
  address: 'Cocody, Abidjan',
  city: 'Abidjan',
  country: 'CI',
  contactPhone: '+2250700000000',
  contactEmail: 'contact@agence-test.ci',
  logoUrl: null,
  documentSignaturePath: null,
  documentStampPath: null,
  financeSettings: { taxpayerNumber: '1234567A' }
};

function leaseRow(over: Record<string, any> = {}) {
  const id = over.id ?? IDS.lease;
  return {
    id,
    tenant_id: AGENCY,
    property_id: 'property-1',
    primary_renter_client_id: 'renter-1',
    owner_client_id: 'owner-1',
    lease_number: id === IDS.lease ? 'BAIL-2026-0012' : 'BAIL-2026-0099',
    status: 'ACTIVE',
    start_date: day('2025-01-01'),
    end_date: day('2026-12-31'),
    move_in_date: day('2025-01-01'),
    move_out_date: null,
    billing_frequency: 'MONTHLY',
    due_day_of_month: 5,
    currency: 'FCFA',
    rent_amount: 150000,
    service_charge_amount: 10000,
    security_deposit_amount: 300000,
    penalty_grace_days: 5,
    penalty_mode: 'PERCENT_OF_BALANCE',
    penalty_rate: 2,
    penalty_fixed_amount: 0,
    penalty_cap_amount: null,
    notes: null,
    created_at: day('2024-12-20'),
    lease_type: 'HABITATION',
    duration_months: 24,
    renewal_mode: 'TACIT',
    renewal_term_months: 12,
    landlord_notice_months: 3,
    tenant_notice_months: 3,
    termination_clause: false,
    operation_start_date: null,
    owner_instruction: null,
    owner_instruction_end_date: null,
    owner_instruction_at: null,
    owner_instruction_note: null,
    auto_renewal_blocked_reason: null,
    keys_returned_at: null,
    relisting_available_from: null,
    closed_at: null,
    signed_at: null,
    property: {
      id: 'property-1',
      title: 'Villa 4 pièces',
      description: 'Villa de quatre pièces avec jardin',
      address: 'Rue des Palmiers, Cocody',
      propertyType: 'MAISON_VILLA',
      surfaceArea: 120,
      rooms: 4,
      bedrooms: 3,
      ownershipType: 'CLIENT',
      owner: null,
      holdings: []
    },
    primaryRenter: {
      id: 'renter-1',
      details: null,
      user: { id: 'user-renter', email: 'awa.kone@example.ci', fullName: 'Awa Koné' }
    },
    ownerClient: {
      id: 'owner-1',
      details: null,
      user: { id: 'user-owner', email: 'moussa.traore@example.ci', fullName: 'Moussa Traoré' }
    },
    tenant: agencyRow,
    coRenters: [],
    ...over
  };
}

/** Remplit la base : agence, quatre baux, congés, sorties, dossier, échéancier, événements, pièces. */
export function seedLeaseEndingData(db: LeaseEndingDb): void {
  db.tenant.rows.push(agencyRow);
  db.rentalLease.rows.push(
    leaseRow(),
    leaseRow({ id: IDS.otherLease }),
    leaseRow({
      id: IDS.professionalLease,
      lease_type: 'PROFESSIONAL',
      lease_number: 'BAIL-2026-0200',
      landlord_notice_months: 6,
      tenant_notice_months: 6,
      property: { ...leaseRow().property, id: 'property-2', propertyType: 'BUREAU', address: 'Plateau, Abidjan' }
    }),
    leaseRow({ id: IDS.foreignLease, tenant_id: OTHER_AGENCY })
  );
  db.rentalSecurityDeposit.rows.push({
    id: 'deposit-1',
    tenant_id: AGENCY,
    lease_id: IDS.lease,
    currency: 'FCFA',
    target_amount: 300000,
    collected_amount: 300000,
    held_amount: 300000,
    refunded_amount: 0,
    forfeited_amount: 0
  });

  const notice = (id: string, over: Record<string, any>) => ({
    id,
    tenantId: AGENCY,
    leaseId: IDS.lease,
    kind: 'LANDLORD_NOTICE',
    reason: null,
    reasonDetails: null,
    beneficiaryName: null,
    beneficiaryRelationship: null,
    deliveryMethod: 'HAND_DELIVERY_RECEIPT',
    sentAt: day('2026-08-20'),
    receivedAt: day('2026-08-25'),
    requestedEffectiveDate: day('2026-12-31'),
    effectiveDate: day('2026-12-31'),
    isLate: false,
    contestationDeadline: day('2026-09-24'),
    occupyByDate: null,
    proposedRent: null,
    proposedTermMonths: null,
    respondsToNoticeId: null,
    status: 'NOTIFIED',
    notifiedAt: new Date('2026-08-25T09:00:00.000Z'),
    warnings: [],
    referenceVersion: '2026-12-14',
    origin: 'AGENCY',
    createdAt: new Date('2026-08-20T09:00:00.000Z'),
    ...over
  });
  db.leaseNotice.rows.push(
    notice(IDS.noticeLandlord, {
      kind: 'LANDLORD_NOTICE',
      reason: 'REPOSSESSION_FOR_OCCUPATION',
      reasonDetails: 'Reprise pour y loger le fils du propriétaire',
      beneficiaryName: 'Ibrahim Traoré',
      beneficiaryRelationship: 'Fils du bailleur',
      occupyByDate: day('2027-03-31')
    }),
    notice(IDS.noticeTenant, {
      kind: 'TENANT_NOTICE',
      reason: 'TENANT_DEPARTURE',
      requestedEffectiveDate: day('2026-12-01'),
      effectiveDate: day('2026-12-01')
    }),
    notice(IDS.noticeRenewalRequest, {
      kind: 'RENEWAL_REQUEST',
      reason: null,
      receivedAt: day('2026-09-15'),
      requestedEffectiveDate: day('2026-12-31'),
      proposedRent: 160000,
      proposedTermMonths: 36
    }),
    notice(IDS.noticeOtherLease, { leaseId: IDS.otherLease }),
    notice(IDS.noticeTermination, {
      kind: 'TERMINATION_REQUEST',
      reason: 'UNPAID_RENT',
      reasonDetails: 'Trois mois de loyer impayés',
      deliveryMethod: 'REGISTERED_LETTER'
    }),
    notice(IDS.noticeForeign, { tenantId: OTHER_AGENCY, leaseId: IDS.foreignLease })
  );

  const exit = (id: string, over: Record<string, any>) => ({
    id,
    tenantId: AGENCY,
    leaseId: IDS.lease,
    reason: 'TENANT_NOTICE',
    status: 'OPEN',
    legalCaseId: null,
    plannedDepartureDate: day('2026-12-01'),
    keysReturnedAt: new Date('2026-12-01T10:00:00.000Z'),
    keysCount: 3,
    meters: { electricity: '12345', water: '678', gas: '90' },
    tenantNewAddress: 'Marcory, Abidjan',
    depositRefundDeadline: day('2027-01-01'),
    finalStatement: {
      depositHeld: '300000.00',
      arrears: '0.00',
      deductions: [],
      deductionsTotal: '0.00',
      balance: '300000.00',
      currency: 'FCFA',
      computedAt: '2026-12-02T09:00:00.000Z'
    },
    finalBalance: 300000,
    finalStatementLockedAt: new Date('2026-12-02T09:00:00.000Z'),
    openedAt: new Date('2026-11-01T09:00:00.000Z'),
    ...over
  });
  const zeroStatement = {
    depositHeld: '300000.00',
    arrears: '100000.00',
    deductions: [{ label: 'Peinture du salon', amount: '200000.00', source: 'INSPECTION' }],
    deductionsTotal: '200000.00',
    balance: '0.00',
    currency: 'FCFA',
    computedAt: '2026-12-02T09:00:00.000Z'
  };
  db.leaseExit.rows.push(
    exit(IDS.exit, { finalStatement: zeroStatement, finalBalance: 0 }),
    exit(IDS.exitUnbalanced, { id: IDS.exitUnbalanced }),
    exit(IDS.exitOtherLease, { leaseId: IDS.otherLease }),
    exit(IDS.exitNoStatement, { finalStatement: null, finalBalance: null, finalStatementLockedAt: null })
  );
  // Deux autres sorties distinctes pour les tests « solde non nul » et « décompte non arrêté » :
  // `exitUnbalanced` garde un solde de 300 000 ; `exitNoStatement` n'a pas de décompte arrêté.

  db.leaseInspection.rows.push({
    id: 'inspection-exit-1',
    tenantId: AGENCY,
    leaseId: IDS.lease,
    type: 'EXIT',
    status: 'FINALIZED',
    inspectionDate: new Date('2026-11-28T09:00:00.000Z'),
    meters: { electricity: '12345', water: '678' },
    keysCount: 3,
    deductions: [{ label: 'Peinture du salon', amount: 200000 }]
  });

  db.legalPartner.rows.push(
    {
      id: IDS.partnerBailiff,
      tenantId: AGENCY,
      kind: 'BAILIFF',
      name: 'Étude Kouassi',
      contactName: 'Me Kouassi',
      jurisdiction: 'Abidjan',
      phone: '+2250101010101',
      email: 'etude@kouassi.ci',
      address: 'Plateau, Abidjan',
      isActive: true
    },
    {
      id: IDS.partnerLawyer,
      tenantId: AGENCY,
      kind: 'LAWYER',
      name: 'Cabinet Yao',
      contactName: 'Me Yao',
      jurisdiction: 'Abidjan',
      phone: null,
      email: 'cabinet@yao.ci',
      address: 'Cocody, Abidjan',
      isActive: true
    }
  );
  const legalCase = (id: string, over: Record<string, any>) => ({
    id,
    tenantId: AGENCY,
    leaseId: IDS.lease,
    reference: 'CTX-2026-0001',
    reason: 'UNPAID_RENT',
    track: 'HABITATION',
    procedureVersion: 'CI-2026-12-14',
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepCode: 'FORMAL_NOTICE',
    nextDeadline: day('2026-12-30'),
    outcome: null,
    sourceInstallmentId: null,
    claimAtOpening: 450000,
    claimBreakdownAtOpening: {
      rent: '450000.00',
      charges: '0.00',
      penalties: '0.00',
      occupancyIndemnities: '0.00',
      costs: '0.00'
    },
    bailiffPartnerId: IDS.partnerBailiff,
    lawyerPartnerId: IDS.partnerLawyer,
    ownerConsentStatus: 'GRANTED',
    ownerConsentAt: new Date('2026-12-01T09:00:00.000Z'),
    court: 'Tribunal de première instance d’Abidjan',
    docketNumber: null,
    provisionRequestedAmount: null,
    openedAt: new Date('2026-11-20T09:00:00.000Z'),
    ...over
  });
  db.legalCase.rows.push(
    legalCase(IDS.legalCase, {}),
    legalCase(IDS.legalCaseOtherLease, { leaseId: IDS.otherLease, reference: 'CTX-2026-0002' }),
    legalCase(IDS.legalCaseForeign, { tenantId: OTHER_AGENCY, leaseId: IDS.foreignLease, reference: 'CTX-2026-0003' })
  );
  db.legalCaseStep.rows.push(
    {
      id: 'step-1',
      tenantId: AGENCY,
      legalCaseId: IDS.legalCase,
      code: 'FORMAL_NOTICE',
      phase: 'AMICABLE',
      position: 1,
      status: 'IN_PROGRESS',
      dueDate: day('2026-12-30'),
      doneAt: null,
      note: null,
      data: null
    },
    {
      id: 'step-0',
      tenantId: AGENCY,
      legalCaseId: IDS.legalCase,
      code: 'REMINDER',
      phase: 'AMICABLE',
      position: 0,
      status: 'DONE',
      dueDate: null,
      doneAt: new Date('2026-11-25T09:00:00.000Z'),
      note: 'Relance téléphonique',
      data: null
    }
  );
  db.legalCaseHearing.rows.push({
    id: 'hearing-1',
    tenantId: AGENCY,
    legalCaseId: IDS.legalCase,
    scheduledAt: new Date('2027-01-20T08:30:00.000Z'),
    court: 'Tribunal d’Abidjan',
    chamber: 'Chambre des référés',
    purpose: 'Audience de référé',
    result: 'PENDING'
  });
  db.legalCaseCost.rows.push({
    id: 'cost-1',
    tenantId: AGENCY,
    legalCaseId: IDS.legalCase,
    nature: 'BAILIFF_FEES',
    label: 'Sommation',
    amount: 50000,
    currency: 'FCFA',
    incurredOn: day('2026-12-05'),
    advancedBy: 'AGENCY',
    recoverableFromTenant: true,
    recoveredAmount: 0
  });
  db.rentalPaymentPlan.rows.push(
    {
      id: IDS.plan,
      tenantId: AGENCY,
      leaseId: IDS.lease,
      legalCaseId: IDS.legalCase,
      status: 'ACTIVE',
      totalAmount: 450000,
      currency: 'FCFA',
      startDate: day('2027-01-05'),
      graceDays: 5,
      signedAt: null,
      notes: null
    },
    {
      id: IDS.planForeign,
      tenantId: OTHER_AGENCY,
      leaseId: IDS.lease,
      legalCaseId: null,
      status: 'ACTIVE',
      totalAmount: 90000,
      currency: 'FCFA',
      startDate: day('2027-01-05'),
      graceDays: 5
    },
    {
      id: IDS.planOtherLease,
      tenantId: AGENCY,
      leaseId: IDS.otherLease,
      legalCaseId: null,
      status: 'ACTIVE',
      totalAmount: 100000,
      currency: 'FCFA',
      startDate: day('2027-01-05'),
      graceDays: 5
    }
  );
  db.rentalPaymentPlanLine.rows.push(
    {
      id: 'line-1',
      tenantId: AGENCY,
      planId: IDS.plan,
      sequence: 1,
      dueDate: day('2027-01-05'),
      amount: 150000,
      paidAmount: 0,
      status: 'PENDING'
    },
    {
      id: 'line-2',
      tenantId: AGENCY,
      planId: IDS.plan,
      sequence: 2,
      dueDate: day('2027-02-05'),
      amount: 150000,
      paidAmount: 0,
      status: 'PENDING'
    },
    {
      id: 'line-3',
      tenantId: AGENCY,
      planId: IDS.plan,
      sequence: 3,
      dueDate: day('2027-03-05'),
      amount: 150000,
      paidAmount: 0,
      status: 'PENDING'
    }
  );

  db.leaseEvent.rows.push(
    {
      id: IDS.eventRenewal,
      tenantId: AGENCY,
      leaseId: IDS.lease,
      type: 'RENEWAL',
      effectiveDate: day('2027-01-01'),
      previousRent: 150000,
      newRent: 160000,
      previousCharges: 10000,
      newCharges: 10000,
      previousEndDate: day('2026-12-31'),
      newEndDate: day('2027-12-31'),
      summary: 'Renouvellement pour douze mois',
      createdAt: new Date('2026-12-10T09:00:00.000Z')
    },
    {
      id: IDS.eventAmendment,
      tenantId: AGENCY,
      leaseId: IDS.lease,
      type: 'AMENDMENT',
      effectiveDate: day('2026-06-01'),
      previousRent: null,
      newRent: null,
      previousEndDate: null,
      newEndDate: null,
      summary: 'Ajout d’une place de parking au bail',
      createdAt: new Date('2026-05-20T09:00:00.000Z')
    },
    {
      id: IDS.eventOtherLease,
      tenantId: AGENCY,
      leaseId: IDS.otherLease,
      type: 'RENEWAL',
      effectiveDate: day('2027-01-01'),
      newRent: 100000,
      newEndDate: day('2027-12-31'),
      createdAt: new Date()
    }
  );

  // Échéances impayées : trois mois de loyer (créance du dossier et du décompte).
  for (const [month, paid] of [
    [9, 0],
    [10, 0],
    [11, 0]
  ] as const) {
    db.rentalInstallment.rows.push({
      id: `installment-${month}`,
      tenant_id: AGENCY,
      lease_id: IDS.lease,
      period_year: 2026,
      period_month: month,
      due_date: day(`2026-${String(month).padStart(2, '0')}-05`),
      status: 'OVERDUE',
      currency: 'FCFA',
      amount_rent: 150000,
      amount_service: 0,
      amount_other_fees: 0,
      penalty_amount: 0,
      amount_paid: paid,
      kind: 'RENT'
    });
  }

  // Pièces déposées (bordereau) : deux du dossier, une d'un autre bail.
  const attachment = (id: string, over: Record<string, any>) => ({
    id,
    tenant_id: AGENCY,
    lease_id: IDS.lease,
    type: 'OTHER',
    status: 'FINAL',
    origin: 'UPLOADED',
    category: 'SERVED_ACT',
    title: 'Sommation de payer signifiée',
    document_date: day('2026-12-05'),
    legal_case_id: IDS.legalCase,
    original_filename: 'sommation.pdf',
    visible_to_tenant: false,
    visible_to_owner: false,
    ...over
  });
  db.rentalDocument.rows.push(
    attachment(IDS.attachmentA, {}),
    attachment(IDS.attachmentB, { category: 'ACKNOWLEDGMENT_OF_RECEIPT', title: 'Accusé de réception' }),
    attachment(IDS.attachmentOtherLease, { lease_id: IDS.otherLease, title: 'Pièce d’un autre bail' })
  );
}
