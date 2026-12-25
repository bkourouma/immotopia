import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const mockPrisma = {
  user: { findFirst: jest.fn(), create: jest.fn() },
  documentTemplate: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  }
};
const mockUpload = jest.fn();
let mockWriteDir = '';

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/services/document-template-service', () => ({
  uploadTemplate: (...args: unknown[]) => mockUpload(...args),
  extractPlaceholders: jest.fn().mockResolvedValue(['A'])
}));
jest.mock('../../src/utils/assets-paths', () => ({
  ...jest.requireActual('../../src/utils/assets-paths'),
  getTemplatesWriteDir: () => mockWriteDir
}));

import {
  DEFAULT_TEMPLATES,
  decideSeedAction,
  ensureTenantDefaultDocumentTemplates,
  MissingSuperAdminError,
  refreshTenantDefaultDocumentTemplates,
  seedDefaultDocumentTemplates
} from '../../src/services/default-document-templates-seeding';

const global = (hash: string) => ({ tenant_id: null, is_default: true, file_hash_sha256: hash });
const insertOnly = { refresh: false, force: false };

describe('decideSeedAction', () => {
  it('cree quand aucun modele global par defaut', () => {
    expect(decideSeedAction(null, 'h', [], insertOnly)).toBe('CREATE');
    expect(decideSeedAction(null, 'h', [], { refresh: true, force: false })).toBe('CREATE');
  });

  it('ignore sans modifier un modele existant par defaut (insert-only)', () => {
    expect(decideSeedAction(global('h'), 'h', [], insertOnly)).toBe('SKIP_EXISTS');
    expect(decideSeedAction(global('ancien'), 'h', ['ancien'], insertOnly)).toBe('SKIP_EXISTS');
    // force sans refresh ne change rien
    expect(decideSeedAction(global('inconnu'), 'h', [], { refresh: false, force: true })).toBe('SKIP_EXISTS');
  });

  it('rafraichit seulement avec refresh', () => {
    const refresh = { refresh: true, force: false };
    expect(decideSeedAction(global('ancien'), 'h', ['ancien'], refresh)).toBe('REFRESH');
    expect(decideSeedAction(global('h'), 'h', [], refresh)).toBe('SKIP_UP_TO_DATE');
    expect(decideSeedAction(global('inconnu'), 'h', [], refresh)).toBe('SKIP_CUSTOM');
    expect(decideSeedAction(global('inconnu'), 'h', [], { refresh: true, force: true })).toBe('REFRESH');
  });
});

describe('seedDefaultDocumentTemplates', () => {
  const log = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockWriteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-seed-'));
  });

  it('echoue sans SUPER_ADMIN, sans creer d utilisateur ni ecrire', async () => {
    mockPrisma.documentTemplate.findFirst.mockResolvedValue(null);
    mockPrisma.user.findFirst.mockResolvedValue(null);

    await expect(seedDefaultDocumentTemplates(insertOnly, log)).rejects.toBeInstanceOf(MissingSuperAdminError);

    expect(mockPrisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { globalRole: 'SUPER_ADMIN' }, select: { id: true } })
    );
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('cree les 4 modeles avec le plus ancien SUPER_ADMIN', async () => {
    mockPrisma.documentTemplate.findFirst.mockResolvedValue(null);
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'admin-1' });
    mockUpload.mockImplementation(async () => ({ id: 'tpl' }));

    const report = await seedDefaultDocumentTemplates(insertOnly, log);

    expect(report.created).toHaveLength(4);
    expect(report.errors).toHaveLength(0);
    expect(mockUpload).toHaveBeenCalledTimes(4);
    expect(mockUpload.mock.calls[0][0]).toBeNull();
    expect(mockUpload.mock.calls[0][5]).toBe('admin-1');
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
  });

  it('ignore tout quand les modeles existent, sans recherche de createur', async () => {
    mockPrisma.documentTemplate.findFirst.mockResolvedValue({
      id: 'x',
      ...global('quelconque')
    });

    const report = await seedDefaultDocumentTemplates(insertOnly, log);

    expect(report.skipped).toHaveLength(4);
    expect(report.created).toHaveLength(0);
    expect(mockPrisma.user.findFirst).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockPrisma.documentTemplate.update).not.toHaveBeenCalled();
  });

  it('signale une erreur d ecriture et continue', async () => {
    mockPrisma.documentTemplate.findFirst.mockResolvedValue(null);
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'admin-1' });
    mockUpload.mockRejectedValueOnce(new Error('disque plein')).mockResolvedValue({ id: 'tpl' });

    const report = await seedDefaultDocumentTemplates(insertOnly, log);

    expect(report.errors).toHaveLength(1);
    expect(report.created).toHaveLength(3);
  });
});

describe('ensureTenantDefaultDocumentTemplates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWriteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-ensure-'));
    mockPrisma.documentTemplate.count.mockResolvedValue(0);
    mockUpload.mockImplementation(async () => ({ id: 'tpl' }));
  });

  it('cree les 4 modeles de l agence, par defaut et actifs, avec le createur fourni', async () => {
    const report = await ensureTenantDefaultDocumentTemplates('t1', { creatorUserId: 'sa-1' });

    expect(report.created).toHaveLength(4);
    expect(mockUpload).toHaveBeenCalledTimes(4);
    expect(mockUpload.mock.calls[0][0]).toBe('t1');
    expect(mockUpload.mock.calls[0][5]).toBe('sa-1');
    expect(mockPrisma.user.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.documentTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tpl', tenant_id: 't1' },
        data: { is_default: true, status: 'ACTIVE' }
      })
    );
    for (const call of mockPrisma.documentTemplate.updateMany.mock.calls) {
      expect(call[0].where.tenant_id).toBe('t1');
    }
  });

  it('retombe sur le plus ancien SUPER_ADMIN sans createur fourni', async () => {
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'admin-1' });
    await ensureTenantDefaultDocumentTemplates('t1');
    expect(mockUpload.mock.calls[0][5]).toBe('admin-1');
  });

  it('saute un type deja present et ne touche a rien pour lui', async () => {
    mockPrisma.documentTemplate.count.mockImplementation(async ({ where }: { where: { doc_type: string } }) =>
      where.doc_type === 'RENT_RECEIPT' ? 1 : 0
    );
    const report = await ensureTenantDefaultDocumentTemplates('t1', { creatorUserId: 'sa-1' });
    expect(report.skipped).toEqual(['RENT_RECEIPT']);
    expect(report.created).toHaveLength(3);
    expect(mockUpload).toHaveBeenCalledTimes(3);
  });

  it('continue quand un type echoue', async () => {
    mockUpload.mockRejectedValueOnce(new Error('disque plein'));
    const report = await ensureTenantDefaultDocumentTemplates('t1', { creatorUserId: 'sa-1' });
    expect(report.errors).toHaveLength(1);
    expect(report.created).toHaveLength(3);
  });

  it('dryRun n ecrit rien', async () => {
    const report = await ensureTenantDefaultDocumentTemplates('t1', { dryRun: true });
    expect(report.created).toHaveLength(4);
    expect(mockUpload).not.toHaveBeenCalled();
  });
});
describe('nom et fichier de la quittance de loyer livrée', () => {
  it('le modèle livré se nomme « Quittance de loyer (Par défaut) » et garde le type RENT_RECEIPT', () => {
    const config = DEFAULT_TEMPLATES.find(item => item.type === 'RENT_RECEIPT');
    expect(config?.name).toBe('Quittance de loyer (Par défaut)');
    expect(config?.previousNames).toEqual(['Reçu de Loyer (Par défaut)']);
    expect(config?.filename).toBe('RENT_RECEIPT.docx');
    expect(config?.legacyFilename).toBe('Reçu_Loyer.docx');
  });

  it('chaque nom livré garde le suffixe « (Par défaut) »', () => {
    for (const config of DEFAULT_TEMPLATES) expect(config.name.endsWith('(Par défaut)')).toBe(true);
  });
});

describe('seedDefaultDocumentTemplates --refresh : modèle global déjà semé', () => {
  const log = jest.fn();
  const refresh = { refresh: true, force: false };
  const shippedReceiptHash = createHash('sha256')
    .update(fs.readFileSync(path.resolve(__dirname, '../../../../assets/modeles_standard/recu_loyer.docx')))
    .digest('hex');

  beforeEach(() => {
    jest.clearAllMocks();
    mockWriteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-seed-refresh-'));
  });

  const mockGlobals = (receipt: { name: string; hash: string }) =>
    mockPrisma.documentTemplate.findFirst.mockImplementation(async ({ where }: { where: { doc_type: string } }) =>
      where.doc_type === 'RENT_RECEIPT'
        ? { id: 'g-receipt', name: receipt.name, tenant_id: null, is_default: true, file_hash_sha256: receipt.hash }
        : { id: 'g-other', name: 'x', tenant_id: null, is_default: true, file_hash_sha256: 'perso' }
    );

  it('ancien fichier livré sous l’ancien nom : fichier remplacé ET nom mis à jour', async () => {
    mockGlobals({
      name: 'Reçu de Loyer (Par défaut)',
      hash: '1d401fe59f160f9897ccaffe3d1860b4621848c762b4fa00e14ecb1d3eff64eb'
    });

    const report = await seedDefaultDocumentTemplates(refresh, log);

    expect(report.refreshed).toEqual(['RENT_RECEIPT']);
    const call = mockPrisma.documentTemplate.update.mock.calls.find(([arg]) => arg.where.id === 'g-receipt');
    expect(call?.[0].data).toEqual(
      expect.objectContaining({
        file_hash_sha256: shippedReceiptHash,
        name: 'Quittance de loyer (Par défaut)',
        version: { increment: 1 }
      })
    );
  });

  it('ancien fichier livré sous un nom personnalisé : fichier remplacé, nom conservé', async () => {
    mockGlobals({ name: 'Mon modèle', hash: '1d401fe59f160f9897ccaffe3d1860b4621848c762b4fa00e14ecb1d3eff64eb' });

    await seedDefaultDocumentTemplates(refresh, log);

    const call = mockPrisma.documentTemplate.update.mock.calls.find(([arg]) => arg.where.id === 'g-receipt');
    expect(call?.[0].data).not.toHaveProperty('name');
  });

  it('modèle global personnalisé (empreinte inconnue) : intact', async () => {
    mockGlobals({ name: 'Reçu de Loyer (Par défaut)', hash: 'perso' });

    const report = await seedDefaultDocumentTemplates(refresh, log);

    expect(report.refreshed).toEqual([]);
    expect(mockPrisma.documentTemplate.update).not.toHaveBeenCalled();
  });

  it('sans --refresh : rien n’est modifié', async () => {
    mockGlobals({
      name: 'Reçu de Loyer (Par défaut)',
      hash: '1d401fe59f160f9897ccaffe3d1860b4621848c762b4fa00e14ecb1d3eff64eb'
    });

    await seedDefaultDocumentTemplates(insertOnly, log);

    expect(mockPrisma.documentTemplate.update).not.toHaveBeenCalled();
  });
});

describe('refreshTenantDefaultDocumentTemplates : copies par défaut des agences', () => {
  const OLD_SHIPPED = '1d401fe59f160f9897ccaffe3d1860b4621848c762b4fa00e14ecb1d3eff64eb';
  const LEGACY_SHIPPED = 'c109f874963385c7a4f703247149e99ca8957d8cf765481d2cf6c72c278ca592';
  const shippedReceiptHash = createHash('sha256')
    .update(fs.readFileSync(path.resolve(__dirname, '../../../../assets/modeles_standard/recu_loyer.docx')))
    .digest('hex');
  const types = ['RENT_RECEIPT'] as const;

  beforeEach(() => {
    jest.clearAllMocks();
    mockWriteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-tenant-refresh-'));
  });

  it('copie intacte sous l’ancien nom : fichier ET nom mis à jour, dans l’agence seulement', async () => {
    mockPrisma.documentTemplate.findMany.mockResolvedValue([
      { id: 'c1', name: 'Reçu de Loyer (Par défaut)', file_hash_sha256: OLD_SHIPPED }
    ]);

    const report = await refreshTenantDefaultDocumentTemplates('t1', { types });

    expect(report.refreshed).toEqual(['RENT_RECEIPT']);
    expect(mockPrisma.documentTemplate.findMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ tenant_id: 't1', doc_type: 'RENT_RECEIPT', status: { not: 'DELETED' } })
    );
    const [arg] = mockPrisma.documentTemplate.update.mock.calls[0];
    expect(arg.where).toEqual({ id: 'c1', tenant_id: 't1' });
    expect(arg.data).toEqual(
      expect.objectContaining({
        name: 'Quittance de loyer (Par défaut)',
        file_hash_sha256: shippedReceiptHash,
        version: { increment: 1 }
      })
    );
    expect(arg.data.storage_path.startsWith(path.join(mockWriteDir, 'tenants', 't1'))).toBe(true);
    expect(fs.existsSync(arg.data.storage_path)).toBe(true);
  });

  it('ancien fichier livré antérieur au modèle standard (Reçu_Loyer.docx) : remplacé aussi', async () => {
    mockPrisma.documentTemplate.findMany.mockResolvedValue([
      { id: 'c1', name: 'Reçu de Loyer (Par défaut)', file_hash_sha256: LEGACY_SHIPPED }
    ]);
    const report = await refreshTenantDefaultDocumentTemplates('t1', { types });
    expect(report.refreshed).toEqual(['RENT_RECEIPT']);
  });

  it('modèle personnalisé (fichier modifié) : ni fichier ni nom, même sous l’ancien nom', async () => {
    mockPrisma.documentTemplate.findMany.mockResolvedValue([
      { id: 'c1', name: 'Reçu de Loyer (Par défaut)', file_hash_sha256: 'fichier-de-l-agence' }
    ]);

    const report = await refreshTenantDefaultDocumentTemplates('t1', { types });

    expect(report.unchanged).toEqual(['RENT_RECEIPT']);
    expect(mockPrisma.documentTemplate.update).not.toHaveBeenCalled();
  });

  it('fichier déjà à jour sous l’ancien nom : nom seul ; déjà tout à jour : rien (idempotent)', async () => {
    mockPrisma.documentTemplate.findMany.mockResolvedValue([
      { id: 'c1', name: 'Reçu de Loyer (Par défaut)', file_hash_sha256: shippedReceiptHash }
    ]);
    const first = await refreshTenantDefaultDocumentTemplates('t1', { types });
    expect(first.renamed).toEqual(['RENT_RECEIPT']);
    expect(mockPrisma.documentTemplate.update.mock.calls[0][0].data).toEqual({
      name: 'Quittance de loyer (Par défaut)'
    });

    mockPrisma.documentTemplate.update.mockClear();
    mockPrisma.documentTemplate.findMany.mockResolvedValue([
      { id: 'c1', name: 'Quittance de loyer (Par défaut)', file_hash_sha256: shippedReceiptHash }
    ]);
    const second = await refreshTenantDefaultDocumentTemplates('t1', { types });
    expect(second.unchanged).toEqual(['RENT_RECEIPT']);
    expect(mockPrisma.documentTemplate.update).not.toHaveBeenCalled();
  });

  it('dryRun : annonce sans écrire ; un type non demandé n’est jamais lu', async () => {
    mockPrisma.documentTemplate.findMany.mockResolvedValue([
      { id: 'c1', name: 'Reçu de Loyer (Par défaut)', file_hash_sha256: OLD_SHIPPED }
    ]);

    const report = await refreshTenantDefaultDocumentTemplates('t1', { types, dryRun: true });

    expect(report.refreshed).toEqual(['RENT_RECEIPT']);
    expect(mockPrisma.documentTemplate.update).not.toHaveBeenCalled();
    expect(mockPrisma.documentTemplate.findMany).toHaveBeenCalledTimes(1);
  });

  it('une erreur de lecture sur un type est signalée sans lever', async () => {
    mockPrisma.documentTemplate.findMany.mockRejectedValue(new Error('base indisponible'));
    const report = await refreshTenantDefaultDocumentTemplates('t1', { types });
    expect(report.errors).toEqual(['RENT_RECEIPT']);
  });
});
