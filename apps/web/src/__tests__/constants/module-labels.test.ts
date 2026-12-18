import { describe, it, expect } from 'vitest';
import { getModuleKeyLabelFr } from '../../constants/module-labels';

describe('getModuleKeyLabelFr', () => {
  it('traduit les quatre codes de module', () => {
    expect(getModuleKeyLabelFr('MODULE_AGENCY')).toBe('Agence');
    expect(getModuleKeyLabelFr('MODULE_SYNDIC')).toBe('Syndic');
    expect(getModuleKeyLabelFr('MODULE_PROMOTER')).toBe('Promoteur');
    expect(getModuleKeyLabelFr('MODULE_PATRIMOINE')).toBe('Patrimoine');
  });

  it('renvoie la clé telle quelle quand elle est inconnue', () => {
    expect(getModuleKeyLabelFr('MODULE_INCONNU')).toBe('MODULE_INCONNU');
  });
});
