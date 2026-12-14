/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Option « profils personnalises d'agence » (CUSTOM_ROLES), sans base :
 * - table des fournisseurs (features.ts) : packs Agence, Syndic, Promoteur et Integre, aucune extension ;
 * - `withOptionFeatures` : ouverte par ces quatre packs seulement ;
 * - `evaluateFeatureAccess` : OPTION_NOT_INCLUDED sans l'option ;
 * - `isTenantOptionAvailable` dans les trois modes d'application des abonnements.
 */

const mockGetEntitlements = jest.fn();
let mockMode: 'off' | 'warn' | 'enforce' = 'enforce';
const loggerWarn = jest.fn();
const loggerError = jest.fn();

jest.mock('../../src/utils/logger', () => ({
  logger: {
    warn: (...a: any[]) => loggerWarn(...a),
    error: (...a: any[]) => loggerError(...a),
    info: jest.fn(),
    debug: jest.fn()
  }
}));
jest.mock('../../src/lib/subscription/enforcement', () => ({ getSubscriptionEnforcement: () => mockMode }));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...a: any[]) => mockGetEntitlements(...a)
}));

import { DEFAULT_CATALOG, PACK, featuresForModules, packModules } from '../../src/lib/subscription';
import { evaluateFeatureAccess } from '../../src/lib/subscription/feature-access';
import { OPTION_PROVIDERS, isOptionFeature, withOptionFeatures } from '../../src/lib/subscription/features';
import { isTenantOptionAvailable } from '../../src/lib/subscription/option-access';

const TENANT = 'tenant-roles-1';

type OptionItem = { code: string; kind: 'PACK' | 'EXTENSION' | 'SETUP' };

const packItem = (code: string): OptionItem => ({ code, kind: 'PACK' });

/** Fonctionnalites d'option d'un pack seul : base issue de ses modules, puis options. */
function featuresOfPack(code: string): string[] {
  const def = DEFAULT_CATALOG.find(d => d.code === code)!;
  const base = featuresForModules(packModules([{ kind: 'PACK', modules: def.modules }]));
  return withOptionFeatures(base, [packItem(code)]);
}

function rights(features: string[], enforcement: 'off' | 'warn' | 'enforce' = mockMode) {
  return { tenantId: TENANT, features, enforcement };
}

beforeEach(() => {
  mockMode = 'enforce';
  mockGetEntitlements.mockReset();
  loggerWarn.mockClear();
  loggerError.mockClear();
});

describe('CUSTOM_ROLES : table des fournisseurs', () => {
  it('requiert CORE, quatre packs, aucune extension', () => {
    expect(OPTION_PROVIDERS.CUSTOM_ROLES).toEqual({
      requires: 'CORE',
      packs: [PACK.AGENCE, PACK.SYNDIC, PACK.PROMOTEUR, PACK.INTEGRE],
      extensions: []
    });
  });

  it("est une fonctionnalite d'option", () => {
    expect(isOptionFeature('CUSTOM_ROLES')).toBe(true);
    expect(isOptionFeature('CORE')).toBe(false);
  });
});

describe('CUSTOM_ROLES : ouverture par les packs', () => {
  it.each([PACK.AGENCE, PACK.SYNDIC, PACK.PROMOTEUR, PACK.INTEGRE])('le pack %s ouvre CUSTOM_ROLES', code => {
    expect(featuresOfPack(code)).toContain('CUSTOM_ROLES');
  });

  it.each([PACK.PATRIMOINE_ESSENTIEL, PACK.PATRIMOINE_PRO, PACK.PARTICULIER_GRATUIT, PACK.PARTICULIER_PLUS])(
    "le pack %s n'ouvre pas CUSTOM_ROLES",
    code => {
      expect(featuresOfPack(code)).not.toContain('CUSTOM_ROLES');
    }
  );

  it("aucune extension du catalogue ne l'ouvre, meme avec un pack qui ne l'inclut pas", () => {
    const base = featuresForModules(['MODULE_PATRIMOINE']);
    const extensions = DEFAULT_CATALOG.filter(d => d.kind === 'EXTENSION').map(d => ({
      code: d.code,
      kind: 'EXTENSION' as const
    }));
    expect(extensions.length).toBeGreaterThan(0);
    expect(withOptionFeatures(base, extensions)).not.toContain('CUSTOM_ROLES');
    expect(withOptionFeatures(base, [packItem(PACK.PATRIMOINE_PRO), ...extensions])).not.toContain('CUSTOM_ROLES');
  });

  it('sans le socle CORE, rien ne s ouvre', () => {
    expect(withOptionFeatures([], [packItem(PACK.AGENCE)])).not.toContain('CUSTOM_ROLES');
  });

  it("CUSTOM_ROLES vient en dernier, dans l'ordre de FEATURES", () => {
    const features = featuresOfPack(PACK.INTEGRE);
    expect(features[features.length - 1]).toBe('CUSTOM_ROLES');
  });
});

describe('CUSTOM_ROLES : evaluateFeatureAccess', () => {
  const view = (features: string[], readOnly = false): any => ({
    tenantId: TENANT,
    enforcement: 'enforce',
    readOnly,
    moduleAccess: { MODULE_AGENCY: 'FULL', MODULE_SYNDIC: 'NONE', MODULE_PROMOTER: 'NONE', MODULE_PATRIMOINE: 'NONE' },
    features
  });

  it('option absente : OPTION_NOT_INCLUDED, presente : permise', () => {
    expect(evaluateFeatureAccess(view(['CORE']), 'CUSTOM_ROLES', true)).toEqual({
      allowed: false,
      code: 'OPTION_NOT_INCLUDED',
      moduleKey: null
    });
    expect(evaluateFeatureAccess(view(['CORE', 'CUSTOM_ROLES']), 'CUSTOM_ROLES', true)).toEqual({ allowed: true });
  });
});

describe('CUSTOM_ROLES : isTenantOptionAvailable', () => {
  it('off : disponible sans lire les droits', async () => {
    mockMode = 'off';
    expect(await isTenantOptionAvailable(TENANT, 'CUSTOM_ROLES')).toBe(true);
    expect(mockGetEntitlements).not.toHaveBeenCalled();
  });

  it('warn : disponible, le refus qui aurait eu lieu est journalise', async () => {
    mockMode = 'warn';
    mockGetEntitlements.mockResolvedValue(rights(['CORE']));
    expect(await isTenantOptionAvailable(TENANT, 'CUSTOM_ROLES')).toBe(true);
    expect(loggerWarn).toHaveBeenCalled();
  });

  it("enforce : vrai avec l'option, faux sans", async () => {
    mockGetEntitlements.mockResolvedValue(rights(['CORE', 'CUSTOM_ROLES']));
    expect(await isTenantOptionAvailable(TENANT, 'CUSTOM_ROLES')).toBe(true);
    mockGetEntitlements.mockResolvedValue(rights(['CORE']));
    expect(await isTenantOptionAvailable(TENANT, 'CUSTOM_ROLES')).toBe(false);
  });

  it('panne du calcul des droits : enforce refuse', async () => {
    mockGetEntitlements.mockRejectedValue(new Error('base indisponible'));
    expect(await isTenantOptionAvailable(TENANT, 'CUSTOM_ROLES')).toBe(false);
    expect(loggerError).toHaveBeenCalled();
  });
});
