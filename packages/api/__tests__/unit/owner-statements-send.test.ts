/** Envoi d'un relevé payé : le statut ne change pas (recette GL-10-018). */
const ownerStatementFindFirst = jest.fn();
const ownerStatementUpdate = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    ownerStatement: {
      findFirst: (...a: any[]) => ownerStatementFindFirst(...a),
      update: (...a: any[]) => ownerStatementUpdate(...a)
    }
  }
}));
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: jest.fn(async () => ({ enabled: true, subjectOverride: null, bodyHtmlOverride: null }))
}));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: jest.fn(async () => undefined) }
}));
jest.mock('../../src/services/whatsapp-notification-send-service', () => ({
  sendWhatsappNotification: jest.fn(async () => false)
}));

import { sendOwnerStatement } from '../../src/lib/patrimoine/notifications';
import { ValidationError } from '../../src/middleware/error-middleware';
import { logger } from '../../src/utils/logger';

function statement(status: string) {
  return {
    id: 's1',
    tenantId: 't1',
    status,
    period: '2026-09',
    currency: 'XOF',
    totalRentDue: 1,
    totalRevenue: 1,
    totalArrears: 0,
    totalManagementFees: 0,
    totalManagementFeesVat: 0,
    totalExpenses: 0,
    netAmount: 1,
    owner: {
      firstName: 'A',
      lastName: 'B',
      email: 'a@b.c',
      consentEmail: true,
      whatsappNumber: null,
      phonePrimary: null
    },
    items: []
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  ownerStatementUpdate.mockResolvedValue(undefined);
});

describe('sendOwnerStatement : statut', () => {
  it('un relevé PAID reste PAID après envoi', async () => {
    ownerStatementFindFirst.mockResolvedValue(statement('PAID'));
    await sendOwnerStatement('s1', 't1');
    const data = ownerStatementUpdate.mock.calls[0][0].data;
    expect(data.status).toBeUndefined();
  });

  it.each(['DRAFT', 'SENT'])('un relevé %s passe à SENT', async status => {
    ownerStatementFindFirst.mockResolvedValue(statement(status));
    await sendOwnerStatement('s1', 't1');
    expect(ownerStatementUpdate.mock.calls[0][0].data.status).toBe('SENT');
  });
});

describe("sendOwnerStatement : échec d'envoi de l'e-mail (BUG-005)", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { emailService } = require('../../src/services/email-service');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { sendWhatsappNotification } = require('../../src/services/whatsapp-notification-send-service');

  it('lève une erreur typée 502 et ne marque pas le relevé envoyé', async () => {
    emailService.sendEmail.mockRejectedValueOnce(new Error('SMTP connect ECONNREFUSED'));
    ownerStatementFindFirst.mockResolvedValue(statement('DRAFT'));

    await expect(sendOwnerStatement('s1', 't1')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 502,
      code: 'EMAIL_SEND_FAILED',
      message: "L'e-mail n'a pas pu être envoyé. Réessayez ou vérifiez la configuration d'envoi."
    });
    expect(ownerStatementUpdate).not.toHaveBeenCalled();
    expect(sendWhatsappNotification).not.toHaveBeenCalled();
  });

  it("ne journalise jamais l'objet d'erreur du transport (il peut citer l'adresse)", async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    const transport = Object.assign(new Error('550 5.1.1 <a@b.c>: Recipient address rejected'), { code: 'EENVELOPE' });
    emailService.sendEmail.mockRejectedValueOnce(transport);
    ownerStatementFindFirst.mockResolvedValue(statement('DRAFT'));

    await expect(sendOwnerStatement('s1', 't1')).rejects.toMatchObject({ statusCode: 502 });
    expect(errorSpy).toHaveBeenCalledWith('sendOwnerStatement: email send failed', {
      statementId: 's1',
      tenantId: 't1',
      error: 'Error EENVELOPE'
    });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('a@b.c');
    errorSpy.mockRestore();
  });

  it('adresse refusée (INVALID_RECIPIENT) : erreur de validation 422, relevé non envoyé, aucun WhatsApp', async () => {
    emailService.sendEmail.mockResolvedValueOnce({ sent: false, reason: 'INVALID_RECIPIENT' });
    ownerStatementFindFirst.mockResolvedValue(statement('DRAFT'));

    const error = await sendOwnerStatement('s1', 't1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Adresse e-mail du propriétaire invalide : corrigez-la sur sa fiche.'
    });
    expect(ownerStatementUpdate).not.toHaveBeenCalled();
    expect(sendWhatsappNotification).not.toHaveBeenCalled();
  });

  it('refus sans motif connu : reste le 502 « réessayez »', async () => {
    emailService.sendEmail.mockResolvedValueOnce({ sent: false });
    ownerStatementFindFirst.mockResolvedValue(statement('DRAFT'));

    await expect(sendOwnerStatement('s1', 't1')).rejects.toMatchObject({
      statusCode: 502,
      code: 'EMAIL_SEND_FAILED'
    });
    expect(ownerStatementUpdate).not.toHaveBeenCalled();
  });
});
