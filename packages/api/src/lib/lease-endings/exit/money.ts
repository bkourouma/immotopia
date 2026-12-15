/**
 * Argent du dossier de sortie (spec 053, contracts.md §0) : une somme circule
 * en `Money`, chaîne décimale à deux chiffres (« 150000.00 »), jamais en
 * nombre. Tout calcul se fait en centimes entiers pour éviter les écarts
 * des flottants (0,1 + 0,2).
 */
import { BadRequestError } from '../../../middleware/error-middleware';

const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;
const STORED_MONEY_PATTERN = /^-?\d+(\.\d{1,2})?$/;

function parseCents(money: string, pattern: RegExp): number {
  if (typeof money !== 'string' || !pattern.test(money)) {
    throw new BadRequestError('Montant invalide : attendu un nombre décimal à deux chiffres au plus (ex. 150000.00).');
  }
  const negative = money.startsWith('-');
  const [integerPart, fraction = ''] = (negative ? money.slice(1) : money).split('.');
  const cents = Number(integerPart) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) {
    throw new BadRequestError('Montant invalide : valeur trop grande.');
  }
  return negative ? -cents : cents;
}

/** `Money` -> centimes entiers. Refuse tout ce qui n'est pas `^\d+(\.\d{1,2})?$` (400). */
export function moneyToCents(money: string): number {
  return parseCents(money, MONEY_PATTERN);
}

/**
 * Comme `moneyToCents`, mais accepte un signe moins : pour relire un montant
 * déjà calculé et stocké (un solde dû par le locataire est négatif).
 * Ne sert jamais à valider une saisie.
 */
export function storedMoneyToCents(money: string): number {
  return parseCents(money, STORED_MONEY_PATTERN);
}

/** Centimes entiers -> `Money` (« -1500.00 » pour un montant négatif). */
export function centsToMoney(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Montant en centimes invalide : ${String(cents)}`);
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const integerPart = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${negative && abs !== 0 ? '-' : ''}${integerPart}.${fraction}`;
}

/** Nombre (déjà arrondi au centime par le service d'origine) -> `Money`. */
export function numberToMoney(n: number): string {
  if (!Number.isFinite(n)) {
    throw new Error(`Montant invalide : ${String(n)}`);
  }
  // toPrecision écarte le bruit de flottant avant l'arrondi (1.005 * 100 = 100.49999999999999).
  return centsToMoney(Math.round(Number((n * 100).toPrecision(15))));
}
