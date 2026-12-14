/**
 * Situation d'un bail et action attendue (spec 053, data-model.md §8) : calcul pur,
 * un cas par situation, par priorité et par mode de reconduction.
 */
import {
  computeExpectedAction,
  computeLeaseSituation,
  type LeaseSituation,
  type LeaseSituationFacts
} from '../../src/lib/lease-endings/situation';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const TODAY = d('2026-12-14');

function facts(overrides: Partial<LeaseSituationFacts> = {}): LeaseSituationFacts {
  return {
    status: 'ACTIVE',
    leaseType: 'HABITATION',
    renewalMode: 'TACIT',
    endDate: d('2027-06-30'),
    closedAt: null,
    keysReturnedAt: null,
    hasOpenLegalCase: false,
    hasOpenExit: false,
    hasPendingNotice: false,
    pendingNoticeEffectiveDate: null,
    terminationEndDate: null,
    ownerInstruction: null,
    autoRenewalBlocked: false,
    renewalRequestReceived: false,
    noticeDeadline: d('2027-03-30'),
    renewalRequestDeadline: d('2027-03-30'),
    landlordResponseDeadline: d('2027-05-30'),
    ...overrides
  };
}

const situation = (o: Partial<LeaseSituationFacts>) => computeLeaseSituation(facts(o), TODAY);
const action = (o: Partial<LeaseSituationFacts>) => computeExpectedAction(facts(o), TODAY);

describe('computeLeaseSituation : une situation par cas', () => {
  const cases: Array<[LeaseSituation, Partial<LeaseSituationFacts>]> = [
    ['CLOSED', { closedAt: d('2026-12-01'), status: 'ENDED' }],
    ['IN_LITIGATION', { hasOpenLegalCase: true }],
    ['EXIT_IN_PROGRESS', { hasOpenExit: true, keysReturnedAt: d('2026-12-10'), status: 'ENDED' }],
    ['HOLDING_OVER', { status: 'ENDED', endDate: d('2026-11-30') }],
    ['ENDED', { status: 'ENDED', keysReturnedAt: d('2026-12-01') }],
    ['NOTICE_IN_PROGRESS', { hasPendingNotice: true }],
    ['NOTICE_IN_PROGRESS', { terminationEndDate: d('2027-01-31') }],
    ['OVERDUE', { endDate: d('2026-12-13') }],
    ['TACIT_RENEWAL_PLANNED', { renewalMode: 'TACIT' }],
    ['UPCOMING', { renewalMode: 'EXPRESS_AGREEMENT' }],
    ['UPCOMING', { renewalMode: null }],
    ['OPEN_ENDED', { endDate: null }]
  ];
  it.each(cases)('%s', (expected, overrides) => {
    expect(situation(overrides)).toBe(expected);
  });
});

describe('computeLeaseSituation : priorités', () => {
  it('CLOSED l’emporte sur un dossier de contentieux ouvert', () => {
    expect(situation({ closedAt: d('2026-12-01'), hasOpenLegalCase: true })).toBe('CLOSED');
  });
  it('IN_LITIGATION l’emporte sur une sortie ouverte et un bail terminé', () => {
    expect(
      situation({ hasOpenLegalCase: true, hasOpenExit: true, keysReturnedAt: d('2026-12-10'), status: 'ENDED' })
    ).toBe('IN_LITIGATION');
  });
  it('EXIT_IN_PROGRESS exige les clés rendues : sinon HOLDING_OVER (bail ENDED)', () => {
    expect(situation({ hasOpenExit: true, status: 'ENDED' })).toBe('HOLDING_OVER');
  });
  it('un bail ENDED avec congé résiduel reste ENDED (ENDED avant NOTICE_IN_PROGRESS)', () => {
    expect(situation({ status: 'ENDED', keysReturnedAt: d('2026-12-01'), hasPendingNotice: true })).toBe('ENDED');
  });
  it('NOTICE_IN_PROGRESS l’emporte sur OVERDUE (un congé est une décision)', () => {
    expect(situation({ endDate: d('2026-12-01'), hasPendingNotice: true })).toBe('NOTICE_IN_PROGRESS');
  });
  it('une résiliation passée (fin ≤ aujourd’hui) n’est pas un congé en cours', () => {
    expect(situation({ terminationEndDate: TODAY })).toBe('TACIT_RENEWAL_PLANNED');
    expect(situation({ terminationEndDate: d('2026-12-01') })).toBe('TACIT_RENEWAL_PLANNED');
  });
  it('OVERDUE : terme dépassé d’un jour ; le jour du terme, pas encore', () => {
    expect(situation({ endDate: d('2026-12-13') })).toBe('OVERDUE');
    expect(situation({ endDate: TODAY })).toBe('TACIT_RENEWAL_PLANNED');
  });
  it('OVERDUE vaut aussi pour un bail SUSPENDED, jamais pour un brouillon ou un bail annulé', () => {
    expect(situation({ status: 'SUSPENDED', endDate: d('2026-12-01') })).toBe('OVERDUE');
    expect(situation({ status: 'DRAFT', endDate: d('2026-12-01'), renewalMode: null })).toBe('UPCOMING');
    expect(situation({ status: 'CANCELED', endDate: d('2026-12-01'), renewalMode: null })).toBe('UPCOMING');
  });
  it('une reconduction tacite bloquée, ou une reprise voulue, n’est pas « planifiée »', () => {
    expect(situation({ autoRenewalBlocked: true })).toBe('UPCOMING');
    expect(situation({ ownerInstruction: 'REPOSSESS' })).toBe('UPCOMING');
    expect(situation({ ownerInstruction: 'RENEW' })).toBe('TACIT_RENEWAL_PLANNED');
  });
  it('sans terme, OPEN_ENDED quel que soit le mode, mais un congé en cours prime', () => {
    expect(situation({ endDate: null, renewalMode: null })).toBe('OPEN_ENDED');
    expect(situation({ endDate: null, hasPendingNotice: true })).toBe('NOTICE_IN_PROGRESS');
  });
  it('le calcul ignore l’heure : un terme à 23 h le jour même n’est pas échu', () => {
    const lateToday = new Date('2026-12-14T23:59:00.000Z');
    expect(computeLeaseSituation(facts({ endDate: d('2026-12-14') }), lateToday)).toBe('TACIT_RENEWAL_PLANNED');
  });
});

describe('computeExpectedAction : situations d’exception', () => {
  it('CLOSED, ENDED, IN_LITIGATION, bail sans terme : NONE sans échéance', () => {
    const none = { code: 'NONE', deadline: null, overdue: false };
    expect(action({ closedAt: d('2026-12-01') })).toEqual(none);
    expect(action({ status: 'ENDED', keysReturnedAt: d('2026-12-01') })).toEqual(none);
    expect(action({ hasOpenLegalCase: true })).toEqual(none);
    expect(action({ endDate: null })).toEqual(none);
  });
  it('HOLDING_OVER : REGULARIZE, échéance = terme, en retard', () => {
    expect(action({ status: 'ENDED', endDate: d('2026-11-30') })).toEqual({
      code: 'REGULARIZE',
      deadline: '2026-11-30',
      overdue: true
    });
  });
  it('OVERDUE : REGULARIZE, en retard', () => {
    expect(action({ endDate: d('2026-12-01') })).toEqual({ code: 'REGULARIZE', deadline: '2026-12-01', overdue: true });
  });
  it('NOTICE_IN_PROGRESS : ORGANIZE_EXIT à la date d’effet du congé', () => {
    expect(action({ hasPendingNotice: true, pendingNoticeEffectiveDate: d('2027-02-28') })).toEqual({
      code: 'ORGANIZE_EXIT',
      deadline: '2027-02-28',
      overdue: false
    });
  });
  it('NOTICE_IN_PROGRESS par résiliation : échéance = fin de la résiliation, sinon le terme', () => {
    expect(action({ terminationEndDate: d('2027-01-31') }).deadline).toBe('2027-01-31');
    expect(action({ hasPendingNotice: true }).deadline).toBe('2027-06-30');
  });
  it('EXIT_IN_PROGRESS : ORGANIZE_EXIT, en retard si la date d’effet est passée', () => {
    expect(
      action({
        hasOpenExit: true,
        keysReturnedAt: d('2026-12-10'),
        status: 'ENDED',
        pendingNoticeEffectiveDate: d('2026-12-05')
      })
    ).toEqual({ code: 'ORGANIZE_EXIT', deadline: '2026-12-05', overdue: true });
  });
});

describe('computeExpectedAction : terme à venir, par mode de reconduction et type de bail', () => {
  it('renewalMode null : QUALIFY_RENEWAL, échéance = date limite de congé', () => {
    expect(action({ renewalMode: null })).toEqual({
      code: 'QUALIFY_RENEWAL',
      deadline: '2027-03-30',
      overdue: false
    });
  });
  it('QUALIFY_RENEWAL en retard quand la date limite de congé est passée', () => {
    expect(action({ renewalMode: null, noticeDeadline: d('2026-12-01') }).overdue).toBe(true);
  });
  it('TACIT : WILL_BE_RENEWED_ON, échéance = terme + 1 jour', () => {
    expect(action({})).toEqual({ code: 'WILL_BE_RENEWED_ON', deadline: '2027-07-01', overdue: false });
  });
  it('TACIT avec instruction REPOSSESS : NOTIFY_NOTICE_BEFORE, échéance = date limite de congé', () => {
    expect(action({ ownerInstruction: 'REPOSSESS' })).toEqual({
      code: 'NOTIFY_NOTICE_BEFORE',
      deadline: '2027-03-30',
      overdue: false
    });
  });
  it('TACIT avec instruction RENEW ou AGENCY_DECIDES : WILL_BE_RENEWED_ON', () => {
    expect(action({ ownerInstruction: 'RENEW' }).code).toBe('WILL_BE_RENEWED_ON');
    expect(action({ ownerInstruction: 'AGENCY_DECIDES' }).code).toBe('WILL_BE_RENEWED_ON');
  });
  it('TACIT dont la reconduction est bloquée : DECIDE_RENEW_OR_NOTICE', () => {
    expect(action({ autoRenewalBlocked: true }).code).toBe('DECIDE_RENEW_OR_NOTICE');
  });
  it('EXPRESS_AGREEMENT : DECIDE_RENEW_OR_NOTICE, échéance = date limite de congé', () => {
    expect(action({ renewalMode: 'EXPRESS_AGREEMENT' })).toEqual({
      code: 'DECIDE_RENEW_OR_NOTICE',
      deadline: '2027-03-30',
      overdue: false
    });
  });
  it('NON_RENEWABLE : ORGANIZE_EXIT, échéance = terme', () => {
    expect(action({ renewalMode: 'NON_RENEWABLE' })).toEqual({
      code: 'ORGANIZE_EXIT',
      deadline: '2027-06-30',
      overdue: false
    });
  });
  it('professionnel sans demande reçue : AWAIT_RENEWAL_REQUEST, échéance = date limite du preneur', () => {
    expect(action({ leaseType: 'PROFESSIONAL', renewalMode: 'EXPRESS_AGREEMENT' })).toEqual({
      code: 'AWAIT_RENEWAL_REQUEST',
      deadline: '2027-03-30',
      overdue: false
    });
  });
  it('professionnel avec demande reçue : ANSWER_RENEWAL_REQUEST, échéance = date limite de réponse', () => {
    expect(
      action({ leaseType: 'PROFESSIONAL', renewalMode: 'EXPRESS_AGREEMENT', renewalRequestReceived: true })
    ).toEqual({ code: 'ANSWER_RENEWAL_REQUEST', deadline: '2027-05-30', overdue: false });
  });
  it('professionnel non renouvelable : ORGANIZE_EXIT (aucune demande n’est possible)', () => {
    expect(action({ leaseType: 'PROFESSIONAL', renewalMode: 'NON_RENEWABLE' }).code).toBe('ORGANIZE_EXIT');
  });
  it('professionnel au mode non précisé : QUALIFY_RENEWAL d’abord', () => {
    expect(action({ leaseType: 'PROFESSIONAL', renewalMode: null }).code).toBe('QUALIFY_RENEWAL');
  });
  it('type OTHER : suit son mode de reconduction comme l’habitation', () => {
    expect(action({ leaseType: 'OTHER', renewalMode: 'EXPRESS_AGREEMENT' }).code).toBe('DECIDE_RENEW_OR_NOTICE');
    expect(action({ leaseType: 'OTHER' }).code).toBe('WILL_BE_RENEWED_ON');
  });
  it('échéance inconnue : code rendu, deadline null et jamais « en retard »', () => {
    expect(action({ renewalMode: 'EXPRESS_AGREEMENT', noticeDeadline: null })).toEqual({
      code: 'DECIDE_RENEW_OR_NOTICE',
      deadline: null,
      overdue: false
    });
  });
});
