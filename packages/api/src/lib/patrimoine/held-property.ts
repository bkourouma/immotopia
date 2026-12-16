import { Prisma, PropertyStatus } from '@prisma/client';

/**
 * Filtre relationnel d'un bien encore DÉTENU : ni vendu ou archivé (statut du bien),
 * ni cédé ou archivé (statut de son actif de patrimoine). Un bien sans actif (cas
 * normal avant la synchronisation du patrimoine) reste compté.
 *
 * Sert à l'aperçu, à la consolidation d'entité et à l'estimation fiscale d'entité,
 * pour qu'un bien cédé ne gonfle plus la valeur du portefeuille alors que la valeur
 * nette (`/net-worth`) l'exclut déjà.
 */
export const HELD_PROPERTY_FILTER = {
  status: { notIn: [PropertyStatus.SOLD, PropertyStatus.ARCHIVED] },
  OR: [{ asset: { is: null } }, { asset: { is: { status: 'ACTIVE' } } }]
} satisfies Prisma.PropertyWhereInput;
