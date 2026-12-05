/**
 * Bloc commun « Mon agence » de l'assistant de démarrage (spec 051, §2) : détection,
 * cloisonnement des requêtes, liens, applicabilité et poids.
 */
import { agencyCommonStage, AGENCY_PROFILE_MEMO_KEY } from '../../src/lib/onboarding/tracks/common';
import type { OnboardingObjectiveDefinition } from '../../src/lib/onboarding/types';
import { createTestOnboardingContext, fakeModel, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-1';

type Profile = Record<
  'contactPhone' | 'contactEmail' | 'address' | 'logoUrl' | 'legalName' | 'documentSignaturePath' | 'documentStampPath',
  string | null
>;

const FULL_PROFILE: Profile = {
  contactPhone: '+225 07 00 00 00 00',
  contactEmail: 'contact@agence.ci',
  address: 'Cocody, Abidjan',
  logoUrl: '/uploads/logos/tenant-1/logo.png',
  legalName: 'Agence Exemple SARL',
  documentSignaturePath: 'branding/tenant-1/agence/signature.png',
  documentStampPath: 'branding/tenant-1/agence/cachet.png'
};

function objective(key: string): OnboardingObjectiveDefinition {
  const found = agencyCommonStage.objectives.find(o => o.key === key);
  if (!found) throw new Error(`Objectif absent : ${key}`);
  return found;
}

function emptyDb(): FakeOnboardingDb {
  return {
    tenant: fakeModel(),
    membership: fakeModel(),
    invitation: fakeModel(),
    agencyFinanceSettings: fakeModel(),
    treasuryAccount: fakeModel(),
    receivingAccount: fakeModel()
  };
}

function dbWithProfile(profile: Partial<Profile> | null): FakeOnboardingDb {
  const db = emptyDb();
  db.tenant.findFirst.mockResolvedValue(profile === null ? null : { ...FULL_PROFILE, ...profile });
  return db;
}

async function detect(key: string, db: FakeOnboardingDb): Promise<boolean> {
  return objective(key).detect(createTestOnboardingContext({ db }));
}

describe('agencyCommonStage — structure', () => {
  it('porte la clé « agence », le libellé « Mon agence » et 8 objectifs agence.*', () => {
    expect(agencyCommonStage.key).toBe('agence');
    expect(agencyCommonStage.label()).toBe('Mon agence');
    expect(agencyCommonStage.objectives.map(o => o.key)).toEqual([
      'agence.coordonnees',
      'agence.logo',
      'agence.raison-sociale',
      'agence.signature-cachet',
      'agence.collaborateur',
      'agence.parametres-financiers',
      'agence.compte-tresorerie',
      'agence.compte-reception'
    ]);
  });

  it('respecte les poids du §2 : total 12', () => {
    const points = Object.fromEntries(agencyCommonStage.objectives.map(o => [o.key, o.points]));
    expect(points).toEqual({
      'agence.coordonnees': 3,
      'agence.logo': 2,
      'agence.raison-sociale': 1,
      'agence.signature-cachet': 1,
      'agence.collaborateur': 2.5,
      'agence.parametres-financiers': 1.5,
      'agence.compte-tresorerie': 0.5,
      'agence.compte-reception': 0.5
    });
    expect(agencyCommonStage.objectives.reduce((sum, o) => sum + o.points, 0)).toBe(12);
  });

  it('donne un libellé et une description non vides à chaque objectif', () => {
    for (const o of agencyCommonStage.objectives) {
      expect(o.label().trim()).not.toBe('');
      expect(o.description().trim()).not.toBe('');
    }
  });
});

describe('agencyCommonStage — applicabilité', () => {
  it.each(['AGENCY', 'OPERATOR'])('s’applique à un espace %s', async tenantType => {
    const ctx = createTestOnboardingContext({ db: emptyDb(), tenantType });
    for (const o of agencyCommonStage.objectives) {
      expect(await o.appliesTo?.(ctx)).toBe(true);
    }
  });

  it('est retiré pour un espace PARTICULIER', async () => {
    const ctx = createTestOnboardingContext({ db: emptyDb(), tenantType: 'PARTICULIER' });
    for (const o of agencyCommonStage.objectives) {
      expect(await o.appliesTo?.(ctx)).toBe(false);
    }
  });
});

describe('agencyCommonStage — liens', () => {
  it.each([
    ['agence.coordonnees', '/tenant/tenant-1/settings'],
    ['agence.logo', '/tenant/tenant-1/settings'],
    ['agence.raison-sociale', '/tenant/tenant-1/settings'],
    ['agence.signature-cachet', '/tenant/tenant-1/settings'],
    ['agence.collaborateur', '/tenant/tenant-1/invite'],
    ['agence.parametres-financiers', '/tenant/tenant-1/settings/finance'],
    ['agence.compte-tresorerie', '/tenant/tenant-1/finance/tresorerie'],
    ['agence.compte-reception', '/tenant/tenant-1/settings/finance']
  ])('%s → %s', async (key, href) => {
    expect(await objective(key).href(createTestOnboardingContext({ db: emptyDb() }))).toBe(href);
  });
});

describe('agencyCommonStage — fiche agence (Tenant)', () => {
  it.each(['agence.coordonnees', 'agence.logo', 'agence.raison-sociale', 'agence.signature-cachet'])(
    '%s est fait quand la fiche est complète',
    async key => {
      expect(await detect(key, dbWithProfile({}))).toBe(true);
    }
  );

  it.each(['agence.coordonnees', 'agence.logo', 'agence.raison-sociale', 'agence.signature-cachet'])(
    '%s reste à faire si l’agence est introuvable',
    async key => {
      expect(await detect(key, dbWithProfile(null))).toBe(false);
    }
  );

  it.each([
    ['agence.coordonnees', { contactPhone: null }],
    ['agence.coordonnees', { contactEmail: '' }],
    ['agence.coordonnees', { address: '   ' }],
    ['agence.logo', { logoUrl: null }],
    ['agence.raison-sociale', { legalName: '' }],
    ['agence.signature-cachet', { documentSignaturePath: null }],
    ['agence.signature-cachet', { documentStampPath: null }]
  ])('%s reste à faire avec %p', async (key, missing) => {
    expect(await detect(key, dbWithProfile(missing))).toBe(false);
  });

  it('filtre la fiche sur id = agence, avec un select minimal sans relation', async () => {
    const db = dbWithProfile({});
    await detect('agence.logo', db);
    expect(db.tenant.findFirst).toHaveBeenCalledWith({
      where: { id: TENANT_ID },
      select: {
        contactPhone: true,
        contactEmail: true,
        address: true,
        logoUrl: true,
        legalName: true,
        documentSignaturePath: true,
        documentStampPath: true
      }
    });
  });

  it('ne lit la fiche qu’une fois pour les quatre objectifs d’un même calcul (memo)', async () => {
    const db = dbWithProfile({});
    const ctx = createTestOnboardingContext({ db });
    const keys = ['agence.coordonnees', 'agence.logo', 'agence.raison-sociale', 'agence.signature-cachet'];
    const results = await Promise.all(keys.map(key => objective(key).detect(ctx)));
    expect(results).toEqual([true, true, true, true]);
    expect(db.tenant.findFirst).toHaveBeenCalledTimes(1);
    expect(AGENCY_PROFILE_MEMO_KEY).toBe('agence.tenant');
  });
});

describe('agence.collaborateur', () => {
  it('est fait avec deux adhésions actives, sans lire les invitations', async () => {
    const db = emptyDb();
    db.membership.count.mockResolvedValue(2);
    expect(await detect('agence.collaborateur', db)).toBe(true);
    expect(db.membership.count).toHaveBeenCalledWith({ where: { tenantId: TENANT_ID, status: 'ACTIVE' } });
    expect(db.invitation.findFirst).not.toHaveBeenCalled();
  });

  it('est fait avec une invitation valable envoyée par un membre actif', async () => {
    const db = emptyDb();
    db.membership.count.mockResolvedValue(1);
    db.invitation.findFirst.mockResolvedValue({ id: 'inv-1' });
    expect(await detect('agence.collaborateur', db)).toBe(true);
    expect(db.invitation.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: TENANT_ID,
        status: 'PENDING',
        expiresAt: { gt: expect.any(Date) },
        inviter: { memberships: { some: { tenantId: TENANT_ID, status: 'ACTIVE' } } }
      },
      select: { id: true }
    });
  });

  it('reste à faire pour le seul fondateur sans invitation', async () => {
    const db = emptyDb();
    db.membership.count.mockResolvedValue(1);
    expect(await detect('agence.collaborateur', db)).toBe(false);
  });
});

describe('agence.parametres-financiers', () => {
  it('est fait quand le numéro de compte contribuable est renseigné', async () => {
    const db = emptyDb();
    db.agencyFinanceSettings.findFirst.mockResolvedValue({ taxpayerNumber: 'CI-1234567 A' });
    expect(await detect('agence.parametres-financiers', db)).toBe(true);
    expect(db.agencyFinanceSettings.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID },
      select: { taxpayerNumber: true }
    });
  });

  it.each([null, { taxpayerNumber: null }, { taxpayerNumber: '  ' }])(
    'reste à faire avec %p (ligne créée d’office à l’ouverture)',
    async row => {
      const db = emptyDb();
      db.agencyFinanceSettings.findFirst.mockResolvedValue(row);
      expect(await detect('agence.parametres-financiers', db)).toBe(false);
    }
  );
});

describe('agence.compte-tresorerie', () => {
  it('cherche une banque ou une caisse active de l’agence, hors comptes créés d’office', async () => {
    const db = emptyDb();
    db.treasuryAccount.findFirst.mockResolvedValue({ id: 'acc-1' });
    expect(await detect('agence.compte-tresorerie', db)).toBe(true);
    expect(db.treasuryAccount.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: TENANT_ID,
        isActive: true,
        kind: { in: ['BANK', 'CASH'] },
        OR: [
          { accountNumber: { notIn: ['5711', '571', '5211', '521'] } },
          { bankName: { not: null } },
          { bankAccountRef: { not: null } }
        ]
      },
      select: { id: true }
    });
  });

  it('reste à faire sans compte déclaré', async () => {
    expect(await detect('agence.compte-tresorerie', emptyDb())).toBe(false);
  });
});

describe('agence.compte-reception', () => {
  it('cherche un compte de réception actif de portée agence', async () => {
    const db = emptyDb();
    db.receivingAccount.findFirst.mockResolvedValue({ id: 'ra-1' });
    expect(await detect('agence.compte-reception', db)).toBe(true);
    expect(db.receivingAccount.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, scope: 'AGENCY', isActive: true },
      select: { id: true }
    });
  });

  it('reste à faire sans compte de réception', async () => {
    expect(await detect('agence.compte-reception', emptyDb())).toBe(false);
  });
});

describe('agencyCommonStage — lecture seule et cloisonnement', () => {
  it('ne fait que des lectures, chacune filtrée sur l’agence', async () => {
    const db = dbWithProfile({});
    const ctx = createTestOnboardingContext({ db });
    await Promise.all(agencyCommonStage.objectives.map(o => o.detect(ctx)));

    for (const [modelName, model] of Object.entries(db)) {
      for (const [method, mock] of Object.entries(model)) {
        expect(['findFirst', 'findUnique', 'findMany', 'count']).toContain(method);
        for (const [args] of mock.mock.calls) {
          const where = (args as { where: Record<string, unknown> }).where;
          const field = modelName === 'tenant' ? 'id' : 'tenantId';
          expect(where[field]).toBe(TENANT_ID);
        }
      }
    }
  });
});
