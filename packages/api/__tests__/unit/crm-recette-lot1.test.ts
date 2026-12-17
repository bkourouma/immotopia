/**
 * Recette CRM, lot 1 : références inter-agences, e-mail unique sans tenir compte
 * de la casse, tags, cohérence affaire/contact des activités, bornes de saisie
 * et réponses d'erreur du contrôleur (jamais de `details`, messages en français).
 *
 * Prisma est remplacé par des mocks : aucune base n'est requise.
 */
const mockPrisma: Record<string, any> = {
  crmContact: {
    findFirst: jest.fn(),
    create: jest.fn(async ({ data }: any) => ({ id: 'new', ...data })),
    update: jest.fn(async ({ data }: any) => ({ id: 'c1', ...data })),
    updateMany: jest.fn(async () => ({ count: 1 }))
  },
  crmDeal: {
    findFirst: jest.fn(),
    create: jest.fn(async ({ data }: any) => ({ id: 'd-new', version: 1, ...data }))
  },
  crmActivity: {
    findFirst: jest.fn(),
    create: jest.fn(async ({ data }: any) => ({ id: 'a-new', ...data }))
  },
  crmTag: {
    findFirst: jest.fn(),
    create: jest.fn(async ({ data }: any) => ({ id: 't-new', ...data }))
  },
  commune: { findUnique: jest.fn() },
  membership: { findFirst: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/whatsapp-group-automation-service', () => ({
  autoInviteContactToWhatsappGroup: jest.fn(async () => undefined)
}));
jest.mock('../../src/services/owner-client-service', () => ({
  ensureOwnerClientIfOwnerRole: jest.fn(async () => undefined)
}));

import { createContact, updateContact } from '../../src/services/crm-contact-service';
import { createDeal, updateDeal } from '../../src/services/crm-deal-service';
import { createActivity } from '../../src/services/crm-activity-service';
import { createTag } from '../../src/services/crm-tag-service';
import {
  createActivitySchema,
  createContactSchema,
  createDealSchema,
  createTagSchema,
  parseCrm,
  updateContactSchema
} from '../../src/types/crm-types';
import {
  createContactHandler,
  createTagHandler,
  getContactHandler,
  getDealHandler
} from '../../src/controllers/crm-controller';
import { ConflictError, NotFoundError, ValidationError, errorHandler } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-a';
const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

const baseContact = { firstName: 'Awa', lastName: 'Diallo', email: 'awa@example.ci' } as any;

function fakeRes() {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

function fakeReq(body: unknown = {}, params: Record<string, string> = {}) {
  return { body, params, query: {}, user: { userId: 'u1' }, crmTenantId: TENANT, method: 'POST', path: '/' } as any;
}

/** Appelle un handler enveloppé par asyncHandler ; l'erreur passe par errorHandler comme en production. */
async function callHandler(handler: (...args: any[]) => unknown, req: any, res: any) {
  await handler(req, res, (err?: unknown) => {
    if (err) errorHandler(err as Error, req, res, () => undefined);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.crmContact.findFirst.mockResolvedValue(null);
  mockPrisma.crmDeal.findFirst.mockResolvedValue(null);
  mockPrisma.crmTag.findFirst.mockResolvedValue(null);
  mockPrisma.commune.findUnique.mockResolvedValue({ id: UUID_A });
  mockPrisma.membership.findFirst.mockResolvedValue({ id: 'm1' });
});

describe('1. commune inexistante', () => {
  it('createContact lève NotFoundError « Commune introuvable » avant toute écriture', async () => {
    mockPrisma.commune.findUnique.mockResolvedValue(null);
    await expect(createContact(TENANT, { ...baseContact, communeId: UUID_A })).rejects.toMatchObject({
      statusCode: 404,
      message: 'Commune introuvable'
    });
    expect(mockPrisma.crmContact.create).not.toHaveBeenCalled();
  });

  it('updateContact refuse aussi une commune inexistante', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: 'c1', email: 'awa@example.ci' });
    mockPrisma.commune.findUnique.mockResolvedValue(null);
    await expect(updateContact(TENANT, 'c1', { communeId: UUID_A } as any)).rejects.toBeInstanceOf(NotFoundError);
    expect(mockPrisma.crmContact.update).not.toHaveBeenCalled();
  });

  it('sans communeId, aucune recherche de commune', async () => {
    await createContact(TENANT, baseContact);
    expect(mockPrisma.commune.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.crmContact.create).toHaveBeenCalledTimes(1);
  });
});

describe('2. assignedToUserId hors agence ou inactif', () => {
  beforeEach(() => mockPrisma.membership.findFirst.mockResolvedValue(null));

  it('createContact : NotFoundError « Collaborateur introuvable »', async () => {
    await expect(createContact(TENANT, { ...baseContact, assignedToUserId: UUID_B })).rejects.toMatchObject({
      statusCode: 404,
      message: 'Collaborateur introuvable'
    });
    expect(mockPrisma.crmContact.create).not.toHaveBeenCalled();
  });

  it('updateContact : NotFoundError', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: 'c1', email: 'awa@example.ci' });
    await expect(updateContact(TENANT, 'c1', { assignedToUserId: UUID_B } as any)).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  it('createDeal : NotFoundError', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: UUID_A });
    await expect(
      createDeal(TENANT, { contactId: UUID_A, type: 'ACHAT', assignedToUserId: UUID_B } as any)
    ).rejects.toMatchObject({ statusCode: 404, message: 'Collaborateur introuvable' });
    expect(mockPrisma.crmDeal.create).not.toHaveBeenCalled();
  });

  it('updateDeal : NotFoundError', async () => {
    mockPrisma.crmDeal.findFirst.mockResolvedValueOnce({ id: 'd1', version: 1, stage: 'NEW' });
    await expect(updateDeal(TENANT, 'd1', { assignedToUserId: UUID_B, version: 1 } as any)).rejects.toBeInstanceOf(
      NotFoundError
    );
  });
});

describe('3. e-mail unique sans tenir compte de la casse', () => {
  it('la validation normalise (espaces, minuscules), emailSecondary compris', () => {
    const parsed = parseCrm(createContactSchema, {
      ...baseContact,
      email: '  RECETTE.crm.Alpha@Example.CI ',
      emailSecondary: 'Second@Example.ci'
    });
    expect(parsed.email).toBe('recette.crm.alpha@example.ci');
    expect(parsed.emailSecondary).toBe('second@example.ci');
  });

  it('createContact cherche le doublon en mode insensible et lève ConflictError', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: 'existant' });
    const error = await createContact(TENANT, { ...baseContact, email: 'RECETTE.crm.alpha@example.ci' }).catch(e => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain('recette.crm.alpha@example.ci');
    expect(mockPrisma.crmContact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT, email: { equals: 'recette.crm.alpha@example.ci', mode: 'insensitive' } }
      })
    );
    expect(mockPrisma.crmContact.create).not.toHaveBeenCalled();
  });

  it('createContact écrit l’e-mail normalisé', async () => {
    await createContact(TENANT, { ...baseContact, email: 'Awa@Example.CI', emailSecondary: 'AWA2@example.ci' });
    const { data } = mockPrisma.crmContact.create.mock.calls[0][0];
    expect(data.email).toBe('awa@example.ci');
    expect(data.emailSecondary).toBe('awa2@example.ci');
  });

  it('updateContact exclut le contact modifié et refuse le doublon d’un autre', async () => {
    mockPrisma.crmContact.findFirst
      .mockResolvedValueOnce({ id: 'c1', email: 'ancien@example.ci' })
      .mockResolvedValueOnce({ id: 'autre' });
    await expect(updateContact(TENANT, 'c1', { email: 'Pris@Example.ci' } as any)).rejects.toBeInstanceOf(
      ConflictError
    );
    expect(mockPrisma.crmContact.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT, email: { equals: 'pris@example.ci', mode: 'insensitive' }, id: { not: 'c1' } }
      })
    );
  });

  it('un contact existant dont l’e-mail porte des majuscules reste modifiable avec la même adresse', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: 'c1', email: 'Awa@Example.ci', firstName: 'Awa' });
    await updateContact(TENANT, 'c1', { email: 'awa@example.ci', firstName: 'Awa B' } as any);
    // Une seule recherche (celle du contact lui-même) : pas de contrôle de doublon, adresse conservée.
    expect(mockPrisma.crmContact.findFirst).toHaveBeenCalledTimes(1);
    const { data } = mockPrisma.crmContact.update.mock.calls[0][0];
    expect(data.email).toBe('Awa@Example.ci');
  });
});

describe('5. tags', () => {
  it('createTag cherche le nom sans tenir compte de la casse et lève ConflictError', async () => {
    mockPrisma.crmTag.findFirst.mockResolvedValueOnce({ id: 't1', name: 'RecetteTag' });
    await expect(createTag(TENANT, 'recettetag')).rejects.toBeInstanceOf(ConflictError);
    expect(mockPrisma.crmTag.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT, name: { equals: 'recettetag', mode: 'insensitive' } }
    });
    expect(mockPrisma.crmTag.create).not.toHaveBeenCalled();
  });

  it('createTag crée un tag libre, nom rogné', async () => {
    await createTag(TENANT, '  Nouveau  ', '#fff');
    expect(mockPrisma.crmTag.create).toHaveBeenCalledWith({
      data: { tenantId: TENANT, name: 'Nouveau', color: '#fff' }
    });
  });

  it.each(['#FFF', '#a1B2c3', undefined, null])('couleur valide ou absente : %s', color => {
    expect(() => parseCrm(createTagSchema, { name: 'X', color })).not.toThrow();
  });

  it.each(['red', '#ffff', '#12345g', 'ffffff', '#'])('couleur invalide : %s', color => {
    expect(() => parseCrm(createTagSchema, { name: 'X', color })).toThrow();
  });

  it('nom vide ou de plus de 50 caractères refusé', () => {
    expect(() => parseCrm(createTagSchema, { name: '   ' })).toThrow();
    expect(() => parseCrm(createTagSchema, { name: 'x'.repeat(51) })).toThrow();
    expect(() => parseCrm(createTagSchema, { name: 'x'.repeat(50) })).not.toThrow();
  });

  it('le contrôleur répond 422 en français pour une couleur invalide, sans details', async () => {
    const res = fakeRes();
    await callHandler(createTagHandler, fakeReq({ name: 'X', color: 'rouge' }), res);
    expect(res.status).toHaveBeenCalledWith(422);
    const body = res.json.mock.calls[0][0];
    expect(body.errors[0]).toEqual({
      field: 'color',
      message: 'La couleur doit être au format hexadécimal (#RGB ou #RRGGBB)'
    });
    expect(body).not.toHaveProperty('details');
  });
});

describe('6. activité : l’affaire doit être celle du contact', () => {
  const data = { contactId: UUID_A, dealId: UUID_B, activityType: 'NOTE', content: 'Note' } as any;

  it('refuse (422) une affaire d’un autre contact', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: UUID_A });
    mockPrisma.crmDeal.findFirst.mockResolvedValueOnce({ id: UUID_B, contactId: 'autre-contact' });
    const error = await createActivity(TENANT, data, 'u1').catch(e => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.statusCode).toBe(422);
    expect(error.message).toBe("Cette affaire n'appartient pas à ce contact");
    expect(mockPrisma.crmActivity.create).not.toHaveBeenCalled();
  });

  it('refuse une affaire d’une autre agence (introuvable)', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValueOnce({ id: UUID_A });
    await expect(createActivity(TENANT, data, 'u1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('accepte l’affaire du même contact', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValue({ id: UUID_A });
    mockPrisma.crmDeal.findFirst.mockResolvedValueOnce({ id: UUID_B, contactId: UUID_A });
    await createActivity(TENANT, data, 'u1');
    expect(mockPrisma.crmActivity.create).toHaveBeenCalledTimes(1);
  });

  it('sans dealId, rien ne change', async () => {
    mockPrisma.crmContact.findFirst.mockResolvedValue({ id: UUID_A });
    await createActivity(TENANT, { ...data, dealId: undefined }, 'u1');
    expect(mockPrisma.crmDeal.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.crmActivity.create).toHaveBeenCalledTimes(1);
  });
});

describe('7. bornes de saisie', () => {
  const deal = { contactId: UUID_A, type: 'ACHAT' };

  it.each(['expectedValue', 'budgetMin', 'budgetMax'])('affaire : %s démesuré refusé, maximum accepté', field => {
    expect(() => parseCrm(createDealSchema, { ...deal, [field]: 1e20 })).toThrow(
      'Le montant ne peut pas dépasser 9 999 999 999,99'
    );
    expect(() => parseCrm(createDealSchema, { ...deal, [field]: 9999999999.99 })).not.toThrow();
  });

  it('affaire : budget max inférieur au min refusé en français', () => {
    expect(() => parseCrm(createDealSchema, { ...deal, budgetMin: 10, budgetMax: 5 })).toThrow(
      'Le budget maximum doit être supérieur ou égal au budget minimum'
    );
  });

  it('contact : revenus et salaire démesurés refusés', () => {
    for (const field of ['incomeMin', 'incomeMax', 'salaire']) {
      expect(() => parseCrm(createContactSchema, { ...baseContact, [field]: 1e20 })).toThrow();
      expect(() => parseCrm(updateContactSchema, { [field]: 1e20 })).toThrow();
    }
  });

  it('contact : longueurs bornées (prénom/nom 100, société 200, e-mail 254, notes 10 000)', () => {
    expect(() => parseCrm(createContactSchema, { ...baseContact, firstName: 'a'.repeat(101) })).toThrow();
    expect(() => parseCrm(createContactSchema, { ...baseContact, firstName: 'a'.repeat(100) })).not.toThrow();
    expect(() => parseCrm(createContactSchema, { ...baseContact, lastName: 'a'.repeat(101) })).toThrow();
    expect(() => parseCrm(createContactSchema, { ...baseContact, legalName: 'a'.repeat(201) })).toThrow();
    expect(() => parseCrm(createContactSchema, { ...baseContact, email: `${'a'.repeat(250)}@example.ci` })).toThrow();
    expect(() => parseCrm(createContactSchema, { ...baseContact, internalNotes: 'a'.repeat(10001) })).toThrow();
    expect(() => parseCrm(updateContactSchema, { firstName: 'a'.repeat(300) })).toThrow();
  });

  it('activité : contenu borné à 10 000 caractères', () => {
    const activity = { contactId: UUID_A, activityType: 'NOTE' };
    expect(() => parseCrm(createActivitySchema, { ...activity, content: 'a'.repeat(10001) })).toThrow();
    expect(() => parseCrm(createActivitySchema, { ...activity, content: 'a'.repeat(10000) })).not.toThrow();
    expect(() => parseCrm(createActivitySchema, { ...activity, content: '' })).toThrow('Le contenu est requis');
  });

  it('le contrôleur répond 422 pour un montant démesuré (pas 500)', async () => {
    const res = fakeRes();
    await callHandler(createContactHandler, fakeReq({ ...baseContact, incomeMax: 1e20 }), res);
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json.mock.calls[0][0].errors[0].message).toBe('Le montant ne peut pas dépasser 9 999 999 999,99');
  });
});

describe('4. réponses du contrôleur en français, jamais de details', () => {
  it('GET contact inexistant : 404 « Contact introuvable »', async () => {
    const res = fakeRes();
    await callHandler(getContactHandler, fakeReq({}, { contactId: UUID_A }), res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json.mock.calls[0][0].message).toBe('Contact introuvable');
  });

  it('GET affaire inexistante : 404 « Affaire introuvable »', async () => {
    const res = fakeRes();
    await callHandler(getDealHandler, fakeReq({}, { dealId: UUID_A }), res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json.mock.calls[0][0].message).toBe('Affaire introuvable');
  });

  it('GET avec un identifiant non UUID (P2023) : 404', async () => {
    mockPrisma.crmContact.findFirst.mockRejectedValueOnce(
      Object.assign(new Error('Inconsistent column data'), { name: 'PrismaClientKnownRequestError', code: 'P2023' })
    );
    const res = fakeRes();
    await callHandler(getContactHandler, fakeReq({}, { contactId: 'pas-un-uuid' }), res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('erreur interne : 500 au message fixe, sans details ni chemin serveur', async () => {
    mockPrisma.crmContact.findFirst.mockRejectedValueOnce(
      new Error('Invalid `prisma.crmContact.create()` D:\\APP\\secret.ts')
    );
    const res = fakeRes();
    await callHandler(createContactHandler, fakeReq(baseContact), res);
    expect(res.status).toHaveBeenCalledWith(500);
    const body = res.json.mock.calls[0][0];
    expect(body.message).toBe('Une erreur est survenue. Veuillez réessayer plus tard.');
    expect(JSON.stringify(body)).not.toContain('secret.ts');
    expect(body).not.toHaveProperty('details');
  });

  it('création : commune inconnue → 404 « Commune introuvable » (plus de 500)', async () => {
    mockPrisma.commune.findUnique.mockResolvedValue(null);
    const res = fakeRes();
    await callHandler(createContactHandler, fakeReq({ ...baseContact, communeId: UUID_A }), res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json.mock.calls[0][0].message).toBe('Commune introuvable');
  });

  it('création : e-mail invalide → 422, message français', async () => {
    const res = fakeRes();
    await callHandler(createContactHandler, fakeReq({ ...baseContact, email: 'pas-un-email' }), res);
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json.mock.calls[0][0].errors).toEqual([{ field: 'email', message: 'Adresse e-mail invalide' }]);
  });

  it('non-régression : création 201 avec consentements décochés', async () => {
    const res = fakeRes();
    await callHandler(createContactHandler, fakeReq({ ...baseContact, contactType: 'COMPANY' }), res);
    expect(res.status).toHaveBeenCalledWith(201);
    const { data } = mockPrisma.crmContact.create.mock.calls[0][0];
    expect(data).toMatchObject({
      contactType: 'COMPANY',
      consentMarketing: false,
      consentWhatsapp: false,
      consentEmail: false,
      status: 'LEAD'
    });
  });
});
