import * as fs from 'fs/promises';
import * as path from 'path';
import type { DocumentTemplate } from '@prisma/client';
import { getShippedTemplatesDir, getTemplatesWriteDir } from './assets-paths';

type TemplateFileRef = Pick<DocumentTemplate, 'tenant_id' | 'stored_filename' | 'storage_path'>;

/**
 * Emplacements où le fichier .docx d'un modèle peut se trouver, par ordre de
 * priorité : chemin enregistré, dossier d'écriture (volume), modèles livrés.
 * Un chemin enregistré sur un autre poste (« D:\... ») est sauté s'il manque.
 */
export function getTemplateFileCandidates(template: TemplateFileRef): string[] {
  // Nom généré côté serveur ; un nom portant un dossier (« ../ ») ne sort jamais des dossiers de modèles.
  if (!template.stored_filename || path.basename(template.stored_filename) !== template.stored_filename) {
    return template.storage_path ? [template.storage_path] : [];
  }
  const relative = template.tenant_id
    ? path.join('tenants', template.tenant_id, template.stored_filename)
    : path.join('default', template.stored_filename);
  const candidates = [path.join(getTemplatesWriteDir(), relative), path.join(getShippedTemplatesDir(), relative)];
  return template.storage_path ? [template.storage_path, ...candidates] : candidates;
}

/** Premier emplacement lisible du fichier du modèle, ou null s'il n'existe nulle part. */
export async function findReadableTemplatePath(template: TemplateFileRef): Promise<string | null> {
  for (const candidate of getTemplateFileCandidates(template)) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // essayer le suivant
    }
  }
  return null;
}
