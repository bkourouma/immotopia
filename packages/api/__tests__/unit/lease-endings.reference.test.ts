/**
 * Spec 053, lot 0 : référentiel des délais de bail, réglages d'agence.
 */
import type { LeaseNoticeKind, RentalLeaseType } from '@prisma/client';

const mockFindFirst = jest.fn();
jest.mock('../../src/utils/database', () => ({
  prisma: { rentalLeaseEndingSettings: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } }
}));

import {
  CURRENT_LEASE_TERM_REFERENCE,
  LEASE_TERM_REFERENCE_VERSIONS,
  allowedReasonsFor,
  getLeaseTermReference,
  isReasonAllowed,
  isReasonRequired,
  type LeaseTermReference,
  type ReferenceRule
} from '../../src/lib/lease-endings/lease-term-reference';
import {
  DEFAULT_LEASE_ENDING_SETTINGS,
  cloneDefaultSettings,
  getLeaseEndingSettings,
  leaseEndingSettingsSchema,
  noticeMonthsFor,
  rowToSettings,
  settingsWarnings
} from '../../src/lib/lease-endings/settings';

const TYPES: RentalLeaseType[] = ['HABITATION', 'PROFESSIONAL', 'OTHER'];
const KINDS: LeaseNoticeKind[] = [
  'LANDLORD_NOTICE',
  'TENANT_NOTICE',
  'RENEWAL_REQUEST',
  'RENEWAL_RESPONSE',
  'TERMINATION_REQUEST'
];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function rulesOf(ref: LeaseTermReference): Array<[string, ReferenceRule<unknown>]> {
  const out: Array<[string, ReferenceRule<unknown>]> = [];
  for (const type of TYPES) {
    const t = ref.types[type];
    out.push([`${type}.minLandlordNoticeMonths`, t.minLandlordNoticeMonths]);
    out.push([`${type}.minTenantNoticeMonths`, t.minTenantNoticeMonths]);
    out.push([`${type}.contestation`, t.contestation]);
    if (t.renewalRequestMonthsBefore) out.push([`${type}.renewalRequest`, t.renewalRequestMonthsBefore]);
    if (t.landlordResponseMonthsBefore) out.push([`${type}.landlordResponse`, t.landlordResponseMonthsBefore]);
    if (t.minRenewalTermMonths) out.push([`${type}.minRenewalTerm`, t.minRenewalTermMonths]);
    if (t.occupationDelayMonths) out.push([`${type}.occupationDelay`, t.occupationDelayMonths]);
    for (const kind of KINDS) out.push([`${type}.reasons.${kind}`, t.allowedReasons[kind]]);
  }
  return out;
}

describe('référentiel des délais de bail', () => {
  it('expose la version courante', () => {
    expect(CURRENT_LEASE_TERM_REFERENCE).toBe('2026-12-14');
    expect(getLeaseTermReference().version).toBe('2026-12-14');
    expect(getLeaseTermReference('2026-12-14')).toBe(LEASE_TERM_REFERENCE_VERSIONS['2026-12-14']);
    expect(() => getLeaseTermReference('1999-01-01')).toThrow();
  });

  it.each(Object.keys(LEASE_TERM_REFERENCE_VERSIONS))('la version %s est complète', version => {
    const ref = LEASE_TERM_REFERENCE_VERSIONS[version]!;
    expect(ref.version).toBe(version);
    expect(Object.keys(ref.types).sort()).toEqual([...TYPES].sort());
    for (const type of TYPES) {
      expect(Object.keys(ref.types[type].allowedReasons).sort()).toEqual([...KINDS].sort());
    }
  });

  it('chaque règle porte sa date de texte ; un legalRef sauf pour « Autre » (H18)', () => {
    const ref = getLeaseTermReference();
    for (const [name, r] of rulesOf(ref)) {
      expect(r.textDate).toMatch(ISO);
      if (name.startsWith('HABITATION.') && name !== 'HABITATION.reasons.RENEWAL_REQUEST') {
        expect(r.legalRef).toEqual(expect.stringContaining('CCH art.'));
      }
      if (name.startsWith('OTHER.')) expect(r.legalRef).toBeNull();
    }
    for (const name of [
      'PROFESSIONAL.minLandlordNoticeMonths',
      'PROFESSIONAL.contestation',
      'PROFESSIONAL.renewalRequest',
      'PROFESSIONAL.landlordResponse',
      'PROFESSIONAL.minRenewalTerm'
    ]) {
      const found = rulesOf(ref).find(([n]) => n === name)!;
      expect(found[1].legalRef).toEqual(expect.stringContaining('AUDCG art.'));
    }
  });

  it('habitation : 3 mois, contestation 30 jours, occupation 3 mois, articles cités', () => {
    const h = getLeaseTermReference().types.HABITATION;
    expect(h.minLandlordNoticeMonths).toMatchObject({ value: 3, legalRef: 'CCH art. 440', textDate: '2019-06-26' });
    expect(h.minTenantNoticeMonths).toMatchObject({ value: 3, legalRef: 'CCH art. 442' });
    expect(h.contestation.value).toEqual({ mode: 'DAYS_FROM_RECEIPT', days: 30 });
    expect(h.contestation.legalRef).toBe('CCH art. 444');
    expect(h.occupationDelayMonths).toMatchObject({ value: 3, legalRef: 'CCH art. 440' });
    expect(h.renewalRequestMonthsBefore).toBeNull();
    expect(h.reasonWarnings.SALE).toMatchObject({ code: 'SALE_NOT_A_GROUND', legalRef: 'CCH art. 439' });
  });

  it("professionnel : 3 mois, 1 mois, 6 mois, 3 ans, contestation jusqu'à la date d'effet", () => {
    const p = getLeaseTermReference().types.PROFESSIONAL;
    expect(p.renewalRequestMonthsBefore).toMatchObject({ value: 3, legalRef: 'AUDCG art. 124' });
    expect(p.landlordResponseMonthsBefore).toMatchObject({ value: 1, legalRef: 'AUDCG art. 124' });
    expect(p.minLandlordNoticeMonths).toMatchObject({ value: 6, legalRef: 'AUDCG art. 125' });
    expect(p.minRenewalTermMonths).toMatchObject({ value: 36, legalRef: 'AUDCG art. 123' });
    expect(p.contestation.value).toEqual({ mode: 'UNTIL_EFFECTIVE_DATE' });
    expect(p.occupationDelayMonths).toBeNull();
  });

  it('« Autre » : aucun minimum légal', () => {
    const o = getLeaseTermReference().types.OTHER;
    expect(o.minLandlordNoticeMonths.value).toBe(0);
    expect(o.minTenantNoticeMonths.value).toBe(0);
    expect(o.contestation.value).toEqual({ mode: 'NONE' });
  });

  describe('motifs permis par type de bail et par nature', () => {
    it('habitation', () => {
      expect(allowedReasonsFor('HABITATION', 'LANDLORD_NOTICE')).toEqual([
        'REPOSSESSION_FOR_OCCUPATION',
        'TENANT_BREACH',
        'SERIOUS_LEGITIMATE_REASON',
        'SALE'
      ]);
      expect(allowedReasonsFor('HABITATION', 'TENANT_NOTICE')).toEqual(['TENANT_DEPARTURE']);
      expect(allowedReasonsFor('HABITATION', 'RENEWAL_RESPONSE')).toEqual([
        'RENEWAL_ACCEPTED',
        'RENEWAL_ACCEPTED_NEW_TERMS',
        'RENEWAL_REFUSED'
      ]);
      expect(allowedReasonsFor('HABITATION', 'TERMINATION_REQUEST')).toEqual(
        expect.arrayContaining(['UNPAID_RENT', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'OTHER'])
      );
      expect(allowedReasonsFor('HABITATION', 'RENEWAL_REQUEST')).toEqual([]);
    });

    it('professionnel', () => {
      expect(allowedReasonsFor('PROFESSIONAL', 'LANDLORD_NOTICE')).toEqual(
        expect.arrayContaining(['REFUSAL_WITH_EVICTION_INDEMNITY', 'DEMOLITION_RECONSTRUCTION'])
      );
      expect(allowedReasonsFor('PROFESSIONAL', 'LANDLORD_NOTICE')).not.toContain('REPOSSESSION_FOR_OCCUPATION');
      expect(allowedReasonsFor('PROFESSIONAL', 'LANDLORD_NOTICE')).not.toContain('SALE');
      expect(allowedReasonsFor('PROFESSIONAL', 'TENANT_NOTICE')).toEqual(['TENANT_DEPARTURE']);
    });

    it('autre', () => {
      expect(allowedReasonsFor('OTHER', 'LANDLORD_NOTICE')).toContain('OTHER');
      expect(allowedReasonsFor('OTHER', 'TENANT_NOTICE')).toEqual(['TENANT_DEPARTURE', 'OTHER']);
    });

    it("un motif d'une autre nature est refusé", () => {
      expect(isReasonAllowed('HABITATION', 'LANDLORD_NOTICE', 'SALE')).toBe(true);
      expect(isReasonAllowed('HABITATION', 'LANDLORD_NOTICE', 'REFUSAL_WITH_EVICTION_INDEMNITY')).toBe(false);
      expect(isReasonAllowed('HABITATION', 'TENANT_NOTICE', 'TENANT_BREACH')).toBe(false);
      expect(isReasonAllowed('PROFESSIONAL', 'LANDLORD_NOTICE', 'SALE')).toBe(false);
      expect(isReasonAllowed('HABITATION', 'RENEWAL_RESPONSE', 'UNPAID_RENT')).toBe(false);
      expect(isReasonAllowed('HABITATION', 'RENEWAL_REQUEST', 'OTHER')).toBe(false);
    });

    it("l'absence de motif n'est pas un motif refusé ; l'exigence se lit à part", () => {
      expect(isReasonAllowed('HABITATION', 'LANDLORD_NOTICE', null)).toBe(true);
      expect(isReasonAllowed('HABITATION', 'LANDLORD_NOTICE', undefined)).toBe(true);
      expect(isReasonRequired('HABITATION', 'LANDLORD_NOTICE')).toBe(true);
      expect(isReasonRequired('HABITATION', 'TENANT_NOTICE')).toBe(false);
      expect(isReasonRequired('OTHER', 'LANDLORD_NOTICE')).toBe(false);
    });

    it("chaque motif de la liste est un motif de l'énumération Prisma", () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { LeaseNoticeReason } = require('@prisma/client') as { LeaseNoticeReason: Record<string, string> };
      for (const type of TYPES) {
        for (const kind of KINDS) {
          for (const r of allowedReasonsFor(type, kind)) expect(LeaseNoticeReason[r]).toBe(r);
        }
      }
    });
  });
});

describe('réglages de fin de bail', () => {
  it('les défauts respectent data-model.md §5.1 et passent le schéma', () => {
    expect(DEFAULT_LEASE_ENDING_SETTINGS.alertDaysBefore).toEqual([120, 90, 60, 30, 7, 0]);
    expect(DEFAULT_LEASE_ENDING_SETTINGS.noticeMonths).toEqual({
      HABITATION: { landlord: 3, tenant: 3 },
      PROFESSIONAL: { landlord: 6, tenant: 6 },
      OTHER: { landlord: 3, tenant: 3 }
    });
    expect(DEFAULT_LEASE_ENDING_SETTINGS).toMatchObject({
      autoTacitRenewal: true,
      weeklyOverdueAlert: true,
      noticeDeadlineAlertDays: 15,
      weeklyDigestWeekday: 1,
      retentionYears: 10,
      formalNoticeDays: 8,
      depositRefundAlertDays: 7
    });
    expect(leaseEndingSettingsSchema.safeParse(DEFAULT_LEASE_ENDING_SETTINGS).success).toBe(true);
  });

  it('cloneDefaultSettings ne partage rien avec les défauts figés', () => {
    const c = cloneDefaultSettings();
    c.alertDaysBefore.push(1);
    c.noticeMonths.HABITATION.landlord = 9;
    expect(DEFAULT_LEASE_ENDING_SETTINGS.alertDaysBefore).toEqual([120, 90, 60, 30, 7, 0]);
    expect(DEFAULT_LEASE_ENDING_SETTINGS.noticeMonths.HABITATION.landlord).toBe(3);
  });

  describe('schéma zod strict', () => {
    const valid = () => cloneDefaultSettings();
    const parse = (patch: Record<string, unknown>) => leaseEndingSettingsSchema.safeParse({ ...valid(), ...patch });

    it('accepte un réglage valide', () => {
      expect(parse({ alertDaysBefore: [365, 0], retentionYears: 50, weeklyDigestWeekday: 7 }).success).toBe(true);
    });

    it.each([
      ['palier hors bornes (366)', { alertDaysBefore: [366, 0] }],
      ['palier négatif', { alertDaysBefore: [30, -1] }],
      ['liste vide', { alertDaysBefore: [] }],
      ['plus de 10 paliers', { alertDaysBefore: [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] }],
      ['doublons', { alertDaysBefore: [30, 30, 0] }],
      ['ordre croissant', { alertDaysBefore: [0, 30, 60] }],
      ['palier non entier', { alertDaysBefore: [30.5, 0] }],
      ['alerte de congé > 120', { noticeDeadlineAlertDays: 121 }],
      ['jour de semaine 0', { weeklyDigestWeekday: 0 }],
      ['jour de semaine 8', { weeklyDigestWeekday: 8 }],
      ['conservation 0 an', { retentionYears: 0 }],
      ['conservation 51 ans', { retentionYears: 51 }],
      ['mise en demeure 0 jour', { formalNoticeDays: 0 }],
      ['mise en demeure 91 jours', { formalNoticeDays: 91 }],
      ['alerte dépôt > 30', { depositRefundAlertDays: 31 }],
      ['booléen en texte', { autoTacitRenewal: 'oui' }],
      ['clé inconnue', { extra: 1 }]
    ])('refuse : %s', (_label, patch) => {
      expect(parse(patch as Record<string, unknown>).success).toBe(false);
    });

    it('refuse un préavis hors 0..60, une clé inconnue ou un type manquant dans noticeMonths', () => {
      const bad = valid();
      bad.noticeMonths.HABITATION.landlord = 61;
      expect(leaseEndingSettingsSchema.safeParse(bad).success).toBe(false);
      const bad2 = { ...valid(), noticeMonths: { ...valid().noticeMonths, MIXED: { landlord: 1, tenant: 1 } } };
      expect(leaseEndingSettingsSchema.safeParse(bad2).success).toBe(false);
      const missing = { ...valid(), noticeMonths: { HABITATION: { landlord: 3, tenant: 3 } } };
      expect(leaseEndingSettingsSchema.safeParse(missing).success).toBe(false);
    });
  });

  it('noticeMonthsFor lit le préavis par type et par partie', () => {
    const s = cloneDefaultSettings();
    expect(noticeMonthsFor(s, 'PROFESSIONAL', 'landlord')).toBe(6);
    expect(noticeMonthsFor(s, 'OTHER', 'tenant')).toBe(3);
  });

  it('settingsWarnings : défauts propres ; délai sous le minimum légal = avertissement H5', () => {
    const ref = getLeaseTermReference();
    expect(settingsWarnings(DEFAULT_LEASE_ENDING_SETTINGS, ref)).toEqual([]);
    const s = cloneDefaultSettings();
    s.noticeMonths.HABITATION.landlord = 2;
    s.noticeMonths.PROFESSIONAL.landlord = 3;
    s.noticeMonths.OTHER.landlord = 0; // aucun minimum légal : pas d'avertissement
    expect(settingsWarnings(s, ref)).toEqual([
      {
        code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
        legalRef: 'CCH art. 440',
        params: { leaseType: 'HABITATION', party: 'landlord', months: 2, minimumMonths: 3 }
      },
      {
        code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
        legalRef: 'AUDCG art. 125',
        params: { leaseType: 'PROFESSIONAL', party: 'landlord', months: 3, minimumMonths: 6 }
      }
    ]);
  });

  describe('rowToSettings et getLeaseEndingSettings', () => {
    const row = {
      autoTacitRenewal: false,
      alertDaysBefore: [90, 30, 0],
      weeklyOverdueAlert: false,
      noticeDeadlineAlertDays: 10,
      alertTenant: false,
      alertOwner: true,
      weeklyDigestEnabled: false,
      weeklyDigestWeekday: 5,
      retentionYears: 12,
      formalNoticeDays: 15,
      depositRefundAlertDays: 3,
      habitationLandlordNoticeMonths: 4,
      habitationTenantNoticeMonths: 2,
      professionalLandlordNoticeMonths: 7,
      professionalTenantNoticeMonths: 5,
      otherLandlordNoticeMonths: 1,
      otherTenantNoticeMonths: 0
    };

    it("met les colonnes à plat dans la forme de l'API (valide pour le schéma)", () => {
      const s = rowToSettings(row);
      expect(s.noticeMonths).toEqual({
        HABITATION: { landlord: 4, tenant: 2 },
        PROFESSIONAL: { landlord: 7, tenant: 5 },
        OTHER: { landlord: 1, tenant: 0 }
      });
      expect(s.alertDaysBefore).toEqual([90, 30, 0]);
      expect(leaseEndingSettingsSchema.safeParse(s).success).toBe(true);
    });

    it('ligne absente : défauts, isDefault, filtré par tenantId', async () => {
      mockFindFirst.mockResolvedValueOnce(null);
      const r = await getLeaseEndingSettings('tenant-1');
      expect(mockFindFirst).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
      expect(r.isDefault).toBe(true);
      expect(r.updatedAt).toBeNull();
      expect(r.settings).toEqual(DEFAULT_LEASE_ENDING_SETTINGS);
    });

    it('ligne présente : ses valeurs et sa date de mise à jour', async () => {
      const updatedAt = new Date('2026-12-01T10:00:00Z');
      mockFindFirst.mockResolvedValueOnce({ ...row, updatedAt });
      const r = await getLeaseEndingSettings('tenant-2');
      expect(r.isDefault).toBe(false);
      expect(r.updatedAt).toBe(updatedAt);
      expect(r.settings.retentionYears).toBe(12);
    });
  });
});
