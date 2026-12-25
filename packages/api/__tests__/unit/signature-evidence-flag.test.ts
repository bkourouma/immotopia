/**
 * Détail d'une demande de signature : `hasEvidenceFile` n'est vrai que si le PDF
 * scellé existe ET que `evidence.pdf` est présent dans le dossier de la demande.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

const root = mkdtempSync(path.join(tmpdir(), 'sig-evidence-'));
const findFirst = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: { signatureRequest: { findFirst } } }));
jest.mock('../../src/lib/files/private-files', () => ({
  ...jest.requireActual('../../src/lib/files/private-files'),
  privateUploadReadRoots: () => [root]
}));
jest.mock('../../src/lib/signature/dto', () => ({ toRequestDto: (row: { id: string }) => ({ id: row.id }) }));
jest.mock('../../src/lib/signature/events', () => ({
  listChainedEvents: jest.fn(async () => []),
  verifyEventChain: () => ({ ok: true })
}));

import { getSignatureRequest } from '../../src/services/signature-service';

afterAll(() => rmSync(root, { recursive: true, force: true }));

function withEvidence(id: string) {
  const folder = path.join(root, 'signatures', 't1', id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'evidence.pdf'), '%PDF-1.7');
}

const row = (id: string, signed = true) => ({
  id,
  signedFileKey: signed ? `/uploads/signatures/t1/${id}/signed.pdf` : null
});

it('vrai si evidence.pdf existe pour la demande', async () => {
  withEvidence('r1');
  findFirst.mockResolvedValueOnce(row('r1'));
  await expect(getSignatureRequest('t1', 'r1')).resolves.toMatchObject({ hasEvidenceFile: true });
});

it('faux si le fichier est absent', async () => {
  findFirst.mockResolvedValueOnce(row('r2'));
  await expect(getSignatureRequest('t1', 'r2')).resolves.toMatchObject({ hasEvidenceFile: false });
});

it('faux tant que le PDF scellé n’existe pas (téléchargement refusé)', async () => {
  withEvidence('r3');
  findFirst.mockResolvedValueOnce(row('r3', false));
  await expect(getSignatureRequest('t1', 'r3')).resolves.toMatchObject({ hasEvidenceFile: false });
});
