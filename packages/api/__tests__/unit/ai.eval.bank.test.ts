import { EVAL_BANK } from '../../src/lib/ai/eval/bank';
import { EVAL_MODULES, EVAL_QUESTION_TYPES, type EvalQuestion } from '../../src/lib/ai/eval/types';
import { findModel, validateBank } from '../../src/lib/ai/eval/validate';

/** Question minimale valide, à dégrader dans les cas négatifs. */
const base: EvalQuestion = {
  id: 'syn-900',
  module: 'syndic',
  type: 'compte',
  question: 'Question de test',
  permission: 'SYNDIC_VIEW',
  oracle: { kind: 'count', model: 'Syndicate' }
};

const errorsOf = (changes: Partial<EvalQuestion>): string => validateBank([{ ...base, ...changes }]).join('\n');

describe('banque d’évaluation de l’assistant', () => {
  it('ne contient aucune erreur', () => {
    expect(validateBank(EVAL_BANK)).toEqual([]);
  });

  it('compte entre 150 et 200 questions', () => {
    expect(EVAL_BANK.length).toBeGreaterThanOrEqual(150);
    expect(EVAL_BANK.length).toBeLessThanOrEqual(200);
  });

  it.each(EVAL_MODULES)('couvre le module %s avec au moins 15 questions', module => {
    expect(EVAL_BANK.filter(question => question.module === module).length).toBeGreaterThanOrEqual(15);
  });

  it('emploie les six types de question', () => {
    expect(new Set(EVAL_BANK.map(question => question.type))).toEqual(new Set(EVAL_QUESTION_TYPES));
  });

  it('a des identifiants uniques', () => {
    expect(new Set(EVAL_BANK.map(question => question.id)).size).toBe(EVAL_BANK.length);
  });

  it('vérifie au moins 60 % des questions par un oracle', () => {
    const withOracle = EVAL_BANK.filter(question => question.oracle).length;
    expect(withOracle / EVAL_BANK.length).toBeGreaterThanOrEqual(0.6);
  });

  it('donne une devise à chaque montant d’un modèle qui n’en porte pas', () => {
    const missing = EVAL_BANK.filter(({ oracle }) => {
      if (oracle?.kind !== 'sum' || oracle.unit === 'quantity' || oracle.currencyPath) return false;
      return !findModel(oracle.model)?.fields.some(field => field.name === 'currency');
    });
    expect(missing.map(question => question.id)).toEqual([]);
  });

  it('tolère une question en retour sur 10 % des questions au plus', () => {
    const allowed = EVAL_BANK.filter(question => question.counterQuestionAllowed).length;
    expect(allowed / EVAL_BANK.length).toBeLessThanOrEqual(0.1);
  });
});

describe('validateBank détecte les défauts', () => {
  it('accepte la question témoin', () => {
    expect(validateBank([base])).toEqual([]);
  });

  it('un modèle inconnu', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'Inexistant' } })).toContain('modèle inconnu Inexistant');
  });

  it('un champ inconnu', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'Syndicate', where: { couleur: 'bleu' } } })).toContain(
      'champ inconnu Syndicate.couleur'
    );
  });

  it('une valeur d’énumération inconnue', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'Syndicate', where: { status: 'DORMANT' } } })).toContain(
      'valeur DORMANT absente'
    );
  });

  it('un filtre d’agence écrit à la main', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'Syndicate', where: { tenantId: 'x' } } })).toContain(
      "filtre d'agence écrit à la main"
    );
  });

  it('un modèle sans chemin d’agence', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'ChargeCall' } })).toContain('tenantPath obligatoire');
  });

  it('un filtre qui porte sur la relation d’agence', () => {
    expect(
      errorsOf({
        oracle: {
          kind: 'count',
          model: 'User',
          tenantPath: 'memberships.some.tenantId',
          where: { OR: [{ memberships: { some: { status: 'ACTIVE' } } }] }
        }
      })
    ).toContain('déjà traversée par tenantPath');
  });

  it('une relation d’un modèle partagé non liée à l’agence', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'Property', where: { visits: { none: {} } } } })).toContain(
      'Property.visits : filtre non lié'
    );
    expect(
      errorsOf({
        oracle: { kind: 'count', model: 'Property', where: { visits: { none: { tenantId: '$tenantId' } } } }
      })
    ).toBe('');
  });

  it('le jeton d’agence hors d’une relation, et un chemin d’agence sur les biens', () => {
    expect(errorsOf({ oracle: { kind: 'count', model: 'Syndicate', where: { tenantId: '$tenantId' } } })).toContain(
      "filtre d'agence écrit à la main"
    );
    expect(errorsOf({ oracle: { kind: 'count', model: 'Syndicate', where: { name: '$tenantId' } } })).toContain(
      'jeton inconnu $tenantId'
    );
    expect(errorsOf({ oracle: { kind: 'count', model: 'Property', tenantPath: 'tenantId' } })).toContain(
      'tenantPath interdit'
    );
  });

  it('une devise mal désignée, et une quantité avec devise', () => {
    const sum = { kind: 'sum' as const, model: 'SaleMandate', fields: ['askingPrice'] };
    expect(errorsOf({ oracle: { ...sum, currencyPath: 'property.title' } })).toContain("n'est pas une devise");
    expect(errorsOf({ oracle: { ...sum, currencyPath: 'XOF', unit: 'quantity' } })).toContain('quantité avec devise');
  });

  it('un champ sensible', () => {
    expect(
      errorsOf({
        oracle: { kind: 'list', model: 'User', tenantPath: 'memberships.some.tenantId', labels: ['passwordHash'] }
      })
    ).toContain('champ sensible User.passwordHash');
  });

  it('un identifiant en double', () => {
    expect(validateBank([base, { ...base, question: 'Autre question' }]).join('\n')).toContain('identifiant en double');
  });
});
