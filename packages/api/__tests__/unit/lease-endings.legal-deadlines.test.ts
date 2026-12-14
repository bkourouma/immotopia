import { BadRequestError } from '../../src/middleware/error-middleware';
import { assertStepData, computeStepDueDate, nextDeadlineOf } from '../../src/lib/lease-endings/legal-deadlines';
import {
  CURRENT_PROCEDURE_VERSION,
  getStepDefinition,
  type ProcedureStepDefinition
} from '../../src/lib/lease-endings/procedure-reference';

const V = CURRENT_PROCEDURE_VERSION;
const step = (track: 'HABITATION' | 'PROFESSIONAL' | 'ABANDONMENT', code: string): ProcedureStepDefinition => {
  const def = getStepDefinition(V, track, code);
  if (!def) throw new Error(`étape absente : ${code}`);
  return def;
};
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("commandement d'avoir à libérer les locaux (critère 8)", () => {
  const def = step('HABITATION', 'COMMAND_TO_VACATE');

  it("échéance = signification + 8 jours quand la libération n'est pas saisie", () => {
    expect(computeStepDueDate(def, { stepData: { servedOn: '2026-03-10' } })).toEqual(day('2026-03-18'));
    expect(assertStepData(def, { servedOn: '2026-03-10' })).toEqual({
      servedOn: '2026-03-10',
      vacateBy: '2026-03-18'
    });
  });

  it('libération à +7 jours refusée (400)', () => {
    expect(() => assertStepData(def, { servedOn: '2026-03-10', vacateBy: '2026-03-17' })).toThrow(BadRequestError);
  });

  it("libération à +8 jours acceptée, et elle devient l'échéance", () => {
    const data = assertStepData(def, { servedOn: '2026-03-10', vacateBy: '2026-03-18' });
    expect(data.vacateBy).toBe('2026-03-18');
    expect(computeStepDueDate(def, { stepData: data })).toEqual(day('2026-03-18'));
    const later = assertStepData(def, { servedOn: '2026-03-10', vacateBy: '2026-04-01' });
    expect(computeStepDueDate(def, { stepData: later })).toEqual(day('2026-04-01'));
  });

  it("sans signification : pas d'échéance ; clé inconnue ou date fausse refusées", () => {
    expect(computeStepDueDate(def, { stepData: {} })).toBeNull();
    expect(() => assertStepData(def, { servedOn: '2026-03-10', extra: 1 })).toThrow(BadRequestError);
    expect(() => assertStepData(def, { servedOn: '2026-02-30' })).toThrow(BadRequestError);
    expect(() => assertStepData(def, {})).toThrow(BadRequestError);
  });

  it('le message de refus est en français', () => {
    try {
      assertStepData(def, { servedOn: '2026-03-10', vacateBy: '2026-03-12' });
      throw new Error('aucune erreur levée');
    } catch (e) {
      expect(e).toBeInstanceOf(BadRequestError);
      expect((e as Error).message).toMatch(/8 jours/);
    }
  });
});

describe('délai de grâce', () => {
  const def = step('HABITATION', 'GRACE_PERIOD');
  const facts = { steps: { DECISION: { data: { decidedOn: '2026-01-31' } } } };

  it('3 mois accepté', () => {
    expect(assertStepData(def, { months: 3 }, facts)).toEqual({ months: 3 });
  });

  it('4 mois refusé en 400 avec un message clair', () => {
    try {
      assertStepData(def, { months: 4 }, facts);
      throw new Error('aucune erreur levée');
    } catch (e) {
      expect(e).toBeInstanceOf(BadRequestError);
      expect((e as BadRequestError).statusCode).toBe(400);
      expect((e as Error).message).toMatch(/3 mois/);
    }
  });

  it('0 mois ou décimal refusés', () => {
    expect(() => assertStepData(def, { months: 0 })).toThrow(BadRequestError);
    expect(() => assertStepData(def, { months: 1.5 })).toThrow(BadRequestError);
  });

  it('échéance = décision + mois saisis (fin de mois ramenée au dernier jour)', () => {
    expect(computeStepDueDate(def, { stepData: { months: 1 }, ...facts })).toEqual(day('2026-02-28'));
    expect(computeStepDueDate(def, { stepData: { months: 3 }, ...facts })).toEqual(day('2026-04-30'));
  });

  it('une fin saisie au-delà de 3 mois est refusée, sinon elle fait foi', () => {
    expect(() => assertStepData(def, { months: 3, until: '2026-05-15' }, facts)).toThrow(BadRequestError);
    const ok = assertStepData(def, { months: 3, until: '2026-04-15' }, facts);
    expect(computeStepDueDate(def, { stepData: ok, ...facts })).toEqual(day('2026-04-15'));
  });

  it('départ explicite prioritaire sur la date de décision', () => {
    expect(computeStepDueDate(def, { stepData: { months: 2, startOn: '2026-06-01' }, ...facts })).toEqual(
      day('2026-08-01')
    );
  });
});

describe('contestation de la lettre de résiliation', () => {
  it('réception + 30 jours', () => {
    const def = step('HABITATION', 'TERMINATION_REQUEST_LETTER');
    expect(computeStepDueDate(def, { stepData: { sentOn: '2026-05-01', receivedOn: '2026-05-04' } })).toEqual(
      day('2026-06-03')
    );
    expect(computeStepDueDate(def, { stepData: { sentOn: '2026-05-01' } })).toBeNull();
  });
});

describe('mise en demeure', () => {
  const hab = step('HABITATION', 'FORMAL_NOTICE');
  it("habitation : 8 jours par défaut, sinon le réglage de l'agence", () => {
    const stepData = { sentOn: '2026-05-01', receivedOn: '2026-05-02' };
    expect(computeStepDueDate(hab, { stepData })).toEqual(day('2026-05-10'));
    expect(computeStepDueDate(hab, { stepData, settings: { formalNoticeDays: 15 } })).toEqual(day('2026-05-17'));
    expect(computeStepDueDate(hab, { stepData, settings: { formalNoticeDays: null } })).toEqual(day('2026-05-10'));
  });
  it("habitation : à défaut de réception, part de l'envoi", () => {
    expect(computeStepDueDate(hab, { stepData: { sentOn: '2026-05-01' }, settings: { formalNoticeDays: 10 } })).toEqual(
      day('2026-05-11')
    );
  });
  it('professionnel : un mois à compter de la réception, indépendant du réglage', () => {
    const pro = step('PROFESSIONAL', 'FORMAL_NOTICE');
    expect(
      computeStepDueDate(pro, { stepData: { receivedOn: '2026-01-31' }, settings: { formalNoticeDays: 3 } })
    ).toEqual(day('2026-02-28'));
  });
});

describe('biens laissés et professionnel', () => {
  it('2 mois après la sommation, non renouvelables', () => {
    const def = step('HABITATION', 'LEFT_BELONGINGS');
    expect(computeStepDueDate(def, { stepData: { summonedOn: '2026-03-10' } })).toEqual(day('2026-05-10'));
    expect(() =>
      assertStepData(def, { inventoriedOn: '2026-03-09', summonedOn: '2026-03-10', withdrawBy: '2026-05-11' })
    ).toThrow(BadRequestError);
    const ok = assertStepData(def, { inventoriedOn: '2026-03-09', summonedOn: '2026-03-10', withdrawBy: '2026-05-10' });
    expect(computeStepDueDate(def, { stepData: ok })).toEqual(day('2026-05-10'));
  });

  it('pas de décision avant 1 mois après la notification aux créanciers', () => {
    const decision = step('PROFESSIONAL', 'DECISION');
    const facts = { steps: { NOTIFY_REGISTERED_CREDITORS: { data: { notifiedOn: '2026-03-10' } } } };
    expect(() => assertStepData(decision, { decidedOn: '2026-04-09', result: 'EVICTION_ORDERED' }, facts)).toThrow(
      BadRequestError
    );
    expect(assertStepData(decision, { decidedOn: '2026-04-10', result: 'EVICTION_ORDERED' }, facts)).toBeTruthy();
    const creditors = step('PROFESSIONAL', 'NOTIFY_REGISTERED_CREDITORS');
    expect(computeStepDueDate(creditors, { stepData: { notifiedOn: '2026-03-10' } })).toEqual(day('2026-04-10'));
  });

  it('libération : contestation 8 jours après la fin des opérations', () => {
    const def = step('HABITATION', 'VACATING_OR_EVICTION');
    expect(
      computeStepDueDate(def, {
        stepData: { mode: 'EVICTION', executedOn: '2026-03-20', operationsEndedOn: '2026-03-21' }
      })
    ).toEqual(day('2026-03-29'));
    expect(computeStepDueDate(def, { stepData: { mode: 'EVICTION', executedOn: '2026-03-20' } })).toEqual(
      day('2026-03-28')
    );
  });
});

describe('nextDeadlineOf', () => {
  const today = day('2026-06-10');
  it("minimum des échéances d'étapes non terminées et des audiences à venir", () => {
    expect(
      nextDeadlineOf(
        {
          steps: [
            { status: 'DONE', dueDate: day('2026-06-01') },
            { status: 'NOT_APPLICABLE', dueDate: day('2026-06-02') },
            { status: 'TODO', dueDate: day('2026-07-01') },
            { status: 'IN_PROGRESS', dueDate: '2026-06-20' },
            { status: 'TODO', dueDate: null }
          ],
          hearings: [
            { scheduledAt: '2026-06-15T09:00:00.000Z', result: 'PENDING' },
            { scheduledAt: '2026-06-05T09:00:00.000Z', result: 'PENDING' },
            { scheduledAt: '2026-06-12T09:00:00.000Z', result: 'DECIDED' }
          ]
        },
        today
      )
    ).toEqual(day('2026-06-15'));
  });

  it('une échéance dépassée non terminée reste la prochaine date utile', () => {
    expect(nextDeadlineOf({ steps: [{ status: 'TODO', dueDate: day('2026-06-01') }] }, today)).toEqual(
      day('2026-06-01')
    );
  });

  it('null sans échéance, ou dossier clos', () => {
    expect(nextDeadlineOf({ steps: [], hearings: [] }, today)).toBeNull();
    expect(nextDeadlineOf({ steps: [{ status: 'DONE', dueDate: day('2026-07-01') }] }, today)).toBeNull();
    expect(
      nextDeadlineOf({ status: 'CLOSED', steps: [{ status: 'TODO', dueDate: day('2026-07-01') }] }, today)
    ).toBeNull();
  });
});
