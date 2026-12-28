import type { t as applicationTranslation } from '../../i18n/t';

type Translate = typeof applicationTranslation;

/**
 * Codes des vues de maintenance (`lib/ai/data-layer/modules/maintenance.ts`) absents des
 * statuts communs, avec les mêmes textes français. Les codes qui peuvent désigner autre
 * chose ailleurs (`LOW`, `AC`, `TENANT`…) ne sont traduits que dans la colonne attendue.
 * Seul l'affichage change : la valeur reste le code.
 */
export function maintenanceCodeLabel(value: string, t: Translate, column = ''): string | null {
  const anywhere: Record<string, () => string> = {
    DECLARED: () => t('Déclaré'),
    ASSIGNED: () => t('Assigné'),
    URGENT: () => t('Urgente'),
    PLUMBING: () => t('Plomberie'),
    ELECTRICITY: () => t('Électricité'),
    ELECTRICAL: () => t('Électricité'),
    AIR_CONDITIONING: () => t('Climatisation'),
    GENERATOR: () => t('Groupe électrogène'),
    ROOF_WATERPROOFING: () => t('Toiture / étanchéité'),
    PAINTING: () => t('Peinture'),
    OTHER: () => t('Autre')
  };
  const scoped: [RegExp, Record<string, () => string>][] = [
    [/priorit/, { LOW: () => t('Basse'), MEDIUM: () => t('Moyenne'), HIGH: () => t('Haute') }],
    [/categor/, { AC: () => t('Climatisation') }],
    [/author_type/, { TENANT: () => t('Locataire'), MANAGER: () => t('Gestionnaire'), SYSTEM: () => t('Système') }]
  ];
  const label = scoped.find(([pattern]) => pattern.test(column))?.[1][value] ?? anywhere[value];
  return label ? label() : null;
}
