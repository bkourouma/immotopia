/**
 * Générateur de documents : catalogue de définitions (cohérence, rendu des types `engine`,
 * validation des valeurs). Aucune base : l'identité de l'agence est simulée.
 */
import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import PizZip from 'pizzip';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/lib/documents/document-branding', () => {
  const actual = jest.requireActual('../../src/lib/documents/document-branding');
  return {
    ...actual,
    resolveDocumentBranding: jest.fn(async () => ({
      issuer: {
        kind: 'AGENCY',
        name: 'Agence Étoile',
        legalName: null,
        address: '12 rue de l’Indépendance, Abidjan',
        phone: '+225 01 02 03',
        email: 'contact@etoile.ci',
        rccm: null,
        taxId: null
      },
      issuerLogo: null,
      signature: null,
      stamp: null,
      syndicate: null
    }))
  };
});

import { renderEngineDocument } from '../../src/services/document-generator/engine';
import { SUPPORTED_PREFILL_PATHS } from '../../src/services/document-generator/prefill';
import { assertValidDefinitions } from '../../src/services/document-generator/registry';
import { validateValues } from '../../src/services/document-generator/validation';
import { ALL_DEFINITIONS } from '../../src/services/document-generator/definitions';
import type { DocumentDefinition, EngineDefinition } from '../../src/services/document-generator/types';

const byKey = (key: string): DocumentDefinition => {
  const def = ALL_DEFINITIONS.find(candidate => candidate.key === key);
  if (!def) throw new Error(`Définition absente : ${key}`);
  return def;
};
const engineDef = (key: string): EngineDefinition => {
  const def = byKey(key);
  if (def.source !== 'engine') throw new Error(`${key} n'est pas une définition engine`);
  return def;
};

const SCRATCH = process.env.GENDOC_SCRATCH_DIR;

async function render(def: EngineDefinition, scope: Record<string, unknown>, format: 'pdf' | 'docx') {
  return renderEngineDocument({
    template: def.template,
    scope,
    format,
    tenantId: 't1',
    number: 'DOC-2026-0001',
    date: new Date(Date.UTC(2026, 11, 15))
  });
}

function docxText(buffer: Buffer): string {
  const xml = new PizZip(buffer).file('word/document.xml')?.asText() ?? '';
  return xml.replace(/<[^>]+>/g, '');
}

async function pdfPages(buffer: Buffer): Promise<number> {
  return (await PDFDocument.load(buffer)).getPageCount();
}

describe('catalogue', () => {
  it('toutes les définitions sont valides', () => {
    expect(() => assertValidDefinitions(ALL_DEFINITIONS)).not.toThrow();
  });

  it('chaque prefill utilise un chemin supporté', () => {
    for (const def of ALL_DEFINITIONS) {
      for (const step of def.steps) {
        if (step.kind !== 'form') continue;
        for (const field of step.fields) {
          if (field.prefill !== undefined) {
            expect({ def: def.key, field: field.key, ok: SUPPORTED_PREFILL_PATHS.includes(field.prefill) }).toEqual({
              def: def.key,
              field: field.key,
              ok: true
            });
          }
        }
      }
    }
  });

  it('les 4 définitions builtin pointent une étape bail', () => {
    const builtins = ALL_DEFINITIONS.filter(def => def.source === 'builtin-docx-template');
    const keys = ['lease-habitation', 'lease-commercial', 'rent-receipt', 'rent-statement'];
    expect(builtins.map(def => def.key)).toEqual(expect.arrayContaining(keys));
    for (const key of keys) {
      const def = byKey(key);
      if (def.source !== 'builtin-docx-template') throw new Error('builtin attendu');
      const step = def.steps.find(candidate => candidate.key === def.builtin.leaseStepKey);
      expect(step).toMatchObject({ kind: 'entity', entity: 'lease' });
      expect(def.requiredPermission).toBe('RENTAL_DOCUMENTS_GENERATE');
      expect(def.formats).toEqual(['docx']);
    }
    const statement = byKey('rent-statement');
    if (statement.source !== 'builtin-docx-template') throw new Error('builtin attendu');
    expect(statement.builtin.params).toEqual({ startDate: 'startDate', endDate: 'endDate' });
  });
});

describe('lease-notice-tenant', () => {
  const def = engineDef('lease-notice-tenant');
  const scope = {
    today: '2026-12-15',
    agency: { name: 'Agence Étoile', address: '12 rue de l’Indépendance, Abidjan', city: 'Abidjan' },
    property: { id: 'p1', title: 'Villa Les Palmiers', address: '25 rue des Jardins, Cocody' },
    lease: {
      id: 'l1',
      number: 'BAIL-2025-014',
      currency: 'FCFA',
      securityDepositAmount: 1500000,
      renterName: 'Aminata Koné',
      renterPhone: '+225 07 00 00 00',
      renterEmail: 'aminata@example.com'
    },
    values: {
      noticeDate: '2026-12-15',
      departureDate: '2027-03-15',
      noticePeriod: '3 mois',
      reason: 'Mutation professionnelle',
      forwardingAddress: '8 avenue Houdaille, Plateau'
    }
  };

  it('PDF et DOCX : documents lisibles avec le contenu attendu', async () => {
    const pdf = await render(def, scope, 'pdf');
    expect(pdf.buffer.length).toBeGreaterThan(0);
    expect(pdf.buffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(await pdfPages(pdf.buffer)).toBeGreaterThanOrEqual(1);
    if (SCRATCH) fs.writeFileSync(path.join(SCRATCH, 'lease-notice-tenant.pdf'), pdf.buffer);

    const docx = await render(def, scope, 'docx');
    expect(docx.buffer.length).toBeGreaterThan(0);
    const text = docxText(docx.buffer);
    expect(text).toContain('Aminata Koné');
    expect(text).toContain('15/12/2026');
    expect(text).toContain('15/03/2027');
    expect(text).toMatch(/1[\s\u00a0\u202f]500[\s\u00a0\u202f]000/);
    expect(text).toContain('Mutation professionnelle');
    expect(text).toContain('8 avenue Houdaille');
    expect(text).not.toMatch(/undefined|\[object/);
  });

  it('sans motif, adresse ni dépôt : pas de trou ni de « undefined »', async () => {
    const minimal = {
      ...scope,
      agency: { name: 'Agence Étoile' },
      lease: { id: 'l1', number: 'BAIL-1', renterName: 'Aminata Koné' },
      values: { noticeDate: '2026-12-15', departureDate: '2027-03-15' }
    };
    for (const format of ['pdf', 'docx'] as const) {
      const result = await render(def, minimal, format);
      expect(result.buffer.length).toBeGreaterThan(0);
    }
    const text = docxText((await render(def, minimal, 'docx')).buffer);
    expect(text).not.toMatch(/undefined|\[object/);
    expect(text).not.toContain('Motif du congé');
    expect(text).not.toContain('nouvelle adresse');
    expect(text).toContain('Aminata Koné');
  });

  it('motif « Autre » : le détail saisi est imprimé', async () => {
    const withOther = { ...scope, values: { ...scope.values, reason: 'Autre', reasonDetails: 'Départ à l’étranger' } };
    const text = docxText((await render(def, withOther, 'docx')).buffer);
    expect(text).toContain('Départ à l’étranger');
  });

  it('droits internes : lecture et annulation des types locatifs et de la fiche d’intervention', () => {
    const by = (key: string) => ALL_DEFINITIONS.find(d => d.key === key);
    for (const key of [
      'lease-habitation',
      'lease-commercial',
      'rent-receipt',
      'rent-statement',
      'lease-notice-tenant'
    ]) {
      expect(by(key)).toMatchObject({
        requiredPermission: 'RENTAL_DOCUMENTS_GENERATE',
        viewPermission: 'RENTAL_DOCUMENTS_VIEW',
        voidPermission: 'RENTAL_DOCUMENTS_EDIT'
      });
    }
    expect(by('intervention-sheet')).toMatchObject({
      requiredPermission: 'MAINTENANCE_ADMIN',
      viewPermission: 'MAINTENANCE_ADMIN'
    });
    expect(by('intervention-sheet')?.voidPermission).toBeUndefined();
  });

  it('validateValues : accepte des valeurs valides, refuse un champ requis manquant', () => {
    expect(validateValues(def, scope.values)).toMatchObject({ departureDate: '2027-03-15' });
    expect(() => validateValues(def, { noticeDate: '2026-12-15' })).toThrow(/Date de départ souhaitée/);
    expect(() => validateValues(def, { ...scope.values, reason: 'Inconnu' })).toThrow();
  });
});

describe('intervention-sheet', () => {
  const def = engineDef('intervention-sheet');
  const values = {
    interventionDate: '2026-12-15',
    urgency: 'Urgente',
    category: 'Plomberie',
    problems: ['Fuite d’eau', 'Robinet qui goutte', 'Fuite sous l’évier'],
    description: 'Fuite importante sous l’évier de la cuisine depuis hier soir.',
    estimatedCost: 45000,
    technician: 'Moussa Traoré'
  };
  const scope = {
    today: '2026-12-15',
    agency: { name: 'Agence Étoile' },
    actor: { fullName: 'Fatou Diallo' },
    property: {
      id: 'p1',
      title: 'Villa Les Palmiers',
      reference: 'VIL-001',
      address: '25 rue des Jardins',
      type: 'Villa'
    },
    lease: { id: 'l1', currency: 'FCFA', renterName: 'Aminata Koné', renterPhone: '+225 07 00 00 00' },
    vendor: { id: 'v1', name: 'Plomberie Express', phone: '+225 05 11 22 33', specialty: 'Plomberie' },
    values
  };

  it('PDF et DOCX complets', async () => {
    const pdf = await render(def, scope, 'pdf');
    expect(pdf.buffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(await pdfPages(pdf.buffer)).toBeGreaterThanOrEqual(1);
    if (SCRATCH) fs.writeFileSync(path.join(SCRATCH, 'intervention-sheet.pdf'), pdf.buffer);

    const text = docxText((await render(def, scope, 'docx')).buffer);
    for (const expected of [
      'Aminata Koné',
      'Plomberie Express',
      '15/12/2026',
      'Fuite d’eau, Robinet qui goutte et Fuite sous l’évier',
      'Urgente',
      'Moussa Traoré'
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).toMatch(/45[\s\u00a0\u202f]000/);
    expect(text).not.toMatch(/undefined|\[object/);
  });

  it('sans bail, sans prestataire, sans coût ni problèmes : aucune trace de valeur manquante', async () => {
    const bare = {
      today: '2026-12-15',
      agency: { name: 'Agence Étoile' },
      actor: { fullName: 'Fatou Diallo' },
      property: { id: 'p1', title: 'Villa Les Palmiers', address: '25 rue des Jardins' },
      values: { interventionDate: '2026-12-15', urgency: 'Normale', description: 'Porte d’entrée qui ferme mal.' }
    };
    for (const format of ['pdf', 'docx'] as const) {
      expect((await render(def, bare, format)).buffer.length).toBeGreaterThan(0);
    }
    const text = docxText((await render(def, bare, 'docx')).buffer);
    expect(text).not.toMatch(/undefined|\[object/);
    expect(text).not.toContain('Locataire');
    expect(text).not.toContain('Prestataire');
    expect(text).not.toContain('Coût estimé');
    expect(text).not.toContain('Problèmes constatés');
    expect(text).toContain('Porte d’entrée qui ferme mal.');
  });

  it('validateValues : accepte des valeurs valides, refuse un champ requis manquant', () => {
    expect(validateValues(def, values)).toMatchObject({ urgency: 'Urgente', estimatedCost: 45000 });
    expect(() => validateValues(def, { ...values, description: '' })).toThrow(/Description de l’intervention/);
    expect(() => validateValues(def, { ...values, interventionDate: undefined })).toThrow(/Date de la demande/);
  });
});
