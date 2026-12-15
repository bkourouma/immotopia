/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Famille « litigation » des documents de fin de bail (spec 053, lot 5) : mise en demeure de
 * payer, protocole d'accord, engagement de libérer les lieux, bordereau de transmission, fiche
 * de suivi. Le contexte est construit sur la base en mémoire du jeu de données complet, puis le
 * VRAI modèle DOCX est rendu et son texte relu.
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
import { formatDay, formatMoney } from '../../src/lib/lease-endings/documents/context-helpers';
import { LEASE_ENDING_TEMPLATE_META } from '../../src/lib/documents/lease-ending-content/meta';
import { buildStandardTemplate } from '../../src/lib/documents/docx-standard-templates';
import { renderDocxBuffer } from '../../src/services/docx-renderer';

const NOW = new Date('2026-12-14T10:00:00.000Z');
const REVIEW = 'Modèle à faire relire par un juriste avant diffusion';

beforeAll(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'queueMicrotask'
    ]
  });
});
afterAll(() => jest.useRealTimers());

type Source = Record<string, any>;

const generate = (docType: any, source: Source, tenantId = AGENCY) =>
  buildLeaseEndingContextDetailed(tenantId, docType, { leaseId: IDS.lease, ...source });

/** Rend le vrai modèle avec le contexte et renvoie le texte de word/document.xml. */
function renderText(docType: keyof typeof LEASE_ENDING_TEMPLATE_META, context: Record<string, any>): string {
  const key = LEASE_ENDING_TEMPLATE_META[docType].key;
  const buffer = renderDocxBuffer(buildStandardTemplate(key), {
    REFERENCE_DOCUMENT: 'DOC-2026-0001',
    DATE_EMISSION_DOCUMENT: '14/12/2026',
    ...context
  });
  const xml = new PizZip(buffer).file('word/document.xml')!.asText();
  return (xml.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) ?? [])
    .map(part => part.replace(/<[^>]+>/g, ''))
    .join('\n')
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

async function render(docType: keyof typeof LEASE_ENDING_TEMPLATE_META, source: Source) {
  const result = await generate(docType, source);
  return { result, text: renderText(docType, result.context) };
}

function expectCommon(text: string, docType: keyof typeof LEASE_ENDING_TEMPLATE_META) {
  const meta = LEASE_ENDING_TEMPLATE_META[docType];
  expect(text).not.toContain('{{');
  expect(text).not.toContain('}}');
  expect(text.toUpperCase()).toContain(meta.title.toUpperCase());
  expect(text).toContain(meta.article);
  expect(text).toContain('Awa Koné');
  expect(text).toContain('BAIL-2026-0012');
  expect(text).toContain(formatMoney(150000, 'FCFA'));
  expect(text).toContain('Agence Test');
  expect(text).not.toMatch(/huissier/i);
  expect(text).not.toMatch(/déguerpissement/i);
  expect(text.includes(REVIEW)).toBe(meta.reviewRequired);
}

/** Créance du dossier : trois loyers de 150 000 + frais de sommation à récupérer de 50 000. */
const CLAIM_TOTAL = formatMoney(500000, 'FCFA');

describe('14. PAYMENT_FORMAL_NOTICE', () => {
  it('rend la mise en demeure d’habitation (délai du réglage d’agence)', async () => {
    const { result, text } = await render('PAYMENT_FORMAL_NOTICE', { legalCaseId: IDS.legalCase });
    expectCommon(text, 'PAYMENT_FORMAL_NOTICE');
    expect(result.links).toEqual({ legalCaseId: IDS.legalCase });
    expect(text).toContain(CLAIM_TOTAL);
    expect(text).toContain('Loyer et charges de septembre 2026');
    expect(text).toContain('Sommation');
    expect(text).toContain('CTX-2026-0001');
    expect(text).toContain('procédure prévue par la loi');
    expect(text).toContain('décision de justice');
    const days = Number(result.context.DELAI_JOURS);
    expect(days).toBeGreaterThan(0);
    expect(result.context.DATE_LIMITE_PAIEMENT).toBe(formatDay(new Date(NOW.getTime() + days * 86_400_000)));
    expect(text).not.toContain('article 133');
  });

  it('délai saisi : date limite = date du jour + délai (UTC)', async () => {
    const { result, text } = await render('PAYMENT_FORMAL_NOTICE', {
      legalCaseId: IDS.legalCase,
      extra: { paymentDeadlineDays: 15 }
    });
    expect(result.context.DATE_LIMITE_PAIEMENT).toBe('29/12/2026');
    expect(text).toContain('29/12/2026');
    expect(text).toContain('15 jours');
  });

  it('refuse un délai invalide', async () => {
    await expect(
      generate('PAYMENT_FORMAL_NOTICE', { legalCaseId: IDS.legalCase, extra: { paymentDeadlineDays: 0 } })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  describe('bail professionnel', () => {
    const PRO_CASE = '40000000-0000-4000-8000-0000000000aa';
    beforeAll(() => {
      mockDb.legalCase.rows.push({
        ...mockDb.legalCase.rows.find((r: any) => r.id === IDS.legalCase),
        id: PRO_CASE,
        leaseId: IDS.professionalLease,
        reference: 'CTX-2026-0090',
        track: 'PROFESSIONAL'
      });
      mockDb.rentalInstallment.rows.push({
        id: 'installment-pro-1',
        tenant_id: AGENCY,
        lease_id: IDS.professionalLease,
        period_year: 2026,
        period_month: 10,
        due_date: day('2026-10-05'),
        status: 'OVERDUE',
        currency: 'FCFA',
        amount_rent: 150000,
        amount_service: 0,
        amount_other_fees: 0,
        penalty_amount: 0,
        amount_paid: 0,
        kind: 'RENT'
      });
    });

    it('un mois par défaut et mentions de l’art. 133', async () => {
      const result = await buildLeaseEndingContextDetailed(AGENCY, 'PAYMENT_FORMAL_NOTICE' as any, {
        leaseId: IDS.professionalLease,
        legalCaseId: PRO_CASE
      });
      const text = renderText('PAYMENT_FORMAL_NOTICE', result.context);
      expect(result.context.DELAI_JOURS).toBe('30');
      expect(result.context.DATE_LIMITE_PAIEMENT).toBe('13/01/2027');
      expect(text).toContain('Clause violée');
      expect(text).toContain('délai d’un mois à compter de la réception');
      expect(text).toContain('article 133 de l’AUDCG');
      expect(text).not.toContain('{{');
    });

    it('refuse un délai inférieur à un mois', async () => {
      await expect(
        buildLeaseEndingContextDetailed(AGENCY, 'PAYMENT_FORMAL_NOTICE' as any, {
          leaseId: IDS.professionalLease,
          legalCaseId: PRO_CASE,
          extra: { paymentDeadlineDays: 10 }
        })
      ).rejects.toMatchObject({ statusCode: 400 });
    });
  });
});

describe('16. PAYMENT_PLAN_AGREEMENT', () => {
  it('rend le protocole avec le tableau des échéances et lie le dossier', async () => {
    const { result, text } = await render('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: IDS.plan });
    expectCommon(text, 'PAYMENT_PLAN_AGREEMENT');
    expect(result.links).toEqual({ paymentPlanId: IDS.plan, legalCaseId: IDS.legalCase });
    expect(text).toContain(formatMoney(450000, 'FCFA'));
    for (const date of ['05/01/2027', '05/02/2027', '05/03/2027']) expect(text).toContain(date);
    expect(text.split(formatMoney(150000, 'FCFA')).length).toBeGreaterThanOrEqual(4);
    expect(text).toContain('5 jours');
    expect(text).toContain('immédiatement exigible');
    expect(text).toContain('CTX-2026-0001');
  });

  it('échéancier sans ligne : 400 ; sans identifiant : 400 ; autre bail : 400 ; inconnu : 404', async () => {
    mockDb.rentalPaymentPlan.rows.push({
      id: '50000000-0000-4000-8000-0000000000bb',
      tenantId: AGENCY,
      leaseId: IDS.lease,
      legalCaseId: null,
      totalAmount: 1,
      currency: 'FCFA',
      startDate: day('2027-01-05'),
      graceDays: 0
    });
    await expect(
      generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: '50000000-0000-4000-8000-0000000000bb' })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(generate('PAYMENT_PLAN_AGREEMENT', {})).rejects.toMatchObject({ statusCode: 400 });
    await expect(generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: IDS.planOtherLease })).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(
      generate('PAYMENT_PLAN_AGREEMENT', { paymentPlanId: '50000000-0000-4000-8000-0000000000ff' })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('17. VACATE_COMMITMENT', () => {
  it('rend l’engagement depuis un dossier, avec le dépôt détenu', async () => {
    const { result, text } = await render('VACATE_COMMITMENT', {
      legalCaseId: IDS.legalCase,
      extra: { vacateBy: '2027-01-31' }
    });
    expectCommon(text, 'VACATE_COMMITMENT');
    expect(result.links).toEqual({ legalCaseId: IDS.legalCase });
    expect(text).toContain('31/01/2027');
    expect(text).toContain(formatMoney(300000, 'FCFA'));
    expect(text).toContain('décompte de sortie');
    expect(text).toContain('dans le mois de la remise des clés');
  });

  it('depuis une sortie : links.exitId', async () => {
    const { result } = await render('VACATE_COMMITMENT', { exitId: IDS.exit, extra: { vacateBy: '2027-01-31' } });
    expect(result.links).toEqual({ exitId: IDS.exit });
  });

  it('erreurs : date absente ou invalide, aucune source, autre bail, autre agence', async () => {
    await expect(generate('VACATE_COMMITMENT', { exitId: IDS.exit })).rejects.toThrow(
      'La date de départ est obligatoire.'
    );
    await expect(
      generate('VACATE_COMMITMENT', { exitId: IDS.exit, extra: { vacateBy: '2027-02-30' } })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(generate('VACATE_COMMITMENT', { extra: { vacateBy: '2027-01-31' } })).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(
      generate('VACATE_COMMITMENT', { exitId: IDS.exitOtherLease, extra: { vacateBy: '2027-01-31' } })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      generate('VACATE_COMMITMENT', { legalCaseId: IDS.legalCaseForeign, extra: { vacateBy: '2027-01-31' } })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('18. LEGAL_TRANSMITTAL_SLIP', () => {
  it('rend le bordereau : destinataire, pièces choisies, décompte', async () => {
    const { result, text } = await render('LEGAL_TRANSMITTAL_SLIP', {
      legalCaseId: IDS.legalCase,
      extra: { attachmentIds: [IDS.attachmentA, IDS.attachmentB] }
    });
    expectCommon(text, 'LEGAL_TRANSMITTAL_SLIP');
    expect(result.links).toEqual({ legalCaseId: IDS.legalCase });
    expect(text).toContain('Commissaire de justice — Étude Kouassi');
    expect(text).toContain('etude@kouassi.ci');
    expect(text).toContain('Sommation de payer signifiée');
    expect(text).toContain('Acte signifié');
    expect(text).toContain('Accusé de réception');
    expect(text).toContain('05/12/2026');
    expect(text).toContain(CLAIM_TOTAL);
    expect(text).not.toContain('Aucune pièce jointe');
    expect(text).not.toContain('Pièce d’un autre bail');
  });

  it('destinataire choisi (avocat) et aucune pièce : « Aucune pièce jointe »', async () => {
    const { text } = await render('LEGAL_TRANSMITTAL_SLIP', {
      legalCaseId: IDS.legalCase,
      extra: { recipientPartnerId: IDS.partnerLawyer }
    });
    expect(text).toContain('Avocat — Cabinet Yao');
    expect(text).toContain('Aucune pièce jointe');
    expect(text).not.toContain('{{');
  });

  it('erreurs : sans destinataire 400, partenaire inconnu 404, pièces d’un autre bail 400 / inconnues 404', async () => {
    mockDb.legalCase.rows.push({
      ...mockDb.legalCase.rows.find((r: any) => r.id === IDS.legalCase),
      id: '40000000-0000-4000-8000-0000000000cc',
      bailiffPartnerId: null,
      lawyerPartnerId: null
    });
    await expect(
      generate('LEGAL_TRANSMITTAL_SLIP', { legalCaseId: '40000000-0000-4000-8000-0000000000cc' })
    ).rejects.toThrow('Choisissez le destinataire du bordereau.');
    await expect(
      generate('LEGAL_TRANSMITTAL_SLIP', {
        legalCaseId: IDS.legalCase,
        extra: { recipientPartnerId: '70000000-0000-4000-8000-0000000000ff' }
      })
    ).rejects.toMatchObject({ statusCode: 404 });
    mockDb.legalPartner.rows.push({
      id: '70000000-0000-4000-8000-0000000000dd',
      tenantId: OTHER_AGENCY,
      kind: 'BAILIFF',
      name: 'Étude étrangère'
    });
    await expect(
      generate('LEGAL_TRANSMITTAL_SLIP', {
        legalCaseId: IDS.legalCase,
        extra: { recipientPartnerId: '70000000-0000-4000-8000-0000000000dd' }
      })
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      generate('LEGAL_TRANSMITTAL_SLIP', {
        legalCaseId: IDS.legalCase,
        extra: { attachmentIds: [IDS.attachmentOtherLease] }
      })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      generate('LEGAL_TRANSMITTAL_SLIP', {
        legalCaseId: IDS.legalCase,
        extra: { attachmentIds: ['80000000-0000-4000-8000-0000000000ff'] }
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('une pièce d’une autre agence : 404', async () => {
    const id = '80000000-0000-4000-8000-0000000000ee';
    mockDb.rentalDocument.rows.push({
      id,
      tenant_id: OTHER_AGENCY,
      lease_id: IDS.foreignLease,
      title: 'Pièce étrangère',
      category: 'OTHER'
    });
    await expect(
      generate('LEGAL_TRANSMITTAL_SLIP', { legalCaseId: IDS.legalCase, extra: { attachmentIds: [id] } })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('19. LEGAL_CASE_FOLLOWUP_SHEET', () => {
  it('rend la fiche du propriétaire : étape, audiences, frais, créance, intervenants', async () => {
    const { result, text } = await render('LEGAL_CASE_FOLLOWUP_SHEET', { legalCaseId: IDS.legalCase });
    expectCommon(text, 'LEGAL_CASE_FOLLOWUP_SHEET');
    expect(result.links).toEqual({ legalCaseId: IDS.legalCase });
    expect(text).toContain('CTX-2026-0001');
    expect(text).toContain('Loyers impayés');
    expect(text).toContain('Phase amiable');
    expect(text).toContain('30/12/2026');
    expect(text).toContain('20/01/2027');
    expect(text).toContain('Chambre des référés');
    expect(text).toContain('Sommation');
    expect(text).toContain('Frais du commissaire de justice');
    expect(text).toContain(formatMoney(50000, 'FCFA'));
    expect(text).toContain(CLAIM_TOTAL);
    expect(text).toContain('Étude Kouassi');
    expect(text).toContain('Cabinet Yao');
    expect(result.context.DOSSIER_ETAPE).not.toBe('FORMAL_NOTICE');
  });
});

describe('contrôles de source communs', () => {
  const dossiers = ['PAYMENT_FORMAL_NOTICE', 'LEGAL_TRANSMITTAL_SLIP', 'LEGAL_CASE_FOLLOWUP_SHEET'] as const;

  it.each(dossiers)(
    '%s : dossier absent 400, inconnu ou d’une autre agence 404, d’un autre bail 400',
    async docType => {
      await expect(generate(docType, {})).rejects.toMatchObject({ statusCode: 400 });
      await expect(generate(docType, { legalCaseId: '40000000-0000-4000-8000-0000000000ff' })).rejects.toMatchObject({
        statusCode: 404
      });
      await expect(generate(docType, { legalCaseId: IDS.legalCaseForeign })).rejects.toMatchObject({ statusCode: 404 });
      await expect(generate(docType, { legalCaseId: IDS.legalCaseOtherLease })).rejects.toMatchObject({
        statusCode: 400
      });
    }
  );

  it('bail d’une autre agence : 404', async () => {
    await expect(
      buildLeaseEndingContextDetailed(AGENCY, 'LEGAL_CASE_FOLLOWUP_SHEET' as any, {
        leaseId: IDS.foreignLease,
        legalCaseId: IDS.legalCase
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
