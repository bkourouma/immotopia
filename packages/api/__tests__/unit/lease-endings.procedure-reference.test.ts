import {
  CURRENT_PROCEDURE_VERSION,
  PROCEDURE_REFERENCE_VERSIONS,
  getProcedureReference,
  getStepDefinition,
  stepsOf,
  type ProcedureTrack
} from '../../src/lib/lease-endings/procedure-reference';
import { BadRequestError } from '../../src/middleware/error-middleware';

const TRACKS: ProcedureTrack[] = ['HABITATION', 'PROFESSIONAL', 'ABANDONMENT'];
const PHASE_ORDER = ['AMICABLE', 'PRELIMINARY', 'JUDICIAL', 'ENFORCEMENT', 'CLOSING'];
const versions = Object.keys(PROCEDURE_REFERENCE_VERSIONS);

describe('référentiel de procédure', () => {
  it('la version courante existe et porte une date de texte', () => {
    expect(CURRENT_PROCEDURE_VERSION).toBe('CI-2026-12-14');
    expect(PROCEDURE_REFERENCE_VERSIONS[CURRENT_PROCEDURE_VERSION].textDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  describe.each(versions)('version %s', version => {
    describe.each(TRACKS)('trame %s', track => {
      const steps = stepsOf(version, track);

      it('est complète, positions croissantes sans doublon, codes uniques et stables', () => {
        expect(steps.length).toBeGreaterThanOrEqual(5);
        const positions = steps.map(s => s.position);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
        expect(new Set(positions).size).toBe(positions.length);
        const codes = steps.map(s => s.code);
        expect(new Set(codes).size).toBe(codes.length);
        for (const c of codes) expect(c).toMatch(/^[A-Z][A-Z0-9_]*$/);
      });

      it('chaque étape a un libellé, un legalRef non vide et une phase valide, sans retour en arrière', () => {
        let last = 0;
        for (const s of steps) {
          expect(s.label.trim()).not.toBe('');
          expect(s.legalRef.trim()).not.toBe('');
          const idx = PHASE_ORDER.indexOf(s.phase);
          expect(idx).toBeGreaterThanOrEqual(0);
          expect(idx).toBeGreaterThanOrEqual(last);
          last = idx;
        }
        expect(steps[steps.length - 1].phase).toBe('CLOSING');
      });

      it('les schémas sont des objets stricts : une clé inconnue est refusée', () => {
        for (const s of steps) {
          const r = s.dataSchema.safeParse({ __inconnu__: true });
          expect(r.success).toBe(false);
        }
      });

      it("une seule étape exige l'accord du propriétaire : la première de phase JUDICIAL", () => {
        const flagged = steps.filter(s => s.requiresOwnerConsent);
        expect(flagged).toHaveLength(1);
        expect(flagged[0]).toBe(steps.find(s => s.phase === 'JUDICIAL'));
      });

      it("aucun libellé n'encourage une voie de fait", () => {
        const forbidden = /couper|coupure|\beau\b|électricité|electricité|serrure|voie de fait|cadenas/i;
        for (const s of steps) expect(s.label).not.toMatch(forbidden);
      });

      it('les délais sont de forme valide', () => {
        for (const s of steps) {
          if (!s.deadline) continue;
          expect(s.deadline.from).toMatch(/^(stepData|step)\./);
          expect(s.deadline.days !== undefined || s.deadline.months !== undefined).toBe(true);
          expect(['min', 'max', 'exact']).toContain(s.deadline.kind);
        }
      });
    });

    it("l'étape d'exécution rappelle la décision de justice exécutée par un commissaire de justice", () => {
      for (const track of ['HABITATION', 'PROFESSIONAL'] as const) {
        const exec = getStepDefinition(version, track, 'VACATING_OR_EVICTION');
        expect(exec?.label).toContain('décision de justice exécutée par un commissaire de justice');
      }
    });
  });

  it('habitation : étapes, délais et phases de la spec (partie F)', () => {
    const codes = stepsOf(CURRENT_PROCEDURE_VERSION, 'HABITATION').map(s => `${s.phase}:${s.code}`);
    expect(codes).toEqual([
      'AMICABLE:REMINDERS',
      'AMICABLE:FORMAL_NOTICE',
      'AMICABLE:PAYMENT_PLAN',
      'PRELIMINARY:OWNER_CONSENT_PROVISION',
      'PRELIMINARY:TERMINATION_REQUEST_LETTER',
      'PRELIMINARY:TRANSMISSION_TO_BAILIFF_OR_LAWYER',
      'JUDICIAL:SUMMONS_INTERIM_JUDGE',
      'JUDICIAL:DECISION',
      'JUDICIAL:GRACE_PERIOD',
      'ENFORCEMENT:COMMAND_TO_VACATE',
      'ENFORCEMENT:VACATING_OR_EVICTION',
      'ENFORCEMENT:LEFT_BELONGINGS',
      'CLOSING:CASE_CLOSING'
    ]);
    const get = (c: string) => getStepDefinition(CURRENT_PROCEDURE_VERSION, 'HABITATION', c)!;
    expect(get('COMMAND_TO_VACATE').deadline).toEqual({ from: 'stepData.servedOn', days: 8, kind: 'min' });
    expect(get('TERMINATION_REQUEST_LETTER').deadline).toMatchObject({ days: 30 });
    expect(get('LEFT_BELONGINGS').deadline).toMatchObject({ months: 2 });
    expect(get('GRACE_PERIOD').optional).toBe(true);
    expect(get('PAYMENT_PLAN').optional).toBe(true);
    expect(get('REMINDERS').legalRef).toBe("Pratique de l'agence (aucun texte)");
  });

  it('professionnel : article 133, créanciers inscrits, choix de la voie', () => {
    const get = (c: string) => getStepDefinition(CURRENT_PROCEDURE_VERSION, 'PROFESSIONAL', c)!;
    expect(get('FORMAL_NOTICE').deadline).toMatchObject({ months: 1, from: 'stepData.receivedOn' });
    expect(get('FORMAL_NOTICE').legalRef).toContain('133');
    expect(get('NOTIFY_REGISTERED_CREDITORS').deadline).toMatchObject({ months: 1, kind: 'min' });
    expect(get('RESOLUTORY_CLAUSE_ROUTE')).toBeDefined();
  });

  it('chaque étape propose des documents de type connu', () => {
    for (const track of TRACKS) {
      for (const s of stepsOf(CURRENT_PROCEDURE_VERSION, track)) {
        expect(Array.isArray(s.documents)).toBe(true);
      }
    }
    expect(getStepDefinition(CURRENT_PROCEDURE_VERSION, 'HABITATION', 'FORMAL_NOTICE')!.documents).toEqual([
      'PAYMENT_FORMAL_NOTICE'
    ]);
  });

  it('la forme exposée porte les trois trames et ne fuit pas les schémas', () => {
    const view = getProcedureReference();
    expect(view.version).toBe(CURRENT_PROCEDURE_VERSION);
    expect(Object.keys(view.tracks).sort()).toEqual([...TRACKS].sort());
    const first = view.tracks.HABITATION[0];
    expect(Object.keys(first).sort()).toEqual(
      ['code', 'deadline', 'label', 'legalRef', 'optional', 'phase', 'requiresOwnerConsent', 'suggestedDocTypes'].sort()
    );
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });

  it('version inconnue : 400 ; code inconnu : undefined', () => {
    expect(() => getProcedureReference('CI-1999-01-01')).toThrow(BadRequestError);
    expect(() => stepsOf('x', 'HABITATION')).toThrow(BadRequestError);
    expect(getStepDefinition(CURRENT_PROCEDURE_VERSION, 'HABITATION', 'NOPE')).toBeUndefined();
  });
});
