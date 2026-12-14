/**
 * Spec 053, lot 0 : contrôle des congés et préavis (calculs purs).
 */
import { BadRequestError } from '../../src/middleware/error-middleware';
import { getLeaseTermReference } from '../../src/lib/lease-endings/lease-term-reference';
import {
  assertReasonAllowed,
  checkNotice,
  leaseNoticeMonthsWarnings,
  renewalTermWarnings,
  type NoticeCheckInput,
  type NoticeCheckLease
} from '../../src/lib/lease-endings/notice-checks';
import { cloneDefaultSettings } from '../../src/lib/lease-endings/settings';
import { toIsoDay } from '../../src/lib/lease-endings/term-dates';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date | null) => (x ? toIsoDay(x) : null);
const ref = getLeaseTermReference();
const TODAY = d('2027-01-10');

function lease(over: Partial<NoticeCheckLease> = {}): NoticeCheckLease {
  return {
    lease_type: 'HABITATION',
    end_date: d('2027-06-30'),
    landlord_notice_months: null,
    tenant_notice_months: null,
    ...over
  };
}

function input(over: Partial<NoticeCheckInput> = {}): NoticeCheckInput {
  return {
    kind: 'LANDLORD_NOTICE',
    reason: 'REPOSSESSION_FOR_OCCUPATION',
    receivedAt: d('2027-03-15'),
    requestedEffectiveDate: d('2027-06-30'),
    ...over
  };
}

const codes = (r: { warnings: Array<{ code: string }> }) => r.warnings.map(w => w.code);

describe('LANDLORD_NOTICE, habitation', () => {
  it("à temps : pas tardif, date d'effet, contestation 30 jours, occupation 3 mois", () => {
    const r = checkNotice(input(), lease(), ref, TODAY);
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-06-30');
    expect(iso(r.contestationDeadline)).toBe('2027-04-14'); // 15 mars + 30 jours
    expect(iso(r.occupyByDate)).toBe('2027-09-30'); // 30 juin + 3 mois
    expect(r.warnings).toEqual([]);
  });

  it("date d'effet = notification + préavis quand la date demandée est trop proche", () => {
    const r = checkNotice(input({ requestedEffectiveDate: d('2027-06-01') }), lease(), ref, TODAY);
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-06-15');
  });

  it('limite exacte (notifié le 30 mars pour un terme au 30 juin) : à temps', () => {
    const r = checkNotice(input({ receivedAt: d('2027-03-30') }), lease(), ref, TODAY);
    expect(r.isLate).toBe(false);
  });

  it('critère 5 : notifié 2 mois avant le terme = accepté, tardif, art. 440, bail reconduit', () => {
    const r = checkNotice(input({ receivedAt: d('2027-04-30') }), lease(), ref, TODAY);
    expect(r.isLate).toBe(true);
    expect(r.effectiveDate).toBeNull();
    expect(r.occupyByDate).toBeNull();
    expect(iso(r.contestationDeadline)).toBe('2027-05-30');
    expect(r.warnings[0]).toEqual({
      code: 'LANDLORD_NOTICE_LATE',
      legalRef: 'CCH art. 440',
      params: { noticeMonths: 3, deadline: '2027-03-30', notifiedOn: '2027-04-30', termDate: '2027-06-30' }
    });
  });

  it("date de notification : réception, sinon envoi, sinon aujourd'hui", () => {
    const lateByToday = checkNotice(
      input({ receivedAt: null, sentAt: null }),
      lease({ end_date: d('2027-02-28') }),
      ref,
      d('2027-01-10')
    );
    expect(lateByToday.isLate).toBe(true);
    const bySentAt = checkNotice(input({ receivedAt: null, sentAt: d('2027-03-01') }), lease(), ref, d('2027-05-01'));
    expect(bySentAt.isLate).toBe(false);
    const receivedWins = checkNotice(
      input({ receivedAt: d('2027-04-30'), sentAt: d('2027-03-01') }),
      lease(),
      ref,
      TODAY
    );
    expect(receivedWins.isLate).toBe(true);
  });

  it("le préavis du bail, plus long que le légal, s'impose", () => {
    const r = checkNotice(input(), lease({ landlord_notice_months: 4 }), ref, TODAY);
    expect(r.isLate).toBe(true); // 4 mois avant le 30 juin = 28 février
  });

  it("les réglages d'agence servent quand le bail est muet", () => {
    const s = cloneDefaultSettings();
    s.noticeMonths.HABITATION.landlord = 4;
    const r = checkNotice(input(), lease(), ref, TODAY, { settings: s });
    expect(r.isLate).toBe(true);
  });

  it('bail sans terme : jamais tardif', () => {
    const r = checkNotice(
      input({ receivedAt: d('2027-04-30'), requestedEffectiveDate: d('2027-05-01') }),
      lease({ end_date: null }),
      ref,
      TODAY
    );
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-07-30');
  });
});

describe('motifs et avertissements', () => {
  it('SALE en habitation : permis, avertissement art. 439', () => {
    const r = checkNotice(input({ reason: 'SALE' }), lease(), ref, TODAY);
    expect(r.isLate).toBe(false);
    expect(r.warnings).toEqual([{ code: 'SALE_NOT_A_GROUND', legalRef: 'CCH art. 439', params: { reason: 'SALE' } }]);
    expect(r.occupyByDate).toBeNull();
  });

  it('SALE en « Autre » : aucun avertissement', () => {
    const r = checkNotice(input({ reason: 'SALE' }), lease({ lease_type: 'OTHER' }), ref, TODAY);
    expect(codes(r)).toEqual([]);
  });

  it('congé du bailleur sans motif en habitation : avertissement REASON_REQUIRED', () => {
    const r = checkNotice(input({ reason: null }), lease(), ref, TODAY);
    expect(codes(r)).toEqual(['REASON_REQUIRED']);
  });

  it('assertReasonAllowed : motif non permis = BadRequestError (400)', () => {
    expect(() => assertReasonAllowed('PROFESSIONAL', 'LANDLORD_NOTICE', 'REPOSSESSION_FOR_OCCUPATION')).toThrow(
      BadRequestError
    );
    expect(() => assertReasonAllowed('HABITATION', 'TENANT_NOTICE', 'SALE')).toThrow(BadRequestError);
    try {
      assertReasonAllowed('HABITATION', 'LANDLORD_NOTICE', 'DEMOLITION_RECONSTRUCTION');
      throw new Error('aurait dû lever');
    } catch (e) {
      expect((e as BadRequestError).statusCode).toBe(400);
    }
  });

  it('assertReasonAllowed : motif permis ou absent = rien', () => {
    expect(() => assertReasonAllowed('HABITATION', 'LANDLORD_NOTICE', 'SALE')).not.toThrow();
    expect(() => assertReasonAllowed('PROFESSIONAL', 'LANDLORD_NOTICE', 'DEMOLITION_RECONSTRUCTION')).not.toThrow();
    expect(() => assertReasonAllowed('HABITATION', 'LANDLORD_NOTICE', null)).not.toThrow();
  });

  it('délai du bail sous le minimum légal : avertissement sans blocage (H5)', () => {
    const r = checkNotice(input(), lease({ landlord_notice_months: 2, tenant_notice_months: 1 }), ref, TODAY);
    expect(r.warnings.filter(w => w.code === 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM')).toEqual([
      {
        code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
        legalRef: 'CCH art. 440',
        params: { leaseType: 'HABITATION', party: 'landlord', months: 2, minimumMonths: 3 }
      },
      {
        code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
        legalRef: 'CCH art. 442',
        params: { leaseType: 'HABITATION', party: 'tenant', months: 1, minimumMonths: 3 }
      }
    ]);
    expect(r.isLate).toBe(false); // le préavis légal de 3 mois reste le plancher
  });

  it("leaseNoticeMonthsWarnings : « Autre » n'a aucun minimum", () => {
    expect(
      leaseNoticeMonthsWarnings({ lease_type: 'OTHER', landlord_notice_months: 0, tenant_notice_months: 0 }, ref)
    ).toEqual([]);
  });

  it('renewalTermWarnings : reconduction professionnelle sous 3 ans (art. 123)', () => {
    expect(renewalTermWarnings({ lease_type: 'PROFESSIONAL', renewal_term_months: 12 }, ref)).toEqual([
      {
        code: 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM',
        legalRef: 'AUDCG art. 123',
        params: { months: 12, minimumMonths: 36 }
      }
    ]);
    expect(renewalTermWarnings({ lease_type: 'PROFESSIONAL', renewal_term_months: 36 }, ref)).toEqual([]);
    expect(renewalTermWarnings({ lease_type: 'HABITATION', renewal_term_months: 1 }, ref)).toEqual([]);
  });
});

describe('TENANT_NOTICE', () => {
  const base = (over: Partial<NoticeCheckInput> = {}) =>
    input({ kind: 'TENANT_NOTICE', reason: 'TENANT_DEPARTURE', receivedAt: d('2027-01-10'), ...over });

  it('préavis respecté : date demandée conservée', () => {
    const r = checkNotice(base({ requestedEffectiveDate: d('2027-05-01') }), lease(), ref, TODAY);
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-05-01');
    expect(r.warnings).toEqual([]);
    expect(r.contestationDeadline).toBeNull();
  });

  it('préavis trop court : accepté, départ repoussé, avertissement art. 442', () => {
    const r = checkNotice(base({ requestedEffectiveDate: d('2027-02-10') }), lease(), ref, TODAY);
    expect(r.isLate).toBe(true);
    expect(iso(r.effectiveDate)).toBe('2027-04-10');
    expect(r.warnings[0]).toEqual({
      code: 'TENANT_NOTICE_TOO_SHORT',
      legalRef: 'CCH art. 442',
      params: { noticeMonths: 3, requestedDate: '2027-02-10', earliestDate: '2027-04-10', notifiedOn: '2027-01-10' }
    });
  });

  it('valable aussi sans terme', () => {
    const r = checkNotice(base({ requestedEffectiveDate: d('2027-04-10') }), lease({ end_date: null }), ref, TODAY);
    expect(r.isLate).toBe(false);
  });

  it('« Autre » : 3 mois par défaut (H18) via les réglages, aucun sans réglage', () => {
    const noSettings = checkNotice(
      base({ requestedEffectiveDate: d('2027-01-20') }),
      lease({ lease_type: 'OTHER' }),
      ref,
      TODAY
    );
    expect(noSettings.isLate).toBe(false);
    const withSettings = checkNotice(
      base({ requestedEffectiveDate: d('2027-01-20') }),
      lease({ lease_type: 'OTHER' }),
      ref,
      TODAY,
      { settings: cloneDefaultSettings() }
    );
    expect(withSettings.isLate).toBe(true);
    expect(iso(withSettings.effectiveDate)).toBe('2027-04-10');
  });
});

describe('professionnel', () => {
  const pro = (over: Partial<NoticeCheckLease> = {}) =>
    lease({ lease_type: 'PROFESSIONAL', end_date: d('2027-09-30'), ...over });

  it("demande de renouvellement : à temps jusqu'au 30 juin, déchéance après (art. 124)", () => {
    const onTime = checkNotice(
      input({
        kind: 'RENEWAL_REQUEST',
        reason: null,
        receivedAt: d('2027-06-30'),
        requestedEffectiveDate: d('2027-09-30')
      }),
      pro(),
      ref,
      TODAY
    );
    expect(onTime.isLate).toBe(false);
    expect(iso(onTime.effectiveDate)).toBe('2027-09-30');
    const late = checkNotice(
      input({
        kind: 'RENEWAL_REQUEST',
        reason: null,
        receivedAt: d('2027-07-01'),
        requestedEffectiveDate: d('2027-09-30')
      }),
      pro(),
      ref,
      TODAY
    );
    expect(late.isLate).toBe(true);
    expect(late.effectiveDate).toBeNull();
    expect(late.warnings[0]).toMatchObject({
      code: 'RENEWAL_REQUEST_LATE',
      legalRef: 'AUDCG art. 124',
      params: { deadline: '2027-06-30' }
    });
  });

  it("réponse du bailleur : tardive après le 30 août (réputé d'accord, art. 124)", () => {
    const onTime = checkNotice(
      input({
        kind: 'RENEWAL_RESPONSE',
        reason: 'RENEWAL_ACCEPTED',
        receivedAt: d('2027-08-30'),
        requestedEffectiveDate: d('2027-10-01')
      }),
      pro(),
      ref,
      TODAY
    );
    expect(onTime.isLate).toBe(false);
    const late = checkNotice(
      input({
        kind: 'RENEWAL_RESPONSE',
        reason: 'RENEWAL_REFUSED',
        receivedAt: d('2027-08-31'),
        requestedEffectiveDate: d('2027-10-01')
      }),
      pro(),
      ref,
      TODAY
    );
    expect(late.isLate).toBe(true);
    expect(iso(late.effectiveDate)).toBe('2027-10-01');
    expect(late.warnings[0]).toMatchObject({ code: 'RENEWAL_RESPONSE_LATE', legalRef: 'AUDCG art. 124' });
  });

  it("une demande de renouvellement en habitation n'a pas de délai de déchéance", () => {
    const r = checkNotice(
      input({ kind: 'RENEWAL_REQUEST', reason: null, receivedAt: d('2027-06-29') }),
      lease(),
      ref,
      TODAY
    );
    expect(r.isLate).toBe(false);
  });

  it("congé du bailleur, durée indéterminée : 6 mois (art. 125), contestation jusqu'à la date d'effet", () => {
    const r = checkNotice(
      input({
        reason: 'SERIOUS_LEGITIMATE_REASON',
        receivedAt: d('2027-01-31'),
        requestedEffectiveDate: d('2027-03-01')
      }),
      pro({ end_date: null }),
      ref,
      TODAY
    );
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-07-31');
    expect(iso(r.contestationDeadline)).toBe('2027-07-31');
    expect(r.occupyByDate).toBeNull();
  });

  it('congé du bailleur, bail à terme : le minimum de 6 mois ne vaut que pour la durée indéterminée', () => {
    const r = checkNotice(
      input({
        reason: 'DEMOLITION_RECONSTRUCTION',
        receivedAt: d('2027-07-15'),
        requestedEffectiveDate: d('2027-09-30')
      }),
      pro(),
      ref,
      TODAY
    );
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-09-30');
    expect(iso(r.contestationDeadline)).toBe('2027-09-30');
  });

  it('délai du bail professionnel sous 6 mois : avertissement art. 125', () => {
    const r = checkNotice(
      input({ reason: 'DEMOLITION_RECONSTRUCTION' }),
      pro({ landlord_notice_months: 3 }),
      ref,
      TODAY
    );
    expect(r.warnings.find(w => w.code === 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM')).toMatchObject({
      legalRef: 'AUDCG art. 125',
      params: { party: 'landlord', months: 3, minimumMonths: 6 }
    });
  });
});

describe('TERMINATION_REQUEST', () => {
  it('habitation : date demandée, contestation 30 jours à compter de la réception', () => {
    const r = checkNotice(
      input({
        kind: 'TERMINATION_REQUEST',
        reason: 'UNPAID_RENT',
        receivedAt: d('2027-02-01'),
        requestedEffectiveDate: d('2027-02-20')
      }),
      lease(),
      ref,
      TODAY
    );
    expect(r.isLate).toBe(false);
    expect(iso(r.effectiveDate)).toBe('2027-02-20');
    expect(iso(r.contestationDeadline)).toBe('2027-03-03');
    expect(r.occupyByDate).toBeNull();
  });

  it("une date d'effet antérieure à la notification est ramenée à la notification", () => {
    const r = checkNotice(
      input({
        kind: 'TERMINATION_REQUEST',
        reason: 'UNPAID_RENT',
        receivedAt: d('2027-02-01'),
        requestedEffectiveDate: d('2027-01-15')
      }),
      lease(),
      ref,
      TODAY
    );
    expect(iso(r.effectiveDate)).toBe('2027-02-01');
  });
});

describe('déterminisme', () => {
  it("même entrée, même résultat ; les dates d'entrée ne sont pas modifiées", () => {
    const i = input();
    const l = lease();
    const before = i.requestedEffectiveDate.getTime();
    expect(checkNotice(i, l, ref, TODAY)).toEqual(checkNotice(i, l, ref, TODAY));
    expect(i.requestedEffectiveDate.getTime()).toBe(before);
  });
});
