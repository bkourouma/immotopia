/**
 * Recette CRM, lot 1c : un PATCH de contact n'écrase jamais un champ absent
 * (dates de naissance / d'expiration, JSON, nombres à 0, consentements), et le
 * plan de travail du tableau de bord renvoie des listes disjointes.
 */
const mockPrisma: Record<string, any> = {
  crmContact: {
    findFirst: jest.fn(),
    update: jest.fn(async ({ data }: any) => ({ id: 'c1', ...data }))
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

import { Prisma } from '@prisma/client';
import { updateContact } from '../../src/services/crm-contact-service';
import { partitionWorkbench, type Workbench, type WorkbenchItem } from '../../src/services/crm-dashboard-service';
import { ValidationError } from '../../src/middleware/error-middleware';

const EXISTING = {
  id: 'c1',
  tenantId: 't1',
  email: 'a@b.c',
  dateOfBirth: new Date('1990-05-01'),
  identityDocumentExpiry: new Date('2030-01-01'),
  consentDate: null
};

const sentData = () => mockPrisma.crmContact.update.mock.calls[0][0].data;

beforeEach(() => {
  mockPrisma.crmContact.update.mockClear();
  mockPrisma.crmContact.findFirst.mockResolvedValue(EXISTING);
});

describe('updateContact : un champ absent n’écrase rien', () => {
  it('PATCH sans date : dateOfBirth et identityDocumentExpiry ne sont pas envoyées', async () => {
    await updateContact('t1', 'c1', { phonePrimary: '+225 01 02 03 04 05' } as any);
    const data = sentData();
    expect(data).toEqual({ phonePrimary: '+225 01 02 03 04 05' });
    expect('dateOfBirth' in data).toBe(false);
    expect('identityDocumentExpiry' in data).toBe(false);
    expect('projectIntentJson' in data).toBe(false);
    expect('incomeMin' in data).toBe(false);
    expect('consentMarketing' in data).toBe(false);
  });

  it.each([null, ''])('%p efface explicitement la date', async value => {
    await updateContact('t1', 'c1', { dateOfBirth: value, identityDocumentExpiry: value } as any);
    expect(sentData().dateOfBirth).toBeNull();
    expect(sentData().identityDocumentExpiry).toBeNull();
  });

  it('une date valide est enregistrée', async () => {
    await updateContact('t1', 'c1', {
      dateOfBirth: '1985-03-02',
      identityDocumentExpiry: new Date('2031-02-03')
    } as any);
    expect(sentData().dateOfBirth).toEqual(new Date('1985-03-02'));
    expect(sentData().identityDocumentExpiry).toEqual(new Date('2031-02-03'));
  });

  it('une date invalide donne une ValidationError 422 en français, sans écriture', async () => {
    const err = await updateContact('t1', 'c1', { dateOfBirth: 'pas-une-date' } as any).catch(e => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.statusCode).toBe(422);
    expect(err.message).toBe('Date invalide');
    expect(mockPrisma.crmContact.update).not.toHaveBeenCalled();
  });

  it('les nombres à 0 et les booléens false explicites sont conservés', async () => {
    await updateContact('t1', 'c1', { incomeMin: 0, incomeMax: 0, consentEmail: false } as any);
    expect(sentData()).toMatchObject({ incomeMin: 0, incomeMax: 0, consentEmail: false });
  });

  it('projectIntent null efface le JSON (DbNull), un objet l’enregistre', async () => {
    await updateContact('t1', 'c1', { projectIntent: null } as any);
    expect(sentData().projectIntentJson).toBe(Prisma.DbNull);
    mockPrisma.crmContact.update.mockClear();
    await updateContact('t1', 'c1', { projectIntent: { projectType: 'BUY' } } as any);
    expect(sentData().projectIntentJson).toEqual({ projectType: 'BUY' });
  });
});

describe('partitionWorkbench : listes disjointes', () => {
  const item = (id: string, type: WorkbenchItem['type'] = 'UPCOMING_ACTION'): WorkbenchItem => ({
    id,
    type,
    title: 'Relance',
    dueDate: new Date().toISOString(),
    activityId: id,
    canComplete: true,
    canReschedule: true
  });

  it('une relance en retard depuis ce matin n’apparaît que dans overdue', () => {
    const wb: Workbench = {
      overdue: [item('a1', 'OVERDUE_ACTION'), item('a2', 'OVERDUE_ACTION')],
      today: [item('a1'), item('a3')],
      thisWeek: [item('a2'), item('a3'), item('a4')]
    };
    const result = partitionWorkbench(wb);
    expect(result.overdue.map(i => i.id)).toEqual(['a1', 'a2']);
    expect(result.today.map(i => i.id)).toEqual(['a3']);
    expect(result.thisWeek.map(i => i.id)).toEqual(['a4']);
    const all = [...result.overdue, ...result.today, ...result.thisWeek].map(i => i.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it('listes déjà disjointes : inchangées', () => {
    const wb: Workbench = { overdue: [item('x')], today: [item('y')], thisWeek: [item('z')] };
    expect(partitionWorkbench(wb)).toEqual(wb);
  });
});
