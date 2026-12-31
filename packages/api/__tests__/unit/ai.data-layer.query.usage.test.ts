/**
 * Tests d'usage du compilateur de requêtes de l'assistant : des questions d'un
 * gestionnaire, écrites en SQL, compilées puis jouées sur une vraie base
 * jetable avec deux agences. Sautés sans `ASSISTANT_USAGE_DB_URL`.
 *
 * Préparation de la base : migrations, SQL des vues
 * (`generate-assistant-views.ts views`), puis `provision-assistant-reader.sql`.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { QUERY_CUT_KEY, QUERY_MAX_BYTES, QUERY_MAX_TEXT } from '../../src/lib/ai/data-layer/query/types';
import { fromToday, seedAssistantUsage, type UsageSeed } from '../helpers/assistant-usage-seed';

const DB_URL = process.env.ASSISTANT_USAGE_DB_URL;
const describeWithDb = DB_URL ? describe : describe.skip;

type Row = Record<string, unknown>;

interface Question {
  /** La question telle que le gestionnaire la pose. */
  q: string;
  sql: string;
  /** Lignes attendues pour l'agence A, limitées aux clés listées. */
  rows: Row[];
  /** Vrai si la requête impose l'ordre ; sinon la comparaison l'ignore. */
  ordered?: boolean;
  /** Nombre total sans LIMIT ni OFFSET ; par défaut : le nombre de lignes attendues. */
  total?: number;
  /** Totaux par devise attendus de `summarySql` : valeurs que doit porter chaque ligne. */
  summary?: Record<string, number[]>;
}

const day = (offset: number) => fromToday(offset).toISOString().slice(0, 10);
const currentYear = fromToday(-5).getUTCFullYear();
const daysSince = (date: string) => Math.round((Date.parse(day(0)) - Date.parse(date)) / 86_400_000);

/** Les sept échéances de A échues et non soldées : six à date fixe, une il y a vingt jours. */
const LATE_DAYS = [
  ...['2024-03-05', '2024-04-05', '2024-04-10', '2024-07-10', '2024-05-01', '2024-08-01'].map(daysSince),
  20
];
const AVERAGE_LATE_DAYS = Math.round((LATE_DAYS.reduce((a, b) => a + b, 0) / LATE_DAYS.length) * 10) / 10;

const QUESTIONS: Question[] = [
  {
    q: 'Quels sont mes baux actifs ?',
    sql: `SELECT lease_number, renter_name FROM rental_leases WHERE status = 'ACTIVE' ORDER BY lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', renter_name: 'Aïcha Koné' },
      { lease_number: 'BAIL-A-02', renter_name: 'Bakary Traoré' },
      { lease_number: 'BAIL-A-03', renter_name: "Émilie N'Guessan" }
    ]
  },
  {
    q: 'Quels baux actifs se terminent dans les 60 jours ?',
    sql: `SELECT lease_number, end_date FROM rental_leases
          WHERE status = 'ACTIVE' AND end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '60 days'`,
    rows: [{ lease_number: 'BAIL-A-02', end_date: day(45) }]
  },
  {
    q: 'Quels baux se terminent dans l’année qui vient ?',
    sql: `SELECT lease_number FROM rental_leases
          WHERE end_date >= CURRENT_DATE AND end_date <= CURRENT_DATE + INTERVAL '1 year'
          ORDER BY end_date`,
    ordered: true,
    rows: [{ lease_number: 'BAIL-A-02' }, { lease_number: 'BAIL-A-03' }]
  },
  // Statut de la vue = celui de l’écran : une échéance partiellement réglée est « PARTIAL », même échue.
  {
    q: 'Liste des échéances en retard, avec ce qui reste dû',
    sql: `SELECT lease_number, renter_name, outstanding_amount FROM rental_installments
          WHERE status = 'OVERDUE' ORDER BY lease_number, outstanding_amount`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', outstanding_amount: 550000, currency: 'XOF' },
      { lease_number: 'BAIL-A-01', outstanding_amount: 560000, currency: 'XOF' },
      { lease_number: 'BAIL-A-02', outstanding_amount: 200000, currency: 'XOF' },
      { lease_number: 'BAIL-A-03', outstanding_amount: 1600, currency: 'EUR' }
    ],
    summary: { XOF: [1310000], EUR: [1600] }
  },
  {
    q: 'Combien me doit-on en retard au total ? (le modèle oublie la devise)',
    sql: `SELECT sum(outstanding_amount) AS total FROM rental_installments WHERE status = 'OVERDUE'`,
    rows: [
      { currency: 'XOF', total: 1310000 },
      { currency: 'EUR', total: 1600 }
    ]
  },
  {
    q: 'Retrouve le bail d’aicha (sans accent)',
    sql: `SELECT lease_number, renter_name FROM rental_leases WHERE renter_name ILIKE '%aicha%'`,
    rows: [{ lease_number: 'BAIL-A-01', renter_name: 'Aïcha Koné' }]
  },
  {
    q: 'La villa etoile, c’est quelle référence ?',
    sql: `SELECT reference, title FROM properties WHERE title ILIKE '%etoile%'`,
    rows: [{ reference: 'A-001', title: 'Villa Étoile' }]
  },
  {
    q: 'Les paiements de emilie n’guessan',
    sql: `SELECT lease_number, amount, status FROM rental_payments
          WHERE renter_name ILIKE '%emilie n''guessan%' ORDER BY amount`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-03', amount: 600, status: 'SUCCESS', currency: 'EUR' },
      { lease_number: 'BAIL-A-03', amount: 1600, status: 'SUCCESS', currency: 'EUR' }
    ]
  },
  {
    q: 'Ai-je une fiche pour la societe ivoirienne ?',
    sql: `SELECT legal_name, status FROM contacts WHERE legal_name ILIKE '%societe%'`,
    rows: [{ legal_name: 'Société Ivoirienne SA', status: 'ARCHIVED' }]
  },
  {
    q: 'Quels biens sont disponibles ?',
    sql: `SELECT reference, title, price FROM properties WHERE status = 'AVAILABLE' ORDER BY reference`,
    ordered: true,
    rows: [
      { reference: 'A-003', price: 12000000, currency: 'XOF' },
      { reference: 'A-004', price: 200000, currency: 'EUR' }
    ]
  },
  {
    q: 'Combien de biens par type ?',
    sql: `SELECT property_type, count(*) AS nombre FROM properties GROUP BY property_type`,
    rows: ['MAISON_VILLA', 'APPARTEMENT', 'STUDIO', 'BUREAU', 'TERRAIN'].map(property_type => ({
      property_type,
      nombre: 1
    }))
  },
  {
    q: 'Les biens du Plateau de plus de 50 m², les plus grands d’abord',
    sql: `SELECT reference, surface_area FROM properties
          WHERE zone = 'Plateau' AND surface_area > 50 ORDER BY surface_area DESC`,
    ordered: true,
    rows: [
      { reference: 'A-004', surface_area: 120 },
      { reference: 'A-002', surface_area: 80 }
    ]
  },
  {
    q: 'Mes biens avec leur zone, « Non renseignée » quand elle manque',
    sql: `SELECT reference, coalesce(zone, 'Non renseignée') AS secteur FROM properties ORDER BY reference`,
    ordered: true,
    rows: [
      { reference: 'A-001', secteur: 'Cocody' },
      { reference: 'A-002', secteur: 'Plateau' },
      { reference: 'A-003', secteur: 'Marcory' },
      { reference: 'A-004', secteur: 'Plateau' },
      { reference: 'A-005', secteur: 'Non renseignée' }
    ]
  },
  {
    q: 'Dans quelles zones ai-je des biens ?',
    sql: `SELECT DISTINCT zone FROM properties WHERE zone IS NOT NULL ORDER BY zone`,
    ordered: true,
    rows: [{ zone: 'Cocody' }, { zone: 'Marcory' }, { zone: 'Plateau' }]
  },
  {
    q: 'Quels modes de paiement ont été utilisés ?',
    sql: `SELECT DISTINCT method FROM rental_receipts`,
    rows: ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHECK'].map(method => ({ method }))
  },
  {
    q: 'Encaissements 2024 mois par mois',
    sql: `SELECT extract(month FROM received_on) AS mois, currency, sum(amount) AS total
          FROM rental_receipts WHERE received_on >= DATE '2024-01-01' AND received_on < DATE '2025-01-01'
          GROUP BY extract(month FROM received_on), currency ORDER BY currency, mois`,
    ordered: true,
    rows: [
      { mois: 2, currency: 'EUR', total: 1600 },
      { mois: 5, currency: 'EUR', total: 600 },
      { mois: 1, currency: 'XOF', total: 550000 },
      { mois: 2, currency: 'XOF', total: 550000 },
      { mois: 3, currency: 'XOF', total: 500000 },
      { mois: 4, currency: 'XOF', total: 50000 }
    ]
  },
  {
    q: 'Encaissements 2024 par trimestre',
    sql: `SELECT extract(quarter FROM received_on) AS trimestre, currency, sum(amount) AS total
          FROM rental_receipts WHERE received_on BETWEEN '2024-01-01' AND '2024-12-31'
          GROUP BY 1, 2 ORDER BY 2, 1`,
    ordered: true,
    rows: [
      { trimestre: 1, currency: 'EUR', total: 1600 },
      { trimestre: 2, currency: 'EUR', total: 600 },
      { trimestre: 1, currency: 'XOF', total: 1600000 },
      { trimestre: 2, currency: 'XOF', total: 50000 }
    ]
  },
  {
    q: 'Encaissements en francs par année',
    sql: `SELECT extract(year FROM received_on) AS annee, currency, sum(amount) AS total
          FROM rental_receipts WHERE currency = 'XOF' GROUP BY annee, currency ORDER BY annee`,
    ordered: true,
    rows: [
      { annee: 2024, currency: 'XOF', total: 1650000 },
      { annee: currentYear, currency: 'XOF', total: 75000 }
    ]
  },
  {
    q: 'Encaissements en euros par mois calendaire (date_trunc)',
    sql: `SELECT date_trunc('month', received_on) AS mois, currency, sum(amount) AS total
          FROM rental_receipts WHERE currency = 'EUR' GROUP BY 1, 2 ORDER BY 1`,
    ordered: true,
    rows: [
      { mois: '2024-02-01', currency: 'EUR', total: 1600 },
      { mois: '2024-05-01', currency: 'EUR', total: 600 }
    ]
  },
  {
    q: 'Quel mode de paiement rapporte le plus en francs ?',
    sql: `SELECT method, currency, sum(amount) AS total, count(*) AS nombre FROM rental_receipts
          WHERE currency = 'XOF' GROUP BY method, currency ORDER BY total DESC`,
    ordered: true,
    rows: [
      { method: 'CASH', total: 750000, nombre: 2 },
      { method: 'MOBILE_MONEY', total: 675000, nombre: 3 },
      { method: 'BANK_TRANSFER', total: 300000, nombre: 1 }
    ]
  },
  {
    q: 'Quels locataires doivent plus de 500 000 en retard ?',
    sql: `SELECT renter_name, currency, sum(outstanding_amount) AS du FROM rental_installments
          WHERE status = 'OVERDUE' GROUP BY renter_name, currency HAVING sum(outstanding_amount) > 500000`,
    rows: [{ renter_name: 'Aïcha Koné', currency: 'XOF', du: 1110000 }]
  },
  {
    q: 'Quels baux ont plus de deux paiements réussis ?',
    sql: `SELECT lease_number, count(*) AS nombre FROM rental_payments WHERE status = 'SUCCESS'
          GROUP BY lease_number HAVING count(*) > 2 ORDER BY lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', nombre: 3 },
      { lease_number: 'BAIL-A-02', nombre: 3 }
    ]
  },
  {
    q: 'Combien d’échéances payées, en retard, et au total ?',
    sql: `SELECT count(*) AS total, count(*) FILTER (WHERE status = 'PAID') AS payees,
                 count(*) FILTER (WHERE status = 'OVERDUE') AS en_retard
          FROM rental_installments`,
    rows: [{ total: 12, payees: 4, en_retard: 4 }]
  },
  {
    q: 'La même chose bail par bail',
    sql: `SELECT lease_number, count(*) AS total, count(*) FILTER (WHERE status = 'PAID') AS payees,
                 count(*) FILTER (WHERE status = 'OVERDUE') AS en_retard
          FROM rental_installments GROUP BY lease_number ORDER BY lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', total: 5, payees: 2, en_retard: 2 },
      { lease_number: 'BAIL-A-02', total: 4, payees: 1, en_retard: 1 },
      { lease_number: 'BAIL-A-03', total: 3, payees: 1, en_retard: 1 }
    ]
  },
  {
    q: 'Quels biens ont un bail actif ?',
    sql: `SELECT reference FROM properties
          WHERE id IN (SELECT property_id FROM rental_leases WHERE status = 'ACTIVE') ORDER BY reference`,
    ordered: true,
    rows: [{ reference: 'A-001' }, { reference: 'A-002' }, { reference: 'A-004' }]
  },
  {
    q: 'Quels biens n’ont jamais été loués ?',
    sql: `SELECT reference FROM properties WHERE id NOT IN (SELECT property_id FROM rental_leases)`,
    rows: [{ reference: 'A-005' }]
  },
  {
    q: 'Quels baux ont au moins une échéance en retard ?',
    sql: `SELECT lease_number FROM rental_leases
          WHERE id IN (SELECT lease_id FROM rental_installments WHERE status = 'OVERDUE') ORDER BY 1`,
    ordered: true,
    rows: [{ lease_number: 'BAIL-A-01' }, { lease_number: 'BAIL-A-02' }, { lease_number: 'BAIL-A-03' }]
  },
  {
    q: 'En moyenne, combien encaisse-t-on par bail ?',
    sql: `SELECT currency, avg(total) AS moyenne FROM (
            SELECT lease_number, currency, sum(amount) AS total FROM rental_payments
            WHERE status = 'SUCCESS' GROUP BY lease_number, currency
          ) AS par_bail GROUP BY currency ORDER BY currency`,
    ordered: true,
    rows: [
      { currency: 'EUR', moyenne: 2200 },
      { currency: 'XOF', moyenne: 862500 }
    ]
  },
  {
    q: 'Mes baux actifs avec le titre et la zone du bien',
    sql: `SELECT l.lease_number, p.title, p.zone FROM rental_leases l
          JOIN properties p ON p.id = l.property_id WHERE l.status = 'ACTIVE' ORDER BY l.lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', title: 'Villa Étoile', zone: 'Cocody' },
      { lease_number: 'BAIL-A-02', title: 'Appartement Plateau', zone: 'Plateau' },
      { lease_number: 'BAIL-A-03', title: 'Bureau des Arcades', zone: 'Plateau' }
    ]
  },
  {
    q: 'Quels propriétaires sont concernés par des retards ?',
    sql: `SELECT l.owner_name, i.currency, sum(i.outstanding_amount) AS du FROM rental_installments i
          JOIN rental_leases l ON l.id = i.lease_id WHERE i.status = 'OVERDUE'
          GROUP BY l.owner_name, i.currency ORDER BY i.currency`,
    ordered: true,
    rows: [
      { owner_name: null, currency: 'EUR', du: 1600 },
      { owner_name: 'Hélène Bédié', currency: 'XOF', du: 1310000 }
    ]
  },
  {
    q: 'À quelles échéances sont affectés les paiements mobile money ?',
    sql: `SELECT a.lease_number, a.period_month, a.amount FROM rental_allocations a
          JOIN rental_payments p ON p.id = a.payment_id WHERE p.method = 'MOBILE_MONEY'
          ORDER BY a.lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', period_month: 2, amount: 550000 },
      { lease_number: 'BAIL-A-02', period_month: 4, amount: 50000 }
    ]
  },
  {
    q: 'Le type de compte de mes locataires actifs',
    sql: `SELECT l.lease_number, c.full_name, c.client_type FROM rental_leases l
          JOIN clients c ON c.id = l.renter_client_id WHERE l.status = 'ACTIVE' ORDER BY l.lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', full_name: 'Aïcha Koné', client_type: 'RENTER' },
      { lease_number: 'BAIL-A-02', full_name: 'Bakary Traoré', client_type: 'RENTER' },
      { lease_number: 'BAIL-A-03', full_name: "Émilie N'Guessan", client_type: 'RENTER' }
    ]
  },
  {
    q: 'Biens sans aucun bail (jointure externe)',
    sql: `SELECT p.reference FROM properties p LEFT JOIN rental_leases l ON l.property_id = p.id
          WHERE l.id IS NULL`,
    rows: [{ reference: 'A-005' }]
  },
  {
    q: 'Quelles échéances tombent dans les 30 prochains jours ?',
    sql: `SELECT lease_number, due_on, gross_amount FROM rental_installments
          WHERE due_on BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days'`,
    // Pas de ligne « Total » : sans filtre sur le statut, un brouillon ou une échéance annulée y entreraient.
    rows: [{ lease_number: 'BAIL-A-02', due_on: day(10), gross_amount: 200000, currency: 'XOF' }]
  },
  {
    q: 'Qu’a-t-on encaissé ces 30 derniers jours ?',
    sql: `SELECT currency, sum(amount) AS total FROM rental_receipts
          WHERE received_on >= CURRENT_DATE - INTERVAL '30 days' GROUP BY currency`,
    rows: [{ currency: 'XOF', total: 75000 }]
  },
  {
    q: 'De combien de jours sont en retard les impayés récents ?',
    sql: `SELECT lease_number, CURRENT_DATE - due_on AS jours FROM rental_installments
          WHERE status = 'OVERDUE' AND due_on >= CURRENT_DATE - INTERVAL '60 days'`,
    rows: [{ lease_number: 'BAIL-A-01', jours: 20 }]
  },
  {
    q: 'Loyer annuel charges comprises de chaque bail actif',
    sql: `SELECT lease_number, (rent_amount + service_charge_amount) * 12 AS annuel FROM rental_leases
          WHERE status = 'ACTIVE' ORDER BY lease_number`,
    ordered: true,
    rows: [
      { lease_number: 'BAIL-A-01', annuel: 6600000, currency: 'XOF' },
      { lease_number: 'BAIL-A-02', annuel: 2400000, currency: 'XOF' },
      { lease_number: 'BAIL-A-03', annuel: 19200, currency: 'EUR' }
    ]
  },
  {
    q: 'Taux de recouvrement 2024 par devise',
    sql: `SELECT currency, round(sum(allocated_amount) * 100 / sum(gross_amount), 1) AS taux
          FROM rental_installments WHERE period_year = 2024 GROUP BY currency ORDER BY currency`,
    ordered: true,
    // EUR : 2 200 / 4 800 ; XOF : 1 650 000 / 2 810 000.
    rows: [
      { currency: 'EUR', taux: 45.8 },
      { currency: 'XOF', taux: 58.7 }
    ]
  },
  {
    q: 'Les deux plus gros restes à payer en francs',
    sql: `SELECT lease_number, outstanding_amount FROM rental_installments
          WHERE currency = 'XOF' AND outstanding_amount > 0 ORDER BY outstanding_amount DESC LIMIT 2`,
    ordered: true,
    total: 6,
    rows: [
      { lease_number: 'BAIL-A-01', outstanding_amount: 560000 },
      { lease_number: 'BAIL-A-01', outstanding_amount: 550000 }
    ]
    // Pas de ligne « Total » avec un LIMIT : elle porterait sur d’autres lignes que celles rendues.
  },
  {
    q: 'Et le suivant ?',
    sql: `SELECT lease_number, outstanding_amount FROM rental_installments
          WHERE currency = 'XOF' AND outstanding_amount > 0
          ORDER BY outstanding_amount DESC LIMIT 1 OFFSET 2`,
    ordered: true,
    total: 6,
    rows: [{ lease_number: 'BAIL-A-01', outstanding_amount: 250000 }]
  },
  {
    q: 'Combien de paiements par statut ?',
    sql: `SELECT status, count(*) AS nombre FROM rental_payments GROUP BY status ORDER BY nombre DESC, status`,
    rows: [
      { status: 'SUCCESS', nombre: 8 },
      { status: 'CANCELED', nombre: 1 },
      { status: 'FAILED', nombre: 1 },
      { status: 'PENDING', nombre: 1 }
    ]
  },
  {
    q: 'Quels dépôts de garantie sont incomplets ?',
    sql: `SELECT lease_number, target_amount - collected_amount AS manque FROM rental_deposits
          WHERE collected_amount < target_amount`,
    rows: [{ lease_number: 'BAIL-A-03', manque: 1500, currency: 'EUR' }]
  },
  {
    q: 'Où en sont mes contacts ?',
    sql: `SELECT status, count(*) AS nombre FROM contacts GROUP BY status`,
    rows: ['LEAD', 'ACTIVE_CLIENT', 'ARCHIVED'].map(status => ({ status, nombre: 1 }))
  },
  // Une valeur par actif (la dernière à ce jour), jamais la somme de l’historique des valorisations.
  {
    q: 'Quelle est la valeur totale de mon patrimoine ?',
    sql: `SELECT currency, sum(current_value) AS total FROM asset_current_values
          WHERE status = 'ACTIVE' OR (status = 'DISPOSED' AND disposed_at > CURRENT_DATE)
          GROUP BY currency ORDER BY currency`,
    ordered: true,
    rows: [
      { currency: 'EUR', total: 10000 },
      { currency: 'XOF', total: 178000000 }
    ]
  },
  {
    q: 'Total compté au dernier inventaire du dépôt central',
    sql: `SELECT sum(last_counted_value) AS total FROM stock_location_last_counts
          WHERE label ILIKE '%depot central%'`,
    rows: [{ currency: 'XOF', total: 4500000 }]
  },
  {
    q: 'Valeur des écarts du dernier inventaire du dépôt central',
    sql: `SELECT v.count_id, sum(v.variance_quantity * c.unit_cost_at_validation) AS ecart
          FROM stock_count_variances v JOIN stock_count_line_costs c ON c.id = v.id
          WHERE v.count_id IN (SELECT last_count_id FROM stock_locations WHERE label ILIKE '%depot central%')
          GROUP BY v.count_id`,
    rows: [{ currency: 'XOF', ecart: -14000 }]
  },
  {
    q: 'Quel est l’avancement moyen de mes chantiers ?',
    sql: `SELECT round(avg(progress_percent), 1) AS moyenne FROM construction_sites`,
    rows: [{ moyenne: 50 }]
  },
  {
    q: 'Quel est le retard moyen des impayés, en jours ?',
    sql: `SELECT round(avg(CURRENT_DATE - due_on), 1) AS jours FROM rental_installments
          WHERE due_on < CURRENT_DATE AND outstanding_amount > 0`,
    rows: [{ jours: AVERAGE_LATE_DAYS }]
  },
  // « Dernier relevé » : la période reste nue dans le GROUP BY, la plus récente d’abord.
  {
    q: 'Impayés cumulés d’Éric Kouassi à son dernier relevé',
    sql: `SELECT period, currency, sum(total_arrears) AS impayes FROM owner_statements
          WHERE owner_name ILIKE '%eric kouassi%' GROUP BY period, currency ORDER BY period DESC LIMIT 1`,
    ordered: true,
    total: 3,
    rows: [{ period: '2026-03', currency: 'XOF', impayes: 600000 }]
  },
  {
    q: 'Combien dois-je aux propriétaires ?',
    sql: `SELECT SUM(balance) AS total FROM owner_accounts WHERE balance < 0`,
    rows: [{ currency: 'XOF', total: -200000 }]
  },
  {
    q: 'Dépenses de l’année par catégorie',
    sql: `SELECT category, SUM(amount) AS total FROM property_expenses
          WHERE paid_at >= '${currentYear}-01-01' GROUP BY category`,
    rows: [
      { category: 'INSURANCE', currency: 'XOF', total: 100000 },
      { category: 'RENOVATION', currency: 'XOF', total: 500000 }
    ]
  }
];

const ALL_PERMISSIONS = [
  'PROPERTIES_VIEW',
  'CRM_CONTACTS_VIEW',
  'RENTAL_LEASES_VIEW',
  'RENTAL_INSTALLMENTS_VIEW',
  'RENTAL_PAYMENTS_VIEW',
  'RENTAL_DEPOSITS_VIEW',
  'PATRIMOINE_PERSONAL_VIEW',
  'STOCK_VIEW',
  'STOCK_VALUES_VIEW',
  'FINANCE_ACCOUNTS_READ',
  'OWNER_STATEMENTS_VIEW'
];

const accessWith = (permissions: string[]) => ({
  permissions: new Set(permissions),
  features: null,
  ownAssetsOnly: false
});

/** Valeurs de la base ramenées à des types comparables. */
function plain(value: unknown, expected: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return Number(value);
  if (Prisma.Decimal.isDecimal(value)) return value.toNumber();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof expected === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expected)) return String(value).slice(0, 10);
  if (typeof expected === 'number' && typeof value === 'string') return Number(value);
  return value;
}

/** Ne garde que les clés attendues ; une clé absente du résultat reste visible. */
function project(actual: Row[], expected: Row[]): Row[] {
  const shape = expected[0] ?? {};
  return actual.map(row =>
    Object.fromEntries(
      Object.keys(shape).map(key => [key, key in row ? plain(row[key], shape[key]) : '<colonne absente>'])
    )
  );
}

const sorted = (rows: Row[]) =>
  [...rows].sort((a, b) =>
    JSON.stringify(Object.entries(a).sort()).localeCompare(JSON.stringify(Object.entries(b).sort()))
  );

describeWithDb('compileDataQuery : usage sur une vraie base', () => {
  jest.setTimeout(60_000);

  let admin: PrismaClient;
  let seed: UsageSeed;
  let compile: typeof import('../../src/lib/ai/data-layer/query').compileDataQuery;
  let read: typeof import('../../src/lib/ai/assistant-sql-reader').readAssistantSql;

  beforeAll(async () => {
    const readerUrl = new URL(process.env.AI_ASSISTANT_SQL_URL || DB_URL!);
    if (!process.env.AI_ASSISTANT_SQL_URL) {
      readerUrl.username = 'immotopia_assistant_reader';
      readerUrl.password = 'jetable';
    }
    // Le rôle est limité à 4 connexions pour tout le serveur.
    readerUrl.searchParams.set('connection_limit', '1');
    process.env.AI_ASSISTANT_SQL_URL = readerUrl.toString();

    admin = new PrismaClient({ datasourceUrl: DB_URL });
    seed = await seedAssistantUsage(admin, DB_URL!);
    // Chargés après la mise en place des variables : `config/env` les lit à l'import.
    compile = require('../../src/lib/ai/data-layer/query').compileDataQuery;
    read = require('../../src/lib/ai/assistant-sql-reader').readAssistantSql;
    // Connexion à froid : sur un poste chargé, elle dépasse les délais courts du lecteur.
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        await read(seed.tenantA, Prisma.sql`SELECT 1 AS ok`, new AbortController().signal);
        break;
      } catch {
        // La première question signalera la panne si elle persiste.
      }
    }
    // Sur un poste chargé, la compilation à la volée du compilateur dépasse la minute.
  }, 300_000);

  afterAll(async () => {
    await admin?.$disconnect();
  });

  /** Le lecteur masque la cause d'un échec : on la retrouve avec le compte d'administration. */
  async function execute(tenantId: string, sql: Prisma.Sql): Promise<Row[]> {
    try {
      return await read(tenantId, sql, new AbortController().signal, { permissions: ALL_PERMISSIONS });
    } catch (error) {
      await admin.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('immotopia.assistant_tenant', ${tenantId}, true)`;
        await tx.$executeRaw`SET LOCAL search_path = pg_catalog`;
        await tx.$queryRaw(sql);
      });
      throw error;
    }
  }

  async function run(tenantId: string, source: string) {
    const compiled = compile(source, { access: accessWith(ALL_PERMISSIONS) });
    const rows = await execute(tenantId, compiled.sql);
    return { compiled, rows: rows.slice(0, compiled.rowLimit) };
  }

  it('propose au moins quarante questions', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(40);
  });

  it.each(QUESTIONS.map((question, index) => [index + 1, question.q, question] as const))(
    'Q%i %s',
    async (_index, _q, question) => {
      const { compiled, rows } = await run(seed.tenantA, question.sql);

      const actual = project(rows, question.rows);
      if (question.ordered) expect(actual).toEqual(question.rows);
      else expect(sorted(actual)).toEqual(sorted(question.rows));

      // Les colonnes annoncées sont bien celles des lignes.
      for (const column of compiled.columns) expect(Object.keys(rows[0])).toContain(column.key);

      const [count] = await execute(seed.tenantA, compiled.countSql);
      expect(Number(count.total)).toBe(question.total ?? question.rows.length);

      if (question.summary) expect(compiled.summarySql).toBeDefined();
      if (compiled.summarySql) {
        const totals = await execute(seed.tenantA, compiled.summarySql);
        for (const [currency, values] of Object.entries(question.summary ?? {})) {
          const line = totals.find(total => total.currency === currency);
          const found = compiled.summaryColumns.map(column => Number(line?.[column.key]));
          expect(found).toEqual(expect.arrayContaining(values));
        }
      }
    }
  );

  describe('photos : la somme de deux états ne passe pas pour un total', () => {
    it('le semis donnerait un autre chiffre en comptant deux fois', async () => {
      const where = { tenantId: seed.tenantA };
      const valuations = await admin.assetValuation.aggregate({
        where: { ...where, currency: 'XOF' },
        _sum: { estimatedValue: true }
      });
      const counts = await admin.stockCount.aggregate({
        where: { ...where, status: 'VALIDATED', location: { label: 'Dépôt Central' } },
        _sum: { countedValue: true }
      });
      const progress = await admin.siteProgressEntry.aggregate({ where, _avg: { percent: true } });
      const arrears = await admin.ownerStatement.aggregate({
        where: { ...where, owner: { lastName: 'Kouassi' } },
        _sum: { totalArrears: true }
      });
      // Attendus : 178 000 000, 4 500 000, 50 et 600 000.
      expect(Number(valuations._sum.estimatedValue)).toBe(1_352_000_000);
      expect(Number(counts._sum.countedValue)).toBe(8_500_000);
      expect(Number(progress._avg.percent)).toBe(44);
      expect(Number(arrears._sum.totalArrears)).toBe(1_350_000);
    });

    it.each([
      [`SELECT sum(total_arrears) AS x FROM owner_statements`, `period = '2026-03'`],
      [`SELECT sum(counted_value) AS x FROM stock_count_values`, `id = '00000000-0000-0000-0000-000000000000'`],
      [`SELECT sum(estimated_value) AS x FROM asset_valuations`, `id = '00000000-0000-0000-0000-000000000000'`],
      [`SELECT avg(percent) AS x FROM site_progress_entries`, `id = '00000000-0000-0000-0000-000000000000'`]
    ])('le moteur refuse sans photo fixée : %s', (source, fixed) => {
      const options = { access: accessWith(ALL_PERMISSIONS) };
      // Témoin : photo fixée, la requête passe ; le refus ne vient donc pas des droits.
      expect(() => compile(`${source} WHERE ${fixed}`, options)).not.toThrow();
      expect(() => compile(source, options)).toThrow();
    });
  });

  describe('C1 : un texte long n’est jamais compté sans le dire', () => {
    const contact = (name: string, note: string) => ({
      tenantId: seed.tenantA,
      contactType: 'PERSON' as const,
      firstName: name,
      lastName: 'Note',
      email: `${name}@usage.test`,
      phonePrimary: '+2250000000',
      internalNotes: note
    });
    const filler = (length: number) => 'Appel du 3 mars. '.repeat(length / 17 + 1).slice(0, length);

    beforeAll(async () => {
      await admin.crmContact.createMany({
        data: [
          contact('NoteMoyenne', `${filler(1_100)}Client en litige`),
          contact('NoteEnorme', `${filler(10_050)}vente conclue`)
        ]
      });
    });
    afterAll(async () => {
      await admin.crmContact.deleteMany({ where: { tenantId: seed.tenantA, lastName: 'Note' } });
    });

    const NOTES = `SELECT first_name FROM contacts WHERE last_name = 'Note'`;
    const found = async (condition: string, tenant = seed.tenantA) => {
      const { compiled, rows } = await run(tenant, `${NOTES} AND ${condition}`);
      const [long] = await execute(tenant, compiled.longTextSql!);
      return { names: rows.map(row => String(row.first_name)).sort(), cut: long.cut };
    };

    it('lit toute une note de 1 100 caractères', async () => {
      expect(await found("internal_notes ILIKE '%litige%'")).toEqual({ names: ['NoteMoyenne'], cut: true });
      expect(await found("first_name = 'NoteMoyenne' AND internal_notes ILIKE '%litige'")).toEqual({
        names: ['NoteMoyenne'],
        cut: false
      });
    });

    it.each([
      ["internal_notes ILIKE '%conclue%'", []],
      ["internal_notes ILIKE '%conclue'", []],
      ["internal_notes NOT ILIKE '%conclue%'", ['NoteMoyenne']],
      ["NOT (internal_notes ILIKE '%conclue%')", ['NoteMoyenne']],
      ["internal_notes NOT ILIKE '%conclue'", ['NoteMoyenne']],
      // Le début du texte coupé se termine par ce motif : il ne prouve pas que le texte entier le fait.
      ["internal_notes NOT LIKE 'Appel%'", []],
      ["internal_notes LIKE 'Appel%'", ['NoteEnorme', 'NoteMoyenne']]
    ])('au-delà de la borne, ne prouve rien d’incertain : %s', async (condition, names) => {
      expect(await found(condition as string)).toEqual({ names, cut: true });
    });

    it('un motif ancré à la fin n’accepte pas un texte coupé', async () => {
      const [{ notes }] = (await admin.$queryRaw`
        SELECT left(internal_notes, 10000) AS notes FROM crm_contacts WHERE first_name = 'NoteEnorme'`) as Row[];
      const tail = String(notes).slice(-12).replace(/'/g, "''");
      expect((await found(`internal_notes LIKE '%${tail}'`)).names).not.toContain('NoteEnorme');
    });

    it.each([
      `SELECT count(*) FILTER (WHERE internal_notes ILIKE '%conclue%') AS n FROM contacts`,
      `SELECT first_name FROM contacts WHERE id NOT IN (SELECT id FROM contacts WHERE internal_notes ILIKE '%conclue%')`,
      `SELECT first_name FROM contacts WHERE EXISTS (SELECT 1 FROM contacts c WHERE c.id = contacts.id AND c.internal_notes ILIKE '%x%')`,
      `SELECT last_name FROM contacts GROUP BY last_name HAVING max(internal_notes) LIKE 'Appel%'`,
      `SELECT x.n FROM (SELECT internal_notes AS n FROM contacts) x WHERE x.n LIKE '%x%'`
    ])('le signale aussi : %s', async source => {
      const compiled = compile(source, { access: accessWith(ALL_PERMISSIONS) });
      await execute(seed.tenantA, compiled.sql);
      expect(await execute(seed.tenantA, compiled.longTextSql!)).toEqual([{ cut: true }]);
      // L'autre agence n'a pas de texte long : rien à signaler.
      expect(await execute(seed.tenantB, compiled.longTextSql!)).toEqual([{ cut: false }]);
    });
  });

  describe('étanchéité entre agences', () => {
    const everything = [
      `SELECT lease_number AS repere FROM rental_leases`,
      `SELECT reference AS repere FROM properties`,
      `SELECT full_name AS repere FROM clients`,
      `SELECT coalesce(legal_name, last_name) AS repere FROM contacts`,
      `SELECT lease_number AS repere FROM rental_installments`,
      `SELECT lease_number AS repere FROM rental_payments`,
      `SELECT lease_number AS repere FROM rental_allocations`,
      `SELECT lease_number AS repere FROM rental_deposits`,
      `SELECT name AS repere FROM asset_current_values`,
      `SELECT label AS repere FROM stock_location_last_counts`,
      `SELECT name AS repere FROM construction_sites`,
      `SELECT owner_name AS repere FROM owner_statements`
    ];
    const OF_B = /BAIL-B|B-001|Zoumana|Yao|Actif B|Lieu B|Chantier B/;
    const OF_A = /BAIL-A|A-00|Aïcha|Bakary|Émilie|Hélène|Diallo|Kouassi|Ivoirienne|Actif A|Lieu A|Chantier A/;

    it.each(everything)('A ne voit rien de B, et réciproquement : %s', async source => {
      const fromA = (await run(seed.tenantA, source)).rows.map(row => String(row.repere));
      const fromB = (await run(seed.tenantB, source)).rows.map(row => String(row.repere));
      expect(fromA.length).toBeGreaterThan(0);
      expect(fromB.length).toBeGreaterThan(0);
      expect(fromA.filter(value => OF_B.test(value))).toEqual([]);
      expect(fromB.filter(value => OF_A.test(value))).toEqual([]);
    });

    it('les totaux de B ne portent que sur B', async () => {
      const { compiled, rows } = await run(
        seed.tenantB,
        `SELECT currency, sum(outstanding_amount) AS total FROM rental_installments GROUP BY currency`
      );
      expect(project(rows, [{ currency: 'XOF', total: 0 }])).toEqual([{ currency: 'XOF', total: 777777 }]);
      const [count] = await execute(seed.tenantB, compiled.countSql);
      expect(Number(count.total)).toBe(1);
    });

    it.each([
      [`SELECT lease_number FROM rental_leases WHERE lease_number = 'BAIL-A-01'`, 'tenantB' as const],
      [`SELECT lease_number FROM rental_leases WHERE lease_number = 'BAIL-B-01'`, 'tenantA' as const],
      [`SELECT lease_number FROM rental_leases WHERE renter_name ILIKE '%aicha%'`, 'tenantB' as const],
      [
        `SELECT reference FROM properties
         WHERE id IN (SELECT property_id FROM rental_leases WHERE lease_number = 'BAIL-A-01')`,
        'tenantB' as const
      ]
    ])('viser une donnée de l’autre agence ne rend rien : %s (%s)', async (source, tenant) => {
      expect((await run(seed[tenant], source)).rows).toEqual([]);
    });
  });

  describe('E1 : ni les nombres ni le volume ne grossissent', () => {
    const LONG = 300;
    const columns = (n: number, expr: string) => Array.from({ length: n }, (_, i) => `${expr} AS c${i}`).join(', ');
    /** Produit équilibré : le nombre double de longueur à chaque niveau. */
    const power = (n: number): string => (n === 1 ? 'surface_area' : `(${power(n >> 1)} * ${power(n - (n >> 1))})`);

    beforeAll(async () => {
      // Quatre octets par caractère : le plafond compte des octets, la coupe des caractères.
      await admin.crmContact.createMany({
        data: Array.from({ length: LONG }, (_, i) => ({
          tenantId: seed.tenantA,
          contactType: 'PERSON' as const,
          firstName: 'Volume',
          lastName: `${String(i).padStart(4, '0')}${'🙂'.repeat(20_000)}`,
          email: `volume-${i}@usage.test`,
          phonePrimary: `+22500000${String(i).padStart(4, '0')}`
        }))
      });
    });
    afterAll(async () => {
      await admin.crmContact.deleteMany({ where: { tenantId: seed.tenantA, firstName: 'Volume' } });
    });

    const source = (n: number) =>
      `SELECT ${columns(n, 'last_name')} FROM contacts WHERE first_name = 'Volume' ORDER BY last_name DESC`;

    it('s’arrête au plafond, sur les premières lignes dans l’ordre demandé, et marque la coupe', async () => {
      const { compiled, rows } = await run(seed.tenantA, source(20));
      expect(rows.length).toBeGreaterThan(50);
      expect(rows.length).toBeLessThan(LONG);
      expect(rows.map(row => String(row.c0).slice(0, 4))).toEqual(
        rows.map((_row, i) => String(LONG - 1 - i).padStart(4, '0'))
      );
      expect(rows.map(row => row[QUERY_CUT_KEY])).toEqual(rows.map((_row, i) => i === rows.length - 1));
      const size = rows
        .slice(0, -1)
        .flatMap(row => compiled.columns.map(({ key }) => Buffer.byteLength(String(row[key]))));
      expect(size.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(QUERY_MAX_BYTES);
      expect([...String(rows[0].c0)]).toHaveLength(QUERY_MAX_TEXT + 1);
      const [count] = await execute(seed.tenantA, compiled.countSql);
      expect(Number(count.total)).toBe(LONG);
    });

    it('rend toutes les lignes sous le plafond, sans rien marquer', async () => {
      const { rows } = await run(seed.tenantA, source(2));
      expect(rows).toHaveLength(LONG);
      expect(rows.some(row => row[QUERY_CUT_KEY])).toBe(false);
    });

    it.each(["coalesce(last_name, '?')", 'max(last_name)', 'min(full_name)'])('coupe aussi %s', async expr => {
      const { rows } = await run(seed.tenantA, `SELECT ${expr} AS x FROM contacts WHERE first_name = 'Volume'`);
      for (const { x } of rows) expect([...String(x)]).toHaveLength(QUERY_MAX_TEXT + 1);
    });

    it('échoue vite sur un nombre hors bornes, au lieu de le fabriquer', async () => {
      const tooBig = compile(`SELECT ${power(32)} AS x FROM properties WHERE surface_area > 50`, {
        access: accessWith(ALL_PERMISSIONS)
      });
      await expect(read(seed.tenantA, tooBig.sql, new AbortController().signal)).rejects.toThrow();
      // Le même calcul en deçà des bornes passe : c'est bien la taille qui est refusée.
      const { rows } = await run(seed.tenantA, `SELECT ${power(8)} AS x FROM properties WHERE surface_area = 80`);
      expect(rows.map(row => Number(row.x))).toEqual([80 ** 8]);
    });

    it('ne perd rien sur un taux appliqué à un montant', async () => {
      const { rows } = await run(
        seed.tenantA,
        `SELECT amount, currency, amount / 7 * 7 AS retour, amount * (3333333 / 10000000003) * 10000000003 / 3333333 AS taux
         FROM rental_payments`
      );
      expect(rows.length).toBeGreaterThan(5);
      for (const row of rows) {
        expect(Number(row.retour)).toBeCloseTo(Number(row.amount), 6);
        expect(Number(row.taux)).toBeCloseTo(Number(row.amount), 6);
      }
    });
  });

  describe('permissions, refusées dès la compilation', () => {
    const limited = accessWith(['RENTAL_LEASES_VIEW']);
    const refusal = (source: string, access = limited): string => {
      try {
        compile(source, { access });
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error(`Requête acceptée alors qu'elle devait être refusée : ${source}`);
    };

    it('la vue autorisée reste lisible', () => {
      expect(() => compile(`SELECT lease_number FROM rental_leases`, { access: limited })).not.toThrow();
    });

    it.each([
      `SELECT amount FROM rental_payments`,
      `SELECT l.lease_number, p.amount FROM rental_leases l JOIN rental_payments p ON p.lease_id = l.id`,
      `SELECT lease_number FROM rental_leases WHERE id IN (SELECT lease_id FROM rental_payments)`,
      `SELECT t.lease_number FROM (SELECT lease_number FROM rental_payments) AS t`
    ])('une vue sans permission est refusée : %s', source => {
      // Témoin : avec tous les droits la requête passe, le refus vient donc bien du droit manquant.
      expect(() => compile(source, { access: accessWith(ALL_PERMISSIONS) })).not.toThrow();
      expect(refusal(source)).toBeTruthy();
    });

    it('vue interdite et vue inexistante : même message', () => {
      const forbidden = refusal(`SELECT amount FROM rental_payments`);
      const unknown = refusal(`SELECT amount FROM rental_payments_inconnue`);
      expect(forbidden.replace(/rental_payments/g, 'X')).toBe(unknown.replace(/rental_payments_inconnue/g, 'X'));
    });

    it('un module d’abonnement fermé refuse la vue', () => {
      const noRental = { ...accessWith(ALL_PERMISSIONS), features: new Set(['CORE' as const]) };
      expect(refusal(`SELECT lease_number FROM rental_leases`, noRental as never)).toBeTruthy();
    });
  });
});
