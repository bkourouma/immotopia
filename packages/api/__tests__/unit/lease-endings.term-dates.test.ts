/**
 * Spec 053, lot 0 : dates d'échéance et reconduction tacite (calculs purs).
 */
import {
  addDaysUtc,
  addMonthsUtc,
  computeTacitRenewal,
  computeTermDates,
  diffDaysUtc,
  toIsoDay,
  type TermLease
} from '../../src/lib/lease-endings/term-dates';
import { DEFAULT_LEASE_ENDING_SETTINGS, cloneDefaultSettings } from '../../src/lib/lease-endings/settings';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date | null) => (x ? toIsoDay(x) : null);

function lease(over: Partial<TermLease> = {}): TermLease {
  return {
    start_date: d('2026-06-01'),
    end_date: d('2027-05-31'),
    lease_type: 'HABITATION',
    renewal_mode: 'TACIT',
    duration_months: 12,
    renewal_term_months: null,
    landlord_notice_months: null,
    tenant_notice_months: null,
    renewalsCount: 0,
    ...over
  };
}

describe('aides de dates UTC', () => {
  it('addMonthsUtc ramène au dernier jour du mois', () => {
    expect(iso(addMonthsUtc(d('2027-05-31'), -3))).toBe('2027-02-28');
    expect(iso(addMonthsUtc(d('2028-05-31'), -3))).toBe('2028-02-29');
    expect(iso(addMonthsUtc(d('2027-01-31'), 1))).toBe('2027-02-28');
    expect(iso(addMonthsUtc(d('2027-03-15'), -3))).toBe('2026-12-15');
    expect(iso(addMonthsUtc(d('2026-11-30'), 3))).toBe('2027-02-28');
  });

  it("ignore l'heure et ajoute des jours", () => {
    expect(iso(addDaysUtc(new Date('2027-02-28T22:30:00Z'), 1))).toBe('2027-03-01');
    expect(diffDaysUtc(new Date('2027-05-31T23:59:00Z'), new Date('2027-05-01T01:00:00Z'))).toBe(30);
  });
});

describe('computeTermDates', () => {
  const today = d('2027-05-01');

  it('habitation 3 mois : date limite de congé, fin de mois (31 mai -> 28 février)', () => {
    const r = computeTermDates(lease(), DEFAULT_LEASE_ENDING_SETTINGS, today);
    expect(iso(r.noticeDeadline)).toBe('2027-02-28');
    expect(r.effectiveNoticeMonths).toEqual({ landlord: 3, tenant: 3 });
    expect(r.renewalRequestDeadline).toBeNull();
    expect(r.landlordResponseDeadline).toBeNull();
    expect(r.renewalsCount).toBe(0);
  });

  it('année bissextile : 31 mai 2028 -> 29 février 2028', () => {
    const r = computeTermDates(
      lease({ start_date: d('2027-06-01'), end_date: d('2028-05-31') }),
      DEFAULT_LEASE_ENDING_SETTINGS,
      today
    );
    expect(iso(r.noticeDeadline)).toBe('2028-02-29');
  });

  it('jours restants positifs, nuls et négatifs (retard)', () => {
    expect(computeTermDates(lease(), DEFAULT_LEASE_ENDING_SETTINGS, d('2027-05-01')).daysRemaining).toBe(30);
    expect(computeTermDates(lease(), DEFAULT_LEASE_ENDING_SETTINGS, d('2027-05-31')).daysRemaining).toBe(0);
    expect(computeTermDates(lease(), DEFAULT_LEASE_ENDING_SETTINGS, d('2027-06-05')).daysRemaining).toBe(-5);
  });

  it("le préavis du bail l'emporte sur le réglage d'agence", () => {
    const r = computeTermDates(
      lease({ landlord_notice_months: 6, tenant_notice_months: 1 }),
      DEFAULT_LEASE_ENDING_SETTINGS,
      today
    );
    expect(r.effectiveNoticeMonths).toEqual({ landlord: 6, tenant: 1 });
    expect(iso(r.noticeDeadline)).toBe('2026-11-30');
  });

  it("un réglage d'agence modifié s'applique quand le bail est muet", () => {
    const s = cloneDefaultSettings();
    s.noticeMonths.HABITATION.landlord = 4;
    const r = computeTermDates(lease(), s, today);
    expect(r.effectiveNoticeMonths.landlord).toBe(4);
    expect(iso(r.noticeDeadline)).toBe('2027-01-31');
  });

  it('professionnel : demande de renouvellement terme - 3 mois, réponse du bailleur terme - 1 mois', () => {
    const r = computeTermDates(
      lease({ lease_type: 'PROFESSIONAL', start_date: d('2024-10-01'), end_date: d('2027-09-30'), renewalsCount: 2 }),
      DEFAULT_LEASE_ENDING_SETTINGS,
      d('2027-01-01')
    );
    expect(iso(r.renewalRequestDeadline)).toBe('2027-06-30');
    expect(iso(r.landlordResponseDeadline)).toBe('2027-08-30');
    expect(r.effectiveNoticeMonths).toEqual({ landlord: 6, tenant: 6 });
    expect(iso(r.noticeDeadline)).toBe('2027-03-30');
    expect(r.renewalsCount).toBe(2);
  });

  it('durée indéterminée : tout est null sauf préavis effectifs et reconductions', () => {
    const r = computeTermDates(
      lease({ end_date: null, duration_months: null, lease_type: 'PROFESSIONAL', renewalsCount: 1 }),
      DEFAULT_LEASE_ENDING_SETTINGS,
      today
    );
    expect(r).toEqual({
      daysRemaining: null,
      noticeDeadline: null,
      renewalRequestDeadline: null,
      landlordResponseDeadline: null,
      renewalsCount: 1,
      effectiveNoticeMonths: { landlord: 6, tenant: 6 }
    });
  });
});

describe('computeTacitRenewal', () => {
  it('début = fin + 1 jour ; durée = durée initiale du bail', () => {
    const r = computeTacitRenewal(
      lease({ start_date: d('2026-01-01'), end_date: d('2026-12-31'), duration_months: 12 })
    )!;
    expect(iso(r.newStart)).toBe('2027-01-01');
    expect(iso(r.newEnd)).toBe('2027-12-31');
  });

  it('durée initiale déduite des dates quand duration_months est absent', () => {
    const r = computeTacitRenewal(
      lease({ start_date: d('2025-03-15'), end_date: d('2027-03-14'), duration_months: null })
    )!;
    expect(iso(r.newStart)).toBe('2027-03-15');
    expect(iso(r.newEnd)).toBe('2029-03-14'); // 24 mois
  });

  it("renewal_term_months l'emporte sur la durée initiale", () => {
    const r = computeTacitRenewal(
      lease({ start_date: d('2026-01-01'), end_date: d('2026-12-31'), renewal_term_months: 6 })
    )!;
    expect(iso(r.newStart)).toBe('2027-01-01');
    expect(iso(r.newEnd)).toBe('2027-06-30');
  });

  it('fin au 28 février, reconduction de 12 mois', () => {
    const r = computeTacitRenewal(
      lease({ start_date: d('2026-03-01'), end_date: d('2027-02-28'), duration_months: 12 })
    )!;
    expect(iso(r.newStart)).toBe('2027-03-01');
    expect(iso(r.newEnd)).toBe('2028-02-29');
  });

  it('bail sans terme : rien à reconduire', () => {
    expect(computeTacitRenewal(lease({ end_date: null }))).toBeNull();
  });
});

describe("durée initiale déduite des dates (mois entiers jusqu'au lendemain de la fin)", () => {
  // La durée n'est pas exportée : on la lit sur la reconduction (newEnd = début + N mois - 1 jour).
  const renew = (start: string, end: string, over: Partial<TermLease> = {}) => {
    const r = computeTacitRenewal(
      lease({ start_date: d(start), end_date: d(end), duration_months: null, renewal_term_months: null, ...over })
    )!;
    return { start: iso(r.newStart), end: iso(r.newEnd) };
  };

  it('01/01/2026 -> 31/12/2026 = 12 mois (et non 11)', () => {
    expect(renew('2026-01-01', '2026-12-31')).toEqual({ start: '2027-01-01', end: '2027-12-31' });
  });

  it('01/01/2026 -> 01/01/2027 = 12 mois aussi', () => {
    expect(renew('2026-01-01', '2027-01-01')).toEqual({ start: '2027-01-02', end: '2028-01-01' });
  });

  it('début le 31, fin le 30 avril : 3 mois (lendemain = 1er mai)', () => {
    expect(renew('2026-01-31', '2026-04-30')).toEqual({ start: '2026-05-01', end: '2026-07-31' });
  });

  it('année bissextile : 29/02/2028 -> 28/02/2029 = 12 mois', () => {
    expect(renew('2028-02-29', '2029-02-28')).toEqual({ start: '2029-03-01', end: '2030-02-28' });
  });

  it('année bissextile : 01/03/2027 -> 29/02/2028 = 12 mois', () => {
    expect(renew('2027-03-01', '2028-02-29')).toEqual({ start: '2028-03-01', end: '2029-02-28' });
  });

  it('durée minimale 1 mois pour un bail de quelques jours', () => {
    expect(renew('2026-01-01', '2026-01-10')).toEqual({ start: '2026-01-11', end: '2026-02-10' });
  });
});

describe("terme suivant d'une reconduction (renewal_term_months)", () => {
  const next = (end: string, months: number) =>
    iso(computeTacitRenewal(lease({ end_date: d(end), renewal_term_months: months }))!.newEnd);

  it('fin 31/12/2026 + 12 mois = 31/12/2027', () => {
    expect(next('2026-12-31', 12)).toBe('2027-12-31');
  });

  it('fin 28/02/2026 + 12 mois = 28/02/2027', () => {
    expect(next('2026-02-28', 12)).toBe('2027-02-28');
  });

  it('fin 31/01/2026 + 1 mois = 28/02/2026', () => {
    expect(next('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('fin 30/04/2026 + 1 mois = 31/05/2026 (reste calé sur la fin de mois)', () => {
    expect(next('2026-04-30', 1)).toBe('2026-05-31');
  });
});
