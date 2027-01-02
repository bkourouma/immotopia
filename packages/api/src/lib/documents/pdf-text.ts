import { currentLanguage, runInFrench, type Language } from '../../i18n';
import { WINANSI_EXTRA_CHARS, pdfFontFamily, unicodeSafeText } from './pdf-unicode';

const WINANSI_SAFE_PATTERN = new RegExp(`[^\\u0000-\\u00FF${WINANSI_EXTRA_CHARS}]`, 'g');

/**
 * Nettoie un texte avant de le dessiner dans le PDF.
 *
 * La police standard `Helvetica` de pdf-lib encode en WinAnsi. Or
 * `toLocaleString('fr-FR')` (utilisé par `money()` et par le formatage des
 * dates) sépare les groupes de chiffres par une espace fine insécable
 * (U+202F, parfois U+00A0 selon l'environnement Node) : ce caractère est hors
 * de ce jeu et faisait lever `drawText` — « WinAnsi cannot encode U+202F » —
 * dès qu'un montant atteignait quatre chiffres, sur toutes les copropriétés.
 *
 * Les noms, libellés et adresses viennent de saisies libres (l'application
 * est trilingue fr/en/ar) : par prudence, tout autre caractère qui ne serait
 * pas encodable en WinAnsi est remplacé par « ? » plutôt que de faire échouer
 * la génération du relevé. Cette fonction est appliquée à chaque appel de
 * `drawText` de ce fichier via le petit wrapper `draw()` ci-dessous.
 *
 * En `zh` et `wo`, les polices viennent de `embedPdfFont` (`pdf-unicode.ts`) :
 * seul ce que la police Unicode de la langue ne couvre pas devient « ? ». Un
 * générateur qui embarquerait encore Helvetica lui-même lèverait alors sur le
 * premier caractère chinois : il doit passer par `embedPdfFont` ou `fontsOf`.
 */
export function sanitizeForPdf(text: string): string {
  const family = pdfFontFamily();
  if (family !== 'standard') return unicodeSafeText(text, family);
  // Caract\u00E8res de contr\u00F4le (retour \u00E0 la ligne d'une adresse saisie sur deux
  // lignes, tabulation\u2026) : `drawText` ne sait pas les encoder et levait.
  return text
    .replace(CONTROL_CHARS, ' ')
    .replace(UNICODE_SPACES, ' ')
    .replace(ZERO_WIDTH, '')
    .replace(WINANSI_SAFE_PATTERN, '?');
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;

// Espaces Unicode hors WinAnsi (insécables, typographiques, idéographique).
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
// Largeur nulle : rien à dessiner.
const ZERO_WIDTH = /[\u200B\uFEFF]/g;

/**
 * Vrai si le texte contient un caractère que la police standard (WinAnsi) ne sait
 * pas écrire (arabe, autres écritures) : le document doit alors embarquer une police Unicode.
 */
export function hasNonWinAnsi(text: string): boolean {
  return WINANSI_CHECK.test(text);
}

const WINANSI_CHECK = new RegExp(`[^\\u0000-\\u00FF${WINANSI_EXTRA_CHARS}\\u202F]`);

/**
 * Langue des libellés fixes d'un PDF : celle de la requête. Chaque générateur
 * arabe embarque sa police Unicode et compose ses textes bidirectionnels ; le
 * chinois et le wolof passent par les polices de `pdf-unicode.ts`. Les
 * originaux juridiquement français sont rendus sous `runInFrench` ou
 * `runOfficialDocument` par leur service.
 */
export function pdfLanguage(): Language {
  return currentLanguage();
}

const FRENCH_ONLY_OFFICIAL: ReadonlySet<Language> = new Set(['es', 'zh', 'wo']);
const FRENCH_ONLY_CONSENT: ReadonlySet<Language> = new Set(['wo']);

/**
 * Pièce officielle (bail, mandat, compromis, quittance, PV d'assemblée,
 * convocation, avis d'appel, facture de la plateforme) : aucune traduction
 * validée n'existe en `es`, `zh` et `wo`, elle sort donc en français. Relevés,
 * bons et états des lieux suivent la langue choisie. `fr`,
 * `en` et `ar` gardent leur comportement. À placer autour de TOUTE la
 * génération (textes, polices et dessin) : la langue décide aussi de la police.
 */
export function runOfficialDocument<T>(callback: () => T): T {
  return FRENCH_ONLY_OFFICIAL.has(currentLanguage()) ? runInFrench(callback) : callback();
}

/**
 * Texte par lequel une personne s'engage (autorisation de prélèvement,
 * consentement à la signature) : en français pour `wo`, sinon dans la langue de
 * la requête. Même règle d'emploi que `runOfficialDocument`.
 */
export function runConsentDocument<T>(callback: () => T): T {
  return FRENCH_ONLY_CONSENT.has(currentLanguage()) ? runInFrench(callback) : callback();
}
