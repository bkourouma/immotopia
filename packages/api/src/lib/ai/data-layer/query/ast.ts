import { parse, type SelectFromStatement } from 'pgsql-ast-parser';
import { t } from '../../../../i18n';
import { refuse, shown } from './refusal';
import { scan, tooComplex } from './scan';

const MAX_NODES = 2_000;
const MAX_AST_DEPTH = 120;

/**
 * Toute propriété renseignée hors de la liste est refusée : une clause inconnue
 * n'est jamais ignorée en silence.
 */
export function only(node: object, allowed: readonly string[]): void {
  for (const [name, value] of Object.entries(node))
    if (value !== undefined && value !== null && !allowed.includes(name))
      refuse(t('Clause non acceptée dans la requête : {{clause}}.', { clause: shown(name) }));
}

/** Parcours sans récursion : borne le nombre de nœuds et la profondeur de tout ce qui suit. */
function checkSize(root: unknown): void {
  const pending: { node: unknown; depth: number }[] = [{ node: root, depth: 0 }];
  let count = 0;
  for (let item = pending.pop(); item; item = pending.pop()) {
    if (typeof item.node !== 'object' || item.node === null) continue;
    if (++count > MAX_NODES || item.depth > MAX_AST_DEPTH) tooComplex();
    const depth = Array.isArray(item.node) ? item.depth : item.depth + 1;
    for (const child of Object.values(item.node)) pending.push({ node: child, depth });
  }
}

/** Mot fautif, retrouvé dans NOS jetons : le message du parseur n'est jamais repris. */
function wordNear(error: unknown, tokens: readonly string[]): string | undefined {
  const column = /line 1 col (\d+)/.exec(error instanceof Error ? error.message : '')?.[1];
  let start = 1;
  for (const token of column ? tokens : []) {
    start += token.length + 1;
    if (start > Number(column)) return token;
  }
  return undefined;
}

export function parseSelect(source: string): SelectFromStatement {
  const tokens = scan(source);
  let statements: unknown;
  try {
    statements = parse(tokens.join(' '));
  } catch (error) {
    const near = wordNear(error, tokens);
    return near
      ? refuse(t('Syntaxe non reconnue près de « {{near}} ».', { near: shown(near) }))
      : refuse(t('Syntaxe non reconnue : la requête est peut-être incomplète.'));
  }
  checkSize(statements);
  const [statement] = Array.isArray(statements) ? statements : [];
  if (!Array.isArray(statements) || statements.length !== 1 || statement?.type !== 'select')
    return refuse(t('Seule une lecture est possible : la requête doit être un seul SELECT.'));
  return statement as SelectFromStatement;
}
