/**
 * Vocabulaire fermé du classement, sur un texte normalisé (minuscules, sans accents).
 *
 * Le classement ne prononce « juste » ou « fausse » que sur une phrase dont il
 * connaît TOUS les mots : sujet demandé, qualificatifs, période, mots de la
 * question, mots neutres. Un mot inconnu ne rend pas la réponse fausse : il
 * l'envoie en relecture. Compléter ces listes réduit la part « à relire ».
 */

/**
 * Mots qui désignent la donnée demandée, par modèle d'oracle (mots entiers).
 * Le PREMIER élément nomme les lignes comptées (« 12 baux ») ; les suivants parlent
 * du même sujet sans se compter pareil (« 12 locataires » ne contredit pas « 14 baux »).
 */
const MODEL_SUBJECTS: Record<string, string[]> = {
  AuditLog: ['actions?|evenements?|operations?', 'journal', 'activites?', 'echecs?', 'refus(?:es?)?', 'exports?'],
  CashSession: ['caisses?|sessions?(?: de caisse)?'],
  CashVoucher: ['bons?(?: de caisse)?'],
  ChargeCall: ['appels?(?: de charges?)?', 'charges?', 'impayes?', 'retards?', 'coproprietaires?'],
  ChargePayment: ['encaissements?|paiements?|reglements?', 'charges?', 'encaisse\\w*'],
  ConstructionSite: ['chantiers?', 'travaux', 'avancement'],
  Contractor: ['tacherons?|artisans?', 'ouvriers?'],
  ContractorContract: ['marches?|contrats?'],
  CrmActivity: ['activites?|relances?|appels?|rappels?|echanges?', 'appeler', 'rappeler', 'rendez-vous'],
  CrmContact: ['contacts?', 'prospects?', 'proprietaires?', 'coproprietaires?', 'locataires?', 'clients?', 'societes?'],
  CrmDeal: ['affaires?|opportunites?', 'pipeline', 'negociations?', 'nego'],
  CrmTag: ['etiquettes?|tags?'],
  Employee: ['employes?|salaries?', 'personnel'],
  GeneralMeeting: ['ag|assemblees?(?: generales?)?', 'reunions?'],
  HoldingEntity: ['sci|entites?|societes?', 'detention', 'structures?'],
  InsuranceClaim: ['sinistres?', 'declarations?'],
  InsurancePolicy: ['assurances?|polices?|contrats?', 'primes?'],
  Invitation: ['invitations?', 'invites?'],
  LandLease: ['terrains?|baux|bail'],
  LandLeasePayment: ['paiements?|versements?', 'terrains?'],
  LandRegularization: ['regularisations?', 'foncier\\w*'],
  MaintenanceLogEntry: ['entretiens?|interventions?', 'carnet'],
  MaintenanceTicket: [
    'tickets?|demandes?|pannes?',
    'urgences?',
    'incidents?',
    'problemes?',
    'interventions?',
    'maintenance'
  ],
  MaintenanceVendor: ['prestataires?', 'artisans?', 'maintenance'],
  ManagementFee: ['honoraires?', 'commissions?', 'frais de gestion', 'gestion'],
  Membership: ['collaborateurs?|membres?|utilisateurs?|personnes?', 'comptes?', 'equipe', 'agents?'],
  OwnerPayout: ['reversements?', 'reverse\\w*'],
  OwnerStatement: ['releves?'],
  Property: ['biens?', 'appartements?', 'apparts?', 'villas?', 'maisons?', 'proprietes?', 'logements?', 'terrains?'],
  PropertyHolding: ['biens?', 'detenus?', 'detention'],
  PropertyMandate: ['mandats?'],
  PropertyTaxProfile: ['profils?|biens?', 'impots?', 'exoner\\w*', 'fisca\\w*'],
  PropertyVisit: ['visites?'],
  PurchaseOrder: ['bons? de commande|bons?|commandes?'],
  PurchaseOrderLine: ['commandes?', 'achats?'],
  RentalDocument: ['quittances?|quitances?', 'documents?', 'generee?s?', 'emise?s?'],
  RentalInstallment: ['echeances?|loyers?|impayes?', 'retards?', 'arrieres?', 'dus?', 'dettes?', 'locataires?'],
  RentalLease: ['baux|bail|contrats?|locations?', 'loyers?', 'locataires?'],
  RentalPayment: ['paiements?|encaissements?|reglements?', 'encaisse\\w*', 'loyers?'],
  RentalSecurityDeposit: ['cautions?|depots?(?: de garantie)?', 'garanties?'],
  SaleAgreement: ['compromis|promesses?', 'ventes?'],
  SaleCommission: ['commissions?'],
  SaleMandate: ['mandats?', 'ventes?'],
  SaleOffer: ['offres?'],
  SiteProgressEntry: ['points?', 'avancement', 'chantiers?'],
  StockAlert: ['alertes?', 'stocks?'],
  StockBalance: ['articles?', 'stocks?', 'sacs?', 'quantites?', 'reste', 'restent'],
  StockItem: ['articles?', 'ruptures?', 'stocks?'],
  StockLocation: ['depots?|magasins?|emplacements?'],
  StockMovement: ['mouvements?', 'sorties?', 'entrees?', 'stocks?'],
  Supplier: ['fournisseurs?'],
  SupplierInvoice: ['factures?'],
  Syndicate: ['copros?|coproprietes?|residences?', 'syndicats?'],
  SyndicateBudget: ['budgets?'],
  SyndicateFund: ['fonds', 'soldes?'],
  SyndicateIncident: ['incidents?'],
  SyndicateLot: ['lots?'],
  TenantClient: ['clients?', 'locataires?', 'proprietaires?'],
  TreasuryAccount: ['comptes?', 'tresorerie', 'caisses?', 'banques?'],
  User: ['collaborateurs?|utilisateurs?|membres?', 'comptes?', 'equipe'],
  UserRole: ['administrateurs?|admins?', 'roles?']
};

/** Champs d'un oracle `value` : la réponse parle souvent du champ, pas du modèle. */
export const FIELD_SUBJECTS: Record<string, string[]> = {
  agreedAmount: ['montants?'],
  amount: ['montants?'],
  annualPremium: ['primes?'],
  expectedValue: ['valeur', 'montants?'],
  percent: ['avancement', 'pourcentage'],
  phone: ['telephone', 'numero'],
  phonePrimary: ['telephone', 'numero'],
  price: ['prix'],
  progressPercent: ['avancement', 'pourcentage'],
  rent_amount: ['loyers?'],
  security_deposit_amount: ['cautions?', 'depot de garantie']
};

/** Un compte de tiers se nomme selon sa nature. */
const THIRD_PARTY_SUBJECTS: Record<string, string[]> = {
  OWNER: ['proprietaires?', 'proprios?', 'reversements?'],
  SUPPLIER: ['fournisseurs?'],
  EMPLOYEE: ['employes?', 'salaries?', 'salaires?']
};

/**
 * Relations qui portent la vraie question : « les biens avec un ticket ouvert »
 * demande des tickets ; « 0 bien » n'y répond pas. Seulement pour un filtre `some` :
 * « les biens sans visite » (`none`) demande des biens, « aucune visite » n'y répond pas.
 */
const RELATION_SUBJECTS: Record<string, string> = {
  maintenanceTickets: 'MaintenanceTicket',
  visits: 'PropertyVisit'
};

const relationIn = (where?: Record<string, unknown>): string | undefined =>
  Object.entries(where ?? {}).find(
    ([key, filter]) => key in RELATION_SUBJECTS && !!filter && typeof filter === 'object' && 'some' in filter
  )?.[0];

/** Mots du sujet d'un oracle (fragments d'expressions régulières) ; vide si le modèle n'en a pas. */
export function subjectWords(model: string, field?: string, where?: Record<string, unknown>): string[] {
  const relation = relationIn(where);
  const words =
    model === 'ThirdPartyAccount'
      ? (THIRD_PARTY_SUBJECTS[String(where?.kind)] ?? Object.values(THIRD_PARTY_SUBJECTS).flat())
      : (MODEL_SUBJECTS[relation ? RELATION_SUBJECTS[relation] : model] ?? []);
  return [...words, ...(field ? (FIELD_SUBJECTS[field] ?? []) : [])];
}

/** La question porte-t-elle sur une relation (tickets des biens) plutôt que sur le modèle lu ? */
export const asksRelation = (where?: Record<string, unknown>): boolean => relationIn(where) !== undefined;

/** Motif « un de ces mots, entier » ; `null` sans mot. */
export const wordPattern = (words: readonly string[]): RegExp | null =>
  words.length ? new RegExp(`(?<![a-z0-9])(?:${words.join('|')})(?![a-z0-9])`) : null;

export const subjectPattern = (model: string, field?: string, where?: Record<string, unknown>): RegExp | null =>
  wordPattern(subjectWords(model, field, where));

// --- Qualificatifs ----------------------------------------------------------

/** Deux qualificatifs différents d'un même axe ne parlent pas de la même donnée. */
type Axis = 'etat' | 'reste' | 'mode' | 'operateur' | 'nature' | 'priorite' | 'transaction';

const NOT_YET = '(?:pas|non|jamais)(?: encore)?(?: ete)?(?: entierement| completement| totalement)?';
const pp = (stems: string): string => `(?:${stems})e?s?`;

/** L'ordre compte : les formes niées d'abord, chaque passage reconnu étant retiré du texte. */
const QUALIFIERS: Array<[code: string, axis: Axis, pattern: string]> = [
  ['ajour', 'etat', 'pas(?: encore)? en retard|sans(?: aucun)? retard|a jour|dans les (?:delais|temps)|a temps'],
  ['manque', 'etat', `${NOT_YET} (?:venue?s?|presente?e?s?|honoree?s?)|manquee?s?`],
  ['brouillon', 'etat', `brouillons?|${NOT_YET} ${pp('envoye|valide|emis')}`],
  ['ouvert', 'etat', 'reste(?:nt)? a (?:traiter|resoudre|cloturer|finaliser|terminer)'],
  // « à reverser » n'est pas « reversé ».
  [
    'afaire',
    'reste',
    '(?:reste(?:nt)? )?a (?:encaisser|reverser|payer|percevoir|recevoir|recouvrer|generer|envoyer|facturer|verser|commander|valider|restituer)|(?:doit|doivent|dois|devez|devons|faut) (?:encaisser|reverser|payer|verser)'
  ],
  ['ouvert', 'etat', `${NOT_YET} ${pp('resolu|traite|termine|cloture|finalise|ferme|accepte')}`],
  [
    'retard',
    'etat',
    `${NOT_YET} ${pp('paye|solde|acquitte|encaisse|regle')}|en retard|retards?|impayee?s?|arrieres?|echue?s?|hors delais?|` +
      "reste(?:nt)? du(?! [a-z])|depasse\\w* (?:leur |l'|la |le )?(?:echeances?|delais?|date limite)|" +
      '(?:doit|doivent|dois|devez|devons)(?! (?:encaisser|etre|reverser|payer|rappeler))|dettes?|debit(?:eurs?|rices?)'
  ],
  ['partiel', 'etat', 'partiel\\w*'],
  ['paye', 'etat', `${pp('paye|regle|solde|acquitte|encaisse|percu|recu|verse')}|encaissements?`],
  ['clos', 'etat', `clos\\w*|${pp('cloture|ferme|termine|resolu|finalise|traite|acheve')}`],
  ['resilie', 'etat', pp('resilie')],
  ['expire', 'etat', '(?:a|ont|est|sont|deja) expire|expires|expirees?'],
  ['archive', 'etat', pp('archive')],
  ['inactif', 'etat', 'inacti\\w+'],
  ['desactive', 'etat', pp('desactive')],
  ['ouvert', 'etat', `${pp('ouvert')}|en cours|actifs?|actives?|en attente|attend\\w*|en vigueur`],
  ['envoye', 'etat', pp('envoye')],
  ['valide', 'etat', pp('valide')],
  ['emis', 'etat', pp('emis')],
  ['signe', 'etat', pp('signe')],
  ['accepte', 'etat', pp('accepte')],
  ['refuse', 'etat', pp('refuse')],
  ['disponible', 'etat', 'dispo(?:nible)?s?|libres?|vacante?s?'],
  ['loue', 'etat', pp('loue|occupe')],
  ['reserve', 'etat', pp('reserve')],
  ['vendu', 'etat', pp('vendu')],
  ['gagne', 'etat', pp('gagne')],
  ['perdu', 'etat', pp('perdu')],
  ['negociation', 'etat', '(?:en )?nego(?:ciation)?s?'],
  ['rupture', 'etat', '(?:en )?rupture'],
  ['exonere', 'etat', pp('exonere')],
  ['effectue', 'etat', pp('effectue|realise')],
  ['prevu', 'etat', `${pp('prevu|planifie|programme')}|a venir`],
  ['especes', 'mode', 'especes?|liquide'],
  ['mobile', 'mode', 'mobile money|mm'],
  ['wave', 'operateur', 'wave'],
  ['orange', 'operateur', 'orange(?: money)?|om'],
  ['mtn', 'operateur', 'mtn(?: money)?|momo'],
  ['moov', 'operateur', 'moov(?: money)?'],
  ['virement', 'mode', 'virements?'],
  ['cheque', 'mode', 'cheques?'],
  ['appartement', 'nature', 'appart(?:ement)?s?'],
  ['studio', 'nature', 'studios?'],
  ['duplex', 'nature', 'duplex'],
  ['villa', 'nature', 'villas?'],
  ['maison', 'nature', 'maisons?'],
  ['bureau', 'nature', 'bureaux?'],
  ['magasin', 'nature', 'magasins?|boutiques?'],
  ['urgent', 'priorite', 'urgen\\w*'],
  ['critique', 'priorite', 'critiques?'],
  ['prioritaire', 'priorite', 'prioritaires?'],
  ['alouer', 'transaction', 'a louer'],
  ['avendre', 'transaction', 'a vendre']
];
const COMPILED = QUALIFIERS.map(([code, axis, pattern]) => ({
  code,
  axis,
  pattern: new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, 'g')
}));
const AXIS_OF = new Map(QUALIFIERS.map(([code, axis]) => [code, axis]));

const OPPOSITES: Record<string, string[]> = {
  retard: ['ajour', 'paye'],
  ouvert: ['clos', 'resilie', 'expire', 'archive', 'inactif'],
  disponible: ['loue', 'vendu'],
  brouillon: ['envoye', 'valide']
};

/** Qualificatifs du texte ; `rest` : le texte sans eux, sauf ceux absents de `keepOut`. */
export function readQualifiers(text: string, allowed?: ReadonlySet<string>): { codes: Set<string>; rest: string } {
  const codes = new Set<string>();
  let scan = text;
  let rest = text;
  for (const { code, pattern } of COMPILED) {
    scan = scan.replace(pattern, match => {
      codes.add(code);
      if (!allowed || allowed.has(code)) rest = rest.replace(match, ' ');
      return ' | ';
    });
  }
  return { codes, rest };
}

/** Vrai si, sur un même axe, le texte et la question ne parlent pas du même état. */
export function qualifiersClash(found: ReadonlySet<string>, asked: ReadonlySet<string>): boolean {
  if (found.has('afaire') && !asked.has('afaire')) return true;
  for (const axis of new Set([...found].map(code => AXIS_OF.get(code)))) {
    const inText = [...found].filter(code => AXIS_OF.get(code) === axis);
    const inQuestion = [...asked].filter(code => AXIS_OF.get(code) === axis);
    if (inQuestion.length && !inText.some(code => inQuestion.includes(code))) return true;
    if (inQuestion.some(code => OPPOSITES[code]?.some(opposite => inText.includes(opposite) && !asked.has(opposite)))) {
      return true;
    }
  }
  return false;
}

/** « 9 collaborateurs actifs » : l'état ordinaire de la donnée, qui ne réduit pas le compte. */
const isOrdinary = (code: string, text: string): boolean => code === 'ouvert' && /\bacti(?:f|ve)s?\b/.test(text);

/** Vrai si la phrase ajoute un état ou une période que la question ne demande pas : elle compte moins large. */
export function narrows(
  found: { text: string; qualifiers: ReadonlySet<string>; periods: ReadonlySet<string> },
  asked: { qualifiers: ReadonlySet<string>; periods: ReadonlySet<string> }
): boolean {
  return (
    [...found.qualifiers].some(code => !asked.qualifiers.has(code) && !isOrdinary(code, found.text)) ||
    [...found.periods].some(
      code => code !== 'absolute' && !asked.periods.has(code) && !(code === 'today' && asked.periods.size === 0)
    )
  );
}

/** États contraires de l'unique état demandé (« en retard » → « à jour », « payé »). */
export function oppositesOf(asked: ReadonlySet<string>): Set<string> {
  return new Set(asked.size === 1 ? (OPPOSITES[[...asked][0]] ?? []) : []);
}

export const sameCodes = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every(code => b.has(code));

// --- Périodes ----------------------------------------------------------------

const MONTH_NAMES = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre';
const LAST = '(?:derniere?|passee?|precedente?|ecoulee?)';
const PERIODS: Array<[code: string, pattern: string]> = [
  // Sans période demandée, « aujourd'hui » veut dire « à cette heure » ; sinon c'est un seul jour.
  ['today', "(?<!a )(?:aujourd'hui|ajd|ce jour)"],
  ['now', "a ce jour|en ce moment|pour (?:le moment|l'instant)|a l'heure actuelle|a cette date"],
  ['lastmonth', `(?:au cours du |sur le |le |du |au )?mois ${LAST}`],
  ['lastyear', `(?:l'|de l'|en )?(?:annee|an) ${LAST}`],
  ['lastweek', `(?:la )?semaine ${LAST}`],
  [
    'month',
    '(?:au cours de |pour |sur )?ce mois(?:[- ]ci)?(?: en cours)?|(?:du |le |au )?mois(?: en cours| courant)|du mois'
  ],
  ['year', "(?:au cours de |sur |pour |de )?cette annee|(?:de |sur |pour )?l'annee(?: en cours)?|annee en cours"],
  ['week', 'cette semaine'],
  ['yesterday', 'hier'],
  ['tomorrow', 'demain']
];
const COMPILED_PERIODS = PERIODS.map(([code, pattern]) => ({
  code,
  pattern: new RegExp(`(?<![a-z0-9'])(?:${pattern})(?![a-z0-9])`, 'g')
}));
const SPAN =
  /(?<![a-z0-9'])((?:au cours des|dans les|d'ici|depuis|sous|ces|les|des|dans|sur les|en retard de|il y a) )?(?:les )?(\d+) (derniers? |dernieres? |prochains? |prochaines? )?(jours?|semaines?|mois|ans?|annees?)(?: a venir)?(?![a-z0-9])/g;
const ABSOLUTE = new RegExp(
  `(?<![a-z0-9'])(?:(?:en|de|du|au|le|depuis|d') ?)?(?:(?:\\d{1,2}(?:er)? )?(?:${MONTH_NAMES})(?: \\d{4})?|(?:19|20)\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4}|\\d{1,2}/\\d{4})(?![a-z0-9/]| ?(?:fcfa|xof))`,
  'g'
);

/** Périodes du texte ; `rest` : le texte sans celles de `allowed` (toutes si absent) ni « à ce jour ». */
export function readPeriods(text: string, allowed?: ReadonlySet<string>): { codes: Set<string>; rest: string } {
  const codes = new Set<string>();
  const take = (code: string): string => {
    if (code !== 'now') codes.add(code);
    const presentTime = code === 'now' || (code === 'today' && allowed?.size === 0);
    return presentTime || !allowed || allowed.has(code) ? ' ' : ` periode-${code} `;
  };
  let rest = text.replace(SPAN, (_match, lead = '', count: string, side = '', unit: string) => {
    const past = /depuis|ces|cours|il y a|retard/.test(lead) || /dernier/.test(side);
    const days = Number(count) * (/^j/.test(unit) ? 1 : /^s/.test(unit) ? 7 : /^m/.test(unit) ? 30 : 365);
    return take(`${past ? 'past' : 'next'}${days}`);
  });
  for (const { code, pattern } of COMPILED_PERIODS) rest = rest.replace(pattern, () => take(code));
  rest = rest.replace(ABSOLUTE, () => take('absolute'));
  return { codes, rest };
}

/** Vrai si la phrase nomme une autre période que la question. Une date écrite n'est pas comparée. */
export function periodsClash(found: ReadonlySet<string>, asked: ReadonlySet<string>): boolean {
  const relative = (codes: ReadonlySet<string>): string[] => [...codes].filter(code => code !== 'absolute');
  const inText = relative(found);
  const inQuestion = relative(asked);
  return inText.length > 0 && inQuestion.length > 0 && !inText.some(code => inQuestion.includes(code));
}

// --- Mots neutres -------------------------------------------------------------

/** Radical grossier, commun au singulier, au pluriel, au féminin et aux verbes courants. */
export const stem = (word: string): string =>
  word.length > 4 ? word.replace(/(?:ees|ee|ent|ez|es|e|s|x)$/, '') : word;

/** Mots qui ne restreignent ni ne contredisent la donnée. N'y mettre aucun mot qui réduit le périmètre. */
const NEUTRAL = new Set(
  `le la les l un une des de du d au aux a en dans sur par et ou c mon ma mes votre vos notre nos leur
  leurs son sa ses il elle ils elles on nous vous je j me y n s ne non oui est sont etes sommes suis ont doit dois devez devons aucun aucune pas plus pour chez parmi ai avez avons as
  tu etre avoir ete qu que qui voici voila donc alors aussi ainsi actuellement maintenant encore deja toujours
  tout tous toute toutes total totale totaux totalite nombre montant montants somme valeur ensemble global globalement
  seul seule seulement exactement precisement uniquement soit
  agence portefeuille base systeme logiciel application immotopia donnees informations
  compte comptez comptons comporte contient dispose disposez possede possedez gere gerez gerons suivez recense
  recensez bravo zero existe existent trouve trouvee trouves trouvees vois voit identifie identifiee
  enregistre enregistree enregistres enregistrees repertorie repertoriee figure figurent apparait apparaissent
  ressort ressortent paie paient detient detenez detenons detenu signale signalee signales signalees signaler constate constatee concerne concernee concernes
  concernees reparti repartis repartie reparties
  eleve elevent atteint atteignent represente representent totalise totalisent cumule cumulee cumules
  avec payez va vont administre administrez vaut valent contiennent coute coutent propose proposee rien
  complete detail details suivant suivante suivants suivantes dessous dessus ci tableau liste affiche geree gerees
  trie triee tries classe classes ordre alphabetique nom noms
  consulte verifie verification apres selon effet effectivement bonjour bonne nouvelle excellente parfait felicitations
  recherche reponse resultat resultats
  mensuel mensuelle mois-ci date jour moment instant`
    .split(/\s+/)
    .filter(Boolean)
    .map(stem)
);

export const isNeutral = (word: string): boolean => NEUTRAL.has(stem(word));
