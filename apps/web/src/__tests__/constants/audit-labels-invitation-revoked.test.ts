import i18next from 'i18next';
import { afterEach, describe, expect, it } from 'vitest';
import enCatalog from '../../i18n/locales/en/common.json';
import arCatalog from '../../i18n/locales/ar/common.json';
import { AUDIT_ACTION_LABELS_FR, getAuditActionLabelFr } from '../../constants/audit-labels';

/**
 * Révocation d'une invitation : nouvelle action `USER_INVITATION_REVOKED`, et anciennes lignes
 * (`USER_INVITED` + `details.action === 'revoked'`) lues comme des révocations, sans toucher à la base.
 */
afterEach(async () => {
  await i18next.changeLanguage('fr');
});

describe('Libellé de la révocation d’une invitation', () => {
  it('USER_INVITATION_REVOKED a un libellé distinct de sa clé et de l’envoi', () => {
    const label = AUDIT_ACTION_LABELS_FR.USER_INVITATION_REVOKED;
    expect(label).toBeTruthy();
    expect(label).not.toBe('USER_INVITATION_REVOKED');
    expect(label).not.toBe(AUDIT_ACTION_LABELS_FR.USER_INVITED);
    expect(getAuditActionLabelFr('USER_INVITATION_REVOKED')).toBe(label);
  });

  it('une ancienne ligne USER_INVITED révoquée rend le libellé de révocation', () => {
    expect(getAuditActionLabelFr('USER_INVITED', { action: 'revoked' })).toBe(
      AUDIT_ACTION_LABELS_FR.USER_INVITATION_REVOKED
    );
  });

  it.each([
    ['sans détails', undefined],
    ['détails nuls', null],
    ['autre action', { action: 'link_regenerated' }],
    ['détails vides', {}]
  ])('USER_INVITED %s reste le libellé d’envoi', (_nom, details) => {
    expect(getAuditActionLabelFr('USER_INVITED', details)).toBe(AUDIT_ACTION_LABELS_FR.USER_INVITED);
  });

  it('un appel à un seul argument, ou une autre action, ne change pas', () => {
    expect(getAuditActionLabelFr('USER_INVITED')).toBe(AUDIT_ACTION_LABELS_FR.USER_INVITED);
    expect(getAuditActionLabelFr('USER_CREATED', { action: 'revoked' })).toBe(AUDIT_ACTION_LABELS_FR.USER_CREATED);
    expect(getAuditActionLabelFr('INCONNUE')).toBe('INCONNUE');
  });

  // Le setup de test ne charge pas les vrais catalogues : on y injecte ceux du dépôt, pour vérifier
  // que la clé française du libellé y a bien une traduction non vide.
  it.each([
    ['en', enCatalog],
    ['ar', arCatalog]
  ])('est traduit en %s (catalogue du dépôt)', async (lang, catalog) => {
    const fr = AUDIT_ACTION_LABELS_FR.USER_INVITATION_REVOKED;
    const traduit = (catalog as Record<string, string>)[fr];
    expect(traduit).toBeTruthy();
    i18next.addResourceBundle(lang, 'app', catalog, true, true);
    await i18next.changeLanguage(lang);
    expect(AUDIT_ACTION_LABELS_FR.USER_INVITATION_REVOKED).toBe(traduit);
    expect(getAuditActionLabelFr('USER_INVITED', { action: 'revoked' })).toBe(traduit);
    expect(traduit).not.toBe(fr);
  });
});
