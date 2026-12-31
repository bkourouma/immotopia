import { describe, expect, it } from 'vitest';
import { knownEnumLabel } from '../../components/copilot/copilot-labels';
import { t } from '../../i18n/t';

const label = (value: string, column?: string) => knownEnumLabel(value, t, column);

describe('codes de maintenance dans les tableaux de l’assistant', () => {
  it.each([
    ['status', 'DECLARED', 'Déclaré'],
    ['status', 'ASSIGNED', 'Assigné'],
    ['status', 'IN_PROGRESS', 'En cours'],
    ['status', 'RESOLVED', 'Résolu'],
    ['status', 'CANCELED', 'Annulé'],
    ['category', 'PLUMBING', 'Plomberie'],
    ['category', 'ELECTRICITY', 'Électricité'],
    ['category', 'ELECTRICAL', 'Électricité'],
    ['category', 'AC', 'Climatisation'],
    ['category', 'AIR_CONDITIONING', 'Climatisation'],
    ['category', 'GENERATOR', 'Groupe électrogène'],
    ['category', 'ROOF_WATERPROOFING', 'Toiture / étanchéité'],
    ['category', 'PAINTING', 'Peinture'],
    ['category', 'OTHER', 'Autre'],
    ['priority', 'LOW', 'Basse'],
    ['priority', 'MEDIUM', 'Moyenne'],
    ['priority', 'HIGH', 'Haute'],
    ['priority', 'URGENT', 'Urgente'],
    ['author_type', 'TENANT', 'Locataire'],
    ['author_type', 'MANAGER', 'Gestionnaire'],
    ['author_type', 'SYSTEM', 'Système']
  ])('%s %s se lit « %s »', (column, value, expected) => {
    expect(label(value, column)).toBe(expected);
  });

  it('ne traduit pas un code ambigu hors de sa colonne', () => {
    for (const value of ['LOW', 'AC', 'TENANT', 'SYSTEM']) expect(label(value, 'reference')).toBeNull();
    expect(label('LOW')).toBeNull();
  });
});
