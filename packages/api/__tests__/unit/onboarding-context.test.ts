/**
 * Assistant de démarrage (spec 051) : contexte d'un calcul (`createOnboardingContext`,
 * mémoïsation `memo`) et petits utilitaires partagés par les parcours.
 */
import {
  atLeastOne,
  createOnboardingContext,
  exists,
  hasFeature,
  hasPack,
  isFilled,
  tenantHref
} from '../../src/lib/onboarding/context';
import type { OnboardingDb } from '../../src/lib/onboarding/types';

const fakeDb = {} as OnboardingDb;

function makeContext(overrides: Partial<{ packs: string[]; features: string[] }> = {}) {
  return createOnboardingContext({
    tenantId: 'tenant-1',
    tenantType: 'AGENCY',
    packs: overrides.packs ?? ['SYNDIC', 'EXT_AG_EN_DIRECT'],
    features: overrides.features ?? ['SYNDIC_LIVE'],
    db: fakeDb
  });
}

describe('createOnboardingContext', () => {
  it('recopie les champs reçus, sans partager les tableaux de l’appelant', () => {
    const packs = ['AGENCE'];
    const features = ['RENTAL'];
    const ctx = createOnboardingContext({ tenantId: 't', tenantType: 'PARTICULIER', packs, features, db: fakeDb });
    expect(ctx).toMatchObject({ tenantId: 't', tenantType: 'PARTICULIER', packs: ['AGENCE'], features: ['RENTAL'] });
    expect(ctx.db).toBe(fakeDb);
    packs.push('SYNDIC');
    features.push('X');
    expect(ctx.packs).toEqual(['AGENCE']);
    expect(ctx.features).toEqual(['RENTAL']);
  });

  it('deux contextes ont chacun leur cache', async () => {
    const load = jest.fn(async () => 1);
    await makeContext().memo('k', load);
    await makeContext().memo('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('memo', () => {
  it('partage la même promesse entre deux appels concurrents et un appel ultérieur', async () => {
    const ctx = makeContext();
    const load = jest.fn(async () => ({ count: 3 }));
    const first = ctx.memo('lots', load);
    const second = ctx.memo('lots', load);
    expect(second).toBe(first);
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(a).toEqual({ count: 3 });
    expect(await ctx.memo('lots', load)).toBe(a);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('des clés différentes déclenchent des chargements distincts', async () => {
    const ctx = makeContext();
    const loadA = jest.fn(async () => 'a');
    const loadB = jest.fn(async () => 'b');
    await expect(Promise.all([ctx.memo('a', loadA), ctx.memo('b', loadB)])).resolves.toEqual(['a', 'b']);
    expect(loadA).toHaveBeenCalledTimes(1);
    expect(loadB).toHaveBeenCalledTimes(1);
  });

  it('un chargement rejeté rejette ses appelants sans toucher les autres clés, puis se relance', async () => {
    const ctx = makeContext();
    const failing = jest.fn(async (): Promise<number> => {
      throw new Error('base indisponible');
    });
    const other = jest.fn(async () => 7);
    const first = ctx.memo('k', failing);
    const concurrent = ctx.memo('k', failing);
    const unrelated = ctx.memo('autre', other);
    await expect(first).rejects.toThrow('base indisponible');
    await expect(concurrent).rejects.toThrow('base indisponible');
    await expect(unrelated).resolves.toBe(7);
    expect(failing).toHaveBeenCalledTimes(1);

    const retry = jest.fn(async () => 42);
    await expect(ctx.memo('k', retry)).resolves.toBe(42);
    expect(retry).toHaveBeenCalledTimes(1);
    await expect(ctx.memo('autre', other)).resolves.toBe(7);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('un chargement qui lève de façon synchrone donne une promesse rejetée', async () => {
    const ctx = makeContext();
    const throwing = (): Promise<number> => {
      throw new Error('synchrone');
    };
    let pending: Promise<number> | undefined;
    expect(() => {
      pending = ctx.memo('sync', throwing);
    }).not.toThrow();
    await expect(pending).rejects.toThrow('synchrone');
    await expect(ctx.memo('sync', async () => 1)).resolves.toBe(1);
  });
});

describe('utilitaires', () => {
  it('tenantHref construit un chemin absolu, avec ou sans « / » initial', () => {
    expect(tenantHref({ tenantId: 'abc' }, '/settings')).toBe('/tenant/abc/settings');
    expect(tenantHref({ tenantId: 'abc' }, 'syndic/coproprietes')).toBe('/tenant/abc/syndic/coproprietes');
  });

  it('tenantHref encode l’identifiant de l’agence', () => {
    expect(tenantHref({ tenantId: 'a/b c' }, '/x')).toBe('/tenant/a%2Fb%20c/x');
  });

  it('exists : vrai pour une ligne, faux pour null ou undefined', async () => {
    await expect(exists(Promise.resolve({ id: '1' }))).resolves.toBe(true);
    await expect(exists(Promise.resolve(0))).resolves.toBe(true);
    await expect(exists(Promise.resolve(null))).resolves.toBe(false);
    await expect(exists(Promise.resolve(undefined))).resolves.toBe(false);
  });

  it('exists propage le rejet de la lecture', async () => {
    await expect(exists(Promise.reject(new Error('lecture')))).rejects.toThrow('lecture');
  });

  it('atLeastOne : vrai à partir de 1', async () => {
    await expect(atLeastOne(Promise.resolve(0))).resolves.toBe(false);
    await expect(atLeastOne(Promise.resolve(1))).resolves.toBe(true);
    await expect(atLeastOne(Promise.resolve(12))).resolves.toBe(true);
  });

  it('isFilled : ni null, ni vide, ni blanc', () => {
    expect(isFilled('ImmoTopia')).toBe(true);
    expect(isFilled(' x ')).toBe(true);
    expect(isFilled('')).toBe(false);
    expect(isFilled('   \t\n')).toBe(false);
    expect(isFilled(null)).toBe(false);
    expect(isFilled(undefined)).toBe(false);
  });

  it('hasPack reconnaît packs et extensions, à la casse près', () => {
    const ctx = makeContext({ packs: ['PROMOTEUR', 'EXT_INVENTAIRE_WHATSAPP'] });
    expect(hasPack(ctx, 'PROMOTEUR')).toBe(true);
    expect(hasPack(ctx, 'EXT_INVENTAIRE_WHATSAPP')).toBe(true);
    expect(hasPack(ctx, 'SYNDIC')).toBe(false);
    expect(hasPack(ctx, 'promoteur')).toBe(false);
  });

  it('hasFeature reconnaît les fonctionnalités ouvertes', () => {
    const ctx = makeContext({ features: ['SYNDIC_LIVE'] });
    expect(hasFeature(ctx, 'SYNDIC_LIVE')).toBe(true);
    expect(hasFeature(ctx, 'STOCK')).toBe(false);
    expect(hasFeature({ features: [] }, 'SYNDIC_LIVE')).toBe(false);
  });
});
