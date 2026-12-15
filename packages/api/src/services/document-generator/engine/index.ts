/**
 * Moteur de rendu du générateur de documents : gabarit structuré + contexte → PDF ou DOCX.
 */

import type { EngineTemplate } from '../types';
import { interpolate } from './interpolate';
import { resolveEngineTemplate } from './resolve-template';
import { renderEnginePdf } from './pdf-renderer';
import { DOCX_MIME_TYPE, renderEngineDocx } from './docx-renderer';

export { getPath, interpolate, evaluateCondition } from './interpolate';
export { resolveEngineTemplate } from './resolve-template';
export type { ResolvedDocument, ResolvedSection, ResolvedBlock } from './resolve-template';
export { renderEnginePdf } from './pdf-renderer';
export { renderEngineDocx } from './docx-renderer';

export interface RenderEngineDocumentArgs {
  template: EngineTemplate;
  scope: Record<string, unknown>;
  format: 'pdf' | 'docx';
  tenantId: string;
  number: string;
  date?: Date;
  titleOverride?: string;
}

export interface RenderedEngineDocument {
  buffer: Buffer;
  mimeType: string;
  extension: 'pdf' | 'docx';
  title: string;
}

export async function renderEngineDocument(args: RenderEngineDocumentArgs): Promise<RenderedEngineDocument> {
  const date = args.date ?? new Date();
  const baseScope = { ...args.scope, number: args.number };
  const title = args.titleOverride?.trim() || interpolate(args.template.title, baseScope).trim() || 'Document';
  const doc = resolveEngineTemplate(args.template, { ...baseScope, title });
  doc.title = title;
  const opts = { tenantId: args.tenantId, number: args.number, date };
  if (args.format === 'docx') {
    return {
      buffer: await renderEngineDocx(doc, opts),
      mimeType: DOCX_MIME_TYPE,
      extension: 'docx',
      title
    };
  }
  return { buffer: await renderEnginePdf(doc, opts), mimeType: 'application/pdf', extension: 'pdf', title };
}
