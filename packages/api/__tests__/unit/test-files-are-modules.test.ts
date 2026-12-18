/**
 * Garde-fou : tout fichier de test doit être un module TypeScript.
 *
 * Sans `import` ni `export` de premier niveau, un fichier est un script : ses `const` vivent dans la
 * portée globale, et ts-jest refuse (TS2451) deux scripts qui déclarent le même nom dans un même
 * programme, selon la répartition des fichiers entre workers : un échec de CI intermittent.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

const TESTS_DIR = path.resolve(__dirname, '..');

function listTestFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') files.push(...listTestFiles(full));
    } else if (/\.(test|spec)\.tsx?$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function isModule(file: string): boolean {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  return source.statements.some(
    statement =>
      ts.isImportDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement) ||
      ts.isExportDeclaration(statement) ||
      ts.isExportAssignment(statement) ||
      (ts.getCombinedModifierFlags(statement as unknown as ts.Declaration) & ts.ModifierFlags.Export) !== 0
  );
}

describe('fichiers de test', () => {
  it('sont tous des modules (import ou export de premier niveau)', () => {
    const files = listTestFiles(TESTS_DIR);
    expect(files.length).toBeGreaterThan(0);

    const scripts = files
      .filter(file => !isModule(file))
      .map(file => path.relative(TESTS_DIR, file).replace(/\\/g, '/'));

    if (scripts.length > 0) {
      throw new Error(
        `Ces fichiers de test ne sont pas des modules TypeScript (portée globale partagée, erreur TS2451 intermittente en CI) :\n` +
          scripts.map(file => `  - __tests__/${file}`).join('\n') +
          `\nAjouter \`export {};\` après le commentaire d'en-tête de chacun.`
      );
    }
  });
});
