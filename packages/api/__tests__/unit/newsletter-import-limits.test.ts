/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A4-V4 : l'import CSV est borné (lignes, erreurs renvoyées, options multer).
 */
import './../helpers/app-shims';
import fs from 'fs';
import path from 'path';

const subscriberCreate = jest.fn(async () => ({}));
const subscriberFind = jest.fn(async () => null);
jest.mock('../../src/utils/database', () => ({
  prisma: {
    newsletterList: { findFirst: jest.fn(async () => ({ id: 'l1', tenantId: 't1', type: 'MANUAL' })) },
    newsletterSubscriber: { findUnique: () => subscriberFind(), create: () => subscriberCreate() }
  }
}));
jest.mock('../../src/services/email-service', () => ({ emailService: { sendEmail: jest.fn() } }));

import { importFromCsv, IMPORT_MAX_ROWS, IMPORT_MAX_ERRORS } from '../../src/services/newsletter-subscriber.service';
import { BadRequestError } from '../../src/middleware/error-middleware';

const csv = (rows: string[]) => Buffer.from(['email,name', ...rows].join('\n'));

beforeEach(() => {
  subscriberCreate.mockClear();
  subscriberFind.mockClear();
});

describe('importFromCsv - plafonds', () => {
  it('refuse 5001 lignes sans aucune écriture', async () => {
    const rows = Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => `u${i}@x.com,N`);
    await expect(importFromCsv('t1', 'l1', csv(rows))).rejects.toBeInstanceOf(BadRequestError);
    expect(subscriberCreate).not.toHaveBeenCalled();
    expect(subscriberFind).not.toHaveBeenCalled();
  });

  it('accepte exactement 5000 lignes', async () => {
    const rows = Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => `u${i}@x.com,N`);
    const r = await importFromCsv('t1', 'l1', csv(rows));
    expect(r.accepted).toBe(IMPORT_MAX_ROWS);
  });

  it('plafonne la liste errors mais compte toutes les erreurs', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => `invalide${i},N`);
    const r = await importFromCsv('t1', 'l1', csv(rows));
    expect(r.rejected).toBe(1000);
    expect(r.errors).toHaveLength(IMPORT_MAX_ERRORS);
    expect(r.errorCount).toBe(1000);
  });
});

describe("route d'import - options multer", () => {
  it('limite fileSize, files et fields', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../src/routes/newsletter-routes.ts'), 'utf8');
    expect(src).toMatch(/csvUploadLimits\s*=\s*\{[^}]*fileSize:[^}]*files:\s*1[^}]*fields:\s*10/);
    expect(src).toMatch(/limits:\s*csvUploadLimits/);
  });
});
