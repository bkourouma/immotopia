/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 5 : génération des 20 types de documents de fin de bail sur un jeu de
 * données COMPLET (critère d'acceptation 9). Base en mémoire (vrais filtres `where`),
 * modèles DOCX réels rendus par le vrai moteur ; seuls le stockage du fichier, la
 * résolution du modèle et la signature sont simulés.
 */
import { promises as fsPromises } from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import {
  AGENCY,
  IDS,
  OTHER_AGENCY,
  USER,
  createLeaseEndingDb,
  day,
  seedLeaseEndingData
} from '../helpers/lease-ending-db';

const mockDb = createLeaseEndingDb();
seedLeaseEndingData(mockDb);
const mockPermissions = new Set<string>(['RENTAL_LITIGATION_MANAGE', 'RENTAL_DOCUMENTS_EDIT']);

jest.mock('../../src/utils/database', () => ({ prisma: mockDb }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({
  ...jest.requireActual('../../src/services/audit-service'),
  logAuditEvent: jest.fn()
}));
jest.mock('../../src/services/permission-service', () => ({
  ...jest.requireActual('../../src/services/permission-service'),
  hasPermission: jest.fn(async (_userId: string, key: string) => mockPermissions.has(key))
}));
jest.mock('../../src/services/document-template-service', () => {
  const { LEASE_ENDING_TEMPLATE_META } = jest.requireActual('../../src/lib/documents/lease-ending-content/meta');
  return {
    resolveTemplate: jest.fn(async (_tenantId: string, docType: string) => ({
      id: '90000000-0000-4000-8000-000000000001',
      name: LEASE_ENDING_TEMPLATE_META[docType].title,
      doc_type: docType,
      placeholders: ['AGENCE_NOM', 'LOCATAIRE_NOM', 'BAIL_NUMERO', 'BAIL_LOYER_MENSUEL'],
      file_hash_sha256: 'template-hash'
    }))
  };
});
jest.mock('../../src/services/docx-renderer', () => {
  const actual = jest.requireActual('../../src/services/docx-renderer');
  const { buildStandardTemplate } = jest.requireActual('../../src/lib/documents/docx-standard-templates');
  const { LEASE_ENDING_TEMPLATE_META } = jest.requireActual('../../src/lib/documents/lease-ending-content/meta');
  return {
    ...actual,
    // Le vrai moteur sur le vrai modèle livré ; seul l'accès au fichier du modèle est contourné.
    renderDocx: jest.fn(async (template: any, context: any) =>
      actual.renderDocxBuffer(buildStandardTemplate(LEASE_ENDING_TEMPLATE_META[template.doc_type].key), context)
    ),
    saveGeneratedDocument: jest.fn(
      async (tenantId: string, docType: string, number: string) => `/generated/${tenantId}/${docType}/${number}.docx`
    )
  };
});
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn(async () => undefined) }));
jest.mock('../../src/services/signature-service', () => ({ createSignatureRequest: jest.fn() }));
jest.mock('../../src/lib/pdf-convert', () => ({ convertDocxToPdf: jest.fn() }));

import { LEASE_ENDING_TEMPLATE_META } from '../../src/lib/documents/lease-ending-content/meta';
import { LEASE_ENDING_CONTENT } from '../../src/lib/documents/docx-lease-ending-content';
import { BULK_DOC_TYPES, listLeaseEndingDocTypes } from '../../src/lib/lease-endings/documents/doc-type-registry';
import { generateLeaseEndingDocumentsBulk } from '../../src/lib/lease-endings/documents/bulk';
import { buildLeaseEndingContext } from '../../src/lib/lease-endings/documents/context';
import { generateLeaseEndingDocument } from '../../src/lib/lease-endings/documents/generate';
import { regenerateDocument } from '../../src/services/document-generation-service';
import { cancelOpenRequestsForTarget } from '../../src/lib/signature/cancel';
import { createSignatureRequest } from '../../src/services/signature-service';
import { saveGeneratedDocument } from '../../src/services/docx-renderer';
import { getGeneratedDocumentsDir } from '../../src/utils/assets-paths';

type DocType = keyof typeof LEASE_ENDING_TEMPLATE_META;

const RESPONSE_NOTICE = '20000000-0000-4000-8000-0000000000a1';
const CLOSED_LEASE = '10000000-0000-4000-8000-0000000000c1';
const EXTRA_ATTACHMENTS = { attachmentIds: [IDS.attachmentA, IDS.attachmentB], recipientPartnerId: IDS.partnerBailiff };

interface Case {
  docType: DocType;
  prefix: string;
  source: Record<string, any>;
  tenant: boolean;
  owner: boolean;
  links: Record<string, string | null>;
}

const NO_LINKS = { notice_id: null, exit_id: null, legal_case_id: null, payment_plan_id: null };
const link = (over: Record<string, string>) => ({ ...NO_LINKS, ...over });

/** Visibilité attendue : data-model.md §6, recopiée à la main (indépendante du registre). */
const CASES: Case[] = [
  { docType: 'LEASE_END_NOTICE', prefix: 'AEB', source: {}, tenant: true, owner: true, links: NO_LINKS },
  { docType: 'OWNER_END_INSTRUCTION_REQUEST', prefix: 'DIP', source: {}, tenant: false, owner: true, links: NO_LINKS },
  {
    docType: 'RENEWAL_PROPOSAL',
    prefix: 'PRN',
    source: { extra: { proposedRent: 160000, proposedTermMonths: 24 } },
    tenant: true,
    owner: true,
    links: NO_LINKS
  },
  {
    docType: 'RENEWAL_ADDENDUM',
    prefix: 'AVR',
    source: { leaseEventId: IDS.eventRenewal },
    tenant: true,
    owner: true,
    links: NO_LINKS
  },
  {
    docType: 'LANDLORD_REPOSSESSION_NOTICE',
    prefix: 'CGR',
    source: { noticeId: IDS.noticeLandlord },
    tenant: true,
    owner: true,
    links: link({ notice_id: IDS.noticeLandlord })
  },
  {
    docType: 'NON_RENEWAL_NOTICE',
    prefix: 'NRN',
    source: { noticeId: IDS.noticeLandlord },
    tenant: true,
    owner: true,
    links: link({ notice_id: IDS.noticeLandlord })
  },
  {
    docType: 'TENANT_NOTICE_ACKNOWLEDGMENT',
    prefix: 'ARP',
    source: { noticeId: IDS.noticeTenant },
    tenant: true,
    owner: true,
    links: link({ notice_id: IDS.noticeTenant })
  },
  {
    docType: 'RENEWAL_REQUEST_RESPONSE',
    prefix: 'RDR',
    source: { noticeId: RESPONSE_NOTICE },
    tenant: true,
    owner: true,
    links: link({ notice_id: RESPONSE_NOTICE })
  },
  {
    docType: 'EXIT_INSPECTION_CONVOCATION',
    prefix: 'CES',
    source: { exitId: IDS.exit, extra: { meetingAt: '2026-11-28T09:30:00.000Z' } },
    tenant: true,
    owner: false,
    links: link({ exit_id: IDS.exit })
  },
  {
    docType: 'KEYS_HANDOVER_REPORT',
    prefix: 'PVC',
    source: { exitId: IDS.exit },
    tenant: true,
    owner: true,
    links: link({ exit_id: IDS.exit })
  },
  {
    docType: 'EXIT_FINAL_STATEMENT',
    prefix: 'DSO',
    source: { exitId: IDS.exit },
    tenant: true,
    owner: true,
    links: link({ exit_id: IDS.exit })
  },
  {
    docType: 'DEPOSIT_REFUND_LETTER',
    prefix: 'RDG',
    source: { exitId: IDS.exit },
    tenant: true,
    owner: true,
    links: link({ exit_id: IDS.exit })
  },
  {
    docType: 'LEASE_END_CERTIFICATE',
    prefix: 'AFB',
    source: { exitId: IDS.exit },
    tenant: true,
    owner: true,
    links: link({ exit_id: IDS.exit })
  },
  {
    docType: 'PAYMENT_FORMAL_NOTICE',
    prefix: 'MED',
    source: { legalCaseId: IDS.legalCase },
    tenant: true,
    owner: true,
    links: link({ legal_case_id: IDS.legalCase })
  },
  {
    docType: 'TERMINATION_REQUEST_LETTER',
    prefix: 'LDR',
    source: { noticeId: IDS.noticeTermination },
    tenant: true,
    owner: true,
    links: link({ notice_id: IDS.noticeTermination })
  },
  {
    docType: 'PAYMENT_PLAN_AGREEMENT',
    prefix: 'PAE',
    source: { paymentPlanId: IDS.plan },
    tenant: true,
    owner: true,
    links: link({ payment_plan_id: IDS.plan, legal_case_id: IDS.legalCase })
  },
  {
    docType: 'VACATE_COMMITMENT',
    prefix: 'ELL',
    source: { exitId: IDS.exit, extra: { vacateBy: '2026-12-31' } },
    tenant: true,
    owner: true,
    links: link({ exit_id: IDS.exit })
  },
  {
    docType: 'LEGAL_TRANSMITTAL_SLIP',
    prefix: 'BTJ',
    source: { legalCaseId: IDS.legalCase, extra: EXTRA_ATTACHMENTS },
    tenant: false,
    owner: false,
    links: link({ legal_case_id: IDS.legalCase })
  },
  {
    docType: 'LEGAL_CASE_FOLLOWUP_SHEET',
    prefix: 'FSD',
    source: { legalCaseId: IDS.legalCase },
    tenant: false,
    owner: true,
    links: link({ legal_case_id: IDS.legalCase })
  },
  {
    docType: 'LEASE_AMENDMENT',
    prefix: 'AVN',
    source: { leaseEventId: IDS.eventAmendment },
    tenant: true,
    owner: true,
    links: NO_LINKS
  }
];

const generate = (docType: DocType, source: Record<string, any> = {}, over: Record<string, any> = {}) =>
  generateLeaseEndingDocument({
    tenantId: AGENCY,
    actorUserId: USER,
    docType: docType as any,
    leaseId: IDS.lease,
    ...source,
    ...over
  });

function lastRenderedText(): string {
  const calls = (saveGeneratedDocument as jest.Mock).mock.calls;
  const buffer: Buffer = calls[calls.length - 1][4];
  return new PizZip(buffer)
    .file('word/document.xml')!
    .asText()
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const rowsCount = () => mockDb.rentalDocument.rows.length;
const hardDocs = () => mockDb.rentalDocument.rows.filter((r: any) => r.origin === 'GENERATED');

beforeAll(() => {
  const request = mockDb.leaseNotice.rows.find((r: any) => r.id === IDS.noticeRenewalRequest);
  mockDb.leaseNotice.rows.push({
    ...request,
    id: RESPONSE_NOTICE,
    kind: 'RENEWAL_RESPONSE',
    reason: 'RENEWAL_ACCEPTED',
    respondsToNoticeId: IDS.noticeRenewalRequest,
    proposedRent: null,
    proposedTermMonths: null
  });
  const lease = mockDb.rentalLease.rows.find((r: any) => r.id === IDS.lease);
  mockDb.rentalLease.rows.push({
    ...lease,
    id: CLOSED_LEASE,
    lease_number: 'BAIL-2026-0300',
    closed_at: day('2026-12-01')
  });
});

beforeEach(() => {
  mockPermissions.clear();
  mockPermissions.add('RENTAL_LITIGATION_MANAGE');
  mockPermissions.add('RENTAL_DOCUMENTS_EDIT');
  (createSignatureRequest as jest.Mock).mockReset();
});

describe('critère 9 : les vingt types sur un jeu de données complet', () => {
  it('couvre exactement les vingt types', () => {
    expect(new Set(CASES.map(c => c.docType))).toEqual(new Set(Object.keys(LEASE_ENDING_TEMPLATE_META)));
    expect(CASES).toHaveLength(20);
  });

  it.each(CASES)('$docType : document rendu, numéroté, rattaché, visibilité posée', async testCase => {
    const meta = LEASE_ENDING_TEMPLATE_META[testCase.docType];
    const { document, signatureRequestId } = await generate(testCase.docType, testCase.source);
    const text = lastRenderedText();

    expect(signatureRequestId).toBeNull();
    // Numéro <PRÉFIXE>-AAAA-NNNN, repris dans le document rendu.
    expect(document.document_number).toMatch(new RegExp(`^${testCase.prefix}-\\d{4}-\\d{4}$`));
    expect(text).toContain(document.document_number);
    // Rattaché au bail et à sa source, type et fichier posés.
    const stored = mockDb.rentalDocument.rows.find((r: any) => r.id === document.id);
    expect(stored).toMatchObject({
      tenant_id: AGENCY,
      lease_id: IDS.lease,
      generated_doc_type: testCase.docType,
      origin: 'GENERATED',
      status: 'FINAL',
      ...testCase.links
    });
    expect(stored.file_path).toContain(document.document_number);
    expect(stored.file_hash).toMatch(/^[0-9a-f]{64}$/);
    // Les deux booléens sont posés explicitement, jamais laissés au défaut de la base.
    expect(stored.visible_to_tenant).toBe(testCase.tenant);
    expect(stored.visible_to_owner).toBe(testCase.owner);
    // Rendu complet : aucune variable non résolue, titre, article et variables critiques.
    expect(text).not.toContain('{{');
    expect(text).not.toContain('}}');
    expect(text).toContain(meta.title.toUpperCase());
    expect(text).toContain(meta.article);
    expect(text).toContain('Agence Test');
    expect(text).toContain('Awa Koné');
    expect(text).toContain('BAIL-2026-0012');
    expect(text).toMatch(/150[\s\u00a0\u202f]000/);
    // Ligne de relecture : les six modèles sensibles seulement, en fin de corps.
    expect(text.includes('Modèle à faire relire par un juriste avant diffusion')).toBe(meta.reviewRequired);
    expect(text).not.toMatch(/huissier|déguerpissement/i);
  });

  it('chaque contexte porte les quatre variables critiques, non vides', async () => {
    for (const testCase of CASES) {
      const context = await buildLeaseEndingContext(AGENCY, testCase.docType as any, {
        leaseId: IDS.lease,
        ...testCase.source
      });
      for (const key of ['AGENCE_NOM', 'LOCATAIRE_NOM', 'BAIL_NUMERO', 'BAIL_LOYER_MENSUEL']) {
        expect(`${testCase.docType}.${key}=${String(context[key] ?? '')}`).not.toMatch(/=$/);
      }
      const empties = Object.entries(context).filter(
        ([k, v]) => (v === '' || v === null || v === undefined) && !/^(EMETTEUR_|COPROPRIETE_|LOGO_|__)/.test(k)
      );
      expect(empties).toEqual([]);
    }
  });

  it('les vingt contenus de modèles sont écrits', () => {
    for (const { key } of Object.values(LEASE_ENDING_TEMPLATE_META)) {
      expect(typeof (LEASE_ENDING_CONTENT as any)[key]).toBe('function');
    }
  });

  it('deux générations du même type reçoivent deux numéros qui se suivent', async () => {
    const first = await generate('LEASE_END_NOTICE');
    const second = await generate('LEASE_END_NOTICE');
    const n = (doc: any) => Number(String(doc.document_number).slice(-4));
    expect(n(second.document)).toBe(n(first.document) + 1);
  });
});

describe('sources absentes, d’un autre bail ou hors agence', () => {
  const NEEDS_SOURCE = CASES.filter(c => Object.keys(c.source).some(k => k !== 'extra'));
  const OTHER_LEASE_SOURCE: Record<string, any> = {
    noticeId: IDS.noticeOtherLease,
    exitId: IDS.exitOtherLease,
    legalCaseId: IDS.legalCaseOtherLease,
    paymentPlanId: IDS.planOtherLease,
    leaseEventId: IDS.eventOtherLease
  };
  const FOREIGN_SOURCE: Record<string, any> = {
    noticeId: IDS.noticeForeign,
    legalCaseId: IDS.legalCaseForeign
  };
  const swap = (source: Record<string, any>, ids: Record<string, any>) =>
    Object.fromEntries(Object.entries(source).map(([k, v]) => [k, k === 'extra' ? v : (ids[k] ?? v)]));

  it.each(NEEDS_SOURCE)('$docType : source absente = 400, rien n’est écrit', async testCase => {
    const before = rowsCount();
    const { extra } = testCase.source;
    await expect(generate(testCase.docType, extra ? { extra } : {})).rejects.toMatchObject({ statusCode: 400 });
    expect(rowsCount()).toBe(before);
  });

  it.each(NEEDS_SOURCE)('$docType : source d’un autre bail = 400', async testCase => {
    const before = rowsCount();
    await expect(generate(testCase.docType, swap(testCase.source, OTHER_LEASE_SOURCE))).rejects.toMatchObject({
      statusCode: 400
    });
    expect(rowsCount()).toBe(before);
  });

  it('source d’une autre agence = 404, comme un objet inexistant', async () => {
    const before = rowsCount();
    await expect(generate('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeForeign })).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(
      generate('LEGAL_CASE_FOLLOWUP_SHEET', swap({ legalCaseId: IDS.legalCase }, FOREIGN_SOURCE))
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: IDS.planForeign })).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(generate('LEASE_END_NOTICE', {}, { leaseId: IDS.foreignLease })).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(generate('LEASE_END_NOTICE', {}, { tenantId: OTHER_AGENCY })).rejects.toMatchObject({
      statusCode: 404
    });
    expect(rowsCount()).toBe(before);
  });

  it('bail clos : 409 LEASE_CLOSED', async () => {
    await expect(generate('LEASE_END_NOTICE', {}, { leaseId: CLOSED_LEASE })).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
  });
});

describe('étape de procédure (legalCaseStepId)', () => {
  const STEP_OTHER_CASE = 'step-other-case';
  const STEP_FOREIGN = 'step-foreign';
  beforeAll(() => {
    mockDb.legalCaseStep.rows.push(
      { id: STEP_OTHER_CASE, tenantId: AGENCY, legalCaseId: IDS.legalCaseOtherLease, code: 'REMINDER', position: 0 },
      { id: STEP_FOREIGN, tenantId: OTHER_AGENCY, legalCaseId: IDS.legalCaseForeign, code: 'REMINDER', position: 0 }
    );
  });

  it('étape du dossier du bail : la colonne legal_case_step_id est posée', async () => {
    const { document } = await generate('LEGAL_CASE_FOLLOWUP_SHEET', {
      legalCaseId: IDS.legalCase,
      legalCaseStepId: 'step-1'
    });
    expect(document.legal_case_step_id).toBe('step-1');
    expect(document.legal_case_id).toBe(IDS.legalCase);
  });

  it('sans legalCaseStepId : la colonne reste nulle', async () => {
    const { document } = await generate('LEGAL_CASE_FOLLOWUP_SHEET', { legalCaseId: IDS.legalCase });
    expect(document.legal_case_step_id).toBeNull();
  });

  it.each([
    ['étape d’une autre agence', STEP_FOREIGN],
    ['étape du dossier d’un autre bail', STEP_OTHER_CASE],
    ['étape inexistante', 'step-inconnue']
  ])('%s : 404 et aucune écriture', async (_label, stepId) => {
    const before = rowsCount();
    await expect(
      generate('LEGAL_CASE_FOLLOWUP_SHEET', { legalCaseId: IDS.legalCase, legalCaseStepId: stepId })
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(rowsCount()).toBe(before);
  });

  it('étape d’un autre dossier que celui désigné : 404 et aucune écriture', async () => {
    const before = rowsCount();
    await expect(
      generate('LEGAL_CASE_FOLLOWUP_SHEET', { legalCaseId: IDS.legalCaseOtherLease, legalCaseStepId: 'step-1' })
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(rowsCount()).toBe(before);
  });

  it('une étape exige la gestion du contentieux (403 avant toute lecture)', async () => {
    mockPermissions.delete('RENTAL_LITIGATION_MANAGE');
    const before = rowsCount();
    await expect(generate('LEASE_END_NOTICE', { legalCaseStepId: 'step-1' })).rejects.toMatchObject({
      statusCode: 403
    });
    expect(rowsCount()).toBe(before);
  });
});

describe('attestation de fin de bail et décompte', () => {
  it('LEASE_END_CERTIFICATE : solde nul = accordée', async () => {
    await expect(generate('LEASE_END_CERTIFICATE', { exitId: IDS.exit })).resolves.toBeDefined();
  });

  it('LEASE_END_CERTIFICATE : solde à restituer sans restitution faite = 409, avec la restitution faite = accordée', async () => {
    const before = rowsCount();
    await expect(generate('LEASE_END_CERTIFICATE', { exitId: IDS.exitUnbalanced })).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_END_CERTIFICATE_BALANCE',
      message: 'Restituez d’abord le dépôt de garantie : l’attestation est délivrée une fois la restitution faite.'
    });
    expect(rowsCount()).toBe(before);

    mockDb.leaseExitStep.rows.push({
      id: 'step-refund-1',
      tenantId: AGENCY,
      exitId: IDS.exitUnbalanced,
      code: 'DEPOSIT_REFUND',
      position: 7,
      status: 'DONE'
    });
    await generate('LEASE_END_CERTIFICATE', { exitId: IDS.exitUnbalanced });
    expect(lastRenderedText()).toContain('la restitution du dépôt de garantie a été enregistrée comme effectuée');
    mockDb.leaseExitStep.rows.pop();
  });

  it('LEASE_END_CERTIFICATE : 409 si le décompte n’est pas arrêté', async () => {
    await expect(generate('LEASE_END_CERTIFICATE', { exitId: IDS.exitNoStatement })).rejects.toMatchObject({
      statusCode: 409
    });
  });
});

describe('droits du contentieux', () => {
  it.each([
    'PAYMENT_FORMAL_NOTICE',
    'PAYMENT_PLAN_AGREEMENT',
    'LEGAL_TRANSMITTAL_SLIP',
    'LEGAL_CASE_FOLLOWUP_SHEET'
  ] as const)('%s : refusé sans RENTAL_LITIGATION_MANAGE (403), rien n’est écrit', async docType => {
    mockPermissions.delete('RENTAL_LITIGATION_MANAGE');
    const testCase = CASES.find(c => c.docType === docType)!;
    const before = rowsCount();
    await expect(generate(docType, testCase.source)).rejects.toMatchObject({ statusCode: 403 });
    expect(rowsCount()).toBe(before);
  });

  it('un document d’un congé ne demande pas ce droit ; un dossier passé à une lettre de résiliation le demande', async () => {
    mockPermissions.delete('RENTAL_LITIGATION_MANAGE');
    await expect(generate('TERMINATION_REQUEST_LETTER', { noticeId: IDS.noticeTermination })).resolves.toBeDefined();
    await expect(generate('TERMINATION_REQUEST_LETTER', { legalCaseId: IDS.legalCase })).rejects.toMatchObject({
      statusCode: 403
    });
  });

  it('le fichier est rangé dans le dossier privé des documents générés, jamais renvoyé comme chemin public', async () => {
    const { document } = await generate('LEGAL_CASE_FOLLOWUP_SHEET', { legalCaseId: IDS.legalCase });
    expect(document.legal_case_id).toBe(IDS.legalCase);
    expect(String(document.file_path)).not.toMatch(/^\/uploads\//);
  });
});

describe('génération en lot', () => {
  it('avis d’échéance : séquentiel, la liste des échecs avec leur message', async () => {
    const result = await generateLeaseEndingDocumentsBulk({
      tenantId: AGENCY,
      actorUserId: USER,
      docType: 'LEASE_END_NOTICE',
      leaseIds: [IDS.lease, IDS.otherLease, IDS.foreignLease, CLOSED_LEASE, IDS.lease]
    });
    expect(result.generated.map(g => g.leaseId)).toEqual([IDS.lease, IDS.otherLease]);
    expect(result.failed.map(f => f.leaseId)).toEqual([IDS.foreignLease, CLOSED_LEASE]);
    expect(result.failed.every(f => f.message.length > 0)).toBe(true);
    const numbers = result.generated.map(
      g => mockDb.rentalDocument.rows.find((r: any) => r.id === g.documentId).document_number
    );
    expect(Number(numbers[1].slice(-4))).toBe(Number(numbers[0].slice(-4)) + 1);
  });

  it('seuls deux types sont admis en lot', () => {
    expect([...BULK_DOC_TYPES]).toEqual(['LEASE_END_NOTICE', 'OWNER_END_INSTRUCTION_REQUEST']);
  });
});

describe('régénération par le service existant (figé)', () => {
  it('regenerateDocument d’un document de congé passe par le générateur 053', async () => {
    const original = (await generate('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeLandlord })).document;
    const before = hardDocs().length;
    const regenerated: any = await regenerateDocument(AGENCY, original.id, undefined, USER);
    expect(regenerated.id).not.toBe(original.id);
    expect(regenerated.generated_doc_type).toBe('LANDLORD_REPOSSESSION_NOTICE');
    expect(regenerated.notice_id).toBe(IDS.noticeLandlord);
    expect(regenerated.document_number).not.toBe(original.document_number);
    expect(hardDocs()).toHaveLength(before + 1);
    expect(lastRenderedText()).not.toContain('{{');
  });

  it('un document d’une sortie, d’un dossier ou d’un échéancier se régénère de même (sources conservées)', async () => {
    for (const docType of ['EXIT_FINAL_STATEMENT', 'LEGAL_CASE_FOLLOWUP_SHEET', 'PAYMENT_PLAN_AGREEMENT'] as const) {
      const testCase = CASES.find(c => c.docType === docType)!;
      const original = (await generate(docType, testCase.source)).document;
      const regenerated: any = await regenerateDocument(AGENCY, original.id, undefined, USER, {
        canViewLitigation: true
      });
      expect(regenerated).toMatchObject({
        generated_doc_type: docType,
        exit_id: original.exit_id,
        legal_case_id: original.legal_case_id,
        payment_plan_id: original.payment_plan_id
      });
    }
  });

  it('un document de dossier contentieux reste introuvable sans le droit de lecture du contentieux', async () => {
    const original = (await generate('LEGAL_CASE_FOLLOWUP_SHEET', { legalCaseId: IDS.legalCase })).document;
    await expect(regenerateDocument(AGENCY, original.id, undefined, USER)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('regeneratesDocumentId : l’ancien document passe SUPERSEDED et ses demandes de signature ouvertes sont annulées', async () => {
    const original = (await generate('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeLandlord })).document;
    const next = (
      await generate(
        'LANDLORD_REPOSSESSION_NOTICE',
        { noticeId: IDS.noticeLandlord },
        { regeneratesDocumentId: original.id }
      )
    ).document;
    const previous = mockDb.rentalDocument.rows.find((r: any) => r.id === original.id);
    expect(previous).toMatchObject({ status: 'SUPERSEDED', superseded_by_id: next.id });
    expect(cancelOpenRequestsForTarget).toHaveBeenCalledWith(
      { tenantId: AGENCY, userId: USER },
      'RentalDocument',
      original.id
    );
  });

  it('un document déjà signé n’est jamais remplacé', async () => {
    const original = (await generate('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeLandlord })).document;
    const stored = mockDb.rentalDocument.rows.find((r: any) => r.id === original.id);
    stored.metadata = { signature: { requestId: 'req-1', signedAt: '2026-12-10T10:00:00.000Z' } };
    await generate(
      'LANDLORD_REPOSSESSION_NOTICE',
      { noticeId: IDS.noticeLandlord },
      { regeneratesDocumentId: original.id }
    );
    expect(stored.status).toBe('FINAL');
  });
});

describe('seuls les identifiants relus par le contexte sont stockés dans metadata', () => {
  const FOREIGN_EVENT = '60000000-0000-4000-8000-0000000000f1';
  const FOREIGN_ATTACHMENT = '70000000-0000-4000-8000-0000000000f1';
  const FOREIGN_PARTNER = '80000000-0000-4000-8000-0000000000f1';
  const stored = (id: string) => mockDb.rentalDocument.rows.find((r: any) => r.id === id);

  beforeAll(() => {
    mockDb.leaseEvent.rows.push({
      id: FOREIGN_EVENT,
      tenantId: OTHER_AGENCY,
      leaseId: IDS.lease,
      type: 'RENEWAL',
      effectiveDate: day('2027-01-01'),
      newRent: 1,
      newEndDate: day('2027-12-31'),
      createdAt: new Date()
    });
    mockDb.rentalDocument.rows.push({
      ...mockDb.rentalDocument.rows.find((r: any) => r.id === IDS.attachmentA),
      id: FOREIGN_ATTACHMENT,
      tenant_id: OTHER_AGENCY
    });
  });

  it('LEASE_END_NOTICE : un leaseEventId et des pièces d’une autre agence ne sont pas écrits', async () => {
    const { document } = await generate(
      'LEASE_END_NOTICE',
      {},
      {
        leaseEventId: FOREIGN_EVENT,
        extra: { attachmentIds: [FOREIGN_ATTACHMENT], recipientPartnerId: FOREIGN_PARTNER, meetingPlace: 'Hors sujet' }
      }
    );
    const row = stored(document.id);
    const serialized = JSON.stringify(row.metadata ?? null);
    expect(serialized).not.toContain(FOREIGN_EVENT);
    expect(serialized).not.toContain(FOREIGN_ATTACHMENT);
    expect(serialized).not.toContain(FOREIGN_PARTNER);
    expect(serialized).not.toContain('Hors sujet');
    expect(row.metadata?.leaseEventId).toBeUndefined();
    expect(row.metadata?.extra).toBeUndefined();
  });

  it('un champ saisi non déclaré par le type n’est pas gardé ; un champ déclaré l’est', async () => {
    const { document } = await generate(
      'EXIT_INSPECTION_CONVOCATION',
      { exitId: IDS.exit },
      {
        extra: {
          meetingAt: '2026-11-28T09:30:00.000Z',
          meetingPlace: 'Sur place',
          paymentDeadlineDays: 8,
          proposedRent: 1
        }
      }
    );
    expect(stored(document.id).metadata.extra).toEqual({
      meetingAt: '2026-11-28T09:30:00.000Z',
      meetingPlace: 'Sur place'
    });
  });

  it('bordereau de transmission : pièces et destinataire vérifiés dans l’agence, seuls gardés', async () => {
    const { document } = await generate(
      'LEGAL_TRANSMITTAL_SLIP',
      { legalCaseId: IDS.legalCase },
      { extra: EXTRA_ATTACHMENTS }
    );
    expect(stored(document.id).metadata).toMatchObject({
      attachmentIds: [IDS.attachmentA, IDS.attachmentB],
      recipientPartnerId: IDS.partnerBailiff
    });
  });

  it('bordereau avec une pièce d’une autre agence : 404, rien n’est écrit', async () => {
    const before = rowsCount();
    await expect(
      generate(
        'LEGAL_TRANSMITTAL_SLIP',
        { legalCaseId: IDS.legalCase },
        { extra: { ...EXTRA_ATTACHMENTS, attachmentIds: [FOREIGN_ATTACHMENT] } }
      )
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(rowsCount()).toBe(before);
  });

  it('avenant : le leaseEventId stocké est celui que le contexte a relu', async () => {
    const { document } = await generate('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventRenewal });
    expect(stored(document.id).metadata.leaseEventId).toBe(IDS.eventRenewal);
  });
});

describe('remplacement d’un document (regeneratesDocumentId)', () => {
  const stored = (id: string) => mockDb.rentalDocument.rows.find((r: any) => r.id === id);
  const notice = { noticeId: IDS.noticeLandlord };

  it('un document d’un autre type n’est pas remplacé', async () => {
    const other = (await generate('NON_RENEWAL_NOTICE', notice)).document;
    await generate('LANDLORD_REPOSSESSION_NOTICE', notice, { regeneratesDocumentId: other.id });
    expect(stored(other.id).status).toBe('FINAL');
    expect(stored(other.id).superseded_by_id ?? null).toBeNull();
  });

  it('un document d’un autre bail ou d’une autre agence n’est pas remplacé', async () => {
    const original = (await generate('LANDLORD_REPOSSESSION_NOTICE', notice)).document;
    stored(original.id).lease_id = IDS.otherLease;
    await generate('LANDLORD_REPOSSESSION_NOTICE', notice, { regeneratesDocumentId: original.id });
    expect(stored(original.id).status).toBe('FINAL');
    stored(original.id).lease_id = IDS.lease;
    stored(original.id).tenant_id = OTHER_AGENCY;
    await generate('LANDLORD_REPOSSESSION_NOTICE', notice, { regeneratesDocumentId: original.id });
    expect(stored(original.id).status).toBe('FINAL');
  });

  it('un document déjà remplacé n’est pas remplacé une seconde fois', async () => {
    const original = (await generate('LANDLORD_REPOSSESSION_NOTICE', notice)).document;
    const first = (await generate('LANDLORD_REPOSSESSION_NOTICE', notice, { regeneratesDocumentId: original.id }))
      .document;
    await generate('LANDLORD_REPOSSESSION_NOTICE', notice, { regeneratesDocumentId: original.id });
    expect(stored(original.id).superseded_by_id).toBe(first.id);
  });

  it('un document de dossier ne se remplace pas sans la gestion du contentieux (403, rien n’est écrit ni remplacé)', async () => {
    const original = (await generate('TERMINATION_REQUEST_LETTER', { legalCaseId: IDS.legalCase })).document;
    mockPermissions.delete('RENTAL_LITIGATION_MANAGE');
    const before = rowsCount();
    await expect(
      generate(
        'TERMINATION_REQUEST_LETTER',
        { noticeId: IDS.noticeTermination },
        { regeneratesDocumentId: original.id }
      )
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(rowsCount()).toBe(before);
    expect(stored(original.id).status).toBe('FINAL');
  });

  it('un protocole d’accord (échéancier) exige la même gestion pour être régénéré', async () => {
    const original = (await generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: IDS.plan })).document;
    mockPermissions.delete('RENTAL_LITIGATION_MANAGE');
    await expect(
      generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: IDS.plan }, { regeneratesDocumentId: original.id })
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(stored(original.id).status).toBe('FINAL');
  });
});

describe('échec de l’insertion après l’écriture du fichier', () => {
  it('le fichier est supprimé et l’erreur d’origine remonte', async () => {
    const written = path.join(getGeneratedDocumentsDir(), AGENCY, 'LEASE_END_NOTICE', 'orphelin.docx');
    (saveGeneratedDocument as jest.Mock).mockResolvedValueOnce(written);
    const unlink = jest.spyOn(fsPromises, 'unlink').mockResolvedValue(undefined);
    mockDb.rentalDocument.create.mockRejectedValueOnce(new Error('insertion impossible'));
    try {
      await expect(generate('LEASE_END_NOTICE')).rejects.toThrow('insertion impossible');
      expect(unlink).toHaveBeenCalledWith(written);
    } finally {
      unlink.mockRestore();
    }
  });

  it('un échec de suppression ne masque pas l’erreur d’origine', async () => {
    const written = path.join(getGeneratedDocumentsDir(), AGENCY, 'LEASE_END_NOTICE', 'orphelin-2.docx');
    (saveGeneratedDocument as jest.Mock).mockResolvedValueOnce(written);
    const unlink = jest.spyOn(fsPromises, 'unlink').mockRejectedValue(new Error('disque'));
    mockDb.rentalDocument.create.mockRejectedValueOnce(new Error('insertion impossible'));
    try {
      await expect(generate('LEASE_END_NOTICE')).rejects.toThrow('insertion impossible');
    } finally {
      unlink.mockRestore();
    }
  });

  it('un chemin hors du dossier des documents générés n’est jamais supprimé', async () => {
    (saveGeneratedDocument as jest.Mock).mockResolvedValueOnce('/ailleurs/fichier.docx');
    const unlink = jest.spyOn(fsPromises, 'unlink').mockResolvedValue(undefined);
    mockDb.rentalDocument.create.mockRejectedValueOnce(new Error('insertion impossible'));
    try {
      await expect(generate('LEASE_END_NOTICE')).rejects.toThrow('insertion impossible');
      expect(unlink).not.toHaveBeenCalled();
    } finally {
      unlink.mockRestore();
    }
  });
});

describe('envoi en signature électronique', () => {
  it('avenant de renouvellement : demande créée pour le locataire et le bailleur', async () => {
    (createSignatureRequest as jest.Mock).mockResolvedValue({ id: 'sig-1' });
    const { document, signatureRequestId } = await generate(
      'RENEWAL_ADDENDUM',
      { leaseEventId: IDS.eventRenewal },
      { sendForSignature: true }
    );
    expect(signatureRequestId).toBe('sig-1');
    expect(createSignatureRequest).toHaveBeenCalledWith(
      { tenantId: AGENCY, userId: USER },
      expect.objectContaining({
        kind: 'RENTAL_DOCUMENT',
        targetId: document.id,
        signers: [
          expect.objectContaining({ role: 'LOCATAIRE', channel: 'EMAIL', contact: 'awa.kone@example.ci' }),
          expect.objectContaining({ role: 'BAILLEUR', channel: 'EMAIL', contact: 'moussa.traore@example.ci' })
        ]
      })
    );
  });

  it('procès-verbal des clés et protocole d’accord sont signables', async () => {
    (createSignatureRequest as jest.Mock).mockResolvedValue({ id: 'sig-2' });
    await expect(
      generate('KEYS_HANDOVER_REPORT', { exitId: IDS.exit }, { sendForSignature: true })
    ).resolves.toMatchObject({
      signatureRequestId: 'sig-2'
    });
    await expect(
      generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: IDS.plan }, { sendForSignature: true })
    ).resolves.toMatchObject({ signatureRequestId: 'sig-2' });
  });

  it('un type non signable est refusé AVANT toute génération', async () => {
    const before = rowsCount();
    await expect(generate('LEASE_END_NOTICE', {}, { sendForSignature: true })).rejects.toMatchObject({
      statusCode: 400
    });
    expect(rowsCount()).toBe(before);
    expect(createSignatureRequest).not.toHaveBeenCalled();
  });

  it('sans droit de modification des documents : 403', async () => {
    mockPermissions.delete('RENTAL_DOCUMENTS_EDIT');
    await expect(
      generate('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventRenewal }, { sendForSignature: true })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('une panne de la signature n’annule pas le document : message dans signatureError', async () => {
    (createSignatureRequest as jest.Mock).mockRejectedValue(new Error('Fournisseur de signature désactivé.'));
    const result = await generate('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventRenewal }, { sendForSignature: true });
    expect(result.signatureRequestId).toBeNull();
    expect(result.signatureError).toBe('Fournisseur de signature désactivé.');
    expect(mockDb.rentalDocument.rows.some((r: any) => r.id === result.document.id)).toBe(true);
  });
});

describe('liste des types', () => {
  it('vingt types, mêmes types « à relire » que la spec, champs saisis par type', () => {
    const list = listLeaseEndingDocTypes();
    expect(list).toHaveLength(20);
    expect(
      list
        .filter(t => t.reviewRequired)
        .map(t => t.docType)
        .sort()
    ).toEqual(
      [
        'LANDLORD_REPOSSESSION_NOTICE',
        'NON_RENEWAL_NOTICE',
        'PAYMENT_FORMAL_NOTICE',
        'TERMINATION_REQUEST_LETTER',
        'PAYMENT_PLAN_AGREEMENT',
        'VACATE_COMMITMENT'
      ].sort()
    );
    const byType = Object.fromEntries(list.map(t => [t.docType, t]));
    expect(byType.EXIT_INSPECTION_CONVOCATION.extraFields).toEqual(['meetingAt', 'meetingPlace', 'documentsToBring']);
    expect(byType.LEGAL_TRANSMITTAL_SLIP.extraFields).toEqual(['attachmentIds', 'recipientPartnerId']);
    expect(byType.PAYMENT_PLAN_AGREEMENT.source).toBe('PAYMENT_PLAN');
    expect(byType.LEASE_AMENDMENT.source).toBe('LEASE_EVENT');
    expect(byType.KEYS_HANDOVER_REPORT.legalRef).toBeNull();
    expect(byType.NON_RENEWAL_NOTICE.legalRef).toContain('Art. 439');
  });

  it('les types à deux sources exposent alternativeSources, les autres n’ont pas la clé', () => {
    const list = listLeaseEndingDocTypes();
    const byType = Object.fromEntries(list.map(t => [t.docType, t]));
    expect(byType.TERMINATION_REQUEST_LETTER.alternativeSources).toEqual(['NOTICE']);
    expect(byType.VACATE_COMMITMENT.alternativeSources).toEqual(['LEGAL_CASE']);
    for (const item of list) {
      if (item.docType === 'TERMINATION_REQUEST_LETTER' || item.docType === 'VACATE_COMMITMENT') continue;
      expect('alternativeSources' in item).toBe(false);
    }
  });
});
