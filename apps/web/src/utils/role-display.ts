import { getRoleLabelFr } from '../constants/permissions-labels';

/** Forme minimale d'un profil pour en déduire le nom affiché. */
export interface DisplayableRole {
  key: string;
  name: string;
  description?: string | null;
  isCustom?: boolean;
}

/**
 * Nom affiché d'un profil, partout (contrat §5) : un profil personnalisé garde
 * le nom saisi par l'agence, un profil standard prend son libellé traduit.
 */
export function roleDisplayName(role: DisplayableRole): string {
  return role.isCustom ? role.name : getRoleLabelFr(role.key, role.name).name;
}

/** Description affichée : saisie par l'agence si personnalisé, libellé traduit sinon. */
export function roleDisplayDescription(role: DisplayableRole): string {
  if (role.isCustom) return role.description ?? '';
  return getRoleLabelFr(role.key, role.name, role.description).description;
}
