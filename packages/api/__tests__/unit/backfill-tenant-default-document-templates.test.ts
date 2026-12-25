/**
 * Arguments du rattrapage des modèles par défaut des agences : la mise à jour des
 * copies existantes (`--refresh`) est explicite, limitée aux types nommés, et
 * simulée tant que `--apply` n'est pas donné.
 */
jest.mock('../../src/utils/database', () => ({ prisma: {}, disconnectDatabase: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ flushAuditEvents: jest.fn() }));

import { parseBackfillArgs } from '../../src/scripts/backfill-tenant-default-document-templates';

describe('parseBackfillArgs (modèles par défaut des agences)', () => {
  it('sans option : simulation, création seule, aucune mise à jour de copie existante', () => {
    expect(parseBackfillArgs([])).toEqual({ apply: false, tenantId: undefined, refresh: false, types: [] });
  });

  it('--apply --tenant : comportement historique inchangé', () => {
    expect(parseBackfillArgs(['--apply', '--tenant', 'a1'])).toEqual({
      apply: true,
      tenantId: 'a1',
      refresh: false,
      types: []
    });
  });

  it('--refresh --type RENT_RECEIPT : mise à jour ciblée (type répété sans doublon)', () => {
    expect(parseBackfillArgs(['--refresh', '--type', 'RENT_RECEIPT', '--type', 'RENT_RECEIPT'])).toEqual({
      apply: false,
      tenantId: undefined,
      refresh: true,
      types: ['RENT_RECEIPT']
    });
  });

  it('--refresh sans --type, --type sans --refresh, type inconnu ou manquant : refusés', () => {
    expect(() => parseBackfillArgs(['--refresh'])).toThrow('--refresh exige au moins un --type');
    expect(() => parseBackfillArgs(['--type', 'RENT_RECEIPT'])).toThrow('--type exige --refresh');
    expect(() => parseBackfillArgs(['--refresh', '--type', 'AUTRE'])).toThrow('--type exige un type livré');
    expect(() => parseBackfillArgs(['--refresh', '--type'])).toThrow('--type exige un type livré');
  });

  it('une option inconnue est refusée', () => {
    expect(() => parseBackfillArgs(['--force'])).toThrow('Option inconnue');
  });
});
