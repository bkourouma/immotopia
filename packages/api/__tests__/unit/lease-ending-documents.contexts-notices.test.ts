/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 5 : famille « notices » des documents de fin de bail (congé pour reprise,
 * non-renouvellement, accusé de réception du préavis, réponse à la demande de renouvellement,
 * lettre de demande de résiliation). Le contexte est construit sur la base en mémoire, puis le
 * vrai modèle DOCX est rendu : le texte final ne doit contenir aucune balise.
 */
import PizZip from 'pizzip';
import { AGENCY, IDS, OTHER_AGENCY, createLeaseEndingDb, day, seedLeaseEndingData } from '../helpers/lease-ending-db';

const mockDb = createLeaseEndingDb();
seedLeaseEndingData(mockDb);

jest.mock('../../src/utils/database', () => ({ prisma: mockDb }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { buildLeaseEndingContextDetailed } from '../../src/lib/lease-endings/documents/context';
import { buildStandardTemplate } from '../../src/lib/documents/docx-standard-templates';
import { LEASE_ENDING_TEMPLATE_META, REVIEW_FOOTER } from '../../src/lib/documents/docx-lease-ending-content';
import { renderDocxBuffer } from '../../src/services/docx-renderer';

const IDS_EXTRA = {
  response: '20000000-0000-4000-8000-0000000000a1',
  responseNewTerms: '20000000-0000-4000-8000-0000000000a2',
  responseRefused: '20000000-0000-4000-8000-0000000000a3',
  requestNoAnswer: '20000000-0000-4000-8000-0000000000a4',
  sale: '20000000-0000-4000-8000-0000000000a5',
  proRepossession: '20000000-0000-4000-8000-0000000000a6',
  proEviction: '20000000-0000-4000-8000-0000000000a7',
  proBreach: '20000000-0000-4000-8000-0000000000a8',
  bailiff: '20000000-0000-4000-8000-0000000000a9',
  responseOtherLeaseRequest: '20000000-0000-4000-8000-0000000000b1'
};

/** Congé de départ : copie du congé du bailleur de la fixture, avec les écarts demandés. */
function addNotice(id: string, over: Record<string, any>): void {
  const base = mockDb.leaseNotice.rows.find((row: any) => row.id === IDS.noticeLandlord);
  mockDb.leaseNotice.rows.push({ ...base, id, ...over });
}

beforeAll(() => {
  addNotice(IDS_EXTRA.response, {
    kind: 'RENEWAL_RESPONSE',
    reason: 'RENEWAL_ACCEPTED',
    respondsToNoticeId: IDS.noticeRenewalRequest,
    sentAt: day('2026-10-20')
  });
  addNotice(IDS_EXTRA.responseNewTerms, {
    kind: 'RENEWAL_RESPONSE',
    reason: 'RENEWAL_ACCEPTED_NEW_TERMS',
    respondsToNoticeId: IDS.noticeRenewalRequest,
    proposedRent: 175000,
    proposedTermMonths: 24,
    reasonDetails: null
  });
  addNotice(IDS_EXTRA.responseRefused, {
    kind: 'RENEWAL_RESPONSE',
    reason: 'RENEWAL_REFUSED',
    reasonDetails: 'Démolition de l’immeuble',
    respondsToNoticeId: IDS.noticeRenewalRequest
  });
  addNotice(IDS_EXTRA.requestNoAnswer, { kind: 'RENEWAL_REQUEST', reason: null, receivedAt: day('2026-09-16') });
  addNotice(IDS_EXTRA.sale, { reason: 'SALE', reasonDetails: 'Vente de l’immeuble' });
  const proLease = { leaseId: IDS.professionalLease };
  addNotice(IDS_EXTRA.proRepossession, proLease);
  addNotice(IDS_EXTRA.proEviction, {
    ...proLease,
    reason: 'REFUSAL_WITH_EVICTION_INDEMNITY',
    reasonDetails: null,
    deliveryMethod: 'BAILIFF'
  });
  addNotice(IDS_EXTRA.proBreach, {
    ...proLease,
    reason: 'SERIOUS_LEGITIMATE_REASON',
    reasonDetails: 'Sous-location non autorisée'
  });
  addNotice(IDS_EXTRA.bailiff, { reason: 'TENANT_BREACH', reasonDetails: null, deliveryMethod: 'BAILIFF' });
  addNotice(IDS_EXTRA.responseOtherLeaseRequest, {
    kind: 'RENEWAL_RESPONSE',
    reason: 'RENEWAL_REFUSED',
    respondsToNoticeId: IDS.noticeRenewalRequest,
    leaseId: IDS.otherLease
  });
});

const normalize = (text: string): string => text.replace(/[\u00a0\u202f]/g, ' ');

async function build(docType: string, source: Record<string, any>, leaseId: string = IDS.lease) {
  return buildLeaseEndingContextDetailed(AGENCY, docType as any, { leaseId, ...source });
}

/** Rend le vrai modèle et renvoie son texte (balises retirées du XML). */
function render(docType: keyof typeof LEASE_ENDING_TEMPLATE_META, context: Record<string, any>): string {
  const key = LEASE_ENDING_TEMPLATE_META[docType].key;
  const buffer = renderDocxBuffer(buildStandardTemplate(key as any), context);
  const xml = new PizZip(buffer).file('word/document.xml')!.asText();
  return normalize(xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, ''));
}

const FORBIDDEN = [/huissier/i, /déguerpissement/i, /\{\{/, /\}\}/];

function expectCommon(text: string, docType: keyof typeof LEASE_ENDING_TEMPLATE_META, leaseNumber = 'BAIL-2026-0012') {
  const meta = LEASE_ENDING_TEMPLATE_META[docType];
  for (const pattern of FORBIDDEN) expect(text).not.toMatch(pattern);
  expect(text.toUpperCase()).toContain(meta.title.toUpperCase());
  expect(text).toContain(meta.article);
  expect(text).toContain('Awa Koné');
  expect(text).toContain(leaseNumber);
  expect(text).toContain('150 000 FCFA');
  if (meta.reviewRequired) expect(text).toContain(REVIEW_FOOTER);
  else expect(text).not.toContain(REVIEW_FOOTER);
}

async function expectStatus(promise: Promise<unknown>, status: number, message?: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ statusCode: status, ...(message ? { message } : {}) });
}

describe('5. congé du bailleur pour reprise', () => {
  it('rend le modèle sensible avec bénéficiaire, dates et obligation d’occupation', async () => {
    const result = await build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeLandlord });
    expect(result.links).toEqual({ noticeId: IDS.noticeLandlord });
    const text = render('LANDLORD_REPOSSESSION_NOTICE', result.context);
    expectCommon(text, 'LANDLORD_REPOSSESSION_NOTICE');
    expect(text).toContain('Ibrahim Traoré');
    expect(text).toContain('Fils du bailleur');
    expect(text).toContain('Reprise pour y loger le fils du propriétaire');
    expect(text).toContain('31/12/2026');
    expect(text).toContain('31/03/2027');
    expect(text).toContain('trois mois');
    expect(text).toContain('articles 440 à 452');
    expect(text).toContain('remise en main propre contre décharge');
    expect(text).toContain('Décharge');
    expect(text).toContain('commissaire de justice');
  });

  it('un acte de commissaire de justice ne porte pas de décharge et reste conforme à l’article 442', async () => {
    addNotice('20000000-0000-4000-8000-0000000000c1', { deliveryMethod: 'BAILIFF', occupyByDate: null });
    const result = await build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: '20000000-0000-4000-8000-0000000000c1' });
    const text = render('LANDLORD_REPOSSESSION_NOTICE', result.context);
    expect(text).toContain('par acte de commissaire de justice');
    expect(text).toContain('Cette forme est conforme');
    expect(text).toContain('dans les trois mois suivant la date de reprise');
    expect(text).not.toContain('Lu et approuvé');
  });

  it('une lettre recommandée est signalée comme différente des formes de l’article 442', async () => {
    addNotice('20000000-0000-4000-8000-0000000000c2', { deliveryMethod: 'REGISTERED_LETTER' });
    const result = await build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: '20000000-0000-4000-8000-0000000000c2' });
    expect(result.context.CONGE_FORME_PRECISION).toContain('doubler');
  });

  it('erreurs de source', async () => {
    await expectStatus(build('LANDLORD_REPOSSESSION_NOTICE', {}), 400);
    await expectStatus(
      build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: '20000000-0000-4000-8000-00000000ffff' }),
      404
    );
    await expectStatus(build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeForeign }), 404);
    await expectStatus(build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeOtherLease }), 400);
    await expectStatus(build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS.noticeTenant }), 400);
    await expectStatus(build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS_EXTRA.bailiff }), 400);
  });

  it('refuse un bail professionnel', async () => {
    await expectStatus(
      build('LANDLORD_REPOSSESSION_NOTICE', { noticeId: IDS_EXTRA.proRepossession }, IDS.professionalLease),
      400,
      'Le congé pour reprise vise un bail d’habitation ; utilisez la notification de non-renouvellement motivée.'
    );
  });
});

describe('6. notification de non-renouvellement', () => {
  it('habitation : motif de l’article 439 et précisions', async () => {
    const result = await build('NON_RENEWAL_NOTICE', { noticeId: IDS.noticeLandlord });
    const text = render('NON_RENEWAL_NOTICE', result.context);
    expectCommon(text, 'NON_RENEWAL_NOTICE');
    expect(result.links).toEqual({ noticeId: IDS.noticeLandlord });
    expect(text).toContain('reprise du logement par le bailleur');
    expect(text).toContain('article 439');
    expect(text).toContain('Reprise pour y loger le fils du propriétaire');
    expect(text).toContain('31/12/2026');
    expect(text).toContain('3 mois');
    expect(text).not.toContain('article 126 de l’AUDCG');
  });

  it('habitation : manquement du locataire sans précision', async () => {
    const result = await build('NON_RENEWAL_NOTICE', { noticeId: IDS_EXTRA.bailiff });
    const text = render('NON_RENEWAL_NOTICE', result.context);
    expect(text).toContain('manquement du locataire à ses obligations');
    expect(text).toContain('Aucune précision complémentaire');
    expect(text).toContain('par acte de commissaire de justice');
  });

  it('professionnel : refus avec indemnité d’éviction (article 126)', async () => {
    const result = await build('NON_RENEWAL_NOTICE', { noticeId: IDS_EXTRA.proEviction }, IDS.professionalLease);
    const text = render('NON_RENEWAL_NOTICE', result.context);
    expectCommon(text, 'NON_RENEWAL_NOTICE', 'BAIL-2026-0200');
    expect(text).toContain('indemnité d’éviction');
    expect(text).toContain('article 126 de l’AUDCG');
    expect(text).toContain('6 mois');
    expect(text).not.toContain('article 439 permet');
  });

  it('professionnel : motif grave et légitime (article 127)', async () => {
    const result = await build('NON_RENEWAL_NOTICE', { noticeId: IDS_EXTRA.proBreach }, IDS.professionalLease);
    const text = render('NON_RENEWAL_NOTICE', result.context);
    expect(text).toContain('article 127 de l’AUDCG');
    expect(text).toContain('Sous-location non autorisée');
  });

  it('erreurs de source et vente', async () => {
    await expectStatus(build('NON_RENEWAL_NOTICE', {}), 400);
    await expectStatus(build('NON_RENEWAL_NOTICE', { noticeId: IDS.noticeForeign }), 404);
    await expectStatus(build('NON_RENEWAL_NOTICE', { noticeId: IDS.noticeOtherLease }), 400);
    await expectStatus(build('NON_RENEWAL_NOTICE', { noticeId: IDS.noticeTenant }), 400);
    await expectStatus(
      build('NON_RENEWAL_NOTICE', { noticeId: IDS_EXTRA.sale }),
      400,
      'La vente du bien n’est pas un motif de refus de reconduction (art. 439).'
    );
  });
});

describe('7. accusé de réception du préavis du locataire', () => {
  it('dates, préavis et dépôt de garantie (article 416)', async () => {
    const result = await build('TENANT_NOTICE_ACKNOWLEDGMENT', { noticeId: IDS.noticeTenant });
    const text = render('TENANT_NOTICE_ACKNOWLEDGMENT', result.context);
    expectCommon(text, 'TENANT_NOTICE_ACKNOWLEDGMENT');
    expect(result.links).toEqual({ noticeId: IDS.noticeTenant });
    expect(text).toContain('25/08/2026');
    expect(text).toContain('01/12/2026');
    expect(text).toContain('3 mois');
    expect(text).toContain('s’achève le 25/11/2026');
    expect(text).toContain('respecte ce délai');
    expect(text).toContain('dans le mois qui suit la remise des clés');
    expect(text).toContain('300 000 FCFA');
  });

  it('bail professionnel : la restitution relève du bail', async () => {
    addNotice('20000000-0000-4000-8000-0000000000c3', {
      kind: 'TENANT_NOTICE',
      leaseId: IDS.professionalLease,
      reason: 'TENANT_DEPARTURE'
    });
    const result = await build(
      'TENANT_NOTICE_ACKNOWLEDGMENT',
      { noticeId: '20000000-0000-4000-8000-0000000000c3' },
      IDS.professionalLease
    );
    expect(result.context.AR_RESTITUTION).toContain('stipulations du bail');
  });

  it('erreurs de source', async () => {
    await expectStatus(build('TENANT_NOTICE_ACKNOWLEDGMENT', {}), 400);
    await expectStatus(build('TENANT_NOTICE_ACKNOWLEDGMENT', { noticeId: IDS.noticeForeign }), 404);
    await expectStatus(build('TENANT_NOTICE_ACKNOWLEDGMENT', { noticeId: IDS.noticeOtherLease }), 400);
    await expectStatus(build('TENANT_NOTICE_ACKNOWLEDGMENT', { noticeId: IDS.noticeLandlord }), 400);
  });
});

describe('8. réponse à la demande de renouvellement', () => {
  it('depuis la réponse : acceptation aux conditions actuelles', async () => {
    const result = await build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS_EXTRA.response });
    const text = render('RENEWAL_REQUEST_RESPONSE', result.context);
    expectCommon(text, 'RENEWAL_REQUEST_RESPONSE');
    expect(result.links).toEqual({ noticeId: IDS_EXTRA.response });
    expect(text).toContain('accepte le renouvellement du bail aux conditions actuelles');
    expect(text).toContain('reçue le 15/09/2026');
    expect(text).toContain('20/10/2026');
    expect(text).toContain('article 439');
  });

  it('depuis la demande : retrouve la réponse qui lui répond', async () => {
    const result = await build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS.noticeRenewalRequest });
    expect(result.links).toEqual({ noticeId: IDS.noticeRenewalRequest });
    expect(result.context.RR_DECISION).toContain('Le bailleur accepte');
  });

  it('nouvelles conditions : loyer et durée de la réponse', async () => {
    const result = await build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS_EXTRA.responseNewTerms });
    const text = render('RENEWAL_REQUEST_RESPONSE', result.context);
    expect(text).toContain('à de nouvelles conditions');
    expect(text).toContain('175 000 FCFA');
    expect(text).toContain('24 mois');
  });

  it('refus, bail professionnel : articles 124, 126 et 127', async () => {
    addNotice('20000000-0000-4000-8000-0000000000c4', {
      kind: 'RENEWAL_REQUEST',
      reason: null,
      leaseId: IDS.professionalLease
    });
    addNotice('20000000-0000-4000-8000-0000000000c5', {
      kind: 'RENEWAL_RESPONSE',
      reason: 'RENEWAL_REFUSED',
      reasonDetails: 'Démolition de l’immeuble',
      respondsToNoticeId: '20000000-0000-4000-8000-0000000000c4',
      leaseId: IDS.professionalLease
    });
    const result = await build(
      'RENEWAL_REQUEST_RESPONSE',
      { noticeId: '20000000-0000-4000-8000-0000000000c4' },
      IDS.professionalLease
    );
    const text = render('RENEWAL_REQUEST_RESPONSE', result.context);
    expectCommon(text, 'RENEWAL_REQUEST_RESPONSE', 'BAIL-2026-0200');
    expect(text).toContain('refuse le renouvellement');
    expect(text).toContain('Démolition de l’immeuble');
    expect(text).toContain('article 124 de l’AUDCG');
    expect(text).toContain('126');
    expect(text).toContain('127');
  });

  it('erreurs de source', async () => {
    await expectStatus(build('RENEWAL_REQUEST_RESPONSE', {}), 400);
    await expectStatus(build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS.noticeForeign }), 404);
    await expectStatus(build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS.noticeOtherLease }), 400);
    await expectStatus(build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS.noticeLandlord }), 400);
    await expectStatus(
      build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS_EXTRA.requestNoAnswer }),
      400,
      'Enregistrez d’abord la réponse à la demande de renouvellement.'
    );
  });

  it('une réponse d’un autre bail ne répond pas à la demande', async () => {
    // La réponse « autre bail » vise la demande de ce bail : elle ne doit pas être choisie.
    const result = await build('RENEWAL_REQUEST_RESPONSE', { noticeId: IDS.noticeRenewalRequest });
    expect(result.context.RR_DECISION).not.toContain('refuse');
  });
});

describe('15. lettre de demande de résiliation', () => {
  it('depuis le dossier : détail de la dette et rattachement au dossier', async () => {
    const result = await build('TERMINATION_REQUEST_LETTER', { legalCaseId: IDS.legalCase });
    expect(result.links).toEqual({ legalCaseId: IDS.legalCase });
    const text = render('TERMINATION_REQUEST_LETTER', result.context);
    expectCommon(text, 'TERMINATION_REQUEST_LETTER');
    expect(text).toContain('loyers impayés');
    expect(text).toContain('CTX-2026-0001');
    expect(text).toContain('Loyer et charges de septembre 2026');
    expect(text).toContain('Loyer et charges de novembre 2026');
    expect(text).toContain('Frais de procédure : Sommation');
    expect(text).toContain('Total dû à ce jour : 500 000 FCFA');
    expect(text).toContain('trente jours calendaires');
    expect(text).toContain('forclusion');
    expect(text).toContain('article 445');
    expect(text).toContain('article 443');
    expect(text).toContain('n’emporte pas, à elle seule, l’expulsion');
    expect(text).toContain('décision de justice exécutée par un commissaire de justice');
  });

  it('depuis un congé : pas de détail de dette, délai de contestation daté', async () => {
    const result = await build('TERMINATION_REQUEST_LETTER', { noticeId: IDS.noticeTermination });
    expect(result.links).toEqual({ noticeId: IDS.noticeTermination });
    const text = render('TERMINATION_REQUEST_LETTER', result.context);
    expectCommon(text, 'TERMINATION_REQUEST_LETTER');
    expect(text).toContain('Trois mois de loyer impayés');
    expect(text).toContain('par lettre recommandée avec accusé de réception');
    expect(text).toContain('24/09/2026');
    expect(text).not.toContain('Total dû à ce jour');
    expect(text).toContain('Aucun décompte de sommes');
  });

  it('dossier sans impayé : aucune somme réclamée', async () => {
    mockDb.legalCase.rows.push({
      ...mockDb.legalCase.rows.find((r: any) => r.id === IDS.legalCase),
      id: '40000000-0000-4000-8000-0000000000c1',
      reason: 'OTHER_BREACH'
    });
    const result = await build('TERMINATION_REQUEST_LETTER', { legalCaseId: '40000000-0000-4000-8000-0000000000c1' });
    expect(result.context.RES_LIGNES).toEqual([]);
    expect(result.context.RES_SOMMES_INTRO).toContain('ne porte pas sur le paiement');
    const text = render('TERMINATION_REQUEST_LETTER', result.context);
    expect(text).toContain('manquement du locataire');
  });

  it('erreurs de source', async () => {
    await expectStatus(build('TERMINATION_REQUEST_LETTER', {}), 400);
    await expectStatus(build('TERMINATION_REQUEST_LETTER', { legalCaseId: IDS.legalCaseForeign }), 404);
    await expectStatus(build('TERMINATION_REQUEST_LETTER', { legalCaseId: IDS.legalCaseOtherLease }), 400);
    await expectStatus(
      build('TERMINATION_REQUEST_LETTER', { legalCaseId: '40000000-0000-4000-8000-00000000ffff' }),
      404
    );
    await expectStatus(build('TERMINATION_REQUEST_LETTER', { noticeId: IDS.noticeForeign }), 404);
    await expectStatus(build('TERMINATION_REQUEST_LETTER', { noticeId: IDS.noticeOtherLease }), 400);
    await expectStatus(build('TERMINATION_REQUEST_LETTER', { noticeId: IDS.noticeLandlord }), 400);
  });

  it('isolation : une source d’une autre agence reste introuvable', () => {
    expect(OTHER_AGENCY).not.toBe(AGENCY);
    const foreign = mockDb.leaseNotice.rows.find((r: any) => r.id === IDS.noticeForeign);
    expect(foreign.tenantId).toBe(OTHER_AGENCY);
  });
});
