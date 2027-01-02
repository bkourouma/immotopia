/**
 * Mesure d'un SMS : encodage et nombre de segments (3GPP TS 23.038).
 *
 * GSM-7 : 160 caractères seul, 153 par segment ensuite ; les caractères de la
 * table d'extension (`€ [ ] { } \ ~ ^ |`) comptent double. Tout autre
 * caractère (chinois, « ŋ », arabe, mais aussi « » ’ …) bascule le message en
 * UCS-2 : 70 unités UTF-16 seul, 67 par segment ensuite. Un caractère ne se
 * coupe pas entre deux segments.
 *
 * Information seulement : aucun quota ni montant n'en dépend (un SMS de
 * signature compte pour un, voir `lib/signature/sms-guard.ts`).
 */

const GSM7_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
);
const GSM7_EXTENSION = new Set('\f^{}\\[~]|€');

export type SmsEncoding = 'GSM-7' | 'UCS-2';

export type SmsMeasure = { encoding: SmsEncoding; segments: number };

export function measureSms(text: string): SmsMeasure {
  const chars = Array.from(text);
  const gsm = chars.every(char => GSM7_BASIC.has(char) || GSM7_EXTENSION.has(char));
  const costs = chars.map(char => (gsm ? (GSM7_EXTENSION.has(char) ? 2 : 1) : char.length));
  const encoding: SmsEncoding = gsm ? 'GSM-7' : 'UCS-2';
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  if (total <= (gsm ? 160 : 70)) return { encoding, segments: 1 };

  const perSegment = gsm ? 153 : 67;
  let segments = 1;
  let used = 0;
  for (const cost of costs) {
    if (used + cost > perSegment) {
      segments += 1;
      used = 0;
    }
    used += cost;
  }
  return { encoding, segments };
}
