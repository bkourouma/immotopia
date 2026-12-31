import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PERSONAL_PERMISSIONS } from '../../patrimoine/personal-permissions';
import type { CheckContext } from './check-registry';

/**
 * Sources du dépôt nécessaires au contrôle. Tests et script seulement : le
 * serveur en service n'a pas ces fichiers et n'en a pas besoin.
 */
export function loadCheckContext(apiRoot: string): CheckContext {
  const schema = readFileSync(join(apiRoot, 'prisma', 'schema.prisma'), 'utf8');
  const dateOnlyFields = new Set<string>();
  for (const [, model, body] of schema.matchAll(/^model (\w+) \{$([\s\S]*?)^\}$/gm))
    for (const [, field] of body.matchAll(/^\s+(\w+)\s+DateTime\??[^\n]*@db\.Date\b/gm))
      dateOnlyFields.add(`${model}.${field}`);

  // Lus comme texte : importer un seed ouvrirait un client de base de données.
  const permissions = new Set<string>(PERSONAL_PERMISSIONS.map(permission => permission.key));
  const seeds = join(apiRoot, 'prisma', 'seeds');
  for (const file of readdirSync(seeds).filter(name => name.endsWith('.ts'))) {
    const source = readFileSync(join(seeds, file), 'utf8');
    for (const [, key] of source.matchAll(/\bkey: '([A-Z][A-Z0-9_]+)',?\s*(?:\n\s*)?description:/g))
      permissions.add(key);
    for (const [, key] of source.matchAll(/_PERMISSION_KEY = '([A-Z][A-Z0-9_]+)'/g)) permissions.add(key);
  }
  return { permissions, dateOnlyFields };
}
