/**
 * Résolution pure d'un gabarit : conditions appliquées, variables remplacées,
 * sections et blocs vides retirés. Le résultat ne contient plus aucune logique.
 */

import type { EngineBlock, EngineTemplate } from '../types';
import { evaluateCondition, interpolate } from './interpolate';

export type ResolvedBlock =
  | { type: 'paragraph'; text: string; bold?: boolean; align?: 'left' | 'center' | 'right' | 'justify' }
  | { type: 'list'; items: string[]; ordered?: boolean }
  | { type: 'keyValue'; rows: { label: string; value: string }[] }
  | { type: 'table'; columns: string[]; rows: string[][] };

export interface ResolvedSection {
  heading?: string;
  blocks: ResolvedBlock[];
}

export interface ResolvedDocument {
  title: string;
  subtitle?: string;
  sections: ResolvedSection[];
  signatures: { role: string; name: string }[];
  closing?: string;
}

function resolveBlock(block: EngineBlock, scope: Record<string, unknown>): ResolvedBlock | null {
  if (!evaluateCondition(block.showIf, scope)) return null;
  switch (block.type) {
    case 'paragraph': {
      const text = interpolate(block.text, scope).trim();
      if (!text) return null;
      return { type: 'paragraph', text, bold: block.bold, align: block.align };
    }
    case 'list': {
      const items = block.items.map(item => interpolate(item, scope).trim()).filter(Boolean);
      return items.length ? { type: 'list', items, ordered: block.ordered } : null;
    }
    case 'keyValue': {
      const rows = block.rows
        .filter(row => evaluateCondition(row.showIf, scope))
        .map(row => ({ label: interpolate(row.label, scope), value: interpolate(row.value, scope) }));
      return rows.length ? { type: 'keyValue', rows } : null;
    }
    case 'table': {
      if (block.rows.length === 0) return null;
      return {
        type: 'table',
        columns: block.columns.map(column => interpolate(column, scope)),
        rows: block.rows.map(row => row.map(cell => interpolate(cell, scope)))
      };
    }
    default:
      return null;
  }
}

export function resolveEngineTemplate(template: EngineTemplate, scope: Record<string, unknown>): ResolvedDocument {
  const sections: ResolvedSection[] = [];
  for (const section of template.sections) {
    if (!evaluateCondition(section.showIf, scope)) continue;
    const blocks = section.blocks
      .map(block => resolveBlock(block, scope))
      .filter((block): block is ResolvedBlock => block !== null);
    if (blocks.length === 0) continue;
    const heading = section.heading ? interpolate(section.heading, scope).trim() : '';
    sections.push({ ...(heading ? { heading } : {}), blocks });
  }
  const subtitle = template.subtitle ? interpolate(template.subtitle, scope).trim() : '';
  const closing = template.closing ? interpolate(template.closing, scope).trim() : '';
  return {
    title: interpolate(template.title, scope).trim(),
    ...(subtitle ? { subtitle } : {}),
    sections,
    signatures: (template.signatures ?? [])
      .filter(signature => evaluateCondition(signature.showIf, scope))
      .map(signature => ({
        role: interpolate(signature.role, scope),
        name: signature.name ? interpolate(signature.name, scope) : ''
      })),
    ...(closing ? { closing } : {})
  };
}
