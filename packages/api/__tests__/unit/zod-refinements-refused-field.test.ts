/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
/**
 * Migration zod 3 -> zod 4 : balayage dynamique des raffinements d'objet.
 *
 * Sous zod 3, un champ à transformation (`.transform()`, `preprocess`, `pipe`)
 * qui échouait abandonnait l'objet entier : le `.refine()` / `.superRefine()`
 * posé sur l'objet ne tournait pas. Sous zod 4 la transformation est sautée,
 * le champ garde sa valeur BRUTE et le raffinement tourne quand même, ce qui
 * donne (a) une exception (`value.from.getTime is not a function`, donc un 500
 * au lieu d'un 400) ou (b) une anomalie parasite à côté de la vraie. Remède :
 * `{ when: unlessFieldsFailed(...) }` (lib/zod-compat.ts).
 *
 * La lecture du code ne suffit pas (des centaines de raffinements, beaucoup de
 * schémas non exportés). Ce test charge l'application entière en interceptant
 * `Object.defineProperty` : zod 4 pose `_zod` sur chaque instance de schéma par
 * ce moyen (zod/v4/core/core.cjs, `init`), ce qui donne la liste de TOUS les
 * schémas construits, exportés ou non, avec leur ligne de déclaration.
 *
 * Pour chaque objet portant un raffinement : entrée valide construite en
 * parcourant le schéma, puis chaque clé est remplacée tour à tour par un
 * corpus de valeurs hostiles. Assertion ferme : aucune exception. Constat
 * non bloquant : anomalies parasites (affichées).
 */

import '../helpers/app-shims';

const MAX_VALID = 4;

interface Captured {
  target: any;
  error: Error;
}

const captured: Captured[] = [];
let instanceCount = 0;

// Doit tourner AVANT l'import de l'app : c'est à ce moment que les schémas naissent.
const originalDefineProperty = Object.defineProperty;
const originalStackLimit = Error.stackTraceLimit;
Error.stackTraceLimit = 40;
Object.defineProperty = function patchedDefineProperty(target: any, key: PropertyKey, attributes: any) {
  const result = originalDefineProperty.call(Object, target, key, attributes);
  if (key === '_zod') {
    instanceCount += 1;
    // `.stack` n'est lu qu'à la fin (carte de source de Jest) : on garde l'erreur.
    if (attributes?.value?.def?.type === 'object') captured.push({ target, error: new Error('zod-capture') });
  }
  return result;
} as typeof Object.defineProperty;
try {
  require('../../src/app');
} finally {
  Object.defineProperty = originalDefineProperty;
  Error.stackTraceLimit = originalStackLimit;
}

// ---------------------------------------------------------------------------
// Construction d'une entrée valide
// ---------------------------------------------------------------------------

const GUID = '00000000-0000-0000-0000-00000000000a';
const CORPUS: unknown[] = [
  '2026-01-15',
  '2026-02-15',
  '2026-01-15T10:00:00.000Z',
  GUID,
  '5',
  'true',
  'abc',
  'a@b.co',
  'https://exemple.test',
  'Abcdef12!',
  'abc def ghi',
  '+22507070707',
  '12345678',
  '2026-T1',
  '2026',
  'aaaaaaaaaaaaaaaaaaaa',
  1,
  0,
  100,
  10,
  2026,
  true,
  false,
  null,
  new Date('2026-01-15T00:00:00.000Z')
];

const HOSTILE: unknown[] = ['x', '', '   ', '2026-13-45', '2026-02-30', '1,5', -1, 1e21, NaN, null, true, {}, []];

interface Built {
  values: unknown[];
  approx: unknown;
}

function passes(schema: any, value: unknown): boolean {
  try {
    return schema.safeParse(value).success === true;
  } catch {
    return false;
  }
}

function unique(values: unknown[]): unknown[] {
  const seen: unknown[] = [];
  for (const value of values) if (!seen.some(other => Object.is(other, value))) seen.push(value);
  return seen;
}

function accept(schema: any, candidates: unknown[]): unknown[] {
  return unique(candidates)
    .filter(candidate => passes(schema, candidate))
    .slice(0, MAX_VALID);
}

function build(schema: any, depth: number): Built {
  const def = schema?._zod?.def;
  if (!def || depth > 7) return { values: [], approx: undefined };
  switch (def.type) {
    case 'object': {
      const shape: Record<string, any> = def.shape ?? {};
      const keys = Object.keys(shape);
      const parts = keys.map(key => build(shape[key], depth + 1));
      const assemble = (pick: (index: number) => unknown): Record<string, unknown> => {
        const out: Record<string, unknown> = {};
        keys.forEach((key, index) => {
          const value = pick(index);
          if (value !== undefined) out[key] = value;
        });
        return out;
      };
      const first = (index: number) => (parts[index].values.length ? parts[index].values[0] : parts[index].approx);
      const base = assemble(first);
      const candidates: unknown[] = [base];
      parts.forEach((part, index) => {
        part.values.slice(1).forEach(alternative => {
          candidates.push(assemble(i => (i === index ? alternative : first(i))));
        });
      });
      const values: unknown[] = [];
      for (const candidate of candidates) {
        if (passes(schema, candidate)) values.push(candidate);
        if (values.length >= MAX_VALID) break;
      }
      return { values, approx: base };
    }
    case 'array': {
      const element = build(def.element, depth + 1);
      const values = accept(schema, [[], ...element.values.map(value => [value])]);
      return { values, approx: [element.approx].filter(value => value !== undefined) };
    }
    case 'optional': {
      const inner = build(def.innerType, depth + 1);
      return { values: [...inner.values, undefined].slice(0, MAX_VALID), approx: inner.approx };
    }
    case 'nullable': {
      const inner = build(def.innerType, depth + 1);
      return { values: [...inner.values, null].slice(0, MAX_VALID), approx: inner.approx };
    }
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'catch':
    case 'readonly': {
      const inner = build(def.innerType, depth + 1);
      return { values: accept(schema, [...inner.values, undefined]), approx: inner.approx };
    }
    case 'lazy':
      return build(def.getter(), depth + 1);
    case 'union': {
      const parts: Built[] = (def.options as any[]).map(option => build(option, depth + 1));
      const values = accept(
        schema,
        parts.flatMap(part => part.values)
      );
      return { values, approx: parts[0]?.approx };
    }
    case 'literal':
      return { values: accept(schema, def.values), approx: def.values[0] };
    case 'enum': {
      const entries = Object.values(def.entries) as unknown[];
      return { values: accept(schema, entries), approx: entries[0] };
    }
    case 'pipe': {
      const from = build(def.in, depth + 1);
      const to = build(def.out, depth + 1);
      return { values: accept(schema, [...from.values, ...to.values, ...CORPUS]), approx: from.approx ?? to.approx };
    }
    case 'record':
      return { values: accept(schema, [{}]), approx: {} };
    case 'tuple': {
      const items: Built[] = (def.items as any[]).map(item => build(item, depth + 1));
      const tuple = items.map(item => (item.values.length ? item.values[0] : item.approx));
      return { values: accept(schema, [tuple]), approx: tuple };
    }
    case 'intersection': {
      const left = build(def.left, depth + 1);
      const right = build(def.right, depth + 1);
      const merged = {
        ...((left.values[0] ?? left.approx) as object),
        ...((right.values[0] ?? right.approx) as object)
      };
      return { values: accept(schema, [merged]), approx: merged };
    }
    default:
      return { values: accept(schema, CORPUS), approx: 'abc' };
  }
}

/** Le schéma (ou un de ses descendants) porte-t-il une transformation, un pipe ou un preprocess ? */
function hasTransform(schema: any, seen = new Set<any>(), depth = 0): boolean {
  const def = schema?._zod?.def;
  if (!def || seen.has(schema) || depth > 8) return false;
  seen.add(schema);
  if (def.type === 'transform' || def.type === 'pipe') return true;
  const children: any[] = [];
  for (const key of ['innerType', 'in', 'out', 'element', 'left', 'right']) if (def[key]) children.push(def[key]);
  if (Array.isArray(def.options)) children.push(...def.options);
  if (Array.isArray(def.items)) children.push(...def.items);
  if (def.type === 'lazy') children.push(def.getter());
  if (def.type === 'object') children.push(...Object.values(def.shape ?? {}));
  return children.some(child => hasTransform(child, seen, depth + 1));
}

function hasCustomCheck(schema: any): boolean {
  const checks: any[] = schema?._zod?.def?.checks ?? [];
  return checks.some(check => check?._zod?.def?.check === 'custom');
}

function declaration(error: Error): string {
  const lines = String(error.stack ?? '').split('\n');
  for (const line of lines) {
    if (line.includes('node_modules') || line.includes('zod-refinements-refused-field')) continue;
    const match = /([A-Za-z]:[\\/][^()\n]*?|\/[^()\n]*?):(\d+):\d+\)?\s*$/.exec(line);
    if (match) {
      const path = match[1].replace(/\\/g, '/');
      const index = path.indexOf('packages/api/');
      return `${index >= 0 ? path.slice(index + 'packages/api/'.length) : path}:${match[2]}`;
    }
  }
  return '(déclaration inconnue)';
}

function repr(value: unknown): string {
  if (typeof value === 'number') return Object.is(value, NaN) ? 'NaN' : String(value);
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// ---------------------------------------------------------------------------
// Balayage
// ---------------------------------------------------------------------------

interface Finding {
  where: string;
  key: string;
  value: string;
  detail: string;
}

interface Report {
  instances: number;
  objects: number;
  refined: number;
  withValidInput: number;
  withoutValidInput: number;
  parses: number;
  exceptions: Finding[];
  parasites: Finding[];
  withoutInput: string[];
  durationMs: number;
}

function sweep(): Report {
  const startedAt = Date.now();
  const report: Report = {
    instances: instanceCount,
    objects: captured.length,
    refined: 0,
    withValidInput: 0,
    withoutValidInput: 0,
    parses: 0,
    exceptions: [],
    parasites: [],
    withoutInput: [],
    durationMs: 0
  };

  for (const { target, error } of captured) {
    if (!hasCustomCheck(target)) continue;
    report.refined += 1;
    const where = declaration(error);
    const built = build(target, 0);
    const valid = built.values.length > 0;
    if (valid) report.withValidInput += 1;
    else {
      report.withoutValidInput += 1;
      report.withoutInput.push(where);
    }
    const input = (valid ? built.values[0] : built.approx) as Record<string, unknown>;
    if (input === null || typeof input !== 'object') continue;

    const shape: Record<string, any> = target._zod.def.shape ?? {};
    let baseline: Array<{ path: string; message: string }> = [];
    try {
      const result = target.safeParse(input);
      baseline = result.success
        ? []
        : result.error.issues.map((issue: any) => ({ path: issue.path.join('.'), message: issue.message }));
    } catch {
      // l'entrée de base elle-même lève : constaté plus bas, clé par clé
    }

    for (const key of Object.keys(shape)) {
      const transformed = hasTransform(shape[key]);
      for (const hostile of HOSTILE) {
        const candidate = { ...input, [key]: hostile };
        report.parses += 1;
        let result: any;
        try {
          result = target.safeParse(candidate);
        } catch (exception) {
          report.exceptions.push({
            where,
            key,
            value: repr(hostile),
            detail: exception instanceof Error ? exception.message : String(exception)
          });
          continue;
        }
        if (result.success || !transformed) continue;
        const stray = result.error.issues
          .map((issue: any) => ({ path: issue.path.join('.'), root: issue.path[0], message: issue.message }))
          .filter(
            (issue: any) =>
              issue.root !== key && !baseline.some(base => base.path === issue.path && base.message === issue.message)
          );
        if (stray.length > 0) {
          report.parasites.push({
            where,
            key,
            value: repr(hostile),
            detail: stray.map((issue: any) => `${issue.path || '(racine)'} : ${issue.message}`).join(' | ')
          });
        }
      }
    }
  }
  report.durationMs = Date.now() - startedAt;
  return report;
}

let cached: Report | undefined;
function getReport(): Report {
  if (!cached) {
    cached = sweep();
    const lines = [
      '',
      '[balayage zod] instances de schéma capturées : ' + cached.instances,
      '[balayage zod] objets : ' + cached.objects + ', à raffinement : ' + cached.refined,
      '[balayage zod] avec entrée valide : ' + cached.withValidInput + ', sans : ' + cached.withoutValidInput,
      '[balayage zod] safeParse exécutés : ' + cached.parses + ' en ' + cached.durationMs + ' ms',
      '[balayage zod] exceptions : ' + cached.exceptions.length,
      ...cached.exceptions.map(f => `  EXCEPTION ${f.where} clé « ${f.key} » = ${f.value} : ${f.detail}`),
      '[balayage zod] anomalies parasites (constat non bloquant) : ' + cached.parasites.length,
      ...cached.parasites.map(f => `  PARASITE ${f.where} clé « ${f.key} » = ${f.value} -> ${f.detail}`),
      '[balayage zod] sans entrée valide : ' + (cached.withoutInput.join(', ') || '(aucun)')
    ];
    console.log(lines.join('\n'));
  }
  return cached;
}

describe('balayage des raffinements d’objet : un champ refusé ne fait pas lever le raffinement', () => {
  it('aucun safeParse ne lève d’exception', () => {
    const report = getReport();
    const message = report.exceptions.map(f => `${f.where} clé « ${f.key} » = ${f.value} : ${f.detail}`).join('\n');
    expect(message).toBe('');
  });

  it('le balayage atteint vraiment des schémas à raffinement', () => {
    const report = getReport();
    expect(report.refined).toBeGreaterThan(50);
    // Un balayage qui ne trouve presque aucune entrée valide ne balaie rien.
    expect(report.withoutValidInput * 2).toBeLessThanOrEqual(report.refined);
  });
});
