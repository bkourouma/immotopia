/**
 * Sérialise une valeur sans ses horodatages, pour y chercher un texte qui ne
 * devrait pas s'y trouver : un code d'activation, une erreur SMTP brute…
 *
 * Un horodatage pris à l'horloge ne porte aucun texte saisi, mais ses
 * millisecondes forment par hasard n'importe quelle suite de trois chiffres
 * (« 2026-12-18T11:49:54.482Z »). Gardé dans la chaîne fouillée, il fait
 * échouer `not.toContain('482')` une fois sur mille sans que le code soit en
 * cause (vu en CI le 2026-12-18).
 *
 * Sont retirées les valeurs qui sont exactement un instant ISO 8601 tel que
 * l'écrit `Date#toJSON` : une `Date` d'une ligne stockée comme la date déjà en
 * chaîne d'une réponse HTTP. `JSON.stringify` appelle `toJSON` avant le
 * `replacer`, qui ne voit donc d'une `Date` que cette chaîne : un seul test
 * couvre les deux cas. Un texte qui contient autre chose qu'un instant est
 * gardé entier, instant compris.
 */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function serializeWithoutTimestamps(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (typeof item === 'string' && ISO_INSTANT.test(item) ? undefined : item));
}
