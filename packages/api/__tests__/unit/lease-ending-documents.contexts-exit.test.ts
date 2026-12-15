/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 5 : famille « exit » des documents de fin de bail (convocation à l'état des
 * lieux, procès-verbal des clés, décompte, restitution du dépôt, attestation). Base en mémoire.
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

type Type = keyof typeof LEASE_ENDING_TEMPLATE_META;

const TYPES: Type[] = [
  'EXIT_INSPECTION_CONVOCATION',
  'KEYS_HANDOVER_REPORT',
  'EXIT_FINAL_STATEMENT',
  'DEPOSIT_REFUND_LETTER',
  'LEASE_END_CERTIFICATE'
];
const MEETING = '2026-11-28T09:30:00.000Z';

const generate = (docType: Type, exitId: string | undefined, extra: any = {}, tenant = AGENCY, leaseId = IDS.lease) =>
  buildLeaseEndingContextDetailed(tenant, docType as any, {
    leaseId,
    exitId,
    extra: docType === 'EXIT_INSPECTION_CONVOCATION' ? { meetingAt: MEETING, ...extra } : extra
  });

function render(docType: Type, context: Record<string, any>): string {
  const buffer = renderDocxBuffer(buildStandardTemplate(LEASE_ENDING_TEMPLATE_META[docType].key as any), context);
  const xml = new PizZip(buffer).file('word/document.xml')!.asText();
  return xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const addExit = (id: string, over: Record<string, any>) => {
  mockDb.leaseExit.rows.push({ ...mockDb.leaseExit.rows.find((r: any) => r.id === IDS.exit), id, ...over });
  return id;
};

describe('documents de sortie : modèles rendus', () => {
  it.each(TYPES)('%s : texte complet, sans balise, sans mot interdit', async docType => {
    const { context, links } = await generate(docType, IDS.exit);
    const text = render(docType, context);
    const meta = LEASE_ENDING_TEMPLATE_META[docType];
    expect(links).toEqual({ exitId: IDS.exit });
    expect(text).not.toContain('{{');
    expect(text).not.toContain('}}');
    expect(text).toContain(meta.title.toUpperCase());
    expect(text).toContain(meta.article);
    expect(text).toContain('Awa Koné');
    expect(text).toContain('BAIL-2026-0012');
    expect(text).toContain(formatMoney(150000, 'FCFA'));
    expect(text).not.toMatch(/relecture/i);
    expect(text).not.toMatch(/huissier|déguerpissement/i);
  });

  it('convocation : rendez-vous, lieu par défaut et documents par défaut', async () => {
    const { context } = await generate('EXIT_INSPECTION_CONVOCATION', IDS.exit);
    const text = render('EXIT_INSPECTION_CONVOCATION', context);
    expect(text).toContain('28/11/2026 à 09h30');
    expect(text).toContain('Rue des Palmiers, Cocody');
    expect(text).toContain('Les clés du bien et toute pièce utile à l’état des lieux');
    expect(text).toContain(formatDay(day('2026-12-01')));
    const custom = await generate('EXIT_INSPECTION_CONVOCATION', IDS.exit, {
      meetingPlace: 'Bureau de l’agence',
      documentsToBring: 'Les quittances'
    });
    expect(custom.context.RDV_LIEU).toBe('Bureau de l’agence');
    expect(custom.context.RDV_DOCUMENTS).toBe('Les quittances');
  });

  it('procès-verbal : clés, compteurs, adresse, date limite', async () => {
    const { context } = await generate('KEYS_HANDOVER_REPORT', IDS.exit);
    const text = render('KEYS_HANDOVER_REPORT', context);
    for (const part of ['01/12/2026 à 10h00', '12345', '678', 'Marcory, Abidjan', '01/01/2027']) {
      expect(text).toContain(part);
    }
    expect(context.CLES_NOMBRE).toBe('3');
  });

  it('procès-verbal : compteurs absents « non relevé »', async () => {
    const id = addExit('30000000-0000-4000-8000-0000000000a1', {
      meters: { electricity: '1' },
      tenantNewAddress: null,
      keysCount: null
    });
    const { context } = await generate('KEYS_HANDOVER_REPORT', id);
    expect(context.COMPTEUR_EAU).toBe('non relevé');
    expect(context.COMPTEUR_GAZ).toBe('non relevé');
    expect(context.CLES_NOMBRE).toBe('non renseigné');
    expect(context.LOCATAIRE_NOUVELLE_ADRESSE).toBe('non communiquée');
  });

  it('décompte : montants figés, retenues et origine', async () => {
    const { context } = await generate('EXIT_FINAL_STATEMENT', IDS.exit);
    const text = render('EXIT_FINAL_STATEMENT', context);
    for (const part of [
      formatMoney(300000, 'FCFA'),
      formatMoney(100000, 'FCFA'),
      formatMoney(200000, 'FCFA'),
      'Peinture du salon',
      'État des lieux de sortie',
      'Solde nul',
      '02/12/2026'
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('Aucune retenue.');
  });

  it('décompte sans retenue : « Aucune retenue. »', async () => {
    const { context } = await generate('EXIT_FINAL_STATEMENT', IDS.exitUnbalanced);
    const text = render('EXIT_FINAL_STATEMENT', context);
    expect(text).toContain('Aucune retenue.');
    expect(text).toContain('Solde à restituer au locataire');
  });

  it('lettre de restitution : solde > 0 puis solde nul puis solde < 0', async () => {
    const positive = await generate('DEPOSIT_REFUND_LETTER', IDS.exitUnbalanced);
    const text = render('DEPOSIT_REFUND_LETTER', positive.context);
    expect(text).toContain(`s’élève à ${formatMoney(300000, 'FCFA')}`);
    expect(text).toContain('01/01/2027');

    const zero = render('DEPOSIT_REFUND_LETTER', (await generate('DEPOSIT_REFUND_LETTER', IDS.exit)).context);
    expect(zero).toContain('Aucune somme n’est à restituer');
    expect(zero).toContain('Peinture du salon');

    const id = addExit('30000000-0000-4000-8000-0000000000a2', {
      finalStatement: {
        depositHeld: '300000.00',
        arrears: '500000.00',
        deductions: [],
        deductionsTotal: '0.00',
        balance: '-200000.00',
        currency: 'FCFA',
        computedAt: '2026-12-02T09:00:00.000Z'
      },
      finalBalance: -200000
    });
    const negative = render('DEPOSIT_REFUND_LETTER', (await generate('DEPOSIT_REFUND_LETTER', id)).context);
    expect(negative).toContain('Aucune somme n’est à restituer');
    expect(negative).toContain(`restant dû par vous s’élève à ${formatMoney(200000, 'FCFA')}`);
  });

  it('attestation : période jusqu’à la remise des clés', async () => {
    const { context } = await generate('LEASE_END_CERTIFICATE', IDS.exit);
    const text = render('LEASE_END_CERTIFICATE', context);
    expect(text).toContain('du 01/01/2025 au 01/12/2026');
    expect(text).toContain('solde nul');
  });

  it('attestation : sans clés, date de départ prévue', async () => {
    const id = addExit('30000000-0000-4000-8000-0000000000a3', { keysReturnedAt: null });
    const { context } = await generate('LEASE_END_CERTIFICATE', id);
    expect(context.OCCUPATION_PHRASE).toBe('du 01/01/2025 au 01/12/2026');
  });
});

describe('documents de sortie : erreurs', () => {
  const failure = async (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (error: any) => error
    );

  it.each(TYPES)('%s : source absente 400, inconnue 404, autre bail 400', async docType => {
    expect((await failure(generate(docType, undefined)))?.statusCode).toBe(400);
    expect((await failure(generate(docType, '30000000-0000-4000-8000-0000000000ff')))?.statusCode).toBe(404);
    expect((await failure(generate(docType, IDS.exitOtherLease)))?.statusCode).toBe(400);
  });

  it('sortie d’une autre agence : 404', async () => {
    const id = addExit('30000000-0000-4000-8000-0000000000b1', { tenantId: OTHER_AGENCY });
    expect((await failure(generate('KEYS_HANDOVER_REPORT', id)))?.statusCode).toBe(404);
    expect((await failure(generate('KEYS_HANDOVER_REPORT', IDS.exit, {}, OTHER_AGENCY)))?.statusCode).toBe(404);
  });

  it('convocation sans meetingAt : 400', async () => {
    const error = await failure(
      buildLeaseEndingContextDetailed(AGENCY, 'EXIT_INSPECTION_CONVOCATION' as any, {
        leaseId: IDS.lease,
        exitId: IDS.exit
      })
    );
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe('La date du rendez-vous est obligatoire.');
  });

  it('procès-verbal sans clés rendues : 409 EXIT_STEP_ORDER', async () => {
    const id = addExit('30000000-0000-4000-8000-0000000000c1', { keysReturnedAt: null });
    const error = await failure(generate('KEYS_HANDOVER_REPORT', id));
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('EXIT_STEP_ORDER');
  });

  it.each(['EXIT_FINAL_STATEMENT', 'DEPOSIT_REFUND_LETTER'] as Type[])(
    '%s : décompte non arrêté 409',
    async docType => {
      for (const id of [
        IDS.exitNoStatement,
        addExit('30000000-0000-4000-8000-0000000000d1', { finalStatementLockedAt: null })
      ]) {
        const error = await failure(generate(docType, id));
        expect(error.statusCode).toBe(409);
        expect(error.code).toBe('EXIT_STEP_ORDER');
        expect(error.message).toBe('Le décompte n’est pas arrêté : arrêtez-le avant de générer le document.');
      }
    }
  );

  const BALANCE_CODE = 'LEASE_END_CERTIFICATE_BALANCE';
  const refundStep = (exitId: string, status: string, tenantId = AGENCY) =>
    mockDb.leaseExitStep.rows.push({
      id: `step-${exitId}-${tenantId}`,
      tenantId,
      exitId,
      code: 'DEPOSIT_REFUND',
      position: 7,
      status
    });

  it('attestation : décompte non arrêté = 409 avec son message', async () => {
    for (const id of [
      IDS.exitNoStatement,
      addExit('30000000-0000-4000-8000-0000000000e0', { finalStatementLockedAt: null })
    ]) {
      const error = await failure(generate('LEASE_END_CERTIFICATE', id));
      expect([error.statusCode, error.code]).toEqual([409, BALANCE_CODE]);
      expect(error.message).toBe('Le décompte n’est pas arrêté : arrêtez-le avant de générer l’attestation.');
    }
  });

  it('attestation : solde nul accepté sans étape de restitution, texte « solde nul »', async () => {
    const { context } = await generate('LEASE_END_CERTIFICATE', IDS.exit);
    const text = render('LEASE_END_CERTIFICATE', context);
    expect(text).toContain('présente un solde nul');
    expect(text).not.toContain('restitution du dépôt de garantie a été enregistrée');
  });

  it('attestation : le locataire doit encore (solde < 0) = 409 « doit encore »', async () => {
    const id = addExit('30000000-0000-4000-8000-0000000000e1', {
      finalStatement: {
        depositHeld: '300000.00',
        arrears: '500000.00',
        deductions: [],
        deductionsTotal: '0.00',
        balance: '-200000.00',
        currency: 'FCFA',
        computedAt: '2026-12-02T09:00:00.000Z'
      },
      finalBalance: -200000
    });
    refundStep(id, 'DONE');
    const error = await failure(generate('LEASE_END_CERTIFICATE', id));
    expect([error.statusCode, error.code]).toEqual([409, BALANCE_CODE]);
    expect(error.message).toContain(`Le locataire doit encore ${formatMoney(200000, 'FCFA')}`);
  });

  it('attestation : solde à restituer (> 0) exige l’étape « restitution du dépôt » faite, lue dans l’agence', async () => {
    // exitUnbalanced : solde de 300 000 à restituer, aucune étape de restitution.
    let error = await failure(generate('LEASE_END_CERTIFICATE', IDS.exitUnbalanced));
    expect([error.statusCode, error.code]).toEqual([409, BALANCE_CODE]);
    expect(error.message).toBe(
      'Restituez d’abord le dépôt de garantie : l’attestation est délivrée une fois la restitution faite.'
    );

    // Étape à faire, ou étape « faite » d'une AUTRE agence : toujours refusé.
    refundStep(IDS.exitUnbalanced, 'TODO');
    refundStep(IDS.exitUnbalanced, 'DONE', OTHER_AGENCY);
    error = await failure(generate('LEASE_END_CERTIFICATE', IDS.exitUnbalanced));
    expect(error?.statusCode).toBe(409);

    // Étape faite dans l'agence : accordée, et le texte reste vrai (dépôt restitué, plus rien dû).
    mockDb.leaseExitStep.rows.find((r: any) => r.exitId === IDS.exitUnbalanced && r.tenantId === AGENCY).status =
      'DONE';
    const { context } = await generate('LEASE_END_CERTIFICATE', IDS.exitUnbalanced);
    const text = render('LEASE_END_CERTIFICATE', context);
    expect(text).toContain(`présentait un solde de ${formatMoney(300000, 'FCFA')} en faveur du locataire`);
    expect(text).toContain('la restitution du dépôt de garantie a été enregistrée comme effectuée');
    expect(text).toContain('Le locataire ne doit plus aucune somme au titre de ce bail.');
    expect(text).not.toContain('présente un solde nul');
    expect(text).not.toContain('{{');
  });
});
