/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * resolveTemplate : un modèle dont le fichier .docx manque sur le disque
 * (fiche en base, storage_path d'un autre poste) est sauté, jamais choisi.
 */
type Row = {
  id: string;
  name: string;
  tenant_id: string | null;
  doc_type: string;
  status: string;
  is_default: boolean;
  created_at: number;
  stored_filename: string;
  storage_path: string | null;
};

let rows: Row[] = [];
let readable = new Set<string>();

function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([key, expected]: [string, any]) => {
    if (expected && typeof expected === 'object' && 'notIn' in expected) return !expected.notIn.includes(row[key]);
    return row[key] === expected;
  });
}

jest.mock('../../src/utils/database', () => ({
  prisma: {
    documentTemplate: {
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        const found = rows.filter(r => matches(r, where));
        if (orderBy?.created_at === 'desc') found.sort((a, b) => b.created_at - a.created_at);
        return found[0] ?? null;
      }),
      // L'agence a deja eu des modeles de ce type : le filet de provisionnement ne se declenche pas.
      count: jest.fn(async ({ where }: any) => rows.filter(r => matches(r, where)).length)
    }
  }
}));
jest.mock('../../src/utils/template-file-paths', () => ({
  findReadableTemplatePath: jest.fn(async (template: Row) =>
    readable.has(template.id) ? `/disk/${template.id}` : null
  ),
  getTemplateFileCandidates: jest.fn(() => [])
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));

import { BadRequestError } from '../../src/middleware/error-middleware';
import { getTemplateAvailability, resolveTemplate } from '../../src/services/document-template-service';
import { logger } from '../../src/utils/logger';

const TENANT = 'agence-1';
let seq = 0;
function row(id: string, tenant: string | null, isDefault: boolean, extra: Partial<Row> = {}): Row {
  return {
    id,
    name: `Modèle ${id}`,
    tenant_id: tenant,
    doc_type: 'RENT_RECEIPT',
    status: 'ACTIVE',
    is_default: isDefault,
    created_at: ++seq,
    stored_filename: `${id}.docx`,
    storage_path: `D:\\ImmoTopia-main\\${id}.docx`,
    ...extra
  };
}

beforeEach(() => {
  rows = [];
  readable = new Set();
  jest.clearAllMocks();
});

describe('resolveTemplate : fichier manquant', () => {
  it("saute le défaut de l'agence sans fichier et bascule sur le modèle global", async () => {
    rows = [row('agence-defaut', TENANT, true), row('global-defaut', null, true)];
    readable = new Set(['global-defaut']);

    const found = await resolveTemplate(TENANT, 'RENT_RECEIPT' as any);

    expect(found.id).toBe('global-defaut');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('fichier introuvable'),
      expect.objectContaining({ templateId: 'agence-defaut' })
    );
  });

  it("passe au dernier modèle actif de l'agence quand son défaut est cassé", async () => {
    rows = [row('agence-defaut', TENANT, true), row('agence-autre', TENANT, false), row('global-defaut', null, true)];
    readable = new Set(['agence-autre', 'global-defaut']);

    expect((await resolveTemplate(TENANT, 'RENT_RECEIPT' as any)).id).toBe('agence-autre');
  });

  it("un modèle d'agence valide garde la priorité sur le global", async () => {
    rows = [row('agence-defaut', TENANT, true), row('global-defaut', null, true)];
    readable = new Set(['agence-defaut', 'global-defaut']);

    expect((await resolveTemplate(TENANT, 'RENT_RECEIPT' as any)).id).toBe('agence-defaut');
  });

  it('ignore un templateId demandé dont le fichier manque', async () => {
    rows = [row('demande', TENANT, false), row('global-defaut', null, true)];
    readable = new Set(['global-defaut']);

    expect((await resolveTemplate(TENANT, 'RENT_RECEIPT' as any, 'demande')).id).toBe('global-defaut');
  });

  it('tout manquant : BadRequestError typée, sans chemin disque', async () => {
    rows = [row('agence-defaut', TENANT, true), row('global-defaut', null, true)];

    const error: any = await resolveTemplate(TENANT, 'RENT_RECEIPT' as any).catch(e => e);

    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toContain('Aucun modèle utilisable');
    expect(error.message).not.toMatch(/ImmoTopia|\.docx|\\/);
  });
});

describe('getTemplateAvailability', () => {
  it('indique la source et le nom, sans chemin', async () => {
    rows = [row('global-defaut', null, true)];
    readable = new Set(['global-defaut']);

    const data = await getTemplateAvailability(TENANT, 'RENT_RECEIPT' as any);

    expect(data).toEqual({
      available: true,
      source: 'GLOBAL',
      templateName: 'Modèle global-defaut',
      docType: 'RENT_RECEIPT'
    });
    expect(JSON.stringify(data)).not.toMatch(/storage|stored|disk/);
  });

  it('aucun modèle lisible : available=false', async () => {
    rows = [row('agence-defaut', TENANT, true)];

    expect(await getTemplateAvailability(TENANT, 'RENT_RECEIPT' as any)).toEqual({
      available: false,
      source: null,
      templateName: null,
      docType: 'RENT_RECEIPT'
    });
  });
});
