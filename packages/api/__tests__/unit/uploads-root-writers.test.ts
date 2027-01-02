/**
 * Dans l'image Docker, seul le volume `UPLOADS_DIR` est accessible en écriture :
 * un service qui vise `<racine du projet>/uploads` répond 500 (EACCES) en
 * staging et en production alors que tout passe en local. Tout dépôt de
 * fichier passe donc par `getUploadsRoot(env.UPLOADS_DIR)`.
 */
import fs from 'fs';
import path from 'path';

const SRC = path.join(__dirname, '../../src');

/** Seuls fichiers autorisés à nommer le dossier : la définition et la relecture des anciens dépôts. */
const AUTORISES = ['utils/project-root.ts', 'lib/files/private-files.ts', 'lib/syndics/document-files.ts'];

function fichiersSource(dossier: string): string[] {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap(entree => {
    const chemin = path.join(dossier, entree.name);
    if (entree.isDirectory()) return fichiersSource(chemin);
    return entree.name.endsWith('.ts') ? [chemin] : [];
  });
}

describe('racine des fichiers déposés', () => {
  it("aucun service ne compose lui-même '<racine>/uploads'", () => {
    const fautifs = fichiersSource(SRC)
      .filter(chemin => /(?:join|resolve)\([^;]*?['"]uploads['"]/.test(fs.readFileSync(chemin, 'utf8')))
      .map(chemin => path.relative(SRC, chemin).replace(/\\/g, '/'))
      .filter(relatif => !AUTORISES.includes(relatif));
    expect(fautifs).toEqual([]);
  });
});
