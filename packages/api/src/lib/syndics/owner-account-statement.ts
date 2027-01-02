import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { sanitizeForPdf } from '../documents/pdf-text';
import { embedPdfFont } from '../documents/pdf-unicode';
import {
  drawDocumentHeader,
  drawSignatureBlock,
  truncate,
  type DocumentBranding
} from '../documents/document-branding';
import { currentLanguage, t, type Language } from '../../i18n';
import { renderArabicOwnerAccountStatementPdf } from './owner-account-statement-ar';

/**
 * Langues dont les dates, les nombres et les textes fixes suivent la locale.
 * `fr`, `en` et `ar` gardent leur rendu historique.
 */
const LOCALES: Partial<Record<Language, string>> = { es: 'es-ES', zh: 'zh-CN', wo: 'fr-SN' };
const DOCUMENT_LANGUAGES: Partial<Record<Language, string>> = { es: 'es-ES', zh: 'zh-CN', wo: 'wo-SN' };
const DATE_PARTS = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;

/** Langue des textes fixes restés en français en `fr` et `en`. */
const bodyLanguage = (): Language => (LOCALES[currentLanguage()] ? currentLanguage() : 'fr');

export type StatementTransaction = {
  transactionDate: Date;
  type: string;
  label: string;
  debit: number | null;
  credit: number | null;
  balanceAfter: number;
};

export type StatementPayload = {
  syndicateName: string;
  lotNumber: string;
  ownerName: string;
  currency: string;
  openingBalance: number;
  closingBalance: number;
  transactions: StatementTransaction[];
};

function money(value: number, currency: string) {
  const locale = LOCALES[currentLanguage()] ?? 'fr-FR';
  return `${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

/**
 * Le solde d'un compte copropriétaire (et le solde après chaque mouvement)
 * suit la même convention comptable que l'écran web (`SyndicOwnerAccount.tsx`) :
 * un débit (appel de charges, pénalité) l'augmente, un crédit (paiement,
 * remise) le diminue — positif = le copropriétaire doit ce montant, négatif =
 * il a une avance. Les deux écrans étaient déjà cohérents entre eux ; ce
 * n'était que le signe brut, sans mention, qui rendait la lecture ambiguë
 * (constat de recette module 3.4). On affiche donc ici la valeur absolue avec
 * la mention explicite, plutôt que de changer la convention stockée.
 */
// @i18n-keys
const BALANCE_LABELS = { debit: 'Débiteur', credit: 'Créditeur', settled: 'Solde à jour' } as const;

export function describeBalanceForPdf(value: number): { amount: number; label: string } {
  const rounded = Math.round(value * 100) / 100;
  if (rounded > 0) return { amount: rounded, label: BALANCE_LABELS.debit };
  if (rounded < 0) return { amount: Math.abs(rounded), label: BALANCE_LABELS.credit };
  return { amount: 0, label: BALANCE_LABELS.settled };
}

/** Libellé français d'un type de mouvement (le code brut « CHARGE_CALL » n'a pas sa place sur un relevé). */
// @i18n-keys
const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  CHARGE_CALL: 'Appel de charges',
  PAYMENT: 'Paiement',
  PENALTY: 'Pénalité',
  WAIVER: 'Remise',
  ADJUSTMENT: 'Ajustement',
  FUND_TRANSFER: 'Virement'
};

export function movementTypeLabel(type: string): string {
  return MOVEMENT_TYPE_LABELS[type] ?? type;
}

// Déplacé dans lib/documents/pdf-text.ts (lot S1) pour être partagé par
// l'en-tête commun des documents ; réexporté ici pour les appelants existants.
export { sanitizeForPdf } from '../documents/pdf-text';

/**
 * `branding` (lot S1) : identité de l'émetteur — agence mandante de la
 * copropriété, sinon l'agence — dessinée en en-tête et en bloc de signature.
 * Sans elle (appelants anciens, tests), le relevé garde son titre simple.
 */
export async function buildOwnerAccountStatementPdf(
  payload: StatementPayload,
  branding?: DocumentBranding | null
): Promise<Buffer> {
  if (currentLanguage() === 'ar') return renderArabicOwnerAccountStatementPdf(payload, branding);
  const pdfDoc = await PDFDocument.create();
  const documentLanguage = DOCUMENT_LANGUAGES[currentLanguage()];
  if (documentLanguage) pdfDoc.setLanguage(documentLanguage);
  const page = pdfDoc.addPage([595, 842]);
  const { height } = page.getSize();
  const font = await embedPdfFont(pdfDoc, StandardFonts.Helvetica);
  const bold = await embedPdfFont(pdfDoc, StandardFonts.HelveticaBold);
  const language = bodyLanguage();
  const locale = LOCALES[currentLanguage()];

  const draw = (text: string, options: Parameters<typeof page.drawText>[1]) =>
    page.drawText(sanitizeForPdf(text), options);

  const left = 40;
  let y = height - 50;

  if (branding) {
    // L'en-tête porte déjà le nom de la copropriété et ses références.
    y = await drawDocumentHeader(pdfDoc, page, branding, {
      title: t('Relevé de compte du lot', undefined, language)
    });
  } else {
    draw(t('Relevé de compte du lot', undefined, language), {
      x: left,
      y,
      size: 18,
      font: bold,
      color: rgb(0.1, 0.1, 0.1)
    });
    y -= 28;
    draw(`${t('Copropriété', undefined, language)} : ${payload.syndicateName}`, { x: left, y, size: 10, font });
    y -= 16;
  }
  draw(`${t('Lot', undefined, language)} : ${payload.lotNumber}`, { x: left, y, size: 10, font });
  y -= 16;
  draw(`${t('Propriétaire', undefined, language)} : ${payload.ownerName}`, { x: left, y, size: 10, font });
  y -= 24;

  const opening = describeBalanceForPdf(payload.openingBalance);
  const closing = describeBalanceForPdf(payload.closingBalance);

  const openingLine = `${money(opening.amount, payload.currency)} (${t(opening.label, undefined, language)})`;
  draw(`${t('Solde initial', undefined, language)} : ${openingLine}`, {
    x: left,
    y,
    size: 10,
    font: bold
  });
  y -= 16;
  const closingLine = `${money(closing.amount, payload.currency)} (${t(closing.label, undefined, language)})`;
  draw(`${t('Solde final', undefined, language)} : ${closingLine}`, {
    x: left,
    y,
    size: 10,
    font: bold
  });
  y -= 24;

  const drawTableHeader = (target: typeof page, top: number, withLegend: boolean): number => {
    let line = top;
    const put = (text: string, options: Parameters<typeof page.drawText>[1]) =>
      target.drawText(sanitizeForPdf(text), options);
    put(t('Date', undefined, language), { x: left, y: line, size: 9, font: bold });
    put(t('Type', undefined, language), { x: left + 70, y: line, size: 9, font: bold });
    put(t('Libellé', undefined, language), { x: left + 140, y: line, size: 9, font: bold });
    put(t('Débit', undefined, language), { x: left + 330, y: line, size: 9, font: bold });
    put(t('Crédit', undefined, language), { x: left + 410, y: line, size: 9, font: bold });
    put(t('Solde', undefined, language), { x: left + 490, y: line, size: 9, font: bold });
    line -= 11;
    if (withLegend) {
      // Legende plutot qu'une mention repetee sur chaque ligne (la colonne est
      // trop etroite pour "12 345 FCFA (Debiteur)" a 8pt) : le signe du solde
      // courant de chaque mouvement se lit ainsi sans connaitre la convention.
      put(t('(positif = le copropriétaire doit, négatif = il a une avance)', undefined, language), {
        x: left + 140,
        y: line,
        size: 7,
        font,
        color: rgb(0.4, 0.4, 0.4)
      });
      line -= 13;
    }
    return line;
  };

  y = drawTableHeader(page, y, true);

  // Place réservée en bas de page au bloc de signature (cachet + signature).
  const bottomLimit = branding ? 150 : 60;
  // Toutes les lignes sont imprimées : un relevé tronqué à la 30e ligne
  // afficherait un solde final que ses lignes ne permettent pas de retrouver.
  // Une page de suite reprend l'en-tête du tableau.
  let currentPage = page;
  for (const tx of payload.transactions) {
    if (y < bottomLimit) {
      currentPage = pdfDoc.addPage([595, 842]);
      y = drawTableHeader(currentPage, height - 50, false);
    }
    const put = (text: string, options: Parameters<typeof page.drawText>[1]) =>
      currentPage.drawText(sanitizeForPdf(text), options);
    const date = new Date(tx.transactionDate).toLocaleDateString(locale ?? 'fr-FR', locale ? DATE_PARTS : undefined);
    put(date, { x: left, y, size: 8, font });
    put(t(movementTypeLabel(tx.type), undefined, language), { x: left + 70, y, size: 8, font });
    // 38 sinogrammes débordent sur la colonne Débit : coupe à la largeur hors `fr` et `en`.
    const label = tx.label.slice(0, 38);
    put(locale ? truncate(label, font, 8, 184) : label, { x: left + 140, y, size: 8, font });
    put(tx.debit ? money(Number(tx.debit), payload.currency) : '-', { x: left + 330, y, size: 8, font });
    put(tx.credit ? money(Number(tx.credit), payload.currency) : '-', { x: left + 410, y, size: 8, font });
    put(money(Number(tx.balanceAfter), payload.currency), { x: left + 490, y, size: 8, font });
    y -= 12;
  }

  if (branding) {
    await drawSignatureBlock(pdfDoc, currentPage, branding, {
      x: 360,
      y: 125,
      label: t('Pour le syndic', undefined, language)
    });
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
