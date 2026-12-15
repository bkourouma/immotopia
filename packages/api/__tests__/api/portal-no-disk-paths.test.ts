/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Réponses des portails locataire et propriétaire : aucun chemin disque.
 *
 * Les réponses qui décrivent un fichier (médias et documents d'un bien,
 * documents locatifs, pièces jointes de maintenance) rendaient la ligne
 * entière : `filePath` / `file_path` (chemin absolu sur le serveur) et
 * l'identifiant de stockage `/uploads/...` d'un fichier privé. Elles passent
 * désormais par un `select` explicite (lib/files/portal-files.ts) : nom, type,
 * taille, date, et `downloadPath` quand une route authentifiée sert le fichier.
 *
 * La base en mémoire (`helpers/fake-prisma.ts`) applique `select` : chaque
 * ligne y porte volontairement des chemins disque et des URL de stockage, qui
 * ressortiraient dans la réponse si un `select` manquait.
 * Le portail copropriétaire est couvert par `syndics.coowner-portal.test.ts`,
 * avec le même contrôle (`helpers/disk-path-leaks.ts`).
 */

import express from 'express';
import request from 'supertest';
import { createFakePrisma, createModel } from '../helpers/fake-prisma';
import { findDiskPathLeaks } from '../helpers/disk-path-leaks';

const mockPrisma = createFakePrisma();

// Modèles de la spec 053 que la base en mémoire (helper figé) ne connaît pas encore.
const leaseEndingModels = {
  leaseNotice: createModel('leaseNotice'),
  leaseExit: createModel('leaseExit'),
  leaseInspection: createModel('leaseInspection'),
  leaseEvent: createModel('leaseEvent'),
  legalCase: createModel('legalCase'),
  legalCaseStep: createModel('legalCaseStep'),
  legalCaseHearing: createModel('legalCaseHearing'),
  legalCaseCost: createModel('legalCaseCost'),
  legalCaseJournalEntry: createModel('legalCaseJournalEntry'),
  rentalLeaseEndingSettings: createModel('rentalLeaseEndingSettings')
};
Object.assign(mockPrisma, leaseEndingModels);

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }
    req.user = { userId, globalRole: 'USER' };
    next();
  }
}));

jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: jest.fn(),
  flushAuditQueue: jest.fn()
}));

// La déclaration de paiement écrit la preuve sur le disque : rien n'est écrit ici.
jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  mkdir: jest.fn(async () => undefined),
  writeFile: jest.fn(async () => undefined),
  unlink: jest.fn(async () => undefined)
}));

// Le fichier d'un document de fin de bail est relu par `getDocumentFile` : aucun disque ici.
const mockGetDocumentFile = jest.fn(async (..._args: any[]) => Buffer.from('%PDF-1.4 test'));
jest.mock('../../src/services/document-generation-service', () => ({
  ...jest.requireActual('../../src/services/document-generation-service'),
  getDocumentFile: (...args: any[]) => mockGetDocumentFile(...args)
}));

jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: jest.fn(async () => ({ enabled: false }))
}));

import tenantPortalRoutes from '../../src/routes/tenant-portal-routes';
import ownerPortalRoutes from '../../src/routes/owner-portal-routes';
import tenantLeaseEndingRoutes from '../../src/routes/tenant-portal-lease-ending-routes';
import ownerLeaseEndingRoutes from '../../src/routes/owner-portal-lease-ending-routes';
import { errorHandler } from '../../src/middleware/error-middleware';

const app = express();
app.use(express.json());
// Les routeurs de fin de bail passent avant les routeurs existants, comme dans src/app.ts.
app.use('/api/portal/tenant', tenantLeaseEndingRoutes);
app.use('/api/portal/owner', ownerLeaseEndingRoutes);
app.use('/api/portal/tenant', tenantPortalRoutes);
app.use('/api/portal/owner', ownerPortalRoutes);
app.use(errorHandler);

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const TENANT_A = 'tenant-a';
const P1 = 'prop-1';
const LEASE = id(11);
const TICKET = id(21);
const USER_AWA = 'user-awa';
const USER_OUMAR = 'user-oumar';

// Des chemins tels que le serveur les stocke : disque Windows, disque Unix,
// identifiants de stockage de fichiers privés.
const DISK = 'D:\\APP\\Immobillier\\uploads';

function seed() {
  mockPrisma.reset();
  for (const model of Object.values(leaseEndingModels)) model.rows = [];
  // Les portails relisent `User.isActive` (tenant-portal-access.ts, owner-portal-access.ts).
  mockPrisma.user.rows.push({ id: USER_AWA, isActive: true }, { id: USER_OUMAR, isActive: true });
  const ACTIVE = { status: 'ACTIVE' };
  mockPrisma.tenant.rows.push({ id: TENANT_A, status: 'ACTIVE' });
  mockPrisma.tenantClient.rows.push(
    {
      id: 'tc-awa',
      userId: USER_AWA,
      tenantId: TENANT_A,
      clientType: 'RENTER',
      createdAt: new Date('2026-01-01'),
      tenant: ACTIVE,
      user: { email: 'awa@example.com' }
    },
    {
      id: 'tc-oumar',
      userId: USER_OUMAR,
      tenantId: TENANT_A,
      clientType: 'OWNER',
      createdAt: new Date('2026-01-02'),
      tenant: ACTIVE
    }
  );
  mockPrisma.crmContact.rows.push({ id: 'contact-awa', tenantId: TENANT_A, email: 'awa@example.com' });

  const media = {
    id: 'media-1',
    propertyId: P1,
    mediaType: 'PHOTO',
    filePath: `${DISK}\\properties\\${P1}\\salon.jpg`,
    fileUrl: `/uploads/properties/${P1}/salon.jpg`,
    fileName: 'salon.jpg',
    fileSize: 2048,
    mimeType: 'image/jpeg',
    displayOrder: 0,
    isPrimary: true,
    createdAt: new Date()
  };
  const propertyDocument = {
    id: 'pdoc-1',
    propertyId: P1,
    documentType: 'TITLE_DEED',
    filePath: `${DISK}\\properties\\${P1}\\documents\\titre.pdf`,
    fileUrl: `/uploads/properties/${P1}/documents/titre.pdf`,
    fileName: 'Titre foncier.pdf',
    fileSize: 4096,
    mimeType: 'application/pdf',
    expirationDate: null,
    isValid: true,
    createdAt: new Date()
  };
  mockPrisma.property.rows.push({
    id: P1,
    tenantId: TENANT_A,
    ownerUserId: USER_OUMAR,
    title: 'Villa Cocody',
    address: 'Cocody',
    media: [media],
    documents: [propertyDocument]
  });

  mockPrisma.rentalLease.rows.push({
    id: LEASE,
    tenant_id: TENANT_A,
    property_id: P1,
    status: 'ACTIVE',
    primary_renter_client_id: 'tc-awa',
    owner_client_id: null,
    end_date: null,
    property: { id: P1, address: 'Cocody', title: 'Villa Cocody' },
    coRenters: []
  });

  mockPrisma.rentalDocument.rows.push({
    id: id(31),
    tenant_id: TENANT_A,
    lease_id: LEASE,
    type: 'RENT_RECEIPT',
    status: 'FINAL',
    origin: 'GENERATED',
    visible_to_tenant: true,
    visible_to_owner: true,
    document_number: 'Q-2026-001',
    title: 'Quittance avril',
    mime_type: 'application/pdf',
    file_path: '/srv/immotopia/storage/documents/tenant-a/Q-2026-001.pdf',
    file_url: '/uploads/documents/tenant-a/Q-2026-001.pdf',
    file_key: 'tenant-a/Q-2026-001.pdf',
    issued_at: new Date('2026-04-30'),
    created_at: new Date('2026-04-30'),
    lease: { id: LEASE, lease_number: 'BAIL-1', property_id: P1, property: { id: P1, address: 'Cocody' } }
  });

  const attachment = {
    id: id(41),
    tenant_id: TENANT_A,
    ticket_id: TICKET,
    file_url: `/uploads/maintenance/${TENANT_A}/${TICKET}/fuite.jpg`,
    file_name: 'fuite.jpg',
    mime_type: 'image/jpeg',
    file_size: 1024,
    created_at: new Date()
  };
  mockPrisma.maintenanceTicket.rows.push({
    id: TICKET,
    tenant_id: TENANT_A,
    property_id: P1,
    lease_id: LEASE,
    tenant_contact_id: 'contact-awa',
    created_by_contact_id: 'contact-awa',
    status: 'DECLARED',
    title: 'Fuite',
    category: 'PLUMBING',
    priority: 'HIGH',
    description: 'Fuite sous l’évier',
    created_at: new Date(),
    property: { id: P1, address: 'Cocody', title: 'Villa Cocody' },
    attachments: [attachment],
    comments: [],
    statusHistory: []
  });
  mockPrisma.maintenanceTicketAttachment.rows.push(attachment);
}

beforeEach(seed);

async function expectClean(userId: string, path: string) {
  const res = await request(app).get(path).set('x-test-user', userId);
  expect(`${path} : ${res.status}`).toBe(`${path} : 200`);
  expect(findDiskPathLeaks(res.body)).toEqual([]);
  return res.body.data;
}

describe('portail locataire — aucune réponse ne porte de chemin disque', () => {
  it('bail : documents décrits, avec la route de téléchargement', async () => {
    const data = await expectClean(USER_AWA, '/api/portal/tenant/lease');
    expect(data.documents[0]).toMatchObject({
      id: id(31),
      title: 'Quittance avril',
      downloadPath: `/portal/tenant/documents/${id(31)}/download`
    });
  });

  it('documents', async () => {
    const data = await expectClean(USER_AWA, '/api/portal/tenant/documents');
    expect(data.documents[0].downloadPath).toBe(`/portal/tenant/documents/${id(31)}/download`);
  });

  it('détail d’une échéance : ni motif interne de pénalité ni champs techniques de paiement', async () => {
    const INSTALLMENT = id(51);
    mockPrisma.rentalInstallment.rows.push({
      id: INSTALLMENT,
      tenant_id: TENANT_A,
      lease_id: LEASE,
      period_year: 2026,
      period_month: 4,
      due_date: new Date('2026-04-05'),
      status: 'PARTIAL',
      amount_rent: 100000,
      amount_service: 0,
      amount_other_fees: 0,
      penalty_amount: 5000,
      amount_paid: 40000,
      invoice_id: 'invoice-interne',
      items: [
        {
          id: id(56),
          tenant_id: TENANT_A,
          installment_id: INSTALLMENT,
          charge_type: 'RENT',
          label: 'Loyer',
          amount: 100000,
          currency: 'FCFA',
          metadata: { source: 'interne' },
          created_at: new Date('2026-04-01')
        }
      ],
      payments: [
        {
          id: id(57),
          tenant_id: TENANT_A,
          payment_id: id(53),
          installment_id: INSTALLMENT,
          amount: 40000,
          currency: 'FCFA',
          created_at: new Date('2026-04-10'),
          payment: {
            id: id(53),
            amount: 40000,
            method: 'MOBILE_MONEY',
            status: 'SUCCESS',
            currency: 'FCFA',
            initiated_at: new Date('2026-04-10'),
            succeeded_at: new Date('2026-04-10'),
            psp_reference: 'REF-1',
            psp_transaction_id: 'TX-INTERNE'
          }
        }
      ],
      penalties: [
        {
          id: id(52),
          tenant_id: TENANT_A,
          installment_id: INSTALLMENT,
          amount: 5000,
          currency: 'FCFA',
          days_late: 10,
          calculated_at: new Date('2026-04-15'),
          created_at: new Date('2026-04-15'),
          is_manual_override: true,
          override_reason: `Justificatif ${'/uploads/documents/tenant-a/penalites/geste.pdf'}`,
          created_by_user_id: 'user-agent'
        }
      ],
      lease: { id: LEASE, lease_number: 'BAIL-1', property: { id: P1, address: 'Cocody' } }
    });
    mockPrisma.rentalPayment.rows.push({
      id: id(53),
      tenant_id: TENANT_A,
      lease_id: LEASE,
      status: 'SUCCESS',
      amount: 40000,
      currency: 'FCFA',
      method: 'MOBILE_MONEY',
      succeeded_at: new Date('2026-04-10'),
      psp_reference: 'REF-1',
      mm_phone: '+2250700000000',
      treasury_account_id: id(54),
      idempotency_key: 'idem-1',
      raw_event_payload: { secret: 'x' },
      created_by_user_id: 'user-agent',
      allocations: [{ id: id(55), installment_id: INSTALLMENT, amount: 40000, currency: 'FCFA', tenant_id: TENANT_A }]
    });

    const data = await expectClean(USER_AWA, `/api/portal/tenant/installments/${INSTALLMENT}`);
    const penalty = data.installment.penalties[0];
    expect(penalty).toMatchObject({ id: id(52), amount: 5000, days_late: 10 });
    expect(penalty).not.toHaveProperty('override_reason');
    expect(penalty).not.toHaveProperty('created_by_user_id');

    // Échéance, lignes et affectations : `select` explicite, aucun champ interne.
    expect(data.installment).not.toHaveProperty('tenant_id');
    expect(data.installment).not.toHaveProperty('invoice_id');
    expect(data.installment.items[0]).toMatchObject({
      id: id(56),
      charge_type: 'RENT',
      label: 'Loyer',
      amount: 100000
    });
    for (const key of ['tenant_id', 'installment_id', 'metadata']) {
      expect(data.installment.items[0]).not.toHaveProperty(key);
    }
    expect(data.installment.payments[0]).toMatchObject({ id: id(57), amount: 40000, currency: 'FCFA' });
    for (const key of ['tenant_id', 'payment_id', 'installment_id']) {
      expect(data.installment.payments[0]).not.toHaveProperty(key);
    }
    expect(data.installment.payments[0].payment).not.toHaveProperty('psp_transaction_id');
    const related = data.relatedPayments[0];
    expect(related).toMatchObject({ id: id(53), amount: 40000 });
    for (const key of [
      'mm_phone',
      'treasury_account_id',
      'idempotency_key',
      'raw_event_payload',
      'created_by_user_id'
    ]) {
      expect(related).not.toHaveProperty(key);
    }
  });

  it('déclaration de paiement avec preuve : ni chemin /uploads ni champs internes dans la réponse', async () => {
    // PNG minimal : l'extension et le type viennent de la signature du contenu.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64'
    );
    const res = await request(app)
      .post('/api/portal/tenant/payments/declare')
      .set('x-test-user', USER_AWA)
      .field('amount', '50000')
      .field('paymentDate', '2026-04-10')
      .field('paymentMethod', 'MOBILE_MONEY')
      .field('mobileOperator', 'ORANGE')
      .field('transactionPhone', '+2250700000000')
      .attach('proof', png, { filename: 'preuve.png', contentType: 'image/png' });

    expect(`${res.status} ${JSON.stringify(res.body)}`).toMatch(/^201 /);
    expect(findDiskPathLeaks(res.body)).toEqual([]);
    const declaration = res.body.data;
    expect(declaration).toMatchObject({ amount: 50000, status: 'PENDING', hasProof: true });
    for (const key of ['proof_file_url', 'tenant_id', 'declared_by', 'reviewed_by', 'review_notes']) {
      expect(declaration).not.toHaveProperty(key);
    }
    // La preuve est bien enregistrée côté serveur, mais ne sort pas.
    expect(mockPrisma.rentalPaymentDeclaration.rows[0].proof_file_url).toMatch(/^\/uploads\/portal\/payments\//);
  });

  it('comptes de réception (spec 048, lot Q) : ni qrFileUrl, ni empreinte, ni /uploads/', async () => {
    const account = {
      tenantId: TENANT_A,
      scope: 'AGENCY',
      syndicateId: null,
      institution: 'Wave',
      scannableWith: 'Application Wave',
      alias: '341c3e1b-8f2a-4b6d-9c1e-5a7d2f0b3c44',
      holderName: 'Agence Soleil',
      instructions: null,
      qrFileUrl: `/uploads/receiving-accounts/${TENANT_A}/qr.png`,
      qrMimeType: 'image/png',
      qrSha256: 'a'.repeat(64),
      isActive: true,
      sortOrder: 0,
      createdAt: new Date('2026-11-01'),
      updatedAt: new Date('2026-11-01')
    };
    mockPrisma.receivingAccount.rows.push({ ...account, id: id(61) }, { ...account, id: id(62), isActive: false });

    const data = await expectClean(USER_AWA, '/api/portal/tenant/receiving-accounts');
    expect(data).toEqual([
      expect.objectContaining({
        id: id(61),
        hasQr: true,
        qrPath: `/api/portal/tenant/receiving-accounts/${id(61)}/qr`
      })
    ]);
    const serialized = JSON.stringify(data);
    for (const forbidden of ['qrFileUrl', 'qrSha256', 'qrMimeType', '/uploads/', 'a'.repeat(64)]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('détail d’un ticket : pièces jointes sans URL de stockage', async () => {
    const data = await expectClean(USER_AWA, `/api/portal/tenant/maintenance/${TICKET}`);
    expect(data.attachments).toEqual([
      expect.objectContaining({
        id: id(41),
        file_name: 'fuite.jpg',
        downloadPath: `/portal/tenant/maintenance/${TICKET}/attachments/${id(41)}`
      })
    ]);
  });
});

describe('portail propriétaire — aucune réponse ne porte de chemin disque', () => {
  it('détail d’un bien : médias publics, documents décrits sans chemin ni URL', async () => {
    const data = await expectClean(USER_OUMAR, `/api/portal/owner/properties/${P1}`);
    expect(data.property.media[0].fileUrl).toBe(`/uploads/properties/${P1}/salon.jpg`);
    expect(data.property.documents[0]).toEqual(
      expect.objectContaining({ id: 'pdoc-1', fileName: 'Titre foncier.pdf', documentType: 'TITLE_DEED' })
    );
    expect(data.property.documents[0]).not.toHaveProperty('fileUrl');
  });

  it('détail d’un ticket', async () => {
    const data = await expectClean(USER_OUMAR, `/api/portal/owner/maintenance/${TICKET}`);
    expect(data.ticket.attachments[0].downloadPath).toBe(`/portal/owner/maintenance/${TICKET}/attachments/${id(41)}`);
  });

  it('documents', async () => {
    const data = await expectClean(USER_OUMAR, '/api/portal/owner/documents');
    expect(data.documents[0]).toMatchObject({
      downloadPath: `/portal/owner/documents/${id(31)}/download`,
      lease: { property: { address: 'Cocody' } }
    });
  });
});

describe('findDiskPathLeaks — le contrôle lui-même', () => {
  it('repère clés et chaînes interdites, laisse passer les médias publics', () => {
    expect(
      findDiskPathLeaks({
        a: { filePath: 'x' },
        b: 'C:\\srv\\uploads\\x.pdf',
        c: '/srv/app/uploads/maintenance/x.jpg',
        d: '/uploads/maintenance/t/k/x.jpg',
        e: '/uploads/properties/p1/documents/t.pdf',
        ok: [
          '/uploads/properties/p1/photo.jpg',
          '/uploads/properties/agency-logos/t/logo.png',
          'https://exemple.ci/reglement.pdf',
          'Titre'
        ]
      })
    ).toEqual([
      '$.a.filePath (clé interdite)',
      '$.b = C:\\srv\\uploads\\x.pdf',
      '$.c = /srv/app/uploads/maintenance/x.jpg',
      '$.d = /uploads/maintenance/t/k/x.jpg',
      '$.e = /uploads/properties/p1/documents/t.pdf'
    ]);
  });
});

// ---------------------------------------------------------------------------
// Fin de bail (spec 053, lot 7) : portails locataire et propriétaire
// ---------------------------------------------------------------------------

const TENANT_B = 'tenant-b';
const USER_OTHER = 'user-other';
const P2 = 'prop-2';
const LEASE_OWNED = id(14);
const LEASE_INSTRUCTED = id(15);
const LEASE_OTHER_PROPERTY = id(12);
const LEASE_OTHER_AGENCY = id(13);
const LEASE_ENDED_LONG_AGO = id(16);
const LEASE_CLOSED = id(17);
const CASE_OWNED = id(301);
const CASE_OTHER_PROPERTY = id(302);
const CASE_OTHER_AGENCY = id(303);
const CASE_CLOSED = id(304);

const LEASE_ATTACHMENT = '/uploads/rental/lease-attachments/tenant-a/piece-interne.pdf';
const DISK_FILE = `${DISK}\\rental\\tenant-a\\interne.pdf`;

const DAY_MS = 24 * 3600 * 1000;
/** Minuit UTC, `offset` jours à partir d'aujourd'hui. */
function day(offset: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + offset * DAY_MS);
}
const keysOf = (value: any) => Object.keys(value).sort();

const OWNER_LEASE_ENDING_KEYS = [
  'canInstruct',
  'daysRemaining',
  'endDate',
  'instruction',
  'leaseId',
  'leaseNumber',
  'noticeDeadline',
  'propertyTitle',
  'renewalMode',
  'renterName',
  'situation'
].sort();

/** Ligne de bail complète : tous les champs que lisent les portails, y compris des champs internes. */
function leaseRow(over: Record<string, any>) {
  const propertyId = over.property_id ?? P1;
  return {
    id: id(99),
    tenant_id: TENANT_A,
    property_id: propertyId,
    status: 'ACTIVE',
    lease_number: 'BAIL-2',
    lease_type: 'HABITATION',
    renewal_mode: 'TACIT',
    start_date: new Date('2024-01-01'),
    end_date: day(120),
    duration_months: 12,
    renewal_term_months: 12,
    landlord_notice_months: 3,
    tenant_notice_months: 3,
    owner_instruction: null,
    owner_instruction_end_date: null,
    owner_instruction_at: null,
    owner_instruction_note: null,
    auto_renewal_blocked_reason: null,
    keys_returned_at: null,
    closed_at: null,
    primary_renter_client_id: 'tc-awa',
    owner_client_id: null,
    currency: 'FCFA',
    monthly_rent: 250000,
    property: { id: propertyId, title: propertyId === P2 ? 'Appartement Marcory' : 'Villa Cocody' },
    coRenters: [],
    ...over
  };
}

/** Document généré de fin de bail, avec ses champs internes (chemin disque, URL de stockage). */
function generatedDoc(over: Record<string, any>) {
  const leaseId = over.lease_id ?? LEASE;
  const tenantId = over.tenant_id ?? TENANT_A;
  return {
    id: id(900),
    tenant_id: TENANT_A,
    lease_id: LEASE,
    origin: 'GENERATED',
    status: 'FINAL',
    visible_to_tenant: true,
    visible_to_owner: true,
    generated_doc_type: 'LEASE_END_CERTIFICATE',
    document_number: 'ACC-2026-001',
    title: 'Document de fin de bail',
    mime_type: 'application/pdf',
    file_path: '/srv/immotopia/storage/documents/tenant-a/ACC-2026-001.pdf',
    file_url: '/uploads/documents/tenant-a/ACC-2026-001.pdf',
    file_key: 'tenant-a/ACC-2026-001.pdf',
    notice_id: null,
    exit_id: null,
    legal_case_id: null,
    created_at: new Date('2026-12-01'),
    ...over,
    lease: { id: leaseId, tenant_id: tenantId, property_id: leaseId === LEASE_OTHER_PROPERTY ? P2 : P1 }
  };
}

function legalPartner(name: string) {
  return {
    id: id(700),
    name,
    phone: '+2250102030405',
    email: `${name.toLowerCase().replace(/\s/g, '.')}@etude.ci`,
    address: 'Plateau, Abidjan'
  };
}

function legalCaseRow(over: Record<string, any>, lease: Record<string, any>) {
  return {
    id: id(399),
    tenantId: TENANT_A,
    leaseId: LEASE_OWNED,
    reference: 'CTX-2026-0001',
    reason: 'UNPAID_RENT',
    track: 'HABITATION',
    procedureVersion: 'CI-2026-12-14',
    status: 'OPEN',
    phase: 'PRELIMINARY',
    currentStepCode: 'REMINDERS',
    nextDeadline: new Date('2027-01-15'),
    outcome: null,
    ownerConsentStatus: 'PENDING',
    ownerConsentNote: 'Note de consentement interne',
    bailiffPartnerId: id(700),
    lawyerPartnerId: id(701),
    bailiff: legalPartner('Maître Koné Commissaire'),
    lawyer: legalPartner('Maître Diallo Avocat'),
    court: 'Tribunal de première instance d’Abidjan-Plateau',
    docketNumber: 'RG 123/2026',
    closingNote: 'Clôture : accord amiable négocié en interne.',
    provisionRequestedAmount: 75000,
    claimAtOpening: 500000,
    claimBreakdownAtOpening: { rent: '500000.00' },
    journal: [{ id: id(800), kind: 'NOTE', data: { texte: 'Journal interne' }, userId: 'user-agent' }],
    openedByUserId: 'user-agent',
    lease: { property_id: P1, currency: 'FCFA', ...lease },
    ...over
  };
}

function legalStep(over: Record<string, any>) {
  return {
    id: id(500),
    tenantId: TENANT_A,
    legalCaseId: CASE_OWNED,
    code: 'REMINDERS',
    phase: 'AMICABLE',
    position: 1,
    status: 'DONE',
    dueDate: new Date('2026-12-20'),
    doneAt: new Date('2026-12-18T10:00:00Z'),
    doneByUserId: 'user-agent',
    note: 'Note interne de l’étape : le locataire est de mauvaise foi.',
    data: { secret: 'donnée libre interne' },
    ...over
  };
}

function legalCost(over: Record<string, any>) {
  return {
    id: id(520),
    tenantId: TENANT_A,
    legalCaseId: CASE_OWNED,
    nature: 'BAILIFF_FEE',
    label: 'Frais internes',
    amount: 120000,
    currency: 'FCFA',
    recoverableFromTenant: true,
    recoveredAmount: 0,
    receiptDocumentId: id(930),
    createdByUserId: 'user-agent',
    ...over
  };
}

function seedLeaseEnding() {
  // Réglages de l'agence : aucune ligne, donc les valeurs par défaut.
  mockPrisma.tenantClient.rows.find((r: any) => r.id === 'tc-awa')!.user = {
    email: 'awa@example.com',
    fullName: 'Awa Traoré'
  };
  Object.assign(mockPrisma.rentalLease.rows[0], {
    lease_type: 'HABITATION',
    renewal_mode: 'TACIT',
    tenant_notice_months: 3,
    end_date: day(150),
    closed_at: null,
    // Une vraie ligne Prisma porte tous ces champs (null, jamais `undefined`).
    lease_number: 'BAIL-1',
    start_date: new Date('2024-01-01'),
    duration_months: 12,
    renewal_term_months: 12,
    landlord_notice_months: 3,
    owner_instruction: null,
    owner_instruction_end_date: null,
    owner_instruction_at: null,
    owner_instruction_note: null,
    auto_renewal_blocked_reason: null,
    keys_returned_at: null
  });

  mockPrisma.property.rows.push({
    id: P2,
    tenantId: TENANT_A,
    ownerUserId: USER_OTHER,
    title: 'Appartement Marcory',
    address: 'Marcory'
  });

  mockPrisma.rentalLease.rows.push(
    leaseRow({ id: LEASE_OWNED, lease_number: 'BAIL-OWN', end_date: day(120) }),
    leaseRow({
      id: LEASE_INSTRUCTED,
      lease_number: 'BAIL-INS',
      end_date: day(200),
      owner_instruction: 'RENEW',
      owner_instruction_end_date: day(200),
      owner_instruction_at: new Date('2026-12-10T09:30:00Z'),
      owner_instruction_note: 'Merci de reconduire.'
    }),
    leaseRow({ id: LEASE_OTHER_PROPERTY, lease_number: 'BAIL-P2', property_id: P2 }),
    leaseRow({ id: LEASE_OTHER_AGENCY, lease_number: 'BAIL-B', tenant_id: TENANT_B }),
    leaseRow({ id: LEASE_ENDED_LONG_AGO, lease_number: 'BAIL-OLD', status: 'ENDED', end_date: day(-700) }),
    leaseRow({ id: LEASE_CLOSED, lease_number: 'BAIL-CLOS', status: 'ENDED', end_date: day(-10), closed_at: day(-5) })
  );

  leaseEndingModels.legalCase.rows.push(
    legalCaseRow({ id: CASE_OWNED }, { lease_number: 'BAIL-OWN', property: { title: 'Villa Cocody' } }),
    legalCaseRow(
      { id: CASE_OTHER_PROPERTY, leaseId: LEASE_OTHER_PROPERTY, reference: 'CTX-2026-0002' },
      { lease_number: 'BAIL-P2', property_id: P2, property: { title: 'Appartement Marcory' } }
    ),
    legalCaseRow(
      { id: CASE_OTHER_AGENCY, tenantId: TENANT_B, leaseId: LEASE_OTHER_AGENCY, reference: 'CTX-2026-0001' },
      { lease_number: 'BAIL-B', property: { title: 'Villa Cocody' } }
    ),
    legalCaseRow(
      { id: CASE_CLOSED, reference: 'CTX-2026-0003', status: 'CLOSED' },
      { lease_number: 'BAIL-OWN', property: { title: 'Villa Cocody' } }
    )
  );

  leaseEndingModels.legalCaseStep.rows.push(
    legalStep({ id: id(501), position: 2, status: 'IN_PROGRESS', code: 'FORMAL_NOTICE', doneAt: null }),
    legalStep({ id: id(502), position: 1 }),
    legalStep({ id: id(503), position: 3, status: 'NOT_APPLICABLE', code: 'PAYMENT_PLAN' }),
    legalStep({ id: id(504), legalCaseId: CASE_OTHER_PROPERTY, position: 1 }),
    legalStep({ id: id(505), tenantId: TENANT_B, position: 1 })
  );
  leaseEndingModels.legalCaseHearing.rows.push(
    {
      id: id(510),
      tenantId: TENANT_A,
      legalCaseId: CASE_OWNED,
      scheduledAt: new Date('2027-02-10T08:30:00Z'),
      court: 'Tribunal interne',
      chamber: 'Chambre 3',
      purpose: 'Objet interne',
      result: 'PENDING',
      resultNote: 'Note de résultat interne : l’avocat estime nos chances faibles.',
      createdByUserId: 'user-agent'
    },
    {
      id: id(511),
      tenantId: TENANT_A,
      legalCaseId: CASE_OTHER_PROPERTY,
      scheduledAt: new Date('2027-03-10T08:30:00Z'),
      result: 'PENDING',
      resultNote: 'autre dossier'
    }
  );
  leaseEndingModels.legalCaseCost.rows.push(
    legalCost({ id: id(521), amount: 120000 }),
    legalCost({ id: id(522), amount: 30000 }),
    legalCost({ id: id(523), amount: 999999, label: 'Frais non récupérable', recoverableFromTenant: false }),
    legalCost({ id: id(524), legalCaseId: CASE_OTHER_PROPERTY, amount: 777777 })
  );

  // Fiche de suivi du dossier : seule la plus récente des fiches générées ET visibles sort.
  mockPrisma.rentalDocument.rows.push(
    generatedDoc({
      id: id(910),
      lease_id: LEASE_OWNED,
      legal_case_id: CASE_OWNED,
      generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
      created_at: new Date('2026-12-05')
    }),
    generatedDoc({
      id: id(911),
      lease_id: LEASE_OWNED,
      legal_case_id: CASE_OWNED,
      generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
      visible_to_owner: false,
      created_at: new Date('2026-12-09')
    }),
    generatedDoc({
      id: id(912),
      lease_id: LEASE_OWNED,
      legal_case_id: CASE_OWNED,
      generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
      origin: 'UPLOADED',
      file_path: null,
      file_url: LEASE_ATTACHMENT,
      created_at: new Date('2026-12-10')
    })
  );
}

describe('portails fin de bail (spec 053) — aucune fuite de chemin ni de champ interne', () => {
  beforeEach(seedLeaseEnding);

  describe('portail locataire : GET /lease-ending', () => {
    const NOTICE = id(101);
    const ACK = id(201);
    const EXIT = id(401);
    const CERT = id(202);

    beforeEach(() => {
      const notice = (over: Record<string, any>) => ({
        id: id(199),
        tenantId: TENANT_A,
        leaseId: LEASE,
        kind: 'TENANT_NOTICE',
        status: 'NOTIFIED',
        requestedEffectiveDate: new Date('2027-03-31'),
        effectiveDate: new Date('2027-03-31'),
        isLate: false,
        receivedAt: new Date('2026-12-10'),
        createdAt: new Date('2026-12-10'),
        origin: 'TENANT_PORTAL',
        deliveryMethod: 'PORTAL',
        reason: 'TENANT_DEPARTURE',
        reasonDetails: 'Mutation professionnelle',
        internalNote: 'Note interne du gestionnaire',
        data: { secret: 'interne' },
        createdByUserId: USER_AWA,
        file_path: DISK_FILE,
        file_url: LEASE_ATTACHMENT,
        ...over
      });
      leaseEndingModels.leaseNotice.rows.push(
        notice({ id: NOTICE }),
        notice({ id: id(102), status: 'DRAFT', createdAt: new Date('2026-12-11') }),
        notice({ id: id(103), leaseId: LEASE_OTHER_PROPERTY }),
        notice({ id: id(104), tenantId: TENANT_B }),
        notice({ id: id(105), kind: 'LANDLORD_NOTICE' })
      );
      leaseEndingModels.leaseExit.rows.push(
        {
          id: EXIT,
          tenantId: TENANT_A,
          leaseId: LEASE,
          status: 'COMPLETED',
          openedAt: new Date('2026-12-12'),
          keysReturnedAt: new Date('2027-03-31T10:00:00Z'),
          depositRefundDeadline: new Date('2027-05-30'),
          deductionsTotal: 45000,
          closingNote: 'Retenues internes : dégâts sur la porte.',
          file_path: DISK_FILE
        },
        {
          id: id(402),
          tenantId: TENANT_A,
          leaseId: LEASE,
          status: 'CANCELED',
          openedAt: new Date('2026-12-20'),
          keysReturnedAt: null,
          depositRefundDeadline: null
        }
      );
      leaseEndingModels.leaseInspection.rows.push({
        id: id(403),
        tenantId: TENANT_A,
        leaseId: LEASE,
        type: 'EXIT',
        inspectionDate: new Date('2027-03-30T09:00:00Z'),
        notes: 'Notes internes de l’état des lieux',
        file_path: DISK_FILE
      });
      mockPrisma.rentalDocument.rows.push(
        generatedDoc({
          id: ACK,
          generated_doc_type: 'TENANT_NOTICE_ACKNOWLEDGMENT',
          notice_id: NOTICE,
          created_at: new Date('2026-12-10')
        }),
        // Plus récents, mais jamais exposés : pièce déposée, document non visible, brouillon.
        generatedDoc({
          id: id(203),
          generated_doc_type: 'TENANT_NOTICE_ACKNOWLEDGMENT',
          notice_id: NOTICE,
          origin: 'UPLOADED',
          file_path: null,
          file_url: LEASE_ATTACHMENT,
          created_at: new Date('2026-12-15')
        }),
        generatedDoc({
          id: id(204),
          generated_doc_type: 'TENANT_NOTICE_ACKNOWLEDGMENT',
          notice_id: NOTICE,
          visible_to_tenant: false,
          created_at: new Date('2026-12-16')
        }),
        generatedDoc({
          id: id(205),
          generated_doc_type: 'TENANT_NOTICE_ACKNOWLEDGMENT',
          notice_id: NOTICE,
          status: 'DRAFT',
          created_at: new Date('2026-12-17')
        }),
        generatedDoc({
          id: CERT,
          generated_doc_type: 'LEASE_END_CERTIFICATE',
          exit_id: EXIT,
          created_at: new Date('2027-03-31')
        }),
        generatedDoc({
          id: id(206),
          generated_doc_type: 'LEASE_END_CERTIFICATE',
          exit_id: EXIT,
          origin: 'UPLOADED',
          file_path: null,
          file_url: LEASE_ATTACHMENT,
          created_at: new Date('2027-04-01')
        })
      );
    });

    it('préavis notifié avec accusé et sortie terminée avec attestation : formes exactes, liens de téléchargement', async () => {
      mockPrisma.rentalLease.rows[0].end_date = new Date('2027-06-30');
      const data = await expectClean(USER_AWA, '/api/portal/tenant/lease-ending');

      expect(keysOf(data)).toEqual(
        [
          'canSubmitNotice',
          'endDate',
          'exit',
          'latestNoticeDateForEnd',
          'notices',
          'renewalMode',
          'tenantNoticeMonths'
        ].sort()
      );
      expect(data).toMatchObject({
        endDate: '2027-06-30',
        renewalMode: 'TACIT',
        tenantNoticeMonths: 3,
        latestNoticeDateForEnd: '2027-03-30',
        canSubmitNotice: false
      });

      // Un seul préavis : ni le brouillon, ni celui d'un autre bail, d'une autre agence ou du bailleur.
      expect(data.notices).toHaveLength(1);
      expect(keysOf(data.notices[0])).toEqual(
        [
          'acknowledgment',
          'effectiveDate',
          'id',
          'isLate',
          'kind',
          'receivedAt',
          'requestedEffectiveDate',
          'status'
        ].sort()
      );
      expect(data.notices[0]).toMatchObject({ id: NOTICE, kind: 'TENANT_NOTICE', status: 'NOTIFIED', isLate: false });
      expect(data.notices[0].acknowledgment).toEqual({
        documentId: ACK,
        downloadPath: `/portal/tenant/lease-ending/documents/${ACK}/download`
      });

      expect(keysOf(data.exit)).toEqual(
        ['depositRefundDeadline', 'endCertificate', 'exitInspectionAt', 'keysReturnedAt', 'status'].sort()
      );
      expect(data.exit).toMatchObject({ status: 'COMPLETED', depositRefundDeadline: '2027-05-30' });
      expect(data.exit.endCertificate).toEqual({
        documentId: CERT,
        downloadPath: `/portal/tenant/lease-ending/documents/${CERT}/download`
      });

      const serialized = JSON.stringify(data);
      for (const forbidden of [
        'internalNote',
        'Note interne',
        'Retenues internes',
        'deductionsTotal',
        'Notes internes',
        'reasonDetails',
        'Mutation professionnelle',
        'file_url',
        'lease-attachments'
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    });

    it('sans préavis ni sortie : formes stables, dépôt possible', async () => {
      leaseEndingModels.leaseNotice.rows = [];
      leaseEndingModels.leaseExit.rows = [];
      leaseEndingModels.leaseNotice.rows = [];
      leaseEndingModels.leaseExit.rows = [];
      const data = await expectClean(USER_AWA, '/api/portal/tenant/lease-ending');
      expect(data.notices).toEqual([]);
      expect(data.exit).toBeNull();
      expect(data.canSubmitNotice).toBe(true);
    });

    it('un compte sans bail locataire (propriétaire) est refusé', async () => {
      const res = await request(app).get('/api/portal/tenant/lease-ending').set('x-test-user', USER_OUMAR);
      expect(res.status).toBe(403);
      expect(findDiskPathLeaks(res.body)).toEqual([]);
    });
  });

  describe('portail propriétaire : GET /lease-endings', () => {
    it('baux de ses biens seulement, formes exactes, aucun champ interne', async () => {
      const data = await expectClean(USER_OUMAR, '/api/portal/owner/lease-endings');

      // Ni le bail d'un autre bien, ni celui d'une autre agence (même bien), ni l'échu ancien, ni le clos.
      expect(data.map((item: any) => item.leaseId)).toEqual([LEASE_OWNED, LEASE, LEASE_INSTRUCTED]);
      for (const item of data) expect(keysOf(item)).toEqual(OWNER_LEASE_ENDING_KEYS);

      // Bail avec un dossier contentieux ouvert : situation « en contentieux », pas d'instruction attendue.
      expect(data[0]).toMatchObject({
        leaseNumber: 'BAIL-OWN',
        propertyTitle: 'Villa Cocody',
        renterName: 'Awa Traoré',
        renewalMode: 'TACIT',
        situation: 'IN_LITIGATION',
        instruction: null,
        canInstruct: false
      });
      expect(data[1]).toMatchObject({ leaseNumber: 'BAIL-1', instruction: null, canInstruct: true });
      expect(keysOf(data[2].instruction)).toEqual(['at', 'note', 'value']);
      expect(data[2].instruction).toEqual({
        value: 'RENEW',
        at: '2026-12-10T09:30:00.000Z',
        note: 'Merci de reconduire.'
      });

      const serialized = JSON.stringify(data);
      for (const forbidden of [
        'monthly_rent',
        'tc-awa',
        'awa@example.com',
        'primary_renter_client_id',
        'BAIL-P2',
        'BAIL-B'
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    });

    it('un locataire (compte sans rôle propriétaire) est refusé : 403', async () => {
      for (const path of ['/lease-endings', '/legal-cases', `/legal-cases/${CASE_OWNED}`]) {
        const res = await request(app).get(`/api/portal/owner${path}`).set('x-test-user', USER_AWA);
        expect(`${path} ${res.status}`).toBe(`${path} 403`);
        expect(findDiskPathLeaks(res.body)).toEqual([]);
      }
    });

    it('sans authentification : 401', async () => {
      const res = await request(app).get('/api/portal/owner/lease-endings');
      expect(res.status).toBe(401);
    });
  });

  describe('portail propriétaire : dossiers contentieux', () => {
    const SUMMARY_KEYS = [
      'costsTotal',
      'currency',
      'currentClaim',
      'currentStepLabel',
      'followupSheet',
      'id',
      'leaseNumber',
      'nextDeadline',
      'ownerConsentStatus',
      'phase',
      'propertyTitle',
      'reference'
    ].sort();
    const INTERNAL = [
      'bailiff',
      'lawyer',
      'Koné',
      'Diallo',
      '+2250102030405',
      '@etude.ci',
      'Plateau, Abidjan',
      'Note interne',
      'donnée libre',
      'Note de résultat',
      'Clôture',
      'closingNote',
      'resultNote',
      'Tribunal',
      'court',
      'docketNumber',
      'RG 123/2026',
      'Journal interne',
      'journal',
      'Frais non récupérable',
      '999999',
      'Note de consentement',
      'provisionRequestedAmount',
      'Awa',
      'tc-awa'
    ];

    it('liste : ses dossiers ouverts seulement, clés exactes, frais récupérables seuls, fiche de suivi par lien', async () => {
      const data = await expectClean(USER_OUMAR, '/api/portal/owner/legal-cases');

      expect(data).toHaveLength(1);
      expect(keysOf(data[0])).toEqual(SUMMARY_KEYS);
      expect(data[0]).toMatchObject({
        id: CASE_OWNED,
        reference: 'CTX-2026-0001',
        leaseNumber: 'BAIL-OWN',
        propertyTitle: 'Villa Cocody',
        phase: 'PRELIMINARY',
        nextDeadline: '2027-01-15',
        costsTotal: '150000.00',
        currentClaim: '150000.00',
        currency: 'FCFA',
        ownerConsentStatus: 'PENDING'
      });
      expect(typeof data[0].currentStepLabel).toBe('string');
      expect(data[0].currentStepLabel).not.toBe('REMINDERS');
      expect(data[0].followupSheet).toEqual({
        documentId: id(910),
        downloadPath: `/portal/owner/lease-ending/documents/${id(910)}/download`
      });

      const serialized = JSON.stringify(data);
      for (const forbidden of INTERNAL) expect(serialized).not.toContain(forbidden);
    });

    it('détail : clés exactes, étapes et audiences sans note, sans coordonnée ni journal', async () => {
      const data = await expectClean(USER_OUMAR, `/api/portal/owner/legal-cases/${CASE_OWNED}`);

      expect(keysOf(data)).toEqual([...SUMMARY_KEYS, 'hearings', 'steps'].sort());
      expect(data).toMatchObject({ id: CASE_OWNED, costsTotal: '150000.00' });
      expect(data.followupSheet.downloadPath).toBe(`/portal/owner/lease-ending/documents/${id(910)}/download`);

      // Étape non applicable absente, ordre de la trame.
      expect(data.steps).toHaveLength(2);
      for (const item of data.steps) expect(keysOf(item)).toEqual(['doneAt', 'dueDate', 'label', 'phase', 'status']);
      expect(data.steps.map((s: any) => s.status)).toEqual(['DONE', 'IN_PROGRESS']);
      expect(data.steps[0]).toMatchObject({ dueDate: '2026-12-20', doneAt: '2026-12-18T10:00:00.000Z' });

      expect(data.hearings).toEqual([{ scheduledAt: '2027-02-10T08:30:00.000Z', result: 'PENDING' }]);

      const serialized = JSON.stringify(data);
      for (const forbidden of INTERNAL) expect(serialized).not.toContain(forbidden);
    });

    it('un dossier hors périmètre, d’une autre agence, inexistant ou mal formé : la même 404', async () => {
      const bodies: any[] = [];
      for (const caseId of [CASE_OTHER_PROPERTY, CASE_OTHER_AGENCY, id(999), 'pas-un-identifiant', '12345']) {
        const res = await request(app).get(`/api/portal/owner/legal-cases/${caseId}`).set('x-test-user', USER_OUMAR);
        expect(`${caseId} ${res.status}`).toBe(`${caseId} 404`);
        expect(findDiskPathLeaks(res.body)).toEqual([]);
        bodies.push(res.body);
      }
      expect(bodies[0].message).toBe('Dossier contentieux introuvable.');
      for (const body of bodies) expect(body).toEqual(bodies[0]);
    });

    it('un dossier clos reste hors de la liste', async () => {
      const data = await expectClean(USER_OUMAR, '/api/portal/owner/legal-cases');
      expect(data.map((c: any) => c.id)).not.toContain(CASE_CLOSED);
    });
  });

  describe('téléchargement des documents de fin de bail', () => {
    const OWN_DOC = id(920);

    beforeEach(() => {
      mockGetDocumentFile.mockClear();
      mockPrisma.rentalDocument.rows.push(
        generatedDoc({ id: OWN_DOC, lease_id: LEASE }),
        generatedDoc({ id: id(921), lease_id: LEASE, visible_to_tenant: false, visible_to_owner: false }),
        generatedDoc({ id: id(922), lease_id: LEASE, origin: 'UPLOADED', file_path: null, file_url: LEASE_ATTACHMENT }),
        generatedDoc({ id: id(923), lease_id: LEASE, status: 'DRAFT' }),
        generatedDoc({ id: id(924), lease_id: LEASE_OTHER_PROPERTY }),
        generatedDoc({ id: id(925), lease_id: LEASE_OTHER_AGENCY, tenant_id: TENANT_B }),
        generatedDoc({ id: id(926), lease_id: LEASE_OWNED, visible_to_owner: false }),
        generatedDoc({ id: id(927), lease_id: LEASE_OWNED })
      );
    });

    function expectHeadersClean(res: request.Response) {
      expect(findDiskPathLeaks(Object.values(res.headers))).toEqual([]);
      expect(String(res.headers['content-disposition'])).toBe("attachment; filename*=UTF-8''ACC-2026-001.pdf");
      const headers = JSON.stringify(res.headers);
      for (const fragment of ['/srv/', 'storage', 'uploads', 'D:', 'immotopia']) {
        expect(headers).not.toContain(fragment);
      }
    }

    async function expectSame404(role: 'tenant' | 'owner', userId: string, ids: string[]) {
      const bodies: any[] = [];
      for (const documentId of ids) {
        const res = await request(app)
          .get(`/api/portal/${role}/lease-ending/documents/${documentId}/download`)
          .set('x-test-user', userId);
        expect(`${documentId} ${res.status}`).toBe(`${documentId} 404`);
        expect(findDiskPathLeaks(res.body)).toEqual([]);
        bodies.push(res.body);
      }
      expect(bodies[0].message).toBe('Document introuvable.');
      for (const body of bodies) expect(body).toEqual(bodies[0]);
      expect(mockGetDocumentFile).not.toHaveBeenCalled();
      return bodies[0];
    }

    it('locataire : document généré, final et visible de son bail → 200, aucun chemin dans les en-têtes', async () => {
      const res = await request(app)
        .get(`/api/portal/tenant/lease-ending/documents/${OWN_DOC}/download`)
        .set('x-test-user', USER_AWA);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/pdf/);
      expectHeadersClean(res);
      expect(mockGetDocumentFile).toHaveBeenCalledWith(TENANT_A, OWN_DOC, { ignoreLitigationScope: true });
    });

    it('propriétaire : document généré, final et visible d’un de ses baux → 200, aucun chemin dans les en-têtes', async () => {
      const res = await request(app)
        .get(`/api/portal/owner/lease-ending/documents/${id(927)}/download`)
        .set('x-test-user', USER_OUMAR);
      expect(res.status).toBe(200);
      expectHeadersClean(res);
      expect(mockGetDocumentFile).toHaveBeenCalledWith(TENANT_A, id(927), { ignoreLitigationScope: true });
    });

    it('locataire : non visible, déposé, brouillon, autre bail, autre agence, inconnu, mal formé → la même 404', async () => {
      await expectSame404('tenant', USER_AWA, [
        id(921),
        id(922),
        id(923),
        id(924),
        id(925),
        id(927),
        id(999),
        'pas-un-guid',
        '42'
      ]);
    });

    it('propriétaire : non visible, déposé, brouillon, autre bien, autre agence, inconnu, mal formé → la même 404', async () => {
      await expectSame404('owner', USER_OUMAR, [
        id(921),
        id(922),
        id(923),
        id(924),
        id(925),
        id(926),
        id(999),
        'pas-un-guid',
        '42'
      ]);
    });

    it('les 404 du locataire et du propriétaire portent le même corps', async () => {
      const tenant = await expectSame404('tenant', USER_AWA, [id(999)]);
      const owner = await expectSame404('owner', USER_OUMAR, [id(999)]);
      expect(owner).toEqual(tenant);
    });
  });

  describe('écritures du portail propriétaire', () => {
    it('instruction sur un bail d’un autre bien, d’une autre agence, inexistant ou mal formé : 404', async () => {
      const bodies: any[] = [];
      for (const leaseId of [LEASE_OTHER_PROPERTY, LEASE_OTHER_AGENCY, id(999), 'pas-un-guid']) {
        const res = await request(app)
          .post(`/api/portal/owner/leases/${leaseId}/instruction`)
          .set('x-test-user', USER_OUMAR)
          .send({ value: 'RENEW' });
        expect(`${leaseId} ${res.status}`).toBe(`${leaseId} 404`);
        bodies.push(res.body);
      }
      expect(bodies[0].message).toBe('Bail introuvable.');
      for (const body of bodies) expect(body).toEqual(bodies[0]);
      for (const leaseId of [LEASE_OTHER_PROPERTY, LEASE_OTHER_AGENCY]) {
        expect(mockPrisma.rentalLease.rows.find((r: any) => r.id === leaseId)!.owner_instruction).toBeNull();
      }
    });

    it('instruction : champ inconnu, valeur hors liste ou corps vide : 400, rien d’écrit', async () => {
      for (const payload of [{ value: 'RENEW', surprise: true }, { value: 'AUTRE' }, {}]) {
        const res = await request(app)
          .post(`/api/portal/owner/leases/${LEASE_OWNED}/instruction`)
          .set('x-test-user', USER_OUMAR)
          .send(payload);
        expect(`${JSON.stringify(payload)} ${res.status}`).toBe(`${JSON.stringify(payload)} 400`);
      }
      expect(mockPrisma.rentalLease.rows.find((r: any) => r.id === LEASE_OWNED)!.owner_instruction).toBeNull();
    });

    it('instruction valide dans le périmètre : réponse OwnerLeaseEnding sans fuite', async () => {
      const res = await request(app)
        .post(`/api/portal/owner/leases/${LEASE}/instruction`)
        .set('x-test-user', USER_OUMAR)
        .send({ value: 'AGENCY_DECIDES' });
      expect(`${res.status} ${JSON.stringify(res.body)}`).toMatch(/^200 /);
      expect(findDiskPathLeaks(res.body)).toEqual([]);
      expect(keysOf(res.body.data)).toEqual(OWNER_LEASE_ENDING_KEYS);
      expect(res.body.data.instruction).toMatchObject({ value: 'AGENCY_DECIDES', note: null });
      expect(res.body.data.canInstruct).toBe(false);
    });

    it('accord sans confirm: true (absent, faux, champ inconnu, décision invalide) : 400, rien d’écrit', async () => {
      for (const payload of [
        { decision: 'GRANTED' },
        { decision: 'GRANTED', confirm: false },
        { decision: 'GRANTED', confirm: true, surprise: 1 },
        { decision: 'PEUT-ETRE', confirm: true }
      ]) {
        const res = await request(app)
          .post(`/api/portal/owner/legal-cases/${CASE_OWNED}/consent`)
          .set('x-test-user', USER_OUMAR)
          .send(payload);
        expect(`${JSON.stringify(payload)} ${res.status}`).toBe(`${JSON.stringify(payload)} 400`);
      }
      expect(leaseEndingModels.legalCase.rows.find((r: any) => r.id === CASE_OWNED)!.ownerConsentStatus).toBe(
        'PENDING'
      );
    });

    it('accord sur un dossier hors périmètre, d’une autre agence, inexistant ou mal formé : 404', async () => {
      const bodies: any[] = [];
      for (const caseId of [CASE_OTHER_PROPERTY, CASE_OTHER_AGENCY, id(999), 'pas-un-guid']) {
        const res = await request(app)
          .post(`/api/portal/owner/legal-cases/${caseId}/consent`)
          .set('x-test-user', USER_OUMAR)
          .send({ decision: 'GRANTED', confirm: true });
        expect(`${caseId} ${res.status}`).toBe(`${caseId} 404`);
        bodies.push(res.body);
      }
      expect(bodies[0].message).toBe('Dossier contentieux introuvable.');
      for (const body of bodies) expect(body).toEqual(bodies[0]);
      for (const caseId of [CASE_OTHER_PROPERTY, CASE_OTHER_AGENCY]) {
        expect(leaseEndingModels.legalCase.rows.find((r: any) => r.id === caseId)!.ownerConsentStatus).toBe('PENDING');
      }
    });

    it('un locataire sur une route d’écriture propriétaire : 403', async () => {
      const instruction = await request(app)
        .post(`/api/portal/owner/leases/${LEASE_OWNED}/instruction`)
        .set('x-test-user', USER_AWA)
        .send({ value: 'RENEW' });
      expect(instruction.status).toBe(403);
      const consent = await request(app)
        .post(`/api/portal/owner/legal-cases/${CASE_OWNED}/consent`)
        .set('x-test-user', USER_AWA)
        .send({ decision: 'GRANTED', confirm: true });
      expect(consent.status).toBe(403);
    });
  });
});
