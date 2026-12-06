import type * as fontkit from '@pdf-lib/fontkit';
import { logger } from '../../utils/logger';

/**
 * Garde contre les ancres GPOS absentes (`@pdf-lib/fontkit` 1.1.1).
 *
 * OpenType autorise un décalage d'ancre NUL dans `BaseArray`, `LigatureArray` et
 * `Mark2Array` : cela veut dire « cette sous-table ne place pas cette classe de
 * marque sur cette base ». HarfBuzz rend alors `false` pour la sous-table ; les
 * sous-tables suivantes gardent leur chance et ce qu'une table précédente a déjà
 * placé reste en place. Noto Sans Arabic s'en sert volontairement : sa table n° 4
 * place les marques souscrites sous le fā' sans point isolé ou final, puis la table
 * générale n° 5 laisse l'ancre vide pour ces deux bases.
 *
 * Fontkit 1.1.1 (dépendance non maintenue) fait ce test pour l'attache cursive
 * (type 3) mais l'a oublié pour les types 4, 5 et 6 : il lit l'ancre nulle et lève
 * `Cannot read properties of null (reading 'xCoordinate')` sur « فِ », sur une
 * espace suivie d'une voyelle brève, sur « ﷲ » + voyelle, sur les marques coraniques…
 *
 * La garde est posée sur le prototype de `GPOSProcessor`, pas sur une instance :
 * pdf-lib refait sa propre mise en forme sur sa copie fontkit de la police, distincte
 * de celle de `TextFace`, mais les deux copies partagent le même module fontkit.
 *
 * Aucun texte n'est retiré ni modifié : la marque reste dessinée, placée par la
 * table que la police lui destine, ou à sa position par défaut si aucune table ne
 * la place. Les textes qui ne rencontrent pas d'ancre nulle suivent exactement le
 * même chemin qu'avant. Dans les cas 4, 5 et 6 fontkit ne modifie aucun état avant
 * d'appeler `applyAnchor` : lever à l'entrée d'`applyAnchor` et rendre `false` dans
 * `applyLookup` équivaut à « la sous-table ne s'applique pas ».
 *
 * La garde devient inutile le jour où fontkit teste lui-même l'ancre ; le test de
 * caractérisation de `pdf-arabic-missing-anchor.test.ts` le signalera. Une ancre de
 * marque nulle est traitée de même par prudence (jamais vue dans cette police).
 */

type GposProcessor = {
  applyAnchor(markRecord: { markAnchor: unknown }, baseAnchor: unknown, baseGlyphIndex: number): void;
  applyLookup(lookupType: number, table: unknown): boolean;
};
type KitInternals = { GPOS?: unknown; _layoutEngine?: { engine?: { GPOSProcessor?: GposProcessor } } };

/** Marqueur posé sur le prototype : la garde ne s'installe qu'une fois, même si ce module est rechargé. */
const GUARDED = Symbol.for('immotopia.fontkit.gpos-missing-anchor-guard');
/** Signal interne : ancre absente, la sous-table ne s'applique pas. */
const MISSING_ANCHOR = Symbol('ancre GPOS absente');
let warned = false;

function warnOnce(message: string): void {
  if (warned) return;
  warned = true;
  logger.warn(message);
}

export function guardMissingAnchors(kit: fontkit.Font): void {
  const internals = kit as unknown as KitInternals;
  const processor = internals._layoutEngine?.engine?.GPOSProcessor;
  if (!processor) {
    // Police sans GPOS : rien à garder. Si GPOS existe mais que le moteur est introuvable, fontkit a changé.
    if (internals.GPOS) warnOnce('Garde GPOS fontkit non installée : moteur de mise en forme introuvable');
    return;
  }
  const proto = Object.getPrototypeOf(processor) as GposProcessor & { [GUARDED]?: true };
  if (proto[GUARDED]) return;
  const { applyAnchor, applyLookup } = proto;
  if (typeof applyAnchor !== 'function' || typeof applyLookup !== 'function') {
    warnOnce('Garde GPOS fontkit non installée : applyAnchor ou applyLookup introuvable');
    return;
  }
  proto.applyAnchor = function (this: GposProcessor, markRecord, baseAnchor, baseGlyphIndex) {
    if (!baseAnchor || !markRecord.markAnchor) throw MISSING_ANCHOR;
    applyAnchor.call(this, markRecord, baseAnchor, baseGlyphIndex);
  };
  proto.applyLookup = function (this: GposProcessor, lookupType, table) {
    try {
      return applyLookup.call(this, lookupType, table);
    } catch (error) {
      if (error === MISSING_ANCHOR) return false;
      throw error;
    }
  };
  proto[GUARDED] = true;
}
