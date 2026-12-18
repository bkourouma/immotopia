/**
 * Générateur de documents : correctifs de la recette (balayage 2) — lien des parties au bail (GEN-07),
 * numéro DG sur les DOCX délégués (GEN-06), devise affichée (GEN-03).
 */
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import PizZip from 'pizzip';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));

import { ALL_DEFINITIONS, linkPartiesToLease } from '../../src/services/document-generator/definitions';
import { assertValidDefinitions } from '../../src/services/document-generator/registry';
import { stampGeneratedNumber } from '../../src/services/document-generator/builtin-delegate';
import { displayCurrency } from '../../src/services/document-generator/prefill';
import type { DocumentDefinition } from '../../src/services/document-generator/types';

const base = {
  categoryKey: 'x',
  label: 'x',
  description: 'x',
  keywords: [],
  requiredPermission: 'P',
  formats: ['pdf']
};
const def = (steps: unknown[]) => ({ ...base, key: 'k', source: 'engine', steps }) as unknown as DocumentDefinition;

describe('GEN-07 : parties liées au bail', () => {
  it('le locataire et le bailleur dépendent d’un bail obligatoire placé avant eux', () => {
    const [linked] = linkPartiesToLease([
      def([
        { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
        { kind: 'entity', key: 'tenantClient', entity: 'tenantClient', label: 'Locataire', required: false },
        { kind: 'entity', key: 'owner', entity: 'owner', label: 'Bailleur', required: false }
      ])
    ]);
    const steps = linked.steps as Array<{ key: string; dependsOn?: string }>;
    expect(steps[1].dependsOn).toBe('lease');
    expect(steps[2].dependsOn).toBe('lease');
  });

  it('bail facultatif, ou placé après : rien n’est imposé ; un dependsOn existant est conservé', () => {
    const [optional] = linkPartiesToLease([
      def([
        { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: false },
        { kind: 'entity', key: 'tenantClient', entity: 'tenantClient', label: 'Locataire', required: false }
      ])
    ]);
    expect((optional.steps[1] as { dependsOn?: string }).dependsOn).toBeUndefined();
    const [after] = linkPartiesToLease([
      def([
        { kind: 'entity', key: 'owner', entity: 'owner', label: 'Bailleur', required: false },
        { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true }
      ])
    ]);
    expect((after.steps[0] as { dependsOn?: string }).dependsOn).toBeUndefined();
    const [kept] = linkPartiesToLease([
      def([
        { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
        { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: false },
        {
          kind: 'entity',
          key: 'tenantClient',
          entity: 'tenantClient',
          label: 'Locataire',
          required: false,
          dependsOn: 'property'
        }
      ])
    ]);
    expect((kept.steps[2] as { dependsOn?: string }).dependsOn).toBe('property');
  });

  it('le catalogue réel reste valide et chaque locataire à côté d’un bail obligatoire est lié', () => {
    expect(() => assertValidDefinitions(ALL_DEFINITIONS)).not.toThrow();
    let checked = 0;
    for (const definition of ALL_DEFINITIONS) {
      const steps = definition.steps.filter(step => step.kind === 'entity') as Array<{
        key: string;
        entity: string;
        required: boolean;
        dependsOn?: string;
      }>;
      const lease = steps.find(step => step.entity === 'lease' && step.required);
      if (!lease) continue;
      const index = steps.indexOf(lease);
      for (const step of steps.slice(index + 1)) {
        if (step.entity === 'tenantClient') {
          expect({ key: definition.key, dependsOn: Boolean(step.dependsOn) }).toEqual({
            key: definition.key,
            dependsOn: true
          });
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('GEN-06 : numéro DG sur un DOCX délégué', () => {
  it('imprime le numéro dans une copie et laisse l’original intact', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gd-stamp-'));
    try {
      const zip = new PizZip();
      zip.file(
        'word/document.xml',
        '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Bail</w:t></w:r></w:p></w:body></w:document>'
      );
      const original = path.join(dir, 'original.docx');
      await fs.writeFile(original, zip.generate({ type: 'nodebuffer' }) as Buffer);
      const before = await fs.readFile(original);
      const dest = path.join(dir, 'out', 'DG-2026-0001.docx');
      const stamped = await stampGeneratedNumber(
        {
          title: 'Bail',
          mimeType: 'm',
          filePath: original,
          fileHash: 'h',
          fileSize: 1,
          rentalDocumentId: 'r',
          ownsFile: false
        },
        'DG-2026-0001',
        dest
      );
      expect(stamped.filePath).toBe(dest);
      expect(stamped.ownsFile).toBe(true);
      expect(stamped.rentalDocumentId).toBe('r');
      const xml = new PizZip(await fs.readFile(dest)).file('word/document.xml')?.asText() ?? '';
      expect(xml).toContain('N° DG-2026-0001');
      expect(xml.indexOf('DG-2026-0001')).toBeLessThan(xml.indexOf('Bail'));
      expect((await fs.readFile(original)).equals(before)).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('document inattendu : l’original est renvoyé sans erreur', async () => {
    const file = {
      title: 't',
      mimeType: 'm',
      filePath: path.join(os.tmpdir(), 'absent-gd.docx'),
      fileHash: 'h',
      fileSize: 1,
      ownsFile: false
    };
    const result = await stampGeneratedNumber(file, 'DG-2026-0002', path.join(os.tmpdir(), 'x.docx'));
    expect(result).toBe(file);
  });
});

describe('GEN-03 : devise affichée', () => {
  it('le franc CFA s’écrit FCFA, les autres devises sont conservées', () => {
    expect(displayCurrency('XOF')).toBe('FCFA');
    expect(displayCurrency('f cfa')).toBe('FCFA');
    expect(displayCurrency('GNF')).toBe('GNF');
    expect(displayCurrency(undefined)).toBeUndefined();
  });
});
