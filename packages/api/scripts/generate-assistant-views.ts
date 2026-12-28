/**
 * SQL des vues lues par l'assistant, à partir du registre de
 * `src/lib/ai/data-layer/` (mode d'emploi : README.md du même dossier).
 *
 *   npm run assistant:views -- provision
 *       réécrit scripts/provision-assistant-reader.sql ; à relancer à chaque vue
 *       ajoutée ou retirée (un test échoue tant que le fichier n'est pas à jour)
 *   npm run assistant:views -- migration <dossier de prisma/migrations>
 *       écrit son migration.sql : vues retirées, changements de tables déjà présents
 *       dans le fichier, vues recréées. Peut être relancé sur le même dossier.
 *   npm run assistant:views -- views [fichier]
 *       écrit le SQL des vues seul (sortie standard sans fichier), à relire ou à essayer
 *
 * Aucune base, aucun réseau. Un registre refusé par le contrôle ne produit rien.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadCheckContext } from '../src/lib/ai/data-layer/check-context';
import { checkRegistry } from '../src/lib/ai/data-layer/check-registry';
import { generateMigrationSql, generateProvisionSql, generateViewsSql } from '../src/lib/ai/data-layer/generate-views';
import { dataRegistry } from '../src/lib/ai/data-layer/registry';

const apiRoot = join(__dirname, '..');
const [mode, output] = process.argv.slice(2);

const problems = checkRegistry(dataRegistry, loadCheckContext(apiRoot));
if (problems.length) {
  console.error(`Registre refusé :\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

if (mode === 'provision') {
  writeFileSync(join(__dirname, 'provision-assistant-reader.sql'), generateProvisionSql(dataRegistry), 'utf8');
} else if (mode === 'views') {
  const sql = generateViewsSql(dataRegistry);
  if (output) writeFileSync(resolve(output), sql, 'utf8');
  else process.stdout.write(sql);
} else if (mode === 'migration' && /^\d{14}_[a-z0-9_]+$/.test(output ?? '')) {
  const folder = join(apiRoot, 'prisma', 'migrations', output);
  const file = join(folder, 'migration.sql');
  mkdirSync(folder, { recursive: true });
  const sql = generateMigrationSql(dataRegistry, existsSync(file) ? readFileSync(file, 'utf8') : '');
  writeFileSync(file, sql, 'utf8');
} else {
  console.error('Usage : npm run assistant:views -- provision | migration <AAAAMMJJhhmmss_nom> | views [fichier]');
  process.exit(1);
}
