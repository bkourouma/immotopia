import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  formatOnboardingPercent,
  formatOnboardingPoints,
  formatOnboardingStageTotal,
  hideOnboardingCard,
  internalHref,
  isOnboardingCelebration,
  isOnboardingNothingToDo,
  isOnboardingForbidden,
  onboardingHiddenKey,
  onboardingPercentValue,
  onboardingStatusKind,
  readOnboardingHidden,
  showOnboardingCard
} from '../../components/onboarding/onboarding-utils';

/** Les espaces de formatage varient (U+00A0, U+202F) : on les normalise avant de comparer. */
const norm = (value: string) => value.replace(new RegExp('[\u00a0\u202f]', 'g'), ' ');

describe('pourcentage', () => {
  it('arrondit à l’entier inférieur', () => {
    expect(onboardingPercentValue(39.9, false)).toBe(39);
  });

  it('ne montre pas 100 tant que tout n’est pas fait', () => {
    expect(onboardingPercentValue(99.96, false)).toBe(99);
    expect(onboardingPercentValue(100, false)).toBe(99);
  });

  it('montre 100 seulement si terminé', () => {
    expect(onboardingPercentValue(99.96, true)).toBe(100);
  });

  it('ramène NaN et les négatifs à 0', () => {
    expect(onboardingPercentValue(Number.NaN, false)).toBe(0);
    expect(onboardingPercentValue(-5, false)).toBe(0);
  });

  it('formate avec le signe %', () => {
    expect(norm(formatOnboardingPercent(39.9, false))).toBe('39 %');
    expect(norm(formatOnboardingPercent(99.96, true))).toBe('100 %');
  });
});

describe('points et sous-totaux', () => {
  it('formate le poids d’un objectif', () => {
    expect(norm(formatOnboardingPoints(10))).toBe('+10 %');
    expect(norm(formatOnboardingPoints(2.5))).toBe('+2,5 %');
    expect(norm(formatOnboardingPoints(0.25))).toMatch(/^\+0,[23] %$/);
    expect(norm(formatOnboardingPoints(-3))).toBe('+0 %');
  });

  it('formate le sous-total d’une étape', () => {
    expect(norm(formatOnboardingStageTotal(12, 40))).toBe('12 / 40');
    expect(norm(formatOnboardingStageTotal(2.5, 5))).toBe('2,5 / 5');
  });
});

describe('statut et erreurs', () => {
  it('classe les statuts', () => {
    expect(onboardingStatusKind('DONE')).toBe('done');
    expect(onboardingStatusKind('TODO')).toBe('todo');
    expect(onboardingStatusKind('SKIPPED')).toBe('skipped');
    expect(onboardingStatusKind('AUTRE')).toBe('neutral');
    expect(onboardingStatusKind(undefined)).toBe('neutral');
  });

  it('reconnaît un 403', () => {
    expect(isOnboardingForbidden({ response: { status: 403 } })).toBe(true);
    expect(isOnboardingForbidden({ response: { status: 500 } })).toBe(false);
    expect(isOnboardingForbidden(new Error('x'))).toBe(false);
    expect(isOnboardingForbidden(null)).toBe(false);
  });
});

describe('internalHref et félicitations', () => {
  it('ne garde que les chemins internes, paramètres compris', () => {
    expect(internalHref('/tenant/x/finance/stock/parametrage?onglet=lieux')).toBe(
      '/tenant/x/finance/stock/parametrage?onglet=lieux'
    );
    expect(internalHref('//exemple.test/piege')).toBeNull();
    expect(internalHref('https://exemple.test')).toBeNull();
    expect(internalHref('javascript:alert(1)')).toBeNull();
    expect(internalHref(null)).toBeNull();
    expect(internalHref(42)).toBeNull();
  });

  it('félicite seulement si terminé avec au moins un objectif atteint', () => {
    expect(isOnboardingCelebration({ completed: true, doneCount: 3 })).toBe(true);
    expect(isOnboardingCelebration({ completed: true, doneCount: 0 })).toBe(false);
    expect(isOnboardingCelebration({ completed: false, doneCount: 3 })).toBe(false);
    expect(isOnboardingNothingToDo({ completed: true, doneCount: 0 })).toBe(true);
    expect(isOnboardingNothingToDo({ completed: true, doneCount: 3 })).toBe(false);
    expect(isOnboardingNothingToDo({ completed: false, doneCount: 0 })).toBe(false);
  });
});

describe('mémoire « masqué »', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('est visible par défaut', () => {
    expect(readOnboardingHidden('t1', 'u1')).toBe('visible');
  });

  it('a une clé par agence ET par utilisateur', () => {
    expect(onboardingHiddenKey('t1', 'u1')).not.toBe(onboardingHiddenKey('t1', 'u2'));
    expect(onboardingHiddenKey('t1', 'u1')).not.toBe(onboardingHiddenKey('t2', 'u1'));

    hideOnboardingCard('t1', 'u1', false);
    expect(readOnboardingHidden('t1', 'u1')).toBe('hidden');
    expect(readOnboardingHidden('t1', 'u2')).toBe('visible');
    expect(readOnboardingHidden('t2', 'u1')).toBe('visible');
  });

  it('distingue masquée en cours de route et masquée à 100 %', () => {
    hideOnboardingCard('t1', 'u1', true);
    expect(readOnboardingHidden('t1', 'u1')).toBe('hidden-completed');
  });

  it('réaffiche une carte masquée en cours de route', () => {
    hideOnboardingCard('t1', 'u1', false);
    showOnboardingCard('t1', 'u1');
    expect(readOnboardingHidden('t1', 'u1')).toBe('visible');
  });

  it('ne réaffiche pas une carte masquée à 100 %', () => {
    hideOnboardingCard('t1', 'u1', true);
    showOnboardingCard('t1', 'u1');
    expect(readOnboardingHidden('t1', 'u1')).toBe('hidden-completed');
  });

  it('reste visible sans planter si le stockage lève une exception', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refusé');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refusé');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('refusé');
    });

    expect(readOnboardingHidden('t1', 'u1')).toBe('visible');
    expect(() => hideOnboardingCard('t1', 'u1', false)).not.toThrow();
    expect(() => showOnboardingCard('t1', 'u1')).not.toThrow();
  });
});
