/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Documents de fin de bail, famille « renewal » (spec 053, lot 5) : avis d'échéance, demande
 * d'instruction au propriétaire, proposition de renouvellement, avenant de renouvellement,
 * avenant enregistré. Contexte construit sur la base en mémoire, modèle réel rendu en DOCX.
 */
import PizZip from 'pizzip';
import { AGENCY, IDS, OTHER_AGENCY, createLeaseEndingDb, day, seedLeaseEndingData } from '../helpers/lease-ending-db';

const mockDb = createLeaseEndingDb();
seedLeaseEndingData(mockDb);

jest.mock('../../src/utils/database', () => ({ prisma: mockDb }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { buildStandardTemplate } from '../../src/lib/documents/docx-standard-templates';
import { LEASE_ENDING_TEMPLATE_META, REVIEW_FOOTER } from '../../src/lib/documents/docx-lease-ending-content';
import { buildLeaseEndingContextDetailed } from '../../src/lib/lease-endings/documents/context';
import {
  noticeSentence,
  recordedInstructionSentence,
  regimeSentence,
  remainingDaysSentence,
  responseDeadlineSentence,
  termSentence
} from '../../src/lib/lease-endings/documents/contexts/renewal';
import { renderDocxBuffer } from '../../src/services/docx-renderer';

const decode = (xml: string): string =>
  xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

function renderText(docType: keyof typeof LEASE_ENDING_TEMPLATE_META, context: Record<string, any>): string {
  const key = LEASE_ENDING_TEMPLATE_META[docType].key;
  const buffer = renderDocxBuffer(buildStandardTemplate(key), context);
  return decode(new PizZip(buffer).file('word/document.xml')!.asText());
}

function expectCleanDocument(docType: keyof typeof LEASE_ENDING_TEMPLATE_META, context: Record<string, any>): string {
  const text = renderText(docType, context);
  const meta = LEASE_ENDING_TEMPLATE_META[docType];
  expect(text).not.toContain('{{');
  expect(text).not.toContain('}}');
  expect(text).toContain(meta.title.toUpperCase());
  expect(text).toContain(meta.article);
  expect(text).toContain('Awa Koné');
  expect(text).not.toContain(REVIEW_FOOTER);
  expect(text).not.toMatch(/huissier|déguerpissement/i);
  return text;
}

const build = (docType: any, source: Record<string, any> = {}, tenantId = AGENCY) =>
  buildLeaseEndingContextDetailed(tenantId, docType, { leaseId: IDS.lease, ...source });

describe('fonctions pures du contexte', () => {
  it('termSentence et jours restants', () => {
    expect(termSentence(day('2026-12-31'))).toBe('arrive à échéance le 31/12/2026.');
    expect(termSentence(null)).toContain('durée indéterminée');
    expect(remainingDaysSentence(day('2026-12-31'), day('2026-12-14'))).toBe('Il reste 17 jours avant ce terme.');
    expect(remainingDaysSentence(day('2026-12-15'), day('2026-12-14'))).toBe('Il reste 1 jour avant ce terme.');
    expect(remainingDaysSentence(day('2026-12-14'), day('2026-12-14'))).toContain('aujourd’hui');
    expect(remainingDaysSentence(day('2026-12-01'), day('2026-12-14'))).toBe('Ce terme est dépassé depuis 13 jours.');
  });

  it('régime selon le mode de reconduction', () => {
    const base = (mode: any, pro = false, end: Date | null = day('2026-12-31')) =>
      ({
        isProfessional: pro,
        lease: { renewal_mode: mode, renewal_term_months: 12, end_date: end },
        noticeMonths: { landlord: 3, tenant: 3 }
      }) as any;
    expect(regimeSentence(base('TACIT'))).toContain('article 439');
    expect(regimeSentence(base('EXPRESS_AGREEMENT'))).toContain('rien n’est automatique');
    expect(regimeSentence(base('NON_RENEWABLE'))).toContain('malgré cette clause');
    expect(regimeSentence(base(null))).toContain('à confirmer');
    expect(regimeSentence(base('NON_RENEWABLE', true))).toContain('avant le 30/09/2026');
    expect(regimeSentence(base('NON_RENEWABLE', true))).toContain('article 124');
    expect(regimeSentence(base('TACIT', false, null))).toContain('durée indéterminée');
  });

  it('préavis : date limite à venir ou dépassée', () => {
    const base = { lease: { end_date: day('2026-12-31') }, noticeMonths: { landlord: 3, tenant: 3 } } as any;
    expect(noticeSentence(base, day('2026-08-01'))).toContain('au plus tard le 30/09/2026');
    expect(noticeSentence(base, day('2026-12-14'))).toContain('est dépassée');
  });

  it('date limite de réponse du propriétaire et instruction enregistrée', () => {
    const base = { lease: { end_date: day('2026-12-31') }, noticeMonths: { landlord: 3, tenant: 3 } } as any;
    expect(responseDeadlineSentence(base, day('2026-08-01'))).toContain('au plus tard le 30/09/2026');
    expect(responseDeadlineSentence(base, day('2026-12-14'))).toContain('dès que possible');
    expect(recordedInstructionSentence(null, day('2026-12-31'))).toContain('Aucune instruction');
    const row = {
      owner_instruction: 'RENEW',
      owner_instruction_end_date: day('2025-12-31'),
      owner_instruction_at: day('2026-10-01'),
      owner_instruction_note: 'Avec une hausse'
    };
    const text = recordedInstructionSentence(row, day('2026-12-31'));
    expect(text).toContain('renouveler le bail');
    expect(text).toContain('01/10/2026');
    expect(text).toContain('Avec une hausse');
    expect(text).toContain('ne porte pas sur l’échéance actuelle');
  });
});

describe('LEASE_END_NOTICE', () => {
  it('rend un avis complet pour un bail d’habitation à reconduction tacite', async () => {
    const result = await build('LEASE_END_NOTICE');
    const text = expectCleanDocument('LEASE_END_NOTICE', result.context);
    expect(text).toContain('BAIL-2026-0012');
    expect(text).toContain(String(result.context.BAIL_LOYER_MENSUEL).replace(/[\u00a0\u202f]/g, ' '));
    expect(text).toContain('31/12/2026');
    expect(text).toContain('reconduction tacite');
    expect(text).toContain('3 mois');
  });

  it('bail professionnel : la demande de renouvellement revient au preneur', async () => {
    mockDb.rentalLease.rows.find((r: any) => r.id === IDS.professionalLease).renewal_mode = 'NON_RENEWABLE';
    const result = await buildLeaseEndingContextDetailed(AGENCY, 'LEASE_END_NOTICE' as any, {
      leaseId: IDS.professionalLease
    });
    const text = expectCleanDocument('LEASE_END_NOTICE', result.context);
    expect(text).toContain('BAIL-2026-0200');
    expect(text).toContain('article 124');
    expect(text).toContain('6 mois');
  });

  it('bail sans date de fin : durée indéterminée', async () => {
    const lease = mockDb.rentalLease.rows.find((r: any) => r.id === IDS.otherLease);
    lease.end_date = null;
    const result = await buildLeaseEndingContextDetailed(AGENCY, 'LEASE_END_NOTICE' as any, {
      leaseId: IDS.otherLease
    });
    const text = expectCleanDocument('LEASE_END_NOTICE', result.context);
    expect(text).toContain('durée indéterminée');
    lease.end_date = day('2026-12-31');
  });

  it('mode de reconduction non précisé : situation à confirmer', async () => {
    const lease = mockDb.rentalLease.rows.find((r: any) => r.id === IDS.otherLease);
    lease.renewal_mode = null;
    const result = await buildLeaseEndingContextDetailed(AGENCY, 'LEASE_END_NOTICE' as any, {
      leaseId: IDS.otherLease
    });
    expect(expectCleanDocument('LEASE_END_NOTICE', result.context)).toContain('à confirmer');
    lease.renewal_mode = 'TACIT';
  });
});

describe('OWNER_END_INSTRUCTION_REQUEST', () => {
  it('rend la demande au propriétaire avec les trois options', async () => {
    const result = await build('OWNER_END_INSTRUCTION_REQUEST');
    const text = expectCleanDocument('OWNER_END_INSTRUCTION_REQUEST', result.context);
    expect(text).toContain('Moussa Traoré');
    expect(text).toContain('Renouveler le bail');
    expect(text).toContain('Reprendre le bien');
    expect(text).toContain('Laisser l’agence décider');
    expect(text).toContain('Aucune instruction');
    expect(text).toContain('BAIL-2026-0012');
  });

  it('rappelle l’instruction déjà enregistrée', async () => {
    const lease = mockDb.rentalLease.rows.find((r: any) => r.id === IDS.lease);
    Object.assign(lease, {
      owner_instruction: 'REPOSSESS',
      owner_instruction_end_date: day('2026-12-31'),
      owner_instruction_at: day('2026-10-02'),
      owner_instruction_note: 'Pour mon fils'
    });
    const result = await build('OWNER_END_INSTRUCTION_REQUEST');
    const text = expectCleanDocument('OWNER_END_INSTRUCTION_REQUEST', result.context);
    expect(text).toContain('reprendre le bien');
    expect(text).toContain('02/10/2026');
    expect(text).toContain('Pour mon fils');
    Object.assign(lease, {
      owner_instruction: null,
      owner_instruction_end_date: null,
      owner_instruction_at: null,
      owner_instruction_note: null
    });
  });
});

describe('RENEWAL_PROPOSAL', () => {
  it('sans saisie : reprend le loyer et la durée de reconduction du bail', async () => {
    const result = await build('RENEWAL_PROPOSAL');
    expect(result.values.PROPOSITION_LOYER).toBe(result.context.BAIL_LOYER_MENSUEL);
    expect(result.values.PROPOSITION_LOYER_ORIGINE).toContain('repris du bail');
    expect(result.values.PROPOSITION_DUREE).toBe('12 mois');
    const text = expectCleanDocument('RENEWAL_PROPOSAL', result.context);
    expect(text).toContain('Loyer actuel repris du bail');
    expect(text).toContain('Durée de reconduction reprise du bail');
    expect(text).toContain('01/01/2027');
  });

  it('avec saisie : loyer et durée proposés', async () => {
    const result = await build('RENEWAL_PROPOSAL', { extra: { proposedRent: 175000, proposedTermMonths: 24 } });
    expect(result.values.PROPOSITION_LOYER).toContain('175');
    expect(result.values.PROPOSITION_DUREE).toBe('24 mois');
    const text = expectCleanDocument('RENEWAL_PROPOSAL', result.context);
    expect(text).toContain(String(result.values.PROPOSITION_LOYER).replace(/[\u00a0\u202f]/g, ' '));
    expect(text).toContain('Loyer proposé par le bailleur');
    expect(text).toContain('Durée proposée par le bailleur');
  });

  it('bail professionnel : cadre de l’article 123 et durée de moins de trois ans', async () => {
    const result = await buildLeaseEndingContextDetailed(AGENCY, 'RENEWAL_PROPOSAL' as any, {
      leaseId: IDS.professionalLease,
      extra: { proposedTermMonths: 24 }
    });
    const text = expectCleanDocument('RENEWAL_PROPOSAL', result.context);
    expect(text).toContain('article 123');
    expect(text).toContain('inférieure à trois ans');
  });

  it('refuse un loyer ou une durée invalides', async () => {
    await expect(build('RENEWAL_PROPOSAL', { extra: { proposedRent: -5 } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(build('RENEWAL_PROPOSAL', { extra: { proposedTermMonths: 0 } })).rejects.toMatchObject({
      statusCode: 400
    });
  });
});

describe('RENEWAL_ADDENDUM', () => {
  it('rend l’avenant avec les montants et dates de l’événement', async () => {
    const result = await build('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventRenewal });
    expect(result.metadata).toEqual({ leaseEventId: IDS.eventRenewal });
    const text = expectCleanDocument('RENEWAL_ADDENDUM', result.context);
    expect(text).toContain('150 000');
    expect(text).toContain('160 000');
    expect(text).toContain('01/01/2027');
    expect(text).toContain('31/12/2027');
    expect(text).toContain('Moussa Traoré');
    expect(text).toContain('Renouvellement pour douze mois');
    expect(text).toContain('Le montant des charges est maintenu');
  });

  it('contrôles de source', async () => {
    await expect(build('RENEWAL_ADDENDUM')).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      build('RENEWAL_ADDENDUM', { leaseEventId: '60000000-0000-4000-8000-0000000000ff' })
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(build('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventOtherLease })).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(build('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventAmendment })).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(build('RENEWAL_ADDENDUM', { leaseEventId: IDS.eventRenewal }, OTHER_AGENCY)).rejects.toMatchObject({
      statusCode: 404
    });
  });

  it('un événement d’une autre agence est introuvable', async () => {
    mockDb.leaseEvent.rows.push({
      id: 'ev-foreign',
      tenantId: OTHER_AGENCY,
      leaseId: IDS.foreignLease,
      type: 'RENEWAL',
      effectiveDate: day('2027-01-01')
    });
    await expect(build('RENEWAL_ADDENDUM', { leaseEventId: 'ev-foreign' })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('LEASE_AMENDMENT', () => {
  it('rend l’avenant enregistré', async () => {
    const result = await build('LEASE_AMENDMENT', { leaseEventId: IDS.eventAmendment });
    expect(result.metadata).toEqual({ leaseEventId: IDS.eventAmendment });
    const text = expectCleanDocument('LEASE_AMENDMENT', result.context);
    expect(text).toContain('Ajout d’une place de parking au bail');
    expect(text).toContain('01/06/2026');
    expect(text).toContain('ne modifie ni le loyer');
    expect(text).toContain('BAIL-2026-0012');
    expect(text).toContain(String(result.context.BAIL_LOYER_MENSUEL).replace(/[\u00a0\u202f]/g, ' '));
  });

  it('contrôles de source', async () => {
    await expect(build('LEASE_AMENDMENT')).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      build('LEASE_AMENDMENT', { leaseEventId: '60000000-0000-4000-8000-0000000000fe' })
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(build('LEASE_AMENDMENT', { leaseEventId: IDS.eventOtherLease })).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(build('LEASE_AMENDMENT', { leaseEventId: IDS.eventRenewal })).rejects.toMatchObject({
      statusCode: 400
    });
  });

  it('bail d’une autre agence : 404', async () => {
    await expect(
      buildLeaseEndingContextDetailed(AGENCY, 'LEASE_AMENDMENT' as any, {
        leaseId: IDS.foreignLease,
        leaseEventId: IDS.eventAmendment
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
