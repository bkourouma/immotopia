import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `loadLanguage` : les chargeurs des catalogues (`catalog-loaders.ts`) sont
 * importés à la demande, hors du chunk d'entrée. Le comportement reste celui
 * d'avant : catalogues fusionnés dans l'espace `app`, chargement idempotent,
 * repli silencieux sur le français si le chargement échoue.
 */

afterEach(() => {
  vi.doUnmock('../catalog-loaders');
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('loadLanguage', () => {
  it('charge et fusionne les vrais catalogues de la langue demandée', async () => {
    vi.resetModules();
    const { loadLanguage, i18next } = await import('../index');

    await loadLanguage('en');

    expect(i18next.getResource('en', 'app', 'Accueil')).toBe('Home');
    expect(i18next.getResource('en', 'app', 'Déconnexion')).toBe('Sign out');
    // Pas de mélange : l'arabe n'est pas chargé tant qu'il n'est pas demandé.
    expect(i18next.hasResourceBundle('ar', 'app')).toBe(false);
    i18next.removeResourceBundle('en', 'app');
  });

  it('est idempotent : une langue déjà chargée ne relit pas ses catalogues', async () => {
    const loadCatalogs = vi.fn().mockResolvedValue({ Accueil: 'الرئيسية' });
    vi.doMock('../catalog-loaders', () => ({ loadCatalogs }));
    vi.resetModules();
    const { loadLanguage, i18next } = await import('../index');

    await loadLanguage('ar');
    await loadLanguage('ar');

    expect(loadCatalogs).toHaveBeenCalledTimes(1);
    expect(loadCatalogs).toHaveBeenCalledWith('ar');
    expect(i18next.getResource('ar', 'app', 'Accueil')).toBe('الرئيسية');
    i18next.removeResourceBundle('ar', 'app');
  });

  it('le français, langue par défaut, ne charge rien', async () => {
    const loadCatalogs = vi.fn();
    vi.doMock('../catalog-loaders', () => ({ loadCatalogs }));
    vi.resetModules();
    const { loadLanguage } = await import('../index');

    await loadLanguage('fr');

    expect(loadCatalogs).not.toHaveBeenCalled();
  });

  it('un échec de chargement ne rejette pas : la langue retombe sur le français', async () => {
    const loadCatalogs = vi.fn().mockRejectedValue(new Error('réseau coupé'));
    vi.doMock('../catalog-loaders', () => ({ loadCatalogs }));
    vi.resetModules();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { loadLanguage, i18next } = await import('../index');

    await expect(loadLanguage('ar')).resolves.toBeUndefined();

    expect(consoleError).toHaveBeenCalled();
    expect(i18next.getResource('ar', 'app', 'Accueil')).toBeUndefined();
    i18next.removeResourceBundle('ar', 'app');
  });
});
