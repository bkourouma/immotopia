/**
 * Règles de chemin de la passerelle IA : fonctions PURES (aucune dépendance), partagées
 * par le générateur de catalogue (`catalog-builder.ts`), les outils (`call_read`,
 * `plan_write`) et l'exécution confirmée (`actions/execute-capability.ts`), qui
 * revérifie à l'exécution ce que le catalogue a déjà exclu (défense en profondeur).
 */

/**
 * Écriture destructrice déguisée en POST (ou autre méthode) : dernier segment du chemin qui
 * COMMENCE par le verbe, seul ou suivi de mots liés par `-` ou `_` (`/delete`, `/remove-photo`,
 * `/delete-all`, `/purge_cache`). Un segment qui contient le verbe sans commencer par lui
 * (`/auto-remove`) n'est pas visé ; un paramètre `:id` en dernière position non plus.
 */
const DESTRUCTIVE_SUFFIX = /\/(delete|remove|destroy|purge)(?:[-_][A-Za-z0-9]+)*$/i;

/**
 * Chemin évoquant un secret, un jeton ou un identifiant de connexion. Testé par
 * segment : « cash-sessions » (caisse, donnée métier) n'est PAS une session de
 * connexion, seul le segment `session(s)` seul l'est.
 */
// `direct-debit` (spec 042) : mandats de prélèvement ; l'autorisation PDF porte l'IBAN complet.
const SENSITIVE_SEGMENT =
  /(secret|token|credential|password|passwd|api-?key|webhook|jwt|invitation|payment-gateway|payment-link|secure-link|private-key|otp|direct-debit|prelevement)/i;
// Spec 047 : `numeros-reception` désigne les numéros mobile money qui REÇOIVENT l'argent d'une copropriété
// (changer l'un détourne les paiements) et `preuve` la capture privée d'un paiement déclaré : jamais
// proposés à l'assistant comme actions ou lectures ordinaires.
const SENSITIVE_EXACT_SEGMENTS = new Set([
  'session',
  'sessions',
  'login',
  'sso',
  'oauth',
  'numeros-reception',
  'preuve',
  // `receiving-accounts` : comptes de réception (pendant anglais de `numeros-reception`, côté agence et
  // copropriété) ; en changer un détourne les paiements, comme pour les numéros de réception.
  'receiving-accounts',
  // Locatif (contrat 049) : numéros qui reçoivent les loyers, compte d'encaissement et reversements,
  // réglages du paiement déclaré et relances (envois aux locataires). La capture d'un paiement déclaré
  // est le segment `proof` d'une `payment-declarations/:id/proof`.
  'receiving-numbers',
  'collection-account',
  'payouts',
  'declared-payment',
  'payment-reminders'
]);

/**
 * Suites de segments sensibles (lot 041, inventaire par WhatsApp) :
 * - `whatsapp/registrations` : inscriptions des chefs de chantier, avec leur numéro et, à la
 *   création ou à la régénération, le code d'activation en clair ;
 * - `whatsapp/sessions` : sessions et conversations du bot, avec le numéro et les messages du
 *   chef de chantier. Le mot générique `sessions` (`SENSITIVE_EXACT_SEGMENTS`) les couvre
 *   déjà ; la paire les garde sensibles s'il quitte un jour cette liste.
 * - `visio/jeton` et `visio/participants` (spec 045) : délivrance d'un jeton de salle, parole donnée ou
 *   retirée, exclusion d'un participant ; `visio/enregistrement` (démarrer, arrêter) et le fichier d'un
 *   enregistrement (`enregistrements/:id/...`, flux vidéo de l'assemblée). Jamais proposés à l'assistant
 *   comme actions ordinaires.
 * - `paiement-en-ligne/configuration` (copropriété) : identifiant marchand et clé API du compte PaySecureHub,
 *   pendant français de `payment-gateway` : SECURITY.md §12 interdit la passerelle de paiement à l'assistant,
 *   en lecture comme en écriture ; le couple couvre aussi `configuration/test`.
 * - `paiements-declares/reglages` : réglages du paiement déclaré d'une copropriété (comptes et consignes de
 *   paiement présentés aux copropriétaires), pendant de `declared-payment` côté locatif.
 * - `paiement-en-ligne/reversements` : reversements du compte marchand vers la copropriété, pendant de
 *   `payouts` côté locatif.
 * - `paiement-en-ligne/solde` : interroge le fournisseur de paiement avec la clé de la copropriété ; même
 *   doctrine que la configuration (SECURITY.md §12, rien de la passerelle de paiement pour l'assistant).
 * - `contacts-search/export` : export CSV de contacts (e-mails et téléphones en masse) ; minimisation des
 *   données personnelles envoyées au fournisseur du modèle.
 * - `visio/discussion` (spec 046) : messages saisis par des copropriétaires (risque d'injection d'instructions
 *   pour l'assistant qui les lirait) ; et l'assistant n'écrit jamais dans une salle en direct.
 */
const SENSITIVE_SEGMENT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['whatsapp', 'registrations'],
  ['whatsapp', 'sessions'],
  ['visio', 'jeton'],
  ['visio', 'participants'],
  ['visio', 'media'],
  ['visio', 'discussion'],
  ['visio', 'enregistrement'],
  ['enregistrements', ':recordingid'],
  ['paiement-en-ligne', 'configuration'],
  ['paiements-declares', 'reglages'],
  ['paiement-en-ligne', 'reversements'],
  ['paiement-en-ligne', 'solde'],
  ['contacts-search', 'export']
];

/**
 * Profils d'utilisateurs de l'agence : `/api/tenants/:tenantId/roles` et tout son sous-arbre (liste, droits
 * attribuables, capacités, détail, création, modification). Composer les droits d'un profil est une gestion
 * d'accès : une consigne injectée ne doit jamais pouvoir l'élever, en lecture comme en écriture. Règle dédiée
 * et non `SENSITIVE_EXACT_SEGMENTS` : l'égalité du segment `roles` toucherait aussi
 * `/crm/contacts/:contactId/roles` (rôles d'un contact), qui reste ordinaire.
 */
function isTenantRolesPath(segments: readonly string[]): boolean {
  return (
    segments[1] === 'api' &&
    segments[2] === 'tenants' &&
    Boolean(segments[3]?.startsWith(':')) &&
    segments[4] === 'roles'
  );
}

export function isSensitivePath(path: string): boolean {
  const segments = path.split('/').map(segment => segment.toLowerCase());
  if (isTenantRolesPath(segments)) return true;
  // Locatif : la capture privée d'un paiement déclaré (`…/payment-declarations/:id/proof`).
  if (segments[segments.length - 1] === 'proof' && segments.includes('payment-declarations')) return true;
  for (const [first, second] of SENSITIVE_SEGMENT_PAIRS) {
    if (segments.some((segment, index) => segment === first && segments[index + 1] === second)) return true;
  }
  return path.split('/').some(segment => {
    const bare = segment.replace(/^:/, '').toLowerCase();
    if (segment.startsWith(':')) return false; // un paramètre n'est pas un mot du chemin
    return SENSITIVE_SEGMENT.test(bare) || SENSITIVE_EXACT_SEGMENTS.has(bare);
  });
}

export function isDestructive(method: string, path: string): boolean {
  return method === 'DELETE' || DESTRUCTIVE_SUFFIX.test(path);
}

// --- Écritures sensibles (étape 4) -------------------------------------------

export type WriteSensitivityCategory =
  'payment' | 'sending' | 'signature' | 'accounting' | 'access' | 'bulk' | 'lifecycle';

/**
 * Mots de chemin qui font d'une écriture une écriture SENSIBLE : plan en rouge et
 * saisie du mot de confirmation. Testés par MOT (un segment est découpé sur `-`, `_`
 * et les majuscules ; un paramètre `:id` n'est pas un mot du chemin), au singulier ou
 * au pluriel. Un mot absent de cette liste ne rend pas une écriture inoffensive : le
 * plan montre toujours les changements, et la route réelle reste garde de la permission.
 *
 * - payment    : paiement, remboursement, virement
 * - sending    : envois et notifications (e-mail, SMS, WhatsApp, relances, campagnes, newsletter)
 * - signature  : signature
 * - accounting : validation, clôture ou annulation comptable (valider, approuver, clôturer, verrouiller, facturer, annuler/void)
 * - access     : comptes et droits (rôles, permissions, invitation, activation, suspension, mot de passe)
 * - bulk       : imports, opérations en masse, générations en lot (appels de fonds, manquantes)
 * - lifecycle  : changement d'état difficile à annuler (résiliation, annulation, archivage, cession,
 *                publication, clôture d'une opération, statut d'un bail, rebut, retour au fournisseur,
 *                mise à l'écart, retrait)
 *
 * Une écriture NON classée n'est pas pour autant sûre : elle reste soumise à l'accord simple (carte,
 * changements calculés par le serveur, bouton d'approbation) sans mot à saisir ; la route réelle garde
 * la permission. La liste est volontairement large (faux positifs acceptés : un mot de plus à saisir),
 * et complétée par `bodySensitivity` (clés du corps) et `SENSITIVE_PHRASES` (suites de mots).
 */
const SENSITIVE_WRITE_WORDS: Record<WriteSensitivityCategory, readonly string[]> = {
  payment: [
    'pay',
    'payment',
    'payout',
    'refund',
    'transfer',
    'paiement',
    'remboursement',
    'virement',
    'deposit',
    'movement',
    'remise',
    'upgrade',
    'release'
  ],
  sending: [
    'send',
    'sending',
    'email',
    'mail',
    'sms',
    'whatsapp',
    'notify',
    'notification',
    'remind',
    'reminder',
    'relance',
    'campaign',
    'newsletter',
    'envoi',
    'convocation',
    'renvoyer',
    'resend'
  ],
  signature: ['sign', 'signing', 'signature'],
  accounting: [
    'validate',
    'validation',
    'approve',
    'approval',
    'close',
    'closing',
    'cloture',
    'lock',
    'invoice',
    'facture',
    'void',
    'annulation',
    'verrouiller',
    'ajustement',
    'billing',
    'issue',
    'ecriture'
  ],
  access: [
    'role',
    'permission',
    'invite',
    'activate',
    'activation',
    'suspend',
    'password',
    'users',
    'user',
    'disable',
    'enable',
    'revoke'
  ],
  bulk: ['import', 'bulk', 'batch'],
  lifecycle: [
    'resiliation',
    'termination',
    'terminate',
    'cancel',
    'dispose',
    'archive',
    'unarchive',
    'publish',
    'unpublish',
    'complete',
    // Lot 040, le stock : un rebut, un retour au fournisseur, une mise à
    // l'écart de ligne d'inventaire et un retrait de pièce jointe sortent de la
    // marchandise ou une preuve, et ne se défont pas d'un clic.
    'scrap',
    'return',
    'aside',
    'remove'
  ]
};

/**
 * Suites de mots consécutifs (après découpage) qui rendent une écriture sensible alors que chaque
 * mot, seul, serait trop banal : `external-access` (accès de tiers), `generer-appels` et
 * `generer-manquantes` (générations en lot).
 */
const SENSITIVE_PHRASES: ReadonlyArray<{ words: readonly string[]; category: WriteSensitivityCategory }> = [
  { words: ['external', 'access'], category: 'access' },
  { words: ['generer', 'appels'], category: 'bulk' },
  { words: ['generer', 'manquantes'], category: 'bulk' },
  { words: ['billing', 'runs'], category: 'accounting' }
];

/** `status` ne rend sensible que le statut d'un BAIL (`/leases/:id/status`) : ailleurs c'est un champ banal. */
const LEASE_WORDS = new Set(['lease', 'leases', 'bail', 'baux']);

const WORD_TO_CATEGORY: ReadonlyMap<string, WriteSensitivityCategory> = new Map(
  (Object.entries(SENSITIVE_WRITE_WORDS) as Array<[WriteSensitivityCategory, readonly string[]]>).flatMap(
    ([category, words]) => words.flatMap(word => [[word, category] as const, [`${word}s`, category] as const])
  )
);

/** Mots (minuscules) des segments littéraux d'un chemin : `/a/:id/send-email` -> `a`, `send`, `email`. */
export function pathWords(path: string): string[] {
  return path
    .split('/')
    .filter(segment => segment.length > 0 && !segment.startsWith(':'))
    .flatMap(segment =>
      segment
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .split(/[^A-Za-z0-9]+/)
        .map(word => word.toLowerCase())
        .filter(word => word.length > 0)
    );
}

/** Catégorie sensible d'une écriture selon son chemin, ou null. Première correspondance dans l'ordre du chemin. */
export function writeSensitivity(path: string): { category: WriteSensitivityCategory; word: string } | null {
  const words = pathWords(path);
  for (const word of words) {
    const category = WORD_TO_CATEGORY.get(word);
    if (category) return { category, word };
  }
  for (const { words: phrase, category } of SENSITIVE_PHRASES) {
    for (let index = 0; index + phrase.length <= words.length; index += 1) {
      if (phrase.every((word, offset) => words[index + offset] === word)) {
        return { category, word: phrase.join('-') };
      }
    }
  }
  if (words.includes('status') && words.some(word => LEASE_WORDS.has(word))) {
    return { category: 'lifecycle', word: 'status' };
  }
  return null;
}

/** Routes de comptes : utilisateurs, adhésions, collaborateurs (mots du chemin, singulier ou pluriel). */
const ACCOUNT_WORDS = new Set(['user', 'users', 'membership', 'memberships', 'collaborator', 'collaborators']);
/** Clés du corps (n'importe quelle profondeur) qui changent droits, état ou identité de connexion d'un compte. */
const ACCOUNT_BODY_KEYS = new Set(['roles', 'role', 'permissions', 'isactive', 'status', 'password', 'email']);

/**
 * Sensibilité par le CORPS : sur une route de comptes (users, memberships, collaborators), une clé
 * `roles`, `role`, `permissions`, `isActive`, `status`, `password` ou `email` rend l'écriture sensible
 * même si le chemin est banal (`PATCH /users/:userId` avec `{ roles: [...] }`). Fonction pure,
 * recalculée à l'identique à l'exécution depuis le corps signé.
 */
export function bodySensitivity(
  path: string,
  body: Record<string, unknown> | null
): { category: WriteSensitivityCategory; word: string } | null {
  if (!body || !pathWords(path).some(word => ACCOUNT_WORDS.has(word))) return null;
  const stack: unknown[] = [body];
  let visited = 0;
  while (stack.length > 0 && visited < 5000) {
    const node = stack.pop();
    visited += 1;
    if (Array.isArray(node)) {
      stack.push(...node);
    } else if (node !== null && typeof node === 'object') {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        if (ACCOUNT_BODY_KEYS.has(key.toLowerCase())) return { category: 'access', word: key };
        stack.push(child);
      }
    }
  }
  return null;
}
